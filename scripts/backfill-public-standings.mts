// PDGLD-81: adecua temporadas con inscripciones cerradas al flujo automático de la tabla pública.
// Idempotente: reutiliza refreshPublishedStandingsInTransaction, que no duplica tablas vigentes,
// no reabre tablas retiradas expresamente y no toca temporadas cerradas o con inscripciones abiertas.
//
// Revisión (no escribe):
//   node --conditions=react-server --import tsx scripts/backfill-public-standings.mts
// Aplicar en la base local:
//   node --conditions=react-server --import tsx scripts/backfill-public-standings.mts --apply --actor=<usuario>
// Aplicar en una base remota (solo personal autorizado, tras aplicar la migración):
//   ... --apply --actor=<usuario> --remote-host=<host exacto de DATABASE_URL>
import nextEnv from "@next/env";
import { Prisma } from "@prisma/client";
import { getPrisma } from "../src/server/db/prisma";
import { assertPermission } from "../src/server/auth/authorization";
import { isTransactionConflict } from "../src/server/db/transaction-conflict";
import { groupPublicTable, publicStandingStatus } from "../src/features/standings/server/public-table";
import { publishSeasonStandingsInTransaction } from "../src/features/standings/server/service";

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production", { info() {}, error() {} });
const args = new Map(process.argv.slice(2).map(arg => { const [key, ...value] = arg.replace(/^--/, "").split("="); return [key, value.join("=") || "true"]; }));
const apply = args.get("apply") === "true";
const host = (() => { try { return new URL(process.env.DATABASE_URL ?? "").hostname; } catch { return ""; } })();
if (!host) throw new Error("DATABASE_URL no es válida.");
const local = ["localhost", "127.0.0.1", "[::1]"].includes(host);
if (apply && !local && args.get("remote-host") !== host)
  throw new Error(`La base ${host} no es local. Para aplicar ahí, indica --remote-host=${host} de forma expresa.`);

const db = getPrisma();
try {
  const seasons = await db.seasons.findMany({ where: { team_registration_closed_at: { not: null }, status: { not: "CLOSED" } },
    select: { id: true, name: true, leagues: { select: { name: true } } }, orderBy: [{ start_date: "asc" }, { id: "asc" }] });
  console.log(`${apply ? "Aplicando" : "Revisión sin cambios"} en ${host}: ${seasons.length} temporadas con inscripciones cerradas.`);
  const actor = apply ? await db.users.findFirst({ where: { username: args.get("actor") ?? "", is_active: true }, select: { id: true } }) : null;
  if (apply && !actor) throw new Error("Indica --actor=<usuario> activo con permiso para actualizar la temporada.");
  for (const season of seasons) {
    if (!apply) {
      const groups = await db.groups.findMany({ where: { season_id: season.id }, select: { id: true, name: true }, orderBy: { name: "asc" } });
      for (const group of groups) {
        const status = await db.$transaction(tx => publicStandingStatus(tx, { seasonId: season.id, groupId: group.id }));
        const { active } = await db.$transaction(tx => groupPublicTable(tx, group.id));
        const automatic = (active?.public_data as { automatic?: boolean } | null)?.automatic === true;
        console.log(`- ${season.leagues.name} · ${season.name} · ${group.name}: ${status.state}${active && !automatic ? " (aprobación anterior; se adecuará con --apply)" : ""}`);
      }
      continue;
    }
    for (let attempt = 0; ; attempt++) {
      try {
        const outcomes = await db.$transaction(async tx => {
          await assertPermission(tx, actor!.id, { module: "competitions", action: "UPDATE", context: { seasonId: season.id } });
          return publishSeasonStandingsInTransaction(tx, actor!.id, season.id);
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60_000 });
        for (const item of outcomes) console.log(`- ${season.leagues.name} · ${season.name} · ${item.groupId.slice(0, 8)}: ${item.outcome}`);
        break;
      } catch (error) {
        if (attempt < 3 && isTransactionConflict(error)) continue;
        console.error(`- ${season.leagues.name} · ${season.name}: no se adecuó (${error instanceof Error ? error.message : "error"}).`);
        break;
      }
    }
  }
} finally { await db.$disconnect(); }
