import { effectiveCaptain } from "./captaincy";
import { currentPitch, participationPeriods } from "./tactics";
import { participationTimesSchema } from "@/features/matches/eligibility";
import type { MatchReportPresentation, ReportDemoData } from "./types";

/** Comprobaciones de captura; no certifican permisos, elegibilidad ni cierre. */
export function reviewReportStages(data: ReportDemoData, report: MatchReportPresentation) {
  const issues = { lineups: [] as string[], participation: [] as string[], events: [] as string[], closing: [] as string[] };
  const selected = report.lineups.filter(row => row.selected);
  for (const team of [data.match.home, data.match.away]) {
    const rows = selected.filter(row => data.players.some(player => player.id === row.playerId && player.teamId === team.id));
    if (!rows.length) issues.lineups.push(`${team.shortName}: selecciona a los participantes.`);
    if (!rows.some(row => row.playerId === report.captains[team.id])) issues.lineups.push(`${team.shortName}: selecciona un capitán de la alineación.`);
    if (!report.signatures[team.id] || report.signatures[team.id]?.captainId !== effectiveCaptain(report.captains[team.id],report.events,team.id)) issues.closing.push(`${team.shortName}: falta capturar y confirmar la firma del capitán.`);
    const tactics = report.tactics?.[team.id];
    if (tactics && currentPitch(tactics.slots, report.events, team.id).problems.length) issues.events.push(`${team.shortName}: revisa la secuencia de cambios.`);
    if (rows.filter(row => row.starter).length > 11) issues.lineups.push(`${team.shortName}: hay más de once titulares.`);
    const jerseys = rows.map(row => row.matchJersey).filter(value => value !== null);
    if (new Set(jerseys).size !== jerseys.length) issues.lineups.push(`${team.shortName}: hay dorsales repetidos en este partido.`);
  }
  for (const row of selected) {
    const player = data.players.find(player => player.id === row.playerId);
    if (!player?.eligible) issues.lineups.push(`${player?.name ?? "Jugador"}: no está habilitado para alinear.`);
    if (row.matchJersey === null || !Number.isInteger(row.matchJersey) || row.matchJersey < 0) issues.lineups.push(`${player?.name}: indica un dorsal entero no negativo.`);
    if (!participationTimesSchema.safeParse(participationPeriods(row, report.events, report.clock)).success) issues.participation.push(`${player?.name}: revisa los periodos y el orden de entrada/salida.`);
  }
  if ([report.score.home, report.score.away].some(value => value === null || !Number.isInteger(value) || value < 0)) issues.events.push("Completa el marcador con enteros no negativos.");
  for (const event of report.events) {
    const type = data.eventTypes.find(type => type.code === event.typeCode);
    if (!type) { issues.events.push("Hay un evento fuera del catálogo del partido."); continue; }
    if (type.team === "required" && !event.teamId) issues.events.push(`${type.label}: falta el equipo.`);
    if (type.player === "required" && !event.playerId) issues.events.push(`${type.label}: falta el jugador.`);
    if (event.typeCode === "SUBSTITUTION" && (!event.outgoingPlayerId || event.outgoingPlayerId === event.playerId)) issues.events.push("Cambio: indica dos jugadores diferentes.");
    for (const playerId of [event.playerId, event.outgoingPlayerId].filter(Boolean)) {
      if (!selected.some(row => row.playerId === playerId) || !data.players.some(player => player.id === playerId && player.teamId === event.teamId)) issues.events.push(`${type.label}: el jugador debe pertenecer a la alineación del equipo.`);
    }
  }
  // Mismo requisito que el servidor: con reloj iniciado, el cierre exige terminar el tiempo reglamentario.
  if (report.clock && !["ENDED", "EXTRA_ENDED"].includes(report.clock.phase)) issues.closing.push("Termina el segundo tiempo en el reloj del partido antes de finalizar la cédula.");
  return issues;
}

export function reviewReportPresentation(data: ReportDemoData, report: MatchReportPresentation): string[] {
  return [...new Set(Object.values(reviewReportStages(data,report)).flat())];
}

/** Cambiar de pestaña no acredita campos ni convierte el borrador en resultado. */
export function reportCaptureProgress(data: ReportDemoData, report: MatchReportPresentation): boolean[] {
  if (report.noShow) return [false,false,false,false,false];
  if (report.status==="CONFIRMED") return [true,true,true,true,true];
  const sealed=Boolean(report.lineupsLock);
  const issues=reviewReportStages(data,report);
  const ended=!report.clock || report.clock.phase==="EXTRA_ENDED" || report.clock.phase==="ENDED" && !data.match.extraTimeRequired;
  return [sealed,
    sealed && !issues.lineups.length && !issues.participation.length,
    sealed && !issues.events.length,
    sealed && ended && !Object.values(issues).some(list=>list.length),
    false];
}
