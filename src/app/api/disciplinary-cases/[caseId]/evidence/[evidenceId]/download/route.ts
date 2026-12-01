import { requireOperationalUser, AuthAccessError } from "@/server/auth/session";
import { AuthorizationError } from "@/server/auth/authorization";
import { createCaseEvidenceStorage, downloadCaseEvidenceForActor } from "@/features/discipline/server/evidence-download";
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", Vary: "Cookie" };
export const runtime = "nodejs";
export async function POST(request: Request, context: { params: Promise<{ caseId: string; evidenceId: string }> }) {
  try {
    const actor = await requireOperationalUser();
    if (request.headers.get("origin") !== new URL(process.env.NEXTAUTH_URL ?? request.url).origin || request.headers.get("sec-fetch-site") === "cross-site") throw new AuthorizationError();
    const { caseId, evidenceId } = await context.params;
    const result = await downloadCaseEvidenceForActor(actor.id, caseId, evidenceId, createCaseEvidenceStorage());
    return new Response(new Uint8Array(result.bytes), { headers: { ...headers, "Content-Type": result.mime, "Content-Disposition": 'attachment; filename="evidencia"' } });
  } catch (error) {
    const denied = error instanceof AuthorizationError || error instanceof AuthAccessError;
    return Response.json({ code: denied ? "FORBIDDEN" : "SERVICE_UNAVAILABLE" }, { status: denied ? 403 : 503, headers });
  }
}
