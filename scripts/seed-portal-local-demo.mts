import { randomUUID } from "node:crypto";
import nextEnv from "@next/env";
import { Prisma } from "@prisma/client";
import { readDevelopmentSeedDatabaseUrl } from "../prisma/seed-env";
import { DEMO_PASSWORD } from "../prisma/seed-demo-data";
import { getPrisma } from "../src/server/db/prisma";
import { hashPassword } from "../src/server/auth/password";
import { proposeMatchPublication, approveMatchPublication, publishMatchPublication } from "../src/features/public-portal/server/match-publications";
import { readPublicFootball } from "../src/features/public-portal/server/public-read";

// Escenario ficticio, repetible y limitado a gestor_ligas_dev en localhost.
nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error() {} });
readDevelopmentSeedDatabaseUrl();
const db = getPrisma();
const accounts = [
  { username: "premier-programador", first: "Programador", role: "SCHEDULER" },
  { username: "premier-presidencia", first: "Presidencia", role: "EXECUTIVE_PRESIDENT" },
  { username: "premier-secretaria", first: "Secretaría", role: "SECRETARY" },
  { username: "premier-arbitro", first: "Árbitro", role: "REFEREE" },
] as const;

try {
  const hash = await hashPassword(DEMO_PASSWORD);
  const setup = await db.$transaction(async tx => {
    const [target] = await tx.$queryRaw<{ name: string; managed: boolean }[]>`SELECT current_database()::text AS name, to_regnamespace('auth') IS NOT NULL OR to_regnamespace('storage') IS NOT NULL AS managed`;
    if (target?.name !== "gestor_ligas_dev" || target.managed) throw new Error("LOCAL_ONLY");
    const league = await tx.leagues.findFirstOrThrow({ where: { name: "Premier League · Demostración" }, select: { id: true } });
    const season = await tx.seasons.findFirstOrThrow({ where: { league_id: league.id, name: "Temporada 2026/27 · Demo" }, select: { id: true } });
    const actor = await tx.users.findFirstOrThrow({ where: { username: "demo-admin" }, select: { id: true } });
    await tx.$queryRaw`SELECT set_config('app.user_id', ${actor.id}, true), set_config('app.reason', 'Escenario ficticio local de portal público', true)`;
    const ids: Record<string, string> = {};
    for (const account of accounts) {
      const role = await tx.roles.findUniqueOrThrow({ where: { code: account.role }, select: { id: true } });
      let user = await tx.users.findFirst({ where: { username: account.username }, select: { id: true } });
      if (!user) {
        const person = await tx.people.create({ data: { first_name: account.first, paternal_surname: "Demo" }, select: { id: true } });
        user = await tx.users.create({ data: { person_id: person.id, username: account.username, email: `${account.username}@demo.example.test`, password_hash: hash, is_active: true, must_change_password: false }, select: { id: true } });
      }
      const existing = await tx.user_roles.findFirst({ where: { user_id: user.id, role_id: role.id, league_id: league.id }, select: { id: true } });
      if (!existing) await tx.user_roles.create({ data: { user_id: user.id, role_id: role.id, league_id: league.id } });
      ids[account.role] = user.id;
    }
    const matches = await tx.$queryRaw<{ id: string; home_team_id: string; away_team_id: string; matchday_id: string; starts_at: Date; venue_id: string | null; number: string; category: string }[]>`
      SELECT m.id,m.home_team_id,m.away_team_id,m.matchday_id,m.starts_at,m.venue_id,m.number,c.name AS category
      FROM sports_management.matches m JOIN sports_management.groups g ON g.id=m.group_id
      JOIN sports_management.season_categories sc ON sc.id=g.season_category_id JOIN sports_management.categories c ON c.id=sc.category_id
      WHERE m.season_id=${season.id}::uuid AND m.deleted_at IS NULL ORDER BY c.name,m.number LIMIT 8`;
    const finished = await tx.match_statuses.findUniqueOrThrow({ where: { code: "FINISHED" }, select: { id: true } });
    const goal = await tx.event_types.findFirstOrThrow({ where: { code: "GOAL" }, select: { id: true } });
    const scores = [[2,1],[1,1],[3,0],[0,2],[2,2],[1,0],[1,2],[2,0]];
    const publish: string[] = [];
    for (const [index, match] of matches.entries()) {
      if (await tx.match_reports.findUnique({ where: { match_id: match.id }, select: { id: true } })) { publish.push(match.id); continue; }
      const date = new Date(Date.UTC(2026, 10, 7 + index, 14, 0));
      const [homeScore, awayScore] = scores[index];
      const nowMatch = await tx.matches.update({ where: { id: match.id }, data: { starts_at: date, ends_at: new Date(date.getTime()+90*60_000), reserved_until: new Date(date.getTime()+105*60_000), status_id: finished.id, version: { increment: 1 } }, select: { version: true } });
      const report = await tx.match_reports.create({ data: { match_id: match.id, client_id: randomUUID(), captured_by: ids.REFEREE, source: "PAPER", status: "CONFIRMED", confirmed_at: new Date(date.getTime()+2*60*60_000), version: 1, draft_data: { demo: "Escenario sintético local; nombres de personas ficticios" } }, select: { id: true } });
      await tx.match_results.create({ data: { match_id: match.id, home_score: homeScore, away_score: awayScore, source: "MATCH_REPORT", validated_by: ids.SECRETARY, reason: "Resultado ficticio de demostración local" } });
      const lineupByTeam = new Map<string, { id: string }[]>();
      for (const teamId of [match.home_team_id,match.away_team_id]) {
        const regs = await tx.player_registrations.findMany({ where: { season_team_id: teamId, status: "ACTIVE" }, orderBy: { jersey_number: "asc" }, take: 11, select: { id: true, jersey_number: true } });
        const lineup: { id: string }[] = [];
        for (const reg of regs) lineup.push(await tx.lineups.create({ data: { match_report_id: report.id, registration_id: reg.id, season_team_id: teamId, jersey_number: reg.jersey_number, is_starter: true, validated_by: ids.REFEREE }, select: { id: true } }));
        lineupByTeam.set(teamId,lineup);
      }
      let minute = 12;
      for (const [teamId, count] of [[match.home_team_id,homeScore],[match.away_team_id,awayScore]] as const) {
        const lineup = lineupByTeam.get(teamId) ?? [];
        for (let n=0;n<count;n++) await tx.match_events.create({ data: { match_report_id: report.id, event_type_id: goal.id, season_team_id: teamId, lineup_id: lineup[n%lineup.length]?.id, period_number: minute<=45?1:2, minute, description: "Gol ficticio de demostración" } });
        minute += 19;
      }
      publish.push(match.id);
    }
    return { leagueId: league.id, seasonId: season.id, ids, matches: publish };
  }, { timeout: 120000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  const publicationStates: string[] = [];
  for (const [index, matchId] of setup.matches.entries()) {
    const publication = await proposeMatchPublication(setup.ids.SCHEDULER, matchId);
    const status = (await db.publications.findUniqueOrThrow({ where: { id: publication }, select: { status: true } })).status;
    if (index < 7 && status === "DRAFT") await approveMatchPublication(setup.ids.EXECUTIVE_PRESIDENT, publication);
    if (index < 6 && status !== "PUBLISHED") await publishMatchPublication(setup.ids.SECRETARY, publication);
    publicationStates.push(index < 6 ? "PUBLISHED" : index === 6 ? "REVIEW" : "DRAFT");
  }
  const standingCount = await db.$transaction(async tx => {
    const [context] = await tx.$queryRaw<{ groupId: string; matchdayId: string; ruleId: string }[]>`
      SELECT g.id AS "groupId", m.matchday_id AS "matchdayId",sc.competition_rule_id AS "ruleId"
      FROM sports_management.matches m JOIN sports_management.groups g ON g.id=m.group_id
      JOIN sports_management.season_categories sc ON sc.id=g.season_category_id WHERE m.id=${setup.matches[0]}::uuid`;
    const existing = await tx.publications.findFirst({ where: { league_id: setup.leagueId, type: "STANDINGS", status: "PUBLISHED" }, select: { id: true, public_data: true } });
    if (existing) return ((existing.public_data as { standings?: unknown[] }).standings ?? []).length;
    await tx.$queryRaw`SELECT set_config('app.user_id', ${setup.ids.EXECUTIVE_PRESIDENT}, true), set_config('app.reason', 'Tabla oficial ficticia para portal local', true)`;
    const teams = await tx.$queryRaw<{ id: string; name: string }[]>`
      SELECT st.id,t.name FROM sports_management.season_teams st JOIN sports_management.teams t ON t.id=st.team_id
      WHERE st.group_id=${context.groupId}::uuid ORDER BY t.name`;
    const results = await tx.$queryRaw<{ home: string; away: string; homeScore: number; awayScore: number }[]>`
      SELECT m.home_team_id AS home,m.away_team_id AS away,r.home_score AS "homeScore",r.away_score AS "awayScore"
      FROM sports_management.matches m JOIN sports_management.match_results r ON r.match_id=m.id
      WHERE m.group_id=${context.groupId}::uuid AND r.counts_in_standings=true`;
    const table = teams.map(t => ({ id:t.id,team:t.name,pj:0,pg:0,pe:0,pp:0,gf:0,gc:0,dg:0,points:0 }));
    const byId = new Map(table.map(t => [t.id,t]));
    for (const result of results) {
      const home=byId.get(result.home),away=byId.get(result.away);
      if (!home || !away) continue;
      home.pj++;away.pj++;home.gf+=result.homeScore;home.gc+=result.awayScore;away.gf+=result.awayScore;away.gc+=result.homeScore;
      if (result.homeScore>result.awayScore) { home.pg++;home.points+=3;away.pp++; }
      else if (result.homeScore<result.awayScore) { away.pg++;away.points+=3;home.pp++; }
      else { home.pe++;away.pe++;home.points++;away.points++; }
    }
    for (const row of table) row.dg=row.gf-row.gc;
    table.sort((a,b)=>b.points-a.points||b.dg-a.dg||b.gf-a.gf||a.team.localeCompare(b.team));
    const version=await tx.standing_versions.create({ data: { season_id:setup.seasonId,group_id:context.groupId,matchday_id:context.matchdayId,competition_rule_id:context.ruleId,version_number:1,status:"VALIDATED",validated_by:setup.ids.EXECUTIVE_PRESIDENT },select:{id:true} });
    for (const [index,row] of table.entries()) await tx.standing_entries.create({ data: { standing_version_id:version.id,group_id:context.groupId,season_id:setup.seasonId,season_team_id:row.id,rank:index+1,played:row.pj,won:row.pg,drawn:row.pe,lost:row.pp,score_for:row.gf,score_against:row.gc,points:row.points } });
    await tx.publications.create({ data: { league_id:setup.leagueId,season_id:setup.seasonId,type:"STANDINGS",standing_version_id:version.id,status:"PUBLISHED",public_data:{formatVersion:1,source:{standingVersionId:version.id},standings:table.map(({id,...row},index)=>({position:index+1,...row}))},created_by:setup.ids.SCHEDULER,reviewed_by:setup.ids.EXECUTIVE_PRESIDENT,published_by:setup.ids.SECRETARY,published_at:new Date() } });
    return table.length;
  }, { timeout: 120000 });
  const publicView = await readPublicFootball();
  console.log(JSON.stringify({ league: "Premier League · Demostración", accounts: accounts.map(a => ({ username: a.username, role: a.role })), password: "DEMO_PASSWORD en prisma/seed-demo-data.ts", publications: publicationStates, publicMatches: publicView.kind === "published" ? publicView.data.matches.length : 0, publicStandingRows: publicView.kind === "published" ? publicView.data.standings.length : 0, standingRows: standingCount }));
} finally { await db.$disconnect(); }
