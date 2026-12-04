import { capturedScore } from "@/features/match-reports/score";
import type { ReportDemoData } from "@/features/match-reports/types";
import type { PublicMatch } from "./components/football-portal";

const publicCodes = new Set(["GOAL", "OWN_GOAL", "ASSIST", "CAUTION", "SENDING_OFF", "SUBSTITUTION", "INJURY"]);

/** Solo datos deportivos guardados; no copia el borrador privado ni sus incidencias. */
export function projectLiveReport(data: ReportDemoData): Pick<PublicMatch, "homeScore" | "awayScore" | "events"> {
  if (data.report.status !== "DRAFT" || data.match.status.code !== "IN_PROGRESS") throw new Error("LIVE_REPORT_REQUIRED");
  const teams = new Map([[data.match.home.id, data.match.home.name], [data.match.away.id, data.match.away.name]]);
  const players = new Map(data.players.map(player => [player.id, player]));
  const labels = new Map(data.eventTypes.map(type => [type.code, type.label]));
  const events = data.report.events.flatMap(event => {
    if (!publicCodes.has(event.typeCode) || !event.teamId || !teams.has(event.teamId)) return [];
    const label = labels.get(event.typeCode);
    if (!label) return [];
    const player = event.playerId ? players.get(event.playerId) : null;
    return [{ id: event.id, minute: event.minute, ...(event.second == null ? {} : { second: event.second }),
      code: event.typeCode, label, team: teams.get(event.teamId)!, ...(player?.teamId === event.teamId ? { player: player.name } : {}) }];
  });
  const score = capturedScore(data.report.events, data.match.home.id, data.match.away.id);
  return { homeScore: score.home, awayScore: score.away, events };
}
