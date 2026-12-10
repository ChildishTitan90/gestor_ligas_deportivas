import type { PublicMatch } from "./components/football-portal";

export type MatchPhase = "live" | "finished" | null;
/** Estado visible del partido según la publicación: en vivo, finalizado o ninguno destacado. */
export function matchPhase(status: string): MatchPhase {
  if (status.startsWith("En vivo")) return "live";
  if (status.startsWith("Finalizado")) return "finished";
  return null;
}

/** Texto del estado que la etiqueta no expresa (p. ej., «datos provisionales»). */
export function statusDetail(status: string) {
  return matchPhase(status) ? status.replace(/^(En vivo|Finalizado)( · )?/, "") : status;
}

export type Highlight = { kind: "goal" | "own-goal" | "red-card"; player: string; times: string[] };
type PublicEvent = NonNullable<PublicMatch["events"]>[number];

export function eventTime(event: Pick<PublicEvent, "minute" | "second">) {
  if (event.minute == null) return "—";
  return event.second == null ? `${event.minute}′` : `${event.minute}:${String(event.second).padStart(2, "0")}`;
}

/** Goles (incluido el autogol, a favor del rival) y expulsiones por lado, agrupados por jugador en orden de tiempo. */
export function matchHighlights(match: PublicMatch): { home: Highlight[]; away: Highlight[] } {
  const result = { home: [] as Highlight[], away: [] as Highlight[] };
  const sorted = [...(match.events ?? [])].sort((a, b) => (a.minute ?? Number.MAX_SAFE_INTEGER) - (b.minute ?? Number.MAX_SAFE_INTEGER) || (a.second ?? 0) - (b.second ?? 0));
  for (const event of sorted) {
    const kind = event.code === "GOAL" ? "goal" : event.code === "OWN_GOAL" ? "own-goal" : event.code === "SENDING_OFF" ? "red-card" : null;
    if (!kind || (event.team !== match.home && event.team !== match.away)) continue;
    // El autogol suma al rival del equipo del jugador.
    const side = (kind === "own-goal" ? event.team !== match.home : event.team === match.home) ? "home" : "away";
    const player = event.player ?? event.team;
    const list = result[side];
    const existing = list.find(item => item.kind === kind && item.player === player);
    if (existing) existing.times.push(eventTime(event));
    else list.push({ kind, player, times: [eventTime(event)] });
  }
  return result;
}
