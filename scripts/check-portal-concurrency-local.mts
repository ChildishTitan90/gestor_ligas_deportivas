import assert from "node:assert/strict";
import nextEnv from "@next/env";
import { Prisma } from "@prisma/client";
import { readDevelopmentSeedDatabaseUrl } from "../prisma/seed-env";
import { getPrisma } from "../src/server/db/prisma";
import { approveMatchPublication, buildOfficialMatchSnapshotInTransaction, publishMatchPublication } from "../src/features/public-portal/server/match-publications";
import { withdrawPublication } from "../src/features/public-portal/server/withdraw-publication";
import { readPublicFootball } from "../src/features/public-portal/server/public-read";

nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error() {} });
readDevelopmentSeedDatabaseUrl();
const db = getPrisma();
let fixtureId: string | null = null;
let previousId: string | null = null;
let reviewerId: string | null = null;

function successful<T>(results: PromiseSettledResult<T>[]) {
  const fulfilled = results.filter((result): result is PromiseFulfilledResult<T> => result.status === "fulfilled");
  assert.ok(fulfilled.length >= 1, `Ninguna operación terminó: ${results.map(result => result.status === "rejected" ? String(result.reason) : "OK").join(", ")}`);
  for (const result of results) if (result.status === "rejected") {
    const error = result.reason as { code?: string; message?: string };
    process.stdout.write(`CONFLICTO CONTROLADO: ${error.code ?? error.message ?? String(error)}\n`);
  }
  return fulfilled;
}

try {
  const [database] = await db.$queryRaw<{ version: string }[]>`SELECT current_setting('server_version') AS version`;
  process.stdout.write(`POSTGRESQL: ${database.version}\n`);
  const league = await db.leagues.findFirstOrThrow({ where: { name: "Premier League · Demostración" }, select: { id: true } });
  const [creator, reviewer, secretary] = await Promise.all([
    db.users.findFirstOrThrow({ where: { username: "premier-programador" }, select: { id: true } }),
    db.users.findFirstOrThrow({ where: { username: "premier-presidencia" }, select: { id: true } }),
    db.users.findFirstOrThrow({ where: { username: "premier-secretaria" }, select: { id: true } }),
  ]);
  reviewerId = reviewer.id;
  const candidates = await db.publications.findMany({ where: { league_id: league.id, type: "RESULTS", status: "PUBLISHED", match_id: { not: null } }, select: { id: true, match_id: true } });
  const previous = candidates[0];
  assert.ok(previous?.match_id);
  previousId = previous.id;
  const matchId = previous.match_id;
  assert.equal(await db.publications.count({ where: { match_id: matchId, type: "RESULTS", status: { in: ["DRAFT", "REVIEW"] } } }), 0);
  const before = await readPublicFootball(league.id);
  const fixture = await db.$transaction(async tx => {
    const source = await buildOfficialMatchSnapshotInTransaction(tx, matchId);
    const stale = { ...source.snapshot, source: { ...source.snapshot.source, resultVersion: source.snapshot.source.resultVersion + 1 } };
    await tx.$queryRaw`SELECT set_config('app.user_id', ${creator.id}, true), set_config('app.reason', 'Publicación temporal para concurrencia', true)`;
    return tx.publications.create({ data: { league_id: source.leagueId, season_id: source.seasonId, match_id: matchId,
      type: "RESULTS", status: "DRAFT", public_data: stale as unknown as Prisma.InputJsonValue,
      source_ref: stale.source, created_by: creator.id }, select: { id: true } });
  });
  fixtureId = fixture.id;

  await assert.rejects(approveMatchPublication(reviewer.id, fixture.id), /SOURCE_CHANGED/);
  assert.equal((await db.publications.findUniqueOrThrow({ where: { id: fixture.id }, select: { status: true } })).status, "DRAFT");
  await db.$transaction(async tx => {
    const source = await buildOfficialMatchSnapshotInTransaction(tx, matchId);
    await tx.$queryRaw`SELECT set_config('app.user_id', ${reviewer.id}, true), set_config('app.reason', 'Restaurar referencia de prueba', true)`;
    await tx.publications.update({ where: { id: fixture.id }, data: { public_data: source.snapshot as unknown as Prisma.InputJsonValue, source_ref: source.snapshot.source } });
  });

  successful(await Promise.allSettled([approveMatchPublication(reviewer.id, fixture.id), approveMatchPublication(reviewer.id, fixture.id)]));
  assert.equal(await approveMatchPublication(reviewer.id, fixture.id), fixture.id);
  assert.equal((await db.publications.findUniqueOrThrow({ where: { id: fixture.id }, select: { status: true } })).status, "REVIEW");
  process.stdout.write("APROBACIÓN: dos intentos simultáneos y reenvío dejaron una sola versión en revisión.\n");

  successful(await Promise.allSettled([publishMatchPublication(secretary.id, fixture.id), publishMatchPublication(secretary.id, fixture.id)]));
  assert.equal(await publishMatchPublication(secretary.id, fixture.id), fixture.id);
  const published = await db.publications.findUniqueOrThrow({ where: { id: fixture.id }, select: { status: true, previous_publication_id: true } });
  assert.equal(published.status, "PUBLISHED");
  assert.equal(published.previous_publication_id, previous.id);
  assert.equal(await db.publications.count({ where: { match_id: matchId, type: "RESULTS", status: "PUBLISHED" } }), 1);
  assert.equal((await db.publications.findUniqueOrThrow({ where: { id: previous.id }, select: { status: true } })).status, "WITHDRAWN");
  process.stdout.write("PUBLICACIÓN: un solo resultado vigente y vínculo con la versión anterior.\n");

  const reason = "Retirada concurrente temporal para verificar reintentos";
  successful(await Promise.allSettled([
    withdrawPublication(secretary.id, { publicationId: fixture.id, reason }),
    withdrawPublication(secretary.id, { publicationId: fixture.id, reason }),
  ]));
  assert.equal(await withdrawPublication(secretary.id, { publicationId: fixture.id, reason }), fixture.id);
  const withdrawn = await db.publications.findUniqueOrThrow({ where: { id: fixture.id }, select: { status: true, withdrawal_reason: true, withdrawn_by: true, withdrawn_at: true } });
  assert.equal(withdrawn.status, "WITHDRAWN");
  assert.equal(withdrawn.withdrawal_reason, reason);
  assert.equal(withdrawn.withdrawn_by, secretary.id);
  assert.ok(withdrawn.withdrawn_at);
  process.stdout.write("RETIRADA: dos intentos simultáneos y reenvío conservaron una sola retirada con motivo y responsable.\n");

  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT set_config('app.user_id', ${reviewer.id}, true), set_config('app.reason', 'Limpiar publicación temporal y restaurar demostración', true)`;
    await tx.publications.delete({ where: { id: fixture.id } });
    await tx.publications.update({ where: { id: previous.id }, data: { status: "PUBLISHED" } });
  });
  fixtureId = null;
  assert.deepEqual(await readPublicFootball(league.id), before);
  process.stdout.write("LIMPIEZA: la consulta pública quedó igual que antes de la prueba.\n");
} finally {
  if (fixtureId && previousId && reviewerId) {
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT set_config('app.user_id', ${reviewerId}, true), set_config('app.reason', 'Limpiar prueba interrumpida de concurrencia', true)`;
      await tx.publications.deleteMany({ where: { id: fixtureId! } });
      await tx.publications.update({ where: { id: previousId! }, data: { status: "PUBLISHED" } });
    });
  }
  await db.$disconnect();
}
