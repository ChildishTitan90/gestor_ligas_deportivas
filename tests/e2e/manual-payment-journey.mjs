import assert from 'node:assert/strict';
import { launchChrome } from './chrome-session.mjs';

/** Navegador/NextAuth/servicios/SQL/Storage reales; solo el corte de respuesta se inyecta. */
export async function manualPaymentJourney({origin,chargeId,cookie,bytes,day,db,ownedOperations}) {
  const browser=await launchChrome(origin+'/login');
  const errors=[];
  try {
    await browser.command('Network.enable');await browser.command('Runtime.enable');
    browser.socket.addEventListener('message',event=>{
      const message=JSON.parse(event.data);
      if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails.exception?.description??message.params.exceptionDetails.text);
      if(message.method==='Runtime.consoleAPICalled'&&message.params.type==='error')errors.push(message.params.args.map(arg=>arg.value??arg.description??'').join(' '));
    });
    for(const part of cookie.split('; ')){const [name,...value]=part.split('=');await browser.command('Network.setCookie',{name,value:value.join('='),url:origin,httpOnly:true,sameSite:'Lax'});}
    const wait=async expression=>{const deadline=Date.now()+45000;while(Date.now()<deadline){if(await browser.evaluate(expression))return;await new Promise(resolve=>setTimeout(resolve,80));}throw Error('Recorrido manual sin respuesta: '+expression+'\n'+await browser.evaluate("document.querySelector('dialog[open]')?.innerText.slice(-1800)"));};
    const click=label=>browser.evaluate(`(()=>{const b=[...document.querySelectorAll('main button')].find(e=>e.textContent.trim()===${JSON.stringify(label)}&&e.getClientRects().length&&!e.disabled);if(!b)throw Error('Control no disponible: '+${JSON.stringify(label)});b.focus();b.click();})()`);
    const set=(name,value)=>browser.evaluate(`(()=>{const e=document.querySelector('dialog[open] [name="${name}"]');Object.getOwnPropertyDescriptor(e instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const attach=()=>browser.evaluate(`(()=>{const e=document.getElementById('payment-receipt'),data=new DataTransfer();data.items.add(new File([Uint8Array.from(atob(${JSON.stringify(Buffer.from(bytes).toString('base64'))}),x=>x.charCodeAt(0))],'Comprobante-ficticio-179.pdf',{type:'application/pdf'}));e.files=data.files;e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    const key=async(value,code)=>{await browser.command('Input.dispatchKeyEvent',{type:'keyDown',key:value,code:value,windowsVirtualKeyCode:code,...(value==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})});await browser.command('Input.dispatchKeyEvent',{type:'keyUp',key:value,code:value,windowsVirtualKeyCode:code});};
    await browser.command('Page.navigate',{url:`${origin}/treasury/charges/${chargeId}`});
    await wait("!![...document.querySelectorAll('main button')].find(e=>e.textContent==='Registrar pago'&&Object.keys(e).some(k=>k.startsWith('__reactProps')))");
    await click('Registrar pago');await wait("document.activeElement?.textContent==='Cancelar'");
    await key('Escape',27);await wait("!document.querySelector('dialog[open]')");
    await wait("document.activeElement?.textContent==='Registrar pago'");
    await click('Registrar pago');await wait("document.activeElement?.textContent==='Cancelar'");
    await click('Revisar pago');await wait("document.activeElement?.getAttribute('name')==='amount'");
    await set('amount','1000.01');await set('paidOn',day);await set('reason','Pago parcial sintético PDGLD-179');await attach();
    await click('Revisar pago');await wait("document.querySelector('dialog[open] [name=amount]')?.getAttribute('aria-invalid')==='true'&&document.activeElement?.getAttribute('name')==='amount'");
    await set('amount','300.00');await click('Revisar pago');
    await wait("document.activeElement?.textContent==='Revisa antes de confirmar'");
    assert.ok(await browser.evaluate("document.querySelector('dialog[open]').innerText.includes('MXN 700.00')"));
    await click('Volver a captura');await wait("document.activeElement?.getAttribute('name')==='reason'");
    assert.equal(await browser.evaluate("document.querySelector('dialog[open] [name=amount]').value"),'300.00');
    assert.ok(await browser.evaluate("document.querySelector('dialog[open]').innerText.includes('Seleccionado: Comprobante-ficticio-179.pdf')"),'El archivo seleccionado permanece en la captura al volver');
    await click('Revisar pago');await wait("document.activeElement?.textContent==='Revisa antes de confirmar'");
    for(const width of [390,1440])for(const theme of ['light','dark']){
      await browser.command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768});
      await browser.evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
      assert.equal(await browser.evaluate("document.querySelector('dialog[open]').scrollWidth<=document.querySelector('dialog[open]').clientWidth"),true,`Sin desborde ${width}/${theme}`);
      assert.equal(await browser.evaluate("document.documentElement.scrollWidth<=innerWidth"),true,`Página sin desborde ${width}/${theme}`);
    }
    // El servidor y Storage realizan la operación. Se descarta únicamente su respuesta ya confirmada.
    await browser.evaluate("(()=>{const real=window.fetch.bind(window);window.payment179Requests=0;window.fetch=async(...args)=>{const response=await real(...args);if(args[0]==='/api/billing/payments'){window.payment179Requests++;if(window.payment179Requests===1)throw Error('Corte sintético después del commit');}return response;};})()");
    await browser.evaluate("(()=>{const b=document.querySelector('dialog[open] button.primary-action');b.focus();b.click();b.click();})()");
    await wait("document.querySelector('dialog[open]')?.innerText.includes('Resultado pendiente de confirmar')");
    assert.equal(await browser.evaluate('window.payment179Requests'),1,'Doble clic genera una única escritura');
    assert.equal(await browser.evaluate("!!document.querySelector('dialog[open] [name=amount]')"),false,'Intención incierta no se edita');
    const rows=(await db.query('SELECT id,amount::text FROM sports_management.payments WHERE charge_id=$1',[chargeId])).rows;
    assert.equal(rows.length,1);assert.equal(rows[0].amount,'300.00');ownedOperations.add(rows[0].id);
    await click('Consultar resultado');await wait("document.querySelector('dialog[open]')?.innerText.includes('Pago registrado y confirmado')");
    assert.equal(await browser.evaluate('window.payment179Requests'),1,'Consultar no repite la escritura');
    await click('Cerrar');await wait("!document.querySelector('dialog[open]')");
    await wait("!![...document.querySelectorAll('main button')].find(e=>e.textContent==='Registrar pago'&&!e.disabled)");
    await click('Registrar pago');await wait("document.activeElement?.textContent==='Cancelar'");
    await set('amount','700.00');await set('paidOn',day);await set('reason','Liquidación sintética PDGLD-179');await attach();
    await click('Revisar pago');await wait("document.activeElement?.textContent==='Revisa antes de confirmar'");
    await browser.evaluate("document.querySelector('dialog[open] button.primary-action').focus()");await key('Enter',13);
    await wait("document.querySelector('dialog[open]')?.innerText.includes('Pago registrado y confirmado')");
    await click('Cerrar');await wait("!document.querySelector('dialog[open]')");
    await wait("document.querySelector('main')?.innerText.includes('Pagado')&&!([...document.querySelectorAll('main button')].some(e=>e.textContent==='Registrar pago'))");
    const payments=(await db.query('SELECT id,amount::text FROM sports_management.payments WHERE charge_id=$1 ORDER BY amount',[chargeId])).rows;
    assert.deepEqual(payments.map(row=>row.amount),['300.00','700.00']);payments.forEach(row=>ownedOperations.add(row.id));
    const final=payments[1];
    await browser.evaluate(`(()=>{const b=[...document.querySelectorAll('#payment-${final.id} button')].find(e=>e.textContent==='Revertir pago');b.focus();b.click();})()`);
    await wait("document.activeElement?.textContent==='Cancelar'");
    await set('reason','Reversión autorizada sintética PDGLD-179');await click('Revisar reversión');
    await wait("document.activeElement?.textContent==='Revisa antes de confirmar'");await click('Revertir pago');
    await wait("document.querySelector('dialog[open]')?.innerText.includes('Reversión confirmada')");
    await click('Cerrar');await wait("!document.querySelector('dialog[open]')");
    await wait(`document.getElementById('payment-${final.id}')?.innerText.includes('Revertido por')`);
    const voids=(await db.query('SELECT reason,authorized_by FROM sports_management.payment_voids WHERE payment_id=$1',[final.id])).rows;
    assert.equal(voids.length,1);assert.equal(voids[0].reason,'Reversión autorizada sintética PDGLD-179');
    assert.equal((await db.query('SELECT sum(p.amount)::text paid FROM sports_management.payments p LEFT JOIN sports_management.payment_voids v ON v.payment_id=p.id WHERE p.charge_id=$1 AND v.id IS NULL',[chargeId])).rows[0].paid,'300.00');
    assert.deepEqual(errors.filter(value=>/hydrat|uncaught|TypeError|ReferenceError/i.test(value)),[],'Sin errores de cliente/hidratación');
    console.log('PDGLD-179 Chrome real: 1000/300/700, acuse, doble clic, respuesta perdida, consulta, saldo cero, reversión, Escape, foco, teclado y 390/1440 claro/oscuro. Sin capturas.');
  } finally {await browser.close();}
}
