import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {childEnvironment} from './ci/delegate-isolated-runtime.mjs';

// Servidor propio en loopback, sin sesión, BD ni credenciales del entorno habitual.
const listener=createServer();
await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve);});
const port=listener.address().port;
await new Promise(resolve=>listener.close(resolve));
const origin=`http://127.0.0.1:${port}`;
const env={...childEnvironment(process.env),NODE_ENV:'development',NEXT_TELEMETRY_DISABLED:'1',AUTH_TEST_RUN:'1',
 NEXTAUTH_URL:origin,NEXTAUTH_SECRET:randomBytes(48).toString('hex'),DATABASE_URL:'',DIRECT_URL:'',
 VMX_API_KEY:'',SUPABASE_URL:'https://storage.example.test',SUPABASE_STORAGE_SERVER_KEY:'',
 ACCOUNT_EMAIL_ENABLED:'false',PASSWORD_RECOVERY_ENABLED:'false'};
const server=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--hostname','127.0.0.1','--port',String(port)],{
 env,stdio:['ignore','ignore','ignore'],detached:process.platform!=='win32'});
let exited=false,tests;
const stopped=new Promise(resolve=>{server.once('exit',()=>{exited=true;resolve();});server.once('error',()=>{exited=true;resolve();});});
function stopServer(signal){if(!server.pid||exited)return;try{process.kill(process.platform==='win32'?server.pid:-server.pid,signal);}catch(error){if(error.code!=='ESRCH')throw error;}}
const cancel=()=>{tests?.kill('SIGTERM');stopServer('SIGTERM');};
process.once('SIGINT',cancel);process.once('SIGTERM',cancel);
try{
 let ready=false;
 const deadline=Date.now()+120000;
 while(Date.now()<deadline&&!exited){
  try{const r=await fetch(origin+'/dev/imports',{signal:AbortSignal.timeout(10000)});await r.arrayBuffer();if(r.ok){ready=true;break;}}catch{ /* arranque/compilación */ }
  await delay(250);
 }
 if(!ready)throw Error('PDGLD-171: el servidor aislado no quedó disponible.');
 tests=spawn(process.execPath,['--test','tests/e2e/import-preview.test.mjs'],{env:{...env,IMPORT_PREVIEW_ORIGIN:origin,
  ...(process.env.CHROME_BIN?{CHROME_BIN:process.env.CHROME_BIN}:{}),
  ...(process.env.IMPORT_EVIDENCE_DIR?{IMPORT_EVIDENCE_DIR:process.env.IMPORT_EVIDENCE_DIR}:{})},stdio:'inherit'});
 const code=await new Promise((resolve,reject)=>{tests.once('exit',resolve);tests.once('error',reject);});
 if(code!==0)throw Error('PDGLD-171: falló el recorrido aislado de importación.');
}finally{
 process.removeListener('SIGINT',cancel);process.removeListener('SIGTERM',cancel);
 stopServer('SIGTERM');
 await Promise.race([stopped,delay(3000)]);
 if(!exited){stopServer('SIGKILL');await stopped;}
}
