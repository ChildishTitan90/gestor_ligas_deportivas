import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';

export async function paymentSubmissionJourney({browser,origin,fixture,db,bytes,chargeId,day,treasury,delegate,login,post,ownedOperations}){
  const secretary=await login('secretary176'),other=await login('other176');
  const upload=async(command,contents=bytes,mime='application/pdf')=>{const body=new FormData();body.set('action','SUBMIT');body.set('chargeId',chargeId);body.set('operationId',command.operationId);body.set('file',new File([contents],mime==='application/pdf'?'Transferencia-ficticia.pdf':'Comprobante-ficticio.png',{type:mime}));assert.deepEqual(await post('/api/billing/payments/receipts',body,delegate),{fileId:command.operationId});};
  const make=()=>{const operationId=randomUUID();ownedOperations.add(operationId);return {operationId,chargeId,amount:'100.20',paidOn:day,externalReference:'REFERENCIA-FICTICIA-DELEGADO',reason:'Transferencia sintética para revisión',receiptFileId:operationId};};
  const attempts=[make(),make()];for(const intent of attempts)await upload(intent);
  const concurrent=await Promise.all(attempts.map(intent=>post('/api/billing/submissions',intent,delegate)));
  assert.equal(concurrent.filter(r=>r.status==='CONFIRMED').length,1,'Solo un envío simultáneo entra en revisión');
  const winner=concurrent.findIndex(r=>r.status==='CONFIRMED'),command=attempts[winner],blockedSubmission=attempts[1-winner],first=concurrent[winner];
  assert.deepEqual(concurrent[1-winner],{status:'REJECTED',code:'TRANSFER_PENDING'});
  assert.equal(first.status,'CONFIRMED');assert.equal(first.submissionStatus,'PENDING');assert.equal(first.balance,'449.90');
  assert.equal((await post('/api/billing/submissions?consult=1',command,delegate)).submissionId,command.operationId);
  assert.equal((await post('/api/billing/submissions',{...command,reason:'Datos distintos'},delegate)).code,'OPERATION_KEY_REUSED');
  await upload(command); // Recuperar la misma intención no crea otro envío ni otro archivo.
  assert.deepEqual(await post('/api/billing/submissions',blockedSubmission,delegate),{status:'REJECTED',code:'TRANSFER_PENDING'});
  assert.equal((await db.query("SELECT count(*)::int n FROM sports_management.payment_submissions WHERE charge_id=$1 AND status='PENDING'",[chargeId])).rows[0].n,1);
  await assert.rejects(db.query("INSERT INTO sports_management.payment_submissions(id,charge_id,submitted_by,input_hash,amount,paid_on,external_reference,receipt_file_id,reason) VALUES($1,$2,$3,'synthetic-direct-sql',100.20,$4,'SQL-UNIQUE',$1,'Fixture SQL para índice único')",[blockedSubmission.operationId,chargeId,fixture.users.delegate176,day]),error=>error.code==='23505'&&error.constraint==='payment_submissions_one_pending_per_charge');
  const forbiddenUpload=make(),blockedBody=new FormData();blockedBody.set('action','SUBMIT');blockedBody.set('chargeId',chargeId);blockedBody.set('operationId',forbiddenUpload.operationId);blockedBody.set('file',new File([bytes],'No-subir.pdf',{type:'application/pdf'}));
  assert.equal((await post('/api/billing/payments/receipts',blockedBody,delegate)).code,'TRANSFER_PENDING');
  assert.equal((await db.query('SELECT count(*)::int n FROM sports_management.files WHERE id=$1',[forbiddenUpload.operationId])).rows[0].n,0,'El bloqueo evita subir/registrar otro archivo');
  const pendingCard={operationId:randomUUID(),chargeId,amount:'1.00',cardId:'demo-visa-credit'};
  const cardBlocked={status:'REJECTED',code:'TRANSFER_PENDING'};
  assert.deepEqual(await post('/api/billing/card-demo',pendingCard,delegate),cardBlocked);
  assert.deepEqual(await post('/api/billing/card-demo',pendingCard,delegate),cardBlocked);
  assert.equal((await db.query("SELECT count(*)::int n FROM sports_management.audit_logs WHERE action='CARD_DEMO_PAYMENT' AND entity_id=$1 AND new_data->>'status'='CONFIRMED'",[chargeId])).rows[0].n,0,'Pendiente no registra otra tarjeta');
  const review={operationId:randomUUID(),submissionId:command.operationId,decision:'APPROVED',reason:'Transferencia cotejada: dato de prueba'};
  assert.equal((await post('/api/billing/submissions/review',review,delegate)).code,'FORBIDDEN');
  assert.equal((await post('/api/billing/submissions/review',review,secretary)).code,'FORBIDDEN');
  assert.equal((await post('/api/billing/submissions/review',review,other)).code,'FORBIDDEN');
  assert.equal((await fetch(`${origin}/api/billing/submissions/${command.operationId}/receipt`,{headers:{cookie:other}})).status,403);
  assert.equal((await fetch(`${origin}/api/billing/submissions/${command.operationId}/receipt`,{headers:{cookie:secretary}})).status,403);
  assert.equal((await fetch(`${origin}/api/billing/submissions/${command.operationId}/receipt`,{headers:{cookie:treasury}})).status,200);
  assert.equal((await fetch(`${origin}/api/billing/submissions/${command.operationId}/receipt`,{headers:{cookie:treasury,'X-Expected-Actor-Id':fixture.users.delegate176}})).status,403,'Una vista de otra identidad no recupera el archivo');
  const outcomes=await Promise.all([post('/api/billing/submissions/review',review,treasury),post('/api/billing/submissions/review',review,treasury)]);
  for(const response of outcomes){assert.equal(response.status,'CONFIRMED');assert.equal(response.balance,'349.70');}
  assert.equal((await post('/api/billing/submissions/review?consult=1',review,treasury)).paymentId,review.operationId);
  assert.equal((await db.query('SELECT count(*)::int n FROM sports_management.payments WHERE receipt_file_id=$1',[command.operationId])).rows[0].n,1);
  assert.equal((await db.query('SELECT reviewed_by FROM sports_management.payment_submissions WHERE id=$1',[command.operationId])).rows[0].reviewed_by,fixture.users.treasury176);
  assert.deepEqual(await post('/api/billing/card-demo',pendingCard,delegate),cardBlocked,'La intención rechazada no se aplica después de revisar');
  assert.deepEqual(await post('/api/billing/submissions',blockedSubmission,delegate),{status:'REJECTED',code:'TRANSFER_PENDING'},'El perdedor no aparece como envío nuevo después de resolver el primero');
  console.log('Transferencias HTTP: pendiente no reduce saldo; Tesorería aplica una sola vez bajo concurrencia; delegado, Secretaría y Tesorería de otra liga denegados.');

  const wait=async(expression,label=expression)=>{const deadline=Date.now()+60000;while(Date.now()<deadline){if(await browser.evaluate(expression))return;await new Promise(r=>setTimeout(r,100));}throw Error(label+'\n'+await browser.evaluate("document.querySelector('dialog[open]')?.innerText?.slice(-1200)"));};
  const click=async label=>{const selector=`[...document.querySelectorAll('main button,main a')].find(e=>e.textContent.trim()===${JSON.stringify(label)}&&e.getClientRects().length)`;await wait(`!!(${selector})`,label);await browser.evaluate(`(()=>{const e=${selector};e.focus();e.click();})()`);};
  const set=async(name,value)=>browser.evaluate(`(()=>{const e=document.querySelector('dialog[open] [name="${name}"]');Object.getOwnPropertyDescriptor(e instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  const identify=async(cookie,path)=>{const destination=origin+path;const samePage=await browser.evaluate(`location.href===${JSON.stringify(destination)}`);await browser.command('Network.clearBrowserCookies');for(const pair of cookie.split('; ')){const [name,...value]=pair.split('=');await browser.command('Network.setCookie',{name,value:value.join('='),url:origin,httpOnly:true,sameSite:'Lax'});}if(samePage)await browser.command('Page.reload',{ignoreCache:true});else await browser.command('Page.navigate',{url:destination});await wait(`document.readyState==='complete'&&location.href===${JSON.stringify(destination)}&&!!document.querySelector('main h1')`);};
  await identify(delegate,`/treasury/charges/${chargeId}`);
  await wait("!![...document.querySelectorAll('main button')].find(e=>e.textContent==='Informar transferencia'&&Object.keys(e).some(k=>k.startsWith('__reactProps')))");
  assert.equal(await browser.evaluate("!!document.getElementById('transfer-history')&&!document.getElementById('card-demo-history')"),true,'Transferencia existente sin historial vacío de tarjetas');
  const before=(await db.query('SELECT count(*)::int n FROM sports_management.payments')).rows[0].n;
  await click('Pagar con tarjeta');await wait("!!document.querySelector('dialog[open]')");
  assert.equal(await browser.evaluate("document.querySelector('dialog[open]').innerText.includes('Modo de pruebas') && document.querySelector('dialog[open]').innerText.includes('No se realizarán cobros reales')"),true);
  await click('Agregar tarjeta');await wait("!!document.querySelector('[name=demo-number]')");
  await set('demo-number','4242424242424242');await set('demo-expiry','1230');
  await browser.evaluate("document.querySelector('[name=demo-cvv]').focus()");
  await wait("document.querySelector('.payment-demo-card')?.dataset.back==='true'");
  await set('demo-cvv','123');
  await browser.evaluate("document.querySelector('[name=demo-number]').focus()");
  await wait("document.querySelector('.payment-demo-card')?.dataset.back==='false'");
  await browser.command('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('.payment-demo-card')).transitionDuration"),'0s');
  await browser.command('Emulation.setEmulatedMedia',{features:[]});
  for(const width of [390,1440])for(const theme of ['light','dark']){
    await browser.command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768});await browser.evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
    assert.equal(await browser.evaluate("document.querySelector('dialog[open]').scrollWidth<=document.querySelector('dialog[open]').clientWidth"),true);
  }
  await click('Usar tarjeta');await wait("!document.querySelector('[name=demo-number]')");await set('amount','25.10');
  await click('Revisar pago');await wait("document.querySelector('dialog[open]')?.innerText.includes('Revisa tu pago')");
  await browser.evaluate("(()=>{const realFetch=window.fetch.bind(window);let lose=true;window.fetch=async(...args)=>{const response=await realFetch(...args);if(args[0]==='/api/billing/card-demo'){window.demoPayload=JSON.parse(args[1].body);if(lose){lose=false;throw Error('Pérdida deliberada del acuse de demo');}}return response;};})()");
  await click('Pagar');await wait("document.querySelector('dialog[open]')?.innerText.includes('Consultar resultado')");await click('Consultar resultado');await wait("document.querySelector('dialog[open]')?.innerText.includes('Pago aprobado')");
  assert.deepEqual((await browser.evaluate('Object.keys(window.demoPayload)')).sort(),['amount','cardId','chargeId','operationId']);
  const shared=(await db.query("SELECT count(*)::int n FROM sports_management.audit_logs WHERE action='CARD_DEMO_PAYMENT' AND entity_id=$1 AND new_data->>'status'='CONFIRMED'",[chargeId])).rows[0].n;
  assert.equal(shared,1,'El acuse compartido no se duplica al recuperar la respuesta');
  assert.equal((await db.query('SELECT count(*)::int n FROM sports_management.payments')).rows[0].n,before,'La tarjeta de demo no crea movimientos financieros');
  const saved=await browser.evaluate(`localStorage.getItem('billing-demo-cards:${fixture.users.delegate176}')`);
  assert.deepEqual(JSON.parse(saved),['demo-visa-credit']);assert.ok(!saved.includes('4242424242424242')&&!saved.includes('cvv'));
  await click('Cerrar');await wait("!document.querySelector('dialog[open]')");
  await click('Pagar con tarjeta');await wait("document.getElementById('demo-saved-card')?.value.includes('4242')");await click('Cancelar');
  console.log('Tarjeta: giro frente/CVV, movimiento reducido, 390/1440 y temas, referencia ficticia recuperada, acuse compartido idempotente tras respuesta perdida; ningún cobro ni PAN/CVV persistidos.');

  await click('Informar transferencia');await wait("!!document.querySelector('dialog[open]')");
  await set('amount','10.20');await set('paidOn',day);await set('externalReference','TRANSFERENCIA-UI-FICTICIA');await set('reason','Recorrido delegado a Tesorería');
  await wait("[...document.querySelectorAll('main button')].find(b=>b.textContent==='Pagar con tarjeta')?.disabled===true");
  await click('Continuar');await wait("!!document.querySelector('dialog[open] [name=receipt]')");
  await browser.evaluate(`(()=>{const input=document.querySelector('dialog[open] [name=receipt]'),data=new DataTransfer();data.items.add(new File([Uint8Array.from(atob(${JSON.stringify(Buffer.from(bytes).toString('base64'))}),x=>x.charCodeAt(0))],'Comprobante-ficticio.pdf',{type:'application/pdf'}));input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await click('Continuar');await wait("document.querySelector('dialog[open]')?.innerText.includes('Revisa tu transferencia')");await click('Enviar a Tesorería');
  await wait("document.querySelector('dialog[open]')?.innerText.includes('Tesorería recibió tu comprobante')");
  assert.equal(await browser.evaluate("[...document.querySelectorAll('main button')].find(b=>b.textContent==='Pagar con tarjeta')?.disabled"),true,'El acuse no habilita la tarjeta mientras se actualiza la página');
  const pending=(await db.query("SELECT id FROM sports_management.payment_submissions WHERE external_reference='TRANSFERENCIA-UI-FICTICIA'")).rows[0];assert.ok(pending);ownedOperations.add(pending.id);
  await click('Cerrar');
  await identify(delegate,`/treasury/charges/${chargeId}`);
  await wait("document.querySelector('main')?.innerText.includes('Transferencia por revisar')");
  assert.equal(await browser.evaluate("[...document.querySelectorAll('main button')].find(b=>b.textContent==='Informar transferencia')?.disabled"),true,'No permite otro comprobante mientras está pendiente');
  assert.equal(await browser.evaluate("[...document.querySelectorAll('main button')].find(b=>b.textContent==='Pagar con tarjeta')?.disabled"),true,'El bloqueo persiste al recargar');
  const afterProof={...pendingCard,operationId:randomUUID()};
  assert.deepEqual(await post('/api/billing/card-demo',afterProof,delegate),cardBlocked,'Un envío desde otra pestaña tampoco paga');
  await identify(treasury,`/treasury/charges/${chargeId}`);
  await wait("!![...document.querySelectorAll('main button')].find(e=>e.textContent==='Revisar comprobante')");
  assert.equal(await browser.evaluate("[...document.querySelectorAll('main a')].some(e=>e.getAttribute('href')?.includes('/api/billing/submissions/'))"),false,'El detalle revisa y consulta sin abrir archivos en otra pestaña');
  await wait("!!document.querySelector('nav a[href=\"/treasury/payments\"]')");
  await identify(treasury,'/treasury/payments');
  await wait("!![...document.querySelectorAll('main button')].find(e=>e.textContent==='Revisar comprobante'&&Object.keys(e).some(k=>k.startsWith('__reactProps')))");
  assert.equal(await browser.evaluate("[...document.querySelectorAll('main a')].some(a=>a.getAttribute('href')?.includes('/api/billing/submissions/'))"),false,'La bandeja no abre comprobantes en otra pestaña');
  const pagesBefore=(await browser.command('Target.getTargets')).targetInfos.filter(t=>t.type==='page').length;
  await browser.evaluate("(()=>{const realFetch=window.fetch.bind(window);window.failReceiptPreview=true;window.fetch=(...args)=>{if(window.failReceiptPreview&&String(args[0]).includes('/api/billing/submissions/')&&String(args[0]).endsWith('/receipt'))return Promise.resolve(new Response('{}',{status:503,headers:{'Content-Type':'application/json'}}));return realFetch(...args);};})()");
  await click('Revisar comprobante');await wait("document.querySelector('dialog[open]')?.innerText.includes('No se pudo mostrar el comprobante')");
  await set('reason','Captura conservada al reintentar');await browser.evaluate('window.failReceiptPreview=false');await click('Reintentar vista previa');
  await wait("document.querySelector('dialog[open] iframe')?.getAttribute('src').startsWith('blob:')");
  assert.equal(await browser.evaluate("document.querySelector('dialog[open] textarea[name=reason]').value"),'Captura conservada al reintentar');
  assert.equal((await browser.command('Target.getTargets')).targetInfos.filter(t=>t.type==='page').length,pagesBefore,'Vista previa dentro de la misma pestaña');
  assert.equal(await browser.evaluate("document.querySelector('dialog[open] textarea[name=reason]').placeholder.includes('cotejados')"),true);
  const pickDecision=async label=>{await browser.evaluate(`document.getElementById('decision-${pending.id}').click()`);await wait(`!![...document.querySelectorAll('[role=option]')].find(e=>e.textContent.trim()===${JSON.stringify(label)})`);await browser.evaluate(`[...document.querySelectorAll('[role=option]')].find(e=>e.textContent.trim()===${JSON.stringify(label)}).click()`);};
  await pickDecision('Rechazar comprobante');await wait("document.querySelector('dialog[open] textarea[name=reason]').placeholder.includes('no coincide')");
  assert.equal(await browser.evaluate("document.querySelector('dialog[open] textarea[name=reason]').value"),'Captura conservada al reintentar','Cambiar decisión no borra el motivo');
  await pickDecision('Aprobar y registrar pago');
  for(const width of [390,1440])for(const theme of ['light','dark']){
    await browser.command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768});await browser.evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
    assert.equal(await browser.evaluate("document.querySelector('dialog[open]').scrollWidth<=document.querySelector('dialog[open]').clientWidth"),true);
  }
  await set('reason','Comprobado en recorrido de demostración');await click('Revisar decisión');
  await click('Aprobar y registrar pago');await wait("document.querySelector('dialog[open]')?.innerText.includes('Aprobado: pago registrado')");
  assert.equal((await db.query('SELECT status FROM sports_management.payment_submissions WHERE id=$1',[pending.id])).rows[0].status,'APPROVED');
  await click('Cerrar');
  console.log('Chrome real: delegado informa transferencia; Tesorería ve bandeja, revisa y recibe acuse de aprobación persistido.');
  await identify(delegate,`/treasury/charges/${chargeId}`);
  await wait("[...document.querySelectorAll('main button')].find(b=>b.textContent==='Pagar con tarjeta')?.disabled===false");
  const png=await sharp({create:{width:1,height:1,channels:3,background:'#ffffff'}}).png().toBuffer();
  const declined={...make(),amount:'1.00'};await upload(declined,png,'image/png');
  assert.equal((await post('/api/billing/submissions',declined,delegate)).submissionStatus,'PENDING');
  const declinedCard={...pendingCard,operationId:randomUUID()};
  assert.deepEqual(await post('/api/billing/card-demo',declinedCard,delegate),cardBlocked);
  await identify(treasury,'/treasury/payments');
  await wait("!![...document.querySelectorAll('main button')].find(e=>e.textContent==='Revisar comprobante'&&Object.keys(e).some(k=>k.startsWith('__reactProps')))");
  await click('Revisar comprobante');await wait("document.querySelector('dialog[open] img')?.naturalWidth===1");
  const imageUrl=await browser.evaluate("document.querySelector('dialog[open] img').src");
  await click('Ampliar imagen');assert.equal(await browser.evaluate("document.querySelector('dialog[open] [aria-pressed]').getAttribute('aria-pressed')"),'true');
  await click('Cancelar');await wait("!document.querySelector('dialog[open]')");
  assert.equal(await browser.evaluate(`fetch(${JSON.stringify(imageUrl)}).then(()=>false,()=>true)`),true,'Cerrar revoca el Blob privado');
  await wait("document.activeElement?.textContent==='Revisar comprobante'");
  console.log('Vista previa: PDF/PNG privados en el diálogo, fallo de transporte y reintento conservan motivo; placeholders por decisión, zoom, Blob revocado, foco, 390/1440 y temas. Sin pestañas nuevas.');
  const beforeRejection=(await db.query('SELECT count(*)::int n FROM sports_management.payments WHERE charge_id=$1',[chargeId])).rows[0].n;
  assert.equal((await post('/api/billing/submissions/review',{operationId:randomUUID(),submissionId:declined.operationId,decision:'REJECTED',reason:'Comprobante de prueba rechazado para probar desbloqueo'},treasury)).submissionStatus,'REJECTED');
  assert.equal((await db.query('SELECT count(*)::int n FROM sports_management.payments WHERE charge_id=$1',[chargeId])).rows[0].n,beforeRejection,'Rechazar no registra ni elimina pagos');
  await identify(delegate,`/treasury/charges/${chargeId}`);await wait("!![...document.querySelectorAll('main [role=status]')].find(e=>e.querySelector('h2')?.textContent==='Comprobante rechazado')");
  assert.equal(await browser.evaluate("[...document.querySelectorAll('main button')].find(b=>b.textContent==='Enviar otro comprobante')?.disabled"),false,'Tras rechazo se habilita un envío corregido');
  assert.equal(await browser.evaluate("(()=>{const e=[...document.querySelectorAll('main [role=status]')].find(e=>e.querySelector('h2')?.textContent==='Comprobante rechazado');return e.innerText.includes('Motivo de Tesorería: Comprobante de prueba rechazado para probar desbloqueo')&&e.innerText.includes('no acreditó un pago')&&e.innerText.includes('Tu saldo sigue pendiente')&&document.querySelector('#transfer-history').parentElement.innerText.includes('Motivo del rechazo');})()"),true,'El rechazo explica motivo, efecto en saldo y siguiente acción fuera del historial');
  for(const width of [390,1440])for(const theme of ['light','dark']){
    await browser.command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width===390});
    await browser.evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
    assert.equal(await browser.evaluate("(()=>{const e=[...document.querySelectorAll('main [role=status]')].find(e=>e.querySelector('h2')?.textContent==='Comprobante rechazado'),h=e.querySelector('h2'),rect=e.getBoundingClientRect();return rect.width>0&&getComputedStyle(h).color!==getComputedStyle(document.querySelector('main h1')).color&&document.documentElement.scrollWidth<=innerWidth+1;})()"),true,`Aviso de rechazo visible, destacado y sin desbordamiento: ${width}/${theme}`);
  }
  await browser.command('Emulation.clearDeviceMetricsOverride');
  await browser.evaluate("document.documentElement.dataset.theme='light'");
  const corrected={...make(),amount:'1.00',externalReference:'COMPROBANTE-CORREGIDO'};await upload(corrected);
  assert.equal((await post('/api/billing/submissions',corrected,delegate)).submissionStatus,'PENDING');
  assert.equal((await db.query('SELECT status FROM sports_management.payment_submissions WHERE id=$1',[declined.operationId])).rows[0].status,'REJECTED','La corrección conserva el envío rechazado');
  await post('/api/billing/submissions/review',{operationId:randomUUID(),submissionId:corrected.operationId,decision:'REJECTED',reason:'Fin del escenario sintético de corrección'},treasury);
  assert.deepEqual(await post('/api/billing/card-demo',declinedCard,delegate),cardBlocked);
  assert.equal((await post('/api/billing/card-demo',{...declinedCard,operationId:randomUUID()},delegate)).status,'CONFIRMED','Nueva tarjeta permitida tras rechazo, con saldo pendiente');
  console.log('Exclusión de métodos: tarjeta bloqueada con captura/envío pendiente, recarga y HTTP directo/repetido; aprobación parcial o rechazo liberan saldo y una intención nueva, sin revivir la rechazada.');

  const [{id:demoCharge}]=(await db.query(`INSERT INTO sports_management.charges(season_id,club_id,charge_concept_id,amount,issued_on,due_on,period_start_date,period_end_date,created_by)
    SELECT $1,$2,id,'125.75',current_date-1,current_date+10,$3::date+14,$3::date+20,$4 FROM sports_management.charge_concepts WHERE code='VENUE' RETURNING id`,[fixture.season,fixture.clubs[0],fixture.start,fixture.users.treasury176])).rows;
  // Una pantalla abierta antes del pago conserva el botón: el servidor debe rechazarla.
  await identify(treasury,`/treasury/charges/${demoCharge}`);
  await wait("!![...document.querySelectorAll('main button')].find(e=>e.textContent==='Modificar cargo'&&Object.keys(e).some(k=>k.startsWith('__reactProps')))");
  await click('Modificar cargo');await wait("!!document.querySelector('dialog[open] [name=amount]')");
  await set('amount','126.75');await set('reason','No debe cambiar después de cobrar');
  const beforeModify=(await db.query('SELECT amount::text,due_on,version FROM sports_management.charges WHERE id=$1',[demoCharge])).rows;
  const beforeHistory=(await db.query("SELECT count(*)::int n FROM sports_management.audit_logs WHERE table_name='charges' AND entity_id=$1",[demoCharge])).rows[0].n;
  let modifyRequest;
  const capture=event=>{const item=JSON.parse(event.data);if(item.method!=='Network.requestWillBeSent')return;const request=item.params.request,id=Object.entries(request.headers).find(([key])=>key.toLowerCase()==='next-action')?.[1];if(id&&request.postData?.includes('MODIFY'))modifyRequest={id,body:request.postData};};
  browser.socket.addEventListener('message',capture);
  const intent={operationId:randomUUID(),chargeId:demoCharge,amount:'125.75',cardId:'demo-visa-credit'};
  assert.equal((await post('/api/billing/card-demo',intent,treasury)).code,'FORBIDDEN');
  const paid=await post('/api/billing/card-demo',intent,delegate);assert.equal(paid.status,'CONFIRMED');assert.equal(paid.currentBalance,'0.00');
  await browser.evaluate("document.querySelector('dialog[open] button[type=submit]').click()");await wait("document.querySelector('dialog[open] [role=alert]')?.innerText.includes('ya tiene pagos registrados')");
  browser.socket.removeEventListener('message',capture);
  assert.ok(modifyRequest,'Se capturó la Server Action real desde la pantalla anterior al pago');
  assert.equal(await browser.evaluate("document.querySelector('dialog[open] [name=amount]').value"),'126.75','El rechazo conserva la captura');
  const repeated=await fetch(origin+`/treasury/charges/${demoCharge}`,{method:'POST',headers:{cookie:treasury,origin,'next-action':modifyRequest.id,'content-type':'text/plain;charset=UTF-8',accept:'text/x-component'},body:modifyRequest.body});
  assert.equal(repeated.status,200);assert.match(await repeated.text(),/"status":"REJECTED","code":"CHARGE_HAS_PAYMENTS"/);
  assert.deepEqual((await db.query('SELECT amount::text,due_on,version FROM sports_management.charges WHERE id=$1',[demoCharge])).rows,beforeModify,'El cargo cobrado conserva importe, vencimiento y versión');
  assert.equal((await db.query("SELECT count(*)::int n FROM sports_management.audit_logs WHERE table_name='charges' AND entity_id=$1",[demoCharge])).rows[0].n,beforeHistory,'El rechazo no inventa una modificación en el historial');
  assert.deepEqual(await post('/api/billing/card-demo',intent,delegate),paid);
  assert.equal((await post('/api/billing/card-demo',{...intent,amount:'1.00'},delegate)).code,'OPERATION_KEY_REUSED');
  assert.equal((await db.query('SELECT count(*)::int n FROM sports_management.payments WHERE charge_id=$1',[demoCharge])).rows[0].n,0);
  await identify(treasury,`/treasury/charges/${demoCharge}`);await wait("document.querySelector('main')?.innerText.includes('Pagado') && document.querySelector('main')?.innerText.includes('Modo de pruebas')");
  assert.equal(await browser.evaluate("!!document.getElementById('card-demo-history')&&!document.getElementById('transfer-history')"),true,'Tarjeta existente sin historial vacío de transferencias');
  assert.equal(await browser.evaluate("[...document.querySelectorAll('main button')].some(button=>button.textContent.trim()==='Modificar cargo')"),false,'El cargo con pagos no ofrece modificación');
  assert.equal(await browser.evaluate("document.querySelector('main').innerText.includes('@delegate176')"),true);
  assert.equal(await browser.evaluate("[...document.querySelectorAll('main button')].some(button=>button.textContent.trim()==='Registrar pago')"),false,'Un cargo cubierto no ofrece otro registro');
  assert.equal(await browser.evaluate("!!document.getElementById('payment-movements')"),false,'La tarjeta pagada no agrega un bloque vacío de movimientos');
  const extraId=randomUUID(),extra={action:'REGISTER',operationId:extraId,chargeId:demoCharge,expectedBalance:'125.75',reason:'Intento directo sobre cargo cubierto',payment:{amount:'1.00',paidOn:day,method:'CASH',externalReference:'',receiptFileId:extraId}};
  const rejected=await post('/api/billing/payments',extra,treasury);assert.deepEqual(rejected,{status:'REJECTED',code:'CHARGE_SETTLED'});
  assert.deepEqual(await post('/api/billing/payments',extra,treasury),rejected);
  assert.equal((await db.query('SELECT count(*)::int n FROM sports_management.payments WHERE charge_id=$1',[demoCharge])).rows[0].n,0,'El envío directo no crea otro pago');
  await identify(delegate,`/treasury/charges/${demoCharge}`);await wait("document.querySelector('#charge-payment')?.parentElement.innerText.includes('Pagado')");
  assert.equal(await browser.evaluate("!!document.getElementById('payment-movements')||[...document.querySelectorAll('main h2')].some(e=>['Estado del cargo','Cargo pagado'].includes(e.textContent))"),false,'El estado no se repite en otros paneles');
  assert.equal(await browser.evaluate("[...document.querySelectorAll('main button')].some(button=>['Informar transferencia','Pagar con tarjeta'].includes(button.textContent.trim()))"),false,'El delegado no puede iniciar otro pago o transferencia');
  const lateId=randomUUID(),late={operationId:lateId,chargeId:demoCharge,amount:'1.00',paidOn:day,externalReference:'NO-DEBE-REGISTRARSE',reason:'Intento de transferencia sobre cargo pagado',receiptFileId:lateId};
  const blockedTransfer=await post('/api/billing/submissions',late,delegate);assert.deepEqual(blockedTransfer,{status:'REJECTED',code:'CHARGE_SETTLED'});
  assert.deepEqual(await post('/api/billing/submissions',late,delegate),blockedTransfer);
  assert.equal((await db.query('SELECT count(*)::int n FROM sports_management.payment_submissions WHERE charge_id=$1',[demoCharge])).rows[0].n,0,'No se creó otra solicitud de transferencia');
  console.log('Cargo pagado: otro pago/transferencia ocultos y POST directo/repetido rechazado; modificación enviada desde vista anterior al cobro rechazada por Server Action, captura conservada y cargo/historial intactos.');

  // El filtro debe abarcar toda la colección autorizada, aunque el pagado esté en otra página.
  await db.query(`INSERT INTO sports_management.charges(season_id,club_id,charge_concept_id,amount,issued_on,due_on,period_start_date,period_end_date,created_by)
    SELECT $1,$2,c.id,'1.00',current_date,current_date+10,$3::date+n,$3::date+n,$4 FROM sports_management.charge_concepts c CROSS JOIN generate_series(30,55) n WHERE c.code='VENUE'`,[fixture.season,fixture.clubs[0],fixture.start,fixture.users.treasury176]);
  const [{id:actualCharge}]=(await db.query(`INSERT INTO sports_management.charges(season_id,club_id,charge_concept_id,amount,issued_on,due_on,period_start_date,period_end_date,created_by)
    SELECT $1,$2,id,'1.00',current_date-2,current_date+10,$3::date+90,$3::date+96,$4 FROM sports_management.charge_concepts WHERE code='VENUE' RETURNING id`,[fixture.season,fixture.clubs[1],fixture.start,fixture.users.treasury176])).rows;
  const fullId=randomUUID();ownedOperations.add(fullId);
  const proof=new FormData();proof.set('action','REGISTER');proof.set('chargeId',actualCharge);proof.set('operationId',fullId);proof.set('file',new File([bytes],'Pago-total-ficticio.pdf',{type:'application/pdf'}));
  assert.deepEqual(await post('/api/billing/payments/receipts',proof,treasury),{fileId:fullId});
  assert.equal((await post('/api/billing/payments',{action:'REGISTER',operationId:fullId,chargeId:actualCharge,expectedBalance:'1.00',reason:'Pago total real en BD desechable',payment:{amount:'1.00',paidOn:day,method:'CASH',externalReference:'',receiptFileId:fullId}},treasury)).status,'CONFIRMED');
  const visibleIds="[...document.querySelectorAll('main a[aria-label^=\"Ver detalle de\"]')].filter(e=>e.getClientRects().length).map(e=>new URL(e.href).pathname.split('/').pop())";
  const listing=async(cookie,filter,count,expected)=>{await identify(cookie,`/treasury/charges?season=${fixture.season}${filter}`);const label=count+(count===1?' cargo':' cargos');try{await wait(`document.getElementById('charge-results')?.textContent.trim()===${JSON.stringify(label)}`);}catch{const visible=await browser.evaluate("document.getElementById('charge-results')?.textContent.trim()??'sin resultados'");throw Error(`Conteo de cargos esperado: ${label}; visible: ${visible}`);}const ids=await browser.evaluate(visibleIds);if(expected)assert.deepEqual(ids.sort(),[...expected].sort());return ids;};
  assert.equal((await listing(treasury,'',29)).includes(demoCharge),false,'Pagado fuera de la primera página');
  await listing(treasury,'&paymentStatus=PAID',2,[demoCharge,actualCharge]);
  for(const width of [390,1440])for(const theme of ['light','dark']){
    await browser.command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768});await browser.evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
    assert.equal(await browser.evaluate('document.documentElement.scrollWidth<=innerWidth'),true,'Filtros y resultados sin desbordamiento');
    assert.equal(await browser.evaluate("[...document.querySelectorAll('main a[aria-label^=\"Ver detalle de\"]')].filter(e=>e.getClientRects().length).every(e=>e.closest('tr,li').innerText.includes('Pagado'))"),true,'Estado explícito además del color');
  }
  await listing(delegate,'&paymentStatus=PAID',1,[demoCharge]);
  assert.equal(await browser.evaluate("new FormData(document.querySelector('form[aria-label=\"Filtros de cargos\"]')).get('paymentStatus')"),'PAID');
  await listing(delegate,'&paymentStatus=PENDING',27);const page2=await listing(delegate,'&paymentStatus=PENDING&page=2',27);assert.equal(page2.length,2);assert.ok(!page2.includes(demoCharge)&&!page2.includes(actualCharge));
  await wait("Object.keys(document.getElementById('charge-filter-paymentStatus')).some(k=>k.startsWith('__reactProps'))");
  await browser.evaluate("document.getElementById('charge-filter-paymentStatus').focus()");
  for(const key of ['Enter','ArrowUp','Enter']){const code=key==='ArrowUp'?38:13;await browser.command('Input.dispatchKeyEvent',{type:'keyDown',key,code:key,windowsVirtualKeyCode:code,...(key==='Enter'?{text:'\r'}:{})});await browser.command('Input.dispatchKeyEvent',{type:'keyUp',key,code:key,windowsVirtualKeyCode:code});}
  assert.equal(await browser.evaluate("new FormData(document.querySelector('form[aria-label=\"Filtros de cargos\"]')).get('paymentStatus')"),'PAID','Selección de Pagados por teclado');
  await click('Aplicar filtros');await wait("location.search.includes('paymentStatus=PAID')&&document.getElementById('charge-results')?.textContent.trim()==='1 cargo'");
  console.log('Filtros reales: pagados contables/de prueba antes de paginar, conteos y segunda página correctos, ámbito del delegado, selector por teclado y estado Pagado en 390/1440 claro/oscuro.');
  await identify(treasury,'/treasury/payments');
  await wait("!![...document.querySelectorAll('main button')].find(e=>e.textContent==='Ver comprobante'&&Object.keys(e).some(k=>k.startsWith('__reactProps')))");
  await click('Ver comprobante');await wait("!!document.querySelector('dialog[open] iframe')||document.querySelector('dialog[open] img')?.naturalWidth>0");
  assert.equal(await browser.evaluate("!!document.querySelector('dialog[open] [name=decision]')||[...document.querySelectorAll('dialog[open] button')].some(b=>b.textContent==='Aprobar y registrar pago')"),false,'Un comprobante ya revisado abre solo consulta');
  await click('Cerrar');await wait("!document.querySelector('dialog[open]')&&document.activeElement?.textContent==='Ver comprobante'");
  // Dejar la comprobación de solo lectura al final evita que una respuesta de
  // SessionActivity de la identidad anterior sustituya cookies durante el checkout.
  await identify(secretary,'/access');
  assert.equal(await browser.evaluate("[...document.querySelectorAll('nav a')].some(a=>new URL(a.href).pathname.startsWith('/treasury'))"),false,'Secretaría no recibe navegación de tesorería');
  await identify(secretary,`/treasury/charges/${chargeId}`);
  await wait("document.querySelector('main')?.innerText.includes('Acceso denegado')");
  assert.equal(await browser.evaluate("!!document.getElementById('charge-payment')||!!document.getElementById('transfer-history')"),false,'Un enlace directo no entrega saldo ni expediente a Secretaría');
  console.log('Secretaría: sin navegación de Tesorería y consulta directa del cargo denegada sin saldo ni historial.');
}
