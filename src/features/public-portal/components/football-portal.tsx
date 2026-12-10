"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, CalendarDays, ClipboardList } from "lucide-react";
import { ActionLink } from "@/components/ui/action-link";
import { PublicLineup } from "./public-lineup";
import { PublicStandingsSection } from "./public-standings";
import { LeagueSearch } from "./league-search";
import { MatchHighlights, MatchPhaseBadge } from "./match-highlights";
import { eventTime, statusDetail } from "../match-highlights";
import type { UniformKit } from "@/features/clubs/uniform-kits";

export type PublicPitch = { formation: string | null; kit?: UniformKit | null; keeperKit?: UniformKit | null; slots: { x: number; y: number; name: string; jersey: number | null; goalkeeper?: boolean }[] };
export type PublicMatch = { id: string; category: string; round: string; home: string; away: string; date: string | null; venue: string | null; status: string; updatedAt?: string; homeScore?: number | null; awayScore?: number | null; events?: { id: string; minute: number | null; second?: number; code?: string; label: string; team: string; player?: string }[]; lineups?: { home: string[]; away: string[] }; pitches?: { home: PublicPitch; away: PublicPitch } };
export type PublicStanding = { position: number | null; team: string; pj: number; pg: number; pe: number; pp: number; gf: number; gc: number; dg: number; points: number };
/** Clasificación acumulada vigente de una categoría y grupo. */
export type PublicStandingTable = { id: string; category: string; group: string; label: string; preliminary: boolean; registration: boolean; updatedAt: string | null; rows: PublicStanding[] };
export type FootballPublication = { version: string; updatedAt: string; competition: string; season: string; matches: PublicMatch[]; standingTables?: PublicStandingTable[]; standings: PublicStanding[];standingsLabel?:string;standingsPreliminary?:boolean };
type PortalState = { kind: "published"; data: FootballPublication } | { kind: "empty" | "error" | "denied" };

function formatDate(value: string) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? value : new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Mexico_City" }).format(date); }
function localDate(value: string) { const parts = new Intl.DateTimeFormat("en", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "America/Mexico_City" }).formatToParts(new Date(value)); const get = (type: string) => parts.find(part => part.type === type)?.value ?? ""; return `${get("year")}-${get("month")}-${get("day")}`; }

function EmptyState({ kind }: { kind: "empty" | "error" | "denied" | "standings" }) {
  const messages = {
    standings: ["Todavía no hay tabla de posiciones publicada", "La tabla de cada grupo aparece cuando la liga cierra las inscripciones de equipos. Después se actualiza con cada resultado oficial."],
    empty: ["Todavía no hay información publicada", "La programación, los resultados y la tabla aparecerán cuando la liga los publique."],
    error: ["No pudimos cargar la información", "Intenta de nuevo más tarde. No mostraremos datos cuya vigencia no podamos comprobar."],
    denied: ["Información no disponible", "Esta publicación fue retirada o no está autorizada para consulta pública."],
  }[kind];
  return <section role={kind === "error" ? "alert" : "status"} className="rounded-3xl border border-border bg-surface px-6 py-12 text-center"><ClipboardList size={32} className="mx-auto text-muted" aria-hidden="true" /><h2 className="mt-5 text-xl font-semibold text-primary">{messages[0]}</h2><p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-muted">{messages[1]}</p></section>;
}

function FilteredEmptyState({ hasFilters, onClear }: { hasFilters: boolean; onClear: () => void }) {
  if (!hasFilters) return <EmptyState kind="empty" />;
  return <section role="status" className="rounded-3xl border border-border bg-surface px-6 py-12 text-center"><CalendarDays size={32} className="mx-auto text-muted" aria-hidden="true" /><h2 className="mt-5 text-xl font-semibold text-primary">No hay partidos con estos filtros</h2><p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-muted">Prueba con otra fecha, categoría o equipo.</p><button type="button" onClick={onClear} className="mt-6 min-h-11 rounded-xl border border-border px-5 font-semibold text-primary hover:border-accent">Limpiar filtros</button></section>;
}

