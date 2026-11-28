import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { EncryptedOfflineBillQueue, isRetryableBillingError } from '../src/lib/pbos-offline-queue.ts';

const bill = (key: string, outletId = 'outlet-a') => ({
  outletId, idempotencyKey: key, paymentStatus: 'pending' as const, paymentMode: 'cash' as const,
  customerPhone: 'private-customer-phone', items: [{ sku: 'PG-001', qty: 2 }],
});
const dbName = () => `test-${crypto.randomUUID()}`;

test('encrypted queue survives reopen and stores no plaintext customer payload or exportable key', async () => {
  const name = dbName();
  const first = new EncryptedOfflineBillQueue('cashier-a', 'outlet-a', name);
  await first.enqueue(bill('restart'));
  await first.close();
  const second = new EncryptedOfflineBillQueue('cashier-a', 'outlet-a', name);
  assert.equal((await second.list())[0].customerPhone, 'private-customer-phone');
  const db = await new Promise<IDBDatabase>((resolve) => { const r = indexedDB.open(name); r.onsuccess = () => resolve(r.result); });
  const rows = await new Promise<any[]>((resolve) => { const r = db.transaction('bills').objectStore('bills').getAll(); r.onsuccess = () => resolve(r.result); });
  assert.equal(JSON.stringify(rows).includes('private-customer-phone'), false);
  const keys = await new Promise<CryptoKey[]>((resolve) => { const r = db.transaction('keys').objectStore('keys').getAll(); r.onsuccess = () => resolve(r.result); });
  assert.equal(keys[0].extractable, false);
  await assert.rejects(crypto.subtle.exportKey('raw', keys[0]));
  db.close(); await second.close();
});

test('partial acknowledgments remove only submitted durable successes and block permanent failures', async () => {
  const queue = new EncryptedOfflineBillQueue('cashier', 'outlet-a', dbName());
  await queue.enqueue(bill('good')); await queue.enqueue(bill('bad')); await queue.enqueue(bill('later'));
  await queue.acknowledge([
    { idempotencyKey: 'good', status: 'committed', billId: 'BILL-1' },
    { idempotencyKey: 'bad', status: 'rejected', code: 'OUTLET_MISMATCH' },
    { idempotencyKey: 'later', status: 'committed', billId: 'BILL-2' },
  ], ['good', 'bad']);
  const left = await queue.list();
  assert.deepEqual(left.map((b) => b.idempotencyKey).sort(), ['bad', 'later']);
  assert.equal(left.find((b) => b.idempotencyKey === 'bad')?.syncBlocked, true);
  await queue.acknowledge([{ idempotencyKey: 'later', status: 'retry' }], ['later']);
  assert.equal((await queue.list()).length, 2);
  await queue.close();
});

test('two tabs share one key without lost updates; another user or outlet cannot list their bills', async () => {
  const name = dbName();
  const a = new EncryptedOfflineBillQueue('cashier', 'outlet-a', name);
  const b = new EncryptedOfflineBillQueue('cashier', 'outlet-a', name);
  await Promise.all([a.enqueue(bill('a')), b.enqueue(bill('b'))]);
  assert.equal((await a.list()).length, 2);
  await assert.rejects(a.enqueue(bill('a')));
  await assert.rejects(a.enqueue(bill('cross-outlet', 'outlet-b')), /outlet/);
  const otherUser = new EncryptedOfflineBillQueue('different-cashier', 'outlet-a', name);
  const otherOutlet = new EncryptedOfflineBillQueue('cashier', 'outlet-b', name);
  assert.deepEqual(await otherUser.list(), []); assert.deepEqual(await otherOutlet.list(), []);
  await Promise.all([a.close(), b.close(), otherUser.close(), otherOutlet.close()]);
});

test('corrupt ciphertext fails loudly without discarding any records', async () => {
  const name = dbName(); const queue = new EncryptedOfflineBillQueue('cashier', 'outlet-a', name);
  await queue.enqueue(bill('tamper'));
  const db = await new Promise<IDBDatabase>((resolve) => { const r = indexedDB.open(name); r.onsuccess = () => resolve(r.result); });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('bills', 'readwrite'); const store = tx.objectStore('bills');
    const read = store.getAll(); read.onsuccess = () => { store.put({ ...read.result[0], ciphertext: new ArrayBuffer(24) }); };
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
  });
  await assert.rejects(queue.list());
  const count = await new Promise<number>((resolve) => { const r = db.transaction('bills').objectStore('bills').count(); r.onsuccess = () => resolve(r.result); });
  assert.equal(count, 1); db.close(); await queue.close();
});

test('quota/transaction abort is surfaced instead of claiming a safely saved bill', async () => {
  const name = dbName(); const queue = new EncryptedOfflineBillQueue('cashier', 'outlet-a', name);
  await queue.enqueue(bill('first'));
  const original = IDBObjectStore.prototype.add;
  IDBObjectStore.prototype.add = function (...args: Parameters<typeof original>) {
    this.transaction.abort(); return original.apply(this, args);
  };
  try { await assert.rejects(queue.enqueue(bill('quota'))); }
  finally { IDBObjectStore.prototype.add = original; }
  assert.equal((await queue.list()).length, 1); await queue.close();
});

test('only network and transient HTTP errors qualify for ordinary retries', () => {
  assert.equal(isRetryableBillingError(new TypeError('Failed to fetch')), true);
  for (const status of [408, 429, 500, 503]) assert.equal(isRetryableBillingError({ status }), true);
  for (const status of [400, 401, 403, 404, 409, 422]) assert.equal(isRetryableBillingError({ status }), false);
});
