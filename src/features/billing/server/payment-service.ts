import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { getPrisma } from "@/server/db/prisma";
import { requireOperationalUser } from "@/server/auth/session";
import { lockAuthorization } from "@/server/auth/authorization";
import { paymentCommandSchema, paymentReceiptSchema, type PaymentCommand, type PaymentResult } from "../payment-schemas";
import { BillingError } from "./access";
import { authorizePaymentCharge, assertPaymentCorrectionOpen } from "./payment-access";
import { verifyPaymentReceipt } from "./payment-receipts";
import { writeVerifiedPayment } from "./payment-writer";
import { availablePaymentBalance } from "./card-demo";
export { paymentBalance } from "./payment-balance";

const hash = (command: PaymentCommand) => createHash("sha256").update(JSON.stringify(command)).digest("hex");
async function lockIntent(tx: Prisma.TransactionClient, command: PaymentCommand) {
  await lockAuthorization(tx);
  // Mismo espacio de intenciones que los cargos: un UUID no cambia de propósito.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"billing:" + command.operationId},0))::text`;
  await tx.$queryRaw`SELECT id FROM sports_management.charges WHERE id=${command.chargeId}::uuid FOR UPDATE`;
}
async function recorded(tx: Prisma.TransactionClient, actorId: string, command: PaymentCommand) {
  const row = await tx.audit_logs.findUnique({ where: { id: command.operationId }, select: { action: true, user_id: true, new_data: true } });
  if (!row) return null;
  const data = row.new_data as { hash?: string; receipt?: unknown } | null;
  if (row.action !== "PAYMENT_OPERATION" || row.user_id !== actorId || data?.hash !== hash(command)) throw new BillingError("OPERATION_KEY_REUSED");
  const outcome = row.new_data as { status?: string; code?: string } | null;
  if (outcome?.status === "REJECTED" && outcome.code) return { status: "REJECTED" as const, code: outcome.code };
  return { status: "CONFIRMED" as const, receipt: paymentReceiptSchema.parse(data.receipt) };
}
export async function paymentOperation(input: unknown, consult = false): Promise<PaymentResult> {
  const actor = await requireOperationalUser();
  return paymentOperationForActor(actor.id, input, consult);
}

