import { requireOperationalUser } from "@/server/auth/session";
import { readMatchCredentialImage } from "@/features/match-reports/server/player-credentials";
import { reportHttpError } from "@/features/match-reports/server/http";
export const runtime = "nodejs";
export async function GET(request: Request, { params }: { params: Promise<{ matchId: string; registrationId: string }> }) {
  try { const actor = await requireOperationalUser(); const p = await params;
    const image = await readMatchCredentialImage(actor.id, p.matchId, p.registrationId,new URL(request.url).searchParams.get("documentId") ?? "");
    return new Response(new Uint8Array(image), { headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (error) { return reportHttpError(error); }
}
