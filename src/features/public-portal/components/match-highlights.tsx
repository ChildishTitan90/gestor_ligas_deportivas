import type { PublicMatch } from "./football-portal";
import { matchHighlights, matchPhase, type Highlight } from "../match-highlights";

/** Etiqueta textual del estado; el color solo la refuerza. */
export function MatchPhaseBadge({ status }: { status: string }) {
  const phase = matchPhase(status);
  if (phase === "live") return <span className="inline-flex items-center gap-1.5 rounded-full border border-danger bg-danger-surface px-2.5 py-0.5 text-xs font-semibold text-danger">
    <span className="size-2 rounded-full bg-danger motion-safe:animate-pulse" aria-hidden="true" />En vivo</span>;
  if (phase === "finished") return <span className="inline-flex items-center rounded-full border border-border bg-background px-2.5 py-0.5 text-xs font-semibold text-foreground">Finalizado</span>;
  return null;
}

function Ball() {
  return <svg viewBox="0 0 16 16" className="size-3.5 shrink-0" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M8 4.6 11 6.8 9.9 10.4H6.1L5 6.8Z" fill="currentColor" /></svg>;
}

const label = { goal: "Gol", "own-goal": "Gol en contra", "red-card": "Tarjeta roja" } as const;

function Item({ item, align }: { item: Highlight; align: "left" | "center" }) {
  return <span role="listitem" className={`flex items-center gap-1.5 ${align === "center" ? "justify-center" : ""}`}>
    {item.kind === "red-card" ? <span className="h-3.5 w-2.5 shrink-0 rounded-[2px] bg-danger" aria-hidden="true" /> : <Ball />}
    <span className="min-w-0 break-words"><span className="sr-only">{label[item.kind]}: </span>{item.player}{item.kind === "own-goal" ? " (p.p.)" : ""} {item.times.join(", ")}</span>
  </span>;
}

/** Solo elementos en línea: también se usa dentro del botón de cada partido.
 * Resumen por equipo de goles y expulsiones, como en un marcador deportivo. */
export function MatchHighlights({ match, compact = false }: { match: PublicMatch; compact?: boolean }) {
  const { home, away } = matchHighlights(match);
  if (!home.length && !away.length) return null;
  // En la tarjeta los equipos van uno sobre otro: cada lista lleva el nombre de su equipo.
  if (compact) return <span className="block space-y-1.5 text-xs text-muted">
    {([[match.home, home], [match.away, away]] as const).filter(([, items]) => items.length).map(([team, items]) =>
      <span key={team} className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="font-semibold text-foreground">{team}</span>
        <span role="list" aria-label={`Goles y expulsiones de ${team}`} className="contents">{items.map(item => <Item key={item.kind + item.player} item={item} align="left" />)}</span>
      </span>)}
  </span>;
  // En el detalle, cada lista va centrada debajo de su equipo (mismas columnas que el marcador).
  return <span className="mt-3 grid grid-cols-[1fr_auto_1fr] gap-2 text-xs text-muted sm:gap-3 sm:text-sm">
    <span role="list" aria-label={`Goles y expulsiones de ${match.home}`} className="flex flex-col items-center gap-1 text-center">{home.map(item => <Item key={item.kind + item.player} item={item} align="center" />)}</span>
    <span className="w-2 sm:w-24" aria-hidden="true" />
    <span role="list" aria-label={`Goles y expulsiones de ${match.away}`} className="flex flex-col items-center gap-1 text-center">{away.map(item => <Item key={item.kind + item.player} item={item} align="center" />)}</span>
  </span>;
}
