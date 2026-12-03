import type { PublicMatch } from "./football-portal";

type Pitch = NonNullable<PublicMatch["pitches"]>["home"];

/** Vista de solo lectura de la geometría y titulares confirmados de la cédula de Vic. */
export function PublicLineup({ team, players, pitch }: { team: string; players: string[]; pitch?: Pitch }) {
  return <section aria-label={`Alineación de ${team}`} className="min-w-0">
    <h3 className="mb-3 font-semibold text-primary">{team}{pitch?.formation ? <span className="ml-2 text-sm font-normal text-muted">{pitch.formation}</span> : null}</h3>
    {pitch?.slots.length ? <div className="relative mx-auto aspect-[0.75] max-w-md overflow-hidden rounded-xl border border-[var(--pitch-line)] bg-[var(--pitch)] text-[var(--pitch-foreground)]">
      <svg viewBox="0 0 100 145" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full" aria-hidden="true"><g fill="none" stroke="var(--pitch-line)" strokeWidth=".5"><rect x="4" y="4" width="92" height="137" /><path d="M4 72.5H96M28 4V24H72V4M28 141V121H72V141" /><circle cx="50" cy="72.5" r="12" /></g></svg>
      {pitch.slots.map((slot, index) => <span key={`${index}-${slot.name}`} style={{ left: `${slot.x}%`, top: `${slot.y}%` }} className="absolute flex w-[22%] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 text-center"><span className="grid size-8 place-items-center rounded-full border border-white bg-white/20 text-xs font-bold sm:size-10">{slot.jersey ?? "•"}</span><span className="max-w-full rounded bg-black/60 px-1 text-[10px] leading-tight break-words sm:text-xs">{slot.name}</span></span>)}
    </div> : null}
    <details className="mt-3 rounded-xl border border-border p-3" open={!pitch?.slots.length}><summary className="cursor-pointer font-semibold text-primary">Titulares en lista</summary><ol className="mt-3 space-y-2">{players.map((player, index) => <li key={`${index}-${player}`} className="text-sm">{player}</li>)}</ol></details>
  </section>;
}
