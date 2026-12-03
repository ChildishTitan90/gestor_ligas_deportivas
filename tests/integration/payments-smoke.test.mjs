import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import { launchChrome } from '../e2e/chrome-session.mjs';
import { paymentSubmissionJourney } from '../e2e/payment-submission-journey.mjs';
import { manualPaymentAcceptance } from './manual-payment-acceptance.mjs';
import { uploadReceiptWithRecovery } from './payment-upload-recovery.mjs';

// PDGLD-179 reutiliza la regresión de PDGLD-177/178 y añade aceptación por riesgos.
test('pagos reales PDGLD-179: sesión, PostgreSQL, RLS y Storage privado', { timeout: 720000 }, async t => {
  assert.equal(process.env.BILLING_ISOLATED, '1');
  assert.equal(process.env.PAYMENT_STORAGE_REAL_TEST, '1');
  const target = new URL(process.env.BILLING_ADMIN_URL);
  assert.equal(target.hostname, '127.0.0.1'); assert.match(target.pathname, /^\/pdgld48_test_[a-f0-9]{16}$/);
  assert.equal(new URL(process.env.SUPABASE_URL).hostname, 'loaztwwpwsaqzdtdtvvj.supabase.co');
  const fixture = JSON.parse(readFileSync(process.env.BILLING_MANIFEST, 'utf8'));
  const db = new pg.Client({ connectionString: target.href }); await db.connect();
  const origin = process.env.NEXTAUTH_URL;
  const storage = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_STORAGE_SERVER_KEY, { auth: { persistSession: false } });
  const ownedOperations = new Set();
  const ownedStorageKeys = new Set();
  let browser;
  async function login(username) {
    const jar = new Map();
    const take = response => { for (const line of response.headers.getSetCookie()) { const [name, ...value] = line.split(';')[0].split('='); jar.set(name, value.join('=')); } };
    const csrf = await fetch(origin + '/api/auth/csrf'); take(csrf);
    const response = await fetch(origin + '/api/auth/callback/credentials', { method: 'POST', redirect: 'manual',
      headers: { origin, cookie: [...jar].map(v => v.join('=')).join('; '), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrfToken: (await csrf.json()).csrfToken, email: username, password: fixture.password, json: 'true', callbackUrl: origin + '/access' }),
    }); take(response); assert.ok(jar.get('next-auth.session-token'));
    return [...jar].map(v => v.join('=')).join('; ');
  }
  async function post(path, body, cookie) {
    const request = async () => {
      const r = await fetch(origin + path, { method: 'POST', headers: { origin, cookie, ...(body instanceof FormData ? {} : { 'content-type': 'application/json' }) }, body: body instanceof FormData ? body : JSON.stringify(body) });
      return r.json();
    };
    return path === '/api/billing/payments/receipts' ? uploadReceiptWithRecovery(request,db,body.get('operationId')) : request();
  }
  try {
    await db.query("SELECT set_config('app.user_id',$1,false),set_config('app.reason','Humo sintético PDGLD-178',false)", [fixture.users.treasury176]);
    // Upgrade real desde la asignación anterior; fixture exclusivamente en esta BD desechable.
    await db.query('BEGIN');
    try {
      await db.query('SELECT pg_advisory_xact_lock(54,2026)');
      await db.query("INSERT INTO sports_management.audit_logs(id,user_id,action,table_name,reason) VALUES('54000000-0000-4000-8000-000000000051',$1,'INSTALL','seed_permission_matrix','Fixture sintética de matriz anterior')",[fixture.users.treasury176]);
      await db.query("DELETE FROM sports_management.role_permissions rp USING sports_management.roles r,sports_management.permissions p WHERE rp.role_id=r.id AND rp.permission_id=p.id AND r.code='TREASURER' AND p.module='payment-submissions'");
      await db.query("INSERT INTO sports_management.role_permissions(role_id,permission_id,context_only) SELECT r.id,p.id,false FROM sports_management.roles r CROSS JOIN sports_management.permissions p WHERE r.code='SECRETARY' AND ((p.module='payment-submissions' AND p.action IN ('READ','APPROVE')) OR (p.module='billing' AND p.action='READ')) ON CONFLICT DO NOTHING");
      await db.query('SELECT sports_management.install_treasury_transfer_review_permissions()');
      const grants=()=>db.query("SELECT r.code,p.action FROM sports_management.role_permissions rp JOIN sports_management.roles r ON r.id=rp.role_id JOIN sports_management.permissions p ON p.id=rp.permission_id WHERE r.code IN ('TREASURER','SECRETARY') AND p.module='payment-submissions' ORDER BY r.code,p.action");
      assert.deepEqual((await grants()).rows,[{code:'TREASURER',action:'APPROVE'},{code:'TREASURER',action:'READ'}]);
      assert.equal((await db.query("SELECT count(*)::int n FROM sports_management.role_permissions rp JOIN sports_management.roles r ON r.id=rp.role_id JOIN sports_management.permissions p ON p.id=rp.permission_id WHERE r.code='SECRETARY' AND p.module='billing'")).rows[0].n,0,'Secretaría deja de consultar cargos');
      await db.query("DELETE FROM sports_management.role_permissions rp USING sports_management.roles r,sports_management.permissions p WHERE rp.role_id=r.id AND rp.permission_id=p.id AND r.code='TREASURER' AND p.module='payment-submissions' AND p.action='APPROVE'");
      await db.query('SELECT sports_management.install_payment_submission_permissions(),sports_management.install_treasury_transfer_review_permissions()');
      assert.deepEqual((await grants()).rows,[{code:'TREASURER',action:'READ'}],'Repetir instaladores no restaura revocaciones ni Secretaría');
      assert.equal((await db.query("SELECT has_function_privilege('gestor_ligas_preview','sports_management.install_treasury_transfer_review_permissions()','EXECUTE') allowed")).rows[0].allowed,false);
    } finally { await db.query('ROLLBACK'); }
    console.log('Permisos: migración de Secretaría a Tesorería, instaladores repetibles sin restaurar revocaciones y función privada al perfil limitado.');
    const [{ id: chargeId }] = (await db.query(`INSERT INTO sports_management.charges(season_id,club_id,charge_concept_id,amount,issued_on,due_on,period_start_date,period_end_date,created_by)
      SELECT $1,$2,id,'500.00',current_date,current_date+10,$3::date,$3::date+6,$4 FROM sports_management.charge_concepts WHERE code='VENUE' RETURNING id`, [fixture.season, fixture.clubs[0], fixture.start, fixture.users.treasury176])).rows;
    const treasury = await login('treasury176'), delegate = await login('delegate176');
    const pdf = await PDFDocument.create(); pdf.addPage().drawText('COMPROBANTE FICTICIO PDGLD-178 - SIN VALOR FISCAL'); const bytes = await pdf.save();
    const day = (await db.query("SELECT (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date::text AS paid_on")).rows[0].paid_on;
    if(process.env.PAYMENT_ACCEPTANCE_ONLY==='1') {
      await manualPaymentAcceptance({t,db,origin,fixture,bytes,storage,ownedOperations,ownedStorageKeys,login});
      return;
    }
    const make = (action, expectedBalance, amount, paymentId) => {
      const operationId = randomUUID(); ownedOperations.add(operationId);
      return { action, operationId, chargeId, expectedBalance, reason: 'Humo sintético PDGLD-178',
        ...(paymentId ? { paymentId } : {}), ...(action === 'REVERSE' ? {} : { payment: { amount, paidOn: day, method: 'TRANSFER', externalReference: 'REFERENCIA-FICTICIA', receiptFileId: operationId } }),
      };
    };
    async function upload(command) {
      const data = new FormData(); for (const name of ['operationId', 'chargeId', 'action']) data.set(name, command[name]);
      data.set('file', new File([bytes], 'Comprobante-ficticio.pdf', { type: 'application/pdf' }));
      assert.deepEqual(await post('/api/billing/payments/receipts', data, treasury), { fileId: command.operationId });
    }
    const command = make('REGISTER', '500.00', '125.50');
    assert.equal((await post('/api/billing/payments', command, delegate)).code, 'FORBIDDEN');
    await upload(command);
    const first = await post('/api/billing/payments', command, treasury);
    assert.equal(first.status, 'CONFIRMED'); assert.equal(first.currentBalance, '374.50');
    assert.deepEqual(await post('/api/billing/payments/operation', command, treasury), first);
    assert.deepEqual(await post('/api/billing/payments', command, treasury), first);
    assert.equal((await post('/api/billing/payments', { ...command, reason: 'Cambio de contenido' }, treasury)).code, 'OPERATION_KEY_REUSED');
    assert.equal((await fetch(`${origin}/api/billing/payments/${command.operationId}/receipt`, { headers: { cookie: delegate } })).status, 403);
    const download = await fetch(`${origin}/api/billing/payments/${command.operationId}/receipt`, { headers: { cookie: treasury } });
    assert.equal(download.status, 200); assert.deepEqual(Buffer.from(await download.arrayBuffer()), Buffer.from(bytes));
    const replacement = make('REPLACE', '374.50', '100.25', command.operationId); await upload(replacement);
    assert.equal((await post('/api/billing/payments', replacement, treasury)).currentBalance, '399.75');
    const reversal = make('REVERSE', '399.75', null, replacement.operationId);
    assert.equal((await post('/api/billing/payments', reversal, treasury)).currentBalance, '500.00');
    assert.equal((await db.query('SELECT count(*)::int n FROM sports_management.payments WHERE charge_id=$1', [chargeId])).rows[0].n, 2);
    assert.equal((await db.query('SELECT count(*)::int n FROM sports_management.payment_voids')).rows[0].n, 2);
    console.log('HTTP real: parcial, reintento/consulta, clave distinta rechazada, descarga privada, reemplazo y reversión confirmados.');

    browser = await launchChrome(origin + '/login');
    await browser.command('Network.enable');
    const clientErrors = [];
    browser.socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') clientErrors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') clientErrors.push(message.params.args.map(arg => arg.value ?? arg.description ?? '').join(' '));
    });
    await browser.command('Runtime.enable');
    for (const item of treasury.split('; ')) { const [name, ...value] = item.split('='); await browser.command('Network.setCookie', { name, value: value.join('='), url: origin, httpOnly: true, sameSite: 'Lax' }); }
    const wait = async expression => { const until = Date.now() + 60000; while (Date.now() < until) { if (await browser.evaluate(expression)) return; await new Promise(r => setTimeout(r, 100)); } throw Error('Vista no preparada: ' + expression + '\n' + await browser.evaluate("document.querySelector('dialog[open]')?.innerText.slice(-1500)") + '\n' + clientErrors.join('\n').slice(-4000)); };
    const click = label => browser.evaluate(`(()=>{const button=[...document.querySelectorAll('main button')].find(e=>e.textContent.trim()===${JSON.stringify(label)} && e.getClientRects().length);button.focus();button.click();})()`);
    const set = (name, value) => browser.evaluate(`(()=>{const e=document.querySelector('dialog[open] [name="${name}"]');Object.getOwnPropertyDescriptor(e instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await browser.command('Page.navigate', { url: `${origin}/treasury/charges/${chargeId}` });
    await wait("document.querySelector('main')?.innerText.includes('Movimientos de pago') && document.readyState==='complete'");
    // Esperar la hidratación efectiva, no solo el HTML de servidor.
    await wait("!![...document.querySelectorAll('main button')].find(e=>e.textContent==='Registrar pago' && Object.keys(e).some(k=>k.startsWith('__reactProps')))");
    console.log('Chrome: detalle hidratado, iniciando captura de pago.');
    await click('Registrar pago'); await wait("!!document.querySelector('dialog[open]')");
    await wait("document.activeElement?.textContent==='Cancelar'");
    await click('Cancelar'); await wait("!document.querySelector('dialog[open]')");
    await click('Registrar pago'); await wait("!!document.querySelector('dialog[open]')");
    await wait("document.activeElement?.textContent==='Cancelar'");
    await click('Revisar pago'); await wait("document.querySelector('dialog[open] [name=amount]')?.getAttribute('aria-invalid')==='true'");
    await wait("document.activeElement?.getAttribute('name')==='amount'");
    assert.equal(await browser.evaluate("document.activeElement?.getAttribute('name')"), 'amount');
    await set('amount', '50.10'); await set('paidOn', day); await set('reason', 'Recorrido real de interfaz');
    await browser.evaluate(`(()=>{const input=document.getElementById('payment-receipt'),data=new DataTransfer();data.items.add(new File([Uint8Array.from(atob(${JSON.stringify(Buffer.from(bytes).toString('base64'))}),x=>x.charCodeAt(0))],'Comprobante-ficticio.pdf',{type:'application/pdf'}));input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await click('Revisar pago'); await wait("document.querySelector('dialog[open]')?.innerText.includes('Saldo estimado después del movimiento: MXN 449.90')");
    await wait("document.activeElement?.textContent==='Revisa antes de confirmar'");
    assert.equal(await browser.evaluate("document.activeElement?.textContent"), 'Revisa antes de confirmar');
    for (const width of [390, 1440]) for (const theme of ['light', 'dark']) {
      await browser.command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 });
      await browser.evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
      assert.equal(await browser.evaluate("document.querySelector('dialog[open]').scrollWidth <= document.querySelector('dialog[open]').clientWidth"), true, `Diálogo sin desborde ${width}/${theme}`);
    }
    // Corte de transporte después de recibir la respuesta del commit real.
    await browser.evaluate("(()=>{const realFetch=window.fetch.bind(window);let lose=true;window.fetch=async(...args)=>{const response=await realFetch(...args);if(lose&&args[0]==='/api/billing/payments'){lose=false;throw Error('Respuesta perdida deliberadamente en el humo');}return response;};})()");
    await browser.evaluate("document.querySelector('dialog[open] button.primary-action').focus()");
    assert.equal(await browser.evaluate("document.activeElement?.textContent.trim()"), 'Registrar pago');
    await browser.command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
    await browser.command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await wait("document.querySelector('dialog[open]')?.innerText.includes('Resultado pendiente de confirmar')");
    await click('Consultar resultado');
    await wait("document.querySelector('dialog[open]')?.innerText.includes('Pago registrado y confirmado')");
    const row = (await db.query('SELECT id FROM sports_management.payments WHERE charge_id=$1 AND amount=50.10', [chargeId])).rows[0];
    assert.ok(row); ownedOperations.add(row.id);
    assert.deepEqual(clientErrors.filter(value => /hydrat|uncaught|TypeError|ReferenceError/i.test(value)), [], 'Sin errores de hidratación o ejecución');
    console.log('Chrome con backend real: cancelación, foco de validación/revisión, comprobante, saldo estimado y acuse usando teclado; geometría 390/1440 y temas claro/oscuro. Sin capturas.');
    await paymentSubmissionJourney({browser,origin,fixture,db,bytes,chargeId,day,treasury,delegate,login,post,ownedOperations});
    await browser.close(); browser = null;
    await manualPaymentAcceptance({t,db,origin,fixture,bytes,storage,ownedOperations,ownedStorageKeys,login});
  } finally {
    try {
    if (browser) await browser.close();
    // Solo objetos de ESTA ejecución en BD desechable y bucket de pruebas.
    const files = (await db.query('SELECT id,storage_key FROM sports_management.files')).rows;
    const prefix = `payment-receipts/v1/${fixture.league}/`;
    const own = files.filter(f => f.storage_key.startsWith(prefix) && (ownedOperations.has(f.id) || f.storage_key.includes(`/${fixture.users.treasury176}/`)));
    const keys = [...new Set([...own.map(f => f.storage_key), ...ownedStorageKeys])];
    assert.ok(keys.every(key => key.startsWith(prefix)), 'Solo limpiar objetos del ámbito sintético de esta ejecución');
    if (keys.length) { const cleaned = await storage.storage.from('comprobantes-pagos').remove(keys); assert.equal(cleaned.error, null, 'Limpieza únicamente de comprobantes sintéticos propios, incluidos pendientes sin metadata'); }
    } finally { await db.end(); }
  }
});
