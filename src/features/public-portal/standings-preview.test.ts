import assert from "node:assert/strict";
import test from "node:test";
import { displayPositions, projectedPositionChanges } from "./standings-preview";
import type { PublicMatch, PublicStanding } from "./components/football-portal";

const zero = (team: string): PublicStanding => ({ position: null, team, pj: 0, pg: 0, pe: 0, pp: 0, gf: 0, gc: 0, dg: 0, points: 0 });
const drew = (team: string): PublicStanding => ({ position: null, team, pj: 1, pg: 0, pe: 1, pp: 0, gf: 4, gc: 4, dg: 0, points: 1 });
const live = (home: string, away: string, homeScore: number, awayScore: number): PublicMatch =>
  ({ id: `${home}-${away}`, category: "Libre", round: "Jornada 1", home, away, date: null, venue: null, status: "En vivo · datos provisionales", homeScore, awayScore });
const shown = (rows: PublicStanding[]) => Object.fromEntries([...displayPositions(rows)].map(([team, value]) => [team, `${value.position}${value.shared ? "=" : ""}`]));

test("tabla inicial: todos comparten el 1", () => {
  assert.deepEqual(shown(["A", "B", "C"].map(zero)), { A: "1=", B: "1=", C: "1=" });
});

test("empates sin desempate comparten lugar; la posición oficial se respeta", () => {
  const getafe: PublicStanding = { position: 1, team: "Getafe", pj: 1, pg: 1, pe: 0, pp: 0, gf: 2, gc: 0, dg: 2, points: 3 };
  const espanyol: PublicStanding = { position: 6, team: "Espanyol", pj: 1, pg: 0, pe: 0, pp: 1, gf: 0, gc: 2, dg: -2, points: 0 };
  assert.deepEqual(shown([getafe, drew("Osasuna"), drew("Rayo"), zero("Real Madrid"), zero("Real Sociedad"), espanyol]),
    { Getafe: "1", Osasuna: "2=", Rayo: "2=", "Real Madrid": "4=", "Real Sociedad": "4=", Espanyol: "6" });
});

test("tu tabla con Getafe 2–0 en vivo: flechas con número de lugares", () => {
  const table = [drew("Osasuna"), drew("Rayo"), zero("Real Madrid"), zero("Getafe"), zero("Real Sociedad"), zero("Espanyol")];
  const changes = Object.fromEntries(projectedPositionChanges(table, [live("Getafe", "Espanyol", 2, 0)]));
  // Antes: Osasuna/Rayo 1=, los demás 3=. Proyección: Getafe 1, Osasuna/Rayo 2=, RM/RS 4=, Espanyol 6.
  assert.deepEqual(changes, { Getafe: 2, Osasuna: -1, Rayo: -1, "Real Madrid": -1, "Real Sociedad": -1, Espanyol: -3 });
});

test("tabla inicial con un empate en vivo: los que juegan siguen en el 1 y el que no juega bajaría", () => {
  assert.deepEqual(Object.fromEntries(projectedPositionChanges(["A", "B", "C"].map(zero), [live("A", "B", 1, 1)])), { C: -2 });
});

test("sin partidos en vivo no hay flechas", () => {
  assert.equal(projectedPositionChanges(["A", "B"].map(zero), []).size, 0);
});

test("tabla con posiciones oficiales conserva el conteo de lugares", () => {
  const table: PublicStanding[] = [
    { position: 1, team: "A", pj: 1, pg: 1, pe: 0, pp: 0, gf: 1, gc: 0, dg: 1, points: 3 },
    { position: 2, team: "B", pj: 1, pg: 0, pe: 1, pp: 0, gf: 0, gc: 0, dg: 0, points: 1 },
    { position: 3, team: "C", pj: 1, pg: 0, pe: 0, pp: 1, gf: 0, gc: 1, dg: -1, points: 0 },
  ];
  assert.deepEqual(Object.fromEntries(projectedPositionChanges(table, [live("C", "A", 3, 0)])), { C: 2, A: -1, B: -1 });
});
