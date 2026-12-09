import assert from 'node:assert/strict';
import test from 'node:test';
import type {Prisma} from '@prisma/client';
import {readCredentialsInContext} from '@/features/players/server/credential-service';

const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
test('plantel de 26: lectura por lote conserva bajas, cambios de identidad, foto y dorsal',async()=>{
  let calls=0;
  const registrations=Array.from({length:26},(_,i)=>({id:id(i+1),status:'ACTIVE',withdrawn_at:null as Date|null,jersey_number:i+1,people:{identity_version:1}}));
  const rows=registrations.map((reg,i)=>({id:id(i+100),registration_id:reg.id,valid_until:new Date('2099-12-31Z'),snapshot:{documentId:id(i+100),seasonId:id(500),identityVersion:1,jerseyNumber:i+1,photo:{documentId:id(i+200)},participations:[]}}));
  const documents=registrations.map((reg,i)=>({id:id(i+200),registration_id:reg.id,player_registrations:reg,files:{id:id(i+300),sha256:'synthetic',mime_type:'image/png'}}));
  const receipts=documents.map(doc=>({entity_id:doc.registration_id,new_data:{documentId:doc.id,fileId:doc.files.id,identityVersion:1}}));
  registrations[1].withdrawn_at=new Date();
  registrations[2].people.identity_version=2;
  registrations[3].jersey_number=99;
  documents.splice(4,1);
  const returning=<T,>(value:T)=>async()=>{calls++;return value;};
  const tx={$queryRaw:returning(rows),player_registrations:{findMany:returning(registrations)},player_documents:{findMany:returning(documents)},audit_logs:{findMany:returning(receipts)},seasons:{findMany:returning([{id:id(500),status:'ACTIVE'}])},player_category_participations:{findMany:returning([])}} as unknown as Prisma.TransactionClient;
  const result=await readCredentialsInContext(tx,registrations.map(reg=>reg.id));
  assert.equal(result.size,26);
  assert.equal(result.get(id(1))?.state,'CURRENT');
  assert.equal(result.get(id(2))?.state,'REVOKED');
  for(const changed of [3,4,5])assert.equal(result.get(id(changed))?.state,'REVIEW_REQUIRED');
  assert.ok(calls<=8,`El plantel requiere un número acotado de lecturas: ${calls}`);
});
