import crypto from 'crypto';
import { applyReceiptProviderEvidence } from './pbos-receipt-outbox.ts';
import { resolvePbosPersistenceAdapter } from './pbos-firestore-store.ts';
import { createOwnerCommandHandler } from './gbp-draft-approval-runtime.ts';
import type { RequestHandler } from 'express';
import { GoogleGenAI } from '@google/genai';
import { getGeminiAnalystModelConfig } from './gemini-data-analyst.ts';
import { executeAIRouterCompletion, shouldUseAIRouterForText } from './airouter-provider.ts';
import {
  DEFAULT_META_BUSINESS_ID,
  DEFAULT_WHATSAPP_API_VERSION,
  DEFAULT_WHATSAPP_BUSINESS_ACCOUNT_ID,
  DEFAULT_WHATSAPP_DISPLAY_NUMBER,
  DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
  enqueuePendingWebhookMessages,
  normalizePhoneDigits,
  parseMetaWebhookPayload,
  redactWhatsappSecretString,
  resolveRuntimeWhatsappOwnerSession,
  verifyMetaWebhookSignature,
  verifyWebhookChallenge,
} from '../lib/whatsapp.ts';
import {
  processMetaWebhookPayload,
  recordExternalCloudOutboundReply,
  recordWebhookVerificationTelemetry,
} from './whatsapp-service.ts';

export interface WhatsAppCloudConfig {
  phoneNumberId: string;
  businessAccountId: string;
  metaBusinessId: string;
  displayNumber: string;
  apiVersion: string;
  accessToken: string;
  verifyToken: string;
}

export interface WhatsAppCloudIncomingTextMessage {
  messageId: string;
  from: string;
  text: string;
  senderName: string | null;
  phoneNumberId: string;
  timestamp: string | null;
}

export interface WhatsAppCloudSendResult {
  sent: boolean;
  httpStatus: number | null;
  messageId: string | null;
  endpoint: string;
  error?: string;
}

export interface WhatsAppCloudWebhookProcessResult {
  kind: 'status_update' | 'text_replied' | 'ignored' | 'error';
  acknowledged: true;
  replyText?: string;
  sendResult?: WhatsAppCloudSendResult;
  reason?: string;
}

export type WhatsAppGeminiReplyFn = (params: {
  messageText: string;
  senderName: string | null;
  senderPhone: string;
}) => Promise<string>;

const SAFE_API_VERSION_RE = /^v\d+\.\d+$/;
const SAFE_PHONE_ID_RE = /^[0-9]{5,40}$/;

// Bounded deduplication cache so Meta webhook retries never trigger duplicate Gemini/Graph replies
const processedMessageIds = new Map<string, number>();
const MAX_PROCESSED_IDS = 1000;
const DEDUPE_TTL_MS = 10 * 60 * 1000;

function isDuplicateMessageId(messageId: string): boolean {
  if (!messageId) return false;
  const now = Date.now();
  const seenAt = processedMessageIds.get(messageId);
  if (seenAt && now - seenAt < DEDUPE_TTL_MS) {
    return true;
  }
  if (processedMessageIds.size >= MAX_PROCESSED_IDS) {
    for (const [key, ts] of processedMessageIds.entries()) {
      if (now - ts >= DEDUPE_TTL_MS || processedMessageIds.size >= MAX_PROCESSED_IDS) {
        processedMessageIds.delete(key);
        if (processedMessageIds.size < MAX_PROCESSED_IDS * 0.8) break;
      }
    }
  }
  processedMessageIds.set(messageId, now);
  return false;
}

export function clearProcessedWhatsAppCloudMessageIds(): void {
  processedMessageIds.clear();
}

