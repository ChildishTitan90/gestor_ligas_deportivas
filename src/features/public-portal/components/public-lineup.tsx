"use client";

import { useState } from "react";
import { X } from "lucide-react";
import type { PublicMatch } from "./football-portal";

type Pitch = NonNullable<PublicMatch["pitches"]>["home"];
type Event = NonNullable<PublicMatch["events"]>[number];
type Player = { name: string; jersey: number | null };
function parsePlayer(value: string): Player { const found = /^(\d+) · (.+)$/.exec(value); return found ? { name: found[2], jersey: Number(found[1]) } : { name: value, jersey: null }; }

/** La ficha usa únicamente datos que ya forman parte de la publicación aprobada. */
export function PublicLineup({ team, players, pitch, events = [], matchLabel }: { team: string; players: string[]; pitch?: Pitch; events?: Event[]; matchLabel: string }) {
  const [selected, setSelected] = useState<Player | null>(null);
  const choose = (player: Player) => setSelected(current => current?.name === player.name ? null : player);
  const ownEvents = selected ? events.filter(event => event.team === team && event.player === selected.name) : [];
  return <section aria-label={`Alineación de ${team}`} className="min-w-0">
    <h3 className="mb-3 font-semibold text-primary">{team}{pitch?.formation ? <span className="ml-2 text-sm font-normal text-muted">{pitch.formation}</span> : null}</h3>
    {pitch?.slots.length ? <div className="relative mx-auto aspect-[0.75] max-w-md overflow-hidden rounded-xl border border-[var(--pitch-line)] bg-[var(--pitch)] text-[var(--pitch-foreground)]">
      <svg viewBox="0 0 100 145" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full" aria-hidden="true"><g fill="none" stroke="var(--pitch-line)" strokeWidth=".5"><rect x="4" y="4" width="92" height="137" /><path d="M4 72.5H96M28 4V24H72V4M28 141V121H72V141" /><circle cx="50" cy="72.5" r="12" /></g></svg>
      {pitch.slots.map((slot, index) => <button key={`${index}-${slot.name}`} type="button" onClick={() => choose({ name: slot.name, jersey: slot.jersey })} aria-label={`Ver ficha de ${slot.name}`} aria-pressed={selected?.name === slot.name} style={{ left: `${slot.x}%`, top: `${slot.y}%` }} className="absolute flex w-[24%] min-h-11 -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 text-center focus-visible:z-10 focus-visible:rounded-md focus-visible:outline-2 focus-visible:outline-white"><span className="grid size-8 place-items-center rounded-full border border-white bg-white/20 text-xs font-bold sm:size-10">{slot.jersey ?? "•"}</span><span className="max-w-full rounded bg-black/60 px-1 text-[10px] leading-tight break-words sm:text-xs">{slot.name}</span></button>)}
    </div> : null}
    <details className="mt-3 rounded-xl border border-border p-3" open={!pitch?.slots.length}><summary className="cursor-pointer font-semibold text-primary">Titulares en lista</summary><ol className="mt-3 space-y-2">{players.map((value, index) => { const player = parsePlayer(value); return <li key={`${index}-${value}`}><button type="button" onClick={() => choose(player)} aria-pressed={selected?.name === player.name} className="min-h-11 text-left text-sm text-primary underline-offset-4 hover:underline focus-visible:rounded focus-visible:outline-2 focus-visible:outline-accent">{value}</button></li>; })}</ol></details>
    {selected && <aside aria-label={`Ficha de ${selected.name}`} className="mt-4 overflow-hidden rounded-2xl border border-border bg-surface text-primary"><div className="flex items-start justify-between gap-3 border-b border-border p-4"><div><h4 className="text-lg font-semibold">{selected.name}</h4><p className="mt-1 text-sm text-muted">{team}{selected.jersey !== null ? ` · Dorsal ${selected.jersey}` : ""}</p><p className="mt-1 text-xs text-muted">{matchLabel}</p></div><button type="button" onClick={() => setSelected(null)} aria-label="Cerrar ficha del jugador" className="grid size-11 shrink-0 place-items-center rounded-lg border border-border focus-visible:outline-2 focus-visible:outline-accent"><X size={18} aria-hidden="true" /></button></div><div className="p-4"><h5 className="font-semibold">Eventos confirmados publicados</h5>{ownEvents.length ? <ul className="mt-3 divide-y divide-border">{ownEvents.map(event => <li key={event.id} className="flex justify-between gap-3 py-2 text-sm"><span>{event.label}</span><span className="tabular-nums text-muted">{event.minute === null ? "Sin minuto" : `${event.minute}′`}</span></li>)}</ul> : <p className="mt-2 text-sm text-muted">No hay eventos individuales publicados para este jugador.</p>}<p className="mt-3 text-xs leading-5 text-muted">No se publican calificaciones ni estadísticas sin confirmar.</p></div></aside>}
  </section>;
}
