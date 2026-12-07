import { z } from "zod";
import type { ReportEvent } from "./types";

export const clockActionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("start"), halfMinutes: z.number().int().min(1).max(120), breakMinutes: z.number().int().min(1).max(120) }),
  z.strictObject({ type: z.literal("add-time"), minutes: z.number().int().min(0).max(60) }),
  z.strictObject({ type: z.literal("end-half") }),
  z.strictObject({ type: z.literal("set-break"), minutes: z.number().int().min(1).max(120) }),
  z.strictObject({ type: z.literal("start-second") }),
  z.strictObject({ type: z.literal("start-extra") }),
  z.strictObject({ type: z.literal("start-extra-second") }),
]);
const boundaryKeys = ["firstStartedAt", "firstEndedAt", "secondStartedAt", "secondEndedAt", "extraFirstStartedAt", "extraFirstEndedAt", "extraSecondStartedAt", "extraSecondEndedAt"] as const;
type Boundary = typeof boundaryKeys[number];
type ClockSource = "server" | "device";
export const matchClockSchema = z.strictObject({
  boundaries: z.strictObject({ firstStartedAt: z.iso.datetime().optional(), firstEndedAt: z.iso.datetime().optional(),
    secondStartedAt: z.iso.datetime().optional(), secondEndedAt: z.iso.datetime().optional(),
    extraFirstStartedAt: z.iso.datetime().optional(), extraFirstEndedAt: z.iso.datetime().optional(),
    extraSecondStartedAt: z.iso.datetime().optional(), extraSecondEndedAt: z.iso.datetime().optional() }).optional(),
  boundarySources: z.partialRecord(z.enum(boundaryKeys), z.enum(["server", "device"])).optional(),
  phase: z.enum(["FIRST_HALF", "BREAK", "SECOND_HALF", "ENDED", "EXTRA_FIRST", "EXTRA_BREAK", "EXTRA_SECOND", "EXTRA_ENDED"]),
  phaseStartedAt: z.iso.datetime(), endedAt: z.iso.datetime().nullable(),
  halfMinutes: z.number().int().min(1).max(120), breakMinutes: z.number().int().min(1).max(120),
  extraMinutes: z.number().int().min(0).max(60), extraDeclared: z.boolean(),
});
export type ClockAction = z.infer<typeof clockActionSchema>;
export type MatchClock = z.infer<typeof matchClockSchema>;
export function verifiedClockBoundaries(clock?: MatchClock | null) {
  const verified: Partial<Record<Boundary, string>> = {};
  for (const key of boundaryKeys) {
    if (clock?.boundarySources?.[key] === "server" && clock.boundaries?.[key]) verified[key] = clock.boundaries[key];
  }
  return verified;
}
export function advanceMatchClock(current: MatchClock | null, action: ClockAction, now: string, source: ClockSource = "device"): MatchClock {
  const mark = (key: Boundary) => ({
    boundaries: { ...current?.boundaries, [key]: now },
    boundarySources: { ...current?.boundarySources, [key]: source },
  });
  if (action.type === "start") {
    if (current) throw Error("CLOCK_ALREADY_STARTED");
    return { ...mark("firstStartedAt"), phase: "FIRST_HALF", phaseStartedAt: now, endedAt: null, halfMinutes: action.halfMinutes, breakMinutes: action.breakMinutes, extraMinutes: 0, extraDeclared: false };
  }
  if (!current) throw Error("CLOCK_NOT_STARTED");
  const running = current.phase === "FIRST_HALF" || current.phase === "SECOND_HALF" || current.phase === "EXTRA_FIRST" || current.phase === "EXTRA_SECOND";
  if (action.type === "add-time" && running) return { ...current, extraMinutes: action.minutes, extraDeclared: true };
  if (action.type === "set-break" && current.phase === "BREAK") return { ...current, breakMinutes: action.minutes };
  if (action.type === "start-second" && current.phase === "BREAK") return { ...current, ...mark("secondStartedAt"), phase: "SECOND_HALF", phaseStartedAt: now, extraMinutes: 0, extraDeclared: false };
  if (action.type === "start-extra" && current.phase === "ENDED") return { ...current, ...mark("extraFirstStartedAt"), phase: "EXTRA_FIRST", phaseStartedAt: now, endedAt: null, extraMinutes: 0, extraDeclared: false };
  if (action.type === "start-extra-second" && current.phase === "EXTRA_BREAK") return { ...current, ...mark("extraSecondStartedAt"), phase: "EXTRA_SECOND", phaseStartedAt: now, extraMinutes: 0, extraDeclared: false };
  if (action.type === "end-half" && running) {
    if (current.phase.startsWith("EXTRA_") && Date.parse(now) - Date.parse(current.phaseStartedAt) < (15 + current.extraMinutes) * 60_000) throw Error("EXTRA_TIME_NOT_ELAPSED");
    if (current.phase === "FIRST_HALF") return { ...current, ...mark("firstEndedAt"), phase: "BREAK", phaseStartedAt: now, extraMinutes: 0, extraDeclared: false };
    if (current.phase === "SECOND_HALF") return { ...current, ...mark("secondEndedAt"), phase: "ENDED", endedAt: now };
    if (current.phase === "EXTRA_FIRST") return { ...current, ...mark("extraFirstEndedAt"), phase: "EXTRA_BREAK", phaseStartedAt: now, extraMinutes: 0, extraDeclared: false };
    return { ...current, ...mark("extraSecondEndedAt"), phase: "EXTRA_ENDED", endedAt: now };
  }
  throw Error("CLOCK_PHASE_CONFLICT");
}
export function clockReading(clock: MatchClock, now: number) {
  const elapsed = Math.max(0, Math.floor(((clock.endedAt ? Date.parse(clock.endedAt) : now) - Date.parse(clock.phaseStartedAt)) / 1000));
  const running = ["FIRST_HALF", "SECOND_HALF", "EXTRA_FIRST", "EXTRA_SECOND"].includes(clock.phase);
  const resting = clock.phase === "BREAK" || clock.phase === "EXTRA_BREAK";
  const base = (clock.phase === "BREAK" ? clock.breakMinutes : clock.phase === "EXTRA_BREAK" ? 1 : clock.phase.startsWith("EXTRA_") ? 15 : clock.halfMinutes) * 60;
  const periodMinute = resting ? 0 : Math.floor(elapsed / 60);
  const periodNumber = clock.phase === "FIRST_HALF" ? 1 : clock.phase === "SECOND_HALF" || clock.phase === "BREAK" || clock.phase === "ENDED" ? 2 : clock.phase === "EXTRA_FIRST" ? 3 : 4;
  const minute = periodMinute + (periodNumber === 1 ? 0 : periodNumber === 2 ? clock.halfMinutes : 2 * clock.halfMinutes + (periodNumber === 4 ? 15 : 0));
  return { elapsed, running, periodNumber, minute, periodMinute, second: resting ? 0 : elapsed % 60, remaining: Math.max(0, base - elapsed), baseReached: elapsed >= base, timeReached: elapsed >= base + clock.extraMinutes * 60 };
}
/** Solo examina eventos nuevos o modificados; los antecedentes no cambian al descansar.
 * La fase procede del servidor, nunca de una hora/fase declarada por el navegador. */
export function breakEventError(clock: MatchClock | null, previous: ReportEvent[], next: ReportEvent[]) {
  if (clock?.phase !== "BREAK" && clock?.phase !== "EXTRA_BREAK") return null;
  for (const event of next) {
    const old = previous.find(e => e.id === event.id);
    if (old && [...new Set([...Object.keys(old), ...Object.keys(event)])].every(key => (old[key as keyof ReportEvent] ?? null) === (event[key as keyof ReportEvent] ?? null))) continue;
    if (event.typeCode !== "SUBSTITUTION") return "BREAK_SUBSTITUTIONS_ONLY";
    const period = clock.phase === "BREAK" ? 2 : 4;
    const minute = clock.phase === "BREAK" ? clock.halfMinutes : clock.halfMinutes * 2 + 15;
    if (event.periodNumber !== period || event.minute !== minute || event.second !== 0 || event.periodMinute !== 0) return "BREAK_SUBSTITUTION_TIME";
  }
  return null;
}
export const formatClock = (seconds: number) => `${Math.floor(Math.max(0, seconds) / 60).toString().padStart(2, "0")}:${(Math.max(0, seconds) % 60).toString().padStart(2, "0")}`;
