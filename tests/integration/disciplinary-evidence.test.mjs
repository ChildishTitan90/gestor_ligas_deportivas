import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
const bundle=await build({entryPoints:['src/features/discipline/server/evidence-download.ts'],bundle:true,platform:'node',format:'esm',write:false,packages:'external',plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/server-only|@\/server\//},a=>({path:a.path,namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.path==='server-only'?'':a.path.endsWith('/prisma')?'export const getPrisma=()=>globalThis.fixture.db;':a.path.endsWith('/authorization')?'export class AuthorizationError extends Error {} export async function getPermissionGrants(){return globalThis.fixture.grants;}':a.path.endsWith('/private-file-validation')?'export const PRIVATE_FILE_MAX_BYTES=100000;':'export function createSupabasePrivateDocumentStorage(){throw Error("No network");}'}));
}}]});
// A local temporary module lets Node resolve the installed zod package.
import {writeFile,unlink} from 'node:fs/promises';
const path=new URL('../../.evidence-test-runtime.mjs',import.meta.url);
await writeFile(path,bundle.outputFiles[0].text);
let service;try{service=await import(path.href);}finally{await unlink(path);}
const id='00000000-0000-4000-8000-000000000001';
function setup(role='SECRETARY',scope={leagueId:'league',clubId:null}){
 const bytes=new Uint8Array([1,2,3]);
 const row={leagueId:'league',clubId:'club',fileId:id,key:'private',mime:'application/pdf',size:3n,sha:createHash('sha256').update(bytes).digest('hex')};
 const audits=[];let reads=0;
 globalThis.fixture={grants:[{roleId:'role',...scope}],db:{$transaction:async fn=>fn({roles:{findMany:async()=>[{id:'role',code:role}]},$queryRaw:async()=>[row],audit_logs:{create:async data=>audits.push(data)}}),audit_logs:{create:async data=>audits.push(data)}}};
 return {row,audits,storage:{read:async()=>{reads++;return bytes;}},reads:()=>reads};
}
test('administración en su liga y delegado en su club reciben archivo y auditoría sin clave privada',async()=>{
 for(const role of ['SECRETARY','EXECUTIVE_PRESIDENT','DISCIPLINARY_BOARD','CLUB_DELEGATE']){
 const f=setup(role,{leagueId:'league',clubId:role==='CLUB_DELEGATE'?'club':null});
 assert.equal((await service.downloadCaseEvidenceForActor(id,id,id,f.storage)).bytes.length,3);
 assert.equal(f.audits.length,1);assert.ok(!JSON.stringify(f.audits).includes('private'));
 }
});
test('otra liga, otro club, Superadmin y permiso revocado no leen almacenamiento',async()=>{
 for(const [role,scope] of [['SECRETARY',{leagueId:'other',clubId:null}],['CLUB_DELEGATE',{leagueId:'league',clubId:'other'}],['SUPERADMIN',{leagueId:'league',clubId:null}]]){
 const f=setup(role,scope);await assert.rejects(service.downloadCaseEvidenceForActor(id,id,id,f.storage));assert.equal(f.reads(),0);
 }
 const f=setup();globalThis.fixture.grants=[];await assert.rejects(service.downloadCaseEvidenceForActor(id,id,id,f.storage));assert.equal(f.reads(),0);
});
test('revocación durante lectura e integridad incorrecta impiden entrega y auditoría de éxito',async()=>{
 const f=setup();const read=f.storage.read;f.storage.read=async()=>{const bytes=await read();globalThis.fixture.grants=[];return bytes;};
 await assert.rejects(service.downloadCaseEvidenceForActor(id,id,id,f.storage));assert.equal(f.audits.length,0);
 const g=setup();g.row.sha='0'.repeat(64);await assert.rejects(service.downloadCaseEvidenceForActor(id,id,id,g.storage));assert.equal(g.audits.length,0);
});
