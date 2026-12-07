import { randomUUID } from "node:crypto";
import nextEnv from "@next/env";
import { Prisma } from "@prisma/client";
import { readDevelopmentSeedDatabaseUrl } from "../prisma/seed-env";
import { getPrisma } from "../src/server/db/prisma";

// Datos sintéticos y repetibles para comparar ligas en gestor_ligas_dev.
nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error() {} });
readDevelopmentSeedDatabaseUrl();
const db = getPrisma();

async function main() {
  const [target] = await db.$queryRaw<{ name: string; managed: boolean }[]>`SELECT current_database()::text AS name, to_regnamespace('auth') IS NOT NULL OR to_regnamespace('storage') IS NOT NULL AS managed`;
  if (target?.name !== "gestor_ligas_dev" || target.managed) throw new Error("LOCAL_ONLY");
  const actor = await db.users.findFirstOrThrow({ where: { username: "demo-admin" }, select: { id: true } });
  const creator = await db.users.findFirstOrThrow({ where: { username: "demo-programador" }, select: { id: true } });
  const publisher = await db.users.findFirstOrThrow({ where: { username: "demo-secretario" }, select: { id: true } });
  const scheduled = await db.match_statuses.findUniqueOrThrow({ where: { code: "SCHEDULED" }, select: { id: true } });
  const published: string[] = [];

  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT set_config('app.user_id', ${actor.id}, true), set_config('app.reason', 'Calendario sintético para comparar ligas en el portal local', true)`;
    const league = await tx.leagues.findFirstOrThrow({ where: { name: "DEMO Liga de contraste" }, select: { id: true } });
    const season = await tx.seasons.findFirstOrThrow({ where: { league_id: league.id, name: "DEMO Temporada 2026" }, select: { id: true, sport_id: true } });
    let rule = await tx.competition_rules.findFirst({ where: { season_id: season.id }, select: { id: true } });
    rule ??= await tx.competition_rules.create({ data: { season_id: season.id, version_number: 1, status: "APPROVED", approved_by: actor.id, approved_at: new Date() }, select: { id: true } });
    let category = await tx.categories.findFirst({ where: { league_id: league.id, name: "Primera División" }, select: { id: true } });
    category ??= await tx.categories.create({ data: { league_id: league.id, sport_id: season.sport_id, name: "Primera División" }, select: { id: true } });
    let seasonCategory = await tx.season_categories.findFirst({ where: { season_id: season.id, category_id: category.id }, select: { id: true } });
    seasonCategory ??= await tx.season_categories.create({ data: { season_id: season.id, category_id: category.id, competition_rule_id: rule.id, hierarchy_order: 1, type: "OPEN", age_cutoff_date: new Date("2026-01-01T00:00:00.000Z") }, select: { id: true } });
    let group = await tx.groups.findFirst({ where: { season_category_id: seasonCategory.id, name: "A" }, select: { id: true } });
    group ??= await tx.groups.create({ data: { season_id: season.id, season_category_id: seasonCategory.id, name: "A" }, select: { id: true } });
    const names = ["Atlético Morelia", "Venados", "Correcaminos", "Mineros"];
    const teams: { id: string; name: string }[] = [];
    for (const [index, name] of names.entries()) {
      const reference = `PORTAL-CONTRASTE-${index + 1}`;
      let club = await tx.clubs.findUnique({ where: { reference_number: reference }, select: { id: true } });
      club ??= await tx.clubs.create({ data: { league_id: league.id, reference_number: reference, name }, select: { id: true } });
      const affiliationRef = `${reference}-AF`;
      if (!await tx.club_affiliations.findUnique({ where: { reference_number: affiliationRef }, select: { id: true } })) {
        await tx.club_affiliations.create({ data: { season_id: season.id, club_id: club.id, league_id: league.id, reference_number: affiliationRef, uniform_colors: "Demostración", status: "APPROVED", requested_by: actor.id, reviewed_by: actor.id, reviewed_at: new Date() } });
      }
      let team = await tx.teams.findUnique({ where: { reference_number: `${reference}-T` }, select: { id: true, name: true } });
      team ??= await tx.teams.create({ data: { club_id: club.id, reference_number: `${reference}-T`, name }, select: { id: true, name: true } });
      let enrolled = await tx.season_teams.findFirst({ where: { season_id: season.id, team_id: team.id }, select: { id: true } });
      enrolled ??= await tx.season_teams.create({ data: { season_id: season.id, team_id: team.id, club_id: club.id, group_id: group.id, season_category_id: seasonCategory.id, status: "REGISTERED" }, select: { id: true } });
      teams.push({ id: enrolled.id, name: team.name });
    }
    let matchday = await tx.matchdays.findFirst({ where: { season_id: season.id, number: 1 }, select: { id: true } });
    matchday ??= await tx.matchdays.create({ data: { season_id: season.id, number: 1, start_date: new Date("2026-12-10T00:00:00.000Z"), end_date: new Date("2026-12-12T00:00:00.000Z") }, select: { id: true } });
    let venue = await tx.venues.findFirst({ where: { league_id: league.id, code: "PORTAL-DEMO" }, select: { id: true, name: true } });
    venue ??= await tx.venues.create({ data: { league_id: league.id, code: "PORTAL-DEMO", name: "Estadio Morelos", address: "Morelia, Michoacán" }, select: { id: true, name: true } });
    if (!await tx.venue_availability.findFirst({ where: { venue_id: venue.id, type: "AVAILABLE" }, select: { id: true } })) {
      await tx.venue_availability.create({ data: { venue_id: venue.id, starts_at: new Date("2026-12-10T00:00:00.000Z"), ends_at: new Date("2026-12-13T00:00:00.000Z"), type: "AVAILABLE", reason: "Calendario sintético del portal local" } });
    }
    for (const [index, [home, away]] of [[teams[0], teams[1]], [teams[2], teams[3]]].entries()) {
      const number = `PORTAL-CONTRASTE-${index + 1}`;
      const date = new Date(Date.UTC(2026, 11, 10 + index, 20, 0));
      let match = await tx.matches.findFirst({ where: { season_id: season.id, number }, select: { id: true, version: true } });
      match ??= await tx.matches.create({ data: { season_id: season.id, group_id: group.id, matchday_id: matchday.id, number, home_team_id: home.id, away_team_id: away.id, venue_id: venue.id, starts_at: date, ends_at: new Date(date.getTime() + 90 * 60_000), reserved_until: new Date(date.getTime() + 90 * 60_000), status_id: scheduled.id }, select: { id: true, version: true } });
      if (await tx.publications.findFirst({ where: { match_id: match.id, type: "SCHEDULE", status: "PUBLISHED" }, select: { id: true } })) continue;
      const source = { matchVersion: match.version, proposalId: randomUUID(), proposalVersion: 1 };
      const snapshot = { formatVersion: 1, source, policy: { venue: true, liveEvents: false }, match: { id: match.id, category: "Primera División", round: "Jornada 1", home: home.name, away: away.name, date: date.toISOString(), venue: venue.name, status: "Programado" } };
      await tx.publications.create({ data: { league_id: league.id, season_id: season.id, match_id: match.id, type: "SCHEDULE", status: "PUBLISHED", public_data: snapshot, source_ref: source, created_by: creator.id, reviewed_by: actor.id, published_by: publisher.id, published_at: new Date() } });
      published.push(`${league.id}:${number}`);
    }
  }, { timeout: 120000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT set_config('app.user_id', ${actor.id}, true), set_config('app.reason', 'Partido sintético para comparar ligas en el portal local', true)`;
    const league = await tx.leagues.findFirstOrThrow({ where: { name: "DEMO Liga de Fútbol Morelia" }, select: { id: true } });
    const season = await tx.seasons.findFirstOrThrow({ where: { league_id: league.id, name: "DEMO Liguilla 2030" }, select: { id: true } });
    const existing = await tx.matches.findFirstOrThrow({ where: { season_id: season.id, group_id: { not: undefined } }, select: { group_id: true, matchday_id: true } });
    const teams = await tx.season_teams.findMany({ where: { season_id: season.id, group_id: existing.group_id }, take: 2, select: { id: true, teams: { select: { name: true } } } });
    if (teams.length < 2) throw new Error("MORELIA_TEAMS_MISSING");
    const group = await tx.groups.findUniqueOrThrow({ where: { id: existing.group_id }, select: { season_categories: { select: { categories: { select: { name: true } } } } } });
    const number = "PORTAL-MORELIA-1";
    const date = new Date("2030-06-01T20:00:00.000Z");
    let venue = await tx.venues.findFirst({ where: { league_id: league.id, code: "PORTAL-MORELIA" }, select: { id: true, name: true } });
    venue ??= await tx.venues.create({ data: { league_id: league.id, code: "PORTAL-MORELIA", name: "Campo Deportivo Morelia", address: "Morelia, Michoacán" }, select: { id: true, name: true } });
    if (!await tx.venue_availability.findFirst({ where: { venue_id: venue.id, type: "AVAILABLE" }, select: { id: true } })) {
      await tx.venue_availability.create({ data: { venue_id: venue.id, starts_at: new Date("2030-06-01T00:00:00.000Z"), ends_at: new Date("2030-06-02T00:00:00.000Z"), type: "AVAILABLE", reason: "Calendario sintético del portal local" } });
    }
    let match = await tx.matches.findFirst({ where: { season_id: season.id, number }, select: { id: true, version: true } });
    match ??= await tx.matches.create({ data: { season_id: season.id, group_id: existing.group_id, matchday_id: existing.matchday_id, number, home_team_id: teams[0].id, away_team_id: teams[1].id, venue_id: venue.id, starts_at: date, ends_at: new Date(date.getTime() + 90 * 60_000), reserved_until: new Date(date.getTime() + 90 * 60_000), status_id: scheduled.id }, select: { id: true, version: true } });
    if (await tx.publications.findFirst({ where: { match_id: match.id, type: "SCHEDULE", status: "PUBLISHED" }, select: { id: true } })) return;
    const source = { matchVersion: match.version, proposalId: randomUUID(), proposalVersion: 1 };
    const snapshot = { formatVersion: 1, source, policy: { venue: true, liveEvents: false }, match: { id: match.id, category: group.season_categories.categories.name, round: "Jornada 1", home: teams[0].teams.name, away: teams[1].teams.name, date: date.toISOString(), venue: venue.name, status: "Programado" } };
    await tx.publications.create({ data: { league_id: league.id, season_id: season.id, match_id: match.id, type: "SCHEDULE", status: "PUBLISHED", public_data: snapshot, source_ref: source, created_by: creator.id, reviewed_by: actor.id, published_by: publisher.id, published_at: new Date() } });
    published.push(`${league.id}:${number}`);
  }, { timeout: 120000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  console.log(JSON.stringify({ localOnly: true, added: published }));
}

try { await main(); } finally { await db.$disconnect(); }
