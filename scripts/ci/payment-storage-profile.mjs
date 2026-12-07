import assert from 'node:assert/strict';
import { PREVIEW_PROJECT } from '../preview/runtime-plan.mjs';

/** Solo Storage de pruebas. Nunca acepta una conexión SQL ni otro proyecto. */
export function paymentStorageEnvironment(source) {
  assert.ok(source.SUPABASE_URL, 'Configura SUPABASE_URL del Storage de pruebas');
  let url;
  try { url = new URL(source.SUPABASE_URL); } catch { throw new Error('URL de Storage de pruebas inválida'); }
  assert.ok(url.href === `https://${PREVIEW_PROJECT}.supabase.co/`, 'Storage debe pertenecer al proyecto de pruebas autorizado');
  assert.equal(source.SUPABASE_PAYMENT_RECEIPTS_BUCKET, 'comprobantes-pagos');
  assert.ok(source.SUPABASE_STORAGE_SERVER_KEY && !/\s/.test(source.SUPABASE_STORAGE_SERVER_KEY), 'Configura la clave privada de Storage de pruebas en el entorno');
  return { SUPABASE_URL: url.origin, SUPABASE_STORAGE_SERVER_KEY: source.SUPABASE_STORAGE_SERVER_KEY,
    SUPABASE_PAYMENT_RECEIPTS_BUCKET: 'comprobantes-pagos', PAYMENT_STORAGE_REAL_TEST: '1' };
}
