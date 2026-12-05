import assert from "node:assert/strict";
import nextEnv from "@next/env";
import { Prisma } from "@prisma/client";
import { DEMO_CONTEXT, DEMO_PASSWORD } from "../prisma/seed-demo-data";
import { getPrisma } from "../src/server/db/prisma";
import { readDevelopmentSeedDatabaseUrl } from "../prisma/seed-env";
import { AuthorizationError } from "../src/server/auth/authorization";
import { approveMatchPublication, buildOfficialMatchSnapshotInTransaction, publishMatchPublication } from "../src/features/public-portal/server/match-publications";
import { advanceSchedulePublication } from "../src/features/public-portal/server/schedule-publications";
import { withdrawPublication } from "../src/features/public-portal/server/withdraw-publication";

nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error() {} });
readDevelopmentSeedDatabaseUrl();
const db = getPrisma();
const reason = "Prueba local de acceso no autorizado";
let temporaryPublicationId: string | null = null;
let temporaryRoleId: string | null = null;
let auditActorId: string | null = null;

class LocalSession {
  private cookies = new Map<string, string>();
  async request(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (this.cookies.size) headers.set("cookie", [...this.cookies].map(([key, value]) => `${key}=${value}`).join("; "));
    const response = await fetch(`http://localhost:3000${path}`, { ...init, headers, redirect: "manual" });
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
  async login(username: string) {
    const csrf = await (await this.request("/api/auth/csrf")).json() as { csrfToken: string };
    const response = await this.request("/api/auth/callback/credentials", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrfToken: csrf.csrfToken, callbackUrl: "/access", json: "true", email: username, password: DEMO_PASSWORD }),
    });
    assert.equal(response.status, 200);
    const result = await response.json() as { url: string };
    assert.ok(result.url.endsWith("/access"), "No se pudo iniciar sesión con el proponente de demostración.");
  }
}

