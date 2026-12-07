import { requireOperationalUser } from "@/server/auth/session";
import { downloadPaymentReceipt } from "@/features/billing/server/payment-receipts";
import { paymentFailure, paymentHeaders } from "@/features/billing/server/payment-http";
export const runtime = "nodejs";
export async function GET(_request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  try {
    const actor = await requireOperationalUser();
    const file = await downloadPaymentReceipt(actor.id, (await params).paymentId);
    return new Response(new Uint8Array(file.bytes), { headers: { ...paymentHeaders,
      "Content-Type": file.mimeType, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox",
    } });
  } catch (error) { return paymentFailure(error); }
}
