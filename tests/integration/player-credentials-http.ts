import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { spawn, spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import * as argon2 from "argon2";
import type { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { Browser } from "./auth.test.mjs";
import { launchChrome } from "../e2e/chrome-session.mjs";
import { credentialReadSchema } from "../../src/features/players/credential-contract";
import { readPlayerCredentialForActor } from "../../src/features/players/server/credential-service";
import { lockAuthorization } from "../../src/server/auth/authorization";

/** Sesiones, HTTP y Chrome reales. Solo el proveedor documental de los fixtures es sintético. */
export async function runPlayerCredentialHttpTests(t:TestContext,db:PrismaClient,actors:Record<string,string>,id:string,oldDocumentId:string){
  const base=new URL(process.env.NEXTAUTH_URL!).origin;
  assert.equal(new URL(base).hostname,"127.0.0.1");
  const syntheticPassword="Credencial-Sintetica-17-80!";
  const hash=await argon2.hash(syntheticPassword,{type:argon2.argon2id});
  await db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT set_config('app.user_id',${actors.admin},true),set_config('app.reason','Sesiones sintéticas de credenciales',true)`;
    await tx.users.updateMany({where:{id:{in:Object.values(actors)}},data:{password_hash:hash}});
  });
  const app=spawn(process.execPath,["node_modules/next/dist/bin/next","dev","--hostname","127.0.0.1","--port",new URL(base).port],{
    env:{...process.env,NODE_ENV:"development"},windowsHide:true,stdio:["ignore","pipe","pipe"]
  });
  let diagnostic="";
  for(const stream of [app.stdout,app.stderr])stream.on('data',chunk=>{diagnostic=(diagnostic+chunk.toString()).slice(-6000);});
  const endpoint=`/api/player-registrations/${id}/credential`;
  const privatePage=`/players/registrations/${id}/credential`;
  const own=new Browser(base),foreign=new Browser(base),anonymous=new Browser(base);
  const detail=await readPlayerCredentialForActor(actors.delegate,id);
  assert.ok(detail.credential);
  const imagePath=`${endpoint}?download=image&documentId=${detail.credential.documentId}`;
  const verificationPath=new URL(detail.credential.verificationUrl!).pathname;
  const headers={origin:base,"content-type":"application/json","X-Expected-Actor-Id":actors.delegate};
  try{
    let ready=false;
    for(let n=0;n<120;n++){
      if(app.exitCode!==null)throw Error("CREDENTIAL_TEST_SERVER_EXITED");
      try{if((await fetch(base+"/api/auth/csrf",{signal:AbortSignal.timeout(2000)})).ok){ready=true;break;}}catch{}
      await new Promise(resolve=>setTimeout(resolve,250));
    }
    assert.ok(ready,"Servidor de credenciales disponible");
    for(const [client,actor]of [[own,actors.delegate],[foreign,actors.other]] as const){
      const account=await db.users.findUniqueOrThrow({where:{id:actor},select:{email:true}});
      await client.login(account.email!,syntheticPassword);
      assert.equal((await client.session()).user.id,actor);
    }
    await t.test("HTTP: sesión real, lectura privada mínima y denegación de otro club",async()=>{
      assert.equal((await anonymous.request(endpoint)).status,401);
      assert.equal((await foreign.request(endpoint)).status,403);
      const response=await own.request(endpoint);assert.equal(response.status,200);
      assert.match(response.headers.get('cache-control')!,/private.*no-store/);
      const value=credentialReadSchema.parse(await response.json());
      assert.equal(value.credential!.documentId,detail.credential!.documentId);
      for(const key of ['curp','birth_date','password_hash','storage_key','encrypted_mfa_secret'])assert.ok(!JSON.stringify(value).includes(`"${key}"`));
      const page=await own.request(privatePage);assert.equal(page.status,200);assert.ok((await page.text()).includes("Credencial del jugador"));
    });
    await t.test("HTTP: descarga PNG exacta, privada e inaccesible con versión antigua o ajena",async()=>{
      assert.equal((await anonymous.request(imagePath)).status,401);assert.equal((await foreign.request(imagePath)).status,403);
      assert.equal((await own.request(`${endpoint}?download=image&documentId=${oldDocumentId}`)).status,403);
      assert.equal((await own.request(`${endpoint}?download=image&documentId=${randomUUID()}`)).status,403);
      const response=await own.request(imagePath);assert.equal(response.status,200);
      assert.equal(response.headers.get('content-type'),'image/png');assert.equal(response.headers.get('x-content-type-options'),'nosniff');
      assert.match(response.headers.get('content-disposition')!,/^attachment/);assert.match(response.headers.get('cache-control')!,/private.*no-store/);
      const bytes=Buffer.from(await response.arrayBuffer());assert.equal((await sharp(bytes).metadata()).format,'png');
      const row=await db.player_credentials.findUniqueOrThrow({where:{id:detail.credential!.documentId},select:{image_data:true}});
      assert.deepEqual(bytes,Buffer.from(row.image_data));
    });
    await t.test("HTTP: protección de origen/actor, límite de cuerpo y conciliación idempotente",async()=>{
      assert.equal((await own.request(endpoint,{method:'POST',headers:{...headers,origin:'https://cross-site.example.test'},body:'{}'})).status,403);
      assert.equal((await own.request(endpoint,{method:'POST',headers:{...headers,'X-Expected-Actor-Id':actors.other},body:'{}'})).status,403);
      assert.equal((await own.request(endpoint,{method:'POST',headers:{...headers,'sec-fetch-site':'cross-site'},body:'{}'})).status,403);
      assert.equal((await foreign.request(endpoint,{method:'POST',headers:{...headers,'X-Expected-Actor-Id':actors.other},body:'{}'})).status,403);
      assert.equal((await own.request(endpoint,{method:'POST',headers,body:'x'.repeat(101)})).status,413);
      assert.equal((await own.request(endpoint,{method:'POST',headers,body:'{'})).status,400);
      const count=await db.player_credentials.count({where:{registration_id:id}});
      for(let n=0;n<2;n++){
        const result=await own.request(endpoint,{method:'POST',headers,body:'{}'});assert.equal(result.status,200);
        assert.equal((await result.json()).documentId,detail.credential!.documentId);
      }
      assert.equal(await db.player_credentials.count({where:{registration_id:id}}),count);
    });
    await t.test("HTTP: el contrato rechaza entradas extra o formas JSON ajenas",async()=>{
      for(const body of ['null','[]','{"force":true}']){
        const result=await own.request(endpoint,{method:'POST',headers,body});assert.equal(result.status,400,`Contrato estricto para ${body}`);
      }
    });
    await t.test("QR anónimo real: HTML/RSC sin identidad, fotografía ni documentos",async()=>{
      const result=await anonymous.request(verificationPath);assert.equal(result.status,200);
      const html=await result.text();assert.ok(html.includes('Verificar credencial deportiva'));assert.ok(html.includes(detail.credential!.referenceNumber));
      assert.match(html,/noindex/);assert.match(html,/no-referrer/);
      const person=await db.player_registrations.findUniqueOrThrow({where:{id},select:{people:{select:{curp:true}}}});
      for(const forbidden of [detail.credential!.playerName,id,detail.credential!.photo!.documentId,person.people.curp!,'"playerName"','"photo"','storage_key'])assert.ok(!html.includes(forbidden),"La verificación anónima contiene información privada");
      const unknown=await anonymous.request('/verify/player-credentials/'+"a".repeat(43));assert.equal(unknown.status,200);assert.match(await unknown.text(),/No es posible verificar/);
    });
    if(process.env.PLAYER_CREDENTIAL_BROWSER_RUN==='1')await t.test("Chrome real: credencial, temas, móvil, impresión, error de imagen y QR mínimo",async()=>{
      const browser=await launchChrome(base+'/login');
      const ev=(expression:string)=>browser.evaluate(expression);
      const wait=async(expression:string)=>{
        const deadline=Date.now()+60000;
        while(Date.now()<deadline){try{if(await ev(expression))return;}catch{}await new Promise(resolve=>setTimeout(resolve,100));}
        throw Error(`CREDENTIAL_BROWSER_TIMEOUT ${expression}`);
      };
      try{
        for(const [name,value]of own.cookies)await browser.command('Network.setCookie',{name,value,url:base});
        await browser.command('Page.navigate',{url:base+privatePage});
        const loaded="document.querySelector('[data-player-credential-print] img')?.naturalWidth>0";
        await wait(loaded);
        for(const width of [390,1280])for(const theme of ['light','dark']){
          await browser.command('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:width===390});
          await ev(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
          assert.ok(await ev('document.documentElement.scrollWidth<=innerWidth'),`Sin desbordamiento en ${width}/${theme}`);
          assert.equal(await ev("document.querySelectorAll('main').length"),1);
        }
        const imageLink=await ev("[...document.querySelectorAll('a[download]')].find(a=>a.textContent.includes('Descargar imagen'))?.getAttribute('href')");
        assert.equal(imageLink,imagePath);
        await browser.command('Emulation.setEmulatedMedia',{media:'print'});
        assert.equal(await ev("getComputedStyle(document.querySelector('[data-player-credential-print]')).visibility"),'visible');
        assert.equal(await ev("getComputedStyle(document.querySelector('h1')).visibility"),'hidden');
        await browser.command('Emulation.setEmulatedMedia',{media:''});
        await browser.command('Network.enable');
        await browser.command('Network.setBlockedURLs',{urls:[base+endpoint+'?download=image*']});
        await browser.command('Page.reload');await wait("document.body.innerText.includes('No se pudo cargar la imagen')");
        assert.equal(await ev("[...document.querySelectorAll('button')].find(b=>b.textContent==='Imprimir credencial').disabled"),true);
        await browser.command('Network.setBlockedURLs',{urls:[]});
        await ev("[...document.querySelectorAll('button')].find(b=>b.textContent==='Comprobar emisión automática').click()");
        await wait(loaded+" && ![...document.querySelectorAll('button')].find(b=>b.textContent==='Imprimir credencial').disabled");
        assert.equal(await ev("[...document.querySelectorAll('button')].find(b=>b.textContent==='Imprimir credencial').disabled"),false);
        await ev("[...document.querySelectorAll('a')].find(a=>a.textContent==='Abrir verificación pública del QR').click()");
        await wait("document.querySelector('h1')?.textContent==='Verificar credencial deportiva'");
        assert.ok(!(await ev('document.body.innerText')).includes(detail.credential!.playerName));
      }finally{await browser.close();}
    });
    await t.test("HTTP: perder el permiso invalida consulta, imagen y conciliación",async()=>{
      await db.$transaction(async tx=>{
        await lockAuthorization(tx,'exclusive');
        await tx.$queryRaw`SELECT set_config('app.user_id',${actors.admin},true),set_config('app.reason','Retiro sintético de permiso de credencial',true)`;
        await tx.$executeRaw`UPDATE sports_management.user_roles SET ends_at=clock_timestamp() WHERE user_id=${actors.delegate}::uuid AND ends_at IS NULL`;
      });
      assert.equal((await own.request(endpoint)).status,403);assert.equal((await own.request(imagePath)).status,403);
      assert.equal((await own.request(endpoint,{method:'POST',headers,body:'{}'})).status,403);
      assert.equal((await anonymous.request(verificationPath)).status,200);
    });
  }catch(error){console.error(diagnostic.replaceAll(base,'[servidor aislado]'));throw error;}
  finally{
    if(app.pid&&app.exitCode===null){
      if(process.platform==='win32')spawnSync('taskkill',['/PID',String(app.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
      else{app.kill('SIGTERM');await new Promise(resolve=>{const timer=setTimeout(()=>{app.kill('SIGKILL');resolve(undefined);},3000);app.once('exit',()=>{clearTimeout(timer);resolve(undefined);});});}
    }
    // Quitar exclusivamente las rutas generadas por este servidor temporal.
    const path='tsconfig.json',current=await readFile(path,'utf8'),config=JSON.parse(current);
    const prefix=`.next-auth-tests-${new URL(base).port}/`;
    const includes=config.include.filter((entry:string)=>!entry.startsWith(prefix));
    if(includes.length!==config.include.length){config.include=includes;await writeFile(path,JSON.stringify(config,null,2)+'\n');}
  }
}
