import nextEnv from "@next/env";
import { readDevelopmentSeedDatabaseUrl } from "../prisma/seed-env";
import { getPrisma } from "../src/server/db/prisma";
import { getReportPage } from "../src/features/match-reports/server/service";
import { syncLiveScheduleInTransaction } from "../src/features/public-portal/server/schedule-publications";
import { readPublicFootball } from "../src/features/public-portal/server/public-read";

nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error() {} });
readDevelopmentSeedDatabaseUrl();
const db = getPrisma();
const matchId = "e7943b9f-428c-4c1f-862b-c34b0ba35fac";
try {
  const [target] = await db.$queryRaw<{ name: string; managed: boolean }[]>`SELECT current_database()::text AS name, to_regnamespace('auth') IS NOT NULL OR to_regnamespace('storage') IS NOT NULL AS managed`;
  if (target?.name !== "gestor_ligas_dev" || target.managed) throw new Error("LOCAL_ONLY");
  const actor = await db.users.findFirstOrThrow({ where: { username: "premier-capturista" }, select: { id: true } });
  const page = await getReportPage(actor.id, matchId);
  if (page.match.home.name !== "Manchester United" || page.match.away.name !== "Arsenal" || !page.report.lineupsLock) throw new Error("WRONG_DEMO_REPORT");
  const id = await db.$transaction(tx => syncLiveScheduleInTransaction(tx, actor.id, page), { timeout: 30000 });
  if (!id) throw new Error("PUBLICATION_NOT_UPDATED");
  const league = await db.leagues.findFirstOrThrow({ where: { name: "Premier League · Demostración" }, select: { id: true } });
  const publicView = await readPublicFootball(league.id);
  if (publicView.kind !== "published") throw new Error("PUBLIC_VIEW_EMPTY");
  const match = publicView.data.matches.find(row => row.id === matchId);
  if (!match || match.lineups?.home.length !== 11 || match.lineups.away.length !== 11 || match.pitches?.home.slots.length !== 11 || match.pitches.away.slots.length !== 11) throw new Error("PUBLIC_LINEUPS_INCOMPLETE");
  console.log(JSON.stringify({ publicationId: id, match: `${match.home} vs. ${match.away}`, status: match.status, homePlayers: match.lineups.home.length, awayPlayers: match.lineups.away.length, events: match.events?.length ?? 0 }));
} finally { await db.$disconnect(); }
