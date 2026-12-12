import { createHash } from 'node:crypto';
import type { PbosPersistenceAdapter } from './pbos-firestore-store.ts';

export const PBOS_WHATSAPP_INBOX = 'pbosWhatsappEventInbox';
export interface PbosWhatsappBinding {
  restaurantId: number;
  organisationId: number;
  phoneNumberId: string;
  wabaId: string;
}
export interface PbosWhatsappEvent {
  id: string;
  binding: PbosWhatsappBinding;
  kind: 'message' | 'status';
  providerMessageId: string;
  status: string | null;
  payload: Record<string, any>;
  receivedAt: string;
  state: 'pending' | 'projected' | 'awaiting_correlation' | 'quarantined' | 'ignored';
  autoReplyClaimedAt?: string;
}

// Called only after raw-body signature and configured identity verification.
// Independently check every entry again and split batches by provider event identity.
export function extractPbosWhatsappEvents(binding: PbosWhatsappBinding, envelope: any): PbosWhatsappEvent[] {
  if (!Number.isSafeInteger(binding.restaurantId) || binding.restaurantId <= 0 ||
      !Number.isSafeInteger(binding.organisationId) || binding.organisationId <= 0 ||
      !/^\d+$/.test(binding.phoneNumberId) || !/^\d+$/.test(binding.wabaId) ||
      envelope?.object !== 'whatsapp_business_account' || !Array.isArray(envelope.entry) || !envelope.entry.length) {
    throw new Error('Invalid PBOS WhatsApp event binding.');
  }
  const output = new Map<string, PbosWhatsappEvent>();
  for (const entry of envelope.entry) {
    if (String(entry?.id || '') !== binding.wabaId || !Array.isArray(entry.changes) || !entry.changes.length) {
      throw new Error('Unexpected PBOS WhatsApp WABA.');
    }
    for (const change of entry.changes) {
      const value = change?.value;
      if (change?.field !== 'messages' || String(value?.metadata?.phone_number_id || '') !== binding.phoneNumberId) {
        throw new Error('Unexpected PBOS WhatsApp phone identity.');
      }
      for (const kind of ['message', 'status'] as const) {
        const list = kind === 'message' ? value.messages : value.statuses;
        if (list === undefined) continue;
        if (!Array.isArray(list)) throw new Error('Invalid PBOS WhatsApp event list.');
        for (const item of list) {
          const providerMessageId = typeof item?.id === 'string' ? item.id.trim() : '';
          const status = kind === 'status' ? String(item?.status || '').toLowerCase() : null;
          if (!providerMessageId || providerMessageId.length > 512 ||
              (kind === 'status' && !['sent','delivered','read','failed'].includes(status!))) {
            throw new Error('Missing or invalid provider event identity.');
          }
          const id = createHash('sha256').update(JSON.stringify([
            binding.organisationId, binding.restaurantId, binding.wabaId, binding.phoneNumberId,
            kind, providerMessageId, status,
          ])).digest('hex');
          const contacts = kind === 'message' && Array.isArray(value.contacts)
            ? value.contacts.filter((contact: any) => String(contact?.wa_id || '') === String(item.from || '')) : [];
          const eventValue = { messaging_product: 'whatsapp', metadata: { phone_number_id: binding.phoneNumberId },
            ...(kind === 'message' ? { messages: [item], contacts } : { statuses: [item] }) };
          const payload = { object: 'whatsapp_business_account', entry: [{ id: binding.wabaId,
            changes: [{ field: 'messages', value: eventValue }] }] };
          if (Buffer.byteLength(JSON.stringify(payload), 'utf8') > 250_000) throw new Error('PBOS event exceeds inbox size limit.');
          if (!output.has(id)) output.set(id, { id, binding: { ...binding }, kind, providerMessageId, status,
            payload, receivedAt: new Date().toISOString(), state: 'pending' });
        }
      }
    }
  }
  if (!output.size || output.size > 100) throw new Error('Invalid PBOS WhatsApp event batch size.');
  return [...output.values()];
}

/** Atomic, create-only ingestion: replay or regrouping cannot overwrite original evidence. */
export async function stagePbosWhatsappEvents(adapter: PbosPersistenceAdapter, events: PbosWhatsappEvent[]) {
  if (adapter.driverName === 'firestore_rest' ||
      (process.env.NODE_ENV === 'production' && adapter.driverName !== 'firestore_admin')) {
    throw new Error('PBOS WhatsApp inbox requires server-side durable persistence.');
  }
  if (!events.length || events.length > 100) throw new Error('Invalid PBOS WhatsApp event batch size.');
  return adapter.runTransaction(async tx => {
    const unique = [...new Map(events.map(event => [event.id, event])).values()];
    let created = 0;
    for (const event of unique) {
      const existing = await tx.get<PbosWhatsappEvent>(PBOS_WHATSAPP_INBOX, event.id);
      if (existing) continue;
      tx.create(PBOS_WHATSAPP_INBOX, event.id, event);
      created++;
    }
    return { created, duplicates: unique.length - created };
  });
}

/** At-most-once automatic reply attempt. A crash after claim is uncertain, never a reason to resend. */
export async function claimPbosWhatsappAutoReply(adapter: PbosPersistenceAdapter, event: PbosWhatsappEvent): Promise<boolean> {
  if (event.kind !== 'message' || adapter.driverName === 'firestore_rest' ||
      (process.env.NODE_ENV === 'production' && adapter.driverName !== 'firestore_admin')) return false;
  return adapter.runTransaction(async tx => {
    const existing = await tx.get<PbosWhatsappEvent>(PBOS_WHATSAPP_INBOX, event.id);
    if (!existing || existing.kind !== 'message' || existing.autoReplyClaimedAt ||
        existing.binding.restaurantId !== event.binding.restaurantId ||
        existing.binding.organisationId !== event.binding.organisationId ||
        existing.binding.phoneNumberId !== event.binding.phoneNumberId ||
        existing.binding.wabaId !== event.binding.wabaId ||
        existing.providerMessageId !== event.providerMessageId) return false;
    tx.set(PBOS_WHATSAPP_INBOX, event.id, { ...existing, autoReplyClaimedAt: new Date().toISOString() });
    return true;
  });
}
