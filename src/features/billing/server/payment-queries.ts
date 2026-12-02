import "server-only";
import { Prisma } from "@prisma/client";
import { assertPermission, AuthorizationError } from "@/server/auth/authorization";
import { authorizeRecipient, recipientOf } from "./access";
import type { PaymentMovement } from "../payment-schemas";
import { availablePaymentBalance } from "./card-demo";

/** READ de estado no otorga lectura del expediente de pagos/comprobantes. */
export async function assertTreasuryInspection(tx: Prisma.TransactionClient, actorId: string, seasonId: string) {
  await assertPermission(tx, actorId, { module: "billing", action: "CREATE", context: { seasonId } });
}
export async function readPaymentWorkspace(tx: Prisma.TransactionClient, actorId: string,
  charge: { id: string;amount:Prisma.Decimal; season_id: string; club_id: string | null; season_team_id: string | null; voided_at: Date | null }) {
  const allowed = async (action: "CREATE" | "UPDATE") => {
    try { await authorizeRecipient(tx, actorId, action, charge.season_id, recipientOf(charge)); return !charge.voided_at; }
    catch (error) { if (error instanceof AuthorizationError) return false; throw error; }
  };
  const closed = (await tx.seasons.findUniqueOrThrow({ where: { id: charge.season_id }, select: { status: true } })).status === "CLOSED";
  const canRegister = await allowed("CREATE")&&(await availablePaymentBalance(tx,charge.id,charge.amount)).greaterThan(0), canCorrect = !closed && await allowed("UPDATE");
  let canInspect = true;
  try { await assertTreasuryInspection(tx, actorId, charge.season_id); }
  catch (error) { if (error instanceof AuthorizationError) canInspect = false; else throw error; }
  if (!canInspect) return { canRegister, canCorrect, canInspect, movements: [] as PaymentMovement[] };
  const rows = await tx.payments.findMany({ where: { charge_id: charge.id }, orderBy: [{ created_at: "desc" }, { id: "asc" }], select: {
    id: true, reference_number: true, amount: true, paid_at: true, method: true, external_reference: true,
    created_at: true, receipt_file_id: true, replaces_payment_id: true, users: { select: { username: true } },
    payment_voids: { select: { created_at: true, reason: true, users: { select: { username: true } } } },
  } });
  const history = await tx.audit_logs.findMany({ where: { table_name: "payments", action: "INSERT", entity_id: { in: rows.map(row => row.id) } }, select: { entity_id: true, reason: true } });
  const date = (value: Date) => {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(value);
    const get = (key: string) => parts.find(part => part.type === key)?.value;
    return `${get("year")}-${get("month")}-${get("day")}`;
  };
  const movements: PaymentMovement[] = rows.map(row => ({ id: row.id, referenceNumber: row.reference_number,
    amount: row.amount.toFixed(2), paidOn: date(row.paid_at), method: row.method, externalReference: row.external_reference,
    recordedAt: row.created_at.toISOString(), actor: "@" + row.users.username,
    reason: history.find(entry => entry.entity_id === row.id)?.reason ?? "Movimiento histórico",
    hasReceipt: !!row.receipt_file_id, replacesPaymentId: row.replaces_payment_id,
    reversal: row.payment_voids ? { at: row.payment_voids.created_at.toISOString(), reason: row.payment_voids.reason, actor: "@" + row.payment_voids.users.username } : null,
  }));
  return { canRegister, canCorrect, canInspect, movements,
    ...(closed ? { correctionBlockedReason: "Temporada cerrada: solo puedes pagar el saldo pendiente. Las correcciones y reversiones de pagos están bloqueadas." } : {}) };
}
