import { requireOperationalUser } from "@/server/auth/session";
import { readPlayerCredentialForActor, ensurePlayerCredentialForActor, readPlayerCredentialImage } from "@/features/players/server/credential-service";
import { reportHttpError, readReportBody } from "@/features/match-reports/server/http";
import { credentialReconciliationSchema } from "@/features/players/credential-contract";
import { ReportError } from "@/features/match-reports/contract";
export const runtime = "nodejs";
export async function GET(request: Request, { params }: { params: Promise<{ registrationId: string }> }) {
  try { const actor = await requireOperationalUser(); const { registrationId } = await params;
    if (new URL(request.url).searchParams.get("download") === "image") {
      const bytes = await readPlayerCredentialImage(actor.id, registrationId, new URL(request.url).searchParams.get("documentId") ?? undefined);
      return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/png", "Content-Disposition": 'attachment; filename="credencial-deportiva.png"', "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
    }
    return Response.json(await readPlayerCredentialForActor(actor.id, registrationId), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return reportHttpError(error); }
}
export async function POST(request: Request, { params }: { params: Promise<{ registrationId: string }> }) {
  try { const actor = await requireOperationalUser(); const body=await readReportBody(request, actor.id, 100);
    if(!credentialReconciliationSchema.safeParse(body).success)throw new ReportError("INVALID_PAYLOAD",400);
    return Response.json(await ensurePlayerCredentialForActor(actor.id, (await params).registrationId), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return reportHttpError(error); }
}
