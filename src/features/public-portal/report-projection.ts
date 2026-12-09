import type { ReportDemoData } from "@/features/match-reports/types";
import { keeperKit, teamTactics } from "@/features/match-reports/tactics";
import type { PublicMatch } from "./components/football-portal";
import { projectLiveReport } from "./live-projection";

/** Allowlist para copiar una cédula oficial a una publicación; nunca expone el borrador completo. */
export function projectConfirmedReport(data: ReportDemoData): Pick<PublicMatch, "events" | "lineups" | "pitches"> {
  if (data.report.status !== "CONFIRMED" || !data.report.confirmedAt || data.match.status.code !== "FINISHED") {
    throw new Error("CONFIRMED_REPORT_REQUIRED");
  }
  const teamName = (id: string | null) => id === data.match.home.id ? data.match.home.name : id === data.match.away.id ? data.match.away.name : null;
  const playerName = (id: string | null) => data.players.find(player => player.id === id)?.name ?? null;
  const events = data.report.events.flatMap(event => {
    const team = teamName(event.teamId);
    const label = data.eventTypes.find(type => type.code === event.typeCode)?.label;
    // Incidentes privados y tipos desconocidos no pasan a la cronología pública.
    if (!team || !label || !["GOAL", "OWN_GOAL", "ASSIST", "CAUTION", "SENDING_OFF", "SUBSTITUTION", "INJURY"].includes(event.typeCode)) return [];
    const player = playerName(event.playerId);
    return [{ id: event.id, minute: event.minute, ...(event.second == null ? {} : { second: event.second }), code: event.typeCode, label, team, ...(player ? { player } : {}) }];
  }).sort((a, b) => (a.minute ?? Number.MAX_SAFE_INTEGER) - (b.minute ?? Number.MAX_SAFE_INTEGER));
  return { events, ...projectLineups(data) };
}

/** El sello de la cédula fija los titulares antes del inicio; la copia pública
 * sigue limitada a los campos deportivos autorizados por la publicación. */
export function projectSealedLineups(data: ReportDemoData): Pick<PublicMatch, "lineups" | "pitches"> {
  if (data.report.status !== "DRAFT" || !data.report.lineupsLock || !["CONFIRMED", "IN_PROGRESS"].includes(data.match.status.code)) {
    throw new Error("SEALED_LINEUPS_REQUIRED");
  }
  return projectLineups(data);
}

export function projectPublishedScheduleReport(previous: PublicMatch, data: ReportDemoData): PublicMatch {
  const lineups = projectSealedLineups(data);
  if (data.match.status.code === "IN_PROGRESS") return { ...previous, ...lineups, ...projectLiveReport(data), status: "En vivo · datos provisionales" };
  return { id: previous.id, category: previous.category, round: previous.round, home: previous.home, away: previous.away,
    date: previous.date, venue: previous.venue, ...lineups, status: "Programado" };
}

function projectLineups(data: ReportDemoData): Pick<PublicMatch, "lineups" | "pitches"> {
  const playerName = (id: string | null) => data.players.find(player => player.id === id)?.name ?? null;
  const lineup = (teamId: string) => data.report.lineups.filter(row => row.selected && row.starter && data.players.some(player => player.id === row.playerId && player.teamId === teamId)).map(row => {
    const name = playerName(row.playerId)!;
    return row.matchJersey == null ? name : `${row.matchJersey} · ${name}`;
  });
  const pitch = (teamId: string) => {
    const tactics = teamTactics(data, data.report, teamId);
    return { formation: tactics.formation, kit: tactics.kit, keeperKit: tactics.keeperKit ?? (tactics.kit ? keeperKit(tactics) : null), slots: tactics.slots.flatMap((slot, index) => {
      if (!slot.playerId) return [];
      const name = playerName(slot.playerId);
      if (!name) return [];
      const jersey = data.report.lineups.find(row => row.playerId === slot.playerId)?.matchJersey ?? null;
      return [{ x: slot.x, y: slot.y, name, jersey, goalkeeper: index === 0 }];
    }) };
  };
  return { lineups: { home: lineup(data.match.home.id), away: lineup(data.match.away.id) }, pitches: { home: pitch(data.match.home.id), away: pitch(data.match.away.id) } };
}
