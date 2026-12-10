import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MatchHighlights, MatchPhaseBadge } from "./match-highlights";
import type { PublicMatch } from "./football-portal";

const match: PublicMatch = { id: "m", category: "Primera", round: "Jornada 1", home: "Arsenal", away: "Real Madrid", date: null, venue: null, status: "Finalizado", events: [
  { id: "1", minute: 13, label: "Gol", code: "GOAL", team: "Arsenal", player: "Ødegaard" },
  { id: "2", minute: 2, label: "Gol", code: "GOAL", team: "Real Madrid", player: "Mbappé" },
  { id: "3", minute: 19, label: "Gol", code: "GOAL", team: "Real Madrid", player: "Mbappé" },
  { id: "4", minute: 60, label: "Expulsión", code: "SENDING_OFF", team: "Arsenal", player: "Saliba" },
] };

test("detalle: goles y tarjetas rojas en grupos separados, local a la izquierda y visitante a la derecha", () => {
  const html = renderToStaticMarkup(createElement(MatchHighlights, { match }));
  assert.match(html, /<ul aria-label="Goles de Arsenal" class="[^"]*text-left[^"]*"><li>Ødegaard <span class="tabular-nums">13′<\/span><\/li><\/ul>/);
  assert.match(html, /<ul aria-label="Goles de Real Madrid" class="[^"]*text-right[^"]*"><li>Mbappé <span class="tabular-nums">2′, 19′<\/span><\/li><\/ul>/);
  assert.match(html, /aria-label="Tarjetas rojas de Arsenal"[^>]*><li>Saliba <span class="tabular-nums">60′/);
  assert.match(html, /aria-label="Tarjetas rojas de Real Madrid"[^>]*><\/ul>/, "Lado sin rojas: lista vacía para conservar la columna");
  assert.ok(html.indexOf("Goles de Arsenal") < html.indexOf("Tarjetas rojas de Arsenal"));
});

test("tarjeta: cada lista lleva el nombre de su equipo, sin listas en bloque dentro del botón", () => {
  const html = renderToStaticMarkup(createElement(MatchHighlights, { match, compact: true }));
  assert.doesNotMatch(html, /<(ul|li|div)\b/);
  assert.match(html, /Arsenal<\/span><span role="list" aria-label="Goles y expulsiones de Arsenal"/);
  assert.match(html, /Tarjeta roja: <\/span>Saliba 60′/);
});

test("etiqueta: en vivo y finalizado como texto; otros estados sin etiqueta", () => {
  assert.match(renderToStaticMarkup(createElement(MatchPhaseBadge, { status: "En vivo · datos provisionales" })), /En vivo<\/span>$/);
  assert.match(renderToStaticMarkup(createElement(MatchPhaseBadge, { status: "Finalizado" })), />Finalizado</);
  assert.equal(renderToStaticMarkup(createElement(MatchPhaseBadge, { status: "Programado" })), "");
});
