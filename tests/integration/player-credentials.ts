import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import type { PrismaClient } from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import jsQR from "jsqr";
import { runPlayerCredentialHttpTests } from "./player-credentials-http";
import { syntheticPlayerPolicy } from "../fixtures/player-document-policy";
import { registerPlayerForActor } from "../../src/features/players/server/service";
import { verifyPlayerCurpForActor } from "../../src/features/players/server/curp-verification-service";
import { readPlayerDossierForActor } from "../../src/features/players/server/document-queries";
import { preparePlayerDocumentForActor, confirmPlayerDocumentForActor } from "../../src/features/players/server/document-service";
import { readDocumentReviewForActor, decideDocumentReviewForActor } from "../../src/features/players/server/document-review";
import { ensurePlayerCredentialForActor, readPlayerCredentialForActor, readPlayerCredentialImage, readCredentialInContext, verifyPlayerCredential } from "../../src/features/players/server/credential-service";
import { assertLineupCredentials, matchCredential } from "../../src/features/match-reports/server/player-credentials";
import { AuthorizationError } from "../../src/server/auth/authorization";

export async function runPlayerCredentialTests(t: TestContext, db: PrismaClient, actors: Record<string,string>, team:{id:string;seasonId:string}, input:(id:string,date:string,root?:string)=>{seasonTeamId:string;identity:unknown}) {
  const st=await db.season_teams.findUniqueOrThrow({where:{id:team.id},select:{groups:{select:{season_category_id:true}}}});
  await db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('app.user_id',${actors.admin},true),set_config('app.reason','Política de prueba de credenciales',true)`;
    await tx.season_categories.update({where:{id:st.groups!.season_category_id},data:{player_policy:syntheticPlayerPolicy()}});
  });
  const registered=await registerPlayerForActor(actors.delegate,input(team.id,"1991-03-04","CADA"));
  const id=registered.registrationId;
  let bytes=await sharp({create:{width:160,height:200,channels:3,background:'#123b4a'}}).png().toBuffer();
  const objects=new Map<string,Uint8Array>();
  const storage={read:async(key:string)=>{const data=objects.get(key);assert.ok(data,'Solo almacenamiento sintético, sin red');return data;}};
  const policy={referenceDate:(await readPlayerDossierForActor(actors.delegate,id)).referenceDate,window:"PENDING_DOSSIER_V1" as const};
  async function document(code:string,replacesDocumentId:string|null=null){
    const dossier=await readPlayerDossierForActor(actors.delegate,id),type=dossier.documentTypes.find(d=>d.code===code)!;
    const requirement=dossier.requirements.find(r=>r.typeId===type.id)!;
    const request={operationKey:randomUUID(),registrationId:id,requirementId:requirement.id,slot:1,replacesDocumentId,mimeType:"image/png",sizeBytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
    const prepared=await preparePlayerDocumentForActor(actors.delegate,request,policy);
    const result=await confirmPlayerDocumentForActor(actors.delegate,prepared.uploadId,{read:async key=>{objects.set(key,bytes);return bytes;}},policy);
    return result;
  }
  async function approve(documentId:string,source=storage){const review=await readDocumentReviewForActor(actors.secretary,id);return decideDocumentReviewForActor(actors.secretary,id,{operationKey:randomUUID(),fingerprint:review.fingerprint,documentId,decision:"APPROVE",reason:"Aprobación sintética para credencial, sin consulta externa",identityChecked:false,relationshipChecked:false,signatureChecked:false,authorizationChecked:false},source);}
  let firstId="",firstToken="",photoId="";
  await t.test('Alta sin fotografía no emite; la cuenta del jugador es opcional',async()=>{
    assert.equal((await ensurePlayerCredentialForActor(actors.delegate,id,storage)).issued,false);
    assert.equal((await readPlayerCredentialForActor(actors.delegate,id)).credential,null);
    assert.equal(await db.users.count({where:{person_id:registered.personId}}),0);
  });
  await t.test('CURP sintética habilita el registro sin emitir con expediente incompleto',async()=>{
    await verifyPlayerCurpForActor(actors.delegate,id,{operationKey:randomUUID(),identityVersion:1,confirmCharge:true},{provider:{configured:true,verify:async()=>({status:"VERIFIED",mismatchedFields:[]})}});
    const curp=await document('CURP');await approve(curp.documentId);
    assert.equal((await readPlayerCredentialForActor(actors.delegate,id)).credential,null);
  });
  await t.test('Una fotografía aprobada genera automáticamente PNG con QR y versión 1',async()=>{
    const photo=await document('PHOTO');photoId=photo.documentId;
    assert.equal((await ensurePlayerCredentialForActor(actors.delegate,id,storage)).issued,false);
    await approve(photoId);
    const detail=await readPlayerCredentialForActor(actors.delegate,id);assert.equal(detail.state,'CURRENT');assert.ok(detail.credential);
    firstId=detail.credential.documentId;firstToken=detail.credential.verificationUrl!.split('/').at(-1)!;
    assert.equal(detail.credential.version,1);assert.equal(detail.credential.photo?.documentId,photoId);
    const png=await readPlayerCredentialImage(actors.delegate,id);assert.equal((await sharp(png).metadata()).format,'png');
    assert.ok(png.length>1000);assert.equal((await sharp(png).metadata()).width,1100);
    const pixels=await sharp(png).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const decoded=jsQR(new Uint8ClampedArray(pixels.data),pixels.info.width,pixels.info.height);
    assert.ok(decoded,"El QR debe poder leerse desde el PNG completo, sin reemplazar el codificador");
    assert.equal(decoded.data,detail.credential.verificationUrl);
  });
  await t.test('Concurrencia y reintentos no duplican emisiones; sin acceso a otro club',async()=>{
    const results=await Promise.all([ensurePlayerCredentialForActor(actors.delegate,id,storage),ensurePlayerCredentialForActor(actors.delegate,id,storage)]);
    assert.ok(results.every(r=>r.replayed));assert.equal(await db.player_credentials.count({where:{registration_id:id}}),1);
    for(const actor of [actors.other,actors.unprivileged,actors.player]){await assert.rejects(readPlayerCredentialForActor(actor,id),AuthorizationError);await assert.rejects(readPlayerCredentialImage(actor,id),AuthorizationError);}
  });
  await t.test('QR anónimo usa lista positiva; no entrega fotografía, identidad ni IDs internos',async()=>{
    const result=await verifyPlayerCredential(firstToken);assert.equal(result.result,'VERIFIED');assert.equal(result.credential?.state,'CURRENT');
    assert.deepEqual(Object.keys(result.credential!).sort(),['referenceNumber','version','leagueName','seasonName','categoryName','state','checkedAt'].sort());
    assert.ok(!JSON.stringify(result).includes(id));assert.equal((await verifyPlayerCredential('inexistente')).result,'UNAVAILABLE');
  });
  await t.test('Documento y estado deportivo son distintos; el cambio de dorsal requiere nueva versión',async()=>{
    await assert.rejects(readPlayerCredentialImage(actors.delegate,id,randomUUID()));
    const rollback=new Error("ROLLBACK_SYNTHETIC_CREDENTIAL_STATES");
    await assert.rejects(db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT set_config('app.user_id',${actors.admin},true),set_config('app.reason','Estados sintéticos de credencial',true)`;
      await tx.player_registrations.update({where:{id},data:{status:"SUSPENDED"}});
      const suspended=await readCredentialInContext(tx,id);assert.equal(suspended.state,"CURRENT");assert.equal(suspended.sportsStatus,"SUSPENDED");
      await tx.player_registrations.update({where:{id},data:{status:"WITHDRAWN",withdrawn_at:new Date()}});
      assert.equal((await readCredentialInContext(tx,id)).state,"REVOKED");
      await tx.player_registrations.update({where:{id},data:{status:"ACTIVE",withdrawn_at:null,jersey_number:43}});
      assert.equal((await readCredentialInContext(tx,id)).state,"REVIEW_REQUIRED");
      // El dorsal asignado es inmutable también en pruebas. Rollback de todas
      // las variaciones sintéticas; no se debilita su trigger para restaurarlo.
      throw rollback;
    }),error=>error===rollback);
  });
  await t.test('La alineación exige confirmar exactamente la versión vigente, incluso al sincronizar',async()=>{
    await db.$transaction(async tx=>{await assert.rejects(assertLineupCredentials(tx,[{playerId:id,selected:true}]));await assert.rejects(assertLineupCredentials(tx,[{playerId:id,selected:true,identityCredentialId:randomUUID()}]));await assertLineupCredentials(tx,[{playerId:id,selected:true,identityCredentialId:firstId}]);
      const offline=await matchCredential(tx,id,randomUUID(),true);assert.ok(offline?.imageUrl?.startsWith('data:image/png;base64,'));
    });
  });
  await t.test('Sustituir la única foto invalida la anterior; revisión crea nueva versión sin borrar historial',async()=>{
    bytes=await sharp({create:{width:160,height:200,channels:3,background:'#c97b52'}}).png().toBuffer();
    const replacement=await document('PHOTO',photoId);
    assert.equal((await readPlayerCredentialForActor(actors.delegate,id)).state,'REVIEW_REQUIRED');
    await assert.rejects(readPlayerCredentialImage(actors.delegate,id));
    await approve(replacement.documentId);const current=await readPlayerCredentialForActor(actors.delegate,id);assert.equal(current.credential!.version,2);assert.equal(current.credential!.previousDocumentId,firstId);
    assert.equal((await verifyPlayerCredential(firstToken)).credential!.state,'SUPERSEDED');
    await db.$transaction(async tx=>{await assert.rejects(assertLineupCredentials(tx,[{playerId:id,selected:true,identityCredentialId:firstId}]));});
    await assert.rejects(db.$executeRaw`UPDATE sports_management.player_credentials SET source_hash='otra' WHERE id=${firstId}::uuid`);
  });
  await t.test('RLS solo en Supabase simulado; roles API sin privilegios sobre credenciales',async()=>{
    const [table]=await db.$queryRaw<{rls:boolean}[]>`SELECT relrowsecurity AS rls FROM pg_class WHERE oid='sports_management.player_credentials'::regclass`;
    assert.equal(table.rls,process.env.CREDENTIAL_SUPABASE_SIMULATION==='1');
    if(table.rls){const roles=await db.$queryRaw<{code:string;allowed:boolean}[]>`SELECT rolname AS code,has_table_privilege(rolname,'sports_management.player_credentials','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') AS allowed FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')`;assert.equal(roles.length,3);assert.ok(roles.every(r=>!r.allowed));}
  });
  await t.test('Vigencia inclusiva hasta el último minuto de la temporada en Morelia',async sub=>{
    const current=await readPlayerCredentialForActor(actors.delegate,id);
    const token=current.credential!.verificationUrl!.split('/').at(-1)!;
    sub.mock.timers.enable({apis:['Date'],now:Date.parse(current.credential!.validUntil+'T23:59:00-06:00')});
    try{
      assert.equal((await readPlayerCredentialForActor(actors.delegate,id)).state,'CURRENT');
      sub.mock.timers.tick(60000);
      assert.equal((await readPlayerCredentialForActor(actors.delegate,id)).state,'EXPIRED');
      assert.equal((await verifyPlayerCredential(token)).credential!.state,'EXPIRED');
      await assert.rejects(readPlayerCredentialImage(actors.delegate,id));
    }finally{sub.mock.timers.reset();}
  });
  await t.test('Fallo de almacenamiento no crea una emisión parcial; la conciliación recupera sin duplicar',async()=>{
    const prior=await readPlayerCredentialForActor(actors.delegate,id);
    const priorImage=await db.player_credentials.findUniqueOrThrow({where:{id:prior.credential!.documentId},select:{image_data:true}});
    const before=await db.player_credentials.count({where:{registration_id:id}});
    bytes=await sharp({create:{width:160,height:200,channels:3,background:'#415a32'}}).png().toBuffer();
    const replacement=await document('PHOTO',prior.credential!.photo!.documentId);
    const storageFailure=new Error('SYNTHETIC_STORAGE_UNAVAILABLE');
    await assert.rejects(approve(replacement.documentId,{read:async()=>{throw storageFailure;}}),error=>error===storageFailure);
    assert.equal(await db.player_credentials.count({where:{registration_id:id}}),before);
    assert.equal((await readPlayerCredentialForActor(actors.delegate,id)).state,'REVIEW_REQUIRED');
    const recovered=await ensurePlayerCredentialForActor(actors.delegate,id,storage);assert.equal(recovered.issued,true);assert.equal(recovered.replayed,false);
    assert.equal((await ensurePlayerCredentialForActor(actors.delegate,id,storage)).replayed,true);
    assert.equal(await db.player_credentials.count({where:{registration_id:id}}),before+1);
    assert.deepEqual((await db.player_credentials.findUniqueOrThrow({where:{id:prior.credential!.documentId},select:{image_data:true}})).image_data,priorImage.image_data);
  });
  if(process.env.PLAYER_CREDENTIAL_HTTP_RUN==='1')await runPlayerCredentialHttpTests(t,db,actors,id,firstId);
}
