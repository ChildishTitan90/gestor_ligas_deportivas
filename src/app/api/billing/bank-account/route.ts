import { requireOperationalUser } from "@/server/auth/session";
import { saveBankAccount } from "@/features/billing/server/submission-queries";
import { paymentBody,paymentFailure,paymentHeaders } from "@/features/billing/server/payment-http";
import { revalidatePath } from "next/cache";
export const runtime="nodejs";
export async function POST(request:Request){try{const actor=await requireOperationalUser();const result=await saveBankAccount(actor.id,await paymentBody(request));revalidatePath("/treasury/charges");return Response.json(result,{headers:paymentHeaders});}catch(error){return paymentFailure(error);}}
