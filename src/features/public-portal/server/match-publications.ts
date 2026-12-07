import "server-only";
import { Prisma } from "@prisma/client";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { getPrisma } from "@/server/db/prisma";
import { AuthorizationError } from "@/server/auth/authorization";
import { assertPortalAuthority, portalGrants } from "./portal-access";
import type { ReportDemoData } from "@/features/match-reports/types";
import { projectConfirmedReport } from "../report-projection";
import type { PublicMatch } from "../components/football-portal";
import { publicationSourceMatches } from "./publication-versions";

type Snapshot = { formatVersion: 1; source: { reportId: string; reportVersion: number; resultVersion: number; matchVersion: number }; match: PublicMatch };

export class MatchPublicationError extends Error {
  constructor(readonly code: string) { super(code); }
}

export function venueForOfficialResult(venue: string | null, schedule: { policy?: { venue?: boolean } } | null): string | null {
  return schedule?.policy?.venue === false ? null : venue;
}

export async function buildOfficialMatchSnapshotInTransaction(tx: Prisma.TransactionClient, matchId: string): Promise<{ leagueId: string; seasonId: string; snapshot: Snapshot }> {
  if (!z.uuid().safeParse(matchId).success) throw new MatchPublicationError("INVALID_MATCH");
  const match = await tx.matches.findUnique({ where: { id: matchId }, select: {
    id: true, version: true, season_id: true, starts_at: true, deleted_at: true,
    match_statuses: { select: { code: true } },
  } });
  const report = await tx.match_reports.findUnique({ where: { match_id: matchId }, select: { id: true, version: true, status: true, confirmed_at: true, draft_data: true } });
  const result = await tx.match_results.findUnique({ where: { match_id: matchId }, select: { home_score: true, away_score: true, version: true } });
  if (!match || match.deleted_at || match.match_statuses.code !== "FINISHED" || !report || report.status !== "CONFIRMED" || !report.confirmed_at) throw new MatchPublicationError("OFFICIAL_REPORT_REQUIRED");
  if (!result) throw new MatchPublicationError("OFFICIAL_SCORE_REQUIRED");
  const season = await tx.seasons.findUniqueOrThrow({ where: { id: match.season_id }, select: { league_id: true } });
  const stored = report.draft_data as { presentation?: ReportDemoData };
  const presentation = stored.presentation;
  let publicMatch: PublicMatch;
  if (presentation && presentation.match.id === matchId && presentation.report.id === report.id && presentation.report.version === report.version && presentation.report.status === "CONFIRMED") {
    const details = projectConfirmedReport({ ...presentation, match: { ...presentation.match, status: { ...presentation.match.status, code: "FINISHED" } } });
    publicMatch = { id: match.id, category: presentation.match.category, round: presentation.match.matchday,
      home: presentation.match.home.name, away: presentation.match.away.name, date: match.starts_at?.toISOString() ?? null,
      venue: presentation.match.venue, status: "Finalizado", homeScore: result.home_score, awayScore: result.away_score, ...details };
  } else {
    const [meta] = await tx.$queryRaw<{ category: string; matchday: number; home: string; away: string; venue: string | null }[]>`
      SELECT c.name AS category, md.number AS matchday, ht.name AS home, at.name AS away, v.name AS venue
      FROM sports_management.matches m JOIN sports_management.matchdays md ON md.id=m.matchday_id
      JOIN sports_management.groups g ON g.id=m.group_id JOIN sports_management.season_categories sc ON sc.id=g.season_category_id
      JOIN sports_management.categories c ON c.id=sc.category_id
      JOIN sports_management.season_teams h ON h.id=m.home_team_id JOIN sports_management.teams ht ON ht.id=h.team_id
      JOIN sports_management.season_teams a ON a.id=m.away_team_id JOIN sports_management.teams at ON at.id=a.team_id
      LEFT JOIN sports_management.venues v ON v.id=m.venue_id WHERE m.id=${matchId}::uuid`;
    if (!meta) throw new MatchPublicationError("OFFICIAL_REPORT_UNAVAILABLE");
    const events = await tx.$queryRaw<{ id: string; minute: number | null; second: number | null; label: string; team: string | null; player: string | null; code: string }[]>`
      SELECT e.id,e.minute,e.second,t.name AS label,tm.name AS team,
        NULLIF(concat_ws(' ',p.first_name,p.paternal_surname,p.maternal_surname),'') AS player,t.code
      FROM sports_management.match_events e JOIN sports_management.event_types t ON t.id=e.event_type_id
      LEFT JOIN sports_management.season_teams st ON st.id=e.season_team_id LEFT JOIN sports_management.teams tm ON tm.id=st.team_id
      LEFT JOIN sports_management.lineups l ON l.id=e.lineup_id LEFT JOIN sports_management.player_registrations pr ON pr.id=l.registration_id
      LEFT JOIN sports_management.people p ON p.id=pr.person_id WHERE e.match_report_id=${report.id}::uuid
      ORDER BY e.minute NULLS LAST,e.id`;
    const lineups = await tx.$queryRaw<{ teamId: string; name: string; jersey: number | null }[]>`
      SELECT l.season_team_id AS "teamId",concat_ws(' ',p.first_name,p.paternal_surname,p.maternal_surname) AS name,l.jersey_number AS jersey
      FROM sports_management.lineups l JOIN sports_management.player_registrations pr ON pr.id=l.registration_id
      JOIN sports_management.people p ON p.id=pr.person_id WHERE l.match_report_id=${report.id}::uuid AND l.is_starter
      ORDER BY l.jersey_number NULLS LAST,l.id`;
    const teams = await tx.matches.findUniqueOrThrow({ where: { id: matchId }, select: { home_team_id: true, away_team_id: true } });
    const roster = (teamId: string) => lineups.filter(row => row.teamId === teamId).map(row => row.jersey == null ? row.name : `${row.jersey} · ${row.name}`);
    publicMatch = { id: match.id, category: meta.category, round: `Jornada ${meta.matchday}`, home: meta.home, away: meta.away,
      date: match.starts_at?.toISOString() ?? null, venue: meta.venue, status: "Finalizado", homeScore: result.home_score, awayScore: result.away_score,
      events: events.filter(event => event.team && ["GOAL", "OWN_GOAL", "ASSIST", "CAUTION", "SENDING_OFF", "SUBSTITUTION", "INJURY"].includes(event.code)).map(event => ({ id: event.id, minute: event.minute, ...(event.second == null ? {} : { second: event.second }), code: event.code, label: event.label, team: event.team!, ...(event.player ? { player: event.player } : {}) })),
      lineups: { home: roster(teams.home_team_id), away: roster(teams.away_team_id) } };
  }
  const approvedSchedule = await tx.publications.findFirst({ where: { match_id: matchId, type: "SCHEDULE", status: "PUBLISHED" },
    orderBy: { published_at: "desc" }, select: { public_data: true } });
  const schedulePolicy = approvedSchedule?.public_data as { policy?: { venue?: boolean } } | undefined;
  // Si la programación ya se retiró tras el cierre, una corrección del resultado
  // conserva la decisión de ocultar la cancha de la última versión oficial.
  const previousResult = approvedSchedule ? null : await tx.publications.findFirst({
    where: { match_id: matchId, type: "RESULTS", status: "PUBLISHED" },
    orderBy: { published_at: "desc" }, select: { public_data: true },
  });
  const previousVenue = (previousResult?.public_data as { match?: { venue?: string | null } } | undefined)?.match?.venue;
  publicMatch.venue = previousVenue === null ? null : venueForOfficialResult(publicMatch.venue, schedulePolicy ?? null);
  if (publicMatch.homeScore == null || publicMatch.awayScore == null) throw new MatchPublicationError("OFFICIAL_SCORE_REQUIRED");
  const corrected = await tx.match_report_corrections.count({ where: { match_report_id: report.id } });
  if (corrected) publicMatch.status = "Resultado corregido por Secretaría; cronología original";
  return { leagueId: season.league_id, seasonId: match.season_id, snapshot: { formatVersion: 1, source: { reportId: report.id, reportVersion: report.version, resultVersion: result.version, matchVersion: match.version }, match: publicMatch } };
}

