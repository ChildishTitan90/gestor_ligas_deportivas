import "server-only";
import { Prisma } from "@prisma/client";
import { BillingError } from "./access";
/** Escritura común, interna a transacciones que ya autorizaron y bloquearon cargo. */
export async function writeVerifiedPayment(tx:Prisma.TransactionClient,actorId:string,input:{id:string;chargeId:string;amount:string;paidOn:string;method:"CASH"|"TRANSFER";externalReference:string;receiptFileId:string;replaces?:string}) {
  const [dates]=await tx.$queryRaw<{effective:Date;today:string}[]>`SELECT
    (${input.paidOn}::date::timestamp AT TIME ZONE 'America/Mexico_City') AS effective,
    (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date::text AS today`;
  if(input.paidOn>dates.today)throw new BillingError("FUTURE_PAYMENT");
  return tx.payments.create({data:{id:input.id,charge_id:input.chargeId,reference_number:`PAY-${input.id}`,amount:new Prisma.Decimal(input.amount),paid_at:dates.effective,
    method:input.method,external_reference:input.externalReference||null,receipt_file_id:input.receiptFileId,recorded_by:actorId,replaces_payment_id:input.replaces},select:{id:true,reference_number:true}});
}
