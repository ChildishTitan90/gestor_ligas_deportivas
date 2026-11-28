import assert from "node:assert/strict";
import { previousIntervalCode } from "./two-factor-clock";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { launchChrome } from "../e2e/chrome-session.mjs";
import { Browser } from "./auth.test.mjs";

export async function verifyMfaScreens({origin,password,username,codeAt}:{origin:string;password:string;username:string;codeAt:(secret:string,offset?:number)=>string}) {
  const chrome=await launchChrome(origin);
  const evidence=process.env.MFA_EVIDENCE_DIR;
  let phase="configuracion";
  async function wait(expression:string,description:string){const end=Date.now()+45000;while(Date.now()<end){if(await chrome.evaluate(expression))return;await delay(100);}assert.fail(description+"; "+await chrome.evaluate("JSON.stringify({path:location.pathname,notice:document.querySelector('[role=status]')?.textContent,busy:document.querySelector('form')?.getAttribute('aria-busy')})"));}
  async function key(key:string,code=key,virtual=key==='Tab'?9:key==='Enter'?13:27){await chrome.command('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode:virtual,...(key==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})});await chrome.command('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:virtual});}
  async function input(id:string,value:string){
    await chrome.evaluate(`(()=>{const n=document.getElementById(${JSON.stringify(id)});n.focus();n.select();})()`);
    await chrome.command('Input.insertText',{text:value});
    await delay(80);
  }
  async function loginForm(challenge=true){
    await wait("location.pathname==='/login' && document.readyState==='complete' && !!document.querySelector('#email') && !!document.querySelector('#password')",'Login real no disponible');
    await input('email',username);await input('password',password);await key('Enter');
    await wait(challenge ? "location.pathname==='/two-factor' && !!document.querySelector('#mfa-code')" : "location.pathname==='/access'",'Login real no abrió el destino esperado');
  }
  async function snapshots(stage:string){
    for(const width of [390,1280])for(const theme of ['light','dark']){
      await chrome.command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width===390});
      await chrome.evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)};document.documentElement.dataset.themePreference=${JSON.stringify(theme)}`);
      await delay(80);
      assert.equal(await chrome.evaluate(`document.documentElement.scrollWidth<=${width}`),true,`${stage}: desborde ${width} ${theme}`);
      if(evidence){
        // Redaction is done before capture. Never save enrollment secrets, OTPs or backup codes.
        await chrome.evaluate(`(()=>{let s=document.getElementById('mfa-evidence-redaction');if(!s){s=document.createElement('style');s.id='mfa-evidence-redaction';document.head.appendChild(s);}s.textContent='[aria-label="Clave de configuración"],[aria-label="Códigos de respaldo"]{visibility:hidden!important} #mfa-code,#mfa-password{color:transparent!important;text-shadow:none!important} nextjs-portal{display:none!important}';})()`);
        const screenshot=await chrome.command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
        await mkdir(evidence,{recursive:true});await writeFile(join(evidence,`${stage}-${width}-${theme}.png`),Buffer.from(screenshot.data,'base64'));
      }
    }
  }
  try{
    await chrome.command('Network.enable');
    await chrome.command('Page.navigate',{url:`${origin}/login`});
    await loginForm(false);
    await chrome.command('Page.navigate',{url:`${origin}/account/security`});
    await wait("!!document.querySelector('#mfa-password')",'Configuración real no disponible');
    await snapshots('configuracion');
    phase='alta';
    await input('mfa-password',password);await key('Enter');
    await wait("!!document.querySelector('[aria-label=\"Clave de configuración\"]')",'Alta pendiente no confirmada por UI');
    const secret=await chrome.evaluate("document.querySelector('[aria-label=\"Clave de configuración\"]').textContent.trim()");
    assert.match(secret,/^[A-Z2-7]+$/);
    await snapshots('alta-pendiente');
    phase='error-alta';
    await input('mfa-code','invalid');await key('Enter');
    await wait("document.querySelector('[role=status]').textContent.includes('No pudimos verificar')",'Error no mostrado');
    assert.equal(await chrome.evaluate("document.activeElement===document.querySelector('[role=status]')"),true,'Foco del error');
    await input('mfa-code',await previousIntervalCode(secret));await key('Enter');
    await wait("document.querySelectorAll('[aria-label=\"Códigos de respaldo\"] li').length===10",'Activación por UI no entregó diez códigos');
    assert.equal(await chrome.evaluate("fetch('/api/access',{cache:'no-store'}).then(r=>r.status)"),401,'El acuse nunca concede acceso operativo');
    await chrome.evaluate("window.dispatchEvent(new Event('focus'))");
    for(let n=0;n<10;n++){await delay(100);assert.equal(await chrome.evaluate("document.querySelectorAll('[aria-label=\"Códigos de respaldo\"] li').length===10"),true,'El monitor retiró la entrega única tras revocar la sesión');}
    const backup=await chrome.evaluate("document.querySelector('[aria-label=\"Códigos de respaldo\"] li').textContent");
    assert.equal(await chrome.evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Volver a iniciar')).disabled"),true);
    phase='acuse-activacion';
    await chrome.evaluate("document.querySelector('input[type=checkbox]').click()");
    await chrome.evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Volver a iniciar')).focus()");await key('Enter');
    await wait("location.pathname==='/login'",'El acuse no permitió volver al login');
    phase='desafio';
    await loginForm();
    await wait("!!document.querySelector('#mfa-method') && !!document.querySelector('#mfa-code')",'Desafío real no disponible');
    await snapshots('desafio');
    await chrome.evaluate("document.querySelector('#mfa-method').focus()");await key('Enter');
    await key('ArrowDown','ArrowDown',40);await key('Enter');
    await wait("document.querySelector('#mfa-help').textContent.includes('seguirá consumido')",'Falta advertencia anterior al consumo');
    assert.equal(await chrome.evaluate("document.querySelector('#mfa-help').textContent.includes('autenticador anterior seguirá activo')"),true);
    await snapshots('recuperacion-aviso');
    phase='recuperacion';
    await input('mfa-code',backup);await key('Enter');
    await wait("!!document.querySelector('[aria-label=\"Clave de configuración\"]')",'Recuperación por UI no permitió configurar el factor nuevo');
    const replacement=await chrome.evaluate("document.querySelector('[aria-label=\"Clave de configuración\"]').textContent.trim()");
    assert.notEqual(replacement,secret);
    // Test cancellation with keyboard. The backup code remains consumed (DB asserted separately).
    await chrome.evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Cancelar configuración')).focus()");await key('Enter');
    await wait("location.pathname==='/login'",'Cancelación de recuperación no revocó la sesión');
    phase='verificar-anterior';
    await loginForm();
    await wait("!!document.querySelector('#mfa-code')",'Falta desafío tras cancelar recuperación');
    await input('mfa-code',codeAt(secret));await key('Enter');
    await wait("location.pathname==='/access'",'El autenticador anterior dejó de funcionar tras cancelar');
    await chrome.command('Page.navigate',{url:`${origin}/account/security`});
    await wait("!!document.querySelector('#mfa-password') && !!document.querySelector('#mfa-code')",'Falta configuración activa');
    phase='desactivacion';
    await snapshots('factor-activo');
    await input('mfa-password','incorrecta-sintética');await input('mfa-code',codeAt(secret,1));
    const focusDisable="Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Desactivar factor').focus()";
    await chrome.evaluate(focusDisable);await key('Enter');
    await wait("!!document.querySelector('dialog[open]')",'No abrió confirmación de desactivación');
    assert.equal(await chrome.evaluate("document.querySelector('dialog[open]').contains(document.activeElement)"),true,'El diálogo no recibió foco');
    await chrome.evaluate("Array.from(document.querySelectorAll('dialog[open] button')).find(b=>b.textContent.trim()==='Confirmar desactivación').focus()");await key('Enter');
    await wait("document.querySelector('dialog[open] [role=status]')?.textContent.includes('No pudimos verificar')",'Error del diálogo no visible');
    assert.equal(await chrome.evaluate("document.activeElement===document.querySelector('dialog[open] [role=status]')"),true,'Error del diálogo sin foco');
    await key('Escape');await wait("!document.querySelector('dialog[open]')",'Escape no cerró el diálogo');
    assert.equal(await chrome.evaluate("document.activeElement.textContent.trim()==='Desactivar factor'"),true,'No retornó el foco al origen');
    await input('mfa-password',password);await chrome.evaluate(focusDisable);await key('Enter');await wait("!!document.querySelector('dialog[open]')",'No reabrió el diálogo');
    await snapshots('desactivacion-confirmacion');
    await chrome.evaluate("Array.from(document.querySelectorAll('dialog[open] button')).find(b=>b.textContent.trim()==='Confirmar desactivación').focus()");await key('Enter');
    await wait("document.querySelector('[role=status]').textContent.includes('desactivado')",'No confirmó desactivación');
    await chrome.evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Volver a iniciar')).focus()");await key('Enter');await wait("location.pathname==='/login'",'No volvió a login tras desactivar');
    const plain=new Browser(origin);await plain.login(username,password);await plain.assertAccess(200);
    if(evidence)await writeFile(join(evidence,'browser-results.json'),JSON.stringify({engine:'Chrome',backend:'NextAuth4 + PostgreSQL + Preview limitado',widths:[390,1280],themes:['light','dark'],checks:['sin desborde','alta y confirmación reales','error y foco','códigos mostrados una vez','selector por teclado','aviso antes de consumo','recuperación y cancelación reales','TOTP anterior conservado','diálogo con Escape y retorno de foco','desactivación real y login sin MFA'],secrets:'ocultos antes de capturar'},null,2)+'\n');
  }catch(error){if(error instanceof Error)error.message=`Chrome MFA (${phase}): ${error.message}`;throw error;}finally{await chrome.close();}
}
