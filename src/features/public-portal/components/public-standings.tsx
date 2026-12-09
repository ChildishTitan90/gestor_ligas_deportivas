"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Trophy } from "lucide-react";
import type { PublicMatch, PublicStanding } from "./football-portal";
import { projectedPositionChanges } from "../standings-preview";

function featuredMatch(team: string, matches: PublicMatch[]) {
  return matches.filter(match => (match.home === team || match.away === team) &&
    (match.status.startsWith("En vivo") || match.status === "Programado")).sort((a, b) => {
    const priority = (match: PublicMatch) => match.status.startsWith("En vivo") ? 0 : match.status === "Programado" ? 1 : 2;
    const order = priority(a) - priority(b);
    return order || (priority(a) === 1 ? (a.date ?? "").localeCompare(b.date ?? "") : (b.date ?? "").localeCompare(a.date ?? ""));
  })[0];
}

export function PublicStandings({ rows, matches, onOpenMatch, label, preliminary }: {
  label?:string; preliminary?:boolean;
  rows: PublicStanding[];
  matches: PublicMatch[];
  onOpenMatch: (id: string, tab: "Cronología" | "Alineaciones") => void;
}) {
  const [expandedTeam, setExpandedTeam] = useState<string | null>(null);
  const changes = projectedPositionChanges(rows, matches);
  const hasLive = matches.some(match => match.status.startsWith("En vivo"));
  return <section className="overflow-hidden rounded-2xl border border-border bg-surface">
    <div className="border-b border-border p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-primary"><Trophy size={20} />Tabla de posiciones</h2>
      {label && <p className="mt-2 text-sm text-muted">{label}</p>}
      {preliminary && <p role="status" className="mt-2 text-sm text-muted">Tabla preliminar. Las posiciones pendientes se muestran con un guion; el orden visual no resuelve empates.</p>}
      {!preliminary && hasLive && <p className="mt-2 text-sm text-muted">La tabla es oficial. Las flechas indican una proyección con los marcadores en vivo publicados.</p>}
    </div>
    <div className="overflow-x-auto"><table className="w-full min-w-[660px] text-sm">
      <thead className="bg-soft text-muted"><tr><th scope="col" className="px-4 py-3 text-left">Club</th>{["PJ", "PG", "PE", "PP", "GF", "GC", "DG", "Pts"].map(value => <th key={value} scope="col" className="px-2 py-3 text-right">{value}</th>)}</tr></thead>
      <tbody>{rows.map(row => {
        const match = featuredMatch(row.team, matches);
        const score = match?.status.startsWith("En vivo") && match.homeScore != null && match.awayScore != null
          ? match.home === row.team ? `${match.homeScore}–${match.awayScore}` : `${match.awayScore}–${match.homeScore}` : null;
        const movement = changes.get(row.team);
        const opponent = match?.home === row.team ? match.away : match?.home;
        const open = expandedTeam === row.team;
        return <tr key={row.team} className="border-t border-border align-top">
          <th scope="row" className="px-4 py-4 text-left font-semibold">
            <div className="group">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="mr-1 text-muted" aria-label={row.position===null?'Posición pendiente':undefined}>{row.position ?? '—'}</span>
                {match ? <button type="button" aria-expanded={open} onClick={() => setExpandedTeam(open ? null : row.team)} className="rounded text-left text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{row.team}</button> : <span className="text-primary">{row.team}</span>}
                {score && <span className="rounded-md bg-emerald-900/30 px-2 py-0.5 text-xs tabular-nums text-emerald-400" title={`${match?.status}: ${row.team} ${score} ${opponent}`}>{score}</span>}
                {movement != null && <span className={`inline-flex items-center gap-0.5 text-xs ${movement > 0 ? "text-emerald-500" : "text-rose-500"}`} aria-label={`Movimiento provisional: ${movement > 0 ? `subiría ${movement}` : `bajaría ${-movement}`} ${Math.abs(movement) === 1 ? "posición" : "posiciones"}`} title="Proyección basada en resultados en vivo publicados; pendiente de validación oficial">{movement > 0 ? <ArrowUp size={14} aria-hidden="true" /> : <ArrowDown size={14} aria-hidden="true" />}{Math.abs(movement)}</span>}
              </div>
              {match && <div className={`${open ? "block" : "hidden"} group-hover:block group-focus-within:block mt-3 max-w-sm rounded-xl border border-border bg-background p-3 text-xs font-normal text-foreground`}>
                <p className="font-semibold text-primary">{match.home} {match.homeScore ?? "–"} : {match.awayScore ?? "–"} {match.away}</p>
                <p className="mt-1 text-muted">{match.round} · {match.status}</p>
                <div className="mt-3 flex flex-wrap gap-3">
                  <button type="button" onClick={() => onOpenMatch(match.id, "Cronología")} className="min-h-9 font-semibold text-primary underline underline-offset-4">Ver partido</button>
                  {match.lineups && <button type="button" onClick={() => onOpenMatch(match.id, "Alineaciones")} className="min-h-9 font-semibold text-primary underline underline-offset-4">Ver alineación</button>}
                </div>
              </div>}
            </div>
          </th>
          {[row.pj, row.pg, row.pe, row.pp, row.gf, row.gc, row.dg, row.points].map((value, index) => <td key={index} className={`px-2 py-4 text-right tabular-nums ${index === 7 ? "font-bold text-primary" : ""}`}>{value}</td>)}
        </tr>;
      })}</tbody>
    </table></div>
  </section>;
}
