import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import pg from 'pg';
import { getPrisma } from '../../src/server/db/prisma.ts';
import { readChargeBalanceForActor } from '../../src/features/billing/server/consumer-queries.ts';
import { manualPaymentJourney } from '../e2e/manual-payment-journey.mjs';
import { uploadReceiptWithRecovery } from './payment-upload-recovery.mjs';

/** PDGLD-179: SQL, HTTP/NextAuth y Storage reales, solo sobre recursos del runner. */
export async function manualPaymentAcceptance({t,db,origin,fixture:f,bytes,storage,ownedOperations,ownedStorageKeys,login}) {
  assert.equal(process.env.BILLING_ISOLATED,'1');
  const target=new URL(process.env.BILLING_ADMIN_URL);assert.equal(target.hostname,'127.0.0.1');assert.match(target.pathname,/^\/pdgld48_test_[a-f0-9]{16}$/);
  const runtime=new pg.Client({connectionString:process.env.DATABASE_URL});await runtime.connect();
  try {
  const q=async(sql,args=[])=>(await db.query(sql,args)).rows;
  const [clock]=await q("SELECT (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date::text AS paid_on");
  const treasury=await login('treasury176'),delegate=await login('delegate176'),other=await login('other176'),guest=await login('guest176'),board=await login('board176');
  let serial=60;const passed=[],chargeSeasons=new Map();
  const check=async(name,body)=>{const before=passed.length;await t.test('PDGLD-179 '+name,async()=>{await body();passed.push(name);});assert.equal(passed.length,before+1,'No continuar después de un criterio fallido');};
  const createCharge=async(amount='1000.00',extra={})=>{
    const [row]=await q(`INSERT INTO sports_management.charges(season_id,club_id,charge_concept_id,amount,issued_on,due_on,period_start_date,period_end_date,created_by,voided_at,void_reason)
      SELECT $1,$2,id,$3,current_date,current_date+10,$4::date+$5::integer,$4::date+$5::integer,$6,$7,$8 FROM sports_management.charge_concepts WHERE code='VENUE' RETURNING id`,
      [extra.seasonId??f.season,extra.clubId??f.clubs[0],amount,f.start,serial++,f.users.treasury176,extra.cancelled?new Date():null,extra.cancelled?'Cancelación histórica sintética para comprobar rechazo':null]);chargeSeasons.set(row.id,extra.seasonId??f.season);return row.id;
  };
  const make=(chargeId,expectedBalance,amount,action='REGISTER',paymentId)=>{
    const operationId=randomUUID();ownedOperations.add(operationId);
    return {action,operationId,chargeId,expectedBalance,reason:'PDGLD-179 motivo privado de prueba',...(paymentId?{paymentId}:{}),
      ...(action==='REVERSE'?{}:{payment:{amount,paidOn:clock.paid_on,method:'TRANSFER',externalReference:'PRIVATE-PDG179-REFERENCE',receiptFileId:operationId}})};
  };
  const request=async(path,body,cookie=treasury)=>{
    const response=await fetch(origin+path,{method:'POST',headers:{origin,...(cookie?{cookie}:{}),...(body instanceof FormData?{}:{'content-type':'application/json'})},body:body instanceof FormData?body:JSON.stringify(body)});
    assert.equal(response.headers.get('cache-control'),'private, no-store');return {http:response.status,body:await response.json()};
  };
  const post=async(command,cookie=treasury,consult=false)=>(await request('/api/billing/payments'+(consult?'/operation':''),command,cookie)).body;
  const keyFor=command=>`payment-receipts/v1/${f.league}/${chargeSeasons.get(command.chargeId)??f.season}/${command.chargeId}/${f.users.treasury176}/${command.operationId}`;
  const upload=async(command,contents=bytes,mime='application/pdf',cookie=treasury)=>{
    const data=new FormData();for(const name of ['action','chargeId','operationId'])data.set(name,command[name]);
    data.set('file',new File([contents],'Comprobante-ficticio-179.pdf',{type:mime}));
    // También posee el objeto si PostgreSQL falla antes de guardar la metadata.
    ownedStorageKeys.add(keyFor(command));return request('/api/billing/payments/receipts',data,cookie);
  };
  const attach=async command=>assert.deepEqual(await uploadReceiptWithRecovery(async()=>(await upload(command)).body,db,command.operationId),{fileId:command.operationId});
  const confirm=async command=>{const result=await post(command);assert.equal(result.status,'CONFIRMED',JSON.stringify(result));return result;};
  const reject=async(command,code,cookie=treasury)=>assert.deepEqual(await post(command,cookie),{status:'REJECTED',code});
  const balance=async chargeId=>(await readChargeBalanceForActor(f.users.treasury176,chargeId));
  let chargeId,partial,total;
    await check('perfil privado con RLS y ACL financieras mínimas',async()=>{
      // UPDATE(id) existe solo para SELECT FOR UPDATE; RLS WITH CHECK(false) impide reescribirlo.
      const [row]=(await runtime.query("SELECT current_user role,row_security_active('sports_management.payments'::regclass) rls,has_column_privilege('sports_management.payments','amount','UPDATE') rewrites,has_column_privilege('sports_management.payments','id','UPDATE') locking,has_table_privilege('sports_management.payments','DELETE') deletes,has_table_privilege('public._prisma_migrations','SELECT') ledger")).rows;
      assert.deepEqual(row,{role:'gestor_ligas_preview',rls:true,rewrites:false,locking:true,deletes:false,ledger:false});
    });
    await check('1000.00 → pago 300.00 → 700.00 → pago 700.00 → 0.00',async()=>{
      chargeId=await createCharge();partial=make(chargeId,'1000.00','300.00');await attach(partial);
      assert.equal((await confirm(partial)).currentBalance,'700.00');assert.equal((await balance(chargeId)).paid,'300.00');
      total=make(chargeId,'700.00','700.00');await attach(total);assert.equal((await confirm(total)).currentBalance,'0.00');
      assert.deepEqual((await q('SELECT amount::text FROM sports_management.payments WHERE charge_id=$1 ORDER BY amount',[chargeId])).map(r=>r.amount),['300.00','700.00']);
      assert.equal((await balance(chargeId)).balance,'0.00');
      await assert.rejects(runtime.query('UPDATE sports_management.payments SET id=id WHERE charge_id=$1',[chargeId]),{code:'P0001',message:'El historial payments es de solo insercion'});
      await assert.rejects(runtime.query('UPDATE sports_management.payments SET amount=1 WHERE charge_id=$1',[chargeId]),{code:'42501'});
    });
    await check('precisión y límite Decimal(12,2), montos/fechas/referencia inválidos',async()=>{
      const id=await createCharge('9999999999.99');
      for(const amount of ['0','-1','0.001','10000000000.00','NaN','1e3','1,000.00'])await reject(make(id,'9999999999.99',amount),'INVALID_INPUT');
      const invalid=make(id,'9999999999.99','1.00');
      for(const payment of [{...invalid.payment,paidOn:'2027-02-30'},{...invalid.payment,method:'OTHER'},{...invalid.payment,externalReference:''}])await reject({...invalid,payment},'INVALID_INPUT');
      const before=await q('SELECT id FROM sports_management.payments WHERE charge_id=$1',[id]);assert.equal(before.length,0);
      await attach(invalid);assert.equal((await confirm(invalid)).currentBalance,'9999999998.99');
      const decimal=await createCharge('0.30'),a=make(decimal,'0.30','0.10');await attach(a);assert.equal((await confirm(a)).currentBalance,'0.20');
      const b=make(decimal,'0.20','0.20');await attach(b);assert.equal((await confirm(b)).currentBalance,'0.00');
      const future=make(await createCharge(),'1000.00','1.00');future.payment.paidOn=(await q('SELECT ($1::date+1)::text AS paid_on',[clock.paid_on]))[0].paid_on;await attach(future);await reject(future,'FUTURE_PAYMENT');
    });
    await check('comprobantes ausentes, dañados, MIME falso y tamaño rechazados',async()=>{
      const id=await createCharge(),cmd=make(id,'1000.00','1.00');
      await reject({...cmd,payment:{...cmd.payment,receiptFileId:undefined}},'INVALID_INPUT');await reject(cmd,'INVALID_RECEIPT');
      for(const [contents,mime] of [[new Uint8Array(),'application/pdf'],[new TextEncoder().encode('<html>no PDF</html>'),'application/pdf'],[bytes,'image/png'],[new Uint8Array(10485761),'application/pdf']]){
        const input=make(id,'1000.00','1.00');const result=(await upload(input,contents,mime)).body;assert.equal(result.status,'REJECTED');assert.ok(['INVALID_FILE','FILE_TOO_LARGE'].includes(result.code));
        assert.equal((await q('SELECT id FROM sports_management.files WHERE id=$1',[input.operationId])).length,0);
      }
      assert.equal((await q('SELECT id FROM sports_management.payments WHERE charge_id=$1',[id])).length,0);
    });
    await check('intención repetida, acuse recuperable y contenido diferente en conflicto',async()=>{
      const id=await createCharge(),cmd=make(id,'1000.00','100.00');await attach(cmd);
      const results=await Promise.all([post(cmd),post(cmd)]);assert.deepEqual(results[0],results[1]);
      assert.equal((await post(cmd,treasury,true)).receipt.operationId,cmd.operationId);
      assert.equal((await q("SELECT count(*)::int n FROM sports_management.audit_logs WHERE entity_id=$1 AND table_name='payments' AND action='INSERT'",[cmd.operationId]))[0].n,1);
      assert.equal((await q("SELECT count(*)::int n FROM sports_management.audit_logs WHERE id=$1 AND action='PAYMENT_OPERATION'",[cmd.operationId]))[0].n,1);
      await reject({...cmd,reason:'Otro contenido'},'OPERATION_KEY_REUSED');
      assert.equal((await q('SELECT count(*)::int n FROM sports_management.payments WHERE charge_id=$1',[id]))[0].n,1);
    });
    await check('claves distintas concurrentes no sobrepagan; rechazo cercado y PostgreSQL consistente',async()=>{
      const id=await createCharge(),a=make(id,'1000.00','700.00'),b=make(id,'1000.00','700.00');await attach(a);await attach(b);
      const results=await Promise.all([post(a),post(b)]);assert.equal(results.filter(r=>r.status==='CONFIRMED').length,1);
      const loser=results[0].status==='REJECTED'?a:b;assert.deepEqual(await post(loser),{status:'REJECTED',code:'BALANCE_CHANGED'});
      assert.equal((await balance(id)).balance,'300.00');assert.equal((await q('SELECT sum(amount)::text paid FROM sports_management.payments WHERE charge_id=$1',[id]))[0].paid,'700.00');
      const over=make(id,'300.00','300.01');await attach(over);await reject(over,'OVERPAYMENT');assert.equal((await balance(id)).balance,'300.00');
    });
    await check('reemplazo y reversión conservan original, evidencia, autor y motivo',async()=>{
      const id=await createCharge(),first=make(id,'1000.00','300.00');await attach(first);await confirm(first);
      const snapshot=await q('SELECT * FROM sports_management.payments WHERE id=$1',[first.operationId]);
      const corrected=make(id,'700.00','250.00','REPLACE',first.operationId);await attach(corrected);assert.equal((await confirm(corrected)).currentBalance,'750.00');
      assert.deepEqual(await q('SELECT * FROM sports_management.payments WHERE id=$1',[first.operationId]),snapshot);
      const [replaced]=await q('SELECT replaces_payment_id,recorded_by,receipt_file_id FROM sports_management.payments WHERE id=$1',[corrected.operationId]);
      assert.deepEqual(replaced,{replaces_payment_id:first.operationId,recorded_by:f.users.treasury176,receipt_file_id:corrected.operationId});
      assert.deepEqual((await q('SELECT reason,authorized_by FROM sports_management.payment_voids WHERE payment_id=$1',[first.operationId]))[0],{reason:corrected.reason,authorized_by:f.users.treasury176});
      const reverse=make(id,'750.00',null,'REVERSE',corrected.operationId),result=await confirm(reverse);assert.equal(result.currentBalance,'1000.00');assert.deepEqual(await confirm(reverse),result);
      assert.equal((await q('SELECT count(*)::int n FROM sports_management.payment_voids WHERE payment_id=$1',[corrected.operationId]))[0].n,1);
      const download=await fetch(`${origin}/api/billing/payments/${first.operationId}/receipt`,{headers:{cookie:treasury}});assert.equal(download.status,200);assert.deepEqual(Buffer.from(await download.arrayBuffer()),Buffer.from(bytes));
      await assert.rejects(runtime.query('DELETE FROM sports_management.payments WHERE id=$1',[first.operationId]),{code:'42501'});
    });
    await check('dos reversiones distintas concurrentes producen un solo efecto',async()=>{
      const id=await createCharge(),cmd=make(id,'1000.00','300.00');await attach(cmd);await confirm(cmd);
      const a=make(id,'700.00',null,'REVERSE',cmd.operationId),b=make(id,'700.00',null,'REVERSE',cmd.operationId);
      const results=await Promise.all([post(a),post(b)]);assert.equal(results.filter(r=>r.status==='CONFIRMED').length,1);assert.equal((await balance(id)).balance,'1000.00');
      assert.equal((await q('SELECT count(*)::int n FROM sports_management.payment_voids WHERE payment_id=$1',[cmd.operationId]))[0].n,1);
    });
    await check('fallo de auditoría revierte pago y efectos; conserva archivo pendiente para reintentar',async()=>{
      const id=await createCharge(),cmd=make(id,'1000.00','300.00');await attach(cmd);
      const before=await q('SELECT * FROM sports_management.audit_logs ORDER BY id');
      await q("CREATE FUNCTION sports_management.fail_payment179() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='PAYMENT_OPERATION' THEN RAISE EXCEPTION 'SYNTHETIC_PAYMENT_AUDIT_FAILURE'; END IF; RETURN NEW; END $$");
      await q('CREATE TRIGGER fail_payment179 BEFORE INSERT ON sports_management.audit_logs FOR EACH ROW EXECUTE FUNCTION sports_management.fail_payment179()');
      try{assert.equal((await post(cmd)).status,'UNCERTAIN');}finally{await q('DROP TRIGGER fail_payment179 ON sports_management.audit_logs; DROP FUNCTION sports_management.fail_payment179()');}
      assert.equal((await q('SELECT id FROM sports_management.payments WHERE charge_id=$1',[id])).length,0);
      // No comparar auditoría de sesiones ajenas: comprobar únicamente los efectos de esta intención/cargo.
      assert.equal((await q("SELECT id FROM sports_management.audit_logs WHERE id=$1 OR (entity_id=$1 AND table_name='payments')",[cmd.operationId])).length,0);
      assert.ok(before.length>0);assert.equal((await post(cmd,treasury,true)).status,'NOT_APPLIED');
      assert.equal((await q('SELECT id FROM sports_management.files WHERE id=$1',[cmd.operationId])).length,1);
      const pending=await storage.storage.from('comprobantes-pagos').download(keyFor(cmd));assert.equal(pending.error,null);assert.deepEqual(Buffer.from(await pending.data.arrayBuffer()),Buffer.from(bytes));
      assert.equal((await confirm(cmd)).currentBalance,'700.00');
    });
    await check('fallo tras revertir y antes del reemplazo revierte ambos efectos',async()=>{
      const id=await createCharge(),cmd=make(id,'1000.00','300.00');await attach(cmd);await confirm(cmd);
      const replacement=make(id,'700.00','250.00','REPLACE',cmd.operationId);await attach(replacement);
      await q("CREATE FUNCTION sports_management.fail_replacement179() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.replaces_payment_id IS NOT NULL THEN RAISE EXCEPTION 'SYNTHETIC_REPLACEMENT_FAILURE'; END IF; RETURN NEW; END $$");
      await q('CREATE TRIGGER fail_replacement179 BEFORE INSERT ON sports_management.payments FOR EACH ROW EXECUTE FUNCTION sports_management.fail_replacement179()');
      try{assert.equal((await post(replacement)).status,'UNCERTAIN');}finally{await q('DROP TRIGGER fail_replacement179 ON sports_management.payments; DROP FUNCTION sports_management.fail_replacement179()');}
      assert.equal((await q('SELECT id FROM sports_management.payment_voids WHERE payment_id=$1',[cmd.operationId])).length,0);assert.equal((await balance(id)).balance,'700.00');
      assert.equal((await confirm(replacement)).currentBalance,'750.00');
    });
    await check('Storage confirmado y metadata fallida dejan un objeto propio recuperable, sin pago',async()=>{
      const id=await createCharge(),cmd=make(id,'1000.00','1.00');
      await q("CREATE FUNCTION sports_management.fail_file179() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'SYNTHETIC_FILE_METADATA_FAILURE'; END $$");
      await q('CREATE TRIGGER fail_file179 BEFORE INSERT ON sports_management.files FOR EACH ROW EXECUTE FUNCTION sports_management.fail_file179()');
      try{assert.equal((await upload(cmd)).body.status,'UNCERTAIN');}finally{await q('DROP TRIGGER fail_file179 ON sports_management.files; DROP FUNCTION sports_management.fail_file179()');}
      assert.equal((await q('SELECT id FROM sports_management.files WHERE id=$1',[cmd.operationId])).length,0);assert.equal((await balance(id)).balance,'1000.00');
      const pending=await storage.storage.from('comprobantes-pagos').download(keyFor(cmd));assert.equal(pending.error,null);
      assert.equal(createHash('sha256').update(Buffer.from(await pending.data.arrayBuffer())).digest('hex'),createHash('sha256').update(bytes).digest('hex'));
      await attach(cmd);assert.equal((await confirm(cmd)).currentBalance,'999.00');
    });
    await check('llamadas directas sin sesión, GUEST, delegado, Comisión y otra liga denegadas',async()=>{
      const id=await createCharge(),cmd=make(id,'1000.00','1.00');
      for(const cookie of [delegate,other,guest,board,undefined]){
        const result=await request('/api/billing/payments',cmd,cookie??'');assert.ok([401,403].includes(result.http));assert.deepEqual(result.body,{status:'REJECTED',code:cookie?'FORBIDDEN':'UNAUTHENTICATED'});
        const file=await upload(cmd,bytes,'application/pdf',cookie??'');assert.ok([401,403].includes(file.http));
      }
      for(const cookie of [delegate,other,guest,'']){
        const response=await fetch(`${origin}/api/billing/payments/${partial.operationId}/receipt`,{headers:cookie?{cookie}:{}});assert.ok([401,403].includes(response.status));
        const body=await response.text();assert.ok(!body.includes('PRIVATE-PDG179')&&!body.includes('payment-receipts/v1/'));
      }
    });
    await check('UUID de archivo/cargo ajeno y campos de autoridad/destinatario manipulados',async()=>{
      const id=await createCharge(),cmd=make(id,'1000.00','1.00');await attach(cmd);
      await reject({...cmd,payment:{...cmd.payment,receiptFileId:partial.operationId}},'INVALID_RECEIPT');
      const ownOther=await createCharge(),wrongCharge=make(ownOther,'1000.00','1.00');
      await reject({...wrongCharge,payment:{...wrongCharge.payment,receiptFileId:cmd.operationId}},'INVALID_RECEIPT');
      const foreign=(await q(`INSERT INTO sports_management.clubs(league_id,reference_number,name) VALUES($1,$2,'Club ajeno sintético 179') RETURNING id`,[f.otherLeague,randomUUID()]))[0].id;
      await q("INSERT INTO sports_management.club_affiliations(season_id,club_id,league_id,reference_number,uniform_colors,requested_by) VALUES($1,$2,$3,$4,'Azul',$5)",[f.otherSeason,foreign,f.otherLeague,randomUUID(),f.users.other176]);
      const foreignCharge=(await q(`INSERT INTO sports_management.charges(season_id,club_id,charge_concept_id,amount,issued_on,due_on,period_start_date,period_end_date,created_by)
        SELECT $1,$2,id,'1000.00',current_date,current_date+1,$3::date,$3::date,$4 FROM sports_management.charge_concepts WHERE code='VENUE' RETURNING id`,[f.otherSeason,foreign,f.start,f.users.other176]))[0].id;
      await reject(make(foreignCharge,'1000.00','1.00'),'FORBIDDEN');
      await reject({...cmd,recipient:{kind:'CLUB',clubId:f.clubs[1]}},'INVALID_INPUT');await reject({...cmd,actorId:f.users.other176},'INVALID_INPUT');
      const visible=await(await fetch(origin+'/treasury/charges/'+chargeId,{headers:{cookie:delegate}})).text();
      assert.ok(visible.includes('1,000.00')||visible.includes('1000.00'));assert.ok(!visible.includes('PRIVATE-PDG179-REFERENCE')&&!visible.includes(partial.payment.receiptFileId)&&!visible.includes('payment-receipts/v1/'));
    });
    await check('cargos saldados/cancelados y cambios de cargo con pagos permanecen protegidos',async()=>{
      await reject(make(chargeId,'0.00','0.01'),'CHARGE_SETTLED');
      const cancelled=await createCharge('1000.00',{cancelled:true});await reject(make(cancelled,'1000.00','1.00'),'CANCELLED_CHARGE');
      assert.equal((await upload(make(cancelled,'1000.00','1.00'))).body.code,'CANCELLED_CHARGE');
      const [before]=await q('SELECT amount::text,version FROM sports_management.charges WHERE id=$1',[chargeId]);
      await assert.rejects(runtime.query('UPDATE sports_management.charges SET amount=900.00,version=version+1 WHERE id=$1',[chargeId]));
      assert.deepEqual((await q('SELECT amount::text,version FROM sports_management.charges WHERE id=$1',[chargeId]))[0],before);
    });
    await check('club desactivado conserva consulta histórica y bloquea escrituras',async()=>{
      const id=await createCharge(),cmd=make(id,'1000.00','1.00');await attach(cmd);
      try{await q("UPDATE sports_management.clubs SET status='INACTIVE',version=version+1 WHERE id=$1",[f.clubs[0]]);
        await reject(cmd,'FORBIDDEN');assert.equal((await balance(id)).balance,'1000.00');
        const receipt=await fetch(`${origin}/api/billing/payments/${partial.operationId}/receipt`,{headers:{cookie:treasury}});assert.equal(receipt.status,200);
      }finally{await q("UPDATE sports_management.clubs SET status='ACTIVE',version=version+1 WHERE id=$1",[f.clubs[0]]);}
    });
    await check('temporada cerrada permite solo deuda pendiente, no correcciones ni nuevo sobrepago',async()=>{
      // Temporada propia activa, sin partidos pendientes; cierre con todas las guardas vigentes.
      const season=(await q("INSERT INTO sports_management.seasons(league_id,sport_id,name,start_date,end_date,status) SELECT league_id,sport_id,'Cierre sintético PDGLD-179',start_date,end_date,'ACTIVE' FROM sports_management.seasons WHERE id=$1 RETURNING id",[f.season]))[0].id;
      await q("INSERT INTO sports_management.club_affiliations(season_id,club_id,league_id,reference_number,uniform_colors,requested_by) VALUES($1,$2,$3,$4,'Azul',$5)",[season,f.clubs[0],f.league,randomUUID(),f.users.treasury176]);
      const id=await createCharge('1000.00',{seasonId:season}),first=make(id,'1000.00','300.00');await attach(first);await confirm(first);
      await q("UPDATE sports_management.seasons SET status='CLOSED',closed_at=clock_timestamp(),version=version+1 WHERE id=$1",[season]);
        await reject(make(id,'700.00',null,'REVERSE',first.operationId),'SEASON_CLOSED');
        const replacement=make(id,'700.00','200.00','REPLACE',first.operationId);assert.equal((await upload(replacement)).body.code,'SEASON_CLOSED');await reject(replacement,'SEASON_CLOSED');
        const final=make(id,'700.00','700.00');await attach(final);assert.equal((await confirm(final)).currentBalance,'0.00');
        await assert.rejects(runtime.query('INSERT INTO sports_management.payment_voids(id,payment_id,reason,authorized_by) VALUES($1,$2,$3,$4)',[randomUUID(),final.operationId,'Reversión cerrada prohibida',f.users.treasury176]),{code:'P0001',message:'SEASON_CLOSED'});
        await reject(make(id,'0.00','1.00'),'CHARGE_SETTLED');assert.equal((await post(first,treasury,true)).receipt.balanceAfter,'700.00');
        const html=await(await fetch(origin+'/treasury/charges/'+id,{headers:{cookie:treasury}})).text();assert.ok(html.includes('Temporada cerrada'));assert.equal((await balance(id)).balance,'0.00');
    });
    await check('recorrido real 1000/300/700, incertidumbre, teclado y reversión con evidencia',async()=>{
      const id=await createCharge();await manualPaymentJourney({origin,chargeId:id,cookie:treasury,bytes,day:clock.paid_on,db,ownedOperations});
    });
    return passed;
  } finally {await runtime.end();await getPrisma().$disconnect();}
}
