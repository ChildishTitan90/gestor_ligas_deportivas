import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { getPrisma } from "@/server/db/prisma";
import { AuthorizationError, getPermissionGrants } from "@/server/auth/authorization";
import { createSupabasePrivateDocumentStorage, type PrivateDocumentTransport } from "@/server/files/private-document-storage";
import { PRIVATE_FILE_MAX_BYTES } from "@/server/files/private-file-validation";

export const createCaseEvidenceStorage = () => createSupabasePrivateDocumentStorage({
  bucket: "disciplinary-evidence", variable: "SUPABASE_DISCIPLINARY_EVIDENCE_BUCKET",
  prefix: "disciplinary-evidence", testFlag: "DISCIPLINARY_STORAGE_REAL_TEST",
});

/** Server callers supply the session actor; neither roles nor resource scope come from the client. */
export async function downloadCaseEvidenceForActor(actorId: string, caseId: string, evidenceId: string,
  storage: Pick<PrivateDocumentTransport, "read">) {
  if (![actorId, caseId, evidenceId].every(id => z.uuid().safeParse(id).success)) throw new AuthorizationError();
  const file = await getPrisma().$transaction(tx => authorizeEvidence(tx, actorId, caseId, evidenceId));
  if (!file.sha || file.size <= BigInt(0) || file.size > BigInt(PRIVATE_FILE_MAX_BYTES)) throw new AuthorizationError();
  const bytes = await storage.read(file.key, PRIVATE_FILE_MAX_BYTES, file.mime);
  if (BigInt(bytes.byteLength) !== file.size || createHash("sha256").update(bytes).digest("hex") !== file.sha) throw new AuthorizationError();
  await getPrisma().$transaction(async tx => {
    const current = await authorizeEvidence(tx, actorId, caseId, evidenceId);
    if (current.fileId !== file.fileId || current.key !== file.key || current.sha !== file.sha || current.mime !== file.mime || current.size !== file.size) throw new AuthorizationError();
    await tx.audit_logs.create({ data: { user_id: actorId, action: "DISCIPLINARY_EVIDENCE_DOWNLOAD", table_name: "case_evidence", entity_id: evidenceId,
      reason: "Entrega autorizada de evidencia privada", new_data: { caseId, fileId: file.fileId } }, select: { id: true } });
  });
  return { bytes, mime: file.mime };
}


async function authorizeEvidence(tx: Prisma.TransactionClient, actorId: string, caseId: string, evidenceId: string) {
    const grants = await getPermissionGrants(tx, actorId, "discipline", "READ");
    const roles = await tx.roles.findMany({ where: { code: { in: ["EXECUTIVE_PRESIDENT", "SECRETARY", "DISCIPLINARY_BOARD", "CLUB_DELEGATE"] } }, select: { id: true, code: true } });
    const rows = await tx.$queryRaw<{ leagueId: string; clubId: string | null; fileId: string; key: string; mime: string; size: bigint; sha: string | null }[]>`
      SELECT s.league_id AS "leagueId", c.id AS "clubId", f.id AS "fileId", f.storage_key AS key,
        f.mime_type AS mime, f.size_bytes AS size, f.sha256 AS sha
      FROM sports_management.case_evidence ce
      JOIN sports_management.disciplinary_cases dc ON dc.id=ce.case_id
      JOIN sports_management.seasons s ON s.id=dc.season_id
      JOIN sports_management.leagues lg ON lg.id=s.league_id AND lg.is_active
      JOIN sports_management.files f ON f.id=ce.file_id
      LEFT JOIN sports_management.match_events e ON e.id=dc.event_id
      LEFT JOIN sports_management.season_teams st ON st.id=e.season_team_id AND st.season_id=s.id
      LEFT JOIN sports_management.teams t ON t.id=st.team_id
      LEFT JOIN sports_management.clubs c ON c.id=t.club_id AND c.league_id=s.league_id AND c.status='ACTIVE'
      WHERE ce.id=${evidenceId}::uuid AND dc.id=${caseId}::uuid`;
    const row = rows[0];
    if (!row || !grants.some(g => {
      const role = roles.find(r => r.id === g.roleId)?.code;
      if (!role || (g.leagueId && g.leagueId !== row.leagueId)) return false;
      if (role === "CLUB_DELEGATE") return !!row.clubId && g.clubId === row.clubId;
      return ["EXECUTIVE_PRESIDENT", "SECRETARY", "DISCIPLINARY_BOARD"].includes(role) && g.leagueId === row.leagueId && !g.clubId;
    })) throw new AuthorizationError();
    return row;
}

export async function listCaseEvidenceForActor(actorId: string, caseId: string) {
  if (!z.uuid().safeParse(caseId).success) throw new AuthorizationError();
  return getPrisma().$transaction(async tx => {
    const rows = await tx.case_evidence.findMany({ where: { case_id: caseId }, select: { id: true }, orderBy: { id: "asc" } });
    const allowed: { id: string }[] = [];
    for (const row of rows) {
      try { await authorizeEvidence(tx, actorId, caseId, row.id); allowed.push(row); }
      catch (error) { if (!(error instanceof AuthorizationError)) throw error; }
    }
    return allowed;
  });
}
