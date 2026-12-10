import assert from "node:assert/strict";
import test from "node:test";
import { matchHighlights, matchPhase, statusDetail } from "./match-highlights";
import type { PublicMatch } from "./components/football-portal";

const base: PublicMatch = { id: "m", category: "Primera", round: "Jornada 1", home: "Getafe", away: "Espanyol", date: null, venue: null, status: "Finalizado" };

test("estado: en vivo, finalizado y el detalle que la etiqueta no dice", () => {
  assert.equal(matchPhase("En vivo · datos provisionales"), "live");
  assert.equal(matchPhase("Finalizado"), "finished");
  assert.equal(matchPhase("Programado"), null);
  assert.equal(statusDetail("En vivo · datos provisionales"), "datos provisionales");
  assert.equal(statusDetail("Finalizado"), "");
  assert.equal(statusDetail("Finalizado · resultado pendiente de publicación"), "resultado pendiente de publicación");
  assert.equal(statusDetail("Programado"), "Programado");
});

test("goles agrupados por jugador, autogol al rival y expulsión; sin asistencias ni amarillas", () => {
  const match: PublicMatch = { ...base, events: [
    { id: "4", minute: 48, label: "Gol", code: "GOAL", team: "Getafe", player: "Daniel" },
    { id: "1", minute: 13, label: "Gol", code: "GOAL", team: "Getafe", player: "Daniel" },
    { id: "2", minute: 20, label: "Asistencia", code: "ASSIST", team: "Getafe", player: "José" },
    { id: "3", minute: 30, label: "Gol en contra", code: "OWN_GOAL", team: "Getafe", player: "Luis" },
    { id: "5", minute: 70, label: "Expulsión", code: "SENDING_OFF", team: "Espanyol", player: "Marc" },
    { id: "6", minute: 71, label: "Amonestación", code: "CAUTION", team: "Espanyol", player: "Pau" },
    { id: "7", minute: 0, second: 43, label: "Gol", code: "GOAL", team: "Espanyol", player: "Pere" },
  ] };
  assert.deepEqual(matchHighlights(match), {
    home: [{ kind: "goal", player: "Daniel", times: ["13′", "48′"] }],
    away: [{ kind: "goal", player: "Pere", times: ["0:43"] }, { kind: "own-goal", player: "Luis", times: ["30′"] }, { kind: "red-card", player: "Marc", times: ["70′"] }],
  });
});

test("sin goles ni expulsiones no hay resumen", () => {
  assert.deepEqual(matchHighlights({ ...base, events: [] }), { home: [], away: [] });
});