function sameSource(value: Prisma.JsonValue, snapshot: Snapshot) {
  const stored = value as unknown as Partial<Snapshot>;
  return stored.source?.reportId === snapshot.source.reportId && stored.source?.reportVersion === snapshot.source.reportVersion && stored.source?.resultVersion === snapshot.source.resultVersion && stored.source?.matchVersion === snapshot.source.matchVersion;
}

/** Llamar dentro de la transacción que hace oficial una corrección. Reutiliza la selección ya aprobada. */
export async function syncPublishedMatchInTransaction(tx: Prisma.TransactionClient, matchId: string, actorId: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${matchId}))::text`;
  const previous = await tx.publications.findFirst({ where: { match_id: matchId, type: "RESULTS", status: "PUBLISHED" }, orderBy: { published_at: "desc" }, select: { id:true, league_id:true, season_id:true, public_data:true, created_by:true, reviewed_by:true, published_by:true } });
  if (!previous?.reviewed_by || !previous.published_by) return null;
  const current = await buildOfficialMatchSnapshotInTransaction(tx, matchId);
  if (current.leagueId !== previous.league_id || current.seasonId !== previous.season_id) throw new MatchPublicationError("PUBLICATION_CONTEXT_CHANGED");
  if (sameSource(previous.public_data, current.snapshot)) return previous.id;
  await tx.$queryRaw`SELECT set_config('app.user_id', ${actorId}, true), set_config('app.reason', 'Sincronizar corrección oficial con publicación aprobada', true)`;
  await tx.publications.update({ where:{id:previous.id}, data:{status:"WITHDRAWN"}, select:{id:true} });
  const updated = await tx.publications.create({ data: { league_id: current.leagueId, season_id: current.seasonId, type:"RESULTS", match_id:matchId, status:"PUBLISHED", public_data:current.snapshot as unknown as Prisma.InputJsonValue, source_ref:current.snapshot.source, previous_publication_id:previous.id, created_by:previous.created_by, reviewed_by:previous.reviewed_by, published_by:previous.published_by, published_at:new Date() }, select:{id:true} });
  return updated.id;
}

/** La aprobación explícita del seguimiento en vivo autoriza sustituirlo por el resultado oficial. */
export async function publishOfficialFromLiveApprovalInTransaction(tx: Prisma.TransactionClient, matchId: string, actorId: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${matchId}))::text`;
  const existing = await tx.publications.findFirst({ where: { match_id: matchId, type: "RESULTS", status: "PUBLISHED" }, select: { id: true } });
  if (existing) return existing.id;
  // Una revisión específica del resultado tiene prioridad sobre la política general de seguimiento.
  const pending = await tx.publications.findFirst({ where: { match_id: matchId, type: "RESULTS", status: { in: ["DRAFT", "REVIEW"] } }, select: { id: true } });
  if (pending) return null;
  const approved = await tx.publications.findFirst({ where: { match_id: matchId, type: "SCHEDULE", status: "PUBLISHED" }, orderBy: { published_at: "desc" },
    select: { league_id: true, season_id: true, public_data: true, created_by: true, reviewed_by: true, published_by: true } });
  const policy = approved?.public_data as { policy?: { liveEvents?: boolean } } | undefined;
  if (!approved || policy?.policy?.liveEvents !== true || !approved.reviewed_by || !approved.published_by) return null;
  // Ni quien capturó ni quien confirmó la cédula puede figurar como publicador.
  const report = await tx.match_reports.findUnique({ where: { match_id: matchId }, select: { captured_by: true } });
  if (!report) return null;
  const people = await tx.users.findMany({ where: { id: { in: [...new Set([actorId, report.captured_by, approved.published_by])] } }, select: { id: true, person_id: true } });
  const publisher = people.find(person => person.id === approved.published_by);
  if (!publisher || [actorId, report.captured_by].some(id => people.find(person => person.id === id)?.person_id === publisher.person_id)) return null;
  const current = await buildOfficialMatchSnapshotInTransaction(tx, matchId);
  if (current.leagueId !== approved.league_id || current.seasonId !== approved.season_id) throw new MatchPublicationError("PUBLICATION_CONTEXT_CHANGED");
  await tx.$queryRaw`SELECT set_config('app.user_id', ${actorId}, true), set_config('app.reason', 'Publicar resultado oficial bajo política de seguimiento en vivo aprobada', true)`;
  const published = await tx.publications.create({ data: { league_id: current.leagueId, season_id: current.seasonId, match_id: matchId, type: "RESULTS", status: "PUBLISHED",
    public_data: current.snapshot as unknown as Prisma.InputJsonValue, source_ref: current.snapshot.source, created_by: approved.created_by, reviewed_by: approved.reviewed_by,
    published_by: approved.published_by, published_at: new Date() }, select: { id: true } });
  return published.id;
}

