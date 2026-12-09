import type { PublicMatch, PublicStanding } from "./components/football-portal";

type Numbers = Pick<PublicStanding, "team" | "points" | "gf" | "gc" | "dg" | "pg">;
/** Criterios numéricos comunes: puntos, diferencia y goles a favor. Un empate en ellos no se rompe aquí. */
const better = (a: Numbers, b: Numbers) => a.points - b.points || a.dg - b.dg || a.gf - b.gf;

/** Posición que se muestra: consecutiva del 1 al N según el orden de la tabla publicada
 * (oficial o, en empates sin desempate, el orden visual de la tabla). */
export function displayPositions(standings: PublicStanding[]): Map<string, number> {
  return new Map(standings.map((row, index) => [row.team, index + 1]));
}

/** La tabla oficial permanece intacta. Proyecta con los marcadores en vivo cuántos lugares
 * subiría (+) o bajaría (−) cada equipo respecto de la posición mostrada. */
export function projectedPositionChanges(standings: PublicStanding[], matches: PublicMatch[]): Map<string, number> {
  const active = matches.filter(match => match.status.startsWith("En vivo") && match.homeScore != null && match.awayScore != null);
  if (!active.length) return new Map();
  const shown = displayPositions(standings);
  const rows = standings.map(row => ({ team: row.team, points: row.points, gf: row.gf, gc: row.gc, dg: row.dg, pg: row.pg, position: shown.get(row.team)! }));
  const byTeam = new Map(rows.map(row => [row.team, row]));
  for (const match of active) {
    const home = byTeam.get(match.home);
    const away = byTeam.get(match.away);
    if (!home || !away) continue;
    home.gf += match.homeScore!; home.gc += match.awayScore!;
    away.gf += match.awayScore!; away.gc += match.homeScore!;
    home.dg = home.gf - home.gc; away.dg = away.gf - away.gc;
    if (match.homeScore! > match.awayScore!) { home.points += 3; home.pg += 1; }
    else if (match.homeScore! < match.awayScore!) { away.points += 3; away.pg += 1; }
    else { home.points += 1; away.points += 1; }
  }
  const changes = new Map<string, number>();
  for (const row of rows) {
    // Ante igualdad numérica se conserva el orden vigente de la tabla.
    const projected = 1 + rows.filter(other => other !== row && (better(other, row) > 0 || (better(other, row) === 0 && other.position < row.position))).length;
    if (projected !== row.position) changes.set(row.team, row.position - projected);
  }
  return changes;
}
