import "server-only";
import { z } from "zod";
import { createHash } from "node:crypto";
import { getPrisma } from "@/server/db/prisma";
import { lockAuthorization } from "@/server/auth/authorization";
import { createSupabasePrivateDocumentStorage } from "@/server/files/private-document-storage";
import { BinaryFileValidationError, PRIVATE_FILE_MAX_BYTES, validatePrivateFileContent } from "@/server/files/private-file-validation";
import { authorizePaymentCharge, assertPaymentCorrectionOpen } from "./payment-access";
import { BillingError } from "./access";
import type { PaymentCommand } from "../payment-schemas";
import { assertTreasuryInspection } from "./payment-queries";
import { authorizeSubmissionCharge,assertTransferSlot } from "./submission-access";

const storage = () => createSupabasePrivateDocumentStorage({ bucket: "comprobantes-pagos", variable: "SUPABASE_PAYMENT_RECEIPTS_BUCKET", prefix: "payment-receipts", testFlag: "PAYMENT_STORAGE_REAL_TEST" });
const key = (league: string, season: string, charge: string, actor: string, operation: string) => `payment-receipts/v1/${league}/${season}/${charge}/${actor}/${operation}`;
const uploadSchema = z.strictObject({ operationId: z.uuid(), chargeId: z.uuid(), action: z.enum(["REGISTER", "REPLACE", "SUBMIT"]) });

