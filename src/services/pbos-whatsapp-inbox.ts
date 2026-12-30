import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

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
          // Exact retry/regrouping is safe, but two different signed messages
          // claiming one provider identity must not silently select the first.
          // Ignore mutable contact profile metadata when comparing raw messages.
          const prior = output.get(id);
          if (kind === 'message' && prior && !isDeepStrictEqual(
            prior.payload.entry[0].changes[0].value.messages[0], item
          )) throw new Error('Conflicting PBOS provider message identity.');
          if (!prior) output.set(id, { id, binding: { ...binding }, kind, providerMessageId, status,
            payload, receivedAt: new Date().toISOString(), state: 'pending' });
        }
      }
    }
  }
  if (!output.size || output.size > 100) throw new Error('Invalid PBOS WhatsApp event batch size.');
  return [...output.values()];
}

/** Atomic, create-only ingestion: replay or regrouping cannot overwrite original evidence. */
