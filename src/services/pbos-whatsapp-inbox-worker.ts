import { buildPbosApprovalDraft, stagePbosInboundCrm } from './pbos-whatsapp-enrichment.ts';
import type { Firestore } from 'firebase-admin/firestore';
import { buildWhatsappMessageRecord, normalizePhoneDigits, parseMetaWebhookPayload, redactWhatsappSecretString } from '../lib/whatsapp.ts';
import { sanitizeForFirestore } from './pbos-firestore-store.ts';
import { PBOS_WHATSAPP_INBOX, extractPbosWhatsappEvents, type PbosWhatsappBinding, type PbosWhatsappEvent } from './pbos-whatsapp-inbox.ts';

type Binding = Omit<PbosWhatsappBinding, 'organisationId'>;
type Outcome = 'projected' | 'awaiting_correlation' | 'quarantined' | 'ignored' | 'skipped';
const rank: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 0 };
export function shouldApplyPbosDeliveryStatus(current: string, incoming: string): boolean {
  if (!(incoming in rank)) return false;
  if (incoming === 'failed') return current === 'sent' || current === 'sandbox_queued';
  return (rank[incoming] || 0) > (rank[current] || 0);
}

/** One transaction commits the inbox projection and completion marker together.
 * New inbound records include transactional CRM linking and local approval-only drafts.
 * No provider sends, remote AI calls, receipt writes or user tokens. */
export async function projectPbosWhatsappEvent(db: Firestore, expected: Binding, eventId: string): Promise<Outcome> {
  const eventRef = db.collection(PBOS_WHATSAPP_INBOX).doc(eventId);
  const restaurantRef = db.collection('restaurants').doc(String(expected.restaurantId));
  return db.runTransaction(async tx => {
    const snapshot = await tx.get(eventRef);
    if (!snapshot.exists) return 'skipped';
    const event = snapshot.data() as PbosWhatsappEvent;
    if (!['pending', 'awaiting_correlation'].includes(event.state)) return 'skipped';
    const binding = event.binding;
    if (!binding || binding.restaurantId !== expected.restaurantId) return 'skipped';
    if (binding.phoneNumberId !== expected.phoneNumberId || binding.wabaId !== expected.wabaId) {
      tx.update(eventRef, { state: 'quarantined', reason: 'binding_changed', processedAt: new Date().toISOString() });
      return 'quarantined';
    }
    const restaurant = (await tx.get(restaurantRef)).data();
    const ownerUid = typeof restaurant?.ownerUid === 'string' ? restaurant.ownerUid : '';
    if (!ownerUid || Number(restaurant?.organisationId) !== binding.organisationId) {
      tx.update(eventRef, { state: 'quarantined', reason: 'tenant_changed', processedAt: new Date().toISOString() });
      return 'quarantined';
    }
    let parsed: ReturnType<typeof parseMetaWebhookPayload>;
    try {
      const checked = extractPbosWhatsappEvents(binding, event.payload);
      if (checked.length !== 1 || checked[0].id !== eventId || checked[0].kind !== event.kind ||
          checked[0].providerMessageId !== event.providerMessageId || checked[0].status !== event.status) throw new Error('identity mismatch');
      parsed = parseMetaWebhookPayload(event.payload);
    } catch {
      tx.update(eventRef, { state: 'quarantined', reason: 'invalid_event', processedAt: new Date().toISOString() });
      return 'quarantined';
    }
    if (event.providerMessageId.startsWith('wamid.probe_')) {
      tx.update(eventRef, { state: 'ignored', reason: 'self_test', processedAt: new Date().toISOString() });
      return 'ignored';
    }
    const messages = restaurantRef.collection('whatsappMessages');
    const matches = await tx.get(messages.where('wamid', '==', event.providerMessageId).limit(2));
    const existing = matches.docs[0];
    if (matches.size > 1 || (existing && (existing.data().ownerUid !== ownerUid ||
        Number(existing.data().restaurantId) !== expected.restaurantId))) {
      tx.update(eventRef, { state: 'quarantined', reason: 'ambiguous_message', processedAt: new Date().toISOString() });
      return 'quarantined';
    }
    if (event.kind === 'message') {
      const inbound = parsed.messages[0];
      if (!inbound || parsed.messages.length !== 1 || inbound.wamid !== event.providerMessageId || inbound.wamid.length > 240 ||
          (existing && existing.data().direction !== 'inbound')) {
        tx.update(eventRef, { state: 'quarantined', reason: 'invalid_message', processedAt: new Date().toISOString() });
        return 'quarantined';
      }
      if (!existing) {
        // Numeric IDs preserve compatibility with the existing PBOS inbox API.
        const id = Number.parseInt(eventId.slice(0, 13), 16) || 1;
        const target = messages.doc(String(id));
        if ((await tx.get(target)).exists) {
          tx.update(eventRef, { state: 'quarantined', reason: 'message_id_collision', processedAt: new Date().toISOString() });
          return 'quarantined';
        }
        const draft = buildPbosApprovalDraft(inbound.body, inbound.messageType);
        const customerId = await stagePbosInboundCrm(tx, restaurantRef, {
          ownerUid, restaurantId: expected.restaurantId, eventId, inbound, draft,
        });
        const record = buildWhatsappMessageRecord({ id, restaurantId: expected.restaurantId, ownerUid,
          customerId, aiSuggestion: draft, intent: draft.intent, escalated: draft.escalateToHuman,
          customerPhone: inbound.customerPhone, customerName: inbound.customerName, waId: inbound.waId,
          direction: 'inbound', messageType: inbound.messageType, body: inbound.body,
          wamid: inbound.wamid, deliveryMode: 'meta_webhook', status: 'received',
          mediaMetadata: inbound.mediaMetadata, readByOperator: false, createdAt: inbound.timestamp });
        tx.create(target, sanitizeForFirestore(record));
      }
    } else {
      const status = parsed.statuses[0];
      if (!status || parsed.statuses.length !== 1 || status.wamid !== event.providerMessageId ||
          status.status !== event.status || !status.recipientPhone) {
        tx.update(eventRef, { state: 'quarantined', reason: 'invalid_status', processedAt: new Date().toISOString() });
        return 'quarantined';
      }
      if (!existing) {
        tx.update(eventRef, { state: 'awaiting_correlation' });
        return 'awaiting_correlation';
      }
      const target = existing.data();
      if (target.direction !== 'outbound' || target.deliveryMode !== 'meta_cloud_api' ||
          normalizePhoneDigits(target.customerPhone) !== status.recipientPhone) {
        tx.update(eventRef, { state: 'quarantined', reason: 'status_identity_mismatch', processedAt: new Date().toISOString() });
        return 'quarantined';
      }
      if (shouldApplyPbosDeliveryStatus(target.status, status.status)) {
        tx.update(existing.ref, { status: status.status, statusUpdatedAt: status.timestamp,
          statusError: status.status === 'failed' ? redactWhatsappSecretString(status.errorMessage || status.errorTitle || 'Delivery failed').slice(0, 500) : null });
      }
    }
    tx.update(eventRef, { state: 'projected', processedAt: new Date().toISOString() });
    return 'projected';
  });
}

