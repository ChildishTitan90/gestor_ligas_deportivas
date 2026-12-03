import assert from 'node:assert/strict';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {mkdir,writeFile,mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {launchChrome} from './chrome-session.mjs';

const origin=process.env.IMPORT_PREVIEW_ORIGIN??'http://127.0.0.1:3171';
const target=new URL(origin);
assert.equal(target.protocol,'http:');assert.equal(target.hostname,'127.0.0.1');assert.equal(target.pathname,'/');assert.equal(target.username+target.password+target.search+target.hash,'');
test('PDGLD-171 · Next real, lectura local CSV/XLSX y conciliación sintética', {timeout:240000}, async()=>{
 const chrome=await launchChrome(origin+'/dev/imports');const requests=[];
 chrome.socket.addEventListener('message',e=>{const x=JSON.parse(e.data);if(x.method==='Network.requestWillBeSent')requests.push(x.params.request.url);});
 await chrome.command('Network.enable');
 const evidence=process.env.IMPORT_EVIDENCE_DIR;
 const downloads=await mkdtemp(resolve(tmpdir(),'pdgld171-downloads-'));
 await chrome.command('Page.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
 const evaluate=chrome.evaluate;
 async function wait(expression,message){for(let i=0;i<400;i++){if(await evaluate(expression))return;await delay(75);}throw Error(message+'; '+await evaluate("JSON.stringify({headings:Array.from(document.querySelectorAll('h2')).map(n=>n.textContent),focus:document.activeElement?.textContent?.slice(0,80),alert:document.querySelector('[role=alert]')?.textContent})"));}
 async function key(key,code=key,n=key==='Enter'?13:key==='Tab'?9:key==='Escape'?27:40){await chrome.command('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode:n,...(key==='Enter'?{text:'\r'}:{})});await chrome.command('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:n});}
 async function dialogReady(title){await wait(`(()=>{const d=document.querySelector('dialog[open]');return d?.querySelector('h2')?.textContent===${JSON.stringify(title)} && document.activeElement===d.querySelector('[data-dialog-initial]');})()`,'Diálogo sin foco inicial: '+title);}
 async function action(text){await evaluate(`(()=>{const b=Array.from(document.querySelectorAll('button')).find(n=>n.textContent.trim()===${JSON.stringify(text)});if(!b||b.disabled)throw Error('Acción no disponible');b.focus()})()`);await key('Enter');}
 async function select(id,value){await evaluate(`document.getElementById(${JSON.stringify(id)}).focus()`);await key('Enter');await wait("!!document.querySelector('[role=listbox]')",'No abrió selector');await evaluate(`(()=>{const n=Array.from(document.querySelectorAll('[role=option]')).find(n=>n.textContent.includes(${JSON.stringify(value)}));if(!n)throw Error('Opción no disponible');n.click()})()`);}
 async function capture(stage){for(const width of [390,1280])for(const theme of ['light','dark']){
  await chrome.command('Emulation.setDeviceMetricsOverride',{width,height:950,deviceScaleFactor:1,mobile:width===390});await evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);await evaluate('window.scrollTo(0,0)');await delay(100);
  assert.equal(await evaluate(`document.documentElement.scrollWidth<=${width}`),true,'Desborde '+stage+' '+width);
  if(evidence){await evaluate("(()=>{if(!document.querySelector('#evidence-style')){const s=document.createElement('style');s.id='evidence-style';s.textContent='nextjs-portal{display:none!important}';document.head.appendChild(s)}})()");await mkdir(evidence,{recursive:true});const shot=await chrome.command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});await writeFile(resolve(evidence,stage+'-'+width+'-'+theme+'.png'),Buffer.from(shot.data,'base64'));}
 }}
 async function reset(){await action('Preparar otro archivo');await dialogReady('¿Cambiar de archivo?');await action('Descartar y cambiar archivo');await wait("!!document.querySelector('#import-file')",'No reinició');}
 async function upload(path){const dom=await chrome.command('DOM.getDocument');const {nodeId}=await chrome.command('DOM.querySelector',{nodeId:dom.root.nodeId,selector:'#import-file'});await chrome.command('DOM.setFileInputFiles',{nodeId,files:[resolve(path)]});}
 try{
  await wait("!!document.querySelector('#import-file')",'Vista no disponible');
  await capture('archivo');
  await action('Descargar archivo de prueba');await dialogReady('Descargar archivo de prueba');
  assert.equal(await evaluate("Array.from(document.querySelectorAll('dialog[open] button')).find(n=>n.textContent.trim()==='Descargar').disabled"),true);
  await capture('descarga-formato');await key('Escape');await wait("!document.querySelector('dialog[open]')",'Escape no cerró descarga');
  assert.equal(await evaluate('document.activeElement.textContent.trim()'),'Descargar archivo de prueba');
  for(const format of ['CSV','XLSX']){
   await action('Descargar archivo de prueba');await dialogReady('Descargar archivo de prueba');await select('download-format',format);await action('Descargar');await wait("!document.querySelector('dialog[open]')",'Descarga no cierra diálogo');
   const name='clubes-sinteticos.'+format.toLowerCase();let actual;
   for(let n=0;n<100;n++){try{actual=await readFile(resolve(downloads,name));break;}catch{await delay(50);}}
   assert.ok(actual,'No se descargó '+format);assert.deepEqual(actual,await readFile(resolve('public/examples/imports',name)),'Contenido incorrecto '+format);
  }

  await chrome.command('Emulation.setDeviceMetricsOverride',{width:390,height:950,deviceScaleFactor:1,mobile:true});
  await evaluate("document.querySelector('[aria-label=\"Abrir menú de gestión\"]').focus()");await key('Enter');
  await wait("!!document.querySelector('[aria-label=\"Cerrar menú de gestión\"]') && document.activeElement.getAttribute('aria-label')==='Cerrar menú de gestión'",'Menú móvil no recibe foco');await key('Escape');
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'),'Abrir menú de gestión');
  // Teclado real en el selector compartido: abrir, recorrer, cancelar y conservar foco.
  await evaluate("document.querySelector('#import-entity').focus()");await key('Enter');await key('ArrowDown');await key('Escape');assert.equal(await evaluate("document.activeElement.id"),'import-entity');
  assert.equal(await evaluate("getComputedStyle(document.activeElement).outlineStyle!=='none'"),true,'Sin foco visible');
  await key('Tab');assert.notEqual(await evaluate('document.activeElement.tagName'),'BODY');
  await upload('public/examples/imports/clubes-sinteticos.csv');
  await wait("!!document.querySelector('#map-reference')",'CSV no abrió mapeo');assert.equal(await evaluate('document.activeElement.textContent'),'Relaciona las columnas del archivo');
  await capture('columnas');
  await select('map-name','Sin asignar');await action('Preparar vista previa');await wait("!!document.querySelector('[role=alert]')",'Mapeo incompleto no bloqueado');assert.equal(await evaluate("document.activeElement.getAttribute('role')"),'alert');
  await select('map-name','nombre');await action('Preparar vista previa');await wait("!!document.querySelector('[aria-label=\"Fila 2\"]')",'Falta vista previa');
  assert.equal(await evaluate("document.querySelectorAll('article').length"),7);
  assert.equal(await evaluate("Array.from(document.querySelectorAll('article input[type=checkbox]')).filter(n=>!n.disabled).length"),1);
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Fila 7\"]').textContent.includes('Coincidencia ambigua')"),true);
  await capture('filas');
  await select('row-filter','Coincidencia ambigua');assert.equal(await evaluate("document.querySelectorAll('article').length"),1);await select('row-filter','Todas las filas');
  await evaluate("document.querySelector('article summary').focus()");await key('Enter');assert.equal(await evaluate("document.querySelector('article details').open"),true);
  await action('Seleccionar listas para revisar (1)');await action('Revisar resumen');await wait("Array.from(document.querySelectorAll('h2')).some(n=>n.textContent==='Resumen de la revisión')",'Falta resumen');
  assert.equal(await evaluate("document.body.textContent.includes('Filas originales seleccionadas: 3.')"),true);await capture('resumen');
  await action('Simular confirmación');await dialogReady('Confirmar selección simulada');assert.equal(await evaluate("document.querySelector('dialog[open]').contains(document.activeElement)"),true);await capture('confirmacion');
  await key('Escape');await wait("!document.querySelector('dialog[open]')",'Escape no cerró');assert.equal(await evaluate('document.activeElement.textContent.trim()'),'Simular confirmación');
  await action('Simular confirmación');await dialogReady('Confirmar selección simulada');await evaluate("document.querySelector('dialog[open] input[type=checkbox]').click()");await action('Confirmar simulación');await wait("document.body.textContent.includes('Selección confirmada en la simulación')",'Falta resultado explícito');
  await action('Volver a las filas');await action('Revisar resumen');assert.equal(await evaluate("document.body.textContent.includes('Selección confirmada en la simulación')"),true,'Resumen no recuperable');
  await action('Volver a las filas');await evaluate("document.querySelector('article input:not(:disabled)').click()");await evaluate("document.querySelector('article input:not(:disabled)').click()");await action('Revisar resumen');assert.equal(await evaluate("document.body.textContent.includes('Selección confirmada en la simulación')"),false,'Cambiar selección conserva un acuse obsoleto');
  await reset();await upload('public/examples/imports/clubes-sinteticos.xlsx');await wait("!!document.querySelector('#map-reference')",'XLSX no abrió mapeo');await action('Preparar vista previa');await wait("document.querySelectorAll('article').length===7",'XLSX no produce las mismas filas');await action('Seleccionar listas para revisar (1)');await action('Revisar resumen');await reset();
  for(const [path,message] of [['formula.xlsx','contiene fórmulas'],['dos-hojas.xlsx','una sola hoja'],['expansion-excesiva.xlsx','estructura no admitida']]){
   await upload('tests/fixtures/imports/'+path);await wait("!!document.querySelector('[role=alert]')",'XLSX riesgoso no bloqueado');
   assert.equal(await evaluate(`document.querySelector('[role=alert]').textContent.includes(${JSON.stringify(message)})`),true,path);
  }
  await upload('tests/fixtures/imports/cadenas-compartidas.xlsx');await wait("!!document.querySelector('#map-reference')",'Sin lectura de cadenas compartidas');await action('Preparar vista previa');await wait("document.querySelectorAll('article').length===7",'Cadenas compartidas alteran datos');await action('Seleccionar listas para revisar (1)');await action('Revisar resumen');await reset();
  // Archivo malformado: evento de carga sintético, mismo lector real.
  for(const [name,text] of [['vacio.csv',''],['roto.csv','referencia,nombre\n"incompleto'],['enganoso.xlsx','no es zip'],['formula.csv','referencia,nombre\nABC,=1+1']]){
   await evaluate(`(()=>{const dt=new DataTransfer();dt.items.add(new File([${JSON.stringify(text)}],${JSON.stringify(name)}));const f=document.querySelector('#import-file');f.files=dt.files;f.dispatchEvent(new Event('change',{bubbles:true}));})()`);
   if(name==='formula.csv'){await wait("!!document.querySelector('#map-reference')",'Falta fórmula CSV');await action('Preparar vista previa');await wait("!!document.querySelector('article')",'Sin vista fórmula');assert.equal(await evaluate("document.querySelector('article').textContent.includes('Con errores')"),true);await action('Ajustar columnas');await action('Cambiar archivo');await dialogReady('¿Cambiar de archivo?');await action('Descartar y cambiar archivo');}
   else {await wait("!!document.querySelector('[role=alert]')",'Archivo inválido no rechazado');assert.equal(await evaluate("document.activeElement.getAttribute('role')"),'alert');}
  }
  for(const [label,dependent] of [['Equipos','import-category'],['Jugadores','import-category'],['Canchas',null],['Artículos','import-rule']]){
   await select('import-entity',label);
   if(dependent){assert.equal(await evaluate("document.querySelector('#import-file').disabled"),true,'Contexto dependiente no bloquea carga');await select(dependent,dependent==='import-rule'?'Reglamento':'Libre');}
   await action('Usar ejemplo sintético');await wait("!!document.querySelector('#map-reference')",'Sin mapeo '+label);await action('Preparar vista previa');await wait("document.querySelectorAll('article').length===7",'Sin vista por entidad '+label);await action('Ajustar columnas');await action('Cambiar archivo');await dialogReady('¿Cambiar de archivo?');await action('Descartar y cambiar archivo');
  }
  await evaluate("document.querySelector('aside details summary').click()");
  for(const [label,text,stage] of [['Carga en curso','Cargando opciones','carga'],['Sin contexto','No hay temporadas','vacio'],['Error de consulta','No pudimos cargar','error'],['Acceso denegado','No tienes acceso','denegado']]){
    await select('design-state',label);await wait(`document.body.textContent.includes(${JSON.stringify(text)})`,'Estado no disponible');await capture(stage);
  }
  await select('design-state','Recorrido completo');
  assert.equal(requests.some(u=>u.includes('/api/')),false,'La vista local no debe abrir APIs ni sesiones');
  assert.equal(requests.some(u=>!u.startsWith(origin)&&!u.startsWith('blob:')&&!u.startsWith('data:')),false,'Petición externa inesperada');
  const result={date:new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City'}).format(new Date()),route:origin+'/dev/imports',runtime:'Next.js + Chrome real; sin sesión ni base de datos',data:'sintéticos; conciliación y confirmación simuladas',formats:['CSV UTF-8','XLSX ZIP deflate con inline strings'],widths:[390,1280],themes:['light','dark'],checks:['mapeo obligatorio','CSV y XLSX generan mismas filas','cinco entidades y contexto dependiente','XLSX fórmulas, varias hojas y expansión excesiva rechazados','XLSX cadenas compartidas','menú móvil con Escape y retorno de foco','errores, duplicados y ambigüedades excluidos','selección explícita y resumen recuperable','confirmación simulada sin aplicación','descarga CSV y XLSX desde un solo botón','diálogo de formato con Escape y retorno de foco','teclado y foco visible','Escape y retorno de foco','carga/vacío/error/denegado simulados','ninguna llamada API o externa'],applied:0};
  if(evidence)await writeFile(resolve(evidence,'browser-results.json'),JSON.stringify(result,null,2)+'\n');
 }finally{await chrome.close();await rm(downloads,{recursive:true,force:true});}
});
