import assert from "node:assert/strict";
import test from "node:test";
import { createReportDemo } from "@/features/match-reports/demo-data";
import { projectConfirmedReport } from "./report-projection";
import { defaultUniformKits } from "@/features/clubs/uniform-kits";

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

test("la publicación conserva los uniformes elegidos para titulares y portero", () => {
  const confirmed = createReportDemo("confirmed");
  confirmed.match.status.code = "FINISHED";
  const home = confirmed.match.home.id;
  const away = confirmed.match.away.id;
  const keeper = { primary: { r: 245, g: 197, b: 66 }, secondary: { r: 23, g: 40, b: 45 } };
  confirmed.report.tactics![home] = { ...confirmed.report.tactics![home], kit: defaultUniformKits.home, keeperKit: keeper };
  confirmed.report.tactics![away] = { ...confirmed.report.tactics![away], kit: defaultUniformKits.away };
  const projected = projectConfirmedReport(confirmed);
  assert.deepEqual(projected.pitches?.home.kit, defaultUniformKits.home);
  assert.deepEqual(projected.pitches?.home.keeperKit, keeper);
  assert.deepEqual(projected.pitches?.away.kit, defaultUniformKits.away);
  assert.equal(projected.pitches?.home.slots[0]?.goalkeeper, true);
  assert.ok(projected.pitches?.home.slots.slice(1).every(slot => slot.goalkeeper === false));
});
