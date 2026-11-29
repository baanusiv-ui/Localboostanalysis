import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createInMemoryPbosAdapter, encryptOfflineBillQueueEntry, decryptOfflineBillQueueEntry, PBOS_FIRESTORE_COLLECTIONS as C } from '../src/services/pbos-firestore-store.ts';
import { recordBillAndRunWorkflows, syncOfflineBillsBatch, confirmBillPayment } from '../src/services/pbos-internal-workflows.ts';
import { getTransactionDocRest, queryTransactionCollectionRest } from '../src/db/firestore-rest.ts';

const offline = (key: string) => ({ idempotencyKey: key, outletId: 'valayapatty-main',
  offlineCreatedAt: '2026-11-28T10:00:00.000Z', paymentMode: 'cash' as const,
  paymentStatus: 'pending' as const, whatsappOptIn: false, items: [{ sku: 'PG-001', qty: 1 }] });

test('partial batch acknowledges each committed bill and preserves pending state across replay', async () => {
  const adapter = createInMemoryPbosAdapter();
  const result = await syncOfflineBillsBatch({ adapter, offlineBills: [offline('first'),
    { ...offline('bad'), items: [] }, offline('last')] });
  assert.deepEqual(result.acknowledgments.map((a) => a.status), ['committed', 'rejected', 'committed']);
  assert.equal(result.bills.every((b) => b.paymentStatus === 'pending'), true);
  assert.equal((await adapter.queryDocs(C.bills)).length, 2);
  const replay = await syncOfflineBillsBatch({ adapter, offlineBills: [offline('first'), offline('last')] });
  assert.equal(replay.duplicateSkippedCount, 2);
  assert.equal((await adapter.queryDocs(C.bills)).length, 2);
});

test('offline sync rejects missing original keys and nested cross-outlet requests', async () => {
  const adapter = createInMemoryPbosAdapter();
  const result = await syncOfflineBillsBatch({ adapter, offlineBills: [
    { ...offline('a'), idempotencyKey: '' }, { ...offline('b'), outletId: 'other-outlet' },
  ] });
  assert.deepEqual(result.acknowledgments.map((a) => a.status), ['rejected', 'rejected']);
  assert.equal((await adapter.queryDocs(C.bills)).length, 0);
});

test('refunded bills cannot transition to confirmed', async () => {
  const adapter = createInMemoryPbosAdapter();
  const { bill } = await recordBillAndRunWorkflows({ ...offline('refunded'), adapter });
  await adapter.setDoc(C.bills, bill.billId, { ...bill, paymentStatus: 'refunded' });
  await assert.rejects(confirmBillPayment({ adapter, billId: bill.billId, outletId: bill.outletId }),
    (err: any) => err.code === 'PAYMENT_STATE_CONFLICT');
});

test('duplicate keys never reveal a bill belonging to a different outlet', async () => {
  const adapter = createInMemoryPbosAdapter();
  await recordBillAndRunWorkflows({ ...offline('shared-key'), adapter });
  await assert.rejects(recordBillAndRunWorkflows({ ...offline('shared-key'), outletId: 'another-outlet', adapter }),
    (err: any) => err.code === 'IDEMPOTENCY_OUTLET_CONFLICT');
});

test('server recovery encryption has no hardcoded or general credential-key fallback', () => {
  const old = process.env.PBOS_OFFLINE_QUEUE_KEY;
  delete process.env.PBOS_OFFLINE_QUEUE_KEY;
  try { assert.throws(() => encryptOfflineBillQueueEntry(offline('key')), (err: any) => err.code === 'OFFLINE_KEY_REQUIRED'); }
  finally { if (old !== undefined) process.env.PBOS_OFFLINE_QUEUE_KEY = old; }
  // Explicit administrator-provided historical keys remain usable for recovery,
  // even if the old deployment used a shorter key. They cannot encrypt new bills.
  const legacyKey = 'legacy-operator-key';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', crypto.createHash('sha256').update(legacyKey).digest(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(offline('legacy'))), cipher.final()]);
  assert.equal(decryptOfflineBillQueueEntry<any>({ algorithm: 'aes-256-gcm', iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64'),
    idempotencyKey: 'legacy', outletId: 'valayapatty-main', capturedAt: '' }, legacyKey).idempotencyKey, 'legacy');
  assert.throws(() => encryptOfflineBillQueueEntry(offline('new'), legacyKey));
});

test('billing rejects keys that would collide through document ID sanitization', async () => {
  const adapter = createInMemoryPbosAdapter();
  for (const idempotencyKey of ['unsafe/key', 'x'.repeat(129)]) {
    await assert.rejects(recordBillAndRunWorkflows({ ...offline(idempotencyKey), adapter }),
      (err: any) => err.code === 'INVALID_IDEMPOTENCY_KEY');
  }
  assert.equal((await adapter.queryDocs(C.bills)).length, 0);
});

test('REST snapshot reads carry the transaction token and preserve actual document IDs', async () => {
  const seen: Array<{ url: string; body: any }> = [];
  const stub = mock.method(globalThis, 'fetch', async (url: any, init: any) => {
    seen.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
    const document = { name: 'projects/demo/databases/(default)/documents/pbosBills/real-document-id',
      fields: { billId: { stringValue: 'different-domain-id' } } };
    return new Response(JSON.stringify(String(url).includes(':runQuery') ? [{ document }] : document),
      { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  try {
    const doc = await getTransactionDocRest<any>('pbosBills/real-document-id', 'test-token', 'snapshot+/=');
    const rows = await queryTransactionCollectionRest('pbosBills', { field: 'outletId', value: 'outlet-a' }, 'test-token', 'snapshot+/=');
    assert.equal(doc.billId, 'different-domain-id');
    assert.equal(rows[0].id, 'real-document-id');
    assert.ok(seen[0].url.endsWith('?transaction=snapshot%2B%2F%3D'));
    assert.equal(seen[1].body.transaction, 'snapshot+/=');
    assert.equal(seen[1].body.structuredQuery.where.fieldFilter.value.stringValue, 'outlet-a');
  } finally { stub.mock.restore(); }
});
