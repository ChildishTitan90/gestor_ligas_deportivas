import assert from "node:assert/strict";
import { previousIntervalCode } from "./two-factor-clock";
import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import pg from "pg";
import { decode } from "next-auth/jwt";
import { executeTwoFactor } from "../../src/server/auth/two-factor";
import { getPrisma } from "../../src/server/db/prisma";
import { setTimeout as delay } from "node:timers/promises";
import { Browser } from "./auth.test.mjs";
import { fixturePassword } from "./auth-fixtures.mjs";
import { totpAt, MFA_STEP_MS, recoveryCodeHash } from "../../src/server/auth/two-factor-crypto";
import type { TwoFactorCommand, TwoFactorResult } from "../../src/features/auth/two-factor-contract";
import { verifyMfaScreens } from "./two-factor-screens";

export async function runMfaAcceptance(t: TestContext, db: pg.Client, origin: string, source: string) {
  async function actor(role = "SUPERADMIN", expired = false) {
    const id = randomUUID(), person = randomUUID(), username = `mfa_${randomUUID()}`;
    await db.query("INSERT INTO sports_management.people(id,first_name,paternal_surname) VALUES($1,'Cuenta sintética','MFA')",[person]);
    await db.query(`INSERT INTO sports_management.users(id,person_id,username,email,password_hash,must_change_password)
      SELECT $1,$2,$3,$4,password_hash,false FROM sports_management.users WHERE id=$5`,[id,person,username,`${username}@example.test`,source]);
    if(role) await db.query(`INSERT INTO sports_management.user_roles(user_id,role_id,starts_at,ends_at)
      SELECT $1,id,now()-interval '2 days',CASE WHEN $3 THEN now()-interval '1 day' ELSE NULL END FROM sports_management.roles WHERE code=$2`,[id,role,expired]);
    return {id,username};
  }
  async function login(username: string) {const b=new Browser(origin);await b.login(username,fixturePassword);return b;}
  async function command(b: Browser, body: TwoFactorCommand, expected: number|number[]=200) {
    const r=await b.request('/api/auth/two-factor',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
    const data=await r.json() as TwoFactorResult;
    assert.ok((Array.isArray(expected)?expected:[expected]).includes(r.status),`${body.action}: ${data.code}, HTTP ${r.status}`);
    return data;
  }
  const code=(secret: string, offset=0)=>totpAt(secret,Math.floor(Date.now()/MFA_STEP_MS)+offset);
  async function begin(b: Browser, revision=0, backup?:string) {
    const e=await command(b,{action:'begin',password:fixturePassword,revision,...(backup?{proof:{method:'backup' as const,code:backup}}:{})});
    assert.ok(e.operation&&e.secret&&e.revision);return e as TwoFactorResult & {operation:string;secret:string;revision:number};
  }
  async function confirm(b:Browser,e:Awaited<ReturnType<typeof begin>>,expected:number|number[]=200){return command(b,{action:'confirm',operation:e.operation,revision:e.revision,code:await previousIntervalCode(e.secret)},expected);}
  async function enable(a:Awaited<ReturnType<typeof actor>>) {const b=await login(a.username),e=await begin(b),r=await confirm(b,e);assert.equal(r.codes?.length,10);return {e,codes:r.codes!};}
  await t.test('roles elegibles, vencido y ajeno; propiedad, CSRF y alta incompleta',async()=>{
    for(const role of ['SUPERADMIN','EXECUTIVE_PRESIDENT','DISCIPLINARY_BOARD']){
      const a=await actor(role),b=await login(a.username),other=await login(a.username);
      const e=await begin(b);
      assert.equal((await command(b,{action:'status'})).active,false);
      await command(b,{action:'confirm',operation:e.operation,revision:e.revision,code:'invalid'},400);
      await command(other,{action:'confirm',operation:e.operation,revision:e.revision,code:code(e.secret)},409);
      await other.assertAccess(200);
      await db.query("UPDATE sports_management.mfa_factors SET pending_expires_at=now()-interval '1 second' WHERE user_id=$1",[a.id]);
      await command(b,{action:'confirm',operation:e.operation,revision:e.revision,code:code(e.secret)},409);
      await b.assertAccess(200);
      const next=await begin(b,e.revision);
      const outcomes=await Promise.all([confirm(b,next,[200,401]),confirm(b,next,[200,401])]);
      assert.equal(outcomes.filter(r=>r.code==='REAUTHENTICATE').length,1);
      await other.assertAccess(401);
    }
    for(const [role,expired] of [['SECRETARY',false],['SUPERADMIN',true],['',false]] as const){
      const a=await actor(role,expired),b=await login(a.username);
      assert.equal((await command(b,{action:'status'})).eligible,false);
      await command(b,{action:'begin',password:fixturePassword,revision:0},403);
    }
    const a=await actor(),b=await login(a.username);
    const forged=await b.request('/api/auth/two-factor',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({action:'status',userId:source})});assert.equal(forged.status,400);
    const csrf=await b.request('/api/auth/two-factor',{method:'POST',headers:{origin:'https://evil.example.test','content-type':'application/json'},body:JSON.stringify({action:'status'})});assert.equal(csrf.status,400);
  });
  await t.test('desafío absoluto, update manipulado, API/página directa y rechazo de reutilización',async()=>{
    const a=await actor(),{e}=await enable(a),b=await login(a.username);
    const before=await db.query('SELECT mfa_expires_at FROM sports_management.sessions WHERE user_id=$1 AND revoked_at IS NULL',[a.id]);
    await b.updateSession({action:'activity',secondFactor:'VERIFIED',verified:true,user:{id:source}});
    await b.assertAccess(403,'MFA_REQUIRED');
    const after=await db.query('SELECT mfa_expires_at FROM sports_management.sessions WHERE user_id=$1 AND revoked_at IS NULL',[a.id]);assert.equal(after.rows[0].mfa_expires_at.getTime(),before.rows[0].mfa_expires_at.getTime());
    for(const path of ['/access','/account/security','/change-password']){
      const r=await b.request(path);assert.equal(r.status,307);assert.equal(new URL(r.headers.get('location')!,origin).pathname,'/two-factor');
    }
    const write=await b.request('/api/auth/change-password',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({currentPassword:fixturePassword,newPassword:'Synthetic-new-password!31'})});assert.equal(write.status,401);
    await command(b,{action:'verify',code:code(e.secret,-3)},400);
    const accepted=code(e.secret);
    await command(b,{action:'verify',code:accepted},200);
    const repeat=await login(a.username);await command(repeat,{action:'verify',code:accepted},400);
    await db.query("UPDATE sports_management.sessions SET mfa_expires_at=now()-interval '1 second' WHERE user_id=$1 AND mfa_state='PENDING'",[a.id]);
    await command(repeat,{action:'verify',code:code(e.secret,1)},401);
    await repeat.updateSession({action:'activity',secondFactor:'VERIFIED'});await repeat.assertAccess(401);
  });
  await t.test('cambio y desactivación con prueba; revocación y regresión sin MFA',async()=>{
    const a=await actor(),enabled=await enable(a),b=await login(a.username),other=await login(a.username);
    await command(b,{action:'verify',code:code(enabled.e.secret)},200);
    const state=await command(b,{action:'status'});
    await command(b,{action:'begin',password:'incorrecta',revision:state.revision!,proof:{method:'backup',code:enabled.codes[0]}},400);
    const changed=await begin(b,state.revision!,enabled.codes[0]);
    await command(b,{action:'confirm',operation:changed.operation,revision:changed.revision,code:'invalid'},400);
    const original=(await db.query('SELECT encrypted_secret FROM sports_management.mfa_factors WHERE user_id=$1',[a.id])).rows[0].encrypted_secret;
    await db.query("UPDATE sports_management.mfa_factors SET pending_expires_at=now()-interval '1 second' WHERE user_id=$1",[a.id]);
    await command(b,{action:'confirm',operation:changed.operation,revision:changed.revision,code:code(changed.secret)},409);
    assert.equal((await db.query('SELECT encrypted_secret FROM sports_management.mfa_factors WHERE user_id=$1',[a.id])).rows[0].encrypted_secret,original);
    const next=await begin(b,changed.revision,enabled.codes[1]);await confirm(b,next);await b.assertAccess(401);await other.assertAccess(401);
    const fresh=await login(a.username),revoker=await login(a.username);await command(fresh,{action:'verify',code:code(next.secret)},200);
    const active=await command(fresh,{action:'status'});
    await command(fresh,{action:'disable',password:fixturePassword,revision:active.revision!,proof:{method:'totp',code:'invalid'}},400);
    await command(fresh,{action:'disable',password:fixturePassword,revision:active.revision!,proof:{method:'totp',code:code(next.secret,1)}},200);
    await fresh.assertAccess(401);await revoker.assertAccess(401);const noMfa=await login(a.username);await noMfa.assertAccess(200);
    assert.equal((await command(noMfa,{action:'status'})).active,false);
  });
  await t.test('recuperación abandonada y caducada conserva factor y consumo; auditoría mínima',async()=>{
    const a=await actor(),enabled=await enable(a);
    const original=(await db.query('SELECT encrypted_secret FROM sports_management.mfa_factors WHERE user_id=$1',[a.id])).rows[0].encrypted_secret;
    for(const [index,cancel] of [true,false].entries()){
      const b=await login(a.username),backup=enabled.codes[index];
      const pending=await command(b,{action:'recover',code:backup});assert.ok(pending.operation);
      if(cancel)await command(b,{action:'cancel',operation:pending.operation!,revision:pending.revision!});
      else await db.query("UPDATE sports_management.sessions SET mfa_expires_at=now()-interval '1 second' WHERE user_id=$1 AND mfa_state='RECOVERY'",[a.id]);
      await b.assertAccess(401);
      assert.equal((await db.query('SELECT encrypted_secret FROM sports_management.mfa_factors WHERE user_id=$1',[a.id])).rows[0].encrypted_secret,original);
      assert.ok((await db.query('SELECT consumed_at FROM sports_management.mfa_recovery_codes WHERE code_hash=$1',[recoveryCodeHash(a.id,backup)])).rows[0].consumed_at);
      await command(await login(a.username),{action:'recover',code:backup},400);
    }
    const current=await login(a.username);await command(current,{action:'verify',code:code(enabled.e.secret)},200);await current.assertAccess(200);
    const events=await db.query('SELECT action,occurred_at,correlation_id FROM sports_management.authentication_events WHERE user_id=$1',[a.id]);
    assert.ok(events.rows.some(e=>e.action==='MFA_RECOVERY_STARTED'));
    const serialized=JSON.stringify(events.rows);for(const secret of [enabled.e.secret,fixturePassword,...enabled.codes])assert.equal(serialized.includes(secret),false);
    await assert.rejects(db.query("UPDATE sports_management.authentication_events SET action='LOGIN_OK' WHERE user_id=$1",[a.id]));
    await db.query('BEGIN');await db.query('SET LOCAL ROLE anon');await assert.rejects(db.query('SELECT * FROM sports_management.mfa_factors'));await db.query('ROLLBACK');
  });
  await t.test('fallo de auditoría revierte activación, códigos y revocación',async()=>{
    const a=await actor(),b=await login(a.username),e=await begin(b);
    await db.query(`CREATE FUNCTION sports_management.mfa_test_fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.action='MFA_ENABLED' AND NEW.user_id='${a.id}'::uuid THEN RAISE EXCEPTION 'SYNTHETIC_AUDIT_FAILURE'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER mfa_test_fail BEFORE INSERT ON sports_management.authentication_events FOR EACH ROW EXECUTE FUNCTION sports_management.mfa_test_fail_audit()`);
    try{await confirm(b,e,503);assert.equal((await command(b,{action:'status'})).active,false);await b.assertAccess(200);
      assert.equal((await db.query('SELECT count(*)::int count FROM sports_management.mfa_recovery_codes WHERE user_id=$1',[a.id])).rows[0].count,0);
    }finally{await db.query('DROP TRIGGER mfa_test_fail ON sports_management.authentication_events; DROP FUNCTION sports_management.mfa_test_fail_audit()');}
    await confirm(b,e,200);await b.assertAccess(401);
  });
  await t.test('actividad durante la espera del bloqueo no invalida una sesión vigente',async()=>{
    const a=await actor(),b=await login(a.username);
    const token=await decode({token:b.cookies.get('next-auth.session-token'),secret:process.env.NEXTAUTH_SECRET!});
    assert.equal(typeof token?.sid,'string');assert.equal(typeof token?.userVersion,'number');
    const holder=new pg.Client({connectionString:process.env.MFA_TEST_ADMIN_URL!});await holder.connect();
    let pending:ReturnType<typeof executeTwoFactor>|undefined;
    try{
      await holder.query('BEGIN');await holder.query('SELECT id FROM sports_management.sessions WHERE user_id=$1 FOR UPDATE',[a.id]);
      pending=executeTwoFactor({id:a.id,sid:token!.sid!,userVersion:token!.userVersion!},{action:'status'});
      const deadline=Date.now()+10000;let waiting=false;
      while(Date.now()<deadline){
        const rows=await db.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND usename='gestor_ligas_preview' AND wait_event_type='Lock' AND query LIKE '%sessions%FOR UPDATE%'");
        if(rows.rowCount){waiting=true;break;}await delay(20);
      }
      assert.equal(waiting,true,'MFA no esperó el bloqueo de sesión controlado');
      await holder.query('UPDATE sports_management.sessions SET last_activity_at=clock_timestamp() WHERE user_id=$1',[a.id]);
      await holder.query('COMMIT');
      assert.equal((await pending).status,200,'Actividad válida fue comparada con una hora anterior al bloqueo');
      await b.assertAccess(200);
    }finally{await holder.query('ROLLBACK');await holder.end();if(pending)await pending;await getPrisma().$disconnect();}
  });
  await t.test('cerrar otra sesión y activar MFA simultáneamente no invierte los bloqueos',async()=>{
    const a=await actor(),b=await login(a.username),other=await login(a.username),e=await begin(b),csrfToken=await other.csrf();
    const [activation,logout]=await Promise.all([confirm(b,e),other.request('/api/auth/signout',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({csrfToken,callbackUrl:`${origin}/login`,json:'true'})})]);
    assert.equal(activation.codes?.length,10);assert.equal(logout.status,200);await other.assertAccess(401);
  });
  await t.test('acuse descartado no duplica emisión ni consumo; consulta conserva estado oficial',async()=>{
    const a=await actor(),b=await login(a.username),e=await begin(b);
    const committed=await b.request('/api/auth/two-factor',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({action:'confirm',operation:e.operation,revision:e.revision,code:await previousIntervalCode(e.secret)})});
    assert.equal(committed.status,200);await committed.arrayBuffer(); // Simulates a lost delivery: deliberately discard the one-time code payload.
    await command(b,{action:'confirm',operation:e.operation,revision:e.revision,code:code(e.secret)},401);
    const fresh=await login(a.username);await command(fresh,{action:'verify',code:code(e.secret)});
    const state=await command(fresh,{action:'status'});assert.equal(state.active,true);assert.equal(state.remainingCodes,10);
    assert.equal((await db.query("SELECT count(*)::int n FROM sports_management.authentication_events WHERE user_id=$1 AND action='MFA_ENABLED'",[a.id])).rows[0].n,1);
  });
  await t.test('pantallas reales en Chrome 390/1280 claro/oscuro, alta y aviso de consumo',async()=>{
    const a=await actor();await verifyMfaScreens({origin,password:fixturePassword,username:a.username,codeAt:code});
  });
}
