import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { decideCaseForActor, readCaseForActor } from '../../src/features/discipline/server/cases.ts';
import { billingFineJourney } from '../e2e/billing-fine-journey.mjs';
import { syntheticPlayerPolicy } from '../fixtures/player-document-policy.ts';

/** Usa el productor integrado; los importes/reglamentos son fixtures, nunca tarifas de la Liga. */
export async function billingFineCases({ fixture:f, db, runtime, origin, invoke, treasury, delegate, other, guest, board }) {
  const q=async(sql,args=[]) => (await db.query(sql,args)).rows;
  const id=async(sql,args=[]) => (await q(sql,args))[0].id;
  const [home,away]=await q('SELECT id,club_id FROM sports_management.season_teams WHERE season_id=$1 ORDER BY CASE WHEN club_id=$2 THEN 0 ELSE 1 END',[f.season,f.clubs[0]]);
  const previous=(await q('SELECT competition_rule_id,player_policy,eligibility_pending FROM sports_management.season_categories WHERE id=$1',[f.sc]))[0];
  const rule=await id('INSERT INTO sports_management.competition_rules(season_id,version_number) SELECT $1,max(version_number)+1 FROM sports_management.competition_rules WHERE season_id=$1 RETURNING id',[f.season]);
  const articles={};
  for(const [kind,amount] of [['TEAM','123.45'],['PLAYER','67.89']]){
    const parameters={schemaVersion:1,target:kind,consequence:{type:'FINE',amount,currency:'MXN'},source:{origin:'DOCUMENTED',document:'FIXTURE AISLADO, NO ES REGLAMENTO DE LIGA',season:'Prueba de integración',reference:'PDGLD-27 → PDGLD-77',confirmed:true}};
    articles[kind]=await id("INSERT INTO sports_management.regulation_articles(competition_rule_id,number,description,sanction_type_id,parameters) VALUES($1,$2,'Artículo ficticio para integración',(SELECT id FROM sports_management.sanction_types WHERE code='FINE'),$3) RETURNING id",[rule,`FIXTURE-MULTA-${kind}`,JSON.stringify(parameters)]);
  }
  const policy={schemaVersion:1,sourceReference:'FIXTURE AISLADO, no aprobación real de Liga',authority:'DISCIPLINARY_BOARD',startsAt:'DECISION_TIME',timeBasis:'ELAPSED_24_HOURS',modifications:'NOT_ALLOWED',exceptions:'NOT_ALLOWED',rules:[{eventCode:'SERIOUS_INCIDENT',articleId:articles.TEAM,blocksParticipation:false},{eventCode:'SENDING_OFF',articleId:articles.PLAYER,blocksParticipation:false}]};
  await q("INSERT INTO sports_management.competition_rule_parameters(competition_rule_id,parameter_key,parameter_value,requires_validation,validated_by) VALUES($1,'disciplinaryResolution',$2,false,$3)",[rule,JSON.stringify(policy),f.users.board176]);
  await q("UPDATE sports_management.competition_rules SET status='APPROVED',approved_by=$2,approved_at=now() WHERE id=$1",[rule,f.users.board176]);
  await q('UPDATE sports_management.season_categories SET competition_rule_id=$2,player_policy=$3,eligibility_pending=false WHERE id=$1',[f.sc,rule,JSON.stringify({...syntheticPlayerPolicy(),registrationDays:[1,2,3,4,5,6,7]})]);
  try {
    const day=await id('INSERT INTO sports_management.matchdays(season_id,number,start_date,end_date) VALUES($1,909,$2,$3) RETURNING id',[f.season,f.start,f.end]);
    const match=await id("INSERT INTO sports_management.matches(season_id,group_id,matchday_id,number,home_team_id,away_team_id,status_id) VALUES($1,$2,$3,'FIXTURE-FINE',$4,$5,sports_management.get_match_status_id('FINISHED')) RETURNING id",[f.season,f.group,day,home.id,away.id]);
    const report=await id("INSERT INTO sports_management.match_reports(match_id,client_id,captured_by,source,status,confirmed_at) VALUES($1,$2,$3,'PAPER','CONFIRMED',now()) RETURNING id",[match,randomUUID(),f.users.treasury176]);
    const prefix='XEXX000101HMCXXX0',alphabet='0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';
    const curp=prefix+(10-[...prefix].reduce((sum,c,n)=>sum+alphabet.indexOf(c)*(18-n),0)%10)%10;
    const person=await id("INSERT INTO sports_management.people(first_name,paternal_surname,birth_date,curp) VALUES('Jugador','Ficticio','2000-01-01',$1) RETURNING id",[curp]);
    const registration=await id('INSERT INTO sports_management.player_registrations(person_id,season_id,season_team_id,reference_number) VALUES($1,$2,$3,$4) RETURNING id',[person,f.season,home.id,randomUUID()]);
    const lineup=await id('INSERT INTO sports_management.lineups(match_report_id,registration_id,season_team_id,jersey_number,validated_by) VALUES($1,$2,$3,71,$4) RETURNING id',[report,registration,home.id,f.users.treasury176]);
    const paymentsBefore=await q('SELECT * FROM sports_management.payments ORDER BY id');
    const source=async(kind='TEAM',action='validate')=>{
      const event=await id('INSERT INTO sports_management.match_events(match_report_id,event_type_id,season_team_id,lineup_id,description) VALUES($1,(SELECT id FROM sports_management.event_types WHERE code=$2),$3,$4,\'Incidencia sintética\') RETURNING id',[report,kind==='TEAM'?'SERIOUS_INCIDENT':'SENDING_OFF',home.id,kind==='PLAYER'?lineup:null]);
      const caseId=await id("INSERT INTO sports_management.disciplinary_cases(season_id,reference_number,event_id,opened_by,description) VALUES($1,$2,$3,$4,'EXPEDIENTE PRIVADO DE FIXTURE: NO EXPONER A TESORERÍA') RETURNING id",[f.season,`MULTA-TEST-${randomUUID().slice(0,8)}`,event,f.users.treasury176]);
      const detail=await readCaseForActor(f.users.board176,caseId);
      assert.equal(detail.proposal.available,true,'Propuesta real desde incidencia, artículo y reglamento');
      const command={operationId:randomUUID(),caseId,action,reason:'Decisión sintética para integración de multas',expectedVersion:detail.version,proposalToken:detail.proposal.token};
      if(action==='proposal')return {caseId,command};
      const decision=await decideCaseForActor(f.users.board176,command);
      assert.deepEqual(await decideCaseForActor(f.users.board176,command),{...decision,replayed:true});
      return {caseId,resolutionId:decision.rulingId,referral:decision.referral,command};
    };
    const intent=(src,extra={})=>({action:'CREATE',input:{operationId:randomUUID(),seasonId:f.season,
      recipient:src.referral?.subject.kind==='PLAYER'?{kind:'CLUB',clubId:home.club_id}:{kind:'TEAM',seasonTeamId:home.id},
      concept:'FINE',frequency:'ONCE',resolutionId:src.resolutionId??src.command.operationId,amount:src.referral?.amount??'123.45',
      dueOn:f.due,periodStart:`${f.year}-02-01`,periodEnd:`${f.year}-02-28`,reason:'Cargo de multa, fixture de aceptación',...extra}});
    const reject=async(command,code,cookie=treasury)=>assert.deepEqual(await invoke(command,cookie),{status:'REJECTED',code});
    const confirm=async command=>{const r=await invoke(command,treasury);assert.equal(r.status,'CONFIRMED',JSON.stringify(r));return r.receipt;};
    const team=await source(),player=await source('PLAYER');
    assert.equal(team.referral.reference,`discipline:${team.referral.sanctionId}:fine:v1`);
    for(const cookie of [board,delegate,other,guest])await reject(intent(team),'FORBIDDEN',cookie);
    await reject(intent(team,{frequency:'WEEKLY'}),'INVALID_INPUT');
    await reject(intent(team,{amount:'123.46'}),'RESOLUTION_AMOUNT_MISMATCH');
    await reject(intent(team,{recipient:{kind:'CLUB',clubId:home.club_id}}),'RESOLUTION_RECIPIENT_MISMATCH');
    await reject(intent(player,{recipient:{kind:'TEAM',seasonTeamId:home.id}}),'RESOLUTION_RECIPIENT_MISMATCH');
    const proposed=await source('TEAM','proposal');await reject(intent(proposed),'RESOLUTION_UNAVAILABLE');
    const rejected=await source('TEAM','reject');await reject(intent(rejected),'RESOLUTION_UNAVAILABLE');
    const command=intent(team),second=intent(team);
    const [a,b]=await Promise.all([confirm(command),confirm(second)]);assert.equal(a.chargeId,b.chargeId);
    assert.deepEqual(await confirm(command),a);assert.deepEqual(await invoke(command,treasury,true),{status:'CONFIRMED',receipt:a},'Respuesta perdida: recuperar el mismo acuse');
    await reject({...command,input:{...command.input,reason:'Contenido cambiado'}},'OPERATION_KEY_REUSED');
    await reject(intent(team,{dueOn:f.end}),'FINE_ALREADY_CHARGED');
    const [saved]=await q('SELECT sanction_id,season_team_id,club_id,amount::text FROM sports_management.charges WHERE id=$1',[a.chargeId]);
    assert.deepEqual(saved,{sanction_id:team.referral.sanctionId,season_team_id:home.id,club_id:null,amount:'123.45'});
    assert.equal((await q('SELECT count(*)::int n FROM sports_management.charges WHERE sanction_id=$1',[team.referral.sanctionId]))[0].n,1);
    await assert.rejects(runtime.query(`INSERT INTO sports_management.charges(season_id,season_team_id,charge_concept_id,amount,currency,issued_on,due_on,period_start_date,period_end_date,sanction_id,created_by,version)
      SELECT season_id,season_team_id,charge_concept_id,amount,currency,issued_on,due_on,period_start_date,period_end_date,sanction_id,created_by,1 FROM sports_management.charges WHERE id=$1`,[a.chargeId]),{code:'23505'});
    const playerReceipt=await confirm(intent(player));
    assert.equal((await q('SELECT club_id FROM sports_management.charges WHERE id=$1',[playerReceipt.chargeId]))[0].club_id,home.club_id,'Jugador: deuda del club de su inscripción sancionada');
    const anotherPlayer=await source('PLAYER');assert.notEqual((await confirm(intent(anotherPlayer))).chargeId,playerReceipt.chargeId,'Multas distintas del mismo club y periodo no se confunden');
    const samePeriod=await source();const otherFine=await confirm(intent(samePeriod));assert.notEqual(otherFine.chargeId,a.chargeId,'Dos sanciones, mismo concepto/periodo/destinatario: dos cargos');
    const revoked=await source();const appeal=await id("INSERT INTO sports_management.appeals(ruling_id,submitted_by,reason) VALUES($1,$2,'Recurso sintético') RETURNING id",[revoked.resolutionId,f.users.delegate176]);
    await q("INSERT INTO sports_management.appeal_decisions(appeal_id,outcome,decided_by,reason) VALUES($1,'REVOKE',$2,'Revocación sintética')",[appeal,f.users.board176]);
    await reject(intent(revoked),'RESOLUTION_CHANGED');
    const suspended=await source();await q("INSERT INTO sports_management.appeals(ruling_id,submitted_by,reason,suspends_sanction) VALUES($1,$2,'Suspensión explícita sintética',true)",[suspended.resolutionId,f.users.delegate176]);
    await reject(intent(suspended),'RESOLUTION_CHANGED');
    const superseded=await source();await q("INSERT INTO sports_management.disciplinary_rulings(case_id,version_number,replaces_ruling_id,decided_by,decision,reason) VALUES($1,2,$2,$3,'REVISED','Revisión sintética')",[superseded.caseId,superseded.resolutionId,f.users.board176]);
    await reject(intent(superseded),'RESOLUTION_CHANGED');
    const inconsistent=await source();
    await assert.rejects(q('UPDATE sports_management.sanctions SET amount=amount+0.01 WHERE id=$1',[inconsistent.referral.sanctionId]),/solo insercion/);
    await q(`INSERT INTO sports_management.sanctions(ruling_id,article_id,sanction_type_id,season_team_id,starts_at,amount,blocks_participation)
      SELECT ruling_id,article_id,sanction_type_id,season_team_id,starts_at,amount+0.01,blocks_participation FROM sports_management.sanctions WHERE id=$1`,[inconsistent.referral.sanctionId]);
    await reject(intent(inconsistent),'RESOLUTION_UNAVAILABLE'); // El acuse no sustituye la sanción persistida.
    const rollback=await source(),rollbackIntent=intent(rollback);
    const beforeCharge=(await q('SELECT count(*)::int n FROM sports_management.charges'))[0].n,beforeAudit=(await q('SELECT count(*)::int n FROM sports_management.audit_logs'))[0].n;
    await q("CREATE FUNCTION sports_management.fail_fine_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='BILLING_OPERATION' THEN RAISE EXCEPTION 'SYNTHETIC_FINE_ROLLBACK'; END IF; RETURN NEW; END $$");
    await q('CREATE TRIGGER fail_fine_receipt BEFORE INSERT ON sports_management.audit_logs FOR EACH ROW EXECUTE FUNCTION sports_management.fail_fine_receipt()');
    try{assert.equal((await invoke(rollbackIntent,treasury)).status,'UNCERTAIN');}finally{await q('DROP TRIGGER fail_fine_receipt ON sports_management.audit_logs; DROP FUNCTION sports_management.fail_fine_receipt()');}
    assert.equal((await q('SELECT count(*)::int n FROM sports_management.charges'))[0].n,beforeCharge);assert.equal((await q('SELECT count(*)::int n FROM sports_management.audit_logs'))[0].n,beforeAudit);
    assert.equal((await invoke(rollbackIntent,treasury,true)).status,'NOT_APPLIED');await confirm(rollbackIntent);
    assert.deepEqual(await q('SELECT * FROM sports_management.payments ORDER BY id'),paymentsBefore,'Emitir multas no escribe pagos');
    const beforeModification=await q('SELECT * FROM sports_management.charges WHERE id=$1',[a.chargeId]);
    await reject({action:'MODIFY',input:{operationId:randomUUID(),chargeId:a.chargeId,version:1,amount:'1.00',dueOn:f.due,reason:'No modificar resolución desde Tesorería'}},'POLICY_UNCONFIRMED');
    assert.deepEqual(await q('SELECT * FROM sports_management.charges WHERE id=$1',[a.chargeId]),beforeModification);
    const html=async(path,cookie)=>(await fetch(origin+path,{headers:{cookie}})).text();
    const detail=await html('/treasury/charges/'+a.chargeId,delegate);assert.ok(detail.includes(team.referral.reference)&&detail.includes('123.45'));assert.ok(!detail.includes('EXPEDIENTE PRIVADO DE FIXTURE'));
    const denied=await html('/treasury/charges/'+a.chargeId,other);assert.ok(!denied.includes(team.referral.reference));
    assert.ok(!(await html('/treasury/charges/new',treasury)).includes('EXPEDIENTE PRIVADO DE FIXTURE'));
    const ui=await source();
    await assert.rejects(q("UPDATE sports_management.regulation_articles SET parameters=jsonb_set(parameters,'{consequence,amount}','\"999.99\"'::jsonb) WHERE id=$1",[articles.TEAM]),/CATALOG_READ_ONLY/);
    const nextRule=await id('INSERT INTO sports_management.competition_rules(season_id,version_number) SELECT $1,max(version_number)+1 FROM sports_management.competition_rules WHERE season_id=$1 RETURNING id',[f.season]);
    await q("INSERT INTO sports_management.regulation_articles(competition_rule_id,number,description,sanction_type_id,parameters) SELECT $1,number,description,sanction_type_id,jsonb_set(parameters,'{consequence,amount}','\"999.99\"'::jsonb) FROM sports_management.regulation_articles WHERE id=$2",[nextRule,articles.TEAM]);
    await q("UPDATE sports_management.competition_rules SET status='APPROVED',approved_by=$2,approved_at=now() WHERE id=$1",[nextRule,f.users.board176]);
    await q('UPDATE sports_management.season_categories SET competition_rule_id=$2 WHERE id=$1',[f.sc,nextRule]);
    await billingFineJourney({origin,fixture:f,cookie:treasury,source:ui,db});
    console.log('Multas: decisiones reales PDGLD-27 → cargos únicos TEAM/PLAYER; importes exactos, dos sanciones del mismo periodo, concurrencia, RLS, reenvío/consulta, rollback, recurso/suspensión y privacidad.');
  } finally {await q('UPDATE sports_management.season_categories SET competition_rule_id=$2,player_policy=$3,eligibility_pending=$4 WHERE id=$1',[f.sc,previous.competition_rule_id,previous.player_policy,previous.eligibility_pending]);}
}