/** Bounded, single-flight polling. Each event transaction is safe across worker instances.
 * Unmatched delivery evidence is revisited using a rotating document cursor. */
export function startPbosWhatsappInboxWorker(db: Firestore, getBinding: () => Binding | null,
  intervalMs = 15_000): () => Promise<void> {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active: Promise<void> | undefined;
  let waitingCursor: string | undefined;
  const tick = async () => {
    const binding = getBinding();
    if (!binding) return;
    const base = db.collection(PBOS_WHATSAPP_INBOX).where('binding.restaurantId', '==', binding.restaurantId);
    const pending = await base.where('state', '==', 'pending').limit(25).get();
    for (const row of pending.docs) {
      if (stopped) return;
      try { await projectPbosWhatsappEvent(db, binding, row.id); }
      catch { console.warn('PBOS WhatsApp event projection failed; retained for retry.'); }
    }
    let waitingQuery = base.where('state', '==', 'awaiting_correlation').orderBy('__name__').limit(25);
    if (waitingCursor) waitingQuery = waitingQuery.startAfter(waitingCursor);
    const waiting = await waitingQuery.get();
    waitingCursor = waiting.size === 25 ? waiting.docs[waiting.docs.length - 1].id : undefined;
    for (const row of waiting.docs) {
      if (stopped) break;
      try { await projectPbosWhatsappEvent(db, binding, row.id); }
      catch { console.warn('PBOS WhatsApp event projection failed; retained for retry.'); }
    }
  };
  const schedule = () => {
    if (stopped) return;
    timer = setTimeout(() => {
      active = tick().catch(() => { console.warn('PBOS WhatsApp inbox polling unavailable.'); })
        .finally(() => { active = undefined; schedule(); });
    }, intervalMs);
    timer.unref?.();
  };
  schedule();
  return async () => { stopped = true; if (timer) clearTimeout(timer); await active; };
}
