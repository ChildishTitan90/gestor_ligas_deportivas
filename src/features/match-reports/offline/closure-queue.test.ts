// Cola real de la cédula (IndexedDB en memoria y servidor simulado que aplica la regla
// CONFIRMATION_REQUIRES_SAVED_DRAFT). Datos sintéticos; sin red, base ni almacenamiento reales.
import assert from "node:assert/strict";
import test from "node:test";
import { isDeepStrictEqual } from "node:util";
import { createReportDemo } from "../demo-data";
import type { ReportCommand, ReportReceipt } from "../contract";
import type { ReportDemoData } from "../types";

// ---------- IndexedDB mínimo: solo lo que usa store.client.ts ----------
type Key = unknown;
const stores = new Map<string, Map<string, { key: Key; value: unknown }>>();
const keyOf = (key: Key) => JSON.stringify(key);
type Range = { lower: unknown[] };
const inRange = (key: Key, range: Range) => Array.isArray(key) && key[0] === range.lower[0];
class Req { result: unknown; error: unknown = null; onsuccess: (() => void) | null = null; onerror: (() => void) | null = null; onupgradeneeded: (() => void) | null = null; onblocked: (() => void) | null = null; }
class Tx {
  oncomplete: (() => void) | null = null; onabort: (() => void) | null = null; error = null;
  private open = 0; private aborted = false; private backup = new Map([...stores].map(([name, rows]) => [name, new Map(rows)]));
  constructor() { setTimeout(() => this.settle(), 0); }
  private settle() { if (!this.open && !this.aborted) { this.open = -1; this.oncomplete?.(); } }
  request(run: () => unknown) {
    const req = new Req(); this.open++;
    setTimeout(() => {
      if (this.aborted) return;
      req.result = run(); req.onsuccess?.(); this.open--;
      setTimeout(() => this.settle(), 0);
    }, 0);
    return req;
  }
  abort() { if (this.aborted) return; this.aborted = true; for (const [name, rows] of this.backup) stores.set(name, rows); setTimeout(() => this.onabort?.(), 0); }
  objectStore(name: string) {
    const rows = () => stores.get(name)!;
    const keyPath = name === "reports" ? (value: { actorId: string; matchId: string }) => [value.actorId, value.matchId] : null;
    return {
      get: (key: Key) => this.request(() => structuredClone(rows().get(keyOf(key))?.value)),
      getAll: (query: Key | Range) => this.request(() => [...rows().values()].filter(row => query && typeof query === "object" && "lower" in (query as object) ? inRange(row.key, query as Range) : keyOf(row.key) === keyOf(query)).map(row => structuredClone(row.value))),
      put: (value: unknown, key?: Key) => this.request(() => { const k = key ?? keyPath!(value as never); rows().set(keyOf(k), { key: k, value: structuredClone(value) }); }),
      delete: (query: Key | Range) => this.request(() => { for (const [k, row] of rows()) if (query && typeof query === "object" && "lower" in (query as object) ? inRange(row.key, query as Range) : k === keyOf(query)) rows().delete(k); }),
      openCursor: (range: Range) => this.request(() => { const first = [...rows().values()].find(row => inRange(row.key, range)); return first ? { value: structuredClone(first.value), continue() {} } : null; }),
    };
  }
}
const db = { transaction: () => new Tx(), close() {}, createObjectStore: (name: string) => { stores.set(name, new Map()); } };
let online = true;
const held = new Set<string>();
Object.assign(globalThis, {
  indexedDB: { open() { const req = new Req(); setTimeout(() => { req.result = db; if (!stores.size) req.onupgradeneeded?.(); req.onsuccess?.(); }, 0); return req; } },
  IDBKeyRange: { bound: (lower: unknown[]) => ({ lower }) },
  window: { addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; } },
});
Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
  get onLine() { return online; },
  locks: { async request(name: string, _options: unknown, callback: (lock: unknown) => Promise<unknown>) {
    if (held.has(name)) return callback(null);
    held.add(name);
    try { return await callback({ name }); } finally { held.delete(name); }
  } },
} });