export function getWhatsAppCloudConfig(
  env: Record<string, string | undefined> = process.env
): WhatsAppCloudConfig {
  const rawApiVersion = String(env.WHATSAPP_API_VERSION || DEFAULT_WHATSAPP_API_VERSION).trim();
  const apiVersion = SAFE_API_VERSION_RE.test(rawApiVersion)
    ? rawApiVersion
    : DEFAULT_WHATSAPP_API_VERSION;

  const rawPhoneId = String(env.WHATSAPP_PHONE_NUMBER_ID || DEFAULT_WHATSAPP_PHONE_NUMBER_ID).trim();
  const phoneNumberId = SAFE_PHONE_ID_RE.test(rawPhoneId)
    ? rawPhoneId
    : DEFAULT_WHATSAPP_PHONE_NUMBER_ID;

  return {
    phoneNumberId,
    businessAccountId: String(
      env.WHATSAPP_BUSINESS_ACCOUNT_ID || env.WHATSAPP_WABA_ID || DEFAULT_WHATSAPP_BUSINESS_ACCOUNT_ID
    ).trim(),
    metaBusinessId: String(env.META_BUSINESS_ID || DEFAULT_META_BUSINESS_ID).trim(),
    displayNumber: String(env.WHATSAPP_DISPLAY_NUMBER || DEFAULT_WHATSAPP_DISPLAY_NUMBER).trim(),
    apiVersion,
    accessToken: String(env.WHATSAPP_ACCESS_TOKEN || '').trim(),
    verifyToken: String(env.WHATSAPP_VERIFY_TOKEN || '').trim(),
  };
}

