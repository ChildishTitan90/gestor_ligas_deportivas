import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PublicLineup } from "./public-lineup";

test("muestra la cancha y los símbolos publicados sin lista de titulares", () => {
  const html = renderToStaticMarkup(createElement(PublicLineup, {
    team: "Leones",
    players: ["9 · Ana López"],
    matchLabel: "Leones 1 – 0 Pumas",
    events: [
      { id: "gol", minute: 12, label: "Gol", team: "Leones", player: "Ana López" },
      { id: "asistencia", minute: 20, code: "ASSIST", label: "Asistencia", team: "Leones", player: "Ana López" },
      { id: "amarilla-1", minute: 35, code: "CAUTION", label: "Amonestación", team: "Leones", player: "Ana López" },
      { id: "amarilla-2", minute: 68, code: "CAUTION", label: "Amonestación", team: "Leones", player: "Ana López" },
    ],
  }));
  assert.match(html, /Esquema ilustrativo/);
  assert.match(html, /aria-label="Gol"/);
  assert.match(html, /aria-label="Asistencia"/);
  assert.match(html, /aria-label="Dos tarjetas amarillas"/);
  assert.match(html, /aria-label="Tarjeta roja"/);
  assert.doesNotMatch(html, /Ver titulares en lista/);
});
