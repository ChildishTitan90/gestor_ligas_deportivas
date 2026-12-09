import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import pg from 'pg';
import { INITIAL_PERMISSION_GRANTS } from '../../prisma/permissions-data';
import { hashPassword } from '../../src/server/auth/password';
import { getPrisma } from '../../src/server/db/prisma';
import { AuthorizationError } from '../../src/server/auth/authorization';
import { calculateForActor, publishSeasonStandingsInTransaction, recalculateAfterOfficialCorrectionInTransaction, refreshPublishedStandingsInTransaction } from '../../src/features/standings/server/service';
import { getStandingWorkspaceForActor, StandingFilterError } from '../../src/features/standings/server/queries';
import {withdrawPublication} from '../../src/features/public-portal/server/withdraw-publication';
import {isTransactionConflict} from '../../src/server/db/transaction-conflict';
import {readPublicFootball} from '../../src/features/public-portal/server/public-read';

async function main() {
assert.equal(process.env.STANDINGS_UI_ISOLATED, '1');
const target = new URL(process.env.DATABASE_URL!);
assert.equal(target.hostname, '127.0.0.1');
assert.match(target.pathname, /^\/pdgld48_test_[a-f0-9]{16}$/);
const db = new pg.Client({ connectionString: target.href });
const query = async (sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows;
const id = async (sql: string, args: unknown[] = []) => (await query(sql, args))[0].id as string;
try {
  await db.connect();
  const password = `Synthetic!${randomBytes(18).toString('base64url')}9a`;
  const hash = await hashPassword(password);
  const user = async (username: string) => {
    const person = await id("INSERT INTO sports_management.people(first_name,paternal_surname) VALUES('Persona sintética','Clasificación') RETURNING id");
    return id('INSERT INTO sports_management.users(person_id,username,email,password_hash,must_change_password) VALUES($1,$2,$3,$4,false) RETURNING id', [person, username, `${username}@example.invalid`, hash]);
  };
  const secretary = await user('secretaria151'), outsider = await user('fuera151'), admin = await user('motor151');
  await query("SELECT set_config('app.user_id',$1,false),set_config('app.reason','PDGLD-151: fixture sintético',false)", [admin]);
  // Use the real initial RF22 catalog, not an invented Secretary permission matrix.
  for (const grant of INITIAL_PERMISSION_GRANTS.filter(g => ['SECRETARY', 'SUPERADMIN','SCHEDULER','EXECUTIVE_PRESIDENT'].includes(g.roleCode))) {
    const permission = await id('INSERT INTO sports_management.permissions(module,action) VALUES($1,$2) ON CONFLICT(module,action) DO UPDATE SET module=excluded.module RETURNING id', [grant.module, grant.action]);
    await query('INSERT INTO sports_management.role_permissions(role_id,permission_id,context_only) SELECT id,$2,$3 FROM sports_management.roles WHERE code=$1 ON CONFLICT DO NOTHING', [grant.roleCode, permission, grant.contextOnly]);
  }
  const competitionId = await id("INSERT INTO sports_management.leagues(name) VALUES('Competencia sintética Morelia') RETURNING id");
  const otherLeague = await id("INSERT INTO sports_management.leagues(name) VALUES('Competencia ajena') RETURNING id");
  for (const [actor, role, league] of [[secretary, 'SECRETARY', competitionId], [outsider, 'SECRETARY', otherLeague], [admin, 'SUPERADMIN', competitionId]]) {
    await query('INSERT INTO sports_management.user_roles(user_id,role_id,league_id) SELECT $1,id,$3 FROM sports_management.roles WHERE code=$2', [actor, role, league]);
  }
  const sport = await id("SELECT id FROM sports_management.sports WHERE code='SOCCER'");
  const seasonId = await id("INSERT INTO sports_management.seasons(league_id,sport_id,name,start_date,end_date) VALUES($1,$2,'Temporada sintética 2026','2026-01-01','2026-12-31') RETURNING id", [competitionId, sport]);
  const rule = await id('INSERT INTO sports_management.competition_rules(season_id,version_number) VALUES($1,7) RETURNING id', [seasonId]);
  for (const [key, value] of Object.entries({ points: { win: 3, draw: 1, loss: 0 }, tieBreakers: ['GOAL_DIFFERENCE', 'GOALS_FOR'] })) {
    await query('INSERT INTO sports_management.competition_rule_parameters(competition_rule_id,parameter_key,parameter_value,validated_by) VALUES($1,$2,$3,$4)', [rule, key, JSON.stringify(value), admin]);
  }
  await query("UPDATE sports_management.competition_rules SET status='APPROVED',approved_by=$2,approved_at=now() WHERE id=$1", [rule, admin]);
  const category = await id("INSERT INTO sports_management.categories(league_id,sport_id,name) VALUES($1,$2,'Categoría libre sintética') RETURNING id", [competitionId, sport]);
  const categoryId = await id("INSERT INTO sports_management.season_categories(season_id,category_id,competition_rule_id,hierarchy_order,type,age_cutoff_date) VALUES($1,$2,$3,1,'OPEN','2026-01-01') RETURNING id", [seasonId, category, rule]);
  const makeGroup = (name: string) => id('INSERT INTO sports_management.groups(season_id,season_category_id,name) VALUES($1,$2,$3) RETURNING id', [seasonId, categoryId, name]);
  const groupId = await makeGroup('Grupo A'), pending = await makeGroup('Grupo empate'), empty = await makeGroup('Grupo sin resultados');
  const browserPublicationGroup = await makeGroup('Grupo publicación en navegador');
  async function team(group: string, name: string) {
    const club = await id('INSERT INTO sports_management.clubs(league_id,reference_number,name) VALUES($1,$2,$3) RETURNING id', [competitionId, randomUUID(), `Club ${name}`]);
    await query("INSERT INTO sports_management.club_affiliations(season_id,club_id,league_id,reference_number,uniform_colors,requested_by) VALUES($1,$2,$3,$4,'Azul',$5)", [seasonId, club, competitionId, randomUUID(), admin]);
    const base = await id('INSERT INTO sports_management.teams(club_id,reference_number,name) VALUES($1,$2,$3) RETURNING id', [club, randomUUID(), name]);
    return id('INSERT INTO sports_management.season_teams(season_id,team_id,club_id,group_id,season_category_id) VALUES($1,$2,$3,$4,$5) RETURNING id', [seasonId, base, club, group, categoryId]);
  }
  const teams = await Promise.all(['Águilas', 'Búhos', 'Coyotes', 'Delfines'].map(name => team(groupId, name)));
  const tied = await Promise.all(['Empate uno', 'Empate dos'].map(name => team(pending, name)));
  await team(empty, 'Sin partidos uno'); await team(empty, 'Sin partidos dos');
  const browserTeams = await Promise.all(['Navegador uno', 'Navegador dos'].map(name => team(browserPublicationGroup, name)));
  const days: string[] = [];
  for (let n = 1; n <= 2; n++) days.push(await id("INSERT INTO sports_management.matchdays(season_id,number,start_date,end_date) VALUES($1,$2,'2026-02-01','2026-02-02') RETURNING id", [seasonId, n]));
  async function match(group: string, day: string, home: string, away: string, hs: number, as: number, source = 'MATCH_REPORT') {
    const match = await id("INSERT INTO sports_management.matches(season_id,group_id,matchday_id,number,home_team_id,away_team_id,status_id) VALUES($1,$2,$3,$4,$5,$6,sports_management.get_match_status_id('FINISHED')) RETURNING id", [seasonId, group, day, randomUUID(), home, away]);
    await query('INSERT INTO sports_management.match_results(match_id,home_score,away_score,source,offending_team_id,validated_by) VALUES($1,$2,$3,$4,$5,$6)', [match, hs, as, source, source === 'DEFAULT' ? away : null, admin]);
    if (source === 'MATCH_REPORT') await query("INSERT INTO sports_management.match_reports(match_id,client_id,captured_by,source,status,confirmed_at) VALUES($1,$2,$3,'PAPER','CONFIRMED',now())", [match, randomUUID(), admin]);
    return match;
  }
  const correctedMatch = await match(groupId, days[0], teams[0], teams[1], 2, 0);
  await match(groupId, days[1], teams[1], teams[2], 1, 0, 'DEFAULT');
  await match(groupId, days[1], teams[0], teams[3], 2, 2);
  await match(pending, days[1], tied[0], tied[1], 0, 0);
  await match(browserPublicationGroup, days[0], browserTeams[0], browserTeams[1], 1, 0);
  const filters = { competitionId, seasonId, categoryId, groupId };
  const saved = await calculateForActor(admin, { groupId, matchdayId: days[1] });
  const versionsBefore = Number((await query('SELECT count(*)::int n FROM sports_management.standing_versions'))[0].n);
  const data = await getStandingWorkspaceForActor(secretary, filters);
  assert.equal(data.table?.version, saved.version);
  assert.equal(data.table?.ruleVersion, 7);
  assert.deepEqual(data.table?.rows.map(r => [r.teamName, r.played, r.won, r.drawn, r.lost, r.scoreFor, r.scoreAgainst, r.difference, r.points]), [
    ['Águilas', 2, 1, 1, 0, 4, 2, 2, 4], ['Búhos', 2, 1, 0, 1, 1, 2, -1, 3], ['Delfines', 1, 0, 1, 0, 2, 2, 0, 1], ['Coyotes', 1, 0, 0, 1, 0, 1, -1, 0],
  ]);
  assert.equal(data.table?.officialResults, 3);
  assert.deepEqual(data.table?.sources.map(s => s.count), [2, 1, 0]);
  for (const privateField of ['input_fingerprint', 'calculation_data', 'reportId', 'playerStatistics', 'token_hash', 'unresolved', 'secretaria151@example.invalid']) assert.ok(!JSON.stringify(data).includes(privateField));
  const noResults = await getStandingWorkspaceForActor(secretary, { ...filters, groupId: empty });
  assert.equal(noResults.table?.officialResults, 0); assert.ok(noResults.table?.rows.every(r => r.points === 0 && r.rank === null));
  const tie = await getStandingWorkspaceForActor(secretary, { ...filters, groupId: pending });
  assert.ok(tie.table?.rows.every(r => r.rank === null && r.points === 1));
  assert.equal(tie.table?.version, null);
  assert.equal(Number((await query('SELECT count(*)::int n FROM sports_management.standing_versions'))[0].n), versionsBefore, 'READ never materializes versions');
  await assert.rejects(getStandingWorkspaceForActor(outsider, filters), AuthorizationError);
  await assert.rejects(getStandingWorkspaceForActor(secretary, { ...filters, competitionId: otherLeague }), AuthorizationError);
  await assert.rejects(getStandingWorkspaceForActor(secretary, { ...filters, matchdayId: randomUUID() }), AuthorizationError);
  await assert.rejects(getStandingWorkspaceForActor(secretary, { ...filters, groupId: 'invalid' }), StandingFilterError);
  await assert.rejects(getStandingWorkspaceForActor(secretary, { groupId }), StandingFilterError);
  await query('UPDATE sports_management.match_results SET home_score=3,version=version+1 WHERE match_id=$1', [correctedMatch]);
  const changed = await getStandingWorkspaceForActor(secretary, filters);
  assert.equal(changed.table?.status, 'PREVIEW'); assert.equal(changed.table?.version, null); assert.equal(changed.table?.latestStoredVersion, saved.version);
  await query('UPDATE sports_management.match_results SET home_score=2,version=version-1 WHERE match_id=$1', [correctedMatch]);
  const assignment = (await query('SELECT id FROM sports_management.user_roles WHERE user_id=$1', [secretary]))[0].id;
  await query("UPDATE sports_management.user_roles SET starts_at=now()-interval '2 days',ends_at=now()-interval '1 day' WHERE id=$1", [assignment]);
  await assert.rejects(getStandingWorkspaceForActor(secretary, filters), AuthorizationError);
  await query('UPDATE sports_management.user_roles SET ends_at=NULL WHERE id=$1', [assignment]);
  // PDGLD-81: la tabla pública se publica al cerrar inscripciones, sin preparar ni aprobar.
  const scheduler=await user('programador_publicacion'),president=await user('presidencia_publicacion');
  for(const [actor,role] of [[scheduler,'SCHEDULER'],[president,'EXECUTIVE_PRESIDENT']]){
    await query('INSERT INTO sports_management.user_roles(user_id,role_id,league_id) SELECT $1,id,$3 FROM sports_management.roles WHERE code=$2',[actor,role,competitionId]);
  }
  // Una inscripción retirada no forma parte de la tabla inicial.
  const withdrawnTeam=await team(empty,'Retirado sintético');
  // Grupo propio para corrección y retirada: el recorrido de Chrome conserva el Grupo A intacto.
  const correctionGroup=await makeGroup('Grupo corrección');
  const correctionTeams=await Promise.all(['Corrección uno','Corrección dos'].map(name=>team(correctionGroup,name)));
  const correctionMatch=await match(correctionGroup,days[0],correctionTeams[0],correctionTeams[1],2,0);
  await query("UPDATE sports_management.season_teams SET status='WITHDRAWN' WHERE id=$1",[withdrawnTeam]);
  const withRetry=async <T,>(run:()=>Promise<T>):Promise<T>=>{for(let attempt=0;;attempt++){try{return await run();}catch(error){if(attempt>=4||!isTransactionConflict(error))throw error;}}};
  const serializable={isolationLevel:'Serializable' as const,timeout:60000};
  assert.equal((await getStandingWorkspaceForActor(scheduler,{...filters,groupId:empty})).publicTable!.state,'REGISTRATION_OPEN');
  assert.equal(await withRetry(()=>getPrisma().$transaction(tx=>refreshPublishedStandingsInTransaction(tx,admin,groupId),serializable)),'REGISTRATION_OPEN','Un resultado no publica mientras las inscripciones siguen abiertas');
  assert.equal((await readPublicFootball(competitionId)).kind,'empty','Con inscripciones abiertas no hay tabla pública');
  // Mismo efecto que advanceSeason(close-registrations) dentro de su transacción.
  // El endpoint completo requiere sesión y se cubre en el recorrido de navegador.
  const close=()=>withRetry(()=>getPrisma().$transaction(async tx=>{
    await tx.$queryRaw`SELECT set_config('app.user_id',${admin},true),set_config('app.reason','PDGLD-81: cierre sintético de inscripciones',true)`;
    await tx.$executeRaw`UPDATE sports_management.seasons SET team_registration_closed_at=coalesce(team_registration_closed_at,now()) WHERE id=${seasonId}::uuid`;
    return publishSeasonStandingsInTransaction(tx,admin,seasonId);
  },serializable));
  const publishedTables=async()=>Number((await query("SELECT count(*)::int n FROM sports_management.publications WHERE type='STANDINGS' AND status='PUBLISHED' AND league_id=$1",[competitionId]))[0].n);
  assert.deepEqual((await close()).map(item=>item.outcome),['PUBLISHED','PUBLISHED','PUBLISHED','PUBLISHED','PUBLISHED'],'Cada grupo recibe su tabla al cerrar');
  assert.equal(await publishedTables(),5);
  await Promise.all([close(),close()]);
  assert.equal(await publishedTables(),5,'Repetir el cierre o dos solicitudes simultáneas no duplica tablas');
  const publicView=await readPublicFootball(competitionId);
  assert.equal(publicView.kind,'published','La tabla aparece aunque no haya partidos publicados');
  if(publicView.kind!=='published')throw Error('Portal sin tabla');
  assert.equal(publicView.data.standingTables!.length,5,'Una tabla vigente por categoría y grupo');
  const emptyTable=publicView.data.standingTables!.find(table=>table.group==='Grupo sin resultados')!;
  assert.equal(emptyTable.registration,true);
  assert.deepEqual(emptyTable.rows.map(row=>row.team).sort(),['Sin partidos dos','Sin partidos uno'],'Solo inscripciones válidas');
  assert.ok(emptyTable.rows.every(row=>row.position===null&&row.pj===0&&row.points===0),'No se inventan posiciones ni desempates');
  const groupTable=publicView.data.standingTables!.find(table=>table.group==='Grupo A')!;
  assert.equal(groupTable.label,'Categoría libre sintética · Grupo A · Hasta la jornada 2');
  assert.equal(groupTable.rows.length,4);
  for(const privateValue of [...teams,...correctionTeams,withdrawnTeam,admin,'secretaria151@example.invalid','input_fingerprint','calculation_data'])assert.ok(!JSON.stringify(publicView).includes(privateValue),'El portal no expone datos internos');
  assert.equal((await getStandingWorkspaceForActor(scheduler,{...filters,groupId:empty})).publicTable!.state,'PUBLISHED');
  assert.equal((await getStandingWorkspaceForActor(secretary,{...filters,matchdayId:days[0]})).publicTable!.state,'PUBLISHED','Otra jornada no exige publicar otra vez');
  const activeCorrection=async()=>query("SELECT id,previous_publication_id,public_data FROM sports_management.publications WHERE type='STANDINGS' AND status='PUBLISHED' AND public_data->'context'->>'groupId'=$1",[correctionGroup]);
  const initialCorrection=(await activeCorrection())[0];
  await calculateForActor(admin,{groupId:correctionGroup,matchdayId:days[0]});
  assert.equal((await activeCorrection())[0].id,initialCorrection.id,'Un recálculo manual no modifica lo publicado');
  await query('UPDATE sports_management.match_results SET home_score=3,version=version+1 WHERE match_id=$1',[correctionMatch]);
  await withRetry(()=>getPrisma().$transaction(tx=>recalculateAfterOfficialCorrectionInTransaction(tx,secretary,correctionGroup,days[0]),serializable));
  const corrected=await activeCorrection();
  assert.equal(corrected.length,1);
  assert.notEqual(corrected[0].id,initialCorrection.id);
  assert.equal(corrected[0].previous_publication_id,initialCorrection.id,'La versión nueva enlaza con la anterior');
  assert.equal(corrected[0].public_data.automatic,true);
  assert.equal(corrected[0].public_data.standings.find((row:{team:string})=>row.team==='Corrección uno').gf,3,'La corrección oficial actualiza la tabla pública');
  await withRetry(()=>getPrisma().$transaction(tx=>recalculateAfterOfficialCorrectionInTransaction(tx,secretary,correctionGroup,days[0]),serializable));
  assert.equal((await activeCorrection())[0].id,corrected[0].id,'Reintentar la actualización no crea otra versión');
  // Retirar una versión ya sustituida oculta la vigente del grupo.
  await withdrawPublication(president,{publicationId:initialCorrection.id,reason:'Retiro sintético de la tabla del grupo de corrección'});
  assert.equal((await activeCorrection()).length,0);
  await close();
  await query('UPDATE sports_management.match_results SET home_score=4,version=version+1 WHERE match_id=$1',[correctionMatch]);
  assert.equal(await withRetry(()=>getPrisma().$transaction(tx=>refreshPublishedStandingsInTransaction(tx,secretary,correctionGroup),serializable)),'WITHDRAWN');
  assert.equal((await activeCorrection()).length,0,'Una tabla retirada no reaparece por reintentos ni resultados posteriores');
  assert.equal((await getStandingWorkspaceForActor(secretary,{...filters,groupId:correctionGroup})).publicTable!.state,'WITHDRAWN');
  const afterWithdrawal=await readPublicFootball(competitionId);
  assert.ok(afterWithdrawal.kind==='published'&&!afterWithdrawal.data.standingTables!.some(table=>table.group==='Grupo corrección'));
  assert.ok(afterWithdrawal.kind==='published'&&afterWithdrawal.data.standingTables!.some(table=>table.group==='Grupo A'),'La retirada afecta solo a su grupo');
  console.log('Tabla pública automática: cierre, inscripciones válidas, sin duplicados, recálculo manual, corrección, retirada y portal por grupo: OK');
  writeFileSync(process.env.STANDINGS_MANIFEST!, JSON.stringify({ secretary, outsider, scheduler, president, password, filters, pending, empty, browserPublicationGroup, correctionGroup, matchdays: days }), { mode: 0o600 });
  console.log('PDGLD-151: totales, procedencia, lectura sin escrituras, filtros, ámbitos, revocación, empates y versión obsoleta: aprobados.');
} finally { await getPrisma().$disconnect(); await db.end(); }

}
main().catch(error => { console.error(error); process.exitCode = 1; });