function timingSafeTokenMatch(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Verifies Meta WhatsApp Cloud API GET /webhook subscription handshake strictly using
 * process.env.WHATSAPP_VERIFY_TOKEN.
 */
export function verifyWhatsAppCloudWebhookGet(params: {
  mode: unknown;
  verifyToken: unknown;
  challenge: unknown;
  env?: Record<string, string | undefined>;
}): { ok: boolean; status: 200 | 403; body: string } {
  const mode = typeof params.mode === 'string' ? params.mode.trim() : '';
  const providedToken = typeof params.verifyToken === 'string' ? params.verifyToken.trim() : '';
  const challenge = typeof params.challenge === 'string' ? params.challenge : '';
  const expectedToken = getWhatsAppCloudConfig(params.env).verifyToken;

  if (!expectedToken) {
    return {
      ok: false,
      status: 403,
      body: 'Forbidden: WHATSAPP_VERIFY_TOKEN is not configured on the server.',
    };
  }

  if (mode === 'subscribe' && challenge.length > 0 && timingSafeTokenMatch(providedToken, expectedToken)) {
    return { ok: true, status: 200, body: challenge };
  }

  return {
    ok: false,
    status: 403,
    body: 'Forbidden: Invalid WhatsApp webhook verification token.',
  };
}

/**
 * Extracts primary incoming text message from entry[0].changes[0].value.messages[0]
 * and detects status-only webhook deliveries (entry[0].changes[0].value.statuses).
 */
export function extractWhatsAppCloudWebhookEvent(
  payload: any,
  env: Record<string, string | undefined> = process.env
): {
  isStatusOnly: boolean;
  statusCount: number;
  textMessage: WhatsAppCloudIncomingTextMessage | null;
} {
  const value = payload?.entry?.[0]?.changes?.[0]?.value;
  if (!value || typeof value !== 'object') {
    return { isStatusOnly: false, statusCount: 0, textMessage: null };
  }

  const statuses = Array.isArray(value.statuses) ? value.statuses : [];
  const messages = Array.isArray(value.messages) ? value.messages : [];

  if (statuses.length > 0 && messages.length === 0) {
    return { isStatusOnly: true, statusCount: statuses.length, textMessage: null };
  }

  const firstMsg = messages[0];
  if (!firstMsg || typeof firstMsg !== 'object') {
    return { isStatusOnly: statuses.length > 0, statusCount: statuses.length, textMessage: null };
  }

  if (firstMsg.type !== 'text') {
    return { isStatusOnly: false, statusCount: statuses.length, textMessage: null };
  }

  const text = String(firstMsg.text?.body || '').trim().slice(0, 4000);
  const from = normalizePhoneDigits(firstMsg.from);
  if (!text || from.length < 8 || from.length > 16) {
    return { isStatusOnly: false, statusCount: statuses.length, textMessage: null };
  }

  const cfg = getWhatsAppCloudConfig(env);
  const metaPhoneId = String(value.metadata?.phone_number_id || '').trim();
  const phoneNumberId = SAFE_PHONE_ID_RE.test(metaPhoneId) ? metaPhoneId : cfg.phoneNumberId;
  const senderName =
    typeof value.contacts?.[0]?.profile?.name === 'string'
      ? value.contacts[0].profile.name.trim().slice(0, 120) || null
      : null;

  return {
    isStatusOnly: false,
    statusCount: statuses.length,
    textMessage: {
      messageId: String(firstMsg.id || '').trim(),
      from,
      text,
      senderName,
      phoneNumberId,
      timestamp: firstMsg.timestamp ? String(firstMsg.timestamp) : null,
    },
  };
}

/**
 * Routes an incoming WhatsApp text message to the existing server-side Gemini SDK & model.
 */
export async function generateGeminiWhatsAppReply(params: {
  messageText: string;
  senderName: string | null;
  senderPhone: string;
  env?: Record<string, string | undefined>;
}): Promise<string> {
  const envSource = params.env ?? process.env;
  const useAIRouter = params.env
    ? Boolean(String(params.env.AIROUTER_API_KEY || '').trim())
    : shouldUseAIRouterForText();
  const apiKey = String(envSource.GEMINI_API_KEY || '').trim();
  if (!useAIRouter && !apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const systemInstruction = [
    'You are the friendly WhatsApp customer assistant for Paanagam (பானகம்) restaurant.',
    'Reply concisely (2-4 short sentences, WhatsApp-friendly plain text without markdown code fences).',
    'Match the customer language naturally (Tamil, English, or Tanglish).',
    'Be warm, accurate, and helpful for menu, timings, location, dining, takeaway, or catering questions.',
    'Never invent discounts, prices, or order confirmations; if specific order/booking confirmation is needed, invite them to share their preferred time and party size so the team can confirm.',
  ].join(' ');

  const customerContext = params.senderName
    ? `Customer (${params.senderName}) message:\n${params.messageText}`
    : `Customer message:\n${params.messageText}`;

  if (useAIRouter) {
    const out = await executeAIRouterCompletion({
      systemPrompt: systemInstruction,
      userPrompt: customerContext,
      apiKey: params.env ? String(params.env.AIROUTER_API_KEY || '').trim() : undefined,
      temperature: 0.4,
      maxTokens: 400,
    });
    if (out.text.trim()) {
      return out.text.trim().slice(0, 4096);
    }
    throw new Error('AIRouter returned an empty WhatsApp reply.');
  }

  const modelConfig = getGeminiAnalystModelConfig();
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const modelsToTry = Array.from(
    new Set([modelConfig.primaryModel, modelConfig.fallbackModel].filter(Boolean))
  );

  let lastError: Error | null = null;
  for (const model of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: customerContext,
        config: {
          systemInstruction,
        },
      });
      const text = String(response.text || '').trim();
      if (text) {
        return text.slice(0, 4096);
      }
      lastError = new Error(`Gemini model ${model} returned an empty response.`);
    } catch (err: any) {
      lastError = err instanceof Error ? err : new Error(String(err?.message || err));
    }
  }

  throw lastError || new Error('Gemini failed to generate a WhatsApp reply.');
}

/**
 * Sends a text reply via the Meta WhatsApp Business Cloud API using WHATSAPP_ACCESS_TOKEN
 * strictly from process.env.
 */
