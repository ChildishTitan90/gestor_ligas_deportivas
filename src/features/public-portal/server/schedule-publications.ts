import "server-only";
import { isDeepStrictEqual } from "node:util";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getPrisma } from "@/server/db/prisma";
import { AuthorizationError } from "@/server/auth/authorization";
import type { PublicMatch } from "../components/football-portal";
import type { ReportDemoData } from "@/features/match-reports/types";
import { projectPublishedScheduleReport } from "../report-projection";
import { publicationSourceMatches } from "./publication-versions";
import { assertPortalAuthority, portalGrants } from "./portal-access";

type ScheduleSnapshot = { formatVersion: 1; source: { matchVersion: number; proposalId: string; proposalVersion: number; liveReportId?: string; liveReportVersion?: number }; policy: { venue: boolean; liveEvents?: boolean }; match: PublicMatch };
export class SchedulePublicationError extends Error { constructor(readonly code: string) { super(code); } }

async function officialSchedule(tx: Prisma.TransactionClient, matchId: string, includeVenue = true, liveEvents = false) {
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
      !["SCHEDULED", "CONFIRMED", "RESCHEDULED", "UNSCHEDULED", "FINISHED"].includes(match.match_statuses.code))
    throw new SchedulePublicationError("APPROVED_SCHEDULE_REQUIRED");
  const pending = match.match_statuses.code === "UNSCHEDULED";
  if (!pending && (!match.starts_at || !match.venues)) throw new SchedulePublicationError("SCHEDULE_INCOMPLETE");
  const season = await tx.seasons.findUniqueOrThrow({ where: { id: match.season_id }, select: { league_id: true } });
  const snapshot: ScheduleSnapshot = { formatVersion: 1, policy: { venue: includeVenue, liveEvents },
    source: { matchVersion: match.version, proposalId: match.schedule_proposals.id, proposalVersion: match.schedule_proposals.version },
    match: { id: match.id, category: match.groups.season_categories.categories.name, round: `Jornada ${match.matchdays.number}`,
      home: match.season_teams_matches_home_team_id_season_idToseason_teams.teams.name,
      away: match.season_teams_matches_away_team_id_season_idToseason_teams.teams.name,
      date: pending ? null : match.starts_at!.toISOString(), venue: pending || !includeVenue ? null : match.venues!.name,
      status: pending ? "Pendiente de reprogramar" : match.match_statuses.code === "FINISHED" ? "Finalizado · resultado pendiente de publicar" : "Programado" } };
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
  const policy = (previous.public_data as unknown as Partial<ScheduleSnapshot>).policy;
  try { current = await officialSchedule(tx, matchId, policy?.venue !== false, policy?.liveEvents === true); }
  catch (error) { if (!(error instanceof SchedulePublicationError) || error.code !== "APPROVED_SCHEDULE_REQUIRED") throw error; }
  await tx.$queryRaw`SELECT set_config('app.user_id', ${actorId}, true), set_config('app.reason', 'Sincronizar cambio oficial de programación pública', true)`;
  if (!current) {
    await tx.publications.update({ where: { id: previous.id }, data: { status: "WITHDRAWN" }, select: { id: true } });
    return null;
  }
  if (current.leagueId !== previous.league_id || current.seasonId !== previous.season_id) throw new SchedulePublicationError("PUBLICATION_CONTEXT_CHANGED");
  if (sameSource(previous.public_data, current.snapshot) && previous.public_data && (previous.public_data as unknown as ScheduleSnapshot).match?.status !== "En vivo · datos provisionales") return previous.id;
  await tx.publications.update({ where: { id: previous.id }, data: { status: "WITHDRAWN" }, select: { id: true } });
  const updated = await tx.publications.create({ data: { league_id: current.leagueId, season_id: current.seasonId, match_id: matchId, type: "SCHEDULE", status: "PUBLISHED",
    public_data: current.snapshot as unknown as Prisma.InputJsonValue, source_ref: current.snapshot.source, previous_publication_id: previous.id, created_by: previous.created_by, reviewed_by: previous.reviewed_by,
    published_by: previous.published_by, published_at: new Date() }, select: { id: true } });
  return updated.id;
}

