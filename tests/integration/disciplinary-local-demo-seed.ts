import { downloadCaseEvidenceForActor, listCaseEvidenceForActor } from "../../src/features/discipline/server/evidence-download";
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { hashPassword } from '../../src/server/auth/password';
import { createHash, randomUUID } from 'node:crypto';
import pg from 'pg';
import { getPrisma } from '../../src/server/db/prisma';
import { listCasesForActor, readCaseForActor, decideCaseForActor, readCaseReceiptForActor, readCaseReferralForActor } from '../../src/features/discipline/server/cases';

async function seed() {
  const target=new URL(process.env.DATABASE_URL!);
  assert.ok(['localhost','127.0.0.1'].includes(target.hostname));
  assert.equal(target.port,'5433');assert.equal(target.pathname,'/gestor_ligas_dev');
  const db = new pg.Client({connectionString:process.env.DATABASE_URL});await db.connect();
  const q = async (sql:string,args:unknown[]=[]) => (await db.query(sql,args)).rows;
  const id = async (sql:string,args:unknown[]=[]) => (await q(sql,args))[0].id as string;
  try {
    await q('BEGIN');
    if((await q("SELECT id FROM sports_management.users WHERE username='demo-disciplina-0'")).length){await q('ROLLBACK');console.log('La demostración ya existe; no se duplicó.');return;}
    const users:string[]=[];
    for(let n=0;n<9;n++){
      const p=await id("INSERT INTO sports_management.people(first_name,paternal_surname) VALUES('Prueba','Disciplina') RETURNING id");
      users.push(await id("INSERT INTO sports_management.users(person_id,username,email,password_hash,must_change_password) VALUES($1,$2,$3,'!disabled',false) RETURNING id",[p,`demo-disciplina-${n}`,`demo-disciplina-${n}@example.invalid`]));
    }
    const [board,capturer,outsider,admin,delegate,otherDelegate,secretary,president,noRole]=users;
    await q("SELECT set_config('app.user_id',$1,false),set_config('app.reason','Prueba aislada PDGLD-27',false)",[board]);
    const league=await id("INSERT INTO sports_management.leagues(name) VALUES('DEMO · Disciplina') RETURNING id");
    const other=await id("INSERT INTO sports_management.leagues(name) VALUES('DEMO · Otra liga') RETURNING id");
    const sport=await id("INSERT INTO sports_management.sports(code,name) VALUES('DEMODISC27','Prueba') RETURNING id");
    const season=await id("INSERT INTO sports_management.seasons(league_id,sport_id,name,start_date,end_date) VALUES($1,$2,'DEMO · Disciplina 2026','2026-01-01','2027-12-31') RETURNING id",[league,sport]);
    const otherSeason=await id("INSERT INTO sports_management.seasons(league_id,sport_id,name,start_date,end_date) VALUES($1,$2,'Temporada ajena','2026-01-01','2027-12-31') RETURNING id",[other,sport]);
    const role=await id("INSERT INTO sports_management.roles(code,name) VALUES('DISCIPLINARY_BOARD','Comisión') ON CONFLICT(code) DO UPDATE SET name=sports_management.roles.name RETURNING id");
    const adminRole=await id("INSERT INTO sports_management.roles(code,name) VALUES('SUPERADMIN','Admin') ON CONFLICT(code) DO UPDATE SET name=sports_management.roles.name RETURNING id");
    for(const action of ['READ','APPROVE']){
      const perm=await id("INSERT INTO sports_management.permissions(module,action) VALUES('discipline',$1) ON CONFLICT(module,action) DO UPDATE SET module=EXCLUDED.module RETURNING id",[action]);
    }
    for(const [actor,roleId,scope] of [[board,role,league],[capturer,role,league],[outsider,role,other],[admin,adminRole,null]])await q('INSERT INTO sports_management.user_roles(user_id,role_id,league_id) VALUES($1,$2,$3)',[actor,roleId,scope]);
    const rule=await id('INSERT INTO sports_management.competition_rules(season_id,version_number) VALUES($1,1) RETURNING id',[season]);
    const articleConfig={schemaVersion:1,target:'TEAM',consequence:{type:'MATCHES',quantity:2},source:{origin:'DOCUMENTED',document:'FIXTURE AISLADO: NO ES REGLAMENTO DE LIGA',season:'Prueba',reference:'Prueba de persistencia',confirmed:true}};
    const article=await id("INSERT INTO sports_management.regulation_articles(competition_rule_id,number,description,sanction_type_id,parameters) VALUES($1,'FIXTURE-27','Artículo ficticio exclusivo de prueba',(SELECT id FROM sports_management.sanction_types WHERE code='MATCHES'),$2) RETURNING id",[rule,JSON.stringify(articleConfig)]);
    const policy={schemaVersion:1,sourceReference:'FIXTURE AISLADO: regla técnica de prueba',authority:'DISCIPLINARY_BOARD',startsAt:'DECISION_TIME',timeBasis:'ELAPSED_24_HOURS',modifications:{mode:'QUANTITY_ONLY',limits:[{articleId:article,min:1,max:4}]},exceptions:'NOT_ALLOWED',rules:[{eventCode:'SERIOUS_INCIDENT',articleId:article,blocksParticipation:true}]};
    await q("INSERT INTO sports_management.competition_rule_parameters(competition_rule_id,parameter_key,parameter_value,requires_validation,validated_by) VALUES($1,'disciplinaryResolution',$2,false,$3)",[rule,JSON.stringify(policy),board]);
    await q("UPDATE sports_management.competition_rules SET status='APPROVED',approved_by=$2,approved_at=now() WHERE id=$1",[rule,board]);
    const category=await id("INSERT INTO sports_management.categories(league_id,sport_id,name) VALUES($1,$2,'Categoría de prueba') RETURNING id",[league,sport]);
    const sc=await id("INSERT INTO sports_management.season_categories(season_id,category_id,competition_rule_id,hierarchy_order,type,age_cutoff_date) VALUES($1,$2,$3,1,'OPEN','2026-01-01') RETURNING id",[season,category,rule]);
    const group=await id("INSERT INTO sports_management.groups(season_id,season_category_id,name) VALUES($1,$2,'Grupo prueba') RETURNING id",[season,sc]);
    const teams:string[]=[];
    for(let n=0;n<2;n++){
      const club=await id('INSERT INTO sports_management.clubs(league_id,reference_number,name) VALUES($1,$2,$2) RETURNING id',[league,`club-27-${n}`]);
      await q("INSERT INTO sports_management.club_affiliations(season_id,club_id,league_id,reference_number,uniform_colors,requested_by) VALUES($1,$2,$3,$4,'Azul',$5)",[season,club,league,`aff-27-${n}`,board]);
      const team=await id('INSERT INTO sports_management.teams(club_id,reference_number,name) VALUES($1,$2,$2) RETURNING id',[club,`DEMO-${n===0?'Tigres':'Pumas'}`]);
      teams.push(await id('INSERT INTO sports_management.season_teams(season_id,team_id,club_id,group_id,season_category_id) VALUES($1,$2,$3,$4,$5) RETURNING id',[season,team,club,group,sc]));
    }
    for(const [actor,code,team] of [[delegate,'CLUB_DELEGATE',teams[0]],[otherDelegate,'CLUB_DELEGATE',teams[1]],[secretary,'SECRETARY',null],[president,'EXECUTIVE_PRESIDENT',null]]) {
      const profile=await id('INSERT INTO sports_management.roles(code,name) VALUES($1,$1) ON CONFLICT(code) DO UPDATE SET name=sports_management.roles.name RETURNING id',[code]);
      const permission=await id("INSERT INTO sports_management.permissions(module,action) VALUES('discipline','READ') ON CONFLICT(module,action) DO UPDATE SET module=EXCLUDED.module RETURNING id");
      const club=team?(await q('SELECT club_id FROM sports_management.season_teams WHERE id=$1',[team]))[0].club_id:null;
      await q('INSERT INTO sports_management.user_roles(user_id,role_id,league_id,club_id,delegate_position) VALUES($1,$2,$3,$4,$5)',[actor,profile,league,club,club?'PRIMARY':null]);
    }
    const day=await id("INSERT INTO sports_management.matchdays(season_id,number,start_date,end_date) VALUES($1,1,'2026-11-29','2026-11-30') RETURNING id",[season]);
    const match=await id("INSERT INTO sports_management.matches(season_id,group_id,matchday_id,number,home_team_id,away_team_id,status_id) VALUES($1,$2,$3,'PRUEBA-27',$4,$5,sports_management.get_match_status_id('FINISHED')) RETURNING id",[season,group,day,...teams]);
    const report=await id("INSERT INTO sports_management.match_reports(match_id,client_id,captured_by,source,status,confirmed_at) VALUES($1,$2,$3,'PAPER','CONFIRMED',now()) RETURNING id",[match,randomUUID(),capturer]);
    const cases:string[]=[];
    for(let n=0;n<5;n++){
      const event=await id("INSERT INTO sports_management.match_events(match_report_id,event_type_id,season_team_id,description) VALUES($1,(SELECT id FROM sports_management.event_types WHERE code=$3),$2,'DEMO: incidente para revisar la interfaz; no corresponde a un hecho real') RETURNING id",[report,teams[0],n===4?'SENDING_OFF':'SERIOUS_INCIDENT']);
      cases.push(await id("INSERT INTO sports_management.disciplinary_cases(season_id,reference_number,event_id,opened_by,description) VALUES($1,$2,$3,$4,'DEMO: incidente para revisar la interfaz; no corresponde a un hecho real') RETURNING id",[season,`DEMO-DISC-00${n+1}`,event,capturer]));
    }
    const foreignCase=await id("INSERT INTO sports_management.disciplinary_cases(season_id,reference_number,opened_by,description) VALUES($1,'PRIVADO-OTRA-LIGA',$2,'No revelar') RETURNING id",[otherSeason,outsider]);

    const passwordHash=await hashPassword('Demo-Disciplina-2026!');
    await q('UPDATE sports_management.users SET password_hash=$1,must_change_password=false WHERE id=ANY($2::uuid[])',[passwordHash,users]);
    await q('COMMIT');
    mkdirSync('.artifacts/discipline-real',{recursive:true});
    writeFileSync('.artifacts/discipline-real/demo-local-fixture.json',JSON.stringify({cases,foreignCase,report,league,season,users},null,2));
    console.log('Datos sintéticos preparados para sesiones reales.');
  } catch(error) {await q('ROLLBACK');throw error;} finally {await db.end();await getPrisma().$disconnect();}
}
seed().catch(error=>{console.error(error);process.exitCode=1;});
