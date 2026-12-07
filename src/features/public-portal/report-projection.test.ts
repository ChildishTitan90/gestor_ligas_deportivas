import assert from "node:assert/strict";
import test from "node:test";
import { createReportDemo } from "@/features/match-reports/demo-data";
import { projectConfirmedReport, projectPublishedScheduleReport, projectSealedLineups } from "./report-projection";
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

test("los titulares cerrados pueden publicarse antes del inicio sin exponer el borrador", () => {
  const draft = createReportDemo("draft");
  draft.match.status.code = "CONFIRMED";
  draft.report.lineupsLock = null;
  assert.throws(() => projectSealedLineups(draft), /SEALED_LINEUPS_REQUIRED/);
  draft.report.lineupsLock = { operationId: "11111111-1111-4111-8111-111111111111", lockedAt: "2026-12-07T18:00:00.000Z" };
  const projected = projectSealedLineups(draft);
  assert.deepEqual(Object.keys(projected).sort(), ["lineups", "pitches"]);
  assert.ok(!JSON.stringify(projected).includes("signatures"));
  assert.ok(!JSON.stringify(projected).includes("incidents"));
  draft.match.status.code = "IN_PROGRESS";
  assert.deepEqual(projectSealedLineups(draft), projected);
});

test("la publicación previa al inicio muestra titulares sin marcador ni eventos provisionales", () => {
  const draft = createReportDemo("draft");
  draft.match.status.code = "CONFIRMED";
  const previous = { id: draft.match.id, category: draft.match.category, round: draft.match.matchday,
    home: draft.match.home.name, away: draft.match.away.name, date: draft.match.startsAt, venue: draft.match.venue,
    status: "Programado", homeScore: 2, awayScore: 1, events: [{ id: "11111111-1111-4111-8111-111111111111", minute: 1, label: "Gol", team: draft.match.home.name }] };
  const published = projectPublishedScheduleReport(previous, draft);
  assert.ok(published.lineups?.home.length);
  assert.ok(published.pitches?.home.slots.length);
  assert.equal(published.homeScore, undefined);
  assert.equal(published.events, undefined);
  assert.equal(published.status, "Programado");
});
