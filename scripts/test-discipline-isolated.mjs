import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { childEnvironment } from './ci/delegate-isolated-runtime.mjs';
const major = process.argv[2] ?? '15';
if (!['15', '17'].includes(major)) throw Error('Versión permitida: 15 o 17');
const container = `pdgld27-${randomBytes(8).toString('hex')}`;
const database = `pdgld48_test_${randomBytes(8).toString('hex')}`;
const docker = args => execFileSync('docker', args, { encoding:'utf8', stdio:['ignore','pipe','pipe'] }).trim();
let created = false;
try {
  docker(['run','-d','--name',container,'--label','pdgld.ticket=PDGLD-27','-e','POSTGRES_HOST_AUTH_METHOD=trust','-e',`POSTGRES_DB=${database}`,'-p','127.0.0.1::5432',`postgres:${major}`]); created = true;
  const port = docker(['port',container,'5432/tcp']).split(':').at(-1);
  for(let n=0;n<80;n++){try{docker(['exec',container,'pg_isready','-U','postgres']);break;}catch{await new Promise(r=>setTimeout(r,250));}}
  console.log(docker(['exec',container,'psql','-U','postgres','-d',database,'-Atc','SHOW server_version']));
  const url = `postgresql://postgres:synthetic@127.0.0.1:${port}/${database}`;
  const env = {...childEnvironment(process.env),DATABASE_URL:url,DIRECT_URL:url,NEXTAUTH_URL:'http://127.0.0.1:3099',NEXTAUTH_SECRET:randomBytes(48).toString('hex'),DISCIPLINE_ISOLATED:'1'};
  for(const args of [['node_modules/prisma/build/index.js','migrate','deploy'],['--conditions=react-server','--import','tsx','--test','tests/integration/disciplinary-cases.test.ts']]){
    const run = spawnSync(process.execPath,args,{env,encoding:'utf8',maxBuffer:8*1024*1024});
    console.log(args.includes('migrate') && run.status===0 ? 'Migraciones aplicadas en PostgreSQL desechable.' : (run.stdout+run.stderr).replaceAll(url,'[base desechable]'));
    if(run.status!==0)throw Error('Falló la prueba aislada de expedientes');
  }
} finally { if(created)docker(['rm','-f',container]); }
