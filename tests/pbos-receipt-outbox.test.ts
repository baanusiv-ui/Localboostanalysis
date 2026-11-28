import test from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryPbosAdapter, PBOS_FIRESTORE_COLLECTIONS as C } from '../src/services/pbos-firestore-store.ts';
import { recordBillAndRunWorkflows, retryFailedReceiptDispatches } from '../src/services/pbos-internal-workflows.ts';
import { applyReceiptProviderEvidence, dispatchReceiptIntent, type ReceiptIntent } from '../src/services/pbos-receipt-outbox.ts';

const args = (key: string) => ({ outletId: 'valayapatty-main', paymentMode: 'cash' as const, paymentStatus: 'confirmed' as const,
  customerPhone: '+919000000000', whatsappOptIn: true, items: [{ sku: 'PG-001', qty: 1 }], idempotencyKey: key });
const sandbox = async () => ({ accepted: false, deliveryMode: 'inbox_sandbox' as const, providerMessageId: null, status: 'not_transmitted' });
const accepted = async () => ({ accepted: true, deliveryMode: 'meta_cloud_api' as const, providerMessageId: 'wamid.provider.1', status: 'sent' });

test('dispatch intent is durable with payment before the first provider invocation; acceptance is not delivery', async () => {
  const adapter = createInMemoryPbosAdapter();
  const result = await recordBillAndRunWorkflows({ ...args('durable-intent'), adapter, whatsappDispatcher: async (payload) => {
    const bill = await adapter.getDoc<any>(C.bills, payload.billId);
    const intent = await adapter.getDoc<ReceiptIntent>(C.receiptIntents, payload.billId);
    assert.equal(bill.paymentStatus, 'confirmed'); assert.equal(intent?.state, 'dispatching'); return accepted();
  } });
  assert.equal(result.receiptDelivery?.deliveryStatus, 'submitted_awaiting_webhook');
  await applyReceiptProviderEvidence(adapter, { providerMessageId: 'wamid.provider.1', status: 'read' });
  await applyReceiptProviderEvidence(adapter, { providerMessageId: 'wamid.provider.1', status: 'delivered' });
  assert.equal((await adapter.getDoc<ReceiptIntent>(C.receiptIntents, result.bill.billId))?.state, 'read');
});

test('concurrent workers make one claimed provider call and recover pending intent after restart', async () => {
  const adapter = createInMemoryPbosAdapter();
  const result = await recordBillAndRunWorkflows({ ...args('worker-claim'), adapter, whatsappDispatcher: sandbox });
  let calls = 0;
  const dispatcher = async () => { calls++; await new Promise((resolve) => setTimeout(resolve, 10)); return accepted(); };
  await Promise.all([retryFailedReceiptDispatches({ adapter, whatsappDispatcher: dispatcher }), retryFailedReceiptDispatches({ adapter, whatsappDispatcher: dispatcher })]);
  assert.equal(calls, 1);
  assert.equal((await adapter.getDoc<ReceiptIntent>(C.receiptIntents, result.bill.billId))?.state, 'provider_accepted');
});

test('provider timeout becomes uncertain and automatic recovery never blindly resends it', async () => {
  const adapter = createInMemoryPbosAdapter();
  const result = await recordBillAndRunWorkflows({ ...args('uncertain-timeout'), adapter, whatsappDispatcher: sandbox });
  let calls = 0;
  await dispatchReceiptIntent(adapter, async () => { calls++; return new Promise(() => {}); }, result.bill.billId, { timeoutMs: 5 });
  assert.equal((await adapter.getDoc<ReceiptIntent>(C.receiptIntents, result.bill.billId))?.state, 'acceptance_uncertain');
  await retryFailedReceiptDispatches({ adapter, whatsappDispatcher: async () => { calls++; return accepted(); } });
  assert.equal(calls, 1);
});

test('expired in-flight claim becomes uncertain while a known unsent pending intent recovers automatically', async () => {
  const adapter = createInMemoryPbosAdapter();
  const result = await recordBillAndRunWorkflows({ ...args('expired-claim'), adapter, whatsappDispatcher: sandbox });
  const intent = (await adapter.getDoc<ReceiptIntent>(C.receiptIntents, result.bill.billId))!;
  await adapter.setDoc(C.receiptIntents, intent.id, { ...intent, state: 'dispatching', leaseUntil: 1, claimToken: 'old-worker' });
  let called = false;
  await dispatchReceiptIntent(adapter, async () => { called = true; return accepted(); }, intent.id);
  assert.equal(called, false); assert.equal((await adapter.getDoc<ReceiptIntent>(C.receiptIntents, intent.id))?.state, 'acceptance_uncertain');
  await adapter.setDoc(C.receiptIntents, intent.id, { ...intent, state: 'pending', attempts: 0 });
  await retryFailedReceiptDispatches({ adapter, whatsappDispatcher: accepted });
  assert.equal((await adapter.getDoc<ReceiptIntent>(C.receiptIntents, intent.id))?.state, 'provider_accepted');
});

test('permanent authorization failures do not enter ordinary network retries', async () => {
  const adapter = createInMemoryPbosAdapter();
  const result = await recordBillAndRunWorkflows({ ...args('permanent-provider'), adapter, whatsappDispatcher: async () => {
    throw Object.assign(new Error('Forbidden'), { providerStatus: 403 });
  } });
  assert.equal((await adapter.getDoc<ReceiptIntent>(C.receiptIntents, result.bill.billId))?.state, 'permanently_failed');
  assert.equal((await retryFailedReceiptDispatches({ adapter, whatsappDispatcher: accepted })).attempted, 0);
});