/** Entrada exclusiva de servidor; el actor se obtiene de la sesión, nunca del payload. */
export async function paymentOperationForActor(actorId: string, input: unknown, consult = false): Promise<PaymentResult> {
  const command = paymentCommandSchema.parse(input);
  try { return await executePayment(actorId, command, consult); }
  catch (error) {
    if (!(error instanceof BillingError) || ["OPERATION_KEY_REUSED", "CONTEXT_CHANGED"].includes(error.message)) throw error;
    // Un rechazo queda cercado por intención: ningún envío anterior que todavía
    // esté comprobando Storage podrá aplicarse después de este acuse.
    return getPrisma().$transaction(async tx => {
      await lockIntent(tx, command);
      const charge = await authorizePaymentCharge(tx, actorId, command.chargeId, command.action === "REGISTER" ? "CREATE" : "UPDATE");
      const prior = await recorded(tx, actorId, command);
      if (prior) return prior.status === "CONFIRMED" ? { ...prior, currentBalance: (await availablePaymentBalance(tx, charge.id, charge.amount)).toFixed(2) } : prior;
      await tx.audit_logs.create({ data: { id: command.operationId, user_id: actorId, action: "PAYMENT_OPERATION",
        table_name: "payment_operations", entity_id: command.chargeId, reason: command.reason, correlation_id: command.operationId,
        new_data: { hash: hash(command), status: "REJECTED", code: error.message },
      } });
      return { status: "REJECTED", code: error.message };
    });
  }
}
async function executePayment(actorId: string, command: PaymentCommand, consult: boolean): Promise<PaymentResult> {
  const action = command.action === "REGISTER" ? "CREATE" : "UPDATE";
  const preflight = await getPrisma().$transaction(async tx => {
    await lockIntent(tx, command);
    const charge = await authorizePaymentCharge(tx, actorId, command.chargeId, action);
    const prior = await recorded(tx, actorId, command);
    if (!prior && !consult && charge.voided_at) throw new BillingError("CANCELLED_CHARGE");
    if (!prior && !consult && command.action !== "REGISTER") await assertPaymentCorrectionOpen(tx, charge.season_id);
    if(!prior&&!consult&&command.action==="REGISTER"&&(await availablePaymentBalance(tx,charge.id,charge.amount)).lessThanOrEqualTo(0))throw new BillingError("CHARGE_SETTLED");
    return prior ? prior.status === "CONFIRMED" ? { ...prior, currentBalance: (await availablePaymentBalance(tx, charge.id, charge.amount)).toFixed(2) } : prior : null;
  }, { timeout: 15000 });
  if (preflight) return preflight;
  if (consult) return { status: "NOT_APPLIED" };
  // Storage se valida fuera de la transacción de dinero; no es ACID con PostgreSQL.
  const proof = command.action !== "REVERSE" ? await verifyPaymentReceipt(actorId, command) : null;
  return getPrisma().$transaction(async tx => {
    await lockIntent(tx, command);
    const charge = await authorizePaymentCharge(tx, actorId, command.chargeId, action);
    const prior = await recorded(tx, actorId, command);
    if (prior) return prior.status === "CONFIRMED" ? { ...prior, currentBalance: (await availablePaymentBalance(tx, charge.id, charge.amount)).toFixed(2) } : prior;
    if (command.action !== "REGISTER") await assertPaymentCorrectionOpen(tx, charge.season_id);
    if (charge.voided_at) throw new BillingError("CANCELLED_CHARGE");
    const balance = await availablePaymentBalance(tx, charge.id, charge.amount);
    if(command.action==="REGISTER"&&balance.lessThanOrEqualTo(0))throw new BillingError("CHARGE_SETTLED");
    if (!balance.equals(command.expectedBalance)) throw new BillingError("BALANCE_CHANGED");
    let original: { id: string; amount: Prisma.Decimal; reference_number: string } | null = null;
    if (command.action !== "REGISTER") {
      await tx.$queryRaw`SELECT id FROM sports_management.payments WHERE id=${command.paymentId}::uuid FOR UPDATE`;
      original = await tx.payments.findFirst({ where: { id: command.paymentId, charge_id: charge.id, payment_voids: null }, select: { id: true, amount: true, reference_number: true } });
      if (!original) throw new BillingError("PAYMENT_REVERSED");
    }
    if (proof && command.action !== "REVERSE") {
      const file = await tx.files.findUnique({ where: { id: command.payment.receiptFileId }, select: { sha256: true, uploaded_by: true } });
      if (file?.sha256 !== proof.sha256 || file?.uploaded_by !== actorId) throw new BillingError("INVALID_RECEIPT");
    }
    const available = balance.plus(original?.amount ?? 0);
    if (command.action !== "REVERSE" && new Prisma.Decimal(command.payment.amount).greaterThan(available)) throw new BillingError("OVERPAYMENT");
    await tx.$queryRaw`SELECT set_config('app.user_id',${actorId},true),set_config('app.reason',${command.reason},true),set_config('app.correlation_id',${command.operationId},true)`;
    if (original) await tx.payment_voids.create({ data: { id: command.operationId, payment_id: original.id, reason: command.reason, authorized_by: actorId } });
    let paymentId = original?.id, referenceNumber = original?.reference_number;
    if (command.action !== "REVERSE") {
      const payment = await writeVerifiedPayment(tx,actorId,{id:command.operationId,chargeId:charge.id,...command.payment,replaces:original?.id});
      referenceNumber=payment.reference_number;
      paymentId = payment.id;
    }
    const after = (await availablePaymentBalance(tx, charge.id, charge.amount)).toFixed(2);
    const receipt = { operationId: command.operationId, chargeId: charge.id, paymentId,
      referenceNumber, action: command.action, balanceAfter: after, ...(original ? { voidId: command.operationId } : {}) };
    await tx.audit_logs.create({ data: { id: command.operationId, user_id: actorId, action: "PAYMENT_OPERATION",
      table_name: "payment_operations", entity_id: paymentId, reason: command.reason, correlation_id: command.operationId,
      new_data: { hash: hash(command), receipt },
    } });
    return { status: "CONFIRMED", receipt, currentBalance: after };
  }, { timeout: 15000 });
}
