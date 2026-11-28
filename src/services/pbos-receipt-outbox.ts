import crypto from 'node:crypto';
import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter, type PbosTransactionContext } from './pbos-firestore-store.ts';
import type { PbosBillRecord, PbosWhatsappDispatcherFn, PbosWhatsappDispatchInput } from './pbos-internal-workflows.ts';

export type ReceiptState = 'pending' | 'dispatching' | 'provider_accepted' | 'acceptance_uncertain' | 'delivered' | 'read' | 'retry_required' | 'permanently_failed';
export interface ReceiptIntent {
  id: string; outletId: string; billId: string; state: ReceiptState; payload: PbosWhatsappDispatchInput;
  attempts: number; claimToken: string | null; leaseUntil: number; nextAttemptAt: number;
  providerMessageId: string | null; lastError: string | null; createdAt: string; updatedAt: string;
}
export function stageReceiptIntent(tx: PbosTransactionContext, bill: PbosBillRecord, customerPhone: string,
  initial: { state?: ReceiptState; providerMessageId?: string | null } = {}): ReceiptIntent {
  const now = new Date().toISOString();
  const intent: ReceiptIntent = { id: bill.billId, billId: bill.billId, outletId: bill.outletId,
    state: initial.state || 'pending', attempts: 0, claimToken: null, leaseUntil: 0, nextAttemptAt: 0, providerMessageId: initial.providerMessageId || null,
    lastError: null, createdAt: now, updatedAt: now,
    payload: { outletId: bill.outletId, billId: bill.billId, billNumber: bill.billNumber, customerName: bill.customerName,
      customerPhone, grandTotalInr: bill.grandTotalInr, paymentMode: bill.paymentMode, receiptUrl: bill.receiptUrl,
      idempotencyKey: `${bill.idempotencyKey}:wa_receipt` } };
  tx.create(C.receiptIntents, intent.id, intent); return intent;
}

