import {readMatchCredentialImage,matchCredentials} from "../../src/features/match-reports/server/player-credentials";
import {ensurePlayerCredentialForActor} from "../../src/features/players/server/credential-service";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import type { Client } from "pg";
import sharp from "sharp";
import { formationSlots } from "../../src/features/match-reports/tactics";
import { defaultUniformKits } from "../../src/features/clubs/uniform-kits";
import { readMatchPlayerPhoto } from "../../src/features/match-reports/server/player-photos";
import { syntheticPlayerPolicy } from "../fixtures/player-document-policy";
import { provisionPreviewRuntime, PREVIEW_MARKER } from "../../scripts/preview/runtime-plan.mjs";
import { mutateReport, getCaptureMatches, getReportPage, readReportOperation } from "../../src/features/match-reports/server/service";
import { verifyCaptureMatchList } from "./match-report-list";
import { uploadReportSignature, readReportSignature } from "../../src/features/match-reports/server/signatures";
import { localSignatureStorage } from "../../src/features/match-reports/server/local-signature-storage";
import { getPrisma } from "../../src/server/db/prisma";
import { prepareOwnReport } from "../../src/features/match-reports/server/sync-service";
import type { ReportCommand, ReportDraft } from "../../src/features/match-reports/contract";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

type Fixture = { db: Client; actors: Record<string,string>; people: Record<string,string>; league: string; otherLeague: string; season: string; sc: string; category: string; rule: string; group: string; clubs: string[]; teams: string[]; match: string; presenting: string; scalar: (sql: string, values?: unknown[]) => Promise<string>; runtimeUrl: string; env: Record<string,string|undefined>; runtimePassword: string; serve: boolean };
export async function runReportAcceptance(f: Fixture) {
  const { db, actors, people, league, otherLeague, season, sc, category, rule, group, clubs, teams, match, presenting, scalar } = f;
  Object.assign(process.env,f.env);
  const directory = await mkdtemp(join(tmpdir(), "pdgld147-"));
  let app: ReturnType<typeof spawn> | undefined;
  try {
    const person = await scalar("INSERT INTO sports_management.people(first_name,paternal_surname) VALUES('Capturista','Sintético') RETURNING id");
    actors.capturista = await scalar("INSERT INTO sports_management.users(person_id,username,email,password_hash,must_change_password) SELECT $1,'cedula_capturista','capturista@example.test',password_hash,false FROM sports_management.users WHERE id=$2 RETURNING id", [person, actors.arbitro]);
    await db.query("INSERT INTO sports_management.user_roles(user_id,role_id,league_id) SELECT $1,id,$2 FROM sports_management.roles WHERE code='DATA_ENTRY'", [actors.capturista,league]);
    const foreignPerson = await scalar("INSERT INTO sports_management.people(first_name,paternal_surname) VALUES('Capturista ajeno','Sintético') RETURNING id");
    actors.capturistaAjeno = await scalar("INSERT INTO sports_management.users(person_id,username,email,password_hash,must_change_password) SELECT $1,'cedula_ajeno','ajeno147@example.test',password_hash,false FROM sports_management.users WHERE id=$2 RETURNING id", [foreignPerson, actors.arbitro]);
    await db.query("INSERT INTO sports_management.user_roles(user_id,role_id,league_id) SELECT $1,id,$2 FROM sports_management.roles WHERE code='DATA_ENTRY'", [actors.capturistaAjeno,otherLeague]);
    const referee = await scalar("INSERT INTO sports_management.referees(person_id) VALUES($1) RETURNING id", [people.arbitro]);
    await db.query("INSERT INTO sports_management.club_season_referees(referee_id,season_id,club_id) VALUES($1,$2,$3)", [referee,season,presenting]);
    await db.query("INSERT INTO sports_management.referee_availability(referee_id,starts_at,ends_at,is_available) VALUES($1,'2026-12-05T14:00Z','2026-12-05T22:00Z',true)", [referee]);
    const assignment = await scalar("INSERT INTO sports_management.referee_assignments(match_id,referee_id,created_by) VALUES($1,$2,$3) RETURNING id", [match,referee,actors.comision]);
    await db.query("UPDATE sports_management.referee_assignments SET status='APPROVED',approved_by=$2,approved_at=now(),approved_identity_version=1 WHERE id=$1", [assignment,actors.comision]);
    await db.query("UPDATE sports_management.season_categories SET eligibility_pending=false,player_policy=$2 WHERE id=$1", [sc,JSON.stringify({...syntheticPlayerPolicy(),registrationDays:[1,2,3,4,5,6,7]})]);
    for (const club of clubs.slice(1)) await db.query("INSERT INTO sports_management.club_affiliation_categories(affiliation_id,season_id,category_id,authorized_by,authorized_at) SELECT id,$2,$3,$4,now() FROM sports_management.club_affiliations WHERE club_id=$1 AND season_id=$2", [club,season,category,actors.comision]);
    const credentialIds=new Map<string,string>();
    async function createSyntheticRoster(browser = false, final = false) {
      const registrations: string[] = [];
      for (let index = 0; index < 4; index++) {
        const day = index + (final ? 9 : browser ? 5 : 1);
        const prefix = ["SIAA","SIEA","SIOA","SIOE"][index] + `0001${String(day).padStart(2,"0")}HMNLRRA`;
        const alphabet="0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ";
        const curp=prefix+(10-[...prefix].reduce((total,char,n)=>total+alphabet.indexOf(char)*(18-n),0)%10)%10;
        const dob=`2000-01-${String(day).padStart(2,"0")}`;
        const name=["Alonso","Brenda","Carlos","Dora"][index] + (final ? " Final" : browser ? " Navegador" : "");
        const id = await scalar("INSERT INTO sports_management.people(first_name,paternal_surname,birth_date,curp) VALUES($1,'Sintético',$2,$3) RETURNING id", [name,dob,curp]);
        const registration = await scalar("INSERT INTO sports_management.player_registrations(person_id,season_id,season_team_id,reference_number,status,jersey_number) VALUES($1,$2,$3,$4,'ACTIVE',$5) RETURNING id", [id,season,teams[index === 1 ? 1 : 0],randomUUID(),index === 0 ? null : index + (final ? 47 : browser ? 27 : 7)]);
        const raw={curp,firstName:name,paternalSurname:"Sintético",maternalSurname:"",birthDate:dob};
        await db.query("INSERT INTO sports_management.player_curp_checks(operation_key,actor_id,person_id,registration_id,identity_version,fingerprint,status) VALUES($1,$2,$3,$4,1,$5,'PENDING')", [randomUUID(),actors.comision,id,registration,createHash("sha256").update(JSON.stringify([1,raw])).digest("hex")]);
        await db.query("UPDATE sports_management.player_curp_checks SET status='VERIFIED',finished_at=now() WHERE registration_id=$1 AND status='PENDING'",[registration]);
        const photoBytes=await sharp({create:{width:160,height:200,channels:3,background:'#123b4a'}}).png().toBuffer();
        const hash=createHash('sha256').update(photoBytes).digest('hex');
        for(const code of ['CURP','PHOTO']){
          const key=`player-documents/v1/${league}/${season}/${registration}/${randomUUID()}`;
          const file=await scalar("INSERT INTO sports_management.files(storage_key,original_name,mime_type,size_bytes,sha256,uploaded_by) VALUES($1,'synthetic.png','image/png',$2,$3,$4) RETURNING id",[key,photoBytes.length,hash,actors.lector]);
          const doc=await scalar("INSERT INTO sports_management.player_documents(registration_id,document_type_id,file_id,status,reviewed_by) SELECT $1,id,$2,'VALIDATED',$3 FROM sports_management.document_types WHERE code=$4 RETURNING id",[registration,file,actors.lector,code]);
          await db.query("INSERT INTO sports_management.audit_logs(user_id,action,table_name,entity_id,new_data,reason) VALUES($1,'PLAYER_DOCUMENT_CONFIRMED','player_registrations',$2,$3::jsonb,'Documento sintético de prueba')",[actors.lector,registration,JSON.stringify({documentId:doc,fileId:file,identityVersion:1,replacesDocumentId:null})]);
        }
        const generated=await ensurePlayerCredentialForActor(actors.lector,registration,{read:async()=>photoBytes});
        assert.ok(generated.issued,'Fixture emite mediante el servicio real con transporte sintético');credentialIds.set(registration,generated.documentId!);
        registrations.push(registration);
      }
      return registrations;
    }
    const registrations = await createSyntheticRoster();
    // Bloqueo auténtico por inscripción suspendida, sin inventar excepciones ni llamar al proveedor.
    await db.query("UPDATE sports_management.player_registrations SET status='INELIGIBLE' WHERE id=$1", [registrations[2]]);
    await db.query("UPDATE sports_management.matches SET status_id=sports_management.get_match_status_id('IN_PROGRESS') WHERE id=$1", [match]);
    await db.query(`COMMENT ON DATABASE "${db.database}" IS '${PREVIEW_MARKER}'`);
    for (const row of (await db.query("SELECT tablename FROM pg_tables WHERE schemaname='sports_management'")).rows) await db.query(`ALTER TABLE sports_management."${row.tablename}" ENABLE ROW LEVEL SECURITY`);
    await provisionPreviewRuntime(db);
    await db.query(`ALTER ROLE gestor_ligas_preview LOGIN PASSWORD '${f.runtimePassword}'`);
    Object.assign(process.env,f.env,{DATABASE_URL:f.runtimeUrl});
    const page=await getReportPage(actors.arbitro,match);
    const offlineSnapshot = await prepareOwnReport(actors.arbitro,match);
    assert.equal(offlineSnapshot.actorId,actors.arbitro);
    assert.ok(offlineSnapshot.data.players.every(player=>player.photoUrl===null));
    for (const player of offlineSnapshot.data.players.filter(player=>credentialIds.has(player.id))) {
      assert.ok(player.credential?.imageUrl?.startsWith('data:image/png;base64,'),'La preparación incluye la credencial autorizada sin otra petición de Storage');
    }
    const foreignCredential=await getPrisma().$transaction(tx=>matchCredentials(tx,[{registrationId:registrations[0],sealedDocumentId:credentialIds.get(registrations[1])}],match,true));
    assert.equal(foreignCredential.get(registrations[0]),null,'El lote nunca incluye la credencial sellada de otra persona');
    await assert.rejects(prepareOwnReport(actors.capturistaAjeno,match));
    assert.equal((await prepareOwnReport(actors.capturista,match)).actorId,actors.capturista);
    const credentialImage=await readMatchCredentialImage(actors.arbitro,match,registrations[0],credentialIds.get(registrations[0])!);
    assert.equal((await sharp(credentialImage).metadata()).format,'png');
    await assert.rejects(readMatchCredentialImage(actors.capturistaAjeno,match,registrations[0],credentialIds.get(registrations[0])!));
    await assert.rejects(readMatchCredentialImage(actors.arbitro,match,registrations[0],randomUUID()));

    assert.ok(page.players.some(p=>p.id===registrations[0]&&p.eligible), JSON.stringify(page.players.map(p=>({id:p.id,blockers:p.blockers}))));
    assert.equal(page.players.find(p=>p.id===registrations[2])!.eligible,false);
    await assert.rejects(getReportPage(actors.capturistaAjeno,match));
    await assert.rejects(getReportPage(actors.arbitro,randomUUID()),{code:"FORBIDDEN"});
    await db.query("INSERT INTO sports_management.user_roles(user_id,role_id,league_id) SELECT $1,id,$2 FROM sports_management.roles WHERE code='REFEREE'",[actors.programador,league]);
    await assert.rejects(getReportPage(actors.programador,match),{code:"FORBIDDEN"});
    await verifyCaptureMatchList({ db, scalar, actorId: actors.capturista, refereeId: actors.arbitro, unassignedRefereeId: actors.programador, otherLeague, season, group, teams, match, nonParticipantClub: presenting });
    const removedRoles=(await db.query("DELETE FROM sports_management.user_roles WHERE user_id=$1 RETURNING *",[actors.capturista])).rows;
    try{await assert.rejects(getReportPage(actors.capturista,match),{code:"FORBIDDEN"});assert.deepEqual(await getCaptureMatches(actors.capturista),[]);}
    finally{for(const role of removedRoles)await db.query("INSERT INTO sports_management.user_roles SELECT * FROM json_populate_record(NULL::sports_management.user_roles,$1::json)",[JSON.stringify(role)]);}
    const draft: ReportDraft={lineups:[registrations[0],registrations[1],registrations[3]].map((id,index)=>({playerId:id,identityCredentialId:credentialIds.get(id),teamId:teams[index === 1 ? 1 : 0],selected:true,starter:index<2,matchJersey:index+17,periods:[{periodNumber:1,entryMinute:0,exitMinute:null}]})),captains:{[teams[0]]:registrations[0],[teams[1]]:registrations[1]},events:[{id:randomUUID(),typeCode:"GOAL",teamId:teams[0],playerId:registrations[0],outgoingPlayerId:null,periodNumber:null,minute:null,description:"Gol sintético sin minuto"},{id:randomUUID(),typeCode:"SUBSTITUTION",teamId:teams[0],playerId:registrations[3],outgoingPlayerId:registrations[0],periodNumber:1,minute:12,replacementCaptainId:registrations[3],description:"Cambio sintético"}],score:{home:1,away:0},remarks:"Prueba sintética de cédula",incidents:"",signatures:{}};
    draft.tactics=Object.fromEntries(teams.slice(0,2).map((teamId,index)=>[teamId,{formation:"4-2-3-1" as const,slots:formationSlots("4-2-3-1").map((slot,n)=>({...slot,playerId:n===0?registrations[index]:null})),kitSource:"custom" as const,kit:structuredClone(defaultUniformKits.home)}]));
    draft.events.push({id:randomUUID(),typeCode:"INJURY",teamId:teams[0],playerId:registrations[0],outgoingPlayerId:null,periodNumber:1,minute:8,second:12,description:"Lesión sintética; no sustituye automáticamente"});
    const command=(expectedReportVersion:number):ReportCommand=>({formatVersion:1,operationId:randomUUID(),matchId:match,kind:"save",expectedMatchVersion:page.match.version,expectedReportVersion,draft:structuredClone(draft)});
    await assert.rejects(mutateReport(actors.programador,command(0)),{code:"FORBIDDEN"});
    await assert.rejects(mutateReport(actors.capturista,{...command(0),matchId:randomUUID()}),{code:"FORBIDDEN"});
    await db.query("UPDATE sports_management.matches SET status_id=sports_management.get_match_status_id('CONFIRMED') WHERE id=$1",[match]);
    assert.equal((await getReportPage(actors.arbitro,match)).match.status.captureAllowed,true);
    await assert.rejects(mutateReport(actors.capturista,command(0)),/PREMATCH_LINEUPS_ONLY/);
    const beforeCredentialRejection=(await db.query('SELECT id,version,status,draft_data FROM sports_management.match_reports WHERE match_id=$1',[match])).rows;
    for(const transport of ['online','sync'] as const)for(const credentialId of [undefined,randomUUID()]){
      const invalid=command(0);invalid.kind='lock-lineups';invalid.draft.events=[];invalid.draft.score={home:null,away:null};
      invalid.draft.lineups.forEach(row=>{row.periods=[];row.identityCredentialId=credentialId;});
      await assert.rejects(mutateReport(actors.capturista,invalid,transport),{code:'PLAYER_CREDENTIAL_CONFIRMATION_REQUIRED'});
    }
    assert.deepEqual((await db.query('SELECT id,version,status,draft_data FROM sports_management.match_reports WHERE match_id=$1',[match])).rows,beforeCredentialRejection,'Una credencial sin confirmar o de otra versión no deja escritura parcial al sellar ni sincronizar');
    await db.query("INSERT INTO sports_management.user_roles(user_id,role_id,league_id) SELECT $1,id,$2 FROM sports_management.roles WHERE code='DISCIPLINARY_BOARD'",[actors.comision,league]);
    await assert.rejects(getPrisma().$transaction(async tx=>{
      await tx.$queryRaw`SELECT set_config('app.user_id',${actors.comision},true),set_config('app.reason','Preparar prueba de revisión',true)`;
      await tx.matches.update({where:{id:match},data:{status_id:(await tx.match_statuses.findUniqueOrThrow({where:{code:"SUSPENDED"}})).id},select:{id:true}});
      const {transitionMatchInTransaction}=await import("../../src/features/matches/server/transition");
      const current=await tx.matches.findUniqueOrThrow({where:{id:match},select:{version:true}});
      const input={matchId:match,operationId:randomUUID(),expectedVersion:current.version,toStatus:"UNDER_REVIEW",reason:"Revisar incidencia del partido"};
      await assert.rejects(transitionMatchInTransaction(tx,actors.capturista,input),{code:"FORBIDDEN"});
      const result=await transitionMatchInTransaction(tx,actors.comision,input);
      assert.equal(result.replayed,false);
      assert.equal((await transitionMatchInTransaction(tx,actors.comision,input)).replayed,true);
      assert.equal((await tx.$queryRaw<{match_id:string}[]>`SELECT match_id FROM sports_management.venue_reservations WHERE match_id=${match}::uuid`).length,0);
      await tx.matches.update({where:{id:match},data:{version:{increment:1}},select:{id:true}});
      assert.equal((await tx.$queryRaw<{match_id:string}[]>`SELECT match_id FROM sports_management.venue_reservations WHERE match_id=${match}::uuid`).length,0);
      assert.equal(await tx.match_status_history.count({where:{id:input.operationId}}),1);
      const report=await tx.match_reports.create({data:{match_id:match,client_id:randomUUID(),captured_by:actors.capturista,source:"MOBILE"},select:{id:true}});
      const {cancelReviewedMatchInTransaction}=await import("../../src/features/matches/server/resolve-review");
      const fresh=await tx.matches.findUniqueOrThrow({where:{id:match},select:{version:true}});
      const cancel={matchId:match,operationId:randomUUID(),expectedVersion:fresh.version,toStatus:"CANCELED",reason:"Cancelación resuelta por comisión"};
      await assert.rejects(cancelReviewedMatchInTransaction(tx,actors.capturista,cancel),{code:"FORBIDDEN"});
      assert.equal((await cancelReviewedMatchInTransaction(tx,actors.comision,cancel)).replayed,false);
      assert.equal((await cancelReviewedMatchInTransaction(tx,actors.comision,cancel)).replayed,true);
      assert.equal((await tx.matches.findUniqueOrThrow({where:{id:match},select:{match_statuses:{select:{code:true}}}})).match_statuses.code,"CANCELED");
      assert.ok(await tx.match_reports.findUnique({where:{id:report.id},select:{id:true}}));
      assert.equal(await tx.match_results.count({where:{match_id:match}}),0);
      throw Error("REVIEW_ROLLBACK");
    },{timeout:30000}),/REVIEW_ROLLBACK/);
    const {mutateReportInTransaction:prepareLineups}=await import("../../src/features/match-reports/server/service");
    for(const absent of ["HOME","AWAY","BOTH"] as const) {
      await assert.rejects(getPrisma().$transaction(async tx=>{
        const absence={...command(0),kind:"record-no-show" as const,draft:{lineups:[],captains:{},events:[],score:{home:null,away:null},
          remarks:"",incidents:"",signatures:{},noShow:{absent,notes:"Registro sintético del árbitro"}}};
        const actor=absent==="AWAY"?actors.arbitro:actors.capturista;
        const ack=await prepareLineups(tx,actor,absence);
        assert.equal(ack.status,"DRAFT");
        assert.equal(ack.matchVersion,page.match.version+1);
        assert.deepEqual(await prepareLineups(tx,actor,absence),ack);
        const stored=await tx.match_reports.findUniqueOrThrow({where:{id:ack.reportId},select:{draft_data:true}});
        assert.equal((stored.draft_data as {draft:{noShow:{absent:string}}}).draft.noShow.absent,absent);
        const presentation=(stored.draft_data as {presentation:{report:{noShow:{absent:string}};match:{status:{captureAllowed:boolean}}}}).presentation;
        assert.equal(presentation.report.noShow.absent,absent);
        assert.equal(presentation.match.status.captureAllowed,false);
        assert.equal(await tx.match_results.count({where:{match_id:match}}),0);
        assert.equal(await tx.match_status_history.count({where:{id:absence.operationId}}),1);
        assert.equal((await tx.matches.findUniqueOrThrow({where:{id:match},select:{match_statuses:{select:{code:true}}}})).match_statuses.code,"NO_SHOW");
        if(absent==="BOTH") {
          const {rescheduleAbsentMatchInTransaction}=await import("../../src/features/matches/server/reschedule");
          const original=await tx.matches.findUniqueOrThrow({where:{id:match},select:{venue_id:true}});
          const move={matchId:match,operationId:randomUUID(),expectedVersion:ack.matchVersion,venueId:original.venue_id!,
            startsAtLocal:"2026-12-05T12:00",reason:"Ambos equipos no se presentaron"};
          await assert.rejects(rescheduleAbsentMatchInTransaction(tx,actors.capturistaAjeno,move),{code:"FORBIDDEN"});
          await assert.rejects(rescheduleAbsentMatchInTransaction(tx,actors.programador,{...move,expectedVersion:999}),/STALE_MATCH/);
          await assert.rejects(rescheduleAbsentMatchInTransaction(tx,actors.programador,move),/REFEREE_REASSIGN_REQUIRED/);
          const {mutateRefereeingInTransaction}=await import("../../src/features/referees/server/service");
          const currentAssignment=await tx.referee_assignments.findUniqueOrThrow({where:{id:assignment},select:{version:true}});
          const revoke={kind:"revoke",leagueId:league,seasonId:season,operationKey:randomUUID(),reason:"Reprogramación por ausencia de ambos equipos",assignmentId:assignment,expectedVersion:currentAssignment.version,expectedMatchVersion:ack.matchVersion};
          await assert.rejects(mutateRefereeingInTransaction(tx,actors.capturistaAjeno,revoke));
          await mutateRefereeingInTransaction(tx,actors.comision,revoke);
          await assert.rejects(rescheduleAbsentMatchInTransaction(tx,actors.programador,{...move,venueId:randomUUID()}),/VENUE_NOT_AVAILABLE/);
          const moved=await rescheduleAbsentMatchInTransaction(tx,actors.programador,move);
          assert.equal(moved.appliedVersion,ack.matchVersion+1);
          assert.equal((await rescheduleAbsentMatchInTransaction(tx,actors.programador,move)).replayed,true);
          const updated=await tx.matches.findUniqueOrThrow({where:{id:match},select:{starts_at:true,match_statuses:{select:{code:true}}}});
          assert.equal(updated.match_statuses.code,"RESCHEDULED");
          assert.equal(updated.starts_at?.toISOString(),"2026-12-05T18:00:00.000Z");
          const reset=await tx.match_reports.findUniqueOrThrow({where:{id:ack.reportId},select:{version:true,draft_data:true}});
          assert.equal(reset.version,ack.reportVersion+1);
          assert.equal((reset.draft_data as {draft:{noShow?:unknown}}).draft.noShow,undefined);
          assert.equal(await tx.match_status_history.count({where:{id:move.operationId}}),1);
          const evidence=await tx.match_report_syncs.findUniqueOrThrow({where:{client_id:absence.operationId}});
          assert.equal((evidence.private_payload as {command:{draft:{noShow:{absent:string}}}}).command.draft.noShow.absent,"BOTH");
          const log=await tx.audit_logs.findUniqueOrThrow({where:{id:move.operationId}});
          assert.equal((log.previous_data as {noShowReceiptId:string}).noShowReceiptId,evidence.id);
        }
        throw Error("NO_SHOW_TEST_ROLLBACK");
      },{timeout:30000}),/NO_SHOW_TEST_ROLLBACK/);
    }
    const unauthorized={...command(0),kind:"record-no-show" as const,draft:{lineups:[],captains:{},events:[],score:{home:null,away:null},
      remarks:"",incidents:"",signatures:{},noShow:{absent:"BOTH" as const,notes:"Ningún equipo se presentó"}}};
    await assert.rejects(mutateReport(actors.capturistaAjeno,unauthorized),{code:"FORBIDDEN"});
    await assert.rejects(mutateReport(actors.capturista,{...unauthorized,expectedMatchVersion:999}),/STALE_VERSION/);
    await assert.rejects(mutateReport(actors.capturista,{...unauthorized,kind:"save"}),/NO_SHOW_ACTION_REQUIRED/);
    await assert.rejects(mutateReport(actors.capturista,{...unauthorized,draft:{...unauthorized.draft,
      lineups:[{playerId:registrations[0],teamId:teams[0],selected:true,starter:true,matchJersey:17,periods:[]}]}}),/NO_SHOW_ABSENT_LINEUP/);
    // El registro de la ausencia ya se comprobó arriba con READ COMMITTED.
    // El cierre usa SERIALIZABLE para actualizar la clasificación atómicamente.
    const admin=new PrismaClient({adapter:new PrismaPg({connectionString:f.env.DATABASE_URL!})});
    try {
      const {confirmNoShowInTransaction}=await import("../../src/features/matches/server/confirm-no-show");
      for (const absent of ['HOME','AWAY'] as const) for (const playoff of [false,true]) {
      await assert.rejects(admin.$transaction(async tx=>{
        await tx.$queryRaw`SELECT set_config('app.user_id',${actors.comision},true),set_config('app.reason','Prueba de cierre por incomparecencia',true)`;
        const rules=await tx.$queryRaw<{id:string}[]>`INSERT INTO sports_management.competition_rules(season_id,version_number) SELECT ${season}::uuid,coalesce(max(version_number),0)+1 FROM sports_management.competition_rules WHERE season_id=${season}::uuid RETURNING id`;
        const rule=rules[0].id;
        for(const [key,value] of Object.entries({points:{win:3,draw:1,loss:0},tieBreakers:['GOAL_DIFFERENCE','GOALS_FOR']}))
          await tx.$executeRaw`INSERT INTO sports_management.competition_rule_parameters(competition_rule_id,parameter_key,parameter_value,validated_by,requires_validation) VALUES(${rule}::uuid,${key},${JSON.stringify(value)}::jsonb,${actors.comision}::uuid,false)`;
        if(playoff) {
          const calendar={playoff:{regularDeadline:'2026-12-01',format:{quarterfinals:'SINGLE',semifinals:'SINGLE',final:'SINGLE'},preliminaryTiebreaker:'PENALTIES'}};
          await tx.$executeRaw`INSERT INTO sports_management.competition_rule_parameters(competition_rule_id,parameter_key,parameter_value,validated_by,requires_validation) VALUES(${rule}::uuid,'calendar',${JSON.stringify(calendar)}::jsonb,${actors.comision}::uuid,false)`;
        }
        await tx.$executeRaw`UPDATE sports_management.competition_rules SET status='APPROVED',approved_by=${actors.comision}::uuid,approved_at=now() WHERE id=${rule}::uuid`;
        await tx.$executeRaw`UPDATE sports_management.season_categories SET competition_rule_id=${rule}::uuid WHERE id=${sc}::uuid`;
        const noShow=await tx.match_statuses.findUniqueOrThrow({where:{code:'NO_SHOW'}});
        const updated=await tx.matches.update({where:{id:match},data:{status_id:noShow.id,version:{increment:1}}});
        const draft={...unauthorized.draft,noShow:{absent,notes:"Equipo ausente en prueba"}};
        const recorded=await tx.match_reports.create({data:{match_id:match,client_id:randomUUID(),captured_by:actors.capturista,source:'MOBILE',draft_data:{draft}}});
        let nextBracket:string|undefined, sourceBracket:string|undefined;
        if(playoff) {
          const qualifiers=[...teams.slice(0,2),...Array.from({length:6},()=>randomUUID())].map((teamId,i)=>({teamId,rank:i+1}));
          const stage=await tx.competition_stages.create({data:{season_id:season,season_category_id:sc,competition_rule_id:rule,name:'Liguilla incomparecencia sintética',sort_order:987,format:{kind:'PLAYOFF_8',qualifiers}}});
          const next=await tx.brackets.create({data:{stage_id:stage.id,season_id:season,number:5}});nextBracket=next.id;
          const bracket=await tx.brackets.create({data:{stage_id:stage.id,season_id:season,number:1,team_a_id:teams[0],team_b_id:teams[1],next_bracket_id:next.id,next_slot:1}});sourceBracket=bracket.id;
          await tx.matches.update({where:{id:match},data:{stage_id:stage.id}});
          await tx.bracket_matches.create({data:{bracket_id:bracket.id,match_id:match,leg_number:1}});
        }
        const beforeStandings=await tx.standing_versions.count({where:{group_id:group}});
        const input={matchId:match,reportId:recorded.id,operationId:randomUUID(),expectedMatchVersion:updated.version,expectedReportVersion:recorded.version};
        // From here the real closure runs under the same restricted DB role as Preview.
        await tx.$executeRawUnsafe('SET LOCAL ROLE gestor_ligas_preview');
        let cases=0;
        const effects={async openIncidentCases(){cases++;}};
        await assert.rejects(confirmNoShowInTransaction(tx,actors.capturista,input,effects),{code:"FORBIDDEN"});
        const confirmed=await confirmNoShowInTransaction(tx,actors.arbitro,input,effects);
        assert.equal(confirmed.replayed,false);
        assert.equal((await confirmNoShowInTransaction(tx,actors.arbitro,input,effects)).replayed,true);
        assert.equal(cases,1);
        const official=await tx.match_results.findUniqueOrThrow({where:{match_id:match},select:{source:true,offending_team_id:true,home_score:true,away_score:true}});
        assert.equal(official.source,"DEFAULT");assert.equal(official.offending_team_id,teams[absent==='HOME'?0:1]);
        assert.equal(official.home_score,absent==='HOME'?0:1);assert.equal(official.away_score,absent==='HOME'?1:0);
        assert.equal((await tx.match_reports.findUniqueOrThrow({where:{id:recorded.id},select:{status:true}})).status,"CONFIRMED");
        assert.equal((await tx.matches.findUniqueOrThrow({where:{id:match},select:{match_statuses:{select:{code:true}}}})).match_statuses.code,"FINISHED");
        if(playoff) {
          const winner=teams[absent==='HOME'?1:0];
          assert.equal((await tx.brackets.findUniqueOrThrow({where:{id:sourceBracket!},select:{winner_id:true}})).winner_id,winner);
          assert.equal((await tx.brackets.findUniqueOrThrow({where:{id:nextBracket!},select:{team_a_id:true}})).team_a_id,winner);
          assert.equal(await tx.standing_versions.count({where:{group_id:group}}),beforeStandings);
        } else {
          const standing=await tx.$queryRaw<{season_team_id:string;points:number;score_for:number}[]>`SELECT e.season_team_id,e.points::int AS points,e.score_for FROM sports_management.standing_entries e JOIN sports_management.standing_versions v ON v.id=e.standing_version_id WHERE v.group_id=${group}::uuid`;
          assert.ok(standing.some(row=>row.season_team_id===teams[absent==='HOME'?0:1]&&row.points===0&&row.score_for===0));
          assert.ok(standing.some(row=>row.season_team_id===teams[absent==='HOME'?1:0]&&row.points===3&&row.score_for===1));
        }
        throw Error("NO_SHOW_CONFIRM_ROLLBACK");
      },{timeout:30000,isolationLevel:'Serializable'}),/NO_SHOW_CONFIRM_ROLLBACK/);
      }
    } finally {await admin.$disconnect();}
    // Receptor disciplinario real, aislado dentro de una transacción revertida.
    const {openIncidentCases}=await import("../../src/features/match-reports/server/incident-cases");
    const casePrivileges=await getPrisma().$queryRaw<{can_insert:boolean}[]>`SELECT has_any_column_privilege(current_user,'sports_management.disciplinary_cases','INSERT') AS can_insert`;
    assert.equal(casePrivileges[0].can_insert,true,"El perfil limitado debe poder registrar expedientes de cédula");
    const caseAdmin=new PrismaClient({adapter:new PrismaPg({connectionString:f.env.DATABASE_URL!})});
    const caseEventIds=Array.from({length:4},()=>randomUUID());
    try {
      await assert.rejects(getPrisma().$transaction(async tx=>{
        await tx.$queryRaw`SELECT set_config('app.user_id',${actors.capturista},true),set_config('app.reason','Prueba sintética de expedientes',true)`;
        const report=await tx.match_reports.create({data:{match_id:match,client_id:randomUUID(),captured_by:actors.capturista,source:"MOBILE"},select:{id:true}});
        const sport=await tx.seasons.findUniqueOrThrow({where:{id:season},select:{sport_id:true}});
        const types=await tx.event_types.findMany({where:{sport_id:sport.sport_id,code:{in:["CAUTION","SENDING_OFF","SERIOUS_INCIDENT"]}},select:{id:true,code:true}});
        for(const [i,code] of ["CAUTION","CAUTION","SENDING_OFF","SERIOUS_INCIDENT"].entries()) {
          const type=types.find(item=>item.code===code);assert.ok(type);
          await tx.match_events.create({data:{id:caseEventIds[i],match_report_id:report.id,event_type_id:type.id,description:code==="SERIOUS_INCIDENT"?"Incidente sintético":""},select:{id:true}});
        }
        const context={actorId:actors.capturista,matchId:match,reportId:report.id,operationId:randomUUID(),expectedMatchVersion:1,homeScore:0,awayScore:0,eventIds:caseEventIds,dismissals:[{eventId:caseEventIds[1],playerId:registrations[0],teamId:teams[0],reason:"SECOND_CAUTION" as const},{eventId:caseEventIds[2],playerId:registrations[1],teamId:teams[1],reason:"DIRECT_RED" as const}]};
        await openIncidentCases(tx,context);await openIncidentCases(tx,context);
        const cases=await tx.disciplinary_cases.findMany({where:{event_id:{in:caseEventIds}},select:{event_id:true}});
        assert.deepEqual(new Set(cases.map(item=>item.event_id)),new Set(caseEventIds.slice(1)));
        assert.equal(cases.length,3);
        throw Error("INCIDENT_CASE_ROLLBACK");
      },{timeout:30000}),/INCIDENT_CASE_ROLLBACK/);
      assert.equal(await caseAdmin.disciplinary_cases.count({where:{event_id:{in:caseEventIds}}}),0);
    } finally {await caseAdmin.$disconnect();}
    const pre=command(0);pre.kind="lock-lineups";pre.draft.events=[];pre.draft.score={home:null,away:null};pre.draft.lineups.forEach(r=>r.periods=[]);
    await assert.rejects(getPrisma().$transaction(async tx=>{const ack=await prepareLineups(tx,actors.capturista,pre);assert.equal(ack.status,"DRAFT");const start={...pre,kind:"clock" as const,operationId:randomUUID(),expectedReportVersion:1,clockAction:{type:"start" as const,halfMinutes:45,breakMinutes:15}};const started=await prepareLineups(tx,actors.capturista,start);assert.equal(started.matchVersion,page.match.version+1);assert.deepEqual(await prepareLineups(tx,actors.capturista,start),started);assert.equal(await tx.match_status_history.count({where:{id:start.operationId}}),1);throw Error("PREMATCH_ROLLBACK");},{timeout:30000}),/PREMATCH_ROLLBACK/);
    // Regresión del PR #63: banca reservada a primera mitad, entrada real y salida al descanso.
    await assert.rejects(getPrisma().$transaction(async tx => {
      const own = structuredClone(pre); own.operationId = randomUUID();
      own.draft.lineups.find(r => r.playerId === registrations[3])!.participationHalf = 1;
      const sealed = await prepareLineups(tx, actors.capturista, own);
      let matchVersion = own.expectedMatchVersion;
      const next = (version: number): ReportCommand => ({ ...structuredClone(own), operationId: randomUUID(), expectedMatchVersion: matchVersion, expectedReportVersion: version });
      const start = next(sealed.reportVersion); start.kind = "clock";
      start.clockAction = { type: "start", halfMinutes: 45, breakMinutes: 15 };
      const started = await prepareLineups(tx, actors.capturista, start);
      matchVersion = started.matchVersion;
      // Tiempo sintético explícito del reloj; el test no espera 48 minutos reales.
      const clock = structuredClone(started.clock!);
      clock.phaseStartedAt = new Date(Date.now() - 48 * 60_000).toISOString();
      clock.boundaries!.firstStartedAt = clock.phaseStartedAt;
      await tx.match_reports.update({ where: { id: started.reportId }, data: { draft_data: { formatVersion: 1, draft: own.draft, clock } }, select: { id: true } });
      const entered = next(started.reportVersion); entered.kind = "save";
      entered.draft.events = [{ id: randomUUID(), typeCode: "SUBSTITUTION", teamId: teams[0],
        playerId: registrations[3], outgoingPlayerId: registrations[0], replacementCaptainId: registrations[3],
        periodNumber: 1, periodMinute: 20, minute: 20, second: 0, description: "Entrada desde banca en primera mitad" }];
      const savedEntry = await prepareLineups(tx, actors.capturista, entered);
      const period = () => tx.player_period_participations.findFirstOrThrow({ where: {
        lineups: { match_report_id: started.reportId, registration_id: registrations[3] }, period_number: 1 },
        select: { entry_minute: true, exit_minute: true } });
      assert.deepEqual(await period(), { entry_minute: 20, exit_minute: null });
      const end = { ...structuredClone(entered), kind: "clock" as const, operationId: randomUUID(), expectedReportVersion: savedEntry.reportVersion,
        clockAction: { type: "end-half" as const } };
      const rest = await prepareLineups(tx, actors.capturista, end);
      assert.equal(rest.clock?.phase, "BREAK");
      assert.deepEqual(await period(), { entry_minute: 20, exit_minute: 48 });
      assert.deepEqual(await prepareLineups(tx, actors.capturista, end), rest, "Reintento idempotente");
      // Nueva lectura del borrador persistido y nuevo guardado durante el descanso.
      const reopened = await tx.match_reports.findUniqueOrThrow({ where: { id: rest.reportId }, select: { draft_data: true } });
      const stored = reopened.draft_data as unknown as { draft: ReportDraft };
      const again = { ...next(rest.reportVersion), kind: "save" as const, draft: stored.draft };
      await prepareLineups(tx, actors.capturista, again);
      assert.deepEqual(await period(), { entry_minute: 20, exit_minute: 48 });
      assert.equal(await tx.player_period_participations.count({ where: { lineups: {
        match_report_id: rest.reportId, registration_id: registrations[3] }, period_number: 2 } }), 0);
      throw Error("SUBSTITUTE_HALF_ROLLBACK");
    }, { timeout: 30000 }), /SUBSTITUTE_HALF_ROLLBACK/);
    console.log("PDGLD-16 suplente: entrada 20, salida real 48, guardado y relectura, sin segundo periodo; replay: OK");
    // Cédula actual + reserva del día siguiente. Ninguna marca futura inventada.
    // El reloj usa la hora real del CI: la reserva debe quedar después de él,
    // aunque el partido base tenga una fecha sintética fija.
    await db.query("INSERT INTO sports_management.venue_availability(venue_id,starts_at,ends_at,type) SELECT venue_id,starts_at + (date_trunc('day',now()) - date_trunc('day',starts_at)) + interval '1 day',ends_at + (date_trunc('day',now()) - date_trunc('day',starts_at)) + interval '1 day','AVAILABLE' FROM sports_management.venue_availability WHERE venue_id=(SELECT venue_id FROM sports_management.matches WHERE id=$1)",[match]);
    const futureMatch=await scalar("INSERT INTO sports_management.matches(season_id,group_id,matchday_id,number,home_team_id,away_team_id,venue_id,starts_at,ends_at,reserved_until,status_id) SELECT season_id,group_id,matchday_id,'FUTURE-16',home_team_id,away_team_id,venue_id,starts_at + (date_trunc('day',now()) - date_trunc('day',starts_at)) + interval '1 day',ends_at + (date_trunc('day',now()) - date_trunc('day',starts_at)) + interval '1 day',reserved_until + (date_trunc('day',now()) - date_trunc('day',starts_at)) + interval '1 day',sports_management.get_match_status_id('CONFIRMED') FROM sports_management.matches WHERE id=$1 RETURNING id",[match]);
    const freshPrematch=(reserveFirstHalf=false)=>{const value=command(0);value.kind="lock-lineups";value.draft.events=[];
      value.draft.score={home:null,away:null};value.draft.lineups.forEach(row=>{row.periods=[];delete row.participationHalf;});
      if(reserveFirstHalf)value.draft.lineups[0].participationHalf=1;
      return value;};
    await assert.rejects(getPrisma().$transaction(async tx=>{
      const future=await tx.matches.findUniqueOrThrow({where:{id:futureMatch},select:{id:true,version:true}});
      const reserve={...freshPrematch(),kind:"save" as const,operationId:randomUUID(),matchId:future.id,expectedMatchVersion:future.version};
      const reserved=await prepareLineups(tx,actors.capturista,reserve);
      const own=freshPrematch(true);
      const sealed=await prepareLineups(tx,actors.capturista,own);
      const start={...freshPrematch(true),kind:"clock" as const,operationId:randomUUID(),expectedReportVersion:sealed.reportVersion,clockAction:{type:"start" as const,halfMinutes:40,breakMinutes:10}};
      const started=await prepareLineups(tx,actors.capturista,start);
      assert.equal(started.clock?.phase,"FIRST_HALF");assert.ok(started.clock?.boundaries?.firstStartedAt);
      assert.equal(started.clock?.boundaries?.firstEndedAt,undefined);
      assert.deepEqual(await prepareLineups(tx,actors.capturista,start),started);
      // La participación empieza después de que el servidor registra la marca del reloj.
      const participating={...freshPrematch(true),kind:"save" as const,operationId:randomUUID(),
        expectedMatchVersion:started.matchVersion,expectedReportVersion:started.reportVersion};
      await prepareLineups(tx,actors.capturista,participating);
      assert.equal((await tx.matches.findUniqueOrThrow({where:{id:match},select:{match_statuses:{select:{code:true}}}})).match_statuses.code,"IN_PROGRESS");
      const reopened=await tx.match_reports.findUniqueOrThrow({where:{id:started.reportId},select:{draft_data:true}});
      assert.equal((reopened.draft_data as {clock:{phase:string}}).clock.phase,"FIRST_HALF");
      assert.equal(await tx.player_period_participations.count({where:{lineups:{match_report_id:started.reportId},period_number:1,entry_minute:0,exit_minute:null}}),1);
      const pending=await tx.match_reports.findUniqueOrThrow({where:{id:reserved.reportId},select:{draft_data:true}});
      assert.equal((pending.draft_data as {clock?:unknown}).clock,undefined);
      assert.equal(await tx.lineups.count({where:{match_report_id:reserved.reportId}}),reserve.draft.lineups.length);
      assert.equal(await tx.player_period_participations.count({where:{lineups:{match_report_id:reserved.reportId}}}),0);
      throw Error("FUTURE_RESERVATION_ROLLBACK");
    },{timeout:30000}),/FUTURE_RESERVATION_ROLLBACK/);
    console.log("PDGLD-16 cédula real: reserva futura sin juego permite sellar e iniciar el partido actual; reloj y periodos persisten; replay: OK");
    await db.query("UPDATE sports_management.matches SET status_id=sports_management.get_match_status_id('IN_PROGRESS') WHERE id=$1",[match]);
    const invalidPosition=command(0);invalidPosition.draft.tactics![teams[0]].slots[0].playerId=registrations[1];
    await assert.rejects(mutateReport(actors.capturista,invalidPosition),/TACTICS_LINEUP_MISMATCH/);
    const invalidChange=command(0);invalidChange.kind="lock-lineups";invalidChange.draft.events[1].outgoingPlayerId=registrations[3];
    await assert.rejects(mutateReport(actors.capturista,invalidChange),/INVALID_SUBSTITUTION_ORDER/);
    const unsealed=command(0);await assert.rejects(mutateReport(actors.capturista,unsealed),/LINEUPS_NOT_LOCKED/);
    const first=command(0);first.kind="lock-lineups";const receipt=await mutateReport(actors.capturista,first);
    assert.equal(receipt.reportVersion,1);
    assert.ok(receipt.lineupsLock);
    assert.equal((await db.query("SELECT second FROM sports_management.match_events WHERE match_report_id=$1 AND minute=8",[receipt.reportId])).rows[0].second,12);
    const invalidSecond=command(1);invalidSecond.draft.events[2].second=60;await assert.rejects(mutateReport(actors.capturista,invalidSecond),/INVALID_PAYLOAD/);
    await assert.rejects(getPrisma().$transaction(async tx=>{
      const extra=command(1);extra.draft.events.push({id:randomUUID(),typeCode:'ASSIST',teamId:teams[0],playerId:registrations[0],outgoingPlayerId:null,minute:null,periodNumber:null,description:'Asistencia sintética'},{id:randomUUID(),typeCode:'OWN_GOAL',teamId:teams[0],playerId:registrations[0],outgoingPlayerId:null,minute:5,second:12,periodNumber:1,description:'Autogol sintético'});extra.draft.score.away=1;
      const ack=await prepareLineups(tx,actors.capturista,extra);assert.equal(ack.reportVersion,2);
      assert.equal(await tx.match_events.count({where:{match_report_id:receipt.reportId,event_types:{code:{in:['ASSIST','OWN_GOAL']}}}}),2);
      throw Error('ASSIST_TEST_ROLLBACK');
    },{timeout:30000}),/ASSIST_TEST_ROLLBACK/);
    for(const minute of [-1,1.5]){const invalid=command(1);invalid.draft.events[0].minute=minute;await assert.rejects(mutateReport(actors.capturista,invalid),/INVALID_PAYLOAD/);}
    const reentry=command(1);reentry.draft.events.push({id:randomUUID(),typeCode:"SUBSTITUTION",teamId:teams[0],playerId:registrations[0],outgoingPlayerId:registrations[3],periodNumber:1,minute:20,description:"Reingreso no permitido"});await assert.rejects(mutateReport(actors.capturista,reentry),/INVALID_SUBSTITUTION_ORDER/);
    const frozen=command(1);frozen.draft.lineups[0].matchJersey=88;await assert.rejects(mutateReport(actors.capturista,frozen),/LINEUPS_LOCKED/);
    const {mutateReportInTransaction:clockMutation}=await import("../../src/features/match-reports/server/service");
    await assert.rejects(getPrisma().$transaction(async tx=>{
      const live={...command(1),kind:"clock" as const,occurredAt:new Date(Date.now()-8*86400000).toISOString(),clockAction:{type:"start" as const,halfMinutes:45,breakMinutes:15}};
      const before=Date.now();
      const started=await clockMutation(tx,actors.capturista,live,"live");
      assert.equal(started.clock?.boundarySources?.firstStartedAt,"server");
      assert.ok(Date.parse(started.clock!.phaseStartedAt)>=before);
      assert.ok(Date.parse(started.clock!.phaseStartedAt)<=Date.now());
      assert.deepEqual(await clockMutation(tx,actors.capturista,live,"sync"),started,"El acuse perdido conserva la marca del primer commit");
      throw Error("LIVE_CLOCK_TEST_ROLLBACK");
    },{timeout:30000}),/LIVE_CLOCK_TEST_ROLLBACK/);
    await assert.rejects(getPrisma().$transaction(async tx=>{
      const clockStart={...command(1),kind:"clock" as const,occurredAt:new Date(Date.now()-120000).toISOString(),clockAction:{type:"start" as const,halfMinutes:45,breakMinutes:15}};
      await assert.rejects(clockMutation(tx,actors.capturista,{...clockStart,occurredAt:undefined},"sync"),/CLOCK_TIME_CONFLICT/);
      await assert.rejects(clockMutation(tx,actors.capturista,{...clockStart,occurredAt:new Date(Date.now()+120000).toISOString()}),/CLOCK_TIME_CONFLICT/);
      await assert.rejects(clockMutation(tx,actors.capturista,{...clockStart,occurredAt:new Date(Date.now()-8*86400000).toISOString()}),/CLOCK_TIME_CONFLICT/);
      const started=await clockMutation(tx,actors.capturista,clockStart);assert.equal(started.clock?.phase,"FIRST_HALF");
      assert.equal(started.clock?.phaseStartedAt,clockStart.occurredAt);
      assert.equal(started.clock?.boundarySources?.firstStartedAt,"device");
      assert.equal(started.clock?.boundaries?.firstStartedAt,clockStart.occurredAt,"La validación por mitades conserva el inicio capturado sin red");
      assert.deepEqual(await clockMutation(tx,actors.capturista,clockStart),started);
      const extra=await clockMutation(tx,actors.capturista,{...command(2),kind:"clock",clockAction:{type:"add-time",minutes:3}});assert.equal(extra.clock?.extraMinutes,3);
      const rest=await clockMutation(tx,actors.capturista,{...command(3),kind:"clock",clockAction:{type:"end-half"}});assert.equal(rest.clock?.phase,"BREAK");
      assert.equal(rest.clock?.boundarySources?.firstEndedAt,"server");
      assert.equal(rest.clock?.boundarySources?.firstStartedAt,"device");
      const blockedGoal=command(4);blockedGoal.draft.events[0].description="No se permite modificar goles durante el descanso";
      await assert.rejects(clockMutation(tx,actors.capturista,blockedGoal),/BREAK_SUBSTITUTIONS_ONLY/);
      const breakChange=command(4);Object.assign(breakChange.draft.events[1],{periodNumber:2,minute:45,second:0,periodMinute:0});
      const wrongTime=structuredClone(breakChange);wrongTime.draft.events[1].second=1;
      await assert.rejects(clockMutation(tx,actors.capturista,wrongTime),/BREAK_SUBSTITUTION_TIME/);
      const changed=await clockMutation(tx,actors.capturista,breakChange);assert.equal(changed.reportVersion,5);
      assert.deepEqual(await clockMutation(tx,actors.capturista,breakChange),changed);
      const savedChange=await tx.match_events.findUniqueOrThrow({where:{id:breakChange.draft.events[1].id},select:{minute:true,second:true,period_number:true}});
      assert.deepEqual(savedChange,{minute:45,second:0,period_number:2});
      assert.equal((await tx.player_period_participations.findFirstOrThrow({where:{lineups:{match_report_id:receipt.reportId,registration_id:registrations[3]},period_number:2},select:{entry_minute:true}})).entry_minute,0);
      const afterChange=(version:number)=>({...command(version),draft:structuredClone(breakChange.draft)});
      await clockMutation(tx,actors.capturista,{...afterChange(5),kind:"clock",clockAction:{type:"set-break",minutes:20}});
      const second=await clockMutation(tx,actors.capturista,{...afterChange(6),kind:"clock",clockAction:{type:"start-second"}});assert.equal(second.clock?.phase,"SECOND_HALF");
      const ended=await clockMutation(tx,actors.capturista,{...afterChange(7),kind:"clock",clockAction:{type:"end-half"}});assert.equal(ended.clock?.phase,"ENDED");
      throw Error("CLOCK_TEST_ROLLBACK");
    },{timeout:30000}),/CLOCK_TEST_ROLLBACK/);

    // Prórroga de liguilla a través del servicio real de cédula, con RLS activo.
    // La preparación de la llave y el reglamento se revierte al terminar el caso.
    const calendarRow=(await db.query("SELECT parameter_value FROM sports_management.competition_rule_parameters WHERE competition_rule_id=$1 AND parameter_key='calendar'",[rule])).rows[0];
    const playoffCalendar={...calendarRow.parameter_value,playoff:{regularDeadline:'2026-12-04',dates:['2026-12-05','2026-12-06','2026-12-07'],format:{quarterfinals:'SINGLE',semifinals:'SINGLE',final:'SINGLE'},preliminaryTiebreaker:'EXTRA_TIME_PENALTIES'}};
    const extraRule=await scalar('INSERT INTO sports_management.competition_rules(season_id,version_number) SELECT $1,coalesce(max(version_number),0)+1 FROM sports_management.competition_rules WHERE season_id=$1 RETURNING id',[season]);
    await db.query("INSERT INTO sports_management.competition_rule_parameters(competition_rule_id,parameter_key,parameter_value,validated_by,requires_validation) VALUES($1,'calendar',$2,$3,false)",[extraRule,JSON.stringify(playoffCalendar),actors.comision]);
    await db.query("UPDATE sports_management.competition_rules SET status='APPROVED',approved_by=$2,approved_at=now() WHERE id=$1",[extraRule,actors.comision]);
    const extraStage=await scalar("INSERT INTO sports_management.competition_stages(season_id,season_category_id,competition_rule_id,name,sort_order,format) VALUES($1,$2,$3,'Liguilla de reloj',99,$4) RETURNING id",[season,sc,extraRule,JSON.stringify({kind:'PLAYOFF_8',thirdPlace:true})]);
    const extraBracket=await scalar('INSERT INTO sports_management.brackets(stage_id,season_id,number,team_a_id,team_b_id) VALUES($1,$2,7,$3,$4) RETURNING id',[extraStage,season,teams[0],teams[1]]);
    await db.query('INSERT INTO sports_management.bracket_matches(bracket_id,match_id,leg_number) VALUES($1,$2,1)',[extraBracket,match]);
    await db.query('UPDATE sports_management.matches SET stage_id=$2 WHERE id=$1',[match,extraStage]);
    try {
      await assert.rejects(getPrisma().$transaction(async tx=>{
        const tieDraft=structuredClone(draft);
        tieDraft.events.push({id:randomUUID(),typeCode:'OWN_GOAL',teamId:teams[0],playerId:registrations[0],outgoingPlayerId:null,periodNumber:1,minute:5,description:'Autogol para empatar la final'});
        tieDraft.score.away=1;
        const saved=await clockMutation(tx,actors.capturista,{...command(1),draft:tieDraft});
        let reportVersion=saved.reportVersion, matchVersion=saved.matchVersion;
        const now=Date.now();
        const clockAction=async(action:ReportCommand['clockAction'],minutesAgo:number)=>{
          const ack=await clockMutation(tx,actors.capturista,{...command(reportVersion),kind:'clock',draft:tieDraft,expectedMatchVersion:matchVersion,clockAction:action,operationId:randomUUID()},'live',now-minutesAgo*60000);
          reportVersion=ack.reportVersion;matchVersion=ack.matchVersion;return ack;
        };
        await clockAction({type:'start',halfMinutes:45,breakMinutes:15},90);
        await clockAction({type:'end-half'},85);
        await clockAction({type:'start-second'},84);
        const regular=await clockAction({type:'end-half'},83);
        assert.equal(regular.clock?.phase,'ENDED');
        assert.equal(regular.extraTimeRequired,true);
        await assert.rejects(clockMutation(tx,actors.capturista,{...command(reportVersion),kind:'confirm',draft:tieDraft,expectedMatchVersion:matchVersion}),/PLAYOFF_EXTRA_TIME_REQUIRED/);
        const extra=await clockAction({type:'start-extra'},40);
        assert.equal(extra.clock?.phase,'EXTRA_FIRST');
        await clockAction({type:'end-half'},25);
        await clockAction({type:'start-extra-second'},24);
        const finished=await clockAction({type:'end-half'},9);
        assert.equal(finished.clock?.phase,'EXTRA_ENDED');
        assert.equal(finished.clock?.boundarySources?.extraSecondEndedAt,'server');
        await assert.rejects(clockMutation(tx,actors.capturista,{...command(reportVersion),kind:'confirm',draft:tieDraft,expectedMatchVersion:matchVersion}),/INCOMPLETE_REPORT/);
        throw Error('PLAYOFF_EXTRA_CLOCK_ROLLBACK');
      },{timeout:60000}),/PLAYOFF_EXTRA_CLOCK_ROLLBACK/);
    } finally {
      await db.query('UPDATE sports_management.matches SET stage_id=NULL WHERE id=$1',[match]);
      await db.query('DELETE FROM sports_management.bracket_matches WHERE bracket_id=$1',[extraBracket]);
      await db.query('DELETE FROM sports_management.brackets WHERE id=$1',[extraBracket]);
      await db.query('DELETE FROM sports_management.competition_stages WHERE id=$1',[extraStage]);
    }
    console.log('Cédula de liguilla: empate regular bloquea confirmación; dos tiempos extra quedan registrados en PostgreSQL y RLS.');

    assert.equal((await getReportPage(actors.arbitro,match)).report.tactics![teams[0]].formation,"4-2-3-1");
    const times=(await db.query("SELECT l.registration_id,p.entry_minute,p.exit_minute FROM sports_management.lineups l JOIN sports_management.player_period_participations p ON p.lineup_id=l.id WHERE l.match_report_id=$1",[receipt.reportId])).rows;
    assert.equal(times.find(r=>r.registration_id===registrations[0]).exit_minute,12);
    assert.equal(times.find(r=>r.registration_id===registrations[3]).entry_minute,12);
    await db.query("UPDATE sports_management.club_affiliations SET uniform_kits=$2 WHERE club_id=$1 AND season_id=$3",[clubs[1],JSON.stringify({...defaultUniformKits,home:{...defaultUniformKits.home,primary:{r:200,g:12,b:30}}}),season]);
    assert.deepEqual((await getReportPage(actors.arbitro,match)).match.home.uniformKits?.home.primary,{r:200,g:12,b:30});
    assert.deepEqual((await getReportPage(actors.arbitro,match)).report.tactics![teams[0]].kit,defaultUniformKits.home);

    assert.deepEqual(await mutateReport(actors.capturista,first),receipt);
    assert.equal((await readReportOperation(actors.capturista,match,first.operationId)).status,"APPLIED");
    await assert.rejects(mutateReport(actors.capturista,{...first,draft:{...draft,remarks:"Otra intención"}}),/OPERATION_KEY_REUSED/);
    await assert.rejects(mutateReport(actors.capturista,command(0)),/STALE_VERSION/);
    await assert.rejects(mutateReport(actors.capturistaAjeno,command(1)));
    const blocked=command(1);blocked.draft.lineups.push({playerId:registrations[2],teamId:teams[0],selected:true,starter:false,matchJersey:99,periods:[]});
    await assert.rejects(mutateReport(actors.capturista,blocked),/PLAYER_NOT_ELIGIBLE/);
    const race=await Promise.allSettled([mutateReport(actors.capturista,command(1)),mutateReport(actors.arbitro,command(1))]);
    assert.equal(race.filter(r=>r.status==="fulfilled").length,1);
    assert.equal((await getReportPage(actors.capturista,match)).report.version,2);
    await db.query("UPDATE sports_management.player_registrations SET jersey_number=45 WHERE id=$1",[registrations[0]]);
    assert.equal((await getReportPage(actors.arbitro,match)).report.lineups.find(p=>p.playerId===registrations[0])!.matchJersey,17);
    const badScore=command(2);badScore.draft.score.home=2;
    await assert.rejects(mutateReport(actors.capturista,badScore),/SCORE_EVENTS_MISMATCH/);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM sports_management.match_events WHERE match_report_id=$1 AND minute IS NULL",[receipt.reportId])).rows[0].n,1);
    const storage=localSignatureStorage(directory);
    const png=await sharp({create:{width:600,height:200,channels:3,background:"white"}}).composite([{input:Buffer.from('<svg width="600" height="200"><path d="M10 100 Q100 10 400 150" fill="none" stroke="black" stroke-width="3"/></svg>')}]).png().toBuffer();
    const photoRegistration=registrations[0];
    const photoLeague=(await db.query("SELECT league_id FROM sports_management.seasons WHERE id=$1",[season])).rows[0].league_id;
    const photoKey=`player-documents/v1/${photoLeague}/${season}/${photoRegistration}/${randomUUID()}/${randomUUID()}`;
    const photoFile=await scalar("INSERT INTO sports_management.files(storage_key,original_name,mime_type,size_bytes,sha256,uploaded_by) VALUES($1,'foto-sintetica.png','image/png',$2,$3,$4) RETURNING id",[photoKey,png.length,createHash("sha256").update(png).digest("hex"),actors.capturista]);
    const photoDoc=await scalar("INSERT INTO sports_management.player_documents(registration_id,document_type_id,file_id,status) SELECT $1,id,$2,'VALIDATED' FROM sports_management.document_types WHERE code='PHOTO' RETURNING id",[photoRegistration,photoFile]);
    await db.query("INSERT INTO sports_management.audit_logs(user_id,action,table_name,entity_id,new_data,reason) VALUES($1,'PLAYER_DOCUMENT_CONFIRMED','player_documents',$2,$3,'Foto sintética; sin proveedor externo')",[actors.capturista,photoRegistration,JSON.stringify({documentId:photoDoc,fileId:photoFile,identityVersion:1,replacesDocumentId:null})]);
    const photoStorage={async read(key:string){assert.equal(key,photoKey);return png;}};
    assert.match((await getReportPage(actors.arbitro,match)).players.find(p=>p.id===photoRegistration)!.photoUrl!,/\/photo$/);
    assert.equal((await readMatchPlayerPhoto(actors.arbitro,match,photoRegistration,photoStorage)).bytes.length,png.length);
    assert.equal((await readMatchPlayerPhoto(actors.capturista,match,photoRegistration,photoStorage)).mimeType,"image/png");
    await assert.rejects(readMatchPlayerPhoto(actors.capturistaAjeno,match,photoRegistration,{async read(){throw Error("STORAGE_MUST_NOT_BE_CALLED");}}),e=>e instanceof Error&&!e.message.includes("STORAGE_MUST_NOT_BE_CALLED"));
    await assert.rejects(readMatchPlayerPhoto(actors.arbitro,match,registrations[1],photoStorage));
    await assert.rejects(readMatchPlayerPhoto(actors.arbitro,match,photoRegistration,{async read(){return new Uint8Array([1,2,3]);}}));
    await assert.rejects(readMatchPlayerPhoto(actors.arbitro,match,photoRegistration,{async read(){await db.query("UPDATE sports_management.player_documents SET status='REJECTED' WHERE id=$1",[photoDoc]);return png;}}));
    await db.query("UPDATE sports_management.player_documents SET status='VALIDATED' WHERE id=$1",[photoDoc]);
    for(let index=0;index<2;index++){
      const upload={operationId:randomUUID(),matchId:match,teamId:teams[index],captainId:registrations[index===0?3:1],expectedMatchVersion:page.match.version,expectedReportVersion:2,draft:structuredClone(draft),image:"data:image/png;base64,"+png.toString("base64")};
      if(index===0){
        await assert.rejects(uploadReportSignature(actors.capturista,upload,{...storage,async put(key,object){await storage.put(key,object);throw Error("LOST_STORAGE_ACK");}}),/LOST_STORAGE_ACK/);
        assert.equal((await db.query("SELECT count(*)::int AS n FROM sports_management.files WHERE original_name='firma-capitan.png'")).rows[0].n,0,"Subida externa sin enlace SQL; el objeto se conserva para reintentar");
      }
      const signature=await uploadReportSignature(actors.capturista,upload,storage);
      assert.deepEqual(await uploadReportSignature(actors.capturista,upload,storage),signature);
      draft.signatures[teams[index]]=signature.fileId;
    }
    const signed=command(2);signed.draft=structuredClone(draft);
    await mutateReport(actors.capturista,signed);
    assert.equal((await readReportSignature(actors.arbitro,match,draft.signatures[teams[0]]!,storage)).length,png.length);
    await assert.rejects(readReportSignature(actors.capturistaAjeno,match,draft.signatures[teams[0]]!,storage));
    const changed=command(3);changed.draft.remarks="Cambio tras firmar";
    await assert.rejects(mutateReport(actors.capturista,changed),/INVALID_SIGNATURE_REFERENCE/);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM sports_management.match_results WHERE match_id=$1",[match])).rows[0].n,0);
    assert.equal((await getReportPage(actors.arbitro,match)).report.version,3);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM sports_management.match_status_history WHERE match_id=$1",[match])).rows[0].n,0);
    await assert.rejects(mutateReport(actors.capturista,{...command(3),expectedMatchVersion:page.match.version+1}),/STALE_VERSION/);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM sports_management.role_permissions rp JOIN sports_management.permissions p ON p.id=rp.permission_id JOIN sports_management.roles r ON r.id=rp.role_id WHERE p.module='match-reports' AND p.action='APPROVE' AND r.code IN ('REFEREE','DATA_ENTRY')")).rows[0].n,0);
    // Una transacción abortada no deja cédula parcial ni un acuse APPLIED.
    const rollback=command(3);rollback.draft.signatures={};
    const {mutateReportInTransaction}=await import("../../src/features/match-reports/server/service");
    await assert.rejects(getPrisma().$transaction(async tx=>{await mutateReportInTransaction(tx,actors.capturista,rollback);throw Error("ROLLBACK_TEST");},{timeout:30000}),/ROLLBACK_TEST/);
    assert.equal((await readReportOperation(actors.capturista,match,rollback.operationId)).status,"UNKNOWN");
    const draftMatch=await scalar("INSERT INTO sports_management.matches(season_id,group_id,matchday_id,number,home_team_id,away_team_id) SELECT season_id,group_id,matchday_id,'DRAFT-147',home_team_id,away_team_id FROM sports_management.matches WHERE id=$1 RETURNING id",[match]);
    await assert.rejects(mutateReport(actors.capturista,{...command(0),matchId:draftMatch,expectedMatchVersion:1}),/MATCH_STATE_BLOCKED/);
    const finishedMatch=await scalar("INSERT INTO sports_management.matches(season_id,group_id,matchday_id,number,home_team_id,away_team_id,venue_id,starts_at,ends_at,reserved_until,status_id) SELECT season_id,group_id,matchday_id,'FINISHED-147',home_team_id,away_team_id,venue_id,starts_at+interval '2 hours',ends_at+interval '2 hours',reserved_until+interval '2 hours',sports_management.get_match_status_id('FINISHED') FROM sports_management.matches WHERE id=$1 RETURNING id",[match]);
    await assert.rejects(mutateReport(actors.capturista,{...command(0),matchId:finishedMatch,expectedMatchVersion:1}),/MATCH_STATE_BLOCKED/);
    await assert.rejects(getPrisma().$executeRaw`UPDATE sports_management.matches SET starts_at=starts_at WHERE id=${match}::uuid`);
    if(process.argv.includes("--http")) {
      const env={...f.env,NODE_ENV:"development" as const,DATABASE_URL:f.runtimeUrl,REPORT_SIGNATURE_LOCAL_DIRECTORY:directory};
      const base=f.env.NEXTAUTH_URL!;
      const realBrowser=process.argv.includes("--browser");
      if(realBrowser){
        const build=spawn(process.execPath,["node_modules/next/dist/bin/next","build"],{env:{...env,NODE_ENV:"production",NODE_OPTIONS:"--use-system-ca"},stdio:"inherit",windowsHide:true});
        assert.equal(await new Promise(resolve=>build.once("exit",resolve)),0);
      }
      app=spawn(process.execPath,["node_modules/next/dist/bin/next",realBrowser?"start":"dev","--hostname","127.0.0.1","--port",new URL(base).port],{env:{...env,NODE_ENV:realBrowser?"production":"development"},stdio:"inherit",windowsHide:true});
      let ready=false;
      for(let n=0;n<180;n++){if(app.exitCode!==null)throw Error("REPORT_APP_EXITED");try{const response=await fetch(base+"/api/auth/csrf",{signal:AbortSignal.timeout(2000)});if(response.ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,500));}
      if(!ready)throw Error("REPORT_APP_NOT_READY");
      const {verifyReportHttp}=await import("./match-reports-http");
      const noShowVenue=await scalar("INSERT INTO sports_management.venues(league_id,code,name,address,match_duration_minutes) VALUES($1,$2,'Cancha de incomparecencia','Sintético',120) RETURNING id",[league,randomUUID()]);
      await db.query("INSERT INTO sports_management.venue_availability(venue_id,starts_at,ends_at,type) VALUES($1,'2026-12-05T14:00Z','2026-12-05T22:00Z','AVAILABLE')",[noShowVenue]);
      const noShowTeams:string[]=[];
      for(const club of clubs.slice(1,3)) {
        const newTeam=await scalar("INSERT INTO sports_management.teams(club_id,reference_number,name) VALUES($1,$2,'Ausencia sintética') RETURNING id",[club,randomUUID()]);
        const enrollment=await scalar("INSERT INTO sports_management.season_teams(season_id,team_id,club_id,season_category_id) VALUES($1,$2,$3,$4) RETURNING id",[season,newTeam,club,sc]);
        await db.query("UPDATE sports_management.season_teams SET group_id=$2 WHERE id=$1",[enrollment,group]);noShowTeams.push(enrollment);
      }
      const noShowMatch=await scalar("INSERT INTO sports_management.matches(season_id,group_id,matchday_id,number,home_team_id,away_team_id,venue_id,starts_at,ends_at,reserved_until,status_id) SELECT season_id,group_id,matchday_id,'NO-SHOW-147',$2,$3,$4,starts_at,ends_at,reserved_until,sports_management.get_match_status_id('CONFIRMED') FROM sports_management.matches WHERE id=$1 RETURNING id",[match,...noShowTeams,noShowVenue]);
      const noShowCommand:ReportCommand={formatVersion:1,operationId:randomUUID(),matchId:noShowMatch,kind:"record-no-show",expectedMatchVersion:1,expectedReportVersion:0,
        draft:{lineups:[],captains:{},events:[],score:{home:null,away:null},remarks:"",incidents:"",signatures:{},noShow:{absent:"BOTH",notes:"Ambos equipos ausentes"}}};
      await verifyReportHttp(base,actors,command(3),draft.signatures[teams[0]]!,"data:image/png;base64,"+png.toString("base64"),noShowCommand);
      // Recorrido HTTP real para una ausencia individual, con árbitro asignado.
      const singleMatch=await scalar("INSERT INTO sports_management.matches(season_id,group_id,matchday_id,number,home_team_id,away_team_id,venue_id,starts_at,ends_at,reserved_until,status_id) SELECT season_id,group_id,matchday_id,'SINGLE-NO-SHOW',$2,$3,$4,starts_at+interval '2 hours',ends_at+interval '2 hours',reserved_until+interval '2 hours',sports_management.get_match_status_id('CONFIRMED') FROM sports_management.matches WHERE id=$1 RETURNING id",[match,...noShowTeams,noShowVenue]);
      const singleAssignment=await scalar("INSERT INTO sports_management.referee_assignments(match_id,referee_id,created_by) VALUES($1,$2,$3) RETURNING id",[singleMatch,referee,actors.comision]);
      await db.query("UPDATE sports_management.referee_assignments SET status='APPROVED',approved_by=$2,approved_at=now(),approved_identity_version=1 WHERE id=$1",[singleAssignment,actors.comision]);
      const {Browser}=await import('./auth.test.mjs');
      const singleClient=new Browser(base),singleReferee=new Browser(base);
      await singleClient.login('capturista@example.test','Arbitraje-Local-141!');
      await singleReferee.login('arbitro@example.test','Arbitraje-Local-141!');
      const singlePath=`/api/match-reports/${singleMatch}`;
      const headers={origin:base,'content-type':'application/json','X-Expected-Actor-Id':actors.capturista};
      const singleCommand={...noShowCommand,matchId:singleMatch,operationId:randomUUID(),draft:{...noShowCommand.draft,noShow:{absent:'HOME',notes:'El local no se presentó'}}};
      const singleResponse=await singleClient.request(singlePath,{method:'POST',headers,body:JSON.stringify(singleCommand)});
      assert.equal(singleResponse.status,200);const singleReceipt=await singleResponse.json();
      const view=await singleReferee.request(`/matches/${singleMatch}/report`);assert.equal(view.status,200);assert.match(await view.text(),/Confirmar resultado por incomparecencia/);
      const newRule=await scalar("INSERT INTO sports_management.competition_rules(season_id,version_number) SELECT $1,max(version_number)+1 FROM sports_management.competition_rules WHERE season_id=$1 RETURNING id",[season]);
      for(const [key,value] of Object.entries({points:{win:3,draw:1,loss:0},tieBreakers:['GOAL_DIFFERENCE','GOALS_FOR']})) await db.query('INSERT INTO sports_management.competition_rule_parameters(competition_rule_id,parameter_key,parameter_value,validated_by,requires_validation) VALUES($1,$2,$3,$4,false)',[newRule,key,JSON.stringify(value),actors.comision]);
      await db.query("UPDATE sports_management.competition_rules SET status='APPROVED',approved_by=$2,approved_at=now() WHERE id=$1",[newRule,actors.comision]);
      await db.query('UPDATE sports_management.season_categories SET competition_rule_id=$2 WHERE id=$1',[sc,newRule]);
      const close={matchId:singleMatch,reportId:singleReceipt.reportId,operationId:randomUUID(),expectedMatchVersion:singleReceipt.matchVersion,expectedReportVersion:singleReceipt.reportVersion};
      const endpoint=`${singlePath}/confirm-no-show`;
      assert.equal((await singleClient.request(endpoint,{method:'POST',headers,body:JSON.stringify(close)})).status,403);
      const refereeHeaders={...headers,'X-Expected-Actor-Id':actors.arbitro};
      const {launchChrome}=await import('../e2e/chrome-session.mjs');
      const browser=await launchChrome(base);
      try {
        for(const [name,value] of singleReferee.cookies) await browser.command('Network.setCookie',{name,value,url:base});
        await browser.command('Page.navigate',{url:`${base}/matches/${singleMatch}/report`});
        const waitFor=async (expression:string)=>{for(let n=0;n<200;n++){try { if(await browser.evaluate(expression)) return; }catch{} await new Promise(resolve=>setTimeout(resolve,150));}throw Error(`NO_SHOW_BROWSER_TIMEOUT: ${expression}`);};
        await waitFor("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Confirmar resultado por incomparecencia')");
        await waitFor("(()=>{if ([...document.querySelectorAll('button')].some(b=>b.getClientRects().length&&b.textContent.trim()==='Confirmar resultado')) return true; document.querySelectorAll('button').forEach(b=>{if(b.getClientRects().length&&b.textContent.trim()==='Confirmar resultado por incomparecencia')b.click()}); return false})()");
        await browser.evaluate("[...document.querySelectorAll('button')].find(b=>b.getClientRects().length&&b.textContent.trim()==='Confirmar resultado').click()");
        await waitFor("document.body.textContent.includes('Finalizado') && !document.body.textContent.includes('Incomparecencia pendiente de confirmación')");
      } finally {await browser.close();}
      const sync=(await db.query("SELECT client_id FROM sports_management.match_report_syncs WHERE match_report_id=$1 AND private_payload->'command'->>'kind'='confirm-no-show'",[singleReceipt.reportId])).rows[0];
      close.operationId=sync.client_id;
      const retry=await singleReferee.request(endpoint,{method:'POST',headers:refereeHeaders,body:JSON.stringify(close)});assert.equal(retry.status,200);assert.equal((await retry.json()).replayed,true);
      const final=await db.query('SELECT home_score,away_score,source FROM sports_management.match_results WHERE match_id=$1',[singleMatch]);assert.deepEqual(final.rows,[{home_score:0,away_score:1,source:'DEFAULT'}]);
      const finalView=await singleReferee.request(singlePath);assert.deepEqual((await finalView.json()).report.score,{home:0,away:1});
      const rows=await db.query('SELECT e.season_team_id,e.points::int AS points FROM sports_management.standing_entries e JOIN sports_management.standing_versions v ON v.id=e.standing_version_id WHERE v.group_id=$1 AND v.competition_rule_id=$2',[group,newRule]);
      assert.equal(rows.rows.find(row=>row.season_team_id===noShowTeams[1])?.points,3);
      const normalPage=await getReportPage(actors.capturista,match);
      const {prepareReportAttempt}=await import('../../src/features/match-reports/report-client');
      const reconstructed=prepareReportAttempt(normalPage,{id:randomUUID(),kind:'confirm',expectedReportVersion:normalPage.report.version,expectedMatchVersion:normalPage.match.version,snapshot:normalPage.report}).command.draft;
      const original=(await db.query('SELECT draft_data FROM sports_management.match_reports WHERE match_id=$1',[match])).rows[0].draft_data.draft;
      for(const key of Object.keys(original)) assert.deepEqual(reconstructed[key as keyof typeof reconstructed],original[key],`La reapertura cambió el campo ${key}`);
      // La versión pública ya aprobada permite cronología provisional, pero oculta la cancha.
      // La app usa gestor_ligas_preview con RLS para guardar y confirmar esta cédula.
      const scheduleSource={matchVersion:normalPage.match.version,proposalId:randomUUID(),proposalVersion:1};
      await db.query("SELECT set_config('app.user_id',$1,false),set_config('app.reason','Preparar programación pública de aceptación',false)",[actors.comision]);
      const initialSchedule=await scalar(`INSERT INTO sports_management.publications
        (league_id,season_id,match_id,type,status,public_data,source_ref,created_by,reviewed_by,published_by,published_at)
        VALUES($1,$2,$3,'SCHEDULE','PUBLISHED',$4::jsonb,$5::jsonb,$6,$7,$8,now()) RETURNING id`,
        [league,season,match,JSON.stringify({formatVersion:1,source:scheduleSource,policy:{venue:false,liveEvents:true},
          match:{id:match,category:'Categoría de prueba',round:'Jornada 1',home:'Local',away:'Visitante',date:null,venue:null,status:'Programado'}}),
          JSON.stringify(scheduleSource),actors.programador,actors.comision,actors.lector]);
      // Confirmación normal desde la misma interfaz, con cédula firmada y guardada.
      const normalBrowser=await launchChrome(base);
      try {
        for(const [name,value] of singleClient.cookies) await normalBrowser.command('Network.setCookie',{name,value,url:base});
        await normalBrowser.command('Page.navigate',{url:`${base}/matches/${match}/report?modo=en-linea`});
        const waitNormal=async (expression:string)=>{for(let n=0;n<150;n++){try{if(await normalBrowser.evaluate(expression))return;}catch{}await new Promise(resolve=>setTimeout(resolve,150));}const messages=await normalBrowser.evaluate("[...document.querySelectorAll('[role=status],[role=alert]')].map(e=>e.innerText).filter(Boolean).join(' | ')");throw Error(`NORMAL_CONFIRM_BROWSER_TIMEOUT: ${expression}; ${messages}`);};
        const clickUntil=async(label:string,next:string)=>waitNormal(`(()=>{if(${next})return true;const b=[...document.querySelectorAll('button')].find(x=>x.getClientRects().length&&!x.disabled&&(x.textContent.trim()===${JSON.stringify(label)}||x.getAttribute('aria-label')===${JSON.stringify(label)}));b?.click();return false})()`);
        await clickUntil('Capturar cédula',"Boolean(document.querySelector('nav[aria-label=\"Secciones de la cédula\"]'))");
        await clickUntil('Resumen',"Boolean([...document.querySelectorAll('button')].find(b=>b.getClientRects().length&&b.textContent.trim()==='Finalizar y enviar cédula'))");
        await normalBrowser.evaluate("[...document.querySelectorAll('button')].find(b=>b.getClientRects().length&&b.textContent.trim()==='Guardar borrador').click()");
        await waitNormal("document.body.textContent.includes('Guardado con acuse del servidor')");
        const liveRows=(await db.query("SELECT id,status,public_data FROM sports_management.publications WHERE match_id=$1 AND type='SCHEDULE' ORDER BY created_at DESC",[match])).rows;
        assert.equal(liveRows.find(row=>row.id===initialSchedule)?.status,'WITHDRAWN');
        assert.equal(liveRows.find(row=>row.status==='PUBLISHED')?.public_data.match.venue,null);
        assert.equal(liveRows.find(row=>row.status==='PUBLISHED')?.public_data.match.status,'En vivo · datos provisionales');
        await waitNormal("Boolean([...document.querySelectorAll('button')].find(b=>b.getClientRects().length&&!b.disabled&&b.textContent.trim()==='Finalizar y enviar cédula'))");
        await clickUntil('Finalizar y enviar cédula',"Boolean(document.querySelector('dialog[open] input[type=checkbox]'))");
        await normalBrowser.evaluate("document.querySelector('dialog[open] input[type=checkbox]').click()");
        await clickUntil('Sí, finalizar cédula',"Boolean(document.querySelector('[data-report-finished]')) && document.body.textContent.includes('Cédula finalizada')");
        // La constancia sustituye la captura; Consultar cédula abre la vista sin edición.
        await clickUntil('Consultar cédula',"document.body.textContent.includes('Consulta sin edición')");
      } finally {await normalBrowser.close();}
      const normalResult=await db.query("SELECT home_score,away_score,source FROM sports_management.match_results WHERE match_id=$1",[match]);
      assert.deepEqual(normalResult.rows,[{home_score:1,away_score:0,source:'MATCH_REPORT'}]);
      const officialRows=(await db.query("SELECT public_data FROM sports_management.publications WHERE match_id=$1 AND type='RESULTS' AND status='PUBLISHED'",[match])).rows;
      assert.equal(officialRows.length,1,'La confirmación publica exactamente un resultado autorizado');
      assert.equal(officialRows[0].public_data.match.venue,null,'La cancha sigue oculta tras confirmar');
      assert.equal((await getReportPage(actors.capturista,match)).report.status,'CONFIRMED');
      assert.equal((await db.query('SELECT count(*)::int AS n FROM sports_management.standing_entries e JOIN sports_management.standing_versions v ON v.id=e.standing_version_id WHERE v.group_id=$1 AND v.competition_rule_id=$2 AND e.season_team_id=$3 AND e.points=3',[group,newRule,teams[0]])).rows[0].n,1);
      assert.equal((await db.query("SELECT count(*)::int AS n FROM sports_management.match_results WHERE match_id=$1",[noShowMatch])).rows[0].n,0);
      await assert.rejects(db.query("UPDATE sports_management.match_report_syncs SET reason='alteración' WHERE client_id=$1",[noShowCommand.operationId]),/inmutable/);
      if(process.argv.includes("--browser")){
        const {verifyRealMatchReportBrowser}=await import("../e2e/match-reports-real.mjs");
        // El recorrido de captura tiene personas independientes del escenario
        // HTTP. Los cruces entre partidos se prueban en la suite de elegibilidad.
        await createSyntheticRoster(true);
        const browserMatch=await scalar("INSERT INTO sports_management.matches(season_id,group_id,matchday_id,number,home_team_id,away_team_id,venue_id,starts_at,ends_at,reserved_until,status_id) SELECT season_id,group_id,matchday_id,'BROWSER-149',home_team_id,away_team_id,venue_id,starts_at+interval '4 hours',ends_at+interval '4 hours',reserved_until+interval '4 hours',sports_management.get_match_status_id('CONFIRMED') FROM sports_management.matches WHERE id=$1 RETURNING id",[match]);
        await verifyRealMatchReportBrowser({base,match:browserMatch,postgres:process.argv.find(a=>a.startsWith('--postgres='))?.split('=')[1]??'15'});
      }
      if(app.pid&&process.platform==="win32")spawnSync("taskkill",["/PID",String(app.pid),"/T","/F"],{windowsHide:true,stdio:"ignore"});else app.kill();
      await new Promise<void>(resolve=>app!.exitCode!==null?resolve():app!.once("exit",()=>resolve()));app=undefined;
    }
    if(process.argv.includes("--standings-confirmation")) {
      const confirmationDraft = structuredClone(draft);
      confirmationDraft.events.push(
        {id:randomUUID(),typeCode:"CAUTION",teamId:teams[1],playerId:registrations[1],outgoingPlayerId:null,periodNumber:1,minute:6,description:"Amonestación sintética"},
        {id:randomUUID(),typeCode:"SENDING_OFF",teamId:teams[0],playerId:registrations[0],outgoingPlayerId:null,periodNumber:1,minute:20,description:"Incidente sintético de jugador ya sustituido"},
      );
      confirmationDraft.events.push({id:randomUUID(),typeCode:"SERIOUS_INCIDENT",teamId:teams[0],playerId:null,outgoingPlayerId:null,periodNumber:1,minute:25,description:"PDGLD-161: incidente grave sintético para verificar expediente y reenvío"});
      confirmationDraft.signatures = {};
      for(let index=0;index<2;index++) {
        const signature = await uploadReportSignature(actors.capturista,{operationId:randomUUID(),matchId:match,teamId:teams[index],captainId:registrations[index===0?3:1],expectedMatchVersion:page.match.version,expectedReportVersion:3,draft:structuredClone(confirmationDraft),image:"data:image/png;base64,"+png.toString("base64")},storage);
        confirmationDraft.signatures[teams[index]]=signature.fileId;
      }
      await mutateReport(actors.capturista,{...command(3),draft:structuredClone(confirmationDraft)});
      const { verifyStandingConfirmation } = await import("./standings-confirmation");
      await verifyStandingConfirmation({db,actors,rule:f.rule,group,season,teams,command:{...command(4),draft:confirmationDraft}});
    }
    if(!f.serve){
      await db.query("UPDATE sports_management.referee_assignments SET status='REVOKED' WHERE id=$1",[assignment]);
      assert.ok(!(await getCaptureMatches(actors.arbitro)).some(row=>row.id===match));
      assert.ok((await getCaptureMatches(actors.capturista)).some(row=>row.id===match));
      await assert.rejects(getReportPage(actors.arbitro,match));
      assert.ok(await getReportPage(actors.capturista,match),"DATA_ENTRY no utiliza la designación del árbitro");
      // El recorrido de Chrome ya reservó 20:00–22:00 para estos equipos y cancha.
      // La final ocupa el siguiente turno, con disponibilidad explícita.
      await db.query("INSERT INTO sports_management.venue_availability(venue_id,starts_at,ends_at,type) SELECT venue_id,starts_at+interval '6 hours',ends_at+interval '6 hours','AVAILABLE' FROM sports_management.matches WHERE id=$1",[match]);
      await db.query("INSERT INTO sports_management.referee_availability(referee_id,starts_at,ends_at,is_available) SELECT $2,starts_at+interval '6 hours',ends_at+interval '6 hours',true FROM sports_management.matches WHERE id=$1",[match,referee]);
      const finalMatch=await scalar("INSERT INTO sports_management.matches(season_id,group_id,matchday_id,number,home_team_id,away_team_id,venue_id,starts_at,ends_at,reserved_until,status_id) SELECT season_id,group_id,matchday_id,'FINAL-EXTRA-147',home_team_id,away_team_id,venue_id,starts_at+interval '6 hours',ends_at+interval '6 hours',reserved_until+interval '6 hours',sports_management.get_match_status_id('CONFIRMED') FROM sports_management.matches WHERE id=$1 RETURNING id",[match]);
      const finalCommand=(version:number):ReportCommand=>({...command(version),matchId:finalMatch});
      const finalAssignment=await scalar("INSERT INTO sports_management.referee_assignments(match_id,referee_id,created_by) VALUES($1,$2,$3) RETURNING id",[finalMatch,referee,actors.comision]);
      await db.query("UPDATE sports_management.referee_assignments SET status='APPROVED',approved_by=$2,approved_at=now(),approved_identity_version=1 WHERE id=$1",[finalAssignment,actors.comision]);
      // Captura y confirmación real usan transacciones distintas: READ COMMITTED
      // para reloj/participación y SERIALIZABLE para resultado, tabla y llave.
      const finalQualifiers=[...teams.slice(0,2),...Array.from({length:6},()=>randomUUID())].map((teamId,index)=>({teamId,rank:index+1}));
      const finalStage=await scalar("INSERT INTO sports_management.competition_stages(season_id,season_category_id,competition_rule_id,name,sort_order,format) VALUES($1,$2,$3,'Final con prórroga',100,$4) RETURNING id",[season,sc,extraRule,JSON.stringify({kind:'PLAYOFF_8',thirdPlace:true,qualifiers:finalQualifiers})]);
      const finalBracket=await scalar('INSERT INTO sports_management.brackets(stage_id,season_id,number,team_a_id,team_b_id) VALUES($1,$2,7,$3,$4) RETURNING id',[finalStage,season,teams[0],teams[1]]);
      await db.query('INSERT INTO sports_management.bracket_matches(bracket_id,match_id,leg_number) VALUES($1,$2,1)',[finalBracket,finalMatch]);
      await db.query('UPDATE sports_management.matches SET stage_id=$2 WHERE id=$1',[finalMatch,finalStage]);
      const current=await getReportPage(actors.capturista,finalMatch);
      // La final usa jugadores distintos del partido ya finalizado: así se
      // prueba el reloj de esta cédula sin arrastrar participaciones previas.
      const finalRegistrations=await createSyntheticRoster(true,true);
      const tied=JSON.parse(registrations.reduce((value,oldId,index)=>value.replaceAll(oldId,finalRegistrations[index]),JSON.stringify(draft))) as ReportDraft;
      // Cada inscripción nueva debe confirmar su propia credencial vigente.
      for(const row of tied.lineups) row.identityCredentialId=credentialIds.get(row.playerId);
      tied.events.forEach(event=>{event.id=randomUUID();});
      tied.events.push({id:randomUUID(),typeCode:'OWN_GOAL',teamId:teams[0],playerId:finalRegistrations[0],outgoingPlayerId:null,periodNumber:1,minute:5,description:'Empate de final sintética'});
      tied.score.away=1;tied.signatures={};
      const prematch=structuredClone(tied);
      prematch.events=[];prematch.score={home:null,away:null};prematch.lineups.forEach(row=>{row.periods=[];});
      const sealedFinal=await mutateReport(actors.capturista,{...finalCommand(current.report.version),kind:'lock-lineups',expectedMatchVersion:current.match.version,draft:prematch});
      const capturedAt=Date.now();
      let saved=await getPrisma().$transaction(tx=>clockMutation(tx,actors.capturista,{...finalCommand(sealedFinal.reportVersion),kind:'clock',draft:prematch,expectedMatchVersion:sealedFinal.matchVersion,clockAction:{type:'start',halfMinutes:45,breakMinutes:15},operationId:randomUUID()},'live',capturedAt-90*60000),{timeout:30000});
      saved=await mutateReport(actors.capturista,{...finalCommand(saved.reportVersion),expectedMatchVersion:saved.matchVersion,draft:tied});
      for(const [action,minutesAgo] of [[{type:'end-half'},85],[{type:'start-second'},84],[{type:'end-half'},83],[{type:'start-extra'},40],[{type:'end-half'},25],[{type:'start-extra-second'},24],[{type:'end-half'},9]] as const) {
        saved=await getPrisma().$transaction(tx=>clockMutation(tx,actors.capturista,{...finalCommand(saved.reportVersion),kind:'clock',draft:tied,expectedMatchVersion:saved.matchVersion,clockAction:action,operationId:randomUUID()},'live',capturedAt-minutesAgo*60000),{timeout:30000});
      }
      assert.equal(saved.clock?.phase,'EXTRA_ENDED');
      const finalStorage=localSignatureStorage(directory);
      for(let index=0;index<2;index++) {
        const signed=await uploadReportSignature(actors.capturista,{operationId:randomUUID(),matchId:finalMatch,teamId:teams[index],captainId:finalRegistrations[index===0?3:1],expectedMatchVersion:saved.matchVersion,expectedReportVersion:saved.reportVersion,draft:structuredClone(tied),image:'data:image/png;base64,'+png.toString('base64')},finalStorage);
        tied.signatures[teams[index]]=signed.fileId;
      }
      saved=await mutateReport(actors.capturista,{...finalCommand(saved.reportVersion),draft:tied,expectedMatchVersion:saved.matchVersion});
      const finalReceipt=await mutateReport(actors.capturista,{...finalCommand(saved.reportVersion),kind:'confirm',draft:tied,expectedMatchVersion:saved.matchVersion});
      assert.equal(finalReceipt.status,'CONFIRMED');
      assert.deepEqual((await db.query('SELECT home_score,away_score FROM sports_management.match_results WHERE match_id=$1',[finalMatch])).rows,[{home_score:1,away_score:1}]);
      assert.equal((await db.query('SELECT winner_id FROM sports_management.brackets WHERE id=$1',[finalBracket])).rows[0].winner_id,null);
      const {confirmPlayoffPenaltiesForActor}=await import('../../src/features/competitions/server/playoff-penalties');
      const penalty={seasonId:season,bracketId:finalBracket,operationId:randomUUID(),firstScore:4,secondScore:3,reason:'Desempate de final sintética'};
      assert.deepEqual(await confirmPlayoffPenaltiesForActor(actors.lector,penalty),{winnerId:teams[0],replayed:false});
      assert.deepEqual(await confirmPlayoffPenaltiesForActor(actors.lector,penalty),{winnerId:teams[0],replayed:true});
      console.log('Final de liguilla: cédula firmada, prórroga, resultado oficial, penales y campeón sin duplicados: OK');
    }
    console.log("PDGLD-147 OK: PostgreSQL desechable, rol Preview/RLS, árbitro efectivo, DATA_ENTRY propio/ajeno, elegibilidad, dorsal histórico, periodos, marcador, firmas privadas/reintentos, versiones concurrentes, acuse y rollback.");
    if(f.serve){
      const production = process.argv.includes("--offline");
      const base = f.env.NEXTAUTH_URL!;
      const port = new URL(base).port;
      if (production) {
        const freshMatch = await scalar("INSERT INTO sports_management.matches(season_id,group_id,matchday_id,number,home_team_id,away_team_id,venue_id,starts_at,ends_at,reserved_until,status_id) SELECT season_id,group_id,matchday_id,'OFFLINE-20',home_team_id,away_team_id,venue_id,starts_at+interval '4 hours',ends_at+interval '4 hours',reserved_until+interval '4 hours',sports_management.get_match_status_id('CONFIRMED') FROM sports_management.matches WHERE id=$1 RETURNING id",[match]);
        const freshAssignment = await scalar("INSERT INTO sports_management.referee_assignments(match_id,referee_id,created_by) VALUES($1,$2,$3) RETURNING id",[freshMatch,referee,actors.comision]);
        await db.query("UPDATE sports_management.referee_assignments SET status='APPROVED',approved_by=$2,approved_at=now(),approved_identity_version=1 WHERE id=$1",[freshAssignment,actors.comision]);
        console.log(`Captura desde cero: ${base}/matches/${freshMatch}/report · partido OFFLINE-20 asignado al árbitro sintético.`);
      }
      let preparedNoShowMatch: string | undefined;
      if (production && process.argv.includes('--verify-offline')) {
        const preparedVenue=await scalar("INSERT INTO sports_management.venues(league_id,code,name,address,match_duration_minutes) VALUES($1,$2,'Cancha de ausencia preparada','Sintético',120) RETURNING id",[league,randomUUID()]);
        await db.query("INSERT INTO sports_management.venue_availability(venue_id,starts_at,ends_at,type) VALUES($1,'2026-12-05T14:00Z','2026-12-05T22:00Z','AVAILABLE')",[preparedVenue]);
        const preparedTeams:string[]=[];
        for(const club of clubs.slice(1,3)) {
          const teamId=await scalar("INSERT INTO sports_management.teams(club_id,reference_number,name) VALUES($1,$2,'Equipo preparado') RETURNING id",[club,randomUUID()]);
          const enrolled=await scalar("INSERT INTO sports_management.season_teams(season_id,team_id,club_id,season_category_id) VALUES($1,$2,$3,$4) RETURNING id",[season,teamId,club,sc]);
          await db.query('UPDATE sports_management.season_teams SET group_id=$2 WHERE id=$1',[enrolled,group]);
          preparedTeams.push(enrolled);
        }
        preparedNoShowMatch = await scalar("INSERT INTO sports_management.matches(season_id,group_id,matchday_id,number,home_team_id,away_team_id,venue_id,starts_at,ends_at,reserved_until,status_id) SELECT season_id,group_id,matchday_id,'PREPARED-NO-SHOW',$2,$3,$4,starts_at+interval '2 hours',ends_at+interval '2 hours',reserved_until+interval '2 hours',sports_management.get_match_status_id('CONFIRMED') FROM sports_management.matches WHERE id=$1 RETURNING id",[match,...preparedTeams,preparedVenue]);
        const noShowAssignment=await scalar("INSERT INTO sports_management.referee_assignments(match_id,referee_id,created_by) VALUES($1,$2,$3) RETURNING id",[preparedNoShowMatch,referee,actors.comision]);
        await db.query("UPDATE sports_management.referee_assignments SET status='APPROVED',approved_by=$2,approved_at=now(),approved_identity_version=1 WHERE id=$1",[noShowAssignment,actors.comision]);
      }
      const env: NodeJS.ProcessEnv={...f.env,NODE_ENV:production ? "production" : "development",DATABASE_URL:f.runtimeUrl,REPORT_SIGNATURE_LOCAL_DIRECTORY:directory};
      if (production) {
        const build = spawn(process.execPath,["node_modules/next/dist/bin/next","build"],{env:{...env,NODE_OPTIONS:"--use-system-ca"},stdio:"inherit",windowsHide:true});
        const code = await new Promise<number|null>(resolve=>build.once("exit",resolve));
        assert.equal(code,0,"OFFLINE_PRODUCTION_BUILD_FAILED");
      }
      console.log(`Revisión aislada: ${base}/matches/${match}/report · usuarios arbitraje_arbitro / cedula_capturista / cedula_ajeno · clave sintética Arbitraje-Local-141!`);
      app=spawn(process.execPath,["node_modules/next/dist/bin/next",production ? "start" : "dev","--hostname","127.0.0.1","--port",port],{env,stdio:"inherit",windowsHide:true});
      if (production && process.argv.includes("--verify-offline")) {
        let ready = false;
        for (let attempt = 0; attempt < 100; attempt++) {
          try { if ((await fetch(base+"/login")).ok) { ready=true;break; } } catch {}
          await new Promise(resolve=>setTimeout(resolve,300));
        }
        assert.ok(ready,"OFFLINE_SERVER_NOT_READY");
        const { verifyOfflineReportBrowser } = await import("../e2e/match-reports-offline.mjs");
        const { verifyPreparedNoShowBrowser } = await import('../e2e/match-report-prepared-no-show.mjs');
        await verifyPreparedNoShowBrowser({base,match:preparedNoShowMatch!,db,actorId:actors.arbitro});
        await verifyOfflineReportBrowser({base,match,db,actorId:actors.arbitro});
      }
      if (process.argv.includes("--verify-offline")) return;
      await new Promise<void>(resolve=>{process.once("SIGINT",()=>{app?.kill();resolve();});app!.once("exit",()=>resolve());});
    }
  } finally {
    if(app?.pid&&app.exitCode===null){if(process.platform==="win32")spawnSync("taskkill",["/PID",String(app.pid),"/T","/F"],{windowsHide:true,stdio:"ignore"});else app.kill();}
    await getPrisma().$disconnect();await rm(directory,{recursive:true,force:true});
  }
}
