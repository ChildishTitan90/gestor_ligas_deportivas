import assert from "node:assert/strict";
import test from "node:test";
import { createReportDemo } from "@/features/match-reports/demo-data";
import { projectConfirmedReport } from "./report-projection";

test("solo proyecta una cédula confirmada y un partido finalizado", () => {
  const draft = createReportDemo("draft");
  assert.throws(() => projectConfirmedReport(draft), /CONFIRMED_REPORT_REQUIRED/);
  const confirmed = createReportDemo("confirmed");
  confirmed.match.status.code = "FINISHED";
  assert.ok(confirmed.report.confirmedAt);
  const projected = projectConfirmedReport(confirmed);
  assert.ok(projected.events?.every(event => !("description" in event) && !projected.lineups?.home.includes(event.id)));
  assert.ok(projected.events?.some(event => event.code === "GOAL"));
  assert.deepEqual(Object.keys(projected).sort(), ["events", "lineups", "pitches"]);
  assert.ok(!JSON.stringify(projected).includes("signatures"));
});
