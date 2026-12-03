import "server-only";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getPrisma } from "@/server/db/prisma";
import { assertPermission, AuthorizationError, getPermissionGrants } from "@/server/auth/authorization";
import type { PublicMatch } from "../components/football-portal";

type ScheduleSnapshot = { formatVersion: 1; source: { matchVersion: number; proposalId: string; proposalVersion: number }; policy: { venue: boolean }; match: PublicMatch };
export class SchedulePublicationError extends Error { constructor(readonly code: string) { super(code); } }

async function officialSchedule(tx: Prisma.TransactionClient, matchId: string, includeVenue = true) {
  const match = await tx.matches.findUnique({ where: { id: matchId }, select: {
    id: true, version: true, season_id: true, starts_at: true, deleted_at: true,
    match_statuses: { select: { code: true } }, venues: { select: { name: true } },
    matchdays: { select: { number: true } },
    groups: { select: { season_categories: { select: { categories: { select: { name: true } } } } } },
    season_teams_matches_home_team_id_season_idToseason_teams: { select: { teams: { select: { name: true } } } },
    season_teams_matches_away_team_id_season_idToseason_teams: { select: { teams: { select: { name: true } } } },
    schedule_proposals: { select: { id: true, version: true, status: true } },
  } });
  if (!match || match.deleted_at || match.schedule_proposals?.status !== "APPROVED" ||
      !["SCHEDULED", "CONFIRMED", "RESCHEDULED", "UNSCHEDULED"].includes(match.match_statuses.code))
    throw new SchedulePublicationError("APPROVED_SCHEDULE_REQUIRED");
  const pending = match.match_statuses.code === "UNSCHEDULED";
  if (!pending && (!match.starts_at || !match.venues)) throw new SchedulePublicationError("SCHEDULE_INCOMPLETE");
  const season = await tx.seasons.findUniqueOrThrow({ where: { id: match.season_id }, select: { league_id: true } });
  const snapshot: ScheduleSnapshot = { formatVersion: 1, policy: { venue: includeVenue },
    source: { matchVersion: match.version, proposalId: match.schedule_proposals.id, proposalVersion: match.schedule_proposals.version },
    match: { id: match.id, category: match.groups.season_categories.categories.name, round: `Jornada ${match.matchdays.number}`,
      home: match.season_teams_matches_home_team_id_season_idToseason_teams.teams.name,
      away: match.season_teams_matches_away_team_id_season_idToseason_teams.teams.name,
      date: pending ? null : match.starts_at!.toISOString(), venue: pending || !includeVenue ? null : match.venues!.name,
      status: pending ? "Pendiente de reprogramar" : "Programado" } };
  return { leagueId: season.league_id, seasonId: match.season_id, snapshot };
}

function sameSource(data: Prisma.JsonValue, current: ScheduleSnapshot) {
  const stored = data as Partial<ScheduleSnapshot>;
  return stored.source?.matchVersion === current.source.matchVersion && stored.source?.proposalId === current.source.proposalId && stored.source?.proposalVersion === current.source.proposalVersion;
}

