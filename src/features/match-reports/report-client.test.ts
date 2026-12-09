import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { createReportDemo } from "./demo-data";
import { createReportClient, prepareReportAttempt } from "./report-client";
import { reportCaptureProgress } from "./presentation-review";

test("la operación conserva la incomparecencia al preparar el envío", () => {
  const data = createReportDemo();
  data.report.noShow = { absent: "BOTH", notes: "Ambos equipos ausentes" };
  const attempt = prepareReportAttempt(data, { id: randomUUID(), kind: "record-no-show", expectedReportVersion: 1,
    expectedMatchVersion: 2, snapshot: data.report });
  assert.equal(attempt.command.kind, "record-no-show");
  assert.deepEqual(attempt.command.draft.noShow, data.report.noShow);
});

test("avance de captura: las etapas completas no esperan al cierre oficial ni acreditan datos faltantes",()=>{
  const data=createReportDemo("confirmed");
  const report=structuredClone(data.report);
  report.status="DRAFT";
  assert.deepEqual(reportCaptureProgress(data,report),[true,true,true,true,false]);
  report.signatures={};
  assert.deepEqual(reportCaptureProgress(data,report),[true,true,true,false,false]);
  report.score={home:null,away:null};
  assert.deepEqual(reportCaptureProgress(data,report),[true,true,false,false,false]);
  report.lineupsLock=null;
  assert.deepEqual(reportCaptureProgress(data,report),[false,false,false,false,false]);
  report.status="CONFIRMED";
  assert.deepEqual(reportCaptureProgress(data,report),[true,true,true,true,true]);
  report.noShow={absent:"BOTH",notes:"Ambos equipos ausentes"};
  assert.deepEqual(reportCaptureProgress(data,report),[false,false,false,false,false]);
});

test("un guardado lento recibe acuse después del antiguo límite de 20 segundos",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  t.mock.method(AbortSignal,"timeout",(delay:number)=>{
    const controller=new AbortController();
    setTimeout(()=>controller.abort(new DOMException("Tiempo agotado","TimeoutError")),delay);
    return controller.signal;
  });
  t.mock.method(globalThis,"fetch",(_path:unknown,init?:RequestInit)=>new Promise<Response>((resolve,reject)=>{
    init?.signal?.addEventListener("abort",()=>reject(init.signal!.reason),{once:true});
    setTimeout(()=>resolve(Response.json({operationId:"slow-receipt"})),25000);
  }));
  const data=createReportDemo();
  const request=createReportClient(randomUUID(),data).send({id:randomUUID(),kind:"save",expectedMatchVersion:3,expectedReportVersion:2,snapshot:data.report});
  await Promise.resolve(); await Promise.resolve();
  t.mock.timers.tick(25000);
  assert.equal((await request).operationId,"slow-receipt");
});

test("reloj preparado: primer envío conectado y recuperación conservan UUID y contenido", async t => {
  const data = createReportDemo();
  const operation = { id: randomUUID(), kind: "clock" as const, clockAction: {type:"end-half" as const},
    occurredAt:"2026-11-20T06:00:00.000Z", expectedReportVersion:2, expectedMatchVersion:3, snapshot:structuredClone(data.report) };
  let persisted: import("./report-client").ReportAttempt | undefined;
  const durable = { load:async()=>persisted && structuredClone(persisted),
    save:async(_id:string,attempt:import("./report-client").ReportAttempt)=>{persisted=structuredClone(attempt);} };
  const requests:{path:string;body:string;live:string|null}[]=[];
  const prior=global.fetch; t.after(()=>{global.fetch=prior;});
  global.fetch=async(path,init)=>{
    assert.ok(persisted,"La intención está escrita antes del transporte");
    requests.push({path:String(path),body:String(init?.body),live:new Headers(init?.headers).get("X-Report-Live-Clock")});
    if(requests.length===1)throw Error("Respuesta perdida sintética");
    return Response.json({operationId:operation.id});
  };
  await assert.rejects(createReportClient(randomUUID(),data,durable).send(operation,true));
  await createReportClient(randomUUID(),data,durable).send(operation);
  assert.equal(requests[0].path,`/api/match-reports/${data.match.id}`);
  assert.equal(requests[0].live,"1");
  assert.equal(requests[1].path,"/api/v1/match-reports/sync");
  assert.equal(requests[1].live,null);
  assert.equal(requests[0].body,requests[1].body);
});

test("transportes sintéticos: recuperar subida y acuse sin cambiar intención ni contenido", async t => {
  const data=createReportDemo(), actor=randomUUID(), op=randomUUID(), file=randomUUID();
  data.report.signatures.home={captainId:"home-4",source:"device",image:"data:image/png;base64,c3ludGhldGlj"};
  const receipt={formatVersion:1,operationId:op,matchId:data.match.id,reportId:randomUUID(),reportVersion:3,matchVersion:3,status:"DRAFT"};
  const prior=global.fetch; t.after(()=>{global.fetch=prior;});
  const uploads: string[]=[]; const drafts: string[]=[];
  global.fetch=async(input,init)=>{
    const path=String(input),body=String(init?.body??"");
    if(path.endsWith("/signatures")){uploads.push(body);if(uploads.length===1)throw Error("Acuse de subida perdido · Sintético");return Response.json({fileId:file});}
    if(path.includes("operationId="))return Response.json({status:"APPLIED",receipt});
    drafts.push(body);if(drafts.length===1)throw Error("Acuse SQL perdido · Sintético");return Response.json(receipt);
  };
  const client=createReportClient(actor,data);
  const operation={id:op,kind:"save" as const,expectedReportVersion:2,expectedMatchVersion:3,snapshot:structuredClone(data.report)};
  await assert.rejects(client.send(operation));
  await assert.rejects(client.send(operation));
  assert.equal(uploads[0],uploads[1],"La subida conserva identificador, imagen y contenido");
  assert.deepEqual(await client.query(op),{status:"APPLIED",receipt});
  operation.snapshot.remarks="Otra captura posterior";
  assert.deepEqual(await client.send(operation),receipt);
  assert.equal(drafts[0],drafts[1],"Un reintento conserva exactamente la intención original");
  assert.equal(uploads.length,2,"No repite la subida ya acusada");
});

test("recarga sintética: la clave de subida y el comando sobreviven a otra instancia del cliente", async t => {
  const data = createReportDemo();
  data.report.signatures.home = { captainId: "home-4", source: "device", image: "data:image/png;base64,c3ludGhldGlj" };
  const operation = { id: randomUUID(), kind: "save" as const, expectedReportVersion: 2, expectedMatchVersion: 3, snapshot: structuredClone(data.report) };
  let persisted: import("./report-client").ReportAttempt | undefined;
  const durable = {
    async load() { return persisted && structuredClone(persisted); },
    async save(_id: string, attempt: import("./report-client").ReportAttempt) { persisted = structuredClone(attempt); },
  };
  const requests: string[] = [];
  const original = global.fetch;
  t.after(() => { global.fetch = original; });
  global.fetch = async (_input, init) => {
    assert.ok(persisted, "La intención completa está persistida antes de la primera llamada");
    requests.push(String(init?.body));
    throw Error("Respuesta de subida perdida");
  };
  await assert.rejects(createReportClient("actor", data, durable).send(operation));
  operation.snapshot.remarks = "Edición posterior que debe permanecer fuera de la intención";
  await assert.rejects(createReportClient("actor", data, durable).send(operation));
  assert.equal(requests[0], requests[1]);
});
