"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";

type League = { id: string; name: string };
const storageKey = "public-football-league-visits-v1";
const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");

export function LeagueSearch({ leagues, selectedLeagueId }: { leagues: League[]; selectedLeagueId?: string }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [visits, setVisits] = useState<Record<string, number>>({});

  useEffect(() => {
    let pending: ReturnType<typeof setTimeout> | undefined;
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}");
      if (saved && typeof saved === "object" && !Array.isArray(saved)) {
        const counts = Object.fromEntries(leagues.map(league => [league.id, Number((saved as Record<string, unknown>)[league.id]) || 0]));
        pending = setTimeout(() => setVisits(counts), 0);
      }
    } catch { /* El buscador funciona también si el navegador bloquea el almacenamiento. */ }
    return () => { if (pending !== undefined) clearTimeout(pending); };
  }, [leagues]);

  const normalized = fold(query.trim());
  const matches = useMemo(() => normalized ? leagues.filter(league => fold(league.name).includes(normalized)) : [], [leagues, normalized]);
  const frequent = useMemo(() => [...leagues].sort((a, b) => (visits[b.id] ?? 0) - (visits[a.id] ?? 0) || Number(b.id === selectedLeagueId) - Number(a.id === selectedLeagueId) || a.name.localeCompare(b.name, "es")).slice(0, 3), [leagues, selectedLeagueId, visits]);
  const showSuggestions = open && normalized.length > 0;

  function choose(league: League) {
    const updated = { ...visits, [league.id]: (visits[league.id] ?? 0) + 1 };
    setVisits(updated);
    try { window.localStorage.setItem(storageKey, JSON.stringify(updated)); } catch { /* Navegación disponible sin almacenamiento. */ }
    setQuery("");
    setOpen(false);
    setActive(-1);
    router.push(`/futbol?liga=${encodeURIComponent(league.id)}`);
  }

  return <section aria-label="Buscar liga" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }} className="mb-8 rounded-2xl border border-border bg-surface p-4 sm:p-5">
    <label htmlFor="public-league-search" className="block text-sm font-semibold text-primary">Buscar liga</label>
    <div className="relative mt-2 max-w-lg">
      <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
      <input id="public-league-search" type="search" role="combobox" autoComplete="off" aria-autocomplete="list" aria-controls={showSuggestions ? "public-league-suggestions" : undefined} aria-expanded={showSuggestions} aria-activedescendant={showSuggestions && active >= 0 ? `public-league-option-${active}` : undefined} value={query} onFocus={() => setOpen(true)} onChange={event => { setQuery(event.target.value); setOpen(true); setActive(-1); }} onKeyDown={event => {
        if (event.key === "Escape") { setOpen(false); setActive(-1); return; }
        if (!matches.length || !normalized) return;
        if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); setActive(index => (index + 1) % matches.length); }
        else if (event.key === "ArrowUp") { event.preventDefault(); setOpen(true); setActive(index => index <= 0 ? matches.length - 1 : index - 1); }
        else if (event.key === "Enter") { event.preventDefault(); choose(matches[active >= 0 ? active : 0]); }
      }} placeholder="Escribe el nombre de una liga" className="min-h-11 w-full rounded-xl border border-border bg-background py-2 pl-11 pr-4 text-foreground focus-visible:outline-2 focus-visible:outline-accent" />
      {showSuggestions && <div className="absolute z-20 mt-2 w-full overflow-hidden rounded-xl border border-border bg-surface shadow-xl">
        {matches.length ? <ul id="public-league-suggestions" role="listbox" aria-label="Ligas coincidentes" className="max-h-64 overflow-y-auto p-1">{matches.map((league, index) => <li key={league.id}><button id={`public-league-option-${index}`} type="button" role="option" aria-selected={active === index} onMouseEnter={() => setActive(index)} onClick={() => choose(league)} className={`flex min-h-11 w-full items-center rounded-lg px-3 py-2 text-left text-sm font-medium text-primary focus-visible:outline-2 focus-visible:outline-accent ${active === index ? "bg-soft" : "hover:bg-soft"}`}>{league.name}{league.id === selectedLeagueId && <span className="ml-auto pl-3 text-xs text-muted">Actual</span>}</button></li>)}</ul> : <p id="public-league-suggestions" role="status" className="p-4 text-sm text-muted">No hay ligas publicadas que coincidan.</p>}
      </div>}
    </div>
    {normalized ? <p role="status" className="mt-3 text-sm text-muted">{matches.length === 1 ? "1 coincidencia" : `${matches.length} coincidencias`}</p> : <div className="mt-4"><p className="mb-2 text-sm font-medium text-muted">{Object.values(visits).some(count => count > 0) ? "Tus ligas más consultadas en este navegador" : "Ligas disponibles"}</p><nav aria-label="Accesos a ligas" className="flex flex-wrap gap-2">{frequent.map(league => <button key={league.id} type="button" onClick={() => choose(league)} aria-current={league.id === selectedLeagueId ? "page" : undefined} className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${league.id === selectedLeagueId ? "border-accent bg-soft text-primary" : "border-border text-primary hover:border-accent"}`}>{league.name}</button>)}</nav></div>}
  </section>;
}
