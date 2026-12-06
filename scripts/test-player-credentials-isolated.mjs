import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import pg from 'pg';
import { createAuthFixtures } from '../tests/integration/auth-fixtures.mjs';
import {childEnvironment} from './ci/delegate-isolated-runtime.mjs';

// Un contenedor propio, sin volumen ni conexión heredada del entorno.
const nonce = randomBytes(8).toString('hex');
const container = `pdgld17-80-${nonce}`;
const database = `pdgld48_test_${nonce}`;
const major=process.argv.find(a=>a.startsWith('--postgres='))?.split('=')[1]??'15';
if(!['15','17'].includes(major))throw Error('INVALID_POSTGRES_VERSION');
let appPort=3099;
if(process.argv.includes('--http')){
  const reservation=createServer();
  await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',resolve);});
  appPort=reservation.address().port;
  await new Promise((resolve,reject)=>reservation.close(error=>error?reject(error):resolve()));
}
const docker = args => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
let created = false;
try {
  docker(['run', '-d', '--name', container, '--label', 'pdgld.ticket=PDGLD-17-80', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '-e', `POSTGRES_DB=${database}`, '-p', '127.0.0.1::5432', `postgres:${major}`]);
  created = true;
  const port = docker(['port', container, '5432/tcp']).split(':').at(-1);
  const url = `postgresql://postgres:synthetic-local-only@127.0.0.1:${port}/${database}`;
  let ready = false;
  for (let n = 0; n < 40; n++) {
    try { docker(['exec', container, 'pg_isready', '-U', 'postgres']); ready = true; break; }
    catch { await new Promise(resolve => setTimeout(resolve, 250)); }
  }
  if (!ready) throw Error('PostgreSQL aislado no inició.');
  if(process.argv.includes('--supabase')){
    let marker;
    for(let attempt=0;attempt<30;attempt++){
      const candidate=new pg.Client({connectionString:url});
      try{await candidate.connect();await candidate.query('SELECT 1');marker=candidate;break;}catch{await candidate.end().catch(()=>undefined);await new Promise(resolve=>setTimeout(resolve,200));}
    }
    if(!marker)throw Error('PostgreSQL TCP aislado no inició.');
    try{await marker.query('CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;');}finally{await marker.end();}
  }
  const env = { ...childEnvironment(process.env),
    DATABASE_URL: url, DIRECT_URL: url, NEXTAUTH_URL: `http://127.0.0.1:${appPort}`,
    NEXTAUTH_SECRET: randomBytes(48).toString('hex'), AUTH_TEST_RUN: '1', VMX_API_KEY: '',
    PLAYER_CREDENTIALS_ONLY: '1', PLAYER_CREDENTIAL_HTTP_RUN:process.argv.includes('--http')?'1':'0', PLAYER_CREDENTIAL_BROWSER_RUN:process.argv.includes('--browser')?'1':'0',
    CREDENTIAL_SUPABASE_SIMULATION:process.argv.includes('--supabase')?'1':'0', MATCH_ELIGIBILITY_TEST_PORT: port,
    SUPABASE_URL: 'https://storage.example.test', SUPABASE_STORAGE_SERVER_KEY: 'synthetic-only' };
  const migrate = spawnSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env, encoding: 'utf8' });
  if (migrate.status !== 0) { console.log((migrate.stdout+migrate.stderr).replaceAll(url,'[conexión aislada]')); throw Error('Fallaron migraciones en el contenedor propio.'); }
  const diff=spawnSync(process.execPath,['node_modules/prisma/build/index.js','migrate','diff','--from-config-datasource','--to-schema','prisma/schema.prisma','--exit-code'],{env,encoding:'utf8'});
  if(diff.status!==0){console.log((diff.stdout+diff.stderr).replaceAll(url,'[conexión aislada]'));throw Error('Drift tras reconstruir migraciones de credenciales.');}
  const fixture = new pg.Client({ connectionString: url });
  await fixture.connect();
  try { await createAuthFixtures(fixture); } finally { await fixture.end(); }
  const test = spawnSync(process.execPath, ['--conditions=react-server', '--import', 'tsx', '--test', 'tests/integration/player-registrations.test.ts'], { env, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  console.log((test.stdout + test.stderr).replaceAll(url, '[conexión aislada]'));
  if (test.status !== 0) throw Error('Falló la integración de credenciales.');
} finally {
  if (created) docker(['rm', '-f', container]);
}