export async function sendWhatsAppCloudTextReply(params: {
  to: string;
  body: string;
  replyToMessageId?: string | null;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}): Promise<WhatsAppCloudSendResult> {
  const cfg = getWhatsAppCloudConfig(params.env);
  const endpoint = `https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`;

  if (!cfg.accessToken) {
    return {
      sent: false,
      httpStatus: null,
      messageId: null,
      endpoint,
      error: 'WHATSAPP_ACCESS_TOKEN is not configured in environment variables; outbound reply skipped.',
    };
  }

  const recipient = normalizePhoneDigits(params.to);
  const messageBody = String(params.body || '').trim().slice(0, 4096);
  if (recipient.length < 8 || recipient.length > 16 || !messageBody) {
    return {
      sent: false,
      httpStatus: null,
      messageId: null,
      endpoint,
      error: 'Invalid recipient phone number or empty reply body.',
    };
  }

  const payload: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: recipient,
    type: 'text',
    text: {
      preview_url: false,
      body: messageBody,
    },
  };
  if (params.replyToMessageId) {
    payload.context = { message_id: params.replyToMessageId };
  }

  const fetcher = params.fetchImpl || fetch;
  try {
    const res = await fetcher(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const json: any = await res.json().catch(() => ({}));
    if (res.ok && json?.messages?.[0]?.id) {
      return {
        sent: true,
        httpStatus: res.status,
        messageId: String(json.messages[0].id),
        endpoint,
      };
    }

    return {
      sent: false,
      httpStatus: res.status,
      messageId: null,
      endpoint,
      error: String(json?.error?.message || `Meta Graph API returned HTTP ${res.status}`),
    };
  } catch (err: any) {
    return {
      sent: false,
      httpStatus: null,
      messageId: null,
      endpoint,
      error: String(err?.message || 'Network error calling Meta WhatsApp Cloud API'),
    };
  }
}

/**
 * End-to-end processor for POST /webhook payloads:
 * - Recognizes status updates immediately
 * - Extracts entry[0].changes[0].value.messages[0] text messages
 * - Routes text to Gemini and sends reply via Meta Cloud API
 * - Handles missing WHATSAPP_ACCESS_TOKEN cleanly without crashing
 */
export async function processWhatsAppCloudWebhookEvent(params: {
  payload: any;
  env?: Record<string, string | undefined>;
  generateReply?: WhatsAppGeminiReplyFn;
  fetchImpl?: typeof fetch;
  /** Optional: lets the owner approve post drafts by WhatsApp. When it handles a message, Gemini is skipped. */
  ownerCommandHandler?: ((message: { from: string; text: string }) => Promise<{ handled: boolean; replyText?: string }>) | null;
}): Promise<WhatsAppCloudWebhookProcessResult> {
  const extracted = extractWhatsAppCloudWebhookEvent(params.payload, params.env);

  if (extracted.isStatusOnly) {
    return {
      kind: 'status_update',
      acknowledged: true,
      reason: `Acknowledged ${extracted.statusCount} WhatsApp status update(s).`,
    };
  }

  const msg = extracted.textMessage;
  if (!msg) {
    return {
      kind: 'ignored',
      acknowledged: true,
      reason: 'No incoming text message found in entry[0].changes[0].value.messages[0].',
    };
  }

  if (msg.messageId && isDuplicateMessageId(msg.messageId)) {
    return {
      kind: 'ignored',
      acknowledged: true,
      reason: `Duplicate WhatsApp message ${msg.messageId} ignored.`,
    };
  }

  const cfg = getWhatsAppCloudConfig(params.env);
  if (!cfg.accessToken) {
    console.warn(
      '[WhatsApp Cloud Webhook] WHATSAPP_ACCESS_TOKEN is missing; skipping outbound reply for incoming message.'
    );
    return {
      kind: 'error',
      acknowledged: true,
      sendResult: {
        sent: false,
        httpStatus: null,
        messageId: null,
        endpoint: `https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`,
        error: 'WHATSAPP_ACCESS_TOKEN is not configured in environment variables.',
      },
      reason: 'WHATSAPP_ACCESS_TOKEN is missing.',
    };
  }

  try {
    if (params.ownerCommandHandler) {
      const ownerOutcome = await params.ownerCommandHandler({ from: msg.from, text: msg.text }).catch((err) => {
        console.error('[WhatsApp Cloud Webhook] Owner approval handler error:', (err as any)?.message || err);
        return { handled: false } as { handled: boolean; replyText?: string };
      });
      if (ownerOutcome.handled && ownerOutcome.replyText) {
        const ownerSend = await sendWhatsAppCloudTextReply({
          to: msg.from,
          body: ownerOutcome.replyText,
          replyToMessageId: msg.messageId || undefined,
          env: params.env,
          fetchImpl: params.fetchImpl,
        });
        return ownerSend.sent
          ? { kind: 'text_replied', acknowledged: true, replyText: ownerOutcome.replyText, sendResult: ownerSend }
          : { kind: 'error', acknowledged: true, replyText: ownerOutcome.replyText, sendResult: ownerSend, reason: ownerSend.error };
      }
    }

    const replyGenerator = params.generateReply || ((args) =>
      generateGeminiWhatsAppReply({ ...args, env: params.env })
    );
    const replyText = await replyGenerator({
      messageText: msg.text,
      senderName: msg.senderName,
      senderPhone: msg.from,
    });

    const sendResult = await sendWhatsAppCloudTextReply({
      to: msg.from,
      body: replyText,
      replyToMessageId: msg.messageId || undefined,
      env: params.env,
      fetchImpl: params.fetchImpl,
    });

    if (!sendResult.sent) {
      console.error(
        `[WhatsApp Cloud Webhook] Failed to send Graph API reply (${sendResult.httpStatus ?? 'network'}): ${sendResult.error}`
      );
      return {
        kind: 'error',
        acknowledged: true,
        replyText,
        sendResult,
        reason: sendResult.error,
      };
    }

    return {
      kind: 'text_replied',
      acknowledged: true,
      replyText,
      sendResult,
    };
  } catch (err: any) {
    const message = String(err?.message || 'Failed to process incoming WhatsApp message with Gemini.');
    console.error('[WhatsApp Cloud Webhook] Gemini reply error:', message);
    return {
      kind: 'error',
      acknowledged: true,
      reason: message,
    };
  }
}

