import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import nextEnv from "@next/env";
import { Prisma } from "@prisma/client";
import { DEMO_PASSWORD } from "../prisma/seed-demo-data";
import { readDevelopmentSeedDatabaseUrl } from "../prisma/seed-env";
import { getPrisma } from "../src/server/db/prisma";
import { buildOfficialMatchSnapshotInTransaction } from "../src/features/public-portal/server/match-publications";
import { readPublicFootball } from "../src/features/public-portal/server/public-read";

nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error() {} });
readDevelopmentSeedDatabaseUrl();
const db = getPrisma();
const base = "http://localhost:3000";
const reason = "Retirada temporal para comprobar la consulta pública";
let temporaryPublicationId: string | null = null;
let auditActorId: string | null = null;

class Session {
  private cookies = new Map<string, string>();
  async request(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (this.cookies.size) headers.set("cookie", [...this.cookies].map(([key, value]) => `${key}=${value}`).join("; "));
    const response = await fetch(`${base}${path}`, { ...init, headers, redirect: "manual" });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      const separator = pair.indexOf("=");
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      if (!value || /max-age=0\b/i.test(cookie)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return response;
  }
  async login() {
    const csrf = await (await this.request("/api/auth/csrf")).json() as { csrfToken: string };
    const response = await this.request("/api/auth/callback/credentials", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrfToken: csrf.csrfToken, callbackUrl: "/access", json: "true", email: "premier-secretaria", password: DEMO_PASSWORD }),
    });
    assert.equal(response.status, 200);
    assert.ok(((await response.json()) as { url: string }).url.endsWith("/access"));
  }
}

const guest = async (leagueId: string) => {
  const response = await fetch(`${base}/futbol?liga=${leagueId}`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control") ?? "", /no-store/i);
  return response.text();
};

try {
  const [league, creator, reviewer, secretary] = await Promise.all([
    db.leagues.findFirstOrThrow({ where: { name: "Premier League · Demostración" }, select: { id: true } }),
    db.users.findFirstOrThrow({ where: { username: "premier-programador" }, select: { id: true } }),
    db.users.findFirstOrThrow({ where: { username: "premier-presidencia" }, select: { id: true } }),
    db.users.findFirstOrThrow({ where: { username: "premier-secretaria" }, select: { id: true } }),
  ]);
  auditActorId = reviewer.id;
  const candidate = await db.publications.findFirstOrThrow({ where: { league_id: league.id, type: "RESULTS", status: "REVIEW", match_id: { not: null } }, select: { match_id: true } });
  const matchId = candidate.match_id!;
  assert.equal(await db.publications.count({ where: { match_id: matchId, type: "RESULTS", status: "PUBLISHED" } }), 0);
  const initial = await readPublicFootball(league.id);
  assert.equal(initial.kind, "published");
  assert.ok(!initial.data.matches.some(match => match.id === matchId));
  assert.ok(!(await guest(league.id)).includes(matchId));

  const publication = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT set_config('app.user_id', ${reviewer.id}, true), set_config('app.reason', 'Crear publicación temporal para probar retirada', true)`;
    const current = await buildOfficialMatchSnapshotInTransaction(tx, matchId);
    return tx.publications.create({ data: { league_id: current.leagueId, season_id: current.seasonId, match_id: matchId,
      type: "RESULTS", status: "PUBLISHED", public_data: current.snapshot as unknown as Prisma.InputJsonValue,
      source_ref: current.snapshot.source, created_by: creator.id, reviewed_by: reviewer.id,
      published_by: secretary.id, published_at: new Date() }, select: { id: true, public_data: true } });
  });
  temporaryPublicationId = publication.id;
  const source = (publication.public_data as { source: { reportId: string } }).source;
  const visible = await readPublicFootball(league.id);
  assert.equal(visible.kind, "published");
  assert.ok(visible.data.matches.some(match => match.id === matchId));
  const visibleHtml = await guest(league.id);
  assert.ok(visibleHtml.includes(matchId), "La publicación nueva no llegó a la página pública.");
  for (const forbidden of [source.reportId, creator.id, "password_hash", "signature_file_id", "storage_key", "/api/player-documents/", "/api/match-reports/"])
    assert.ok(!visibleHtml.includes(forbidden), `La página expuso un dato privado: ${forbidden}`);
  const privateId = randomUUID();
  for (const request of [
    { path: `/api/match-reports/${matchId}/signatures/${privateId}`, method: "GET", status: 401 },
    { path: `/api/player-documents/${privateId}/download`, method: "POST", status: 401 },
    { path: `/api/disciplinary-cases/${privateId}/evidence/${privateId}/download`, method: "POST", status: 403 },
  ]) {
    const response = await fetch(`${base}${request.path}`, { method: request.method, redirect: "manual", headers: { origin: base, ...(request.path.includes("player-documents") ? { "content-type": "application/json" } : {}) }, ...(request.path.includes("player-documents") ? { body: "{}" } : {}) });
    assert.equal(response.status, request.status, request.path);
    assert.match(response.headers.get("content-type") ?? "", /application\/json/i);
  }
  process.stdout.write("VISIBLE: partido temporal publicado, sin datos privados ni rutas de archivos.\n");
  process.stdout.write("ARCHIVOS PRIVADOS: firma, documento y evidencia rechazados sin sesión.\n");

  const session = new Session();
  await session.login();
  const page = await session.request("/portal/publications");
  assert.equal(page.status, 200);
  const html = await page.text();
  const form = [...html.matchAll(/<form\b[\s\S]*?<\/form>/g)].map(match => match[0])
    .find(value => value.includes(`value="${publication.id}"`) && value.includes("Retirar publicación"));
  assert.ok(form, "No apareció el botón para retirar la publicación temporal.");
  const actionId = form.match(/name="(\$ACTION_ID_[^"]+)"/)?.[1];
  assert.ok(actionId);
  const body = new FormData();
  body.set(actionId, "");
  body.set("id", publication.id);
  body.set("reason", reason);
  const response = await session.request("/portal/publications", { method: "POST", headers: { origin: base }, body });
  assert.equal(response.status, 303);
  assert.ok(response.headers.get("location")?.includes("result=withdrawn"));
  const withdrawn = await db.publications.findUniqueOrThrow({ where: { id: publication.id }, select: { status: true, withdrawn_by: true, withdrawn_at: true, withdrawal_reason: true } });
  assert.equal(withdrawn.status, "WITHDRAWN");
  assert.equal(withdrawn.withdrawn_by, secretary.id);
  assert.ok(withdrawn.withdrawn_at);
  assert.equal(withdrawn.withdrawal_reason, reason);
  const updated = await readPublicFootball(league.id);
  assert.equal(updated.kind, "published");
  assert.ok(!updated.data.matches.some(match => match.id === matchId));
  const afterHtml = await guest(league.id);
  assert.ok(!afterHtml.includes(matchId), "La página conservó el partido retirado.");
  process.stdout.write("RETIRADO: desapareció de la consulta y de una nueva respuesta HTTP sin caché.\n");
} finally {
  if (temporaryPublicationId && auditActorId) {
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT set_config('app.user_id', ${auditActorId}, true), set_config('app.reason', 'Eliminar publicación temporal de la prueba local', true)`;
      await tx.publications.delete({ where: { id: temporaryPublicationId! } });
    });
    assert.equal(await db.publications.count({ where: { id: temporaryPublicationId } }), 0);
  }
  await db.$disconnect();
}
