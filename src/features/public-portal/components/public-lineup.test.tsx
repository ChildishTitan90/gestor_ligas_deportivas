import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultUniformKits } from "@/features/clubs/uniform-kits";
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

test("la cancha pública muestra el uniforme publicado y distingue al portero", () => {
  const keeperKit = { primary: { r: 245, g: 197, b: 66 }, secondary: { r: 23, g: 40, b: 45 } };
  const html = renderToStaticMarkup(<PublicLineup team="Local" players={["1 · Portero", "7 · Delantero"]}
    pitch={{ formation: "4-4-2", kit: defaultUniformKits.home, keeperKit, slots: [
      { x: 50, y: 89, name: "Portero", jersey: 1, goalkeeper: true },
      { x: 50, y: 15, name: "Delantero", jersey: 7, goalkeeper: false },
    ] }} matchLabel="Local vs. Visitante" />);
  assert.match(html, /fill="#f5c542"/);
  assert.match(html, /fill="#163d4b"/);
  assert.match(html, /aria-label="Ver ficha de Portero"/);
});
