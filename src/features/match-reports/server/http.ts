import "server-only";
import { AuthAccessError, SessionUnavailableError } from "@/server/auth/session";
import { AuthorizationError } from "@/server/auth/authorization";
import { ReportError } from "../contract";
import { BinaryFileValidationError } from "@/server/files/private-file-validation";
import { PrivateDocumentStorageError } from "@/server/files/private-document-storage";
import { MatchTransitionError } from "@/features/matches/transition-rules";

export function reportHttpError(error: unknown) {
  if (error instanceof SessionUnavailableError) return Response.json({ code: error.code }, { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "5" } });
  if (error instanceof ReportError || error instanceof MatchTransitionError || error instanceof AuthAccessError || error instanceof AuthorizationError || error instanceof BinaryFileValidationError || error instanceof PrivateDocumentStorageError) return Response.json({ code: error.code }, { status: error.status, headers: { "Cache-Control": "no-store" } });
  // Registrar solo un código técnico. Los mensajes de Prisma pueden incluir
  // consultas y datos privados de la captura.
  const code = error && typeof error === "object" && "code" in error && typeof error.code === "string" ? error.code : "UNKNOWN";
  const timedOut = code === "P2028";
  console.error("[match-reports] OPERATION_UNAVAILABLE", { code: /^[A-Z0-9_]{1,60}$/.test(code) ? code : "UNKNOWN" });
  return Response.json({ code: timedOut ? "REPORT_OPERATION_TIMEOUT" : "OPERATION_UNAVAILABLE" }, { status: 503, headers:{"Cache-Control":"no-store"} });
}
export async function readReportBody(request: Request, actorId: string, max = 250000) {
  if (request.headers.get("origin") !== new URL(process.env.NEXTAUTH_URL ?? request.url).origin || request.headers.get("sec-fetch-site") === "cross-site" || request.headers.get("X-Expected-Actor-Id") !== actorId) throw new AuthorizationError();
  if (!request.headers.get("content-type")?.startsWith("application/json")) throw new ReportError("INVALID_PAYLOAD", 400);
  const reader = request.body?.getReader(); if (!reader) throw new ReportError("INVALID_PAYLOAD", 400);
  const chunks: Uint8Array[] = []; let length = 0;
  try { for (;;) { const { done, value } = await reader.read(); if (done) break; length += value.byteLength; if (length > max) { await reader.cancel(); throw new ReportError("PAYLOAD_TOO_LARGE", 413); } chunks.push(value); } } finally { reader.releaseLock(); }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown; } catch { throw new ReportError("INVALID_PAYLOAD", 400); }
}
