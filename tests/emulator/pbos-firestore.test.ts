import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment, assertFails, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, getDocs, collection } from 'firebase/firestore';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

// Refuse to run unless pointed at the exact local emulator. No production fallback.
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8085') throw new Error('Run npm run test:emulator; production access is forbidden.');
const projectId = 'demo-pbos-parity';
let env: RulesTestEnvironment;
const app = initializeApp({ projectId }, 'pbos-emulator-tests');
const db = getFirestore(app);
const { createFirestoreAdminPbosAdapter, createInMemoryPbosAdapter, PBOS_FIRESTORE_COLLECTIONS: C } = await import('../../src/services/pbos-firestore-store.ts');
const { recordBillAndRunWorkflows, getPbosOperationalState, confirmBillPayment } = await import('../../src/services/pbos-internal-workflows.ts');
const adapter = createFirestoreAdminPbosAdapter(db);

before(async () => {
  env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8085, rules: fs.readFileSync('firestore.rules', 'utf8') } });
  await env.clearFirestore();
  const fixture = createInMemoryPbosAdapter();
  await getPbosOperationalState('valayapatty-main', { adapter: fixture });
  for (const col of [C.menuCatalog, C.inventory, C.recipes]) {
    for (const row of await fixture.queryDocs(col)) await adapter.setDoc(col, row.id, row.data);
  }
});
after(async () => { await env?.cleanup(); await deleteApp(app); });

test('rules reject anonymous, unverified, staff, and owner direct canonical access', async () => {
  for (const context of [env.unauthenticatedContext(),
    env.authenticatedContext('unverified', { email: 'psivakumar1974@gmail.com', email_verified: false }),
    env.authenticatedContext('cashier', { email: 'cashier@example.test', email_verified: true }),
    env.authenticatedContext('owner', { email: 'psivakumar1974@gmail.com', email_verified: true })]) {
    const client = context.firestore();
    await assertFails(getDoc(doc(client, C.bills, 'BILL-private')));
    await assertFails(getDocs(collection(client, C.inventory)));
    await assertFails(setDoc(doc(client, C.bills, 'BILL-forged'), { outletId: 'other', paymentStatus: 'confirmed' }));
    await assertFails(setDoc(doc(client, C.idempotency, 'forged'), { outletId: 'other', idempotencyKey: 'forged' }));
    await assertFails(getDoc(doc(client, C.journalEntries, 'private-ledger')));
    await assertFails(getDoc(doc(client, C.receiptIntents, 'private-recipient')));
  }
});

test('actual Firestore billing commits inventory, bill, analytics and loyalty with reads before writes', async () => {
  const args = { adapter, outletId: 'valayapatty-main', paymentMode: 'cash' as const,
    paymentStatus: 'confirmed' as const, whatsappOptIn: false, customerPhone: '+919000000000',
    items: [{ sku: 'PG-001', qty: 1 }], idempotencyKey: 'emulator-commit' };
  const result = await recordBillAndRunWorkflows(args);
  assert.equal((await adapter.getDoc(C.bills, result.bill.billId))?.paymentStatus, 'confirmed');
  assert.equal((await adapter.getDoc(C.idempotency, args.idempotencyKey))?.entityId, result.bill.billId);
  assert.ok((await adapter.getDoc(C.analytics, args.outletId))?.confirmedRevenueInr > 0);
  assert.equal((await adapter.queryDocs(C.loyaltyCustomers)).length, 1);
  const dup = await recordBillAndRunWorkflows(args);
  assert.equal(dup.duplicate, true); assert.equal(dup.bill.billId, result.bill.billId);
});

test('real Firestore concurrent requests deduplicate and pending confirmation succeeds once', async () => {
  const args = { adapter, outletId: 'valayapatty-main', paymentMode: 'cash' as const,
    paymentStatus: 'pending' as const, whatsappOptIn: false,
    items: [{ sku: 'PG-002', qty: 1 }], idempotencyKey: 'emulator-concurrent' };
  const results = await Promise.all([recordBillAndRunWorkflows(args), recordBillAndRunWorkflows(args)]);
  assert.equal(results.filter((r) => !r.duplicate).length, 1);
  const billId = results[0].bill.billId;
  const confirmations = await Promise.all([confirmBillPayment({ adapter, billId }), confirmBillPayment({ adapter, billId })]);
  assert.equal(confirmations.every((r) => r.bill.paymentStatus === 'confirmed'), true);
  assert.equal((await adapter.queryDocs(C.bills)).length, 2);
});

test('aborted Firestore transaction persists no staged write', async () => {
  await assert.rejects(adapter.runTransaction(async (tx) => {
    tx.set(C.bills, 'BILL-rollback', { outletId: 'valayapatty-main' });
    await tx.get(C.bills, 'BILL-rollback');
    throw new Error('injected failure');
  }));
  assert.equal(await adapter.getDoc(C.bills, 'BILL-rollback'), null);
});