// ---------- Servidor simulado con la misma regla de cierre ----------
type Server = { version: number; matchVersion: number; draft: ReportCommand["draft"] | null; status: "DRAFT" | "CONFIRMED"; syncs: Map<string, { body: string; receipt: ReportReceipt }>; uploads: string[]; confirmations: number; rejections: string[]; loseNext?: "confirm" };
let server: Server;
function respond(status: number, body: unknown) { return Promise.resolve(Response.json(body, { status })); }
globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
  const url = new URL(String(input), "http://local");
  if (url.pathname.endsWith("/signatures")) {
    const body = JSON.parse(String(init!.body)) as { operationId: string; teamId: string };
    server.uploads.push(body.teamId);
    return respond(200, { fileId: `5${body.operationId.slice(1)}` });
  }
  if (url.pathname === "/api/v1/match-reports/sync" && init?.method === "GET") {
    const found = server.syncs.get(url.searchParams.get("operationId")!);
    return respond(200, found ? { status: "APPLIED", receipt: found.receipt } : { status: "UNKNOWN" });
  }
  if (url.pathname === "/api/v1/match-reports/sync") {
    const command = JSON.parse(String(init!.body)) as ReportCommand;
    const previous = server.syncs.get(command.operationId);
    if (previous) return previous.body === String(init!.body) ? respond(200, previous.receipt) : respond(409, { code: "OPERATION_KEY_REUSED" });
    if (server.status !== "DRAFT") return respond(409, { code: "REPORT_LOCKED" });
    if (command.expectedReportVersion !== server.version) return respond(409, { code: "STALE_VERSION" });
    if (command.kind === "confirm" && !isDeepStrictEqual(server.draft, command.draft)) {
      server.rejections.push("CONFIRMATION_REQUIRES_SAVED_DRAFT");
      return respond(409, { code: "CONFIRMATION_REQUIRES_SAVED_DRAFT" });
    }
    server.version++;
    if (command.kind === "confirm") { server.status = "CONFIRMED"; server.confirmations++; }
    else server.draft = structuredClone(command.draft);
    const receipt: ReportReceipt = { formatVersion: 1, operationId: command.operationId, matchId: command.matchId, reportId: "00000000-0000-4000-8000-0000000000aa", reportVersion: server.version, matchVersion: server.matchVersion, status: server.status };
    server.syncs.set(command.operationId, { body: String(init!.body), receipt });
    if (server.loseNext === command.kind) { server.loseNext = undefined; throw new TypeError("Failed to fetch"); }
    return respond(200, receipt);
  }
  throw Error(`Ruta no simulada: ${url.pathname}`);
}) as typeof fetch;

// Se cargan después de instalar el entorno del navegador simulado.
let store: typeof import("./store.client");
let sync: typeof import("./sync.client");
let newLocalReport: typeof import("./prepare.client").newLocalReport;
test.before(async () => {
  store = await import("./store.client");
  sync = await import("./sync.client");
  ({ newLocalReport } = await import("./prepare.client"));
});

const actorId = "00000000-0000-4000-8000-000000000001";
const png = (n: number) => `data:image/png;base64,${Buffer.from(`firma-${n}`).toString("base64")}`;
function readyData(): ReportDemoData {
  const data = createReportDemo("draft");
  data.confirmation = { available: true, message: "" };
  data.report.version = 0;
  data.report.signatures = Object.fromEntries([data.match.home.id, data.match.away.id].map((teamId, i) => [teamId, { captainId: `00000000-0000-4000-8000-00000000000${i + 2}`, image: png(i), source: "device" as const }]));
  return data;
}
async function fresh() {
  stores.clear(); online = true;
  server = { version: 0, matchVersion: readyData().match.version, draft: null, status: "DRAFT", syncs: new Map(), uploads: [], confirmations: 0, rejections: [] };
  await store.observeLocalAccount(actorId);
  const record = { ...newLocalReport(actorId, readyData()), revision: 1 };
  await store.writeLocalReport(record, null);
  return record;
}
const noop = () => {};
const run = (matchId: string) => sync.synchronizeReport(actorId, matchId, noop);

