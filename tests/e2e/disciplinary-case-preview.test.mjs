import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { compile } from '@tailwindcss/node';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchChrome, closeTestServer } from './chrome-session.mjs';

test('expediente sintético: bloqueos, foco, error, revocación y temas', { timeout: 120000 }, async () => {
  const bundle = await build({ bundle:true, write:false, platform:'browser', format:'iife', jsx:'automatic',
    plugins:[{name:'synthetic-policy',setup(b){b.onResolve({filter:/^server-only$/},()=>({path:'empty',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:''}));}}],
    stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
      import React from 'react'; import {createRoot} from 'react-dom/client';
      import {CasePreview} from './src/features/discipline/components/case-preview';
      import {getCaseAvailability} from './src/features/discipline/server/case-policy';
      window.mode='ok';window.calls=0;
      async function refresh(){window.calls++;await new Promise(r=>setTimeout(r,100));
        if(window.mode==='error')throw Error('Synthetic offline');
        return window.mode==='denied'?{ok:false,code:'FORBIDDEN'}:{ok:true,availability:getCaseAvailability()};}
      createRoot(document.getElementById('root')).render(<CasePreview availability={getCaseAvailability()} refreshAvailability={refresh}/>);
    `}});
  const source=readFileSync('src/features/discipline/components/case-preview.tsx','utf8');
  const css=await compile(readFileSync('src/app/globals.css','utf8'),{base:resolve('src/app'),onDependency(){}});
  const styles=css.build([...new Set(source.split(/[\s"'`{}();?,]+/))]);
  const server=createServer((req,res)=>{
    if(req.url==='/bundle.js'){res.setHeader('Content-Type','text/javascript');res.end(bundle.outputFiles[0].contents);}
    else {res.setHeader('Content-Type','text/html; charset=utf-8');res.end(`<!doctype html><html lang="es" data-theme="light"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${styles}</style><body style="padding:16px"><main id="root" style="max-width:960px;margin:auto"></main><script src="/bundle.js"></script></body></html>`);}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let browser;
  try {
    browser=await launchChrome(`http://127.0.0.1:${server.address().port}`,{waitForDocument:true});
    async function until(expression){for(let n=0;n<100;n++){if(await browser.evaluate(expression))return;await new Promise(r=>setTimeout(r,30));}assert.fail(expression);}
    const click=label=>browser.evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent===${JSON.stringify(label)}).click()`);
    async function capture(state) {
      for (const width of [1440,390]) for (const theme of ['light','dark']) {
        await browser.command('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<768});
        await browser.evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
        assert.equal(await browser.evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
        const shot=await browser.command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
        mkdirSync('.artifacts/discipline',{recursive:true});
        writeFileSync(`.artifacts/discipline/${state}-${width}-${theme}.png`,Buffer.from(shot.data,'base64'));
      }
    }
    async function keyboardActivate(label) {
      for(let n=0;n<30;n++) {
        await browser.command('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
        await browser.command('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
        if(await browser.evaluate(`document.activeElement?.textContent===${JSON.stringify(label)}`)) {
          const visible=await browser.evaluate(`(()=>{const e=document.activeElement,s=getComputedStyle(e),r=e.getBoundingClientRect();return r.width>0&&r.height>0&&(s.outlineStyle!=='none'||s.boxShadow!=='none')})()`);
          assert.equal(visible,true,'foco visible del control');
          await browser.command('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
          await browser.command('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
          return;
        }
      }
      assert.fail('Control no alcanzable con Tab: '+label);
    }
    await until('!!document.getElementById("case-search")');
    await capture('available');
    await browser.evaluate(`document.getElementById('case-search').focus()`);
    await browser.command('Input.insertText',{text:'inexistente'});
    await until('document.body.textContent.includes("No hay expedientes de demostración")');
    await capture('empty');
    await browser.evaluate(`document.getElementById('case-search').focus()`);
    await browser.command('Input.dispatchKeyEvent',{type:'keyDown',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:2});
    await browser.command('Input.dispatchKeyEvent',{type:'keyDown',key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8});
    await until('!!Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="Consultar expediente")');
    await keyboardActivate('Consultar expediente');
    await until('document.activeElement?.id==="case-view-title"');
    assert.equal(await browser.evaluate('Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="Descargar evidencia").disabled'),true);
    await capture('detail');
    await keyboardActivate('Revisar propuesta');
    await until('!!document.getElementById("case-reason")');
    await browser.evaluate(`document.getElementById('case-reason').focus()`);
    await browser.command('Input.insertText',{text:'Motivo sintético, no autoriza una sanción'});
    assert.equal(await browser.evaluate('Array.from(document.querySelectorAll("button")).filter(b=>["Validar propuesta","Modificar propuesta","Rechazar propuesta"].includes(b.textContent)).every(b=>b.disabled)'),true);
    for(const width of [1440,390])for(const theme of ['light','dark']){
      await browser.command('Emulation.setDeviceMetricsOverride',{width,height:1100,deviceScaleFactor:1,mobile:width<768});
      await browser.evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
      assert.equal(await browser.evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
      const shot=await browser.command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
      mkdirSync('.artifacts/discipline',{recursive:true});
      writeFileSync(`.artifacts/discipline/review-${width}-${theme}.png`,Buffer.from(shot.data,'base64'));
    }
    await browser.evaluate(`window.mode='error'`);await click('Volver a comprobar permisos');
    await until('document.body.textContent.includes("No se pudieron comprobar")');
    assert.equal(await browser.evaluate('document.getElementById("case-reason").value'),'Motivo sintético, no autoriza una sanción');
    await capture('error');
    await browser.evaluate(`window.mode='ok'`);await click('Volver a comprobar permisos');
    await until('document.body.textContent.includes("Permisos comprobados.")');
    await browser.evaluate(`window.mode='denied'`);await click('Volver a comprobar permisos');
    await until('document.body.textContent.includes("Ya no tienes acceso")');
    assert.equal(await browser.evaluate('document.querySelector("textarea")===null && !document.body.textContent.includes("DEMO-001")'),true);
    await capture('denied');
    assert.equal(await browser.evaluate('window.calls'),3);
  } finally {if(browser)await browser.close();await closeTestServer(server);}
});
