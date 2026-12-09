/**
 * Server wiring for WhatsApp draft approval (see gbp-draft-approval.ts for the logic).
 *
 * Configuration (all optional; with the owner number unset the whole feature is off and the existing
 * WhatsApp webhook behaves exactly as before):
 *   GBP_DRAFT_APPROVAL_OWNER_WHATSAPP  owner number, digits with country code
 *   GBP_DRAFT_TEMPLATE_NAME            approved Meta template with two body variables: {{1}} code, {{2}} post text
 *   GBP_DRAFT_TEMPLATE_LANGUAGE        template language code, default "en"
 */
import { publishToGmbLocalPost } from '../lib/growthSuiteClient.ts';
import { DEFAULT_PBOS_OUTLET_ID } from '../lib/pbos-rbac.ts';
import type { GrowthContentQueueItem } from './digital-growth-engine.ts';
import {
  handleOwnerDraftReply,
  type DraftPublisher,
  type DraftStore,
  type OwnerReplyOutcome,
  type WhatsAppSender,
} from './gbp-draft-approval.ts';
import { resolveGbpConnection } from './gbp-connection.ts';
import {
  PBOS_FIRESTORE_COLLECTIONS,
  resolvePbosPersistenceAdapter,
  type PbosPersistenceAdapter,
} from './pbos-firestore-store.ts';
import { getWhatsAppCloudConfig } from './whatsapp-cloud-webhook.ts';

type Env = Record<string, string | undefined>;

export function getDraftApprovalOwnerPhone(env: Env = process.env): string | null {
  const digits = String(env.GBP_DRAFT_APPROVAL_OWNER_WHATSAPP || '').replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 16 ? digits : null;
}

export function createQueueDraftStore(adapter: PbosPersistenceAdapter, outletId: string = DEFAULT_PBOS_OUTLET_ID): DraftStore {
  const normalizedOutlet = outletId.trim().toLowerCase();
  return {
    list: async () => {
      const docs = await adapter.queryDocs<GrowthContentQueueItem>(PBOS_FIRESTORE_COLLECTIONS.growthContentQueue, {
        field: 'outletId',
        value: normalizedOutlet,
      });
      return docs.map((doc) => ({ ...doc.data, id: doc.data.id || doc.id }));
    },
    save: async (item) => {
      await adapter.setDoc(PBOS_FIRESTORE_COLLECTIONS.growthContentQueue, item.id, item);
    },
  };
}

/**
 * Sends through Meta's Cloud API. Messages to the owner outside the 24-hour customer-service window
 * must be a template, so a template is used whenever GBP_DRAFT_TEMPLATE_NAME is set.
 */
export function createWhatsAppSender(env: Env = process.env, fetchImpl: typeof fetch = fetch): WhatsAppSender {
  return async ({ to, text, templateParams }) => {
    const cfg = getWhatsAppCloudConfig(env);
    if (!cfg.accessToken) return { sent: false, messageId: null, error: 'WHATSAPP_ACCESS_TOKEN is not configured.' };

    const templateName = String(env.GBP_DRAFT_TEMPLATE_NAME || '').trim();
    const body = templateName
      ? {
          messaging_product: 'whatsapp',
          to,
          type: 'template',
          template: {
            name: templateName,
            language: { code: String(env.GBP_DRAFT_TEMPLATE_LANGUAGE || 'en').trim() || 'en' },
            components: [{ type: 'body', parameters: templateParams.map((value) => ({ type: 'text', text: value })) }],
          },
        }
      : { messaging_product: 'whatsapp', to, type: 'text', text: { body: text.slice(0, 4096), preview_url: false } };

    try {
      const res = await fetchImpl(`https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        const reason = String(json?.error?.message || `HTTP ${res.status}`).replace(/Bearer\s+\S+/gi, '[redacted]');
        return { sent: false, messageId: null, error: `WhatsApp send failed: ${reason.slice(0, 200)}` };
      }
      return { sent: true, messageId: typeof json?.messages?.[0]?.id === 'string' ? json.messages[0].id : null };
    } catch (error: any) {
      return { sent: false, messageId: null, error: `WhatsApp send failed: ${String(error?.message || 'network error').slice(0, 160)}` };
    }
  };
}

/** Publishes an approved draft as a Google Business Profile post using the stored Google login. */
export function createGoogleDraftPublisher(session: { restaurantId: number; ownerUid: string; idToken: string }): DraftPublisher {
  return async (item) => {
    try {
      const connection = await resolveGbpConnection(session);
      if (!connection.accountName || !connection.locationName) {
        return { ok: false, error: 'No Google Business Profile location is connected.' };
      }
      const googleAccessToken = await connection.getAccessToken();
      const result = await publishToGmbLocalPost({
        googleAccessToken,
        accountId: connection.accountName,
        locationId: connection.locationName,
        summary: item.captionOrBody,
      });
      return result.ok && result.postId
        ? { ok: true, postId: result.postId }
        : { ok: false, error: result.errorAlert || 'Google did not accept the post.' };
    } catch (error: any) {
      return { ok: false, error: String(error?.message || 'Publishing failed.').slice(0, 200) };
    }
  };
}

export type OwnerCommandHandler = (message: { from: string; text: string }) => Promise<OwnerReplyOutcome>;

/**
 * Builds the handler the WhatsApp webhook calls before its normal Gemini reply.
 * Returns null (feature off) unless the owner number is configured.
 * `session` is the owner's recent LocalBoost login; without it approval still works but publishing waits for the dashboard.
 */
export function createOwnerCommandHandler(params: {
  env?: Env;
  session: { restaurantId: number; uid: string; token: string } | null;
}): OwnerCommandHandler | null {
  const ownerPhone = getDraftApprovalOwnerPhone(params.env);
  if (!ownerPhone) return null;
  const adapter = resolvePbosPersistenceAdapter(params.session?.token);
  const store = createQueueDraftStore(adapter);
  const publish = params.session
    ? createGoogleDraftPublisher({ restaurantId: params.session.restaurantId, ownerUid: params.session.uid, idToken: params.session.token })
    : null;
  return (message) =>
    handleOwnerDraftReply({ fromPhone: message.from, text: message.text, ownerPhone, store, publish });
}