export function FootballPortal({ showSignIn, state = { kind: "empty" }, leagues = [], selectedLeagueId }: { showSignIn: boolean; state?: PortalState; leagues?: { id: string; name: string }[]; selectedLeagueId?: string }) {
  const router = useRouter();
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 15000);
    return () => window.clearInterval(timer);
  }, [router]);
  const [tab, setTab] = useState<"Partidos" | "Posiciones">(()=>state.kind==='published'&&!state.data.matches.length&&state.data.standings.length?'Posiciones':'Partidos');
  const [category, setCategory] = useState(""); const [team, setTeam] = useState(""); const [date, setDate] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<"Cronología" | "Alineaciones">("Cronología");
  const backRef = useRef<HTMLButtonElement>(null);
  const sectionRef = useRef<HTMLButtonElement>(null);
  const returnMatchRef = useRef<string | null>(null);
  const detailWasOpenRef = useRef(false);
  useEffect(() => {
    if (selectedId) backRef.current?.focus();
    else if (detailWasOpenRef.current) {
      const matchButton = returnMatchRef.current ? document.querySelector<HTMLButtonElement>(`[data-public-match-id="${returnMatchRef.current}"]`) : null;
      (matchButton ?? sectionRef.current)?.focus();
    }
    detailWasOpenRef.current = Boolean(selectedId);
  }, [selectedId]);
  const data = state.kind === "published" ? state.data : null;
  const categories = useMemo(() => [...new Set(data?.matches.map(match => match.category) ?? [])].sort(), [data]);
  const teams = useMemo(() => [...new Set(data?.matches.flatMap(match => [match.home, match.away]) ?? [])].sort(), [data]);
  const matches = data?.matches.filter(match => (!category || match.category === category) && (!team || match.home === team || match.away === team) && (!date || (match.date && localDate(match.date) === date))) ?? [];
  const hasFilters = Boolean(category || team || date);
  const selected = data?.matches.find(match => match.id === selectedId);
  return <>
    <header className="mb-8 flex flex-wrap items-end justify-between gap-5"><div><p className="text-sm text-muted">Portal público de fútbol</p><h1 className="mt-2 text-3xl font-semibold tracking-tight text-primary sm:text-4xl">{data?.competition ?? "Fútbol"}</h1><p className="mt-2 text-sm text-muted">{data ? `${data.season} · Versión vigente ${data.version} · Actualizado ${formatDate(data.updatedAt)}` : "Partidos, resultados y posiciones oficiales"}</p></div>{showSignIn && <ActionLink href="/login" variant="secondary">Iniciar sesión</ActionLink>}</header>
    {leagues.length > 0 && <LeagueSearch leagues={leagues} selectedLeagueId={selectedLeagueId} />}
    {state.kind !== "published" ? <EmptyState kind={state.kind} /> : selected ? <section className="overflow-hidden rounded-3xl border border-border bg-surface"><div className="border-b border-border p-5 sm:p-8"><button type="button" ref={backRef} onClick={() => setSelectedId(null)} className="mb-6 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-primary focus-visible:outline-2 focus-visible:outline-accent"><ArrowLeft size={16} />Volver a partidos</button><p className="flex flex-wrap items-center gap-2 text-sm text-muted">{selected.category} · {selected.round}<MatchPhaseBadge status={selected.status} /></p><div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-center"><h2 className="break-words text-lg font-semibold text-primary sm:text-2xl">{selected.home}</h2><span className="whitespace-nowrap text-2xl font-bold tabular-nums text-primary sm:text-4xl">{selected.homeScore != null && selected.awayScore != null ? `${selected.homeScore} – ${selected.awayScore}` : "vs."}</span><p className="break-words text-lg font-semibold text-primary sm:text-2xl">{selected.away}</p></div><MatchHighlights match={selected} /><p className="mt-5 text-center text-sm text-muted">{selected.status} · {selected.date ? formatDate(selected.date) : "Fecha pendiente"}{selected.venue ? ` · ${selected.venue}` : ""}{selected.updatedAt ? ` · Actualizado ${formatDate(selected.updatedAt)}` : ""}</p></div><div role="tablist" aria-label="Detalle del partido" className="flex border-b border-border">{(["Cronología", "Alineaciones"] as const).map(value => <button key={value} type="button" role="tab" id={`public-detail-tab-${value}`} aria-controls="public-detail-panel" aria-selected={detailTab === value} tabIndex={detailTab === value ? 0 : -1} onClick={() => setDetailTab(value)} onKeyDown={event => { const tabs = ["Cronología", "Alineaciones"] as const; const index = tabs.indexOf(value); const next = event.key === "ArrowRight" ? (index + 1) % tabs.length : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1; if (next < 0) return; event.preventDefault(); setDetailTab(tabs[next]); (event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next])?.focus(); }} className={`min-h-12 flex-1 border-b-2 px-3 text-sm font-semibold ${detailTab === value ? "border-accent text-primary" : "border-transparent text-muted"}`}>{value}</button>)}</div><div role="tabpanel" id="public-detail-panel" aria-labelledby={`public-detail-tab-${detailTab}`} className="p-5 sm:p-8">{detailTab === "Cronología" ? selected.events?.length ? <ol className="space-y-3">{[...selected.events].sort((a, b) => (a.minute ?? Number.MAX_SAFE_INTEGER) - (b.minute ?? Number.MAX_SAFE_INTEGER)).map(event => <li key={event.id} className="flex gap-4 rounded-xl border border-border p-4"><span className="w-12 shrink-0 font-semibold tabular-nums text-primary">{eventTime(event)}</span><span><strong className="block">{event.label}</strong><span className="text-sm text-muted">{event.team}{event.player ? ` · ${event.player}` : ""}</span></span></li>)}</ol> : <p className="text-sm text-muted">{selected.status.startsWith("En vivo") ? "Aún no hay eventos provisionales recibidos del capturista." : "No hay eventos confirmados publicados para este partido."}</p> : selected.lineups ? <div className="mx-auto grid max-w-2xl gap-8">{(["home", "away"] as const).map(side => <PublicLineup key={side} team={side === "home" ? selected.home : selected.away} players={selected.lineups![side]} pitch={selected.pitches?.[side]} events={selected.events} matchLabel={`${selected.home} ${selected.homeScore ?? "–"} – ${selected.awayScore ?? "–"} ${selected.away}`} />)}</div> : <p className="text-sm text-muted">La liga aún no ha publicado las alineaciones confirmadas.</p>}</div></section> : <><nav aria-label="Secciones del torneo" className="mb-6 flex gap-2 overflow-x-auto border-b border-border pb-3">{(["Partidos", "Posiciones"] as const).map(value => <button key={value} ref={tab === value ? sectionRef : undefined} type="button" aria-current={tab === value ? "page" : undefined} onClick={() => setTab(value)} className={`min-h-11 shrink-0 rounded-full px-5 text-sm font-semibold ${tab === value ? "bg-primary text-background" : "border border-border bg-surface text-primary"}`}>{value}</button>)}</nav>{tab === "Partidos" ? <><div className="mb-6 grid gap-3 rounded-2xl border border-border bg-surface p-4 sm:grid-cols-3"><label className="text-sm font-semibold">Fecha<input type="date" value={date} onChange={event => setDate(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-foreground" /></label><label className="text-sm font-semibold">Categoría<select value={category} onChange={event => setCategory(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-foreground"><option value="">Todas</option>{categories.map(value => <option key={value}>{value}</option>)}</select></label><label className="text-sm font-semibold">Equipo<select value={team} onChange={event => setTeam(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-foreground"><option value="">Todos</option>{teams.map(value => <option key={value}>{value}</option>)}</select></label></div>{matches.length ? <div className="grid gap-3 lg:grid-cols-2">{matches.map(match => <button key={match.id} data-public-match-id={match.id} type="button" onClick={() => { returnMatchRef.current = match.id; setSelectedId(match.id); }} className="min-h-32 rounded-2xl border border-border bg-surface p-5 text-left hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"><span className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-muted">{match.category} · {match.round}{statusDetail(match.status) ? ` · ${statusDetail(match.status)}` : ""}</span><MatchPhaseBadge status={match.status} /></span><span className="mt-4 flex items-center justify-between gap-3 text-base font-semibold text-primary"><span>{match.home}<br />{match.away}</span><span className="text-xl tabular-nums">{match.homeScore != null && match.awayScore != null ? <>{match.homeScore}<br />{match.awayScore}</> : "vs."}</span></span><span className="mt-4 flex items-center gap-2 text-xs text-muted"><CalendarDays size={14} />{match.date ? formatDate(match.date) : "Fecha pendiente"}{match.venue ? ` · ${match.venue}` : ""}</span></button>)}</div> : <FilteredEmptyState hasFilters={hasFilters} onClear={() => { setDate(""); setCategory(""); setTeam(""); }} />}</> : data && (data.standingTables?.length || data.standings.length) ? <PublicStandingsSection tables={data.standingTables?.length ? data.standingTables : [{ id: "tabla", category: "", group: "", label: data.standingsLabel ?? "", preliminary: data.standingsPreliminary === true, registration: false, updatedAt: null, rows: data.standings }]} matches={data.matches} onOpenMatch={(id, detail) => { returnMatchRef.current = null; setSelectedId(id); setDetailTab(detail); }} /> : <EmptyState kind="standings" />}</>}
  </>;
}
