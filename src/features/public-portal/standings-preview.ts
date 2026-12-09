import type { PublicMatch, PublicStanding } from "./components/football-portal";

type ProjectedRow = Pick<PublicStanding, "team" | "points" | "gf" | "gc"> & { position:number; dg: number };

/** La tabla oficial permanece intacta; solo se indica un movimiento provisional cuando los datos numéricos lo determinan. */
export function projectedPositionChanges(standings: PublicStanding[], matches: PublicMatch[]): Map<string, number> {
  if(standings.some(row=>row.position===null))return new Map();
  const rows: ProjectedRow[] = standings.map(row => ({ team: row.team, position: row.position!, points: row.points, gf: row.gf, gc: row.gc, dg: row.dg }));
  const byTeam = new Map(rows.map(row => [row.team, row]));
  const active = matches.filter(match => match.status.startsWith("En vivo") && match.homeScore != null && match.awayScore != null);
  if (!active.length) return new Map();

  for (const match of active) {
    const home = byTeam.get(match.home);
    const away = byTeam.get(match.away);
    if (!home || !away) continue;
    home.gf += match.homeScore!; home.gc += match.awayScore!;
    away.gf += match.awayScore!; away.gc += match.homeScore!;
    home.dg = home.gf - home.gc; away.dg = away.gf - away.gc;
    if (match.homeScore! > match.awayScore!) home.points += 3;
    else if (match.homeScore! < match.awayScore!) away.points += 3;
    else { home.points += 1; away.points += 1; }
  }

  const sorted = [...rows].sort((a, b) => b.points - a.points || b.dg - a.dg || b.gf - a.gf || a.position - b.position);
  const sameNumbers = (a: ProjectedRow, b: ProjectedRow) => a.points === b.points && a.dg === b.dg && a.gf === b.gf;
  const changes = new Map<string, number>();
  sorted.forEach((row, index) => {
    const provisional = index + 1;
    if (provisional === row.position || (index > 0 && sameNumbers(row, sorted[index - 1])) || (index < sorted.length - 1 && sameNumbers(row, sorted[index + 1]))) return;
    changes.set(row.team, row.position - provisional);
  });
  return changes;
}