/** An expired send lease is uncertain: lease expiry does not prove the provider did not accept. */
export async function dispatchReceiptIntent(adapter: PbosPersistenceAdapter, dispatcher: PbosWhatsappDispatcherFn,
  billId: string, options: { now?: number; timeoutMs?: number } = {}) {
  const clock = options.now ?? Date.now(); const claimToken = crypto.randomUUID();
  const claimed = await adapter.runTransaction(async (tx) => {
    const intent = await tx.get<ReceiptIntent>(C.receiptIntents, billId);
    if (!intent) return null;
    if (intent.state === 'dispatching' && intent.leaseUntil <= clock) {
      const bill = await tx.get<PbosBillRecord>(C.bills, billId);
      const delivery = await tx.get<any>(C.receiptDeliveries, billId);
      tx.set(C.receiptIntents, billId, { ...intent, state: 'acceptance_uncertain', claimToken: null,
        lastError: 'Dispatch lease expired; reconcile provider evidence before resend.', updatedAt: new Date(clock).toISOString() });
      if (bill) tx.set(C.bills, billId, { ...bill, whatsappReceiptStatus: 'acceptance_uncertain' });
      if (delivery) tx.set(C.receiptDeliveries, billId, { ...delivery, acceptanceStatus: 'acceptance_uncertain' });
      return null;
    }
    if (!['pending','retry_required'].includes(intent.state) || intent.nextAttemptAt > clock) return null;
    if (intent.attempts >= 5) {
      const delivery = await tx.get<any>(C.receiptDeliveries, billId);
      const bill = await tx.get<PbosBillRecord>(C.bills, billId);
      tx.set(C.receiptIntents, billId, { ...intent, state: 'permanently_failed', lastError: 'Safe retry limit exhausted.' });
      if (delivery) tx.set(C.receiptDeliveries, billId, { ...delivery, acceptanceStatus: 'failed_max_attempts' });
      if (bill) tx.set(C.bills, billId, { ...bill, whatsappReceiptStatus: 'provider_failed' });
      return null;
    }
    const bill = await tx.get<PbosBillRecord>(C.bills, billId);
    if (!bill || bill.paymentStatus !== 'confirmed' || !bill.whatsappOptIn) {
      tx.set(C.receiptIntents, billId, { ...intent, state: 'permanently_failed', lastError: 'Payment/consent no longer authorizes delivery.' }); return null;
    }
    const next: ReceiptIntent = { ...intent, state: 'dispatching', claimToken, attempts: intent.attempts + 1,
      leaseUntil: clock + 60_000, updatedAt: new Date(clock).toISOString() };
    tx.set(C.receiptIntents, billId, next); return next;
  });
  if (!claimed) return { attempted: false, intent: await adapter.getDoc<ReceiptIntent>(C.receiptIntents, billId) };
  let state: ReceiptState; let providerMessageId: string | null = null; let error: string | null = null;
  let deliveryMode: 'meta_cloud_api' | 'inbox_sandbox' | 'none' = 'none';
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const outcome = await Promise.race([dispatcher(claimed.payload), new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Provider response timeout; acceptance is uncertain.')), options.timeoutMs ?? 15_000);
    })]);
    deliveryMode = outcome.deliveryMode;
    if (outcome.accepted && outcome.deliveryMode === 'meta_cloud_api' && outcome.providerMessageId && !outcome.providerMessageId.startsWith('wamid.sandbox_')) {
      state = 'provider_accepted'; providerMessageId = outcome.providerMessageId;
    } else if (outcome.deliveryMode === 'inbox_sandbox') { state = 'retry_required'; error = outcome.error || 'No live provider transmission.'; }
    else { state = 'acceptance_uncertain'; error = outcome.error || 'No verifiable provider acceptance.'; }
  } catch (err: any) {
    const status = Number(err.providerStatus || err.statusCode || err.status);
    state = [400,401,403,404,422].includes(status) ? 'permanently_failed' : status === 429 ? 'retry_required' : 'acceptance_uncertain';
    error = String(err.message || 'Provider acceptance uncertain.').slice(0,1000);
  } finally { if (timer) clearTimeout(timer); }
  await adapter.runTransaction(async (tx) => {
    const current = await tx.get<ReceiptIntent>(C.receiptIntents, billId);
    const bill = await tx.get<PbosBillRecord>(C.bills, billId);
    if (!current || current.claimToken !== claimToken || current.state !== 'dispatching') return;
    const now = new Date().toISOString();
    tx.set(C.receiptIntents, billId, { ...current, state, providerMessageId, lastError: error, claimToken: null, leaseUntil: 0,
      nextAttemptAt: state === 'retry_required' && deliveryMode !== 'inbox_sandbox' ? Date.now() + 60_000 : 0, updatedAt: now });
    if (bill) tx.set(C.bills, billId, { ...bill, whatsappReceiptStatus: state === 'provider_accepted' ? 'api_submitted' :
      state === 'permanently_failed' ? 'provider_failed' : state === 'acceptance_uncertain' ? 'acceptance_uncertain' : 'queued_retry', whatsappProviderMessageId: providerMessageId });
    tx.set(C.receiptDeliveries, billId, { deliveryId: billId, billId, billNumber: claimed.payload.billNumber, outletId: claimed.outletId,
      idempotencyKey: claimed.payload.idempotencyKey, receiptUrl: claimed.payload.receiptUrl, recipientPhoneMasked: bill?.customerPhoneMasked || '',
      acceptanceStatus: state === 'provider_accepted' ? 'accepted_by_provider' : state === 'permanently_failed' ? 'failed_max_attempts' : state === 'acceptance_uncertain' ? 'acceptance_uncertain' : 'queued_retry',
      deliveryStatus: state === 'provider_accepted' ? 'submitted_awaiting_webhook' : 'pending', deliveryMode, providerMessageId,
      attempts: current.attempts, lastAttemptAt: now, submittedAt: providerMessageId ? now : null, lastError: error, updatedAt: now });
    // Compatibility projection for existing diagnostics; the durable intent owns scheduling.
    tx.set(C.failedEventRetries, `retry_${billId}`, { retryId: `retry_${billId}`, eventType: 'whatsapp_receipt_dispatch', outletId: claimed.outletId,
      entityId: billId, idempotencyKey: claimed.payload.idempotencyKey, payload: claimed.payload, attempts: current.attempts, maxAttempts: 5,
      status: state === 'provider_accepted' ? 'resolved' : state === 'permanently_failed' ? 'exhausted' : state === 'acceptance_uncertain' ? 'awaiting_reconciliation' : 'pending_retry',
      lastError: error || '', nextRetryAt: now, createdAt: current.createdAt, updatedAt: now });
  });
  if (providerMessageId) {
    const evidence = await adapter.queryDocs<{ providerMessageId: string; status: 'delivered' | 'read' | 'failed' }>(C.receiptProviderEvents, { field: 'providerMessageId', value: providerMessageId });
    for (const row of evidence) await applyReceiptProviderEvidence(adapter, row.data);
  }
  return { attempted: true, intent: await adapter.getDoc<ReceiptIntent>(C.receiptIntents, billId) };
}

/** Called only after verified webhook authentication by the existing provider webhook boundary. */
export async function applyReceiptProviderEvidence(adapter: PbosPersistenceAdapter, input: {
  providerMessageId: string; status: 'delivered' | 'read' | 'failed'; outletId?: string;
}) {
  if (!input.providerMessageId || input.providerMessageId.length > 300) throw new PbosPersistenceError('INVALID_PROVIDER_EVENT', 'Invalid provider message ID.', 422);
  const eventId = crypto.createHash('sha256').update(`${input.providerMessageId}:${input.status}`).digest('hex');
  await adapter.setDoc(C.receiptProviderEvents, eventId, { providerMessageId: input.providerMessageId, status: input.status, receivedAt: new Date().toISOString() });
  const matches = await adapter.queryDocs<ReceiptIntent>(C.receiptIntents, { field: 'providerMessageId', value: input.providerMessageId });
  for (const { id } of matches) await adapter.runTransaction(async (tx) => {
    const intent = await tx.get<ReceiptIntent>(C.receiptIntents, id);
    if (!intent || (input.outletId && intent.outletId !== input.outletId)) return;
    if (intent.state === 'read' || intent.state === 'delivered' && input.status === 'failed') return;
    const state: ReceiptState = input.status === 'failed' ? 'permanently_failed' : input.status;
    const delivery = await tx.get<any>(C.receiptDeliveries, id);
    tx.set(C.receiptIntents, id, { ...intent, state, updatedAt: new Date().toISOString() });
    if (delivery) tx.set(C.receiptDeliveries, id, { ...delivery, deliveryStatus: input.status, updatedAt: new Date().toISOString() });
  });
}
