import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import pg from "pg";
/** Own database on the already verified disposable test instance. Never reuses a team database. */
export async function verifyMfaMigration(connection:string) {
  const url=new URL(connection);assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
  assert.match(url.pathname,/^\/pdgld48_test_[a-f0-9]{16}$/);
  url.pathname='/postgres';const admin=new pg.Client({connectionString:url.href});await admin.connect();
  const name=`pdgld33_migration_${randomBytes(8).toString('hex')}`;let db:pg.Client|undefined,created=false;
  try{
    await admin.query(`CREATE DATABASE "${name}"`);created=true;url.pathname=`/${name}`;db=new pg.Client({connectionString:url.href});await db.connect();
    await db.query('CREATE SCHEMA auth; CREATE SCHEMA storage');
    const target='20261128010000_pdgld33_two_factor';
    for(const migration of (await readdir('prisma/migrations')).sort())if(migration!=='migration_lock.toml'&&migration<target)await db.query(await readFile(`prisma/migrations/${migration}/migration.sql`,'utf8'));
    const id=randomUUID(),person=randomUUID(),session=randomUUID();
    await db.query("INSERT INTO sports_management.people(id,first_name,paternal_surname) VALUES($1,'Persona sintética','Migración')",[person]);
    await db.query("INSERT INTO sports_management.users(id,person_id,username,email,password_hash,must_change_password) VALUES($1,$2,'mfa_migration','migration@example.test','synthetic-not-login',false)",[id,person]);
    await db.query("INSERT INTO sports_management.sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,'synthetic-session-hash',now()+interval '30 minutes')",[session,id]);
    const before=(await db.query('SELECT * FROM sports_management.users WHERE id=$1',[id])).rows[0];
    const sql=await readFile(`prisma/migrations/${target}/migration.sql`,'utf8');
    await db.query("UPDATE sports_management.users SET encrypted_mfa_secret='synthetic-legacy-ciphertext' WHERE id=$1",[id]);
    await assert.rejects(db.query(sql),/MFA_LEGACY_SECRET_REQUIRES_RECONCILIATION/);await db.query('ROLLBACK');
    await db.query('UPDATE sports_management.users SET encrypted_mfa_secret=NULL WHERE id=$1',[id]);
    await db.query(sql);
    assert.deepEqual((await db.query('SELECT * FROM sports_management.users WHERE id=$1',[id])).rows[0],before);
    assert.equal((await db.query('SELECT mfa_state FROM sports_management.sessions WHERE id=$1',[session])).rows[0].mfa_state,'VERIFIED');
    assert.equal((await db.query("SELECT count(*)::int n FROM pg_class WHERE oid IN ('sports_management.mfa_factors'::regclass,'sports_management.mfa_recovery_codes'::regclass) AND relrowsecurity")).rows[0].n,2);
    await assert.rejects(db.query("UPDATE sports_management.sessions SET mfa_state='PENDING' WHERE id=$1",[session]),/sessions_mfa_pending_deadline/);
  }finally{if(db)await db.end();if(created){await admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid()',[name]);await admin.query(`DROP DATABASE "${name}"`);}await admin.end();}
}
