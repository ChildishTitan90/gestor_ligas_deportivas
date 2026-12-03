import { requireOperationalUser } from "@/server/auth/session";
import { submitTransfer } from "@/features/billing/server/submission-service";
import { paymentBody,paymentFailure,paymentHeaders } from "@/features/billing/server/payment-http";
import { revalidatePath } from "next/cache";
export const runtime="nodejs";
export async function POST(request:Request){try{const actor=await requireOperationalUser();const result=await submitTransfer(actor.id,await paymentBody(request),new URL(request.url).searchParams.get("consult")==="1");if(result.status==="CONFIRMED")revalidatePath("/treasury/charges");return Response.json(result,{headers:paymentHeaders});}catch(error){return paymentFailure(error);}}