export interface WhatsAppCloudTemplateSummary {
  name: string;
  label: string;
  language: string;
  status: string;
  category: string;
}

export interface WhatsAppCloudAccountProbeResult {
  cloudApiConnected: boolean;
  phoneNumberId: string;
  wabaId: string;
  apiVersion: string;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  qualityRating: string | null;
  accountStatus: string | null;
  approvedTemplates: WhatsAppCloudTemplateSummary[];
  error: string | null;
}

function formatTemplateLabel(name: string): string {
  return String(name || '')
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ') || name;
}

/**
 * Probes Meta WhatsApp Business Cloud API v21.0 for live phone number health and approved templates.
 * Note: Meta Cloud API does not expose a historical chat thread listing endpoint; live customer
 * chats arrive via webhook push events and are persisted to Firestore + local webhook store.
 */
export async function probeWhatsAppCloudAccountAndTemplates(params: {
  phoneNumberId?: string;
  wabaId?: string;
  apiVersion?: string;
  accessToken?: string | null;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}): Promise<WhatsAppCloudAccountProbeResult> {
  const cfg = getWhatsAppCloudConfig(params.env);
  const rawApiVersion = String(params.apiVersion || cfg.apiVersion).trim();
  const apiVersion = SAFE_API_VERSION_RE.test(rawApiVersion)
    ? rawApiVersion
    : DEFAULT_WHATSAPP_API_VERSION;

  const rawPhoneId = String(params.phoneNumberId || cfg.phoneNumberId).trim();
  const phoneNumberId = SAFE_PHONE_ID_RE.test(rawPhoneId)
    ? rawPhoneId
    : DEFAULT_WHATSAPP_PHONE_NUMBER_ID;

  const rawWabaId = String(params.wabaId || cfg.businessAccountId).trim();
  const wabaId = SAFE_PHONE_ID_RE.test(rawWabaId)
    ? rawWabaId
    : DEFAULT_WHATSAPP_BUSINESS_ACCOUNT_ID;

  const accessToken = String(params.accessToken ?? cfg.accessToken ?? '').trim();

  if (!accessToken) {
    return {
      cloudApiConnected: false,
      phoneNumberId,
      wabaId,
      apiVersion,
      displayPhoneNumber: null,
      verifiedName: null,
      qualityRating: null,
      accountStatus: null,
      approvedTemplates: [],
      error: 'WHATSAPP_ACCESS_TOKEN is not configured; synced local and Firestore chats only.',
    };
  }

  const fetcher = params.fetchImpl || fetch;
  const authHeaders = {
    Authorization: `Bearer ${accessToken}`,
  };

  let displayPhoneNumber: string | null = null;
  let verifiedName: string | null = null;
  let qualityRating: string | null = null;
  let accountStatus: string | null = null;
  let cloudApiConnected = false;
  let error: string | null = null;
  const approvedTemplates: WhatsAppCloudTemplateSummary[] = [];

  try {
    const phoneUrl = `https://graph.facebook.com/${apiVersion}/${phoneNumberId}?fields=id,display_phone_number,verified_name,quality_rating,status`;
    const phoneRes = await fetcher(phoneUrl, { headers: authHeaders });
    const phoneJson: any = await phoneRes.json().catch(() => ({}));

    if (phoneRes.ok && phoneJson?.id) {
      cloudApiConnected = true;
      displayPhoneNumber = phoneJson.display_phone_number
        ? String(phoneJson.display_phone_number).slice(0, 40)
        : null;
      verifiedName = phoneJson.verified_name
        ? String(phoneJson.verified_name).slice(0, 120)
        : null;
      qualityRating = phoneJson.quality_rating
        ? String(phoneJson.quality_rating).slice(0, 40)
        : null;
      accountStatus = phoneJson.status
        ? String(phoneJson.status).slice(0, 40)
        : null;
    } else {
      error = redactWhatsappSecretString(
        String(phoneJson?.error?.message || `Meta Cloud API returned HTTP ${phoneRes.status}`)
      ).slice(0, 300);
    }
  } catch (err: any) {
    error = redactWhatsappSecretString(
      String(err?.message || 'Unable to reach Meta WhatsApp Cloud API.')
    ).slice(0, 300);
  }

  // Fetch approved message templates when phone check succeeds
  if (cloudApiConnected) {
    try {
      const tplUrl = `https://graph.facebook.com/${apiVersion}/${wabaId}/message_templates?fields=name,language,status,category&limit=25`;
      const tplRes = await fetcher(tplUrl, { headers: authHeaders });
      const tplJson: any = await tplRes.json().catch(() => ({}));
      if (tplRes.ok && Array.isArray(tplJson?.data)) {
        const seen = new Set<string>();
        for (const item of tplJson.data) {
          const name = String(item?.name || '').trim().slice(0, 120);
          const status = String(item?.status || '').trim().toUpperCase();
          if (!name || seen.has(name)) continue;
          if (status && status !== 'APPROVED') continue;
          seen.add(name);
          approvedTemplates.push({
            name,
            label: formatTemplateLabel(name),
            language: String(item?.language || 'en_US').trim().slice(0, 20),
            status: status || 'APPROVED',
            category: String(item?.category || 'UTILITY').trim().slice(0, 40),
          });
        }
      }
    } catch {
      // Non-fatal: templates fetch is best-effort
    }
  }

  return {
    cloudApiConnected,
    phoneNumberId,
    wabaId,
    apiVersion,
    displayPhoneNumber,
    verifiedName,
    qualityRating,
    accountStatus,
    approvedTemplates,
    error,
  };
}

