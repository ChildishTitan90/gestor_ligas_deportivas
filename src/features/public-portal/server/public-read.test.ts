import assert from "node:assert/strict";
import test from "node:test";
import { readPublicFootballFrom } from "./public-read";
import { venueForOfficialResult } from "./match-publications";

const uuid = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;

test("el filtro de liga se aplica antes del límite global de publicaciones", async () => {
  const wantedLeague = uuid(1), otherLeague = uuid(2), matchId = uuid(3);
  const source = { matchVersion: 1, proposalId: uuid(4), proposalVersion: 1 };
  const target = { id: uuid(5), type: "SCHEDULE", league_id: wantedLeague, season_id: uuid(6), match_id: matchId,
    source_ref: source, published_at: new Date("2025-01-01T00:00:00Z"), leagues: { name: "Liga solicitada" },
    seasons: { name: "Temporada", sports: { code: "SOCCER" } },
    public_data: { formatVersion: 1, source, policy: { venue: false }, match: { id: matchId, category: "Libre", round: "Jornada 1", home: "Local", away: "Visitante", date: null, venue: null, status: "Pendiente" } } };
  const newer = Array.from({ length: 401 }, (_, index) => ({ ...target, id: uuid(index + 100), league_id: otherLeague,
    published_at: new Date("2026-01-01T00:00:00Z") }));
  const all = [...newer, target];
  const db = { publications: {
    findMany: async ({ where, take }: { where: { league_id?: string; seasons?: unknown }; take: number }) => {
      assert.deepEqual(where.seasons, { sports: { code: "SOCCER" } });
      return all.filter(row => !where.league_id || row.league_id === where.league_id).slice(0, take);
    },
    findFirst: async () => null,
  } } as unknown as Parameters<typeof readPublicFootballFrom>[0];
  const result = await readPublicFootballFrom(db, wantedLeague);
  assert.equal(result.kind, "published");
  if (result.kind === "published") assert.deepEqual(result.data.matches.map(match => match.id), [matchId]);
});

test("el resultado oficial conserva la cancha oculta por la programación aprobada", () => {
  assert.equal(venueForOfficialResult("Cancha Central", { policy: { venue: false } }), null);
  assert.equal(venueForOfficialResult("Cancha Central", { policy: { venue: true } }), "Cancha Central");
  assert.equal(venueForOfficialResult("Cancha Central", null), "Cancha Central");
});
