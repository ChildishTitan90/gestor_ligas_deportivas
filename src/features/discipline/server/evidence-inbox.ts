import "server-only";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getPrisma } from "@/server/db/prisma";
import { requireOperationalUser } from "@/server/auth/session";
import { getPermissionGrants, AuthorizationError } from "@/server/auth/authorization";

async function evidenceGrants(tx: Prisma.TransactionClient, actorId: string) {
  const grants = await getPermissionGrants(tx, actorId, "discipline", "READ");
  const roles = await tx.roles.findMany({ where: { code: { in: ["EXECUTIVE_PRESIDENT", "SECRETARY", "DISCIPLINARY_BOARD", "CLUB_DELEGATE"] } }, select: { id: true, code: true } });
  return grants.flatMap((grant): { leagueId: string | null; clubId: string | null }[] => {
    const role = roles.find(r => r.id === grant.roleId)?.code;
    if (role === "CLUB_DELEGATE" && grant.clubId) return [{ leagueId: grant.leagueId, clubId: grant.clubId }];
    if (role && role !== "CLUB_DELEGATE" && grant.leagueId && !grant.clubId) return [{ leagueId: grant.leagueId, clubId: null }];
    return [];
  });
}
export async function canAccessCaseEvidence() {
  const actor = await requireOperationalUser();
  return getPrisma().$transaction(async tx => (await evidenceGrants(tx, actor.id)).length > 0);
}

/** Minimal authorized discovery: no incident text, deliberations, rulings or private filenames. */
export async function listEvidenceInbox(input: unknown) {
  const actor = await requireOperationalUser();
  const parsed = z.strictObject({ q: z.string().trim().max(160).default(""), page: z.coerce.number().int().min(1).max(100000).default(1) }).safeParse(input);
  if (!parsed.success) return { invalid: true as const, rows: [], page: 1, hasNext: false };
  const { q, page } = parsed.data;
  return getPrisma().$transaction(async tx => {
    const grants = await evidenceGrants(tx, actor.id);
    if (!grants.length) throw new AuthorizationError();
    const scope = Prisma.join(grants.map(g => g.clubId
      ? Prisma.sql`(c.id=${g.clubId}::uuid AND (${g.leagueId}::uuid IS NULL OR s.league_id=${g.leagueId}::uuid))`
      : Prisma.sql`(s.league_id=${g.leagueId}::uuid)`), " OR ");
    const rows = await tx.$queryRaw<{ id: string; reference: string; season: string; league: string }[]>`
      SELECT dc.id,dc.reference_number AS reference,s.name AS season,lg.name AS league
      FROM sports_management.disciplinary_cases dc
      JOIN sports_management.seasons s ON s.id=dc.season_id
      JOIN sports_management.leagues lg ON lg.id=s.league_id AND lg.is_active
      LEFT JOIN sports_management.match_events e ON e.id=dc.event_id
      LEFT JOIN sports_management.season_teams st ON st.id=e.season_team_id AND st.season_id=s.id
      LEFT JOIN sports_management.teams t ON t.id=st.team_id
      LEFT JOIN sports_management.clubs c ON c.id=t.club_id AND c.league_id=s.league_id AND c.status='ACTIVE'
      WHERE (${scope}) AND EXISTS(SELECT 1 FROM sports_management.case_evidence ce WHERE ce.case_id=dc.id)
        AND strpos(lower(dc.reference_number),lower(${q}))>0
      ORDER BY dc.created_at DESC,dc.id LIMIT 26 OFFSET ${(page-1)*25}`;
    return { invalid: false as const, rows: rows.slice(0,25), page, hasNext: rows.length>25 };
  });
}
