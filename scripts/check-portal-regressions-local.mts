import assert from "node:assert/strict";
import nextEnv from "@next/env";
import { Prisma } from "@prisma/client";
import { readDevelopmentSeedDatabaseUrl } from "../prisma/seed-env";
import { getPrisma } from "../src/server/db/prisma";
import { buildOfficialMatchSnapshotInTransaction } from "../src/features/public-portal/server/match-publications";
import { readPublicFootballFrom } from "../src/features/public-portal/server/public-read";

nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error() {} });
readDevelopmentSeedDatabaseUrl();
const db = getPrisma();
const rollback = new Error("ROLLBACK_PORTAL_REGRESSIONS");

try {
  const premier = await db.leagues.findFirstOrThrow({ where: { name: "Premier League · Demostración" }, select: { id: true } });
  const other = await db.leagues.findFirstOrThrow({ where: { id: { not: premier.id } }, select: { id: true } });
  const published = await db.publications.findFirstOrThrow({ where: { league_id: premier.id, type: "RESULTS", status: "PUBLISHED", match_id: { not: null } },
    select: { match_id: true, season_id: true, created_by: true, reviewed_by: true, published_by: true, public_data: true } });
  assert.ok(published.match_id && published.season_id && published.reviewed_by && published.published_by);
  let checked = false;
  try {
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT set_config('app.user_id', ${published.published_by}, true), set_config('app.reason', 'Regresión reversible de visibilidad pública', true)`;
      await tx.publications.create({ data: { league_id: premier.id, season_id: published.season_id, match_id: published.match_id,
        type: "SCHEDULE", status: "PUBLISHED", created_by: published.created_by, reviewed_by: published.reviewed_by,
        published_by: published.published_by, published_at: new Date(),
        public_data: { formatVersion: 1, policy: { venue: false, liveEvents: true }, source: {}, match: {} } } });
      const official = await buildOfficialMatchSnapshotInTransaction(tx, published.match_id!);
      assert.equal(official.snapshot.match.venue, null, "El resultado oficial volvió a mostrar la cancha oculta.");
      await tx.publications.createMany({ data: Array.from({ length: 401 }, () => ({ league_id: other.id,
        type: "SCHEDULE", status: "PUBLISHED", public_data: {} as Prisma.InputJsonValue,
        created_by: published.created_by, reviewed_by: published.reviewed_by,
        published_by: published.published_by, published_at: new Date("2035-01-01T00:00:00Z") })) });
      const result = await readPublicFootballFrom(tx, premier.id);
      assert.equal(result.kind, "published", "Las publicaciones recientes de otra liga desplazaron la liga consultada.");
      checked = true;
      throw rollback;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60000 });
  } catch (error) { if (error !== rollback) throw error; }
  assert.ok(checked);
  process.stdout.write("PostgreSQL existente: cancha oculta y filtro con 401 publicaciones ajenas verificados; transacción revertida.\n");
} finally { await db.$disconnect(); }
