import {canonicalMetaContact} from '../lib/wacrm-contact-identity.ts';
import { createHash } from 'node:crypto';
import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import type { ParsedWebhookInboundMessage, WhatsappAiSuggestion } from '../lib/whatsapp.ts';
import { classifyWhatsappMessageHeuristics } from './whatsapp-service.ts';

export function buildPbosApprovalDraft(body: string, messageType: string): WhatsappAiSuggestion {
  const classification = classifyWhatsappMessageHeuristics(body);
  const escalateToHuman = classification.escalateToHuman || messageType !== 'text';
  return {
    ...classification, escalateToHuman,
    escalationReason: escalateToHuman ? classification.escalationReason || 'Media or non-text enquiry requires review.' : null,
    replyTamil: escalateToHuman
      ? 'வணக்கம். உங்கள் செய்திக்கு நன்றி. உங்கள் கோரிக்கையை எங்கள் குழு சரிபார்க்க வேண்டும்.'
      : 'வணக்கம்! உங்கள் செய்திக்கு நன்றி. உங்கள் கேள்விக்கான விவரங்களைச் சரிபார்த்துப் பதிலளிக்கிறோம்.',
    replyEnglish: escalateToHuman
      ? 'Thank you for your message. Your request needs review by our team.'
      : 'Thank you for contacting us. We will check the details of your enquiry before replying.',
    source: 'deterministic_fallback', approvalStatus: 'pending_approval',
    generatedAt: new Date().toISOString(), approvedAt: null,
  };
}

function numericId(...parts: string[]): number {
  return Number.parseInt(createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 13), 16) || 1;
}

/** Transactional CRM enrichment for newly projected inbound events only.
 * No consent inference, no remote AI, no marketing dispatch. All reads precede writes. */
export async function stagePbosInboundCrm(tx: Transaction, restaurant: DocumentReference,
  input: { ownerUid: string; restaurantId: number; eventId: string; inbound: ParsedWebhookInboundMessage; draft: WhatsappAiSuggestion }): Promise<number | null> {
  const { ownerUid, restaurantId, eventId, inbound, draft } = input;
  const phone=canonicalMetaContact(inbound.customerPhone,inbound.waId);
  if(!phone)return null;
  const customers = restaurant.collection('customers');
  const found = await tx.get(customers.where('normalizedPhone', '==', phone).limit(2));
  if (found.size > 1) return null;
  const existing = found.docs[0]?.data();
  if (existing && (existing.ownerUid !== ownerUid || Number(existing.restaurantId) !== restaurantId ||
      existing.status !== 'active' || !Number.isSafeInteger(existing.id) || existing.id <= 0)) return null;
  const customerId = existing ? Number(existing.id) : numericId('pbos-wa-customer', String(restaurantId), phone);
  const header = { restaurantId, ownerUid };
  const now = new Date().toISOString();
  const customerRef = customers.doc(String(customerId));
  const identityId = numericId('pbos-wa-identity', String(restaurantId), phone);
  const prefId = numericId('pbos-wa-preferences', String(restaurantId), String(customerId));
  const activityId = numericId('pbos-wa-activity', eventId);
  const identityRef = restaurant.collection('customerIdentities').doc(String(identityId));
  const prefRef = restaurant.collection('communicationPreferences').doc(String(prefId));
  const activityRef = restaurant.collection('customerActivities').doc(String(activityId));
  const activity = await tx.get(activityRef);
  if (activity.exists) return null;
  if (!existing) {
    const [customerCollision, identityCollision, prefCollision, identities] = await Promise.all([
      tx.get(customerRef), tx.get(identityRef), tx.get(prefRef),
      tx.get(restaurant.collection('customerIdentities').where('normalizedValue', '==', phone).limit(1)),
    ]);
    if (customerCollision.exists || identityCollision.exists || prefCollision.exists || !identities.empty) return null;
    tx.create(customerRef, { id: customerId, ...header, fullName: (inbound.customerName || 'WhatsApp customer').slice(0,160),
      phone: '+' + phone, normalizedPhone: phone, preferredLanguage: 'bilingual', source: 'whatsapp',
      status: 'active', tags: ['whatsapp_contact'], visitsCount: 0, totalSpend: 0, avgOrderValue: 0,
      createdAt: now, updatedAt: now });
    tx.create(identityRef, { id: identityId, ...header, customerId, identityType: 'phone', normalizedValue: phone, createdAt: now });
    tx.create(prefRef, { id: prefId, ...header, customerId, whatsappOptIn: false, smsOptIn: false,
      emailOptIn: false, doNotContact: false, preferredLanguage: 'bilingual', updatedAt: now });
  }
  // Existing CRM identity, consent, spend and visit history remain untouched.
  tx.create(activityRef, { id: activityId, ...header, customerId,
    activityType: draft.escalateToHuman ? 'whatsapp_complaint_escalated' : 'whatsapp_message_received',
    summary: 'WhatsApp enquiry received; operator review pending.',
    metadata: { channel: 'whatsapp', intent: draft.intent, escalated: draft.escalateToHuman }, createdAt: now });
  return customerId;
}
