import type { PublicMatch, PublicStanding } from "./components/football-portal";

type Numbers = Pick<PublicStanding, "team" | "points" | "gf" | "gc" | "dg" | "pg">;
/** Criterios numéricos comunes: puntos, diferencia y goles a favor. Un empate en ellos no se rompe aquí. */
const better = (a: Numbers, b: Numbers) => a.points - b.points || a.dg - b.dg || a.gf - b.gf;

/** Posición que se muestra. La oficial cuando existe. Si el reglamento no separa a varios
 * equipos (empate en todos los criterios), comparten el lugar: 1 + equipos que van por delante.
 * No inventa desempates: los empatados reciben el mismo número. */
export function displayPositions(standings: PublicStanding[]): Map<string, { position: number; shared: boolean }> {
  const result = new Map<string, { position: number; shared: boolean }>();
  for (const row of standings) {
    if (row.position !== null) { result.set(row.team, { position: row.position, shared: false }); continue; }
    const ahead = standings.filter(other => other !== row && better(other, row) > 0).length;
    const tied = standings.some(other => other !== row && better(other, row) === 0);
    result.set(row.team, { position: ahead + 1, shared: tied });
  }
  return result;
}

/** La tabla oficial permanece intacta. Proyecta con los marcadores en vivo cuántos lugares
 * subiría (+) o bajaría (−) cada equipo respecto de la posición mostrada (oficial o compartida). */
export function projectedPositionChanges(standings: PublicStanding[], matches: PublicMatch[]): Map<string, number> {
  const active = matches.filter(match => match.status.startsWith("En vivo") && match.homeScore != null && match.awayScore != null);
  if (!active.length) return new Map();
  const shown = displayPositions(standings);
  const rows = standings.map(row => ({ team: row.team, points: row.points, gf: row.gf, gc: row.gc, dg: row.dg, pg: row.pg, position: shown.get(row.team)!.position }));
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
    // Ante igualdad numérica se conserva el orden oficial vigente; los que comparten lugar lo siguen compartiendo.
    const projected = 1 + rows.filter(other => other !== row && (better(other, row) > 0 || (better(other, row) === 0 && other.position < row.position))).length;
    if (projected !== row.position) changes.set(row.team, row.position - projected);
  }
  return changes;
}
