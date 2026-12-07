import { requireOperationalUser } from "@/server/auth/session";
import { paymentOperation } from "@/features/billing/server/payment-service";
import { paymentBody, paymentFailure, paymentHeaders } from "@/features/billing/server/payment-http";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    await requireOperationalUser();
    return Response.json(await paymentOperation(await paymentBody(request), true), { headers: paymentHeaders });
  } catch (error) { return paymentFailure(error); }
}
