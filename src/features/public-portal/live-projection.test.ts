import assert from "node:assert/strict";
import test from "node:test";
import { createReportDemo } from "@/features/match-reports/demo-data";
import { projectLiveReport } from "./live-projection";

test("la cronología provisional solo contiene eventos deportivos y marcador derivado", () => {
  const draft = createReportDemo("draft");
  draft.match.status.code = "IN_PROGRESS";
  const goal = draft.report.events.find(event => event.typeCode === "GOAL");
  assert.ok(goal);
  goal.second = 34;
  draft.report.events.push({ id: "private-incident", typeCode: "SERIOUS_INCIDENT", teamId: null, playerId: null,
    outgoingPlayerId: null, periodNumber: 1, minute: 13, description: "Observación privada" });
  const projected = projectLiveReport(draft);
  assert.equal(projected.homeScore, 1);
  assert.ok(projected.events?.some(event => event.id === goal.id && event.second === 34));
  assert.ok(!JSON.stringify(projected).includes("Observación privada"));
  assert.deepEqual(Object.keys(projected).sort(), ["awayScore", "events", "homeScore"]);
  draft.report.status = "CONFIRMED";
  assert.throws(() => projectLiveReport(draft), /LIVE_REPORT_REQUIRED/);
});
