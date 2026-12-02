import { requireOperationalUser } from "@/server/auth/session";
import { PRIVATE_FILE_MAX_BYTES } from "@/server/files/private-file-validation";
import { BillingError } from "@/features/billing/server/access";
import { uploadPaymentReceipt } from "@/features/billing/server/payment-receipts";
import { paymentBody, paymentFailure, paymentHeaders } from "@/features/billing/server/payment-http";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    const actor = await requireOperationalUser();
    const data = await paymentBody(request, true) as FormData;
    const file = data.get("file");
    if (!(file instanceof File) || file.size > PRIVATE_FILE_MAX_BYTES) throw new BillingError("INVALID_FILE");
    const receipt = await uploadPaymentReceipt(actor.id, { operationId: data.get("operationId"), chargeId: data.get("chargeId"), action: data.get("action") },
      { bytes: new Uint8Array(await file.arrayBuffer()), mimeType: file.type, name: file.name });
    return Response.json(receipt, { headers: paymentHeaders });
  } catch (error) { return paymentFailure(error); }
}