export async function proposeSchedulePublication(actorId: string, matchId: string, includeVenue = true, liveEvents = false) {
  if (!z.uuid().safeParse(matchId).success) throw new SchedulePublicationError("INVALID_MATCH");
  return getPrisma().$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${matchId}))::text`;
    const source = await officialSchedule(tx, matchId, includeVenue, liveEvents);
    await assertPortalAuthority(tx, actorId, "CREATE", { leagueId: source.leagueId, seasonId: source.seasonId, matchId });
    const previous = await tx.publications.findMany({ where: { match_id: matchId, type: "SCHEDULE" }, select: { id: true, status: true, public_data: true } });
    const duplicate = previous.find(row => row.status !== "WITHDRAWN" && sameSource(row.public_data, source.snapshot) && (row.public_data as unknown as ScheduleSnapshot).policy?.venue === includeVenue && ((row.public_data as unknown as ScheduleSnapshot).policy?.liveEvents === true) === liveEvents);
    if (duplicate) return duplicate.id;
    if (previous.some(row => row.status === "DRAFT" || row.status === "REVIEW")) throw new SchedulePublicationError("PENDING_PUBLICATION_EXISTS");
    await tx.$queryRaw`SELECT set_config('app.user_id', ${actorId}, true), set_config('app.reason', 'Proponer programación aprobada para publicación', true)`;
    const created = await tx.publications.create({ data: { league_id: source.leagueId, season_id: source.seasonId, match_id: matchId, type: "SCHEDULE", status: "DRAFT", public_data: source.snapshot as unknown as Prisma.InputJsonValue, source_ref: source.snapshot.source, created_by: actorId }, select: { id: true } });
    return created.id;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function advanceSchedulePublication(actorId: string, publicationId: string, action: "approve" | "publish") {
  if (!z.uuid().safeParse(publicationId).success) throw new SchedulePublicationError("INVALID_PUBLICATION");
  return getPrisma().$transaction(async tx => {
    const row = await tx.publications.findUnique({ where: { id: publicationId }, select: { id: true, type: true, match_id: true, league_id: true, season_id: true, status: true, public_data: true, source_ref: true, created_by: true, reviewed_by: true } });
    if (!row || row.type !== "SCHEDULE" || !row.match_id || !row.season_id) throw new SchedulePublicationError("PUBLICATION_NOT_FOUND");
    await assertPortalAuthority(tx, actorId, action === "approve" ? "APPROVE" : "PUBLISH", { leagueId: row.league_id, seasonId: row.season_id, matchId: row.match_id });
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${row.match_id}))::text`;
    const policy = (row.public_data as unknown as Partial<ScheduleSnapshot>).policy;
    const current = await officialSchedule(tx, row.match_id, policy?.venue !== false, policy?.liveEvents === true);
    if (current.leagueId !== row.league_id || current.seasonId !== row.season_id || !publicationSourceMatches(row.source_ref, row.public_data, current.snapshot)) throw new SchedulePublicationError("SOURCE_CHANGED");
    if (row.status === (action === "approve" ? "REVIEW" : "PUBLISHED")) return row.id;
    if (row.status !== (action === "approve" ? "DRAFT" : "REVIEW") || (action === "publish" && !row.reviewed_by)) throw new SchedulePublicationError("PUBLICATION_STATE_CHANGED");
    if (action === "publish") {
      const people = await tx.users.findMany({ where: { id: { in: [actorId, row.created_by] } }, select: { id: true, person_id: true } });
      if (people.length !== 2 || people[0].person_id === people[1].person_id) throw new AuthorizationError();
    }
    await tx.$queryRaw`SELECT set_config('app.user_id', ${actorId}, true), set_config('app.reason', ${action === "approve" ? "Aprobar programación pública" : "Publicar programación aprobada"}, true)`;
    const previous = action === "publish" ? await tx.publications.findFirst({ where: { match_id: row.match_id, type: "SCHEDULE", published_at: { not: null } }, orderBy: { published_at: "desc" }, select: { id: true } }) : null;
    if (action === "publish") await tx.publications.updateMany({ where: { match_id: row.match_id, type: "SCHEDULE", status: "PUBLISHED" }, data: { status: "WITHDRAWN" } });
    await tx.publications.update({ where: { id: row.id }, data: action === "approve" ? { status: "REVIEW", reviewed_by: actorId } : { status: "PUBLISHED", published_by: actorId, published_at: new Date(), previous_publication_id: previous?.id ?? null }, select: { id: true } });
    return row.id;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

async function portalScope(actorId: string, createOnly = false) {
  const grants = await getPrisma().$transaction(tx => portalGrants(tx, actorId, createOnly ? ["CREATE"] : undefined));
  if (!grants.length && !createOnly) throw new AuthorizationError();
  return { global: grants.some(g => !g.leagueId && !g.clubId && !g.contextOnly), leagueIds: [...new Set(grants.flatMap(g => g.leagueId ? [g.leagueId] : []))] };
}

