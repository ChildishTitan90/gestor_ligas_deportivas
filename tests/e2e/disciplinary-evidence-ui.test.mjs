import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { compile } from '@tailwindcss/node';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchChrome, closeTestServer } from './chrome-session.mjs';


test('anexos: estados sintéticos en escritorio/móvil y teclado', {timeout:120000}, async()=>{
 const bundle=await build({bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {EvidenceDownloads} from './src/features/discipline/components/evidence-downloads';
 const root=createRoot(document.getElementById('root'));
 window.mode='ok';window.calls=0;
 window.fetch=async()=>{window.calls++;await new Promise(r=>setTimeout(r,80));return window.mode==='ok'?new Response('%PDF-1.4 SYNTHETIC',{headers:{'Content-Type':'application/pdf'}}):new Response('{}',{status:window.mode==='denied'?403:503});};
 window.render=(empty=false)=>root.render(<><h1>Prueba sintética de evidencias</h1><p role="note">Simulación: datos ficticios y respuestas simuladas. No consulta Supabase ni registra entregas oficiales.</p><EvidenceDownloads key={String(empty)} caseId="fixture" items={empty?[]:[{id:'fixture-evidence'}]}/></>);
 window.render();
 `}});
 const css=await compile(readFileSync('src/app/globals.css','utf8'),{base:resolve('src/app'),onDependency(){}});
 const styles=css.build([...new Set(readFileSync('src/features/discipline/components/evidence-downloads.tsx','utf8').split(/[\s"'`{}();?,]+/))]);
 const server=createServer((req,res)=>{if(req.url==='/bundle.js'){res.setHeader('Content-Type','text/javascript');res.end(bundle.outputFiles[0].contents);}else{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(`<!doctype html><html lang="es" data-theme="light"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${styles}</style><body style="padding:24px"><main id="root" style="max-width:960px;margin:auto"></main><script src="/bundle.js"></script></body></html>`);}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
 browser=await launchChrome(`http://127.0.0.1:${server.address().port}`,{waitForDocument:true});
 async function until(expression){for(let n=0;n<100;n++){if(await browser.evaluate(expression))return;await new Promise(r=>setTimeout(r,30));}assert.fail(expression+" ACTUAL: "+await browser.evaluate("document.body.textContent"));}
 await until('!!document.querySelector("button")');
 for(const width of [1440,390])for(const theme of ['light','dark']){
 await browser.command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768});
 await browser.evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)};window.render(false)`);
 await until('!!document.querySelector("button")');
 for(const state of ['available','error','denied','success','empty']){
 if(state==='empty'){await browser.evaluate('window.render(true)');await until('document.body.textContent.includes("No hay anexos disponibles")');}
 else if(state!=='available'){
 await browser.evaluate(`window.mode=${JSON.stringify(state==='success'?'ok':state)}`);
 await browser.evaluate('document.activeElement.blur()');
 // Tab reaches the only enabled action; assert visible focus before activation.
 await browser.command('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
 await browser.command('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
 if(!await browser.evaluate('document.activeElement.tagName==="BUTTON"')){
 await browser.command('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
 await browser.command('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
 }
 assert.equal(await browser.evaluate('document.activeElement.tagName'), 'BUTTON');
 assert.equal(await browser.evaluate('getComputedStyle(document.activeElement).outlineStyle!=="none" || getComputedStyle(document.activeElement).boxShadow!=="none"'),true);
 await browser.command('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
 await browser.command('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
 const text=state==='error'?'No se pudo obtener':state==='denied'?'Ya no tienes acceso':'Archivo entregado';
 await until(`document.body.textContent.includes(${JSON.stringify(text)})`);
 }
 assert.equal(await browser.evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
 const shot=await browser.command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});mkdirSync('.artifacts/discipline',{recursive:true});writeFileSync(`.artifacts/discipline/evidence-${state}-${width}-${theme}.png`,Buffer.from(shot.data,'base64'));
 }
 }
 }finally{if(browser)await browser.close();await closeTestServer(server);}
});
