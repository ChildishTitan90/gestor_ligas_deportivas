import { revalidatePath } from "next/cache";
import { requireOperationalUser } from "@/server/auth/session";
import { paymentOperation } from "@/features/billing/server/payment-service";
import { paymentBody, paymentFailure, paymentHeaders } from "@/features/billing/server/payment-http";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    await requireOperationalUser();
    const result = await paymentOperation(await paymentBody(request));
    if (result.status === "CONFIRMED") revalidatePath("/treasury/charges");
    return Response.json(result, { headers: paymentHeaders });
  } catch (error) { return paymentFailure(error); }
}