export async function listScheduledMatchesForPortal(actorId: string) {
  const scope = await portalScope(actorId, true);
  if (!scope.global && !scope.leagueIds.length) return [];
  const seasons = await getPrisma().seasons.findMany({ where: scope.global ? {} : { league_id: { in: scope.leagueIds } }, select: { id: true, name: true, league_id: true } });
  const names = new Map(seasons.map(row => [row.id, { name: row.name, leagueId: row.league_id }]));
  const rows = await getPrisma().matches.findMany({ where: { season_id: { in: seasons.map(row => row.id) }, deleted_at: null, schedule_proposals: { status: "APPROVED" }, match_statuses: { code: { in: ["SCHEDULED", "CONFIRMED", "RESCHEDULED", "UNSCHEDULED"] } } },
    orderBy: { starts_at: "asc" }, take: 100, select: { id: true, matchdays: { select: { number: true } },
      season_teams_matches_home_team_id_season_idToseason_teams: { select: { teams: { select: { name: true } } } },
      season_teams_matches_away_team_id_season_idToseason_teams: { select: { teams: { select: { name: true } } } }, season_id: true } });
  return rows.map(row => ({ id: row.id, home: row.season_teams_matches_home_team_id_season_idToseason_teams.teams.name, away: row.season_teams_matches_away_team_id_season_idToseason_teams.teams.name, season: names.get(row.season_id)?.name ?? "Temporada", leagueId: names.get(row.season_id)?.leagueId ?? "", matchday: row.matchdays.number }));
}

export async function listSchedulePublicationsForActor(actorId: string) {
  const scope = await portalScope(actorId);
  const rows = await getPrisma().publications.findMany({ where: { type: "SCHEDULE", ...(scope.global ? {} : { league_id: { in: scope.leagueIds } }) }, orderBy: { created_at: "desc" }, take: 100, select: { id: true, league_id: true, status: true, created_at: true, public_data: true } });
  return rows.flatMap(row => { const data = row.public_data as unknown as ScheduleSnapshot; return data?.match ? [{ id: row.id, leagueId: row.league_id, status: row.status, createdAt: row.created_at.toISOString(), match: data.match, includeVenue: data.policy?.venue !== false, liveEvents: data.policy?.liveEvents === true }] : []; });
}

/** Publica titulares cerrados antes del inicio y eventos guardados durante el juego,
 * únicamente si la liga ya autorizó el seguimiento público de este partido. */
export async function syncLiveScheduleInTransaction(tx: Prisma.TransactionClient, actorId: string, presentation: ReportDemoData) {
  if (!["CONFIRMED", "IN_PROGRESS"].includes(presentation.match.status.code) || presentation.report.status !== "DRAFT" || !presentation.report.lineupsLock) return null;
  const matchId = presentation.match.id;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${matchId}))::text`;
  const previous = await tx.publications.findFirst({ where: { match_id: matchId, type: "SCHEDULE", status: "PUBLISHED" }, orderBy: { published_at: "desc" },
    select: { id: true, league_id: true, season_id: true, public_data: true, created_by: true, reviewed_by: true, published_by: true } });
  if (!previous?.reviewed_by || !previous.published_by) return null;
  const stored = previous.public_data as unknown as ScheduleSnapshot;
  if (stored.policy?.liveEvents !== true || stored.match?.id !== matchId) return null;
  const current = await tx.matches.findUnique({ where: { id: matchId }, select: { season_id: true, version: true, deleted_at: true, match_statuses: { select: { code: true } } } });
  if (!current || current.deleted_at || current.season_id !== previous.season_id || current.match_statuses.code !== presentation.match.status.code) return null;
  const publicMatch = projectPublishedScheduleReport(stored.match, presentation);
  if (["status", "homeScore", "awayScore", "events", "lineups", "pitches"].every(key =>
    isDeepStrictEqual(stored.match[key as keyof PublicMatch], publicMatch[key as keyof PublicMatch]))) return previous.id;
  const now = new Date();
  const next: ScheduleSnapshot = { ...stored, source: { ...stored.source, matchVersion: current.version, liveReportId: presentation.report.id, liveReportVersion: presentation.report.version },
    match: { ...publicMatch, updatedAt: now.toISOString() } };
  await tx.$queryRaw`SELECT set_config('app.user_id', ${actorId}, true), set_config('app.reason', 'Actualizar alineación y cronología pública autorizadas', true)`;
  await tx.publications.update({ where: { id: previous.id }, data: { status: "WITHDRAWN" }, select: { id: true } });
  const created = await tx.publications.create({ data: { league_id: previous.league_id, season_id: previous.season_id, match_id: matchId, type: "SCHEDULE", status: "PUBLISHED",
    public_data: next as unknown as Prisma.InputJsonValue, source_ref: next.source, previous_publication_id: previous.id, created_by: previous.created_by, reviewed_by: previous.reviewed_by,
    published_by: previous.published_by, published_at: now }, select: { id: true } });
  return created.id;
}