export const handleWhatsAppCloudWebhookGet: RequestHandler = (req, res) => {
  const cfg = getWhatsAppCloudConfig();
  const result = cfg.verifyToken
    ? verifyWhatsAppCloudWebhookGet({
        mode: req.query['hub.mode'],
        verifyToken: req.query['hub.verify_token'],
        challenge: req.query['hub.challenge'],
      })
    : verifyWebhookChallenge({
        mode: req.query['hub.mode'],
        verifyToken: req.query['hub.verify_token'],
        challenge: req.query['hub.challenge'],
      });
  const session = resolveRuntimeWhatsappOwnerSession({ phoneNumberId: cfg.phoneNumberId });
  recordWebhookVerificationTelemetry(session?.restaurantId ?? null, result.ok);
  return res.status(result.status).type('text/plain').send(result.body);
};

export const handleWhatsAppCloudWebhookPost: RequestHandler = async (req, res) => {
  const rawBody: Buffer | undefined = (req as any).rawBody;
  const sigResult = verifyMetaWebhookSignature({
    rawBody: rawBody ?? Buffer.from(JSON.stringify(req.body || {}), 'utf8'),
    signatureHeader: req.headers['x-hub-signature-256'],
  });
  if (!sigResult.valid) {
    return res.status(401).json({
      error: 'Invalid WhatsApp webhook signature.',
      detail: sigResult.reason,
    });
  }

  const payload = req.body && typeof req.body === 'object' ? req.body : {};
  const extracted = extractWhatsAppCloudWebhookEvent(payload);
  const parsed = parseMetaWebhookPayload(payload);
  try {
    for (const status of parsed.statuses) if (['delivered','read','failed'].includes(status.status)) {
      await applyReceiptProviderEvidence(resolvePbosPersistenceAdapter(), { providerMessageId: status.wamid,
        status: status.status as 'delivered' | 'read' | 'failed' });
    }
  } catch {
    // Do not acknowledge and lose delivery evidence when durable persistence fails.
    return res.status(503).json({ error: 'Delivery evidence persistence unavailable. Retry this webhook.' });
  }

  // Immediately acknowledge status webhooks and all valid Meta Cloud webhook events with HTTP 200
  res.status(200).send('EVENT_RECEIVED');

  setImmediate(() => {
    void (async () => {
      const cfg = getWhatsAppCloudConfig();
      const targetPhoneId = parsed.phoneNumberIds[0] || extracted.textMessage?.phoneNumberId || cfg.phoneNumberId;
      const session = resolveRuntimeWhatsappOwnerSession({ phoneNumberId: targetPhoneId });

      // 1. Always persist incoming messages & delivery status updates into WhatsApp Inbox / queue
      if (parsed.messages.length > 0 || parsed.statuses.length > 0) {
        if (session) {
          await processMetaWebhookPayload({
            restaurantId: session.restaurantId,
            restaurantName: session.restaurantName,
            rawPayload: payload,
            ownerUid: session.uid,
            idToken: session.token,
            skipRemoteAi: Boolean(extracted.textMessage),
          }).catch((err) => {
            console.error('[WhatsApp Cloud Webhook] Inbox mirror error:', (err as any)?.message || err);
          });
        } else if (parsed.messages.length > 0) {
          enqueuePendingWebhookMessages(parsed.messages);
        }
      }

      // 2. For text messages, route to Gemini & send reply via Meta Cloud API, then record outbound reply
      if (extracted.isStatusOnly || !extracted.textMessage) {
        return;
      }

      const result = await processWhatsAppCloudWebhookEvent({
        payload,
        ownerCommandHandler: createOwnerCommandHandler({ session }),
      });
      if (result.kind === 'text_replied' && result.replyText && session) {
        await recordExternalCloudOutboundReply({
          restaurantId: session.restaurantId,
          ownerUid: session.uid,
          idToken: session.token,
          customerPhone: extracted.textMessage.from,
          customerName: extracted.textMessage.senderName,
          body: result.replyText,
          wamid: result.sendResult?.messageId || null,
        }).catch((err) => {
          console.error('[WhatsApp Cloud Webhook] Outbound reply persist error:', (err as any)?.message || err);
        });
      }
    })().catch((err) => {
      console.error('[WhatsApp Cloud Webhook] Async processing error:', (err as any)?.message || err);
    });
  });
};