export async function proposeMatchPublication(actorId: string, matchId: string) {
  return getPrisma().$transaction(async tx => {
    if (!z.uuid().safeParse(matchId).success) throw new MatchPublicationError("INVALID_MATCH");
    const match = await tx.matches.findUnique({ where: { id: matchId }, select: { season_id: true } });
    if (!match) throw new MatchPublicationError("INVALID_MATCH");
    const season = await tx.seasons.findUniqueOrThrow({ where: { id: match.season_id }, select: { league_id: true } });
    await assertPortalAuthority(tx, actorId, "CREATE", { leagueId: season.league_id, seasonId: match.season_id, matchId });
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${matchId}))::text`;
    const lockedSource = await buildOfficialMatchSnapshotInTransaction(tx, matchId);
    const previous = await tx.publications.findMany({ where: { match_id: matchId, type: "RESULTS" }, select: { id: true, status: true, public_data: true }, orderBy: { created_at: "desc" } });
    const duplicate = previous.find(row => row.status !== "WITHDRAWN" && sameSource(row.public_data, lockedSource.snapshot) && isDeepStrictEqual(row.public_data, lockedSource.snapshot));
    if (duplicate) return duplicate.id;
    const pending = previous.some(row => ["DRAFT", "REVIEW"].includes(row.status));
    if (pending) throw new MatchPublicationError("PENDING_PUBLICATION_EXISTS");
    await tx.$queryRaw`SELECT set_config('app.user_id', ${actorId}, true), set_config('app.reason', 'Proponer resultado oficial para publicación', true)`;
    const created = await tx.publications.create({ data: { league_id: lockedSource.leagueId, season_id: lockedSource.seasonId, type: "RESULTS", match_id: matchId, status: "DRAFT", public_data: lockedSource.snapshot as unknown as Prisma.InputJsonValue, source_ref: lockedSource.snapshot.source, created_by: actorId }, select: { id: true } });
    return created.id;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function approveMatchPublication(actorId: string, publicationId: string) {
  if (!z.uuid().safeParse(publicationId).success) throw new MatchPublicationError("INVALID_PUBLICATION");
  return getPrisma().$transaction(async tx => {
    const publication = await tx.publications.findUnique({ where: { id: publicationId }, select: { id: true, match_id: true, type: true, status: true, public_data: true, source_ref: true, league_id: true, season_id: true } });
    if (!publication || publication.type !== "RESULTS" || !publication.match_id || !publication.season_id) throw new MatchPublicationError("PUBLICATION_NOT_FOUND");
    await assertPortalAuthority(tx, actorId, "APPROVE", { leagueId: publication.league_id, seasonId: publication.season_id, matchId: publication.match_id });
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${publication.match_id}))::text`;
    const current = await buildOfficialMatchSnapshotInTransaction(tx, publication.match_id);
    if (!publicationSourceMatches(publication.source_ref, publication.public_data, current.snapshot)) throw new MatchPublicationError("SOURCE_CHANGED");
    if (publication.status === "REVIEW") return publication.id;
    if (publication.status !== "DRAFT") throw new MatchPublicationError("PUBLICATION_STATE_CHANGED");
    await tx.$queryRaw`SELECT set_config('app.user_id', ${actorId}, true), set_config('app.reason', 'Aprobar revisión del resultado oficial', true)`;
    await tx.publications.update({ where: { id: publication.id }, data: { status: "REVIEW", reviewed_by: actorId }, select: { id: true } });
    return publication.id;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function publishMatchPublication(actorId: string, publicationId: string) {
  if (!z.uuid().safeParse(publicationId).success) throw new MatchPublicationError("INVALID_PUBLICATION");
  return getPrisma().$transaction(async tx => {
    const publication = await tx.publications.findUnique({ where: { id: publicationId }, select: { id: true, match_id: true, type: true, status: true, public_data: true, source_ref: true, league_id: true, season_id: true, created_by: true, reviewed_by: true } });
    if (!publication || publication.type !== "RESULTS" || !publication.match_id || !publication.season_id) throw new MatchPublicationError("PUBLICATION_NOT_FOUND");
    await assertPortalAuthority(tx, actorId, "PUBLISH", { leagueId: publication.league_id, seasonId: publication.season_id, matchId: publication.match_id });
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${publication.match_id}))::text`;
    const current = await buildOfficialMatchSnapshotInTransaction(tx, publication.match_id);
    if (!publicationSourceMatches(publication.source_ref, publication.public_data, current.snapshot)) throw new MatchPublicationError("SOURCE_CHANGED");
    if (publication.status === "PUBLISHED") return publication.id;
    if (publication.status !== "REVIEW" || !publication.reviewed_by) throw new MatchPublicationError("APPROVAL_REQUIRED");
    const people = await tx.users.findMany({ where: { id: { in: [actorId, publication.created_by] } }, select: { id: true, person_id: true } });
    if (people.length !== 2 || people[0].person_id === people[1].person_id) throw new AuthorizationError();
    const previous = await tx.publications.findFirst({ where: { match_id: publication.match_id, type: "RESULTS", published_at: { not: null } }, orderBy: { published_at: "desc" }, select: { id: true } });
    await tx.$queryRaw`SELECT set_config('app.user_id', ${actorId}, true), set_config('app.reason', 'Publicar resultado oficial aprobado', true)`;
    await tx.publications.updateMany({ where: { match_id: publication.match_id, type: "RESULTS", status: "PUBLISHED" }, data: { status: "WITHDRAWN" } });
    await tx.publications.update({ where: { id: publication.id }, data: { status: "PUBLISHED", published_by: actorId, published_at: new Date(), previous_publication_id: previous?.id ?? null }, select: { id: true } });
    return publication.id;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function listMatchPublicationsForActor(actorId: string) {
  return getPrisma().$transaction(async tx => {
    const grants = await portalGrants(tx, actorId);
    if (!grants.length) throw new AuthorizationError();
    const leagueIds = [...new Set(grants.flatMap(grant => grant.leagueId ? [grant.leagueId] : []))];
    const global = grants.some(grant => !grant.leagueId && !grant.clubId && !grant.contextOnly);
    const rows = await tx.publications.findMany({ where: { type: "RESULTS", ...(global ? {} : { league_id: { in: leagueIds } }) }, orderBy: { created_at: "desc" }, take: 50, select: { id: true, league_id: true, status: true, created_at: true, public_data: true } });
    return rows.map(row => ({ id: row.id, leagueId: row.league_id, status: row.status, createdAt: row.created_at.toISOString(), match: (row.public_data as unknown as Snapshot).match, resultVersion:(row.public_data as unknown as Snapshot).source.resultVersion }));
  });
}

export async function listOfficialMatchesForPortal(actorId: string) {
  return getPrisma().$transaction(async tx => {
    const grants = await portalGrants(tx, actorId, ["CREATE"]);
    if (!grants.length) return [];
    const global = grants.some(grant => !grant.leagueId && !grant.clubId && !grant.contextOnly);
    const leagueIds = grants.flatMap(grant => grant.leagueId ? [grant.leagueId] : []);
    const filter = global ? Prisma.empty : Prisma.sql`AND s.league_id IN (${Prisma.join((leagueIds.length ? leagueIds : ["00000000-0000-0000-0000-000000000000"]).map(id => Prisma.sql`${id}::uuid`))})`;
    return tx.$queryRaw<{ id: string; leagueId: string; home: string; away: string; season: string; matchday: number }[]>`
      SELECT m.id, s.league_id AS "leagueId", ht.name AS home, at.name AS away, s.name AS season, md.number AS matchday
      FROM sports_management.matches m
      JOIN sports_management.seasons s ON s.id=m.season_id
      JOIN sports_management.match_statuses ms ON ms.id=m.status_id
      JOIN sports_management.match_reports mr ON mr.match_id=m.id
      JOIN sports_management.matchdays md ON md.id=m.matchday_id
      JOIN sports_management.season_teams h ON h.id=m.home_team_id JOIN sports_management.teams ht ON ht.id=h.team_id
      JOIN sports_management.season_teams a ON a.id=m.away_team_id JOIN sports_management.teams at ON at.id=a.team_id
      WHERE m.deleted_at IS NULL AND ms.code='FINISHED' AND mr.status='CONFIRMED' ${filter}
      ORDER BY mr.confirmed_at DESC LIMIT 50`;
  });
}

export async function canAccessMatchPublications(actorId: string) {
  return getPrisma().$transaction(async tx => {
    return (await portalGrants(tx, actorId)).length > 0;
  });
}