/** Solo actualiza una programación que ya fue aprobada y publicada. */
export async function syncPublishedScheduleInTransaction(tx: Prisma.TransactionClient, matchId: string, actorId: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${matchId}))::text`;
  const previous = await tx.publications.findFirst({ where: { match_id: matchId, type: "SCHEDULE", status: "PUBLISHED" }, orderBy: { published_at: "desc" },
    select: { id: true, league_id: true, season_id: true, public_data: true, created_by: true, reviewed_by: true, published_by: true } });
  if (!previous?.reviewed_by || !previous.published_by) return null;
  let current: Awaited<ReturnType<typeof officialSchedule>> | null = null;
  try { current = await officialSchedule(tx, matchId, (previous.public_data as unknown as Partial<ScheduleSnapshot>).policy?.venue !== false); }
  catch (error) { if (!(error instanceof SchedulePublicationError) || error.code !== "APPROVED_SCHEDULE_REQUIRED") throw error; }
  await tx.$queryRaw`SELECT set_config('app.user_id', ${actorId}, true), set_config('app.reason', 'Sincronizar cambio oficial de programación pública', true)`;
  if (!current) {
    await tx.publications.update({ where: { id: previous.id }, data: { status: "WITHDRAWN" } });
    return null;
  }
  if (current.leagueId !== previous.league_id || current.seasonId !== previous.season_id) throw new SchedulePublicationError("PUBLICATION_CONTEXT_CHANGED");
  if (sameSource(previous.public_data, current.snapshot)) return previous.id;
  await tx.publications.update({ where: { id: previous.id }, data: { status: "WITHDRAWN" } });
  const updated = await tx.publications.create({ data: { league_id: current.leagueId, season_id: current.seasonId, match_id: matchId, type: "SCHEDULE", status: "PUBLISHED",
    public_data: current.snapshot as unknown as Prisma.InputJsonValue, created_by: previous.created_by, reviewed_by: previous.reviewed_by,
    published_by: previous.published_by, published_at: new Date() }, select: { id: true } });
  return updated.id;
}

export async function proposeSchedulePublication(actorId: string, matchId: string, includeVenue = true) {
  if (!z.uuid().safeParse(matchId).success) throw new SchedulePublicationError("INVALID_MATCH");
  return getPrisma().$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${matchId}))::text`;
    const source = await officialSchedule(tx, matchId, includeVenue);
    const grants = await assertPermission(tx, actorId, { module: "portal", action: "CREATE", context: { leagueId: source.leagueId, seasonId: source.seasonId, matchId } });
    if (!await tx.roles.findFirst({ where: { id: { in: grants.map(g => g.roleId) }, code: "SCHEDULER" }, select: { id: true } })) throw new AuthorizationError();
    const previous = await tx.publications.findMany({ where: { match_id: matchId, type: "SCHEDULE" }, select: { id: true, status: true, public_data: true } });
    const duplicate = previous.find(row => row.status !== "WITHDRAWN" && sameSource(row.public_data, source.snapshot) && (row.public_data as unknown as ScheduleSnapshot).policy?.venue === includeVenue);
    if (duplicate) return duplicate.id;
    if (previous.some(row => row.status === "DRAFT" || row.status === "REVIEW")) throw new SchedulePublicationError("PENDING_PUBLICATION_EXISTS");
    await tx.$queryRaw`SELECT set_config('app.user_id', ${actorId}, true), set_config('app.reason', 'Proponer programación aprobada para publicación', true)`;
    const created = await tx.publications.create({ data: { league_id: source.leagueId, season_id: source.seasonId, match_id: matchId, type: "SCHEDULE", status: "DRAFT", public_data: source.snapshot as unknown as Prisma.InputJsonValue, created_by: actorId }, select: { id: true } });
    return created.id;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function advanceSchedulePublication(actorId: string, publicationId: string, action: "approve" | "publish") {
  if (!z.uuid().safeParse(publicationId).success) throw new SchedulePublicationError("INVALID_PUBLICATION");
  return getPrisma().$transaction(async tx => {
    const row = await tx.publications.findUnique({ where: { id: publicationId }, select: { id: true, type: true, match_id: true, league_id: true, season_id: true, status: true, public_data: true, created_by: true, reviewed_by: true } });
    if (!row || row.type !== "SCHEDULE" || !row.match_id || !row.season_id) throw new SchedulePublicationError("PUBLICATION_NOT_FOUND");
    await assertPermission(tx, actorId, { module: "portal", action: action === "approve" ? "APPROVE" : "PUBLISH", context: { leagueId: row.league_id, seasonId: row.season_id, matchId: row.match_id } });
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${row.match_id}))::text`;
    if (row.status === (action === "approve" ? "REVIEW" : "PUBLISHED")) return row.id;
    if (row.status !== (action === "approve" ? "DRAFT" : "REVIEW") || (action === "publish" && !row.reviewed_by)) throw new SchedulePublicationError("PUBLICATION_STATE_CHANGED");
    const current = await officialSchedule(tx, row.match_id, (row.public_data as unknown as Partial<ScheduleSnapshot>).policy?.venue !== false);
    if (current.leagueId !== row.league_id || current.seasonId !== row.season_id || !sameSource(row.public_data, current.snapshot)) throw new SchedulePublicationError("SOURCE_CHANGED");
    if (action === "publish") {
      const people = await tx.users.findMany({ where: { id: { in: [actorId, row.created_by] } }, select: { id: true, person_id: true } });
      if (people.length !== 2 || people[0].person_id === people[1].person_id) throw new AuthorizationError();
    }
    await tx.$queryRaw`SELECT set_config('app.user_id', ${actorId}, true), set_config('app.reason', ${action === "approve" ? "Aprobar programación pública" : "Publicar programación aprobada"}, true)`;
    if (action === "publish") await tx.publications.updateMany({ where: { match_id: row.match_id, type: "SCHEDULE", status: "PUBLISHED" }, data: { status: "WITHDRAWN" } });
    await tx.publications.update({ where: { id: row.id }, data: action === "approve" ? { status: "REVIEW", reviewed_by: actorId } : { status: "PUBLISHED", published_by: actorId, published_at: new Date() } });
    return row.id;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

async function portalScope(actorId: string) {
  const grants = (await Promise.all(["CREATE", "APPROVE", "PUBLISH"].map(action => getPermissionGrants(getPrisma(), actorId, "portal", action as "CREATE" | "APPROVE" | "PUBLISH")))).flat().filter(g => !g.clubId);
  if (!grants.length) throw new AuthorizationError();
  return { global: grants.some(g => !g.leagueId && !g.clubId && !g.contextOnly), leagueIds: [...new Set(grants.flatMap(g => g.leagueId ? [g.leagueId] : []))] };
}

export async function listScheduledMatchesForPortal(actorId: string) {
  const scope = await portalScope(actorId);
  const seasons = await getPrisma().seasons.findMany({ where: scope.global ? {} : { league_id: { in: scope.leagueIds } }, select: { id: true, name: true } });
  const names = new Map(seasons.map(row => [row.id, row.name]));
  const rows = await getPrisma().matches.findMany({ where: { season_id: { in: seasons.map(row => row.id) }, deleted_at: null, schedule_proposals: { status: "APPROVED" }, match_statuses: { code: { in: ["SCHEDULED", "CONFIRMED", "RESCHEDULED", "UNSCHEDULED"] } } },
    orderBy: { starts_at: "asc" }, take: 100, select: { id: true, matchdays: { select: { number: true } },
      season_teams_matches_home_team_id_season_idToseason_teams: { select: { teams: { select: { name: true } } } },
      season_teams_matches_away_team_id_season_idToseason_teams: { select: { teams: { select: { name: true } } } }, season_id: true } });
  return rows.map(row => ({ id: row.id, home: row.season_teams_matches_home_team_id_season_idToseason_teams.teams.name, away: row.season_teams_matches_away_team_id_season_idToseason_teams.teams.name, season: names.get(row.season_id) ?? "Temporada", matchday: row.matchdays.number }));
}

export async function listSchedulePublicationsForActor(actorId: string) {
  const scope = await portalScope(actorId);
  const rows = await getPrisma().publications.findMany({ where: { type: "SCHEDULE", ...(scope.global ? {} : { league_id: { in: scope.leagueIds } }) }, orderBy: { created_at: "desc" }, take: 100, select: { id: true, status: true, created_at: true, public_data: true } });
  return rows.flatMap(row => { const data = row.public_data as unknown as ScheduleSnapshot; return data?.match ? [{ id: row.id, status: row.status, createdAt: row.created_at.toISOString(), match: data.match, includeVenue: data.policy?.venue !== false }] : []; });
}
