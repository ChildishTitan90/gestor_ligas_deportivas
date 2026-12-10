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

function RedCard() {
  return <span className="block h-3.5 w-2.5 shrink-0 rounded-[2px] bg-danger" aria-hidden="true" />;
}

function line(item: Highlight) {
  return <>{item.player}{item.kind === "own-goal" ? <> <abbr title="Gol en contra">(p.p.)</abbr></> : null} <span className="tabular-nums">{item.times.join(", ")}</span></>;
}

function Ball() {
  return <svg viewBox="0 0 16 16" className="size-3.5 shrink-0" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M8 4.6 11 6.8 9.9 10.4H6.1L5 6.8Z" fill="currentColor" /></svg>;
}

const label = { goal: "Gol", "own-goal": "Gol en contra", "red-card": "Tarjeta roja" } as const;

function Item({ item }: { item: Highlight }) {
  return <span role="listitem" className="flex items-center gap-1.5">
    {item.kind === "red-card" ? <RedCard /> : <Ball />}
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
        <span role="list" aria-label={`Goles y expulsiones de ${team}`} className="contents">{items.map(item => <Item key={item.kind + item.player} item={item} />)}</span>
      </span>)}
  </span>;
  // En el detalle, como en un marcador deportivo: local a la izquierda, visitante a la derecha
  // y el ícono de cada grupo (goles, expulsiones) en la columna central.
  const groups = [
    { name: "Goles", icon: <Ball />, filter: (item: Highlight) => item.kind !== "red-card" },
    { name: "Tarjetas rojas", icon: <RedCard />, filter: (item: Highlight) => item.kind === "red-card" },
  ].map(group => ({ ...group, home: home.filter(group.filter), away: away.filter(group.filter) })).filter(group => group.home.length || group.away.length);
  return <div className="mt-6 space-y-3 border-t border-border pt-4 text-xs text-muted sm:text-sm">
    {groups.map(group => <div key={group.name} className="grid grid-cols-[1fr_auto_1fr] items-start gap-x-3 sm:gap-x-6">
      <ul aria-label={`${group.name} de ${match.home}`} className="space-y-1 text-left">{group.home.map(item => <li key={item.kind + item.player}>{line(item)}</li>)}</ul>
      <span className="mt-0.5 text-foreground"><span className="sr-only">{group.name}</span>{group.icon}</span>
      <ul aria-label={`${group.name} de ${match.away}`} className="space-y-1 text-right">{group.away.map(item => <li key={item.kind + item.player}>{line(item)}</li>)}</ul>
    </div>)}
  </div>;
}