test("finalizar tras un guardado con firmas reutiliza sus referencias aunque la pantalla tenga una copia sin fileId", async () => {
  const screen = await fresh();
  await sync.enqueueReport(actorId, screen.matchId, "save");
  await run(screen.matchId);
  assert.equal(server.uploads.length, 2, "El guardado sube cada firma una vez");
  const saved = (await store.readLocalReport(actorId, screen.matchId))!;
  assert.ok(Object.values(saved.data.report.signatures).every(signature => signature?.fileId), "El acuse guarda los fileId");
  // La pantalla escribe su copia anterior al acuse (caso de producción: sin fileId).
  await store.writeLocalReport({ ...screen, revision: 2, editId: crypto.randomUUID() }, 1);
  const afterWrite = (await store.readLocalReport(actorId, screen.matchId))!;
  assert.ok(Object.values(afterWrite.data.report.signatures).every(signature => signature?.fileId), "La copia antigua no borra los fileId");
  await sync.enqueueReport(actorId, screen.matchId, "confirm");
  await run(screen.matchId);
  assert.equal(server.status, "CONFIRMED");
  assert.equal(server.uploads.length, 2, "Finalizar no vuelve a subir firmas");
  assert.deepEqual(server.rejections, [], "Sin 409");
  assert.equal(server.confirmations, 1);
  const final = (await store.readLocalReport(actorId, screen.matchId))!;
  assert.equal(final.data.report.status, "CONFIRMED");
  assert.equal(final.pending.length, 0);
});

test("finalizar sin guardado previo encola guardado y cierre, y el cierre usa exactamente lo guardado", async () => {
  const screen = await fresh();
  const queued = await sync.enqueueReport(actorId, screen.matchId, "confirm");
  assert.deepEqual(queued.pending.map(item => item.operation.kind), ["save", "confirm"]);
  await run(screen.matchId);
  assert.equal(server.status, "CONFIRMED");
  assert.equal(server.uploads.length, 2);
  assert.deepEqual(server.rejections, []);
});

test("sin conexión el cierre queda durable y al reconectar se guarda primero y después se finaliza", async () => {
  const screen = await fresh();
  online = false;
  await sync.enqueueReport(actorId, screen.matchId, "confirm");
  await run(screen.matchId);
  assert.equal(server.version, 0, "Sin conexión no se envía nada");
  const waiting = (await store.readLocalReport(actorId, screen.matchId))!;
  assert.deepEqual(waiting.pending.map(item => item.operation.kind), ["save", "confirm"], "La intención de cierre sobrevive en el dispositivo");
  online = true;
  await run(screen.matchId);
  assert.equal(server.status, "CONFIRMED");
  assert.equal(server.version, 2, "Guardado (v1) y después cierre (v2)");
  assert.equal(server.uploads.length, 2);
});

test("si se pierde la respuesta del cierre se consulta el acuse y no se duplica", async () => {
  const screen = await fresh();
  server.loseNext = "confirm";
  await sync.enqueueReport(actorId, screen.matchId, "confirm");
  await assert.rejects(run(screen.matchId));
  assert.equal(server.confirmations, 1, "El servidor aplicó el cierre");
  const uncertain = (await store.readLocalReport(actorId, screen.matchId))!;
  assert.equal(uncertain.pending.length, 1, "El cierre sigue pendiente de acuse");
  assert.equal(uncertain.pending[0].error, undefined, "Un fallo de red no es un rechazo");
  await run(screen.matchId);
  assert.equal(server.confirmations, 1, "Reintentar consulta el acuse antes de reenviar");
  assert.equal(server.uploads.length, 2);
  assert.equal((await store.readLocalReport(actorId, screen.matchId))!.data.report.status, "CONFIRMED");
});

test("un 409 de orden de guardado se recupera solo: guarda la revisión vigente y finaliza sin comparar versiones", async () => {
  const screen = await fresh();
  await sync.enqueueReport(actorId, screen.matchId, "save");
  await run(screen.matchId);
  // El servidor guardó otro contenido (p. ej., otro dispositivo de la misma cuenta guardó después).
  server.draft = { ...server.draft!, remarks: "Guardado desde otro dispositivo" };
  await sync.enqueueReport(actorId, screen.matchId, "confirm");
  await run(screen.matchId);
  assert.deepEqual(server.rejections, ["CONFIRMATION_REQUIRES_SAVED_DRAFT"]);
  assert.equal(server.status, "CONFIRMED", "Se reconstruyó guardado + cierre una sola vez");
  assert.equal(server.uploads.length, 2, "Las firmas acusadas se reutilizan");
  const final = (await store.readLocalReport(actorId, screen.matchId))!;
  assert.equal(final.pending.length, 0);
  assert.equal(final.reviewRequired, undefined);
});