try {
  const [programador, presidencia, secretaria, arbitro, delegado, secretaryRole, premier] = await Promise.all([
    db.users.findFirstOrThrow({ where: { username: "premier-programador" }, select: { id: true } }),
    db.users.findFirstOrThrow({ where: { username: "premier-presidencia" }, select: { id: true } }),
    db.users.findFirstOrThrow({ where: { username: "premier-secretaria" }, select: { id: true } }),
    db.users.findFirstOrThrow({ where: { username: "premier-arbitro" }, select: { id: true } }),
    db.users.findFirstOrThrow({ where: { username: "demo-delegado-a" }, select: { id: true } }),
    db.roles.findUniqueOrThrow({ where: { code: "SECRETARY" }, select: { id: true } }),
    db.leagues.findFirstOrThrow({ where: { name: "Premier League · Demostración" }, select: { id: true } }),
  ]);
  auditActorId = presidencia.id;
  const own = await db.publications.findMany({ where: { league_id: premier.id, type: "RESULTS", status: { in: ["DRAFT", "REVIEW", "PUBLISHED"] } }, select: { id: true, status: true, created_by: true, match_id: true }, orderBy: { created_at: "desc" } });
  const draft = own.find(row => row.status === "DRAFT");
  const review = own.find(row => row.status === "REVIEW" && row.created_by === programador.id);
  const published = own.find(row => row.status === "PUBLISHED");
  const foreign = await db.publications.findFirst({ where: { league_id: { not: premier.id }, status: "PUBLISHED", type: "SCHEDULE" }, select: { id: true } });
  const clubLeaguePublication = await db.publications.findFirst({ where: { league_id: DEMO_CONTEXT.leagueId, status: "PUBLISHED", type: "SCHEDULE" }, select: { id: true } });
  assert.ok(draft && review?.match_id && published && foreign && clubLeaguePublication, "Faltan datos de demostración para comprobar permisos.");
  const ids = [draft.id, review.id, published.id, foreign.id, clubLeaguePublication.id];
  const before = await db.publications.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, reviewed_by: true, published_by: true, withdrawn_by: true, withdrawn_at: true, withdrawal_reason: true }, orderBy: { id: "asc" } });
  const denied = async (label: string, action: () => Promise<unknown>) => {
    await assert.rejects(action, AuthorizationError, label);
    process.stdout.write(`RECHAZADO: ${label}\n`);
  };

  await denied("árbitro aprueba", () => approveMatchPublication(arbitro.id, draft.id));
  await denied("árbitro publica", () => publishMatchPublication(arbitro.id, review.id));
  await denied("árbitro retira", () => withdrawPublication(arbitro.id, { publicationId: published.id, reason }));
  await denied("presidencia de Premier aprueba en otra liga", () => advanceSchedulePublication(presidencia.id, foreign.id, "approve"));
  await denied("secretaría de Premier publica en otra liga", () => advanceSchedulePublication(secretaria.id, foreign.id, "publish"));
  await denied("secretaría de Premier retira en otra liga", () => withdrawPublication(secretaria.id, { publicationId: foreign.id, reason }));
  await denied("delegado de club aprueba en su liga", () => advanceSchedulePublication(delegado.id, clubLeaguePublication.id, "approve"));
  await denied("delegado de club publica en su liga", () => advanceSchedulePublication(delegado.id, clubLeaguePublication.id, "publish"));
  await denied("delegado de club retira en su liga", () => withdrawPublication(delegado.id, { publicationId: clubLeaguePublication.id, reason }));
  await denied("el proponente sin permiso intenta publicar", () => publishMatchPublication(programador.id, review.id));

  // Esta publicación usa una copia recién calculada, de modo que el rechazo
  // pruebe la separación de personas y no una fuente antigua.
  const temporary = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT set_config('app.user_id', ${presidencia.id}, true), set_config('app.reason', 'Preparar caso local temporal de separación de funciones', true)`;
    const source = await buildOfficialMatchSnapshotInTransaction(tx, review.match_id!);
    const role = await tx.user_roles.create({ data: { user_id: programador.id, role_id: secretaryRole.id, league_id: premier.id }, select: { id: true } });
    const publication = await tx.publications.create({ data: {
      league_id: source.leagueId, season_id: source.seasonId, match_id: review.match_id,
      type: "RESULTS", status: "REVIEW", created_by: programador.id, reviewed_by: presidencia.id,
      public_data: source.snapshot as unknown as Prisma.InputJsonValue,
      source_ref: source.snapshot.source,
    }, select: { id: true } });
    return { roleId: role.id, publicationId: publication.id };
  });
  temporaryRoleId = temporary.roleId;
  temporaryPublicationId = temporary.publicationId;
  await denied("proponente con permiso de publicación y fuente vigente", () => publishMatchPublication(programador.id, temporary.publicationId));
  assert.equal((await db.publications.findUniqueOrThrow({ where: { id: temporary.publicationId }, select: { status: true } })).status, "REVIEW");

  if (process.argv.includes("--http")) {
    const formFor = (html: string, id: string, action?: string) => {
      const form = [...html.matchAll(/<form\b[\s\S]*?<\/form>/g)].map(match => match[0])
        .find(value => value.includes(`value="${id}"`) && (!action || value.includes(`value="${action}"`)));
      assert.ok(form, `No apareció el formulario ${action ?? "retirar"} de prueba.`);
      const actionId = form.match(/name="(\$ACTION_ID_[^"]+)"/)?.[1];
      assert.ok(actionId, "Falta el identificador del formulario del botón.");
      return actionId;
    };
    const submit = async (session: LocalSession, actionId: string, id: string, action?: string) => {
      const body = new FormData();
      body.set(actionId, "");
      body.set("id", id);
      if (action) body.set("action", action);
      else body.set("reason", reason);
      const response = await session.request("/portal/publications", { method: "POST", headers: { origin: "http://localhost:3000" }, body });
      assert.equal(response.status, 303);
      assert.ok(response.headers.get("location")?.includes("result=not-allowed"), "El formulario no comunicó el rechazo por permiso.");
    };
    const session = new LocalSession();
    await session.login("premier-programador");
    const page = await session.request("/portal/publications");
    assert.equal(page.status, 200);
    const html = await page.text();
    const publishActionId = formFor(html, temporary.publicationId, "publish");
    await submit(session, publishActionId, temporary.publicationId, "publish");
    assert.equal((await db.publications.findUniqueOrThrow({ where: { id: temporary.publicationId }, select: { status: true } })).status, "REVIEW");
    process.stdout.write("RECHAZADO EN PANTALLA: proponente con permiso temporal, sin publicación.\n");

    const presidentSession = new LocalSession();
    await presidentSession.login("premier-presidencia");
    const presidentPage = await presidentSession.request("/portal/publications");
    assert.equal(presidentPage.status, 200);
    const presidentHtml = await presidentPage.text();
    const approveActionId = formFor(presidentHtml, draft.id, "approve");
    const withdrawActionId = formFor(presidentHtml, published.id);
    const refereeSession = new LocalSession();
    await refereeSession.login("premier-arbitro");
    assert.equal((await refereeSession.request("/portal/publications")).status, 404);
    await submit(refereeSession, approveActionId, draft.id, "approve");
    await submit(refereeSession, publishActionId, temporary.publicationId, "publish");
    await submit(refereeSession, withdrawActionId, published.id);
    process.stdout.write("RECHAZADO POR FORMULARIO: árbitro no aprueba, publica ni retira.\n");

    const secretarySession = new LocalSession();
    await secretarySession.login("premier-secretaria");
    await submit(secretarySession, withdrawActionId, foreign.id);
    process.stdout.write("RECHAZADO POR FORMULARIO: secretaría no retira otra liga.\n");

    const delegateSession = new LocalSession();
    await delegateSession.login("demo-delegado-a");
    assert.equal((await delegateSession.request("/portal/publications")).status, 404);
    await submit(delegateSession, withdrawActionId, clubLeaguePublication.id);
    process.stdout.write("RECHAZADO POR FORMULARIO: delegado no retira una publicación de su liga.\n");
  }

  const after = await db.publications.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, reviewed_by: true, published_by: true, withdrawn_by: true, withdrawn_at: true, withdrawal_reason: true }, orderBy: { id: "asc" } });
  assert.deepEqual(after, before, "Un intento rechazado modificó una publicación.");
  process.stdout.write("SIN CAMBIOS: estados, responsables y retirada conservados.\n");
} finally {
  if (auditActorId && (temporaryPublicationId || temporaryRoleId)) await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT set_config('app.user_id', ${auditActorId}, true), set_config('app.reason', 'Retirar datos temporales de la prueba local', true)`;
    if (temporaryPublicationId) await tx.publications.delete({ where: { id: temporaryPublicationId } });
    if (temporaryRoleId) await tx.user_roles.delete({ where: { id: temporaryRoleId } });
  });
  if (temporaryPublicationId) assert.equal(await db.publications.count({ where: { id: temporaryPublicationId } }), 0);
  if (temporaryRoleId) assert.equal(await db.user_roles.count({ where: { id: temporaryRoleId } }), 0);
  await db.$disconnect();
}
