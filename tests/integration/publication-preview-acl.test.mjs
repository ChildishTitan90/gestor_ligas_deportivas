import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import dotenv from 'dotenv';
import { runtimePrivileges } from '../../scripts/preview/runtime-plan.mjs';

dotenv.config({ quiet: true });
const target = new URL(process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? '');
assert.ok(['127.0.0.1', 'localhost'].includes(target.hostname));
assert.ok(['/gestor_ligas_dev', '/gestor_ligas_ci'].includes(target.pathname));
const db = new pg.Client({ connectionString: target.href });
const role = `pdgld81_preview_${randomBytes(6).toString('hex')}`;
const suffix = randomBytes(6).toString('hex');
const quoted = value => `"${value.replaceAll('"', '""')}"`;
await db.connect();
try {
  await db.query('BEGIN');
  await db.query(`CREATE ROLE ${quoted(role)} NOLOGIN NOSUPERUSER NOBYPASSRLS`);
  const [{ id: leagueId }] = (await db.query('SELECT id FROM sports_management.leagues ORDER BY name LIMIT 1')).rows;
  const actors = [];
  for (const label of ['creator', 'reviewer']) {
    const [{ id: personId }] = (await db.query('INSERT INTO sports_management.people(first_name,paternal_surname) VALUES($1,$2) RETURNING id', [label, 'Fixture'])).rows;
    const [{ id: actorId }] = (await db.query('INSERT INTO sports_management.users(person_id,username,email,password_hash) VALUES($1,$2,$3,$4) RETURNING id',
      [personId, `pdgld81-${label}-${suffix}`, `pdgld81-${label}-${suffix}@example.invalid`, 'fixture-only'])).rows;
    actors.push(actorId);
  }
  await db.query("SELECT set_config('app.user_id',$1,true),set_config('app.reason','Preparar prueba reversible de publicación',true)", [actors[0]]);
  const [{ id: priorId }] = (await db.query(`INSERT INTO sports_management.publications(league_id,type,status,public_data,created_by)
    VALUES($1,'COMPETITION','DRAFT','{}',$2) RETURNING id`, [leagueId, actors[0]])).rows;
  await db.query(`GRANT USAGE ON SCHEMA sports_management TO ${quoted(role)}`);
  await db.query(`GRANT SELECT (id) ON sports_management.publications TO ${quoted(role)}`);
  await db.query(`GRANT INSERT (${runtimePrivileges.insert.publications.map(quoted).join(',')}) ON sports_management.publications TO ${quoted(role)}`);
  await db.query(`GRANT UPDATE (status) ON sports_management.publications TO ${quoted(role)}`);
  await db.query('ALTER TABLE sports_management.publications ENABLE ROW LEVEL SECURITY');
  await db.query(`CREATE POLICY pdgld81_reversible_insert ON sports_management.publications FOR INSERT TO ${quoted(role)} WITH CHECK (true)`);
  await db.query(`CREATE POLICY pdgld81_reversible_read ON sports_management.publications FOR SELECT TO ${quoted(role)} USING (true)`);
  await db.query(`CREATE POLICY pdgld81_reversible_update ON sports_management.publications FOR UPDATE TO ${quoted(role)} USING (true) WITH CHECK (true)`);
  await db.query("SELECT set_config('app.user_id',$1,true),set_config('app.reason','Prueba reversible de publicación con RLS',true)", [actors[1]]);
  await db.query(`SET LOCAL ROLE ${quoted(role)}`);
  assert.equal((await db.query('SELECT current_user AS name')).rows[0].name, role);
  assert.equal((await db.query("SELECT relrowsecurity FROM pg_class WHERE oid='sports_management.publications'::regclass")).rows[0].relrowsecurity, true);
  await db.query('SAVEPOINT broad_return');
  await assert.rejects(db.query("UPDATE sports_management.publications SET status='WITHDRAWN' WHERE id=$1 RETURNING *", [priorId]), { code: '42501' });
  await db.query('ROLLBACK TO SAVEPOINT broad_return');
  const withdrawn = await db.query("UPDATE sports_management.publications SET status='WITHDRAWN' WHERE id=$1 RETURNING id", [priorId]);
  assert.equal(withdrawn.rows[0].id, priorId);
  const inserted = await db.query(`INSERT INTO sports_management.publications
    (league_id,type,status,public_data,source_ref,created_by,reviewed_by,published_by,published_at,previous_publication_id,created_at)
    VALUES($1,'COMPETITION','PUBLISHED','{}','{}',$2,$3,$3,now(),$4,DEFAULT) RETURNING id`, [leagueId, actors[0], actors[1], priorId]);
  assert.equal(inserted.rowCount, 1);
  process.stdout.write('Rol limitado con RLS: UPDATE de estado e INSERT de nueva versión permitidos con retorno mínimo.\n');
} finally {
  await db.query('ROLLBACK');
  await db.end();
}
