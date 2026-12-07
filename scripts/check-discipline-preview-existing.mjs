import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { PREVIEW_MARKER, provisionPreviewRuntime } from '../scripts/preview/runtime-plan.mjs';
const url=process.env.PDGLD27_EXISTING_URL;
if(!url || !/^pdgld48_test_[a-f0-9]{16}$/.test(new URL(url).pathname.slice(1))) throw Error('Solo base existente de pruebas');
const db=new pg.Client({connectionString:url});await db.connect();
try {
 const name=new URL(url).pathname.slice(1);
 await db.query(`COMMENT ON DATABASE "${name}" IS '${PREVIEW_MARKER}'`);
 await db.query(`DO $$ DECLARE t record; BEGIN FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='sports_management' LOOP EXECUTE format('ALTER TABLE sports_management.%I ENABLE ROW LEVEL SECURITY',t.tablename); END LOOP; END $$`);
 await provisionPreviewRuntime(db);
 const one=async sql=>(await db.query(sql)).rows[0];
 const c=await one("SELECT id,season_id FROM sports_management.disciplinary_cases WHERE reference_number LIKE 'CEDULA-%' AND status='OPEN' LIMIT 1");
 const u=await one("SELECT id FROM sports_management.users WHERE username='disciplina-0'");
 const a=await one('SELECT id,sanction_type_id FROM sports_management.regulation_articles LIMIT 1');
 const fine=await one("SELECT id FROM sports_management.sanction_types WHERE code='FINE'");
 const st=await one('SELECT id FROM sports_management.season_teams WHERE season_id=(SELECT season_id FROM sports_management.disciplinary_cases WHERE id=$1 LIMIT 1) LIMIT 1'.replace('$1',`'${c.id}'`));
 if(!c||!u||!a||!st||!fine)throw Error('Fixture incompleto');
 const before=await one('SELECT (SELECT count(*) FROM sports_management.charges)::int AS charges,(SELECT count(*) FROM sports_management.payments)::int AS payments');
 await db.query('BEGIN');
 try{
  await db.query('SET LOCAL ROLE gestor_ligas_preview');
  for(const sql of [
   'SELECT id,case_id,file_id FROM sports_management.case_evidence LIMIT 1',
   'SELECT id,case_id,version_number,decision,reason,issued_at,decided_by FROM sports_management.disciplinary_rulings LIMIT 1',
   'SELECT id,ruling_id,article_id,quantity,amount,sanction_type_id FROM sports_management.sanctions LIMIT 1',
   'SELECT id FROM sports_management.disciplinary_cases WHERE id=$1 FOR UPDATE']) await db.query(sql,sql.includes('$1')?[c.id]:[]);
  await db.query('SELECT set_config($1,$2,true),set_config($3,$4,true)',['app.user_id',u.id,'app.reason','Prueba Preview RLS']);
  const ruling=randomUUID();
  await db.query("INSERT INTO sports_management.disciplinary_rulings(id,case_id,version_number,decided_by,issued_at,decision,reason) VALUES($1,$2,1,$3,now(),'PROPOSAL_VALIDATED','Prueba RLS')",[ruling,c.id,u.id]);
  await db.query('INSERT INTO sports_management.sanctions(ruling_id,article_id,sanction_type_id,season_team_id,starts_at,quantity,blocks_participation) VALUES($1,$2,$3,$4,now(),2,true)',[ruling,a.id,a.sanction_type_id,st.id]);
  const fineRow=await db.query('INSERT INTO sports_management.sanctions(ruling_id,article_id,sanction_type_id,season_team_id,starts_at,amount,blocks_participation) VALUES($1,$2,$3,$4,now(),123.45,false) RETURNING amount',[ruling,a.id,fine.id,st.id]);
  if(String(fineRow.rows[0].amount)!=='123.45')throw Error('Importe de multa incorrecto');
  await db.query("UPDATE sports_management.disciplinary_cases SET status='RESOLVED' WHERE id=$1",[c.id]);
  console.log('PASS: RLS lectura, bloqueo, resolución, suspensión, multa y estado');
 }finally{await db.query('ROLLBACK')}
 const after=await one('SELECT (SELECT count(*) FROM sports_management.charges)::int AS charges,(SELECT count(*) FROM sports_management.payments)::int AS payments');
 if(before.charges!==after.charges||before.payments!==after.payments)throw Error('Se alteraron cargos o pagos');
 console.log('PASS: sin cargos ni pagos nuevos');
}finally{await db.end()}
