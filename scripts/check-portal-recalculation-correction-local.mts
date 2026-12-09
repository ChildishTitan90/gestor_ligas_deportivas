import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import nextEnv from "@next/env";
import { Prisma } from "@prisma/client";
import { readDevelopmentSeedDatabaseUrl } from "../prisma/seed-env";
import { getPrisma } from "../src/server/db/prisma";
import { calculateStandingsInTransaction, refreshPublishedStandingsInTransaction } from "../src/features/standings/server/service";
import { correctOfficialScoreInTransaction } from "../src/features/match-reports/server/official-score-correction";
import { readPublicFootball, readPublicFootballFrom } from "../src/features/public-portal/server/public-read";

nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error() {} });
readDevelopmentSeedDatabaseUrl();
const db = getPrisma();
const rollback = new Error("ROLLBACK_VERIFICATION");

try {
  const league = await db.leagues.findFirstOrThrow({ where: { name: "Premier League · Demostración" }, select: { id: true } });
  const secretary = await db.users.findFirstOrThrow({ where: { username: "premier-secretaria" }, select: { id: true } });
  const administrator = await db.users.findFirstOrThrow({ where: { username: "demo-admin" }, select: { id: true } });
  const initial = await readPublicFootball(league.id);
  assert.equal(initial.kind, "published");
  assert.ok(initial.data.standings.length > 0);
  const publishedTable = await db.publications.findFirstOrThrow({ where: { league_id: league.id, type: "STANDINGS", status: "PUBLISHED" }, select: { id: true, standing_version_id: true, public_data: true } });
  const resultPublication = await db.publications.findFirstOrThrow({ where: { league_id: league.id, type: "RESULTS", status: "PUBLISHED", match_id: { not: null } }, orderBy: { published_at: "desc" }, select: { id: true, match_id: true, public_data: true } });
  const matchId = resultPublication.match_id!;
  const match = await db.matches.findUniqueOrThrow({ where: { id: matchId }, select: { group_id: true, matchday_id: true, season_id: true } });
  const rules = await db.$queryRaw<{ id: string; status: string; approvedBy: string | null; parameters: number }[]>`
    SELECT cr.id,cr.status,cr.approved_by AS "approvedBy",count(p.id)::int AS parameters
    FROM sports_management.groups g JOIN sports_management.season_categories sc ON sc.id=g.season_category_id
    JOIN sports_management.competition_rules cr ON cr.id=sc.competition_rule_id
    LEFT JOIN sports_management.competition_rule_parameters p ON p.competition_rule_id=cr.id
    WHERE g.id=${match.group_id}::uuid GROUP BY cr.id`;
  assert.equal(rules.length, 1);
  assert.equal(rules[0].parameters, 0, "La prueba espera el reglamento ficticio de demostración sin parámetros.");
  const result = await db.match_results.findUniqueOrThrow({ where: { match_id: matchId }, select: { version: true, home_score: true, away_score: true } });
  const originalPublicationCount = await db.publications.count({ where: { match_id: matchId, type: "RESULTS" } });
  const originalCorrectionCount = await db.match_report_corrections.count({ where: { match_reports: { match_id: matchId } } });
  let verified = false;
  try {
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT set_config('app.user_id',${administrator.id},true),set_config('app.reason','Reglamento ficticio reversible para comprobar el portal',true)`;
      for (const [key, value] of Object.entries({ points: { win: 3, draw: 1, loss: 0 }, tieBreakers: ["POINTS", "GOAL_DIFFERENCE", "GOALS_FOR", "WINS"] }))
        await tx.competition_rule_parameters.create({ data: { competition_rule_id: rules[0].id, parameter_key: key, parameter_value: value, validated_by: administrator.id } });
      await tx.competition_rules.update({ where: { id: rules[0].id }, data: { status: "APPROVED", approved_by: administrator.id, approved_at: new Date() } });
      const recalculated = await calculateStandingsInTransaction(tx, administrator.id, { groupId: match.group_id, matchdayId: match.matchday_id });
      const stillPublished = await tx.publications.findUniqueOrThrow({ where: { id: publishedTable.id }, select: { standing_version_id: true, public_data: true, status: true } });
      assert.equal(stillPublished.status, "PUBLISHED");
      assert.equal(stillPublished.standing_version_id, publishedTable.standing_version_id);
      assert.deepEqual(stillPublished.public_data, publishedTable.public_data);
      assert.equal(await tx.publications.count({ where: { league_id: league.id, type: "STANDINGS", status: "PUBLISHED" } }), 1);

      const input = { matchId, operationId: randomUUID(), expectedResultVersion: result.version,
        homeScore: result.home_score + 1, awayScore: result.away_score, reason: "Corrección autorizada para comprobar la versión pública" };
      const corrected = await correctOfficialScoreInTransaction(tx, secretary.id, input);
      assert.equal(corrected.replayed, false);
      const latest = await tx.publications.findFirstOrThrow({ where: { match_id: matchId, type: "RESULTS", status: "PUBLISHED" }, orderBy: { published_at: "desc" }, select: { id: true, public_data: true, previous_publication_id: true } });
      const publicMatch = (latest.public_data as { match: { homeScore: number; awayScore: number; status: string }; source: { resultVersion: number } });
      assert.notEqual(latest.id, resultPublication.id);
      assert.equal(latest.previous_publication_id, resultPublication.id);
      assert.equal(publicMatch.match.homeScore, input.homeScore);
      assert.equal(publicMatch.match.awayScore, input.awayScore);
      assert.equal(publicMatch.source.resultVersion, result.version + 1);
      assert.match(publicMatch.match.status, /corregido/i);
      assert.equal((await tx.publications.findUniqueOrThrow({ where: { id: resultPublication.id }, select: { status: true } })).status, "WITHDRAWN");
      const replayed = await correctOfficialScoreInTransaction(tx, secretary.id, input);
      assert.equal(replayed.replayed, true);
      assert.equal(await tx.publications.count({ where: { match_id: matchId, type: "RESULTS" } }), originalPublicationCount + 1);
      assert.equal(await tx.match_report_corrections.count({ where: { match_reports: { match_id: matchId } } }), originalCorrectionCount + 1);
      const tableAfterCorrection = await tx.publications.findFirstOrThrow({ where: { type:'STANDINGS',status:'PUBLISHED',standing_versions:{group_id:match.group_id!} }, select: { id:true,previous_publication_id:true,public_data:true } });
      assert.notEqual(tableAfterCorrection.id,publishedTable.id);
      assert.equal(tableAfterCorrection.previous_publication_id,publishedTable.id);
      assert.notDeepEqual(tableAfterCorrection.public_data,publishedTable.public_data);
      const count=await tx.publications.count({where:{type:'STANDINGS',standing_versions:{group_id:match.group_id!}}});
      await refreshPublishedStandingsInTransaction(tx,secretary.id,match.group_id!);
      assert.equal(await tx.publications.count({where:{type:'STANDINGS',standing_versions:{group_id:match.group_id!}}}),count);
      const publicView=await readPublicFootballFrom(tx,league.id);
      assert.equal(publicView.kind,'published');
      if(publicView.kind==='published')assert.deepEqual(publicView.data.standings,(tableAfterCorrection.public_data as {standings:unknown}).standings);
      // Retirada expresa (con responsable): una versión sustituida no detiene las actualizaciones.
      await tx.publications.update({where:{id:tableAfterCorrection.id},data:{status:'WITHDRAWN',withdrawn_by:secretary.id,withdrawn_at:new Date(),withdrawal_reason:'Retiro temporal de la tabla para comprobar reintentos'}});
      await refreshPublishedStandingsInTransaction(tx,secretary.id,match.group_id!);
      assert.equal(await tx.publications.count({where:{type:'STANDINGS',standing_versions:{group_id:match.group_id!}}}),count,'Retirada no se republica');
      process.stdout.write(`RECALCULO: versión ${recalculated.version}; la tabla publicada conservó su copia.\n`);
      process.stdout.write("CORRECCION: resultado y tabla acumulada publicados; reenvío sin duplicados y retirada respetada.\n");
      verified = true;
      throw rollback;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60000 });
  } catch (error) {
    if (error !== rollback) throw error;
  }
  assert.ok(verified);
  assert.deepEqual((await db.publications.findUniqueOrThrow({ where: { id: publishedTable.id }, select: { public_data: true } })).public_data, publishedTable.public_data);
  assert.equal(await db.publications.count({ where: { match_id: matchId, type: "RESULTS" } }), originalPublicationCount);
  assert.equal(await db.match_report_corrections.count({ where: { match_reports: { match_id: matchId } } }), originalCorrectionCount);
  assert.deepEqual(await readPublicFootball(league.id), initial);
  process.stdout.write("LIMPIEZA: transacción revertida; portal y datos de demostración intactos.\n");
} finally {
  await db.$disconnect();
}
