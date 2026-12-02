import { downloadCaseEvidenceForActor, listCaseEvidenceForActor } from "../../src/features/discipline/server/evidence-download";
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import pg from 'pg';
import { getPrisma } from '../../src/server/db/prisma';
import { PREVIEW_MARKER, provisionPreviewRuntime } from '../../scripts/preview/runtime-plan.mjs';
import { listCasesForActor, readCaseForActor, decideCaseForActor, readCaseReceiptForActor, readCaseReferralForActor } from '../../src/features/discipline/server/cases';

test('expedientes y resoluciones contra PostgreSQL desechable', async t => {
  assert.equal(process.env.DISCIPLINE_ISOLATED,'1');
  assert.match(new URL(process.env.DATABASE_URL!).pathname,/^\/pdgld48_test_/);
  const db = new pg.Client({connectionString:process.env.DATABASE_URL});await db.connect();
  const q = async (sql:string,args:unknown[]=[]) => (await db.query(sql,args)).rows;
  const id = async (sql:string,args:unknown[]=[]) => (await q(sql,args))[0].id as string;
  try {
    const users:string[]=[];
    for(let n=0;n<9;n++){
      const p=await id("INSERT INTO sports_management.people(first_name,paternal_surname) VALUES('Prueba','Disciplina') RETURNING id");
      users.push(await id("INSERT INTO sports_management.users(person_id,username,email,password_hash,must_change_password) VALUES($1,$2,$3,'!disabled',false) RETURNING id",[p,`disciplina-${n}`,`disciplina-${n}@example.invalid`]));
    }
    const [board,capturer,outsider,admin,delegate,otherDelegate,secretary,president,noRole]=users;
    await q("SELECT set_config('app.user_id',$1,false),set_config('app.reason','Prueba aislada PDGLD-27',false)",[board]);
    const league=await id("INSERT INTO sports_management.leagues(name) VALUES('Liga aislada disciplina') RETURNING id");
    const other=await id("INSERT INTO sports_management.leagues(name) VALUES('Otra liga aislada') RETURNING id");
    const sport=await id("INSERT INTO sports_management.sports(code,name) VALUES('SYNTHETIC27','Prueba') RETURNING id");
    const season=await id("INSERT INTO sports_management.seasons(league_id,sport_id,name,start_date,end_date) VALUES($1,$2,'Temporada prueba','2026-01-01','2027-12-31') RETURNING id",[league,sport]);
    const otherSeason=await id("INSERT INTO sports_management.seasons(league_id,sport_id,name,start_date,end_date) VALUES($1,$2,'Temporada ajena','2026-01-01','2027-12-31') RETURNING id",[other,sport]);
    const role=await id("INSERT INTO sports_management.roles(code,name) VALUES('DISCIPLINARY_BOARD','Comisión') ON CONFLICT(code) DO UPDATE SET name=EXCLUDED.name RETURNING id");
    const adminRole=await id("INSERT INTO sports_management.roles(code,name) VALUES('SUPERADMIN','Admin') ON CONFLICT(code) DO UPDATE SET name=EXCLUDED.name RETURNING id");
    for(const action of ['READ','APPROVE']){
      const perm=await id("INSERT INTO sports_management.permissions(module,action) VALUES('discipline',$1) ON CONFLICT(module,action) DO UPDATE SET module=EXCLUDED.module RETURNING id",[action]);
      await q('INSERT INTO sports_management.role_permissions(role_id,permission_id,context_only) VALUES($1,$2,false) ON CONFLICT DO NOTHING',[role,perm]);
      if(action==='READ')await q('INSERT INTO sports_management.role_permissions(role_id,permission_id,context_only) VALUES($1,$2,false) ON CONFLICT DO NOTHING',[adminRole,perm]);
    }
    for(const [actor,roleId,scope] of [[board,role,league],[capturer,role,league],[outsider,role,other],[admin,adminRole,null]])await q('INSERT INTO sports_management.user_roles(user_id,role_id,league_id) VALUES($1,$2,$3)',[actor,roleId,scope]);
    const rule=await id('INSERT INTO sports_management.competition_rules(season_id,version_number) VALUES($1,1) RETURNING id',[season]);
    const articleConfig={schemaVersion:1,target:'TEAM',consequence:{type:'MATCHES',quantity:2},source:{origin:'DOCUMENTED',document:'FIXTURE AISLADO: NO ES REGLAMENTO DE LIGA',season:'Prueba',reference:'Prueba de persistencia',confirmed:true}};
    const article=await id("INSERT INTO sports_management.regulation_articles(competition_rule_id,number,description,sanction_type_id,parameters) VALUES($1,'FIXTURE-27','Artículo ficticio exclusivo de prueba',(SELECT id FROM sports_management.sanction_types WHERE code='MATCHES'),$2) RETURNING id",[rule,JSON.stringify(articleConfig)]);
    const policy={schemaVersion:1,sourceReference:'FIXTURE AISLADO: regla técnica de prueba',authority:'DISCIPLINARY_BOARD',startsAt:'DECISION_TIME',timeBasis:'ELAPSED_24_HOURS',modifications:'NOT_ALLOWED',exceptions:'NOT_ALLOWED',rules:[{eventCode:'SERIOUS_INCIDENT',articleId:article,blocksParticipation:true}]};
    await q("INSERT INTO sports_management.competition_rule_parameters(competition_rule_id,parameter_key,parameter_value,requires_validation,validated_by) VALUES($1,'disciplinaryResolution',$2,false,$3)",[rule,JSON.stringify(policy),board]);
    await q("UPDATE sports_management.competition_rules SET status='APPROVED',approved_by=$2,approved_at=now() WHERE id=$1",[rule,board]);
    const category=await id("INSERT INTO sports_management.categories(league_id,sport_id,name) VALUES($1,$2,'Categoría de prueba') RETURNING id",[league,sport]);
    const sc=await id("INSERT INTO sports_management.season_categories(season_id,category_id,competition_rule_id,hierarchy_order,type,age_cutoff_date) VALUES($1,$2,$3,1,'OPEN','2026-01-01') RETURNING id",[season,category,rule]);
    const group=await id("INSERT INTO sports_management.groups(season_id,season_category_id,name) VALUES($1,$2,'Grupo prueba') RETURNING id",[season,sc]);
    const teams:string[]=[];
    for(let n=0;n<2;n++){
      const club=await id('INSERT INTO sports_management.clubs(league_id,reference_number,name) VALUES($1,$2,$2) RETURNING id',[league,`club-27-${n}`]);
      await q("INSERT INTO sports_management.club_affiliations(season_id,club_id,league_id,reference_number,uniform_colors,requested_by) VALUES($1,$2,$3,$4,'Azul',$5)",[season,club,league,`aff-27-${n}`,board]);
      const team=await id('INSERT INTO sports_management.teams(club_id,reference_number,name) VALUES($1,$2,$2) RETURNING id',[club,`equipo-27-${n}`]);
      teams.push(await id('INSERT INTO sports_management.season_teams(season_id,team_id,club_id,group_id,season_category_id) VALUES($1,$2,$3,$4,$5) RETURNING id',[season,team,club,group,sc]));
    }
    for(const [actor,code,team] of [[delegate,'CLUB_DELEGATE',teams[0]],[otherDelegate,'CLUB_DELEGATE',teams[1]],[secretary,'SECRETARY',null],[president,'EXECUTIVE_PRESIDENT',null]]) {
      const profile=await id('INSERT INTO sports_management.roles(code,name) VALUES($1,$1) ON CONFLICT(code) DO UPDATE SET name=EXCLUDED.name RETURNING id',[code]);
      const permission=await id("INSERT INTO sports_management.permissions(module,action) VALUES('discipline','READ') ON CONFLICT(module,action) DO UPDATE SET module=EXCLUDED.module RETURNING id");
      await q('INSERT INTO sports_management.role_permissions(role_id,permission_id,context_only) VALUES($1,$2,false) ON CONFLICT DO NOTHING',[profile,permission]);
      const club=team?(await q('SELECT club_id FROM sports_management.season_teams WHERE id=$1',[team]))[0].club_id:null;
      await q('INSERT INTO sports_management.user_roles(user_id,role_id,league_id,club_id,delegate_position) VALUES($1,$2,$3,$4,$5)',[actor,profile,league,club,club?'PRIMARY':null]);
    }
    const day=await id("INSERT INTO sports_management.matchdays(season_id,number,start_date,end_date) VALUES($1,1,'2026-11-29','2026-11-30') RETURNING id",[season]);
    const match=await id("INSERT INTO sports_management.matches(season_id,group_id,matchday_id,number,home_team_id,away_team_id,status_id) VALUES($1,$2,$3,'PRUEBA-27',$4,$5,sports_management.get_match_status_id('FINISHED')) RETURNING id",[season,group,day,...teams]);
    const report=await id("INSERT INTO sports_management.match_reports(match_id,client_id,captured_by,source,status,confirmed_at) VALUES($1,$2,$3,'PAPER','CONFIRMED',now()) RETURNING id",[match,randomUUID(),capturer]);
    const cases:string[]=[];
    for(let n=0;n<5;n++){
      const event=await id("INSERT INTO sports_management.match_events(match_report_id,event_type_id,season_team_id,description) VALUES($1,(SELECT id FROM sports_management.event_types WHERE code=$3),$2,'Incidencia sintética') RETURNING id",[report,teams[0],n===4?'SENDING_OFF':'SERIOUS_INCIDENT']);
      cases.push(await id("INSERT INTO sports_management.disciplinary_cases(season_id,reference_number,event_id,opened_by,description) VALUES($1,$2,$3,$4,'Incidencia sintética') RETURNING id",[season,`CEDULA-${event}`,event,capturer]));
    }
    const foreignCase=await id("INSERT INTO sports_management.disciplinary_cases(season_id,reference_number,opened_by,description) VALUES($1,'PRIVADO-OTRA-LIGA',$2,'No revelar') RETURNING id",[otherSeason,outsider]);
    await t.test('Preview restringido con RLS: detalle, decisión y evidencias', async () => {
      await q("COMMENT ON DATABASE " + '"' + new URL(process.env.DATABASE_URL!).pathname.slice(1) + '"' + " IS '" + PREVIEW_MARKER + "'");
      await q("DO $$ DECLARE t record; BEGIN FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='sports_management' LOOP EXECUTE format('ALTER TABLE sports_management.%I ENABLE ROW LEVEL SECURITY',t.tablename); END LOOP; END $$");
      await provisionPreviewRuntime(db);
      await q('BEGIN');
      try {
        const file = await id("INSERT INTO sports_management.files(storage_key,original_name,mime_type,size_bytes,uploaded_by) VALUES('disciplinary-evidence/prueba','evidencia.pdf','application/pdf',4,$1) RETURNING id",[board]);
        const evidence = await id('INSERT INTO sports_management.case_evidence(case_id,file_id) VALUES($1,$2) RETURNING id',[cases[0],file]);
        await q('SET LOCAL ROLE gestor_ligas_preview');
        await q('SELECT set_config($1,$2,true),set_config($3,$4,true)',['app.user_id',board,'app.reason','Prueba Preview RLS']);
        await q('SELECT id,case_id,file_id FROM sports_management.case_evidence WHERE id=$1',[evidence]);
        await q('SELECT id,case_id,version_number,decision,reason,issued_at,decided_by FROM sports_management.disciplinary_rulings WHERE case_id=$1',[cases[0]]);
        await q('SELECT id,ruling_id,article_id,quantity,amount,sanction_type_id FROM sports_management.sanctions WHERE ruling_id=$1',[randomUUID()]);
        await q('SELECT id FROM sports_management.disciplinary_cases WHERE id=$1 FOR UPDATE',[cases[0]]);
        const ruling = await id("INSERT INTO sports_management.disciplinary_rulings(id,case_id,version_number,decided_by,issued_at,decision,reason) VALUES($1,$2,1,$3,now(),'PROPOSAL_VALIDATED','Prueba de permisos') RETURNING id",[randomUUID(),cases[0],board]);
        await q("INSERT INTO sports_management.sanctions(ruling_id,article_id,sanction_type_id,season_team_id,starts_at,quantity,blocks_participation) VALUES($1,$2,(SELECT id FROM sports_management.sanction_types WHERE code='MATCHES'),$3,now(),2,true)",[ruling,article,teams[0]]);
        const fine = await q("INSERT INTO sports_management.sanctions(ruling_id,article_id,sanction_type_id,season_team_id,starts_at,amount,blocks_participation) VALUES($1,$2,(SELECT id FROM sports_management.sanction_types WHERE code='FINE'),$3,now(),123.45,false) RETURNING amount",[ruling,article,teams[0]]);
        assert.equal(String(fine[0].amount),'123.45');
        await q("UPDATE sports_management.disciplinary_cases SET status='RESOLVED' WHERE id=$1",[cases[0]]);
        await assert.rejects(q('DELETE FROM sports_management.case_evidence WHERE id=$1',[evidence]),/permission denied|policy/i);
      } finally { await q('ROLLBACK'); }
    });
    await t.test('descarga privada: PostgreSQL real, integridad, alcance y acuse', async () => {
      const bytes = new Uint8Array([37,80,68,70]);
      const sha = createHash('sha256').update(bytes).digest('hex');
      const file = await id("INSERT INTO sports_management.files(storage_key,original_name,mime_type,size_bytes,sha256,uploaded_by) VALUES($1,'prueba.pdf','application/pdf',4,$2,$3) RETURNING id", [`disciplinary-evidence/v1/${league}/${season}/${cases[0]}/${randomUUID()}/${randomUUID()}`,sha,board]);
      const evidence = await id('INSERT INTO sports_management.case_evidence(case_id,file_id) VALUES($1,$2) RETURNING id',[cases[0],file]);
      let reads = 0;
      const storage = {read:async()=>{reads++;return bytes;}};
      assert.deepEqual(await listCaseEvidenceForActor(board,cases[0]),[{id:evidence}]);
      assert.deepEqual((await downloadCaseEvidenceForActor(board,cases[0],evidence,storage)).bytes,bytes);
      assert.equal((await q("SELECT count(*)::int AS n FROM sports_management.audit_logs WHERE action='DISCIPLINARY_EVIDENCE_DOWNLOAD' AND entity_id=$1",[evidence]))[0].n,1);
      for (const actor of [outsider,admin]) await assert.rejects(downloadCaseEvidenceForActor(actor,cases[0],evidence,storage),/FORBIDDEN/);
      await assert.rejects(downloadCaseEvidenceForActor(board,cases[1],evidence,storage),/FORBIDDEN/);
      assert.equal(reads,1);
      await assert.rejects(downloadCaseEvidenceForActor(board,cases[0],evidence,{read:async()=>new Uint8Array([0])}),/FORBIDDEN/);
      for(const actor of [delegate,secretary,president]) {
        assert.deepEqual(await listCaseEvidenceForActor(actor,cases[0]),[{id:evidence}]);
        assert.deepEqual((await downloadCaseEvidenceForActor(actor,cases[0],evidence,storage)).bytes,bytes);
      }
      const beforeDenied=reads;
      for(const actor of [otherDelegate,noRole,outsider]) {
        assert.deepEqual(await listCaseEvidenceForActor(actor,cases[0]),[]);
        await assert.rejects(downloadCaseEvidenceForActor(actor,cases[0],evidence,storage),/FORBIDDEN/);
      }
      for(const actor of [delegate,secretary,president,board]) {
        await assert.rejects(downloadCaseEvidenceForActor(actor,foreignCase,evidence,storage),/FORBIDDEN/);
        await assert.rejects(downloadCaseEvidenceForActor(actor,cases[0],randomUUID(),storage),/FORBIDDEN/);
      }
      assert.equal(reads,beforeDenied,'Un ID ajeno no debe consultar el almacenamiento');
      await q('UPDATE sports_management.users SET is_active=false WHERE id=$1',[delegate]);
      try {await assert.rejects(downloadCaseEvidenceForActor(delegate,cases[0],evidence,storage),/FORBIDDEN/);}
      finally {await q('UPDATE sports_management.users SET is_active=true WHERE id=$1',[delegate]);}
      // Revocación durante la lectura: tampoco debe entregar bytes ni registrar descarga exitosa.
      const beforeAudit=(await q("SELECT count(*)::int AS n FROM sports_management.audit_logs WHERE action='DISCIPLINARY_EVIDENCE_DOWNLOAD' AND entity_id=$1",[evidence]))[0].n;
      try {
        await assert.rejects(downloadCaseEvidenceForActor(delegate,cases[0],evidence,{read:async()=>{
          await q('UPDATE sports_management.users SET is_active=false WHERE id=$1',[delegate]);return bytes;
        }}),/FORBIDDEN/);
      } finally {await q('UPDATE sports_management.users SET is_active=true WHERE id=$1',[delegate]);}
      assert.equal((await q("SELECT count(*)::int AS n FROM sports_management.audit_logs WHERE action='DISCIPLINARY_EVIDENCE_DOWNLOAD' AND entity_id=$1",[evidence]))[0].n,beforeAudit);

    });
    const command=async(caseId:string,action:'validate'|'reject'|'modify'='validate')=>{
      const detail=await readCaseForActor(board,caseId);assert.equal(detail.proposal.available,true);
      if(!detail.proposal.available)throw Error('Propuesta ausente');
      return {caseId,operationId:randomUUID(),action,reason:'Motivo sintético sin datos personales',expectedVersion:detail.version,proposalToken:detail.proposal.token};
    };
    await t.test('lista real acotada, búsqueda y acceso directo a otra liga',async()=>{
      const list=await listCasesForActor(board,{});assert.equal(list.count,5);assert.ok(list.rows.every(r=>r.id!==foreignCase));
      assert.equal((await listCasesForActor(board,{q:'inexistente'})).count,0);
      await assert.rejects(readCaseForActor(board,foreignCase),/FORBIDDEN/);
      await assert.rejects(listCasesForActor(board,{season:otherSeason}),/FORBIDDEN/);
      const detail=await readCaseForActor(board,cases[0]);assert.equal(detail.canDecide,true);
      assert.doesNotMatch(JSON.stringify(detail),/storage_key|password_hash|capturedBy/);
    });
    await t.test('sin autoridad o separación de funciones no hay resolución',async()=>{
      const input=await command(cases[0]);
      for(const actor of [admin,capturer,outsider,delegate,otherDelegate,secretary,president,noRole])await assert.rejects(decideCaseForActor(actor,input),/FORBIDDEN/);
      for(const actor of [delegate,otherDelegate,secretary,president,noRole]) {
        await assert.rejects(listCasesForActor(actor,{}),/FORBIDDEN/);
        await assert.rejects(readCaseForActor(actor,cases[0]),/FORBIDDEN/);
        await assert.rejects(readCaseReceiptForActor(actor,cases[0],input.operationId),/FORBIDDEN/);
      }
      assert.equal((await readCaseForActor(capturer,cases[0])).canDecide,false);
      assert.equal((await q('SELECT count(*)::int AS n FROM sports_management.disciplinary_rulings'))[0].n,0);
    });
    await t.test('regla pendiente y modificación no autorizada se rechazan en servidor',async()=>{
      const input=await command(cases[0]);
      const pending=await readCaseForActor(board,cases[4]);assert.deepEqual(pending.proposal,{available:false,code:'RULES_PENDING'});
      await assert.rejects(decideCaseForActor(board,{...input,caseId:cases[4]}),/RULES_PENDING/);
      await assert.rejects(decideCaseForActor(board,{...input,action:'modify'}),/MODIFICATION_PENDING/);
    });
    await t.test('reglas pendientes y artículos ajenos o no confirmados bloquean propuestas',async()=>{
      const input=await command(cases[3]);
      let version=2;
      for(const scenario of ['draft','unvalidated','foreignArticle','unconfirmed']) {
        const next=await id('INSERT INTO sports_management.competition_rules(season_id,version_number) VALUES($1,$2) RETURNING id',[season,version++]);
        let articleId=article;
        if(scenario!=='foreignArticle') {
          const config=structuredClone(articleConfig);config.source.confirmed=scenario!=='unconfirmed';
          articleId=await id("INSERT INTO sports_management.regulation_articles(competition_rule_id,number,description,sanction_type_id,parameters) VALUES($1,'FIXTURE-NEW','Prueba',(SELECT id FROM sports_management.sanction_types WHERE code='MATCHES'),$2) RETURNING id",[next,JSON.stringify(config)]);
        }
        const nextPolicy={...policy,rules:[{...policy.rules[0],articleId}]};
        await q("INSERT INTO sports_management.competition_rule_parameters(competition_rule_id,parameter_key,parameter_value,requires_validation,validated_by) VALUES($1,'disciplinaryResolution',$2,$3,$4)",[next,JSON.stringify(nextPolicy),scenario==='unvalidated',board]);
        if(scenario==='unconfirmed') await assert.rejects(q("UPDATE sports_management.competition_rules SET status='APPROVED',approved_by=$2,approved_at=now() WHERE id=$1",[next,board]),/CATALOG_REQUIRES_VALIDATION/);
        else if(scenario!=='draft')await q("UPDATE sports_management.competition_rules SET status='APPROVED',approved_by=$2,approved_at=now() WHERE id=$1",[next,board]);
        await q('UPDATE sports_management.season_categories SET competition_rule_id=$2 WHERE id=$1',[sc,next]);
        try {
          const code=['draft','unvalidated','unconfirmed'].includes(scenario)?'RULES_PENDING':'CATALOG_PENDING';
          assert.deepEqual((await readCaseForActor(board,cases[3])).proposal,{available:false,code});
          await assert.rejects(decideCaseForActor(board,input),new RegExp(code));
        } finally {await q('UPDATE sports_management.season_categories SET competition_rule_id=$2 WHERE id=$1',[sc,rule]);}
      }
    });
    await t.test('catálogo aprobado inmutable y versión nueva de cédula invalidan captura anterior',async()=>{
      await assert.rejects(q('UPDATE sports_management.regulation_articles SET revision=revision+1 WHERE id=$1',[article]),/CATALOG_READ_ONLY/);
      await assert.rejects(q("UPDATE sports_management.competition_rules SET status='DRAFT' WHERE id=$1",[rule]),/crear nueva version/);
      const input=await command(cases[3]);
      await q('UPDATE sports_management.match_reports SET version=version+1 WHERE id=$1',[report]);
      await assert.rejects(decideCaseForActor(board,input),/STALE/);
      assert.equal((await q('SELECT count(*)::int AS n FROM sports_management.disciplinary_rulings WHERE case_id=$1',[cases[3]]))[0].n,0);
    });
    await t.test('cédula sin confirmar y expediente de temporada incompatible no generan propuesta',async()=>{
      const input=await command(cases[3]);
      await q("UPDATE sports_management.match_reports SET status='DRAFT' WHERE id=$1",[report]);
      try {await assert.rejects(decideCaseForActor(board,input),/SOURCE_PENDING/);}
      finally {await q("UPDATE sports_management.match_reports SET status='CONFIRMED' WHERE id=$1",[report]);}
      const event=(await q('SELECT event_id FROM sports_management.disciplinary_cases WHERE id=$1',[cases[3]]))[0].event_id;
      await q('UPDATE sports_management.disciplinary_cases SET event_id=$2 WHERE id=$1',[foreignCase,event]);
      try {const detail=await readCaseForActor(outsider,foreignCase);assert.equal(detail.source,null);assert.deepEqual(detail.proposal,{available:false,code:'SOURCE_PENDING'});}
      finally {await q('UPDATE sports_management.disciplinary_cases SET event_id=NULL WHERE id=$1',[foreignCase]);}
    });
    await t.test('fallo después de insertar resolución revierte sanción, estado e historial',async()=>{
      await q("CREATE FUNCTION sports_management.fail_test_sanction() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'SYNTHETIC_ROLLBACK'; END $$");
      await q('CREATE TRIGGER fail_test_sanction BEFORE INSERT ON sports_management.sanctions FOR EACH ROW EXECUTE FUNCTION sports_management.fail_test_sanction()');
      try { await assert.rejects(decideCaseForActor(board,await command(cases[1])),/SYNTHETIC_ROLLBACK/); }
      finally { await q('DROP TRIGGER fail_test_sanction ON sports_management.sanctions'); }
      assert.equal((await q('SELECT count(*)::int AS n FROM sports_management.disciplinary_rulings WHERE case_id=$1',[cases[1]]))[0].n,0);
      assert.equal((await readCaseForActor(board,cases[1])).status,'OPEN');
    });
    await t.test('validación atómica, reenvío concurrente y acuse real',async()=>{
      const input=await command(cases[0]);
      const results=await Promise.all([decideCaseForActor(board,input),decideCaseForActor(board,input)]);
      assert.equal(results[0].rulingId,results[1].rulingId);assert.equal(results.filter(r=>r.replayed).length,1);
      const detail=await readCaseForActor(board,cases[0]);assert.equal(detail.status,'RESOLVED');assert.equal(detail.rulings.length,1);assert.equal(detail.rulings[0].sanctions.length,1);assert.equal(detail.rulings[0].sanctions[0].quantity,2);
      assert.deepEqual(await readCaseReceiptForActor(board,cases[0],input.operationId),{rulingId:input.operationId});
      await assert.rejects(decideCaseForActor(board,{...input,reason:'Otro motivo'}),/OPERATION_CONFLICT/);
      await assert.rejects(q("UPDATE sports_management.disciplinary_rulings SET reason='Cambio' WHERE id=$1",[input.operationId]),/solo insercion/);
      const snapshot=(await q('SELECT new_data FROM sports_management.audit_logs WHERE id=$1',[input.operationId]))[0].new_data.snapshot;
      assert.equal(snapshot.articleId,article);assert.equal(snapshot.article.configuration.consequence.quantity,2);
    });
    await t.test('rechazar persiste motivo sin sanción ni cierre; versión obsoleta se rechaza',async()=>{
      const input=await command(cases[2],'reject');await decideCaseForActor(board,input);
      const detail=await readCaseForActor(board,cases[2]);assert.equal(detail.status,'UNDER_ANALYSIS');assert.equal(detail.rulings[0].sanctions.length,0);assert.equal(detail.rulings[0].reason,input.reason);
      await assert.rejects(decideCaseForActor(board,{...input,operationId:randomUUID()}),/STALE/);
    });
    await t.test('validar/modificar/rechazar conservan fuente, motivo y responsable tras cambiar catálogo',async()=>{
      const next=await id('INSERT INTO sports_management.competition_rules(season_id,version_number) SELECT $1,max(version_number)+1 FROM sports_management.competition_rules WHERE season_id=$1 RETURNING id',[season]);
      const nextArticle=await id("INSERT INTO sports_management.regulation_articles(competition_rule_id,number,description,sanction_type_id,parameters) VALUES($1,'FIXTURE-MOD','Artículo sintético ajustable',(SELECT id FROM sports_management.sanction_types WHERE code='MATCHES'),$2) RETURNING id",[next,JSON.stringify(articleConfig)]);
      const nextPolicy={...policy,modifications:{mode:'QUANTITY_ONLY',limits:[{articleId:nextArticle,min:1,max:4}]},rules:['SERIOUS_INCIDENT','SENDING_OFF'].map(eventCode=>({eventCode,articleId:nextArticle,blocksParticipation:true}))};
      await q("INSERT INTO sports_management.competition_rule_parameters(competition_rule_id,parameter_key,parameter_value,requires_validation,validated_by) VALUES($1,'disciplinaryResolution',$2,false,$3)",[next,JSON.stringify(nextPolicy),board]);
      await q("UPDATE sports_management.competition_rules SET status='APPROVED',approved_by=$2,approved_at=now() WHERE id=$1",[next,board]);
      await q('UPDATE sports_management.season_categories SET competition_rule_id=$2 WHERE id=$1',[sc,next]);
      const ruleVersion=(await q('SELECT version_number FROM sports_management.competition_rules WHERE id=$1',[next]))[0].version_number;
      const issued: {caseId:string;rulingId:string;action:string}[]=[];
      try {
        for(const [index,action] of (['validate','modify','reject'] as const).entries()) {
          const caseId=[cases[3],cases[1],cases[4]][index];
          const input={...await command(caseId,action),reason:`Motivo sintético explícito: ${action}`,...(action==='modify'?{quantity:3}:{})};
          await assert.rejects(decideCaseForActor(board,{...input,reason:'   '}),/INVALID/);
          if(action==='modify')for(const quantity of [0,2,5,1.5])await assert.rejects(decideCaseForActor(board,{...input,quantity}),/INVALID/);
          const result=await decideCaseForActor(board,input);
          assert.equal((await decideCaseForActor(board,input)).replayed,true);
          const stored=(await q('SELECT decided_by,reason,decision FROM sports_management.disciplinary_rulings WHERE id=$1',[result.rulingId]))[0];
          assert.equal(stored.decided_by,board);assert.equal(stored.reason,input.reason);
          assert.equal(stored.decision,{validate:'PROPOSAL_VALIDATED',modify:'PROPOSAL_MODIFIED',reject:'PROPOSAL_REJECTED'}[action]);
          const audit=(await q('SELECT user_id,new_data FROM sports_management.audit_logs WHERE id=$1',[result.rulingId]))[0];
          assert.equal(audit.user_id,board);assert.equal(audit.new_data.snapshot.ruleId,next);assert.equal(audit.new_data.snapshot.ruleVersion,ruleVersion);
          assert.equal(audit.new_data.snapshot.articleId,nextArticle);assert.equal(audit.new_data.snapshot.articleRevision,1);
          assert.equal(audit.new_data.snapshot.article.configuration.consequence.quantity,2);
          const sanctions=await q('SELECT article_id,quantity FROM sports_management.sanctions WHERE ruling_id=$1',[result.rulingId]);
          assert.equal(sanctions.length,action==='reject'?0:1);
          if(action!=='reject'){assert.equal(sanctions[0].article_id,nextArticle);assert.equal(sanctions[0].quantity,action==='modify'?3:2);}
          assert.deepEqual(audit.new_data.modification,action==='modify'?{originalQuantity:2,appliedQuantity:3,min:1,max:4}:null);
          issued.push({caseId,rulingId:result.rulingId,action});
        }
      } finally {await q('UPDATE sports_management.season_categories SET competition_rule_id=$2 WHERE id=$1',[sc,rule]);}
      for(const item of issued){
        const detail=await readCaseForActor(board,item.caseId);
        const saved=detail.rulings.find(r=>r.id===item.rulingId)!;
        assert.equal(saved.reason,`Motivo sintético explícito: ${item.action}`);
        assert.equal(saved.modification?.appliedQuantity??null,item.action==='modify'?3:null);
        const frozen=(await q('SELECT new_data FROM sports_management.audit_logs WHERE id=$1',[item.rulingId]))[0].new_data.snapshot;
        assert.equal(frozen.ruleId,next);assert.equal(frozen.articleId,nextArticle);assert.equal(frozen.ruleVersion,ruleVersion);
      }
    });

    const freshCase=async()=>{
      const event=await id("INSERT INTO sports_management.match_events(match_report_id,event_type_id,season_team_id,description) VALUES($1,(SELECT id FROM sports_management.event_types WHERE code='SERIOUS_INCIDENT'),$2,'Prueba consistencia') RETURNING id",[report,teams[0]]);
      return id("INSERT INTO sports_management.disciplinary_cases(season_id,reference_number,event_id,opened_by,description) VALUES($1,$2,$3,$4,'Prueba consistencia') RETURNING id",[season,`CEDULA-${event}`,event,capturer]);
    };
    await t.test('dos decisiones distintas simultáneas: una gana y la otra queda obsoleta',async()=>{
      const caseId=await freshCase();
      const first=await command(caseId,'reject');
      const second={...first,operationId:randomUUID(),reason:'Segunda decisión concurrente'};
      const results=await Promise.allSettled([decideCaseForActor(board,first),decideCaseForActor(board,second)]);
      assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
      const failure=results.find(r=>r.status==='rejected');
      assert.ok(failure?.status==='rejected');assert.match(String(failure.reason),/STALE/);
      const winner=results[0].status==='fulfilled'?first:second;
      const loser=winner===first?second:first;
      assert.equal((await decideCaseForActor(board,winner)).replayed,true);
      await assert.rejects(decideCaseForActor(board,loser),/STALE/);
      assert.equal(await readCaseReceiptForActor(board,caseId,loser.operationId),null);
      const detail=await readCaseForActor(board,caseId);
      assert.equal(detail.version,1);assert.equal(detail.rulings.length,1);
      assert.equal(detail.rulings[0].reason,winner.reason);
      assert.equal((await q("SELECT count(*)::int AS n FROM sports_management.audit_logs WHERE table_name='disciplinary_case_operations' AND entity_id=$1",[caseId]))[0].n,1);
    });
    await t.test('fallo al guardar el acuse final revierte todo y permite reintentar la misma operación',async()=>{
      const caseId=await freshCase();
      const input=await command(caseId);
      const beforeAudit=(await q('SELECT count(*)::int AS n FROM sports_management.audit_logs'))[0].n;
      await q("CREATE FUNCTION sports_management.fail_test_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.table_name='disciplinary_case_operations' THEN RAISE EXCEPTION 'SYNTHETIC_RECEIPT_FAILURE'; END IF; RETURN NEW; END $$");
      await q('CREATE TRIGGER fail_test_receipt BEFORE INSERT ON sports_management.audit_logs FOR EACH ROW EXECUTE FUNCTION sports_management.fail_test_receipt()');
      try {await assert.rejects(decideCaseForActor(board,input),/SYNTHETIC_RECEIPT_FAILURE/);}
      finally {await q('DROP TRIGGER fail_test_receipt ON sports_management.audit_logs');}
      assert.equal((await q('SELECT count(*)::int AS n FROM sports_management.audit_logs'))[0].n,beforeAudit);
      assert.equal((await q('SELECT count(*)::int AS n FROM sports_management.disciplinary_rulings WHERE case_id=$1',[caseId]))[0].n,0);
      assert.equal((await q('SELECT count(*)::int AS n FROM sports_management.sanctions WHERE ruling_id=$1',[input.operationId]))[0].n,0);
      assert.equal(await readCaseReceiptForActor(board,caseId,input.operationId),null);
      const reverted=await readCaseForActor(board,caseId);
      assert.equal(reverted.status,'OPEN');assert.equal(reverted.version,0);assert.equal(reverted.rulings.length,0);
      assert.equal((await decideCaseForActor(board,input)).replayed,false);
      assert.equal((await decideCaseForActor(board,input)).replayed,true);
      const saved=await readCaseForActor(board,caseId);
      assert.equal(saved.status,'RESOLVED');assert.equal(saved.version,1);assert.equal(saved.rulings.length,1);assert.equal(saved.rulings[0].sanctions.length,1);
      assert.equal((await q("SELECT count(*)::int AS n FROM sports_management.audit_logs WHERE table_name='disciplinary_case_operations' AND entity_id=$1",[caseId]))[0].n,1);
    });

    await t.test('multa y baja: referencia única sin cargos, pagos ni bajas automáticas',async()=>{
      const unaffected=async()=>{
        const snapshot:Record<string,unknown>={};
        for(const table of ['charges','payments','team_withdrawals','withdrawal_decisions','withdrawal_match_effects','teams','season_teams'])
          snapshot[table]=await q(`SELECT * FROM sports_management.${table} ORDER BY id`);
        return snapshot;
      };
      const before=await unaffected();
      for(const type of ['FINE','TEAM_WITHDRAWAL'] as const) {
        const next=await id('INSERT INTO sports_management.competition_rules(season_id,version_number) SELECT $1,max(version_number)+1 FROM sports_management.competition_rules WHERE season_id=$1 RETURNING id',[season]);
        const consequence=type==='FINE'?{type,amount:'123.45',currency:'MXN'}:{type};
        const config={...articleConfig,consequence};
        const nextArticle=await id("INSERT INTO sports_management.regulation_articles(competition_rule_id,number,description,sanction_type_id,parameters) VALUES($1,$2,'Referencia sintética',(SELECT id FROM sports_management.sanction_types WHERE code=$3),$4) RETURNING id",[next,`FIXTURE-${type}`,type,JSON.stringify(config)]);
        const nextPolicy={...policy,rules:[{eventCode:'SERIOUS_INCIDENT',articleId:nextArticle,blocksParticipation:false}]};
        await q("INSERT INTO sports_management.competition_rule_parameters(competition_rule_id,parameter_key,parameter_value,requires_validation,validated_by) VALUES($1,'disciplinaryResolution',$2,false,$3)",[next,JSON.stringify(nextPolicy),board]);
        await q("UPDATE sports_management.competition_rules SET status='APPROVED',approved_by=$2,approved_at=now() WHERE id=$1",[next,board]);
        await q('UPDATE sports_management.season_categories SET competition_rule_id=$2 WHERE id=$1',[sc,next]);
        try {
          const caseId=await freshCase();
          const input=await command(caseId);
          const results=await Promise.all([decideCaseForActor(board,input),decideCaseForActor(board,input)]);
          assert.equal(results.filter(r=>r.replayed).length,1);
          assert.deepEqual(results[0].referral,results[1].referral);
          const reference=results[0].referral!;
          assert.ok(reference);
          assert.equal(reference.kind,type==='FINE'?'FINE_REFERRAL':'TEAM_WITHDRAWAL_REFERRAL');
          assert.equal(reference.consumer,type==='FINE'?'PDGLD-77':'PDGLD-87');
          assert.equal(reference.articleId,nextArticle);assert.equal(reference.ruleId,next);
          assert.equal(reference.subject.id,teams[0]);
          assert.deepEqual((await decideCaseForActor(board,input)).referral,reference);
          assert.deepEqual(await readCaseReferralForActor(board,caseId,input.operationId),reference);
          assert.deepEqual((await readCaseReceiptForActor(board,caseId,input.operationId))?.referral,reference);
          await assert.rejects(readCaseReferralForActor(outsider,caseId,input.operationId),/FORBIDDEN/);
          await assert.rejects(decideCaseForActor(board,{...input,reason:'Contenido diferente'}),/OPERATION_CONFLICT/);
          const sanctions=await q('SELECT id,amount,blocks_participation FROM sports_management.sanctions WHERE ruling_id=$1',[input.operationId]);
          assert.equal(sanctions.length,1);assert.equal(sanctions[0].blocks_participation,false);
          assert.equal(reference.reference,`discipline:${sanctions[0].id}:${type==='FINE'?'fine':'withdrawal'}:v1`);
          if(type==='FINE'){assert.equal(String(sanctions[0].amount),'123.45');assert.equal(reference.kind==='FINE_REFERRAL'&&reference.amount,'123.45');}
          assert.equal((await q("SELECT count(*)::int AS n FROM sports_management.audit_logs WHERE table_name='disciplinary_case_operations' AND entity_id=$1",[caseId]))[0].n,1);
          const rejected=await freshCase();
          const rejectInput=await command(rejected,'reject');
          assert.equal((await decideCaseForActor(board,rejectInput)).referral,undefined);
          assert.equal(await readCaseReferralForActor(board,rejected,rejectInput.operationId),null);
          assert.deepEqual(await unaffected(),before);
        } finally {await q('UPDATE sports_management.season_categories SET competition_rule_id=$2 WHERE id=$1',[sc,rule]);}
      }
    });
  } finally { await db.end();await getPrisma().$disconnect(); }
});
