import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

// Actual service/action, with simulated authentication and database transport.
// No environment credentials, real case data or database mutations are used.
const bundle = await build({ bundle: true, write: false, platform: 'node', format: 'esm',
  stdin: { resolveDir: process.cwd(), contents: `
    export { refreshCaseAvailability } from './src/features/discipline/case-actions';
    export { assertCaseOperationEnabled, getCaseAvailability } from './src/features/discipline/server/case-policy';
  ` }, plugins: [{ name: 'case-access-fixtures', setup(build) {
    build.onResolve({ filter: /^(server-only|@\/server\/auth\/(authorization|session)|@\/server\/db\/prisma)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
    build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents:
      args.path === 'server-only' ? '' : args.path.endsWith('/authorization') ? `
        export class AuthorizationError extends Error {}
        export async function getPermissionGrants(tx, actor, module, action) {
          globalThis.caseFixture.requests.push({actor,module,action});
          return globalThis.caseFixture.grants.filter(g=>g.module===module && g.action===action);
        }
      ` : args.path.endsWith('/session') ? `
        export class AuthAccessError extends Error {}
        export async function requireOperationalUser() {
          if (!globalThis.caseFixture.session) throw new AuthAccessError();
          return {id:'server-actor'};
        }
      ` : `
        export function getPrisma() { return { $transaction: async callback => {
          if(globalThis.caseFixture.fail) throw Error('PRIVATE_STORAGE_KEY_AND_CONNECTION');
          return callback(new Proxy({roles:{findMany:async()=>[{id:'board'},{id:'admin'}]}}, {
            get(target,key) { if(!(key in target)) throw Error('Unexpected data access: '+String(key)); return target[key]; }
          }));
        } }; }
      ` }));
  } }] });
const service = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const grant = (overrides = {}) => ({ roleId: 'board', module: 'discipline', action: 'READ', clubId: null, leagueId: 'league-a', contextOnly: false, ...overrides });
function fixture(grants = [grant()]) { globalThis.caseFixture = { session: true, grants, requests: [], fail: false }; }

test('Comisión y Superadmin con lectura de disciplina reciben solo política cerrada, sin expedientes', async () => {
  for (const roleId of ['board', 'admin']) {
    fixture([grant({roleId})]);
    const result = await service.refreshCaseAvailability();
    assert.equal(result.ok, true);
    assert.deepEqual(Object.keys(result.availability).sort(), ['mode', 'operations']);
    assert.equal(result.availability.mode, 'preview');
    assert.ok(Object.values(result.availability.operations).every(operation => operation.allowed === false));
    assert.deepEqual(globalThis.caseFixture.requests, [{actor:'server-actor',module:'discipline',action:'READ'}]);
  }
});

test('deniega acceso por catálogo, otro rol, club o concesión contextual sin liga', async () => {
  for (const grants of [[], [grant({roleId:'admin', module:'users'})], [grant({roleId:'delegate'})],
    [grant({clubId:'club-a'})], [grant({contextOnly:true,leagueId:null})], [grant({action:'APPROVE'})]]) {
    fixture(grants);
    assert.deepEqual(await service.refreshCaseAvailability(), {ok:false,code:'FORBIDDEN'});
  }
});

test('recomprueba sesión y permisos revocados; no filtra fallos internos', async () => {
  fixture();
  assert.equal((await service.refreshCaseAvailability()).ok, true);
  globalThis.caseFixture.grants = [];
  assert.deepEqual(await service.refreshCaseAvailability(), {ok:false,code:'FORBIDDEN'});
  fixture(); globalThis.caseFixture.session = false;
  assert.deepEqual(await service.refreshCaseAvailability(), {ok:false,code:'FORBIDDEN'});
  assert.deepEqual(globalThis.caseFixture.requests, []);
  fixture(); globalThis.caseFixture.fail = true;
  assert.deepEqual(await service.refreshCaseAvailability(), {ok:false,code:'UNAVAILABLE'});
});

test('una política alterada por el cliente no desbloquea operaciones ni una consulta posterior', async () => {
  fixture();
  const result = await service.refreshCaseAvailability({role:'SUPERADMIN',confirmed:true});
  for (const [operation, value] of Object.entries(result.availability.operations)) {
    value.allowed = true;
    assert.throws(() => service.assertCaseOperationEnabled(operation), /PENDING|SEPARATE_PROCEDURE/);
  }
  assert.ok(Object.values((await service.refreshCaseAvailability()).availability.operations).every(value => !value.allowed));
});
