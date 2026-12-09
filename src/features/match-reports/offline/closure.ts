import { unsignedDraft, type ReportDraft } from "../contract";
import type { ReportAttempt } from "../report-client";
import type { CaptainSignature } from "../types";

/** JSON con llaves ordenadas: compara borradores sin depender del orden de construcción. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).filter(key => (value as Record<string, unknown>)[key] !== undefined).sort()
    .map(key => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(",")}}`;
  return JSON.stringify(value ?? null);
}

/** Borrador cuyo acuse ya recibió el servidor. El cierre debe enviar exactamente este contenido. */
export type SavedDraft = { operationId: string; draft: ReportDraft };

/**
 * Antes del primer envío del cierre: si su contenido (sin firmas) coincide con el último borrador
 * acusado, reutiliza las referencias de firma ya guardadas en lugar de volver a subirlas.
 * Devuelve null si no corresponde; el cierre se envía como fue preparado.
 */
export function bindClosureToSavedDraft(attempt: ReportAttempt, saved: SavedDraft | undefined): ReportAttempt | null {
  if (!saved || attempt.command.kind !== "confirm") return null;
  if (canonicalJson(unsignedDraft(attempt.command.draft)) !== canonicalJson(unsignedDraft(saved.draft))) return null;
  // Una firma ya referenciada por el cierre debe ser la misma que acusó el servidor.
  for (const [teamId, fileId] of Object.entries(attempt.command.draft.signatures)) if (fileId && saved.draft.signatures[teamId] !== fileId) return null;
  // Cada firma pendiente de subir debe existir ya en el borrador guardado.
  if (attempt.uploads.some(upload => !saved.draft.signatures[upload.teamId])) return null;
  if (canonicalJson(attempt.command.draft) === canonicalJson(saved.draft) && !attempt.uploads.length) return null;
  return { command: { ...attempt.command, draft: structuredClone(saved.draft) }, uploads: [] };
}

/** Conserva el fileId acusado cuando la imagen local sigue siendo la misma firma. */
export function keepSignatureReferences(target: Record<string, CaptainSignature | null>, source: Record<string, CaptainSignature | null> | undefined) {
  if (!source) return target;
  let changed = false;
  const next = { ...target };
  for (const [teamId, signature] of Object.entries(target)) {
    const known = source[teamId];
    if (signature && !signature.fileId && known?.fileId && known.image === signature.image && known.captainId === signature.captainId) {
      next[teamId] = { ...signature, fileId: known.fileId };
      changed = true;
    }
  }
  return changed ? next : target;
}
