import { requireOperationalUser } from "@/server/auth/session";
import { submissionReceipt } from "@/features/billing/server/submission-queries";
import { paymentFailure,paymentHeaders } from "@/features/billing/server/payment-http";
import { AuthorizationError } from "@/server/auth/authorization";
export const runtime="nodejs";
export async function GET(request:Request,{params}:{params:Promise<{submissionId:string}>}){try{const actor=await requireOperationalUser();const expectedActor=request.headers.get("X-Expected-Actor-Id");if(expectedActor&&expectedActor!==actor.id)throw new AuthorizationError();const file=await submissionReceipt(actor.id,(await params).submissionId);return new Response(new Uint8Array(file.bytes),{headers:{...paymentHeaders,"Content-Type":file.mimeType,"Content-Disposition":`attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,"X-Content-Type-Options":"nosniff","Content-Security-Policy":"sandbox"}});}catch(error){return paymentFailure(error);}}
