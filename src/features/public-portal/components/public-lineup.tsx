"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { formationSlots } from "@/features/match-reports/tactics";
import { EventIcon } from "@/features/match-reports/components/event-icon";
import { PlayerBadge } from "@/features/match-reports/components/player-badge";
import type { PublicMatch } from "./football-portal";

type Pitch = NonNullable<PublicMatch["pitches"]>["home"];
type Event = NonNullable<PublicMatch["events"]>[number];
type Player = { name: string; jersey: number | null };
function parsePlayer(value: string): Player { const found = /^(\d+) · (.+)$/.exec(value); return found ? { name: found[2], jersey: Number(found[1]) } : { name: value, jersey: null }; }

function eventCode(event: Event) {
  if (event.code) return event.code;
  // Las copias publicadas antes de guardar códigos contienen solo la etiqueta.
  const label = event.label.toLocaleLowerCase("es");
  if (label.includes("gol en contra")) return "OWN_GOAL";
  if (label.includes("gol")) return "GOAL";
  if (label.includes("asistencia")) return "ASSIST";
  if (label.includes("amonest") || label.includes("tarjeta amarilla")) return "CAUTION";
  if (label.includes("expulsi") || label.includes("tarjeta roja")) return "SENDING_OFF";
  return null;
}

function PlayerSymbols({ events }: { events: Event[] }) {
  const coded = events.map(event => ({ ...event, symbol: eventCode(event) }));
  const goals = coded.filter(event => event.symbol === "GOAL" || event.symbol === "OWN_GOAL");
  const assists = coded.filter(event => event.symbol === "ASSIST");
  const yellows = coded.filter(event => event.symbol === "CAUTION").length;
  const red = yellows >= 2 || coded.some(event => event.symbol === "SENDING_OFF");
  if (!goals.length && !assists.length && !yellows && !red) return null;
  return <span className="absolute -top-2 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-0.5 rounded-full bg-[#102d27] px-1 py-0.5 shadow-sm">
    {goals.map(event => <span key={event.id} role="img" aria-label={event.symbol === "OWN_GOAL" ? "Gol en contra" : "Gol"} title={event.symbol === "OWN_GOAL" ? "Gol en contra" : "Gol"}><EventIcon code={event.symbol!} size={15} /></span>)}
    {assists.map(event => <span key={event.id} role="img" aria-label="Asistencia" title="Asistencia"><EventIcon code="ASSIST" size={15} /></span>)}
    {yellows > 0 && <span role="img" aria-label={yellows >= 2 ? "Dos tarjetas amarillas" : "Tarjeta amarilla"} title={yellows >= 2 ? "Dos tarjetas amarillas" : "Tarjeta amarilla"}><EventIcon code="CAUTION" size={15} /></span>}
    {red && <span role="img" aria-label="Tarjeta roja" title="Tarjeta roja"><EventIcon code="SENDING_OFF" size={15} /></span>}
  </span>;
}

/** La ficha usa únicamente datos que ya forman parte de la publicación aprobada. */
export function PublicLineup({ team, players, pitch, events = [], matchLabel }: { team: string; players: string[]; pitch?: Pitch; events?: Event[]; matchLabel: string }) {
  const [selected, setSelected] = useState<Player | null>(null);
  const choose = (player: Player) => setSelected(current => current?.name === player.name ? null : player);
  const ownEvents = selected ? events.filter(event => event.team === team && event.player === selected.name) : [];
  // Las publicaciones anteriores conservan titulares, pero no las coordenadas
  // capturadas en la cédula. Usa el mismo esquema base de Vic y señálalo.
  const illustrative = !pitch?.slots.length && players.length > 0;
  const slots = pitch?.slots.length ? pitch.slots : formationSlots("4-4-2").slice(0, players.length).map((slot, index) => ({ x: slot.x, y: slot.y, goalkeeper: index === 0, ...parsePlayer(players[index]) }));
  return <section aria-label={`Alineación de ${team}`} className="min-w-0">
    <h3 className="mb-3 flex flex-wrap items-center justify-between gap-2 font-semibold text-primary"><span>{team}</span><span className="text-sm font-normal text-muted">{pitch?.formation || (illustrative ? "Esquema ilustrativo" : "")}</span></h3>
    {illustrative && <p className="mb-3 text-sm text-muted">La cédula publicada no registró posiciones. La ubicación en la cancha es solo una referencia; los titulares sí son los publicados.</p>}
    {slots.length ? <div className="relative mx-auto aspect-[0.75] w-full max-w-lg overflow-hidden rounded-xl border border-[var(--pitch-line)] bg-[var(--pitch)] text-[var(--pitch-foreground)]">
      <svg viewBox="0 0 100 145" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full" aria-hidden="true"><g fill="none" stroke="var(--pitch-line)" strokeWidth=".5"><rect x="4" y="4" width="92" height="137" /><path d="M4 72.5H96M28 4V24H72V4M28 141V121H72V141" /><circle cx="50" cy="72.5" r="12" /></g></svg>
      {slots.map((slot, index) => <button key={`${index}-${slot.name}`} type="button" onClick={() => choose({ name: slot.name, jersey: slot.jersey })} aria-label={`Ver ficha de ${slot.name}`} aria-pressed={selected?.name === slot.name} style={{ left: `${slot.x}%`, top: `${slot.y}%` }} className="absolute flex w-[24%] min-h-11 -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 text-center focus-visible:z-10 focus-visible:rounded-md focus-visible:outline-2 focus-visible:outline-white"><span className="relative block"><PlayerBadge jersey={slot.jersey} kit={(slot.goalkeeper ?? index === 0) ? pitch?.keeperKit ?? pitch?.kit ?? null : pitch?.kit ?? null} compact /><PlayerSymbols events={events.filter(event => event.team === team && event.player === slot.name)} /></span><span className="max-w-full rounded bg-black/60 px-1 text-[10px] leading-tight break-words sm:text-xs">{slot.name}</span></button>)}
    </div> : null}
    {!slots.length && <p className="text-sm text-muted">La liga aún no ha publicado titulares para este equipo.</p>}
    {selected && <aside aria-label={`Ficha de ${selected.name}`} className="mt-4 overflow-hidden rounded-2xl border border-border bg-surface text-primary"><div className="flex items-start justify-between gap-3 border-b border-border p-4"><div><h4 className="text-lg font-semibold">{selected.name}</h4><p className="mt-1 text-sm text-muted">{team}{selected.jersey !== null ? ` · Dorsal ${selected.jersey}` : ""}</p><p className="mt-1 text-xs text-muted">{matchLabel}</p></div><button type="button" onClick={() => setSelected(null)} aria-label="Cerrar ficha del jugador" className="grid size-11 shrink-0 place-items-center rounded-lg border border-border focus-visible:outline-2 focus-visible:outline-accent"><X size={18} aria-hidden="true" /></button></div><div className="p-4"><h5 className="font-semibold">Eventos confirmados publicados</h5>{ownEvents.length ? <ul className="mt-3 divide-y divide-border">{ownEvents.map(event => <li key={event.id} className="flex justify-between gap-3 py-2 text-sm"><span>{event.label}</span><span className="tabular-nums text-muted">{event.minute === null ? "Sin minuto" : `${event.minute}′`}</span></li>)}</ul> : <p className="mt-2 text-sm text-muted">No hay eventos individuales publicados para este jugador.</p>}<p className="mt-3 text-xs leading-5 text-muted">No se publican calificaciones ni estadísticas sin confirmar.</p></div></aside>}
  </section>;
}
