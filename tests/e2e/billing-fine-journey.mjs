import assert from 'node:assert/strict';
import { launchChrome } from './chrome-session.mjs';

export async function billingFineJourney({origin,fixture:f,cookie,source,db}) {
  const browser=await launchChrome(origin+'/login');
  const wait=async(expression)=>{const until=Date.now()+60000;while(Date.now()<until){if(await browser.evaluate(expression))return;await new Promise(r=>setTimeout(r,100));}throw Error('Multa en Chrome: '+expression+'\n'+await browser.evaluate("document.querySelector('main')?.innerText.slice(-1000)"));};
  const click=async(label,scope='main')=>{const selector=`[...document.querySelectorAll(${JSON.stringify(scope+' button,'+scope+' a')})].find(e=>e.textContent.trim()===${JSON.stringify(label)}&&e.getClientRects().length)`;await wait(`!!(${selector})`);await browser.evaluate(`(()=>{const e=${selector};e.focus();e.click();})()`);};
  const key=async(key,number)=>{for(const type of ['keyDown','keyUp'])await browser.command('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:number,...(key==='Enter'&&type==='keyDown'?{text:'\r'}:{})});};
  const pick=async(id,label)=>{
    await wait(`!!document.getElementById(${JSON.stringify(id)})&&Object.keys(document.getElementById(${JSON.stringify(id)})).some(k=>k.startsWith('__reactProps'))`);
    await browser.evaluate(`document.getElementById(${JSON.stringify(id)}).focus()`);await key('Enter',13);
    await wait(`document.getElementById(${JSON.stringify(id)}).getAttribute('aria-expanded')==='true'`);
    const option=`[...document.querySelectorAll('[role=option]')].find(e=>e.textContent.startsWith(${JSON.stringify(label)}))`;
    await wait(`!!(${option})`);await browser.evaluate(`(${option}).click()`);
  };
  const set=async(name,value)=>browser.evaluate(`(()=>{const e=document.querySelector('form [name=${name}]');Object.getOwnPropertyDescriptor(e instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  try {
    await browser.command('Network.enable');for(const part of cookie.split('; ')){const [name,...value]=part.split('=');await browser.command('Network.setCookie',{name,value:value.join('='),url:origin,httpOnly:true,sameSite:'Lax'});}
    await browser.command('Page.navigate',{url:origin+'/treasury/charges/new'});
    await pick('charge-seasonId','Temporada sintética 176');await pick('charge-recipientKind','Equipo');await pick('charge-recipientId','Monarcas sintético');await pick('charge-concept','Multa');
    const caseReference=(await db.query('SELECT reference_number FROM sports_management.disciplinary_cases WHERE id=$1',[source.caseId])).rows[0].reference_number;
    await pick('charge-resolutionId',caseReference);
    assert.deepEqual(await browser.evaluate("({amount:document.querySelector('[name=amount]').value,readOnly:document.querySelector('[name=amount]').readOnly,frequency:document.querySelector('#charge-frequency').disabled})"),{amount:'123.45',readOnly:true,frequency:true});
    await set('dueOn',f.due);await set('periodStart',`${f.year}-02-01`);await set('periodEnd',`${f.year}-02-28`);await set('reason','Multa de demostración desde resolución emitida');
    for(const width of [390,1440])for(const theme of ['light','dark']){
      await browser.command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width===390});await browser.evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
      assert.equal(await browser.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true,`Captura de multa ${width}/${theme}`);
    }
    await browser.command('Emulation.clearDeviceMetricsOverride');await browser.evaluate("document.documentElement.dataset.theme='light'");
    await click('Revisar cargo');await wait("document.querySelector('main')?.innerText.includes('Revisa los datos del cargo')");
    assert.equal(await browser.evaluate(`document.querySelector('main').innerText.includes(${JSON.stringify(caseReference)})&&document.querySelector('main').innerText.includes(${JSON.stringify(source.referral.reference)})`),true,'Revisión identifica origen e importe inmutable');
    await click('Crear cargo');await wait("!!document.querySelector('dialog[open]')");
    await key('Escape',27);await wait("!document.querySelector('dialog[open]')&&document.activeElement?.textContent==='Crear cargo'");
    assert.equal((await db.query('SELECT count(*)::int n FROM sports_management.charges WHERE sanction_id=$1',[source.referral.sanctionId])).rows[0].n,0,'Cancelar no crea la multa');
    await click('Crear cargo');await wait("!!document.querySelector('dialog[open]')");await click('Confirmar cargo','dialog[open]');
    await wait("!!document.querySelector('#charge-result')");await click('Ver cargo');await wait("!!document.getElementById('charge-terms')");
    assert.equal(await browser.evaluate(`document.querySelector('main').innerText.includes(${JSON.stringify(source.referral.reference)})&&!([...document.querySelectorAll('main button')].some(e=>e.textContent==='Modificar cargo'))`),true);
    const row=(await db.query('SELECT id,amount::text FROM sports_management.charges WHERE sanction_id=$1',[source.referral.sanctionId])).rows[0];assert.equal(row.amount,'123.45');
    assert.equal((await db.query('SELECT count(*)::int n FROM sports_management.payments WHERE charge_id=$1',[row.id])).rows[0].n,0);
    console.log('Chrome multa real: contexto → resolución → revisión → cancelar/foco → acuse → detalle y saldo, con origen persistido, sin pago implícito; 390/1440 y temas.');
  }finally{await browser.close();}
}
