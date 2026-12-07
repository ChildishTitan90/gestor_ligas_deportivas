import assert from 'node:assert/strict';

/** Un reintento explícito de la MISMA subida tras UNCERTAIN; nunca reintenta dinero. */
export async function uploadReceiptWithRecovery(request, db, operationId) {
  const first = await request();
  if (first.status !== 'UNCERTAIN') return first;
  // La incertidumbre de Storage no acredita un pago. Comprobarlo antes del reenvío.
  assert.equal((await db.query('SELECT id FROM sports_management.payments WHERE id=$1', [operationId])).rows.length, 0);
  assert.equal((await db.query("SELECT id FROM sports_management.audit_logs WHERE id=$1 AND action='PAYMENT_OPERATION'", [operationId])).rows.length, 0);
  const recovered = await request();
  assert.deepEqual(recovered, { fileId: operationId }, 'La misma subida debe recuperarse con un único reintento explícito');
  assert.equal((await db.query('SELECT id FROM sports_management.files WHERE id=$1', [operationId])).rows.length, 1);
  console.log('Storage real: subida incierta recuperada con misma intención; cero pagos previos y una metadata, sin reintento financiero.');
  return recovered;
}
