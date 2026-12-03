import { requireOperationalUser } from "@/server/auth/session";
import { reviewTransfer } from "@/features/billing/server/submission-service";
import { paymentBody,paymentFailure,paymentHeaders } from "@/features/billing/server/payment-http";
import { revalidatePath } from "next/cache";
export const runtime="nodejs";
export async function POST(request:Request){try{const actor=await requireOperationalUser();const result=await reviewTransfer(actor.id,await paymentBody(request),new URL(request.url).searchParams.get("consult")==="1");if(result.status==="CONFIRMED"){revalidatePath("/treasury/charges");revalidatePath("/treasury/payments");}return Response.json(result,{headers:paymentHeaders});}catch(error){return paymentFailure(error);}}