export async function uploadPaymentReceipt(actorId: string, input: unknown, file: { bytes: Uint8Array; mimeType: string; name: string }) {
  const data = uploadSchema.parse(input);
  const target = await getPrisma().$transaction(async tx => {
    await lockAuthorization(tx);
    const charge = data.action === "SUBMIT" ? await authorizeSubmissionCharge(tx,actorId,data.chargeId,"CREATE") : await authorizePaymentCharge(tx, actorId, data.chargeId, data.action === "REGISTER" ? "CREATE" : "UPDATE");
    if (charge.voided_at) throw new BillingError("CANCELLED_CHARGE");
    if (data.action === "REPLACE") await assertPaymentCorrectionOpen(tx, charge.season_id);
    if(data.action==="SUBMIT")await assertTransferSlot(tx,actorId,charge.id,data.operationId);
    return key(charge.seasons.league_id, charge.season_id, charge.id, actorId, data.operationId);
  });
  const validated = await validatePrivateFileContent(file.bytes, file.mimeType);
  // PUT inmutable/reintentable. Un fallo SQL posterior conserva bytes pendientes bajo la misma clave.
  await storage().put(target, { bytes: validated.bytes, mimeType: validated.mimeType });
  return getPrisma().$transaction(async tx => {
    await lockAuthorization(tx);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"payment-file:" + data.operationId},0))::text`;
    const charge = data.action === "SUBMIT" ? await authorizeSubmissionCharge(tx,actorId,data.chargeId,"CREATE") : await authorizePaymentCharge(tx, actorId, data.chargeId, data.action === "REGISTER" ? "CREATE" : "UPDATE");
    if (charge.voided_at) throw new BillingError("CANCELLED_CHARGE");
    if (data.action === "REPLACE") await assertPaymentCorrectionOpen(tx, charge.season_id);
    if(data.action==="SUBMIT")await assertTransferSlot(tx,actorId,charge.id,data.operationId);
    const previous = await tx.files.findUnique({ where: { id: data.operationId } });
    if (previous) {
      if (previous.storage_key !== target || previous.uploaded_by !== actorId || previous.sha256 !== validated.sha256) throw new BillingError("INVALID_RECEIPT");
      return { fileId: previous.id };
    }
    const row = await tx.files.create({ data: { id: data.operationId, storage_key: target,
      original_name: file.name.replace(/[\r\n/\\]/g, "_").slice(0, 180) || "Comprobante",
      mime_type: validated.mimeType, size_bytes: BigInt(validated.sizeBytes), sha256: validated.sha256, uploaded_by: actorId,
    }, select: { id: true } });
    return { fileId: row.id };
  });
}

export async function verifyPaymentReceipt(actorId: string, command: Exclude<PaymentCommand, { action: "REVERSE" }>) {
  const file = await getPrisma().$transaction(async tx => {
    await lockAuthorization(tx);
    const charge = await authorizePaymentCharge(tx, actorId, command.chargeId, command.action === "REGISTER" ? "CREATE" : "UPDATE");
    const row = await tx.files.findUnique({ where: { id: command.payment.receiptFileId } });
    const expected = key(charge.seasons.league_id, charge.season_id, charge.id, actorId, command.operationId);
    if (!row || row.id !== command.operationId || row.uploaded_by !== actorId || row.storage_key !== expected || !row.sha256) throw new BillingError("INVALID_RECEIPT");
    return row;
  });
  const bytes = await storage().read(file.storage_key, PRIVATE_FILE_MAX_BYTES, file.mime_type);
  const checked = await validatePrivateFileContent(bytes, file.mime_type).catch(error => {
    if (error instanceof BinaryFileValidationError) throw new BillingError("INVALID_RECEIPT");
    throw error;
  });
  if (checked.sha256 !== file.sha256 || BigInt(checked.sizeBytes) !== file.size_bytes) throw new BillingError("INVALID_RECEIPT");
  return { sha256: checked.sha256 };
}

/** Reutiliza validación e integridad privada; metadatos resueltos por el servidor. */
export async function readSubmissionFile(file:{storage_key:string;mime_type:string;sha256:string|null;size_bytes:bigint}) {
  const bytes=await storage().read(file.storage_key,PRIVATE_FILE_MAX_BYTES,file.mime_type);
  const checked=await validatePrivateFileContent(bytes,file.mime_type);
  if(checked.sha256!==file.sha256||BigInt(checked.sizeBytes)!==file.size_bytes)throw new BillingError("INVALID_RECEIPT");
  return bytes;
}
export function isSubmissionFile(file:{id:string;storage_key:string;uploaded_by:string},context:{leagueId:string;seasonId:string;chargeId:string;actorId:string;operationId:string}) {
  return file.id===context.operationId && file.uploaded_by===context.actorId && file.storage_key===key(context.leagueId,context.seasonId,context.chargeId,context.actorId,context.operationId);
}

export async function downloadPaymentReceipt(actorId: string, paymentId: string) {
  z.uuid().parse(paymentId);
  const file = await getPrisma().$transaction(async tx => {
    await lockAuthorization(tx);
    const payment = await tx.payments.findUnique({ where: { id: paymentId }, select: { charge_id: true, files: true } });
    if (!payment) throw new BillingError("CONTEXT_CHANGED");
    const charge = await authorizePaymentCharge(tx, actorId, payment.charge_id, "READ");
    await assertTreasuryInspection(tx, actorId, charge.season_id);
    if (!payment.files || !payment.files.storage_key.startsWith("payment-receipts/v1/")) throw new BillingError("INVALID_RECEIPT");
    return payment.files;
  });
  const bytes = await storage().read(file.storage_key, PRIVATE_FILE_MAX_BYTES, file.mime_type);
  if (createHash("sha256").update(bytes).digest("hex") !== file.sha256 || BigInt(bytes.byteLength) !== file.size_bytes) throw new BillingError("INVALID_RECEIPT");
  // Una lectura remota lenta no conserva una autorización que ya fue retirada.
  await getPrisma().$transaction(async tx => {
    await lockAuthorization(tx);
    const payment = await tx.payments.findUnique({ where: { id: paymentId }, select: { charge_id: true } });
    if (!payment) throw new BillingError("CONTEXT_CHANGED");
    const charge = await authorizePaymentCharge(tx, actorId, payment.charge_id, "READ");
    await assertTreasuryInspection(tx, actorId, charge.season_id);
  });
  return { bytes, mimeType: file.mime_type, name: file.original_name };
}
