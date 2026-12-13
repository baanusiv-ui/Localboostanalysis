import crypto from 'node:crypto';
import {
  NAMAKKAL_MARKET_META_CONFIG,
  OBSOLETE_WHATSAPP_ASSET_IDS,
  PAANAGAM_WHATSAPP_CONFIG,
  isObsoleteWhatsappAssetId,
  isWhatsappMockModeEnabled,
  resolveWhatsappAppSecret,
  resolveWhatsappGraphApiVersion,
  resolveWhatsappPhoneId,
  resolveWhatsappWabaId,
} from '../config/metaWhatsappConfig.ts';
import { verifyAppRequestAsync, type HandshakeNonceStore } from './pos-handshake.ts';

export type WhatsappDirection = 'inbound' | 'outbound';
export type WhatsappMessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'document'
  | 'location'
  | 'interactive'
  | 'template';
export type WhatsappDeliveryMode =
  | 'meta_cloud_api'
  | 'inbox_sandbox'
  | 'meta_webhook'
  | 'simulated_inbound';
export type WhatsappMessageStatus =
  | 'received'
  | 'sent'
  | 'sandbox_queued'
  | 'delivered'
  | 'read'
  | 'failed';

export type WhatsappIntentType =
  | 'complaint'
  | 'enquiry'
  | 'order'
  | 'feedback'
  | 'menu_enquiry'
  | 'reservation'
  | 'general';

export interface WhatsappMediaMetadata {
  mediaId?: string | null;
  mimeType?: string | null;
  sha256?: string | null;
  filename?: string | null;
  caption?: string | null;
  mediaUrl?: string | null;
  voice?: boolean;
  latitude?: number | null;
  longitude?: number | null;
  locationName?: string | null;
  locationAddress?: string | null;
  interactiveType?: string | null;
  interactiveId?: string | null;
  interactiveTitle?: string | null;
}

export interface WhatsappAiSuggestion {
  intent: WhatsappIntentType;
  sentiment: 'positive' | 'neutral' | 'negative';
  urgency: 'low' | 'medium' | 'high';
  escalateToHuman: boolean;
  escalationReason?: string | null;
  replyTamil: string;
  replyEnglish: string;
  provider?: string;
  model?: string;
  source: 'ai_provider' | 'deterministic_fallback';
  approvalStatus: 'pending_approval' | 'approved_sent' | 'dismissed' | 'auto_sent';
  generatedAt: string;
  approvedAt?: string | null;
}

export interface WhatsappMessageRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  customerPhone: string;
  customerName: string;
  waId?: string | null;
  direction: WhatsappDirection;
  messageType: WhatsappMessageType;
  body: string;
  wamid: string | null;
  deliveryMode: WhatsappDeliveryMode;
  status: WhatsappMessageStatus;
  statusError?: string | null;
  statusUpdatedAt?: string | null;
  mediaMetadata?: WhatsappMediaMetadata | null;
  readByOperator?: boolean;
  customerId?: number | null;
  aiSuggestion?: WhatsappAiSuggestion | null;
  intent?: WhatsappIntentType | null;
  escalated?: boolean;
  repliedAt?: string | null;
  idempotencyKey?: string | null;
  createdAt: string;
}

export interface ParsedWebhookInboundMessage {
  customerPhone: string;
  customerName: string;
  waId: string;
  messageType: WhatsappMessageType;
  body: string;
  wamid: string;
  timestamp: string;
  phoneNumberId?: string;
  mediaMetadata?: WhatsappMediaMetadata | null;
}

export interface ParsedWebhookStatusUpdate {
  wamid: string;
  recipientPhone: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  timestamp: string;
  phoneNumberId?: string;
  errorCode?: number | null;
  errorTitle?: string | null;
  errorMessage?: string | null;
}

export interface ParsedMetaWebhookPayload {
  messages: ParsedWebhookInboundMessage[];
  statuses: ParsedWebhookStatusUpdate[];
  phoneNumberIds: string[];
  webhookFields: string[];
}

export const LEGACY_WHATSAPP_PHONE_NUMBER_ID = '1353107624562971';
export const DEFAULT_WHATSAPP_META_APP_ID = PAANAGAM_WHATSAPP_CONFIG.metaAppId;
export const DEFAULT_WHATSAPP_BUSINESS_PORTFOLIO_ID = PAANAGAM_WHATSAPP_CONFIG.businessPortfolioId;
export const DEFAULT_WHATSAPP_PHONE_NUMBER_ID = PAANAGAM_WHATSAPP_CONFIG.phoneNumberId;
export const DEFAULT_WHATSAPP_BUSINESS_ACCOUNT_ID = PAANAGAM_WHATSAPP_CONFIG.wabaId;
export const DEFAULT_META_BUSINESS_ID = NAMAKKAL_MARKET_META_CONFIG.businessId;
export const DEFAULT_WHATSAPP_DISPLAY_NUMBER = PAANAGAM_WHATSAPP_CONFIG.displayDigits;
export const DEFAULT_WHATSAPP_DISPLAY_PHONE = PAANAGAM_WHATSAPP_CONFIG.displayNumber;
export const DEFAULT_WHATSAPP_API_VERSION = PAANAGAM_WHATSAPP_CONFIG.defaultGraphApiVersion;
export const WHATSAPP_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;
export { OBSOLETE_WHATSAPP_ASSET_IDS, isObsoleteWhatsappAssetId };

export function resolveEffectiveWhatsappPhoneNumberId(
  storedPhoneNumberId?: unknown,
  envPhoneNumberId?: string
): string {
  const effectiveEnv =
    envPhoneNumberId !== undefined
      ? { ...process.env, WHATSAPP_PHONE_NUMBER_ID: envPhoneNumberId }
      : process.env;
  return resolveWhatsappPhoneId(storedPhoneNumberId, effectiveEnv);
}

export function resolveEffectiveWhatsappWabaId(
  storedWabaId?: unknown,
  envWabaId?: string
): string {
  const effectiveEnv =
    envWabaId !== undefined
      ? { ...process.env, WHATSAPP_WABA_ID: envWabaId, WHATSAPP_BUSINESS_ACCOUNT_ID: envWabaId }
      : process.env;
  return resolveWhatsappWabaId(storedWabaId, effectiveEnv);
}

const runtimeVerifyTokens = new Map<string, string>(); // key: restaurantId -> verifyToken
const runtimePhoneToRestaurant = new Map<string, number>(); // key: phoneNumberId -> restaurantId

export interface RuntimeWhatsappOwnerSession {
  restaurantId: number;
  organisationId?: number;
  restaurantName: string;
  uid: string;
  token: string;
  phoneNumberId: string;
  updatedAtMs: number;
}

const runtimeOwnerSessionsByRestaurant = new Map<number, RuntimeWhatsappOwnerSession>();
const runtimeOwnerSessionsByPhone = new Map<string, RuntimeWhatsappOwnerSession>();

interface QueuedWebhookInbound extends ParsedWebhookInboundMessage {
  targetRestaurantId: number | null;
  receivedAt: string;
}

const pendingWebhookQueue: QueuedWebhookInbound[] = [];
const MAX_PENDING_WEBHOOK_QUEUE = 200;

export function normalizePhoneDigits(raw: unknown): string {
  return String(raw ?? '').replace(/[^0-9]/g, '');
}

export function validateE164Digits(raw: unknown): {
  valid: boolean;
  digits: string;
  error?: string;
} {
  const digits = normalizePhoneDigits(raw);
  if (digits.length < 8 || digits.length > 16) {
    return {
      valid: false,
      digits,
      error: 'Enter recipient WhatsApp number in E.164 digits (8–16 digits, e.g. 919488713616).',
    };
  }
  return { valid: true, digits };
}

export function registerRuntimeWhatsappWebhookConfig(params: {
  restaurantId: number;
  webhookVerifyToken?: string | null;
  phoneNumberId?: string | null;
}) {
  const key = String(params.restaurantId);
  const verifyToken = String(params.webhookVerifyToken || '').trim();
  if (verifyToken) {
    runtimeVerifyTokens.set(key, verifyToken);
  } else {
    runtimeVerifyTokens.delete(key);
  }
  const phoneId = String(params.phoneNumberId || '').trim();
  if (phoneId) {
    runtimePhoneToRestaurant.set(phoneId, params.restaurantId);
  }
}

export function registerRuntimeWhatsappOwnerSession(params: {
  restaurantId: number;
  organisationId?: number;
  restaurantName?: string | null;
  uid: string;
  token: string;
  phoneNumberId?: string | null;
  webhookVerifyToken?: string | null;
}) {
  if (!params.restaurantId || !params.uid || !params.token) return;
  const effectivePhoneId =
    String(params.phoneNumberId || '').trim() || DEFAULT_WHATSAPP_PHONE_NUMBER_ID;
  registerRuntimeWhatsappWebhookConfig({
    restaurantId: params.restaurantId,
    webhookVerifyToken: params.webhookVerifyToken,
    phoneNumberId: effectivePhoneId,
  });
  const session: RuntimeWhatsappOwnerSession = {
    restaurantId: params.restaurantId,
    organisationId: params.organisationId,
    restaurantName: String(params.restaurantName || 'Paanagam').trim() || 'Paanagam',
    uid: params.uid,
    token: params.token,
    phoneNumberId: effectivePhoneId,
    updatedAtMs: Date.now(),
  };
  runtimeOwnerSessionsByRestaurant.set(params.restaurantId, session);
  runtimeOwnerSessionsByPhone.set(effectivePhoneId, session);
  runtimeOwnerSessionsByPhone.set(DEFAULT_WHATSAPP_PHONE_NUMBER_ID, session);
}

export function resolveRuntimeWhatsappOwnerSession(params: {
  explicitRestaurantId?: number | null;
  phoneNumberId?: string | null;
}): RuntimeWhatsappOwnerSession | null {
  const MAX_SESSION_AGE_MS = 55 * 60 * 1000; // 55 minutes for Firebase ID tokens
  const now = Date.now();
  const phoneId = String(params.phoneNumberId || '').trim();

  if (phoneId === 'automated_probe_sandbox_test') {
    return null;
  }

  if (params.explicitRestaurantId && params.explicitRestaurantId > 0) {
    const byRest = runtimeOwnerSessionsByRestaurant.get(params.explicitRestaurantId);
    if (byRest && now - byRest.updatedAtMs < MAX_SESSION_AGE_MS) {
      return byRest;
    }
  }

  if (phoneId) {
    const byPhone = runtimeOwnerSessionsByPhone.get(phoneId);
    if (byPhone && now - byPhone.updatedAtMs < MAX_SESSION_AGE_MS) {
      return byPhone;
    }
    const mappedRestId = runtimePhoneToRestaurant.get(phoneId);
    if (mappedRestId) {
      const byMapped = runtimeOwnerSessionsByRestaurant.get(mappedRestId);
      if (byMapped && now - byMapped.updatedAtMs < MAX_SESSION_AGE_MS) {
        return byMapped;
      }
    }
  }

  // Fallback for default configured Phone Number ID or single active tenant
  if (!phoneId || phoneId === DEFAULT_WHATSAPP_PHONE_NUMBER_ID) {
    const byDefaultPhone = runtimeOwnerSessionsByPhone.get(DEFAULT_WHATSAPP_PHONE_NUMBER_ID);
    if (byDefaultPhone && now - byDefaultPhone.updatedAtMs < MAX_SESSION_AGE_MS) {
      return byDefaultPhone;
    }
    for (const session of runtimeOwnerSessionsByRestaurant.values()) {
      if (now - session.updatedAtMs < MAX_SESSION_AGE_MS) {
        return session;
      }
    }
  }

  return null;
}

export function resolveExpectedWebhookTokens(envToken?: string): string[] {
  const tokens = new Set<string>();
  const primary = (
    envToken ??
    process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN ??
    process.env.WHATSAPP_VERIFY_TOKEN ??
    ''
  ).trim();
  if (primary) tokens.add(primary);
  const altEnv = (process.env.WHATSAPP_VERIFY_TOKEN || '').trim();
  if (altEnv) tokens.add(altEnv);

  const isStrictProduction =
    process.env.NODE_ENV === 'production' && !isWhatsappMockModeEnabled(process.env);
  if (!isStrictProduction && tokens.size === 0) {
    tokens.add('localboost_wa_verify');
  }
  for (const configured of runtimeVerifyTokens.values()) {
    if (configured) tokens.add(configured);
  }
  if (isStrictProduction) tokens.delete('localboost_wa_verify');
  return Array.from(tokens);
}

function timingSafeStringMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyWebhookChallenge(params: {
  mode: unknown;
  verifyToken: unknown;
  challenge: unknown;
  expectedToken?: string;
}): { ok: boolean; status: 200 | 403; body: string } {
  const mode = typeof params.mode === 'string' ? params.mode.trim() : '';
  const verifyToken = typeof params.verifyToken === 'string' ? params.verifyToken.trim() : '';
  const challenge = typeof params.challenge === 'string' ? params.challenge : '';
  const allowedTokens = params.expectedToken !== undefined
    ? [params.expectedToken.trim()]
    : resolveExpectedWebhookTokens();

  const tokenMatches = allowedTokens.some((expected) => timingSafeStringMatch(verifyToken, expected));

  if (mode === 'subscribe' && challenge.length > 0 && tokenMatches) {
    return { ok: true, status: 200, body: challenge };
  }
  return {
    ok: false,
    status: 403,
    body: 'Forbidden: Invalid WhatsApp webhook verify token',
  };
}

export function computeMetaWebhookSignature(rawBody: Buffer | string, appSecret: string): string {
  const buf = typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody;
  return `sha256=${crypto.createHmac('sha256', appSecret).update(buf).digest('hex')}`;
}

export function verifyMetaWebhookSignature(params: {
  rawBody: Buffer | string | undefined;
  signatureHeader: string | string[] | undefined;
  appSecret?: string | null;
  requireSecret?: boolean;
}): {
  valid: boolean;
  enforced: boolean;
  reason: string;
} {
  // STRICT ISOLATION: WhatsApp webhooks MUST use WHATSAPP_META_APP_SECRET (App 2778182889262054),
  // never Namakkal Market META_APP_SECRET (App 29188659877407279).
  const secret = String(params.appSecret ?? resolveWhatsappAppSecret(process.env)).trim();
  const headerRaw = Array.isArray(params.signatureHeader)
    ? params.signatureHeader[0]
    : params.signatureHeader;
  const sig = String(headerRaw || '').trim();
  const failClosed =
    params.requireSecret === true ||
    (process.env.NODE_ENV === 'production' && !isWhatsappMockModeEnabled(process.env));

  if (!secret) {
    if (sig && !/^sha256=[a-f0-9]{64}$/i.test(sig)) {
      return {
        valid: false,
        enforced: true,
        reason: 'Malformed X-Hub-Signature-256 header format.',
      };
    }
    if (failClosed) {
      return {
        valid: false,
        enforced: true,
        reason:
          'WHATSAPP_META_APP_SECRET is not configured in server environment; production WhatsApp webhooks fail closed.',
      };
    }
    return {
      valid: true,
      enforced: false,
      reason:
        'WHATSAPP_META_APP_SECRET is not configured in non-production environment; signature verification not enforced.',
    };
  }

  if (!sig || !sig.startsWith('sha256=')) {
    return {
      valid: false,
      enforced: true,
      reason: 'Missing or invalid X-Hub-Signature-256 header.',
    };
  }

  if (!params.rawBody || (Buffer.isBuffer(params.rawBody) && params.rawBody.length === 0)) {
    return {
      valid: false,
      enforced: true,
      reason: 'Missing raw request body for HMAC-SHA256 signature verification.',
    };
  }

  const expected = computeMetaWebhookSignature(params.rawBody, secret);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(sig, 'utf8');

  if (expectedBuf.length !== providedBuf.length) {
    return {
      valid: false,
      enforced: true,
      reason: 'X-Hub-Signature-256 length mismatch.',
    };
  }

  const matched = crypto.timingSafeEqual(expectedBuf, providedBuf);
  return {
    valid: matched,
    enforced: true,
    reason: matched
      ? 'X-Hub-Signature-256 HMAC-SHA256 verified against WHATSAPP_META_APP_SECRET.'
      : 'X-Hub-Signature-256 HMAC-SHA256 verification failed.',
  };
}

export interface LocalboostWebhookAuthResult {
  valid: boolean;
  statusCode: number;
  authSource: 'meta_hmac' | 'website_forward' | 'unauthenticated_dev';
  forwardedByWebsite: boolean;
  websiteAutoReplySent: boolean;
  receiptHandledByPos: boolean;
  reason: string;
}

/**
 * Verifies inbound Localboost WhatsApp webhook traffic supporting BOTH:
 * 1. Direct or Website-forwarded Meta payloads preserving X-Hub-Signature-256 (WHATSAPP_META_APP_SECRET)
 * 2. Authenticated Website -> Localboost internal forwarding (PAANAGAM_WEBSITE_SIGNING_KEY / X-Paanagam-Token)
 * Also guards against obsolete Phone Number IDs, replay windows, and duplicate auto-replies / POS receipts.
 */
export async function verifyLocalboostWhatsappWebhookRequest(params: {
  rawBody: Buffer | string | undefined;
  body: any;
  headers: Record<string, string | string[] | undefined>;
  path: string;
  whatsappAppSecret?: string | null;
  requireStrictAuth?: boolean;
  nonceStore?: HandshakeNonceStore;
}): Promise<LocalboostWebhookAuthResult> {
  const payload = params.body && typeof params.body === 'object' ? params.body : {};
  const metaSigHeader = params.headers['x-hub-signature-256'];
  const hasWebsiteForwardHeader = Boolean(
    params.headers['x-paanagam-signature'] ||
      params.headers['x-paanagam-token'] ||
      String(params.headers['x-paanagam-app'] || '').toLowerCase() === 'website'
  );
  const forwardedByWebsite =
    hasWebsiteForwardHeader ||
    payload?.forwarding?.sourceApp === 'website' ||
    payload?.forwardedByWebsite === true;
  const websiteAutoReplySent = Boolean(
    payload?.forwarding?.websiteAutoReplySent ||
      payload?.websiteAutoReplySent ||
      payload?.forwarding?.autoReplyAlreadySent ||
      payload?.disableAutoReply
  );
  const receiptHandledByPos = Boolean(
    payload?.forwarding?.receiptHandledByPos || payload?.receiptHandledByPos
  );

  // Reject obsolete WhatsApp Phone Number IDs or WABA IDs immediately
  const entries = Array.isArray(payload?.entry) ? payload.entry : [];
  for (const entry of entries) {
    const entryId = String(entry?.id || '').trim();
    if (entryId && isObsoleteWhatsappAssetId(entryId)) {
      return {
        valid: false,
        statusCode: 403,
        authSource: 'meta_hmac',
        forwardedByWebsite,
        websiteAutoReplySent,
        receiptHandledByPos,
        reason: `Rejected webhook for obsolete WABA ID "${entryId}". Expected ${PAANAGAM_WHATSAPP_CONFIG.wabaId}.`,
      };
    }
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const pid = String(change?.value?.metadata?.phone_number_id || '').trim();
      if (pid && isObsoleteWhatsappAssetId(pid)) {
        return {
          valid: false,
          statusCode: 403,
          authSource: 'meta_hmac',
          forwardedByWebsite,
          websiteAutoReplySent,
          receiptHandledByPos,
          reason: `Rejected webhook for obsolete Phone Number ID "${pid}". Expected ${PAANAGAM_WHATSAPP_CONFIG.phoneNumberId}.`,
        };
      }
      const expectedPid = resolveWhatsappPhoneId(undefined, process.env);
      if (pid && (!expectedPid || pid !== expectedPid) && pid !== 'automated_probe_sandbox_test') {
        return {
          valid: false,
          statusCode: 403,
          authSource: 'meta_hmac',
          forwardedByWebsite,
          websiteAutoReplySent,
          receiptHandledByPos,
          reason: `Phone Number ID "${pid}" is not authorized for this tenant (expected ${expectedPid}).`,
        };
      }
    }
  }

  // Option A: Authenticated internal Website forwarding contract
  if (hasWebsiteForwardHeader && !metaSigHeader) {
    const forwardAuth = await verifyAppRequestAsync({
      headers: params.headers,
      method: 'POST',
      path: params.path,
      body: payload,
      nonceStore: params.nonceStore,
    });
    if (!forwardAuth.valid) {
      return {
        valid: false,
        statusCode: forwardAuth.statusCode,
        authSource: 'website_forward',
        forwardedByWebsite: true,
        websiteAutoReplySent,
        receiptHandledByPos,
        reason: `Website forwarding authentication failed: ${forwardAuth.reason}`,
      };
    }
    if (forwardAuth.originApp !== 'website') {
      return {
        valid: false,
        statusCode: 403,
        authSource: 'website_forward',
        forwardedByWebsite: true,
        websiteAutoReplySent,
        receiptHandledByPos,
        reason: `Unexpected forwarding origin "${forwardAuth.originApp}"; only "website" forwarding is authorized.`,
      };
    }
    return {
      valid: true,
      statusCode: 200,
      authSource: 'website_forward',
      forwardedByWebsite: true,
      websiteAutoReplySent,
      receiptHandledByPos,
      reason: 'Authenticated Paanagam Website -> Localboost webhook forward.',
    };
  }

  // Option B: Direct Meta or Website-forwarded preserved X-Hub-Signature-256
  const sigResult = verifyMetaWebhookSignature({
    rawBody: params.rawBody,
    signatureHeader: metaSigHeader,
    appSecret: params.whatsappAppSecret,
    requireSecret: params.requireStrictAuth,
  });

  if (!sigResult.valid) {
    return {
      valid: false,
      statusCode: 401,
      authSource: 'meta_hmac',
      forwardedByWebsite,
      websiteAutoReplySent,
      receiptHandledByPos,
      reason: sigResult.reason,
    };
  }

  return {
    valid: true,
    statusCode: 200,
    authSource: sigResult.enforced ? 'meta_hmac' : 'unauthenticated_dev',
    forwardedByWebsite,
    websiteAutoReplySent,
    receiptHandledByPos,
    reason: sigResult.reason,
  };
}

export { resolveWhatsappGraphApiVersion };

export function normalizeWebhookMessageType(rawType: unknown): WhatsappMessageType {
  const t = String(rawType || 'text').toLowerCase().trim();
  if (t === 'template') return 'template';
  if (t === 'image' || t === 'sticker') return 'image';
  if (t === 'video') return 'video';
  if (t === 'audio' || t === 'voice') return 'audio';
  if (t === 'document') return 'document';
  if (t === 'location') return 'location';
  if (t === 'interactive') return 'interactive';
  if (t === 'button') return 'text';
  return 'text';
}

export function extractWebhookMediaMetadata(msg: any): WhatsappMediaMetadata | null {
  const type = String(msg?.type || '').toLowerCase().trim();
  if (type === 'image' || type === 'video' || type === 'audio' || type === 'document' || type === 'sticker') {
    const obj = msg?.[type] || {};
    return {
      mediaId: obj?.id ? String(obj.id) : null,
      mimeType: obj?.mime_type ? String(obj.mime_type) : null,
      sha256: obj?.sha256 ? String(obj.sha256) : null,
      filename: obj?.filename ? String(obj.filename) : null,
      caption: obj?.caption ? String(obj.caption) : null,
      voice: Boolean(obj?.voice),
    };
  }
  if (type === 'location') {
    const loc = msg?.location || {};
    return {
      latitude: typeof loc.latitude === 'number' ? loc.latitude : null,
      longitude: typeof loc.longitude === 'number' ? loc.longitude : null,
      locationName: loc?.name ? String(loc.name) : null,
      locationAddress: loc?.address ? String(loc.address) : null,
    };
  }
  if (type === 'interactive') {
    const inter = msg?.interactive || {};
    const interType = String(inter?.type || '');
    const reply = inter?.button_reply || inter?.list_reply || {};
    return {
      interactiveType: interType || null,
      interactiveId: reply?.id ? String(reply.id) : null,
      interactiveTitle: reply?.title ? String(reply.title) : null,
    };
  }
  if (type === 'button') {
    return {
      interactiveType: 'button',
      interactiveId: msg?.button?.payload ? String(msg.button.payload) : null,
      interactiveTitle: msg?.button?.text ? String(msg.button.text) : null,
    };
  }
  return null;
}

export function extractWebhookMessageBody(msg: any): string {
  if (typeof msg?.text?.body === 'string' && msg.text.body.trim()) {
    return msg.text.body.trim();
  }
  if (typeof msg?.button?.text === 'string' && msg.button.text.trim()) {
    return msg.button.text.trim();
  }
  if (typeof msg?.interactive?.button_reply?.title === 'string' && msg.interactive.button_reply.title.trim()) {
    return msg.interactive.button_reply.title.trim();
  }
  if (typeof msg?.interactive?.list_reply?.title === 'string' && msg.interactive.list_reply.title.trim()) {
    const desc =
      typeof msg?.interactive?.list_reply?.description === 'string' &&
      msg.interactive.list_reply.description.trim()
        ? ` — ${msg.interactive.list_reply.description.trim()}`
        : '';
    return `${msg.interactive.list_reply.title.trim()}${desc}`;
  }
  const type = String(msg?.type || '').toLowerCase();
  if (type === 'document') {
    const filename = typeof msg?.document?.filename === 'string' ? msg.document.filename.trim() : '';
    const caption = typeof msg?.document?.caption === 'string' ? msg.document.caption.trim() : '';
    if (filename && caption) return `[Document: ${filename}] ${caption}`;
    if (filename) return `[Document: ${filename}]`;
    if (caption) return caption;
    return 'Document attachment';
  }
  if (type === 'location') {
    const locName = typeof msg?.location?.name === 'string' ? msg.location.name.trim() : '';
    const locAddr = typeof msg?.location?.address === 'string' ? msg.location.address.trim() : '';
    const coords =
      typeof msg?.location?.latitude === 'number' && typeof msg?.location?.longitude === 'number'
        ? `(${msg.location.latitude.toFixed(5)}, ${msg.location.longitude.toFixed(5)})`
        : '';
    const label = [locName, locAddr, coords].filter(Boolean).join(' — ');
    return label ? `[Location] ${label}` : 'Location shared';
  }
  if (type && typeof msg?.[type]?.caption === 'string' && msg[type].caption.trim()) {
    return msg[type].caption.trim();
  }
  if (type === 'audio' || type === 'voice') {
    return msg?.audio?.voice ? 'Voice note received' : 'Audio attachment';
  }
  if (type === 'image') return 'Image attachment';
  if (type === 'video') return 'Video attachment';
  return type ? `${type.charAt(0).toUpperCase() + type.slice(1)} message` : 'WhatsApp message';
}

function parseMetaTimestampToIso(rawTs: unknown): string {
  const num = Number(rawTs);
  if (Number.isFinite(num) && num > 1_000_000_000) {
    const ms = num > 10_000_000_000 ? num : num * 1000;
    return new Date(ms).toISOString();
  }
  if (typeof rawTs === 'string' && !Number.isNaN(Date.parse(rawTs))) {
    return new Date(rawTs).toISOString();
  }
  return new Date().toISOString();
}

export function parseMetaWebhookPayload(body: any): ParsedMetaWebhookPayload {
  const messages: ParsedWebhookInboundMessage[] = [];
  const statuses: ParsedWebhookStatusUpdate[] = [];
  const phoneNumberIds = new Set<string>();
  const webhookFields = new Set<string>();

  const entries = Array.isArray(body?.entry) ? body.entry : [];
  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      if (typeof change?.field === 'string' && change.field.trim()) {
        webhookFields.add(change.field.trim());
      }
      const value = change?.value || {};
      const rawPhoneNumberId = value?.metadata?.phone_number_id
        ? String(value.metadata.phone_number_id).trim()
        : '';
      const phoneNumberId = rawPhoneNumberId || DEFAULT_WHATSAPP_PHONE_NUMBER_ID;
      phoneNumberIds.add(phoneNumberId);

      const contacts = Array.isArray(value?.contacts) ? value.contacts : [];
      const contactMap = new Map<string, { name: string; waId: string }>();
      for (const c of contacts) {
        const waId = normalizePhoneDigits(c?.wa_id);
        const name = typeof c?.profile?.name === 'string' ? c.profile.name.trim() : '';
        if (waId) {
          contactMap.set(waId, { name, waId });
        }
      }

      const rawMsgs = Array.isArray(value?.messages) ? value.messages : [];
      for (const msg of rawMsgs) {
        const customerPhone = normalizePhoneDigits(msg?.from);
        if (!customerPhone) continue;
        const contact = contactMap.get(customerPhone);
        const customerName = contact?.name || `Customer ${customerPhone.slice(-4)}`;
        const waId = contact?.waId || customerPhone;
        const messageType = normalizeWebhookMessageType(msg?.type);
        const msgBody = extractWebhookMessageBody(msg);
        const mediaMetadata = extractWebhookMediaMetadata(msg);
        const wamid = String(msg?.id || `wamid.in_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
        const timestamp = parseMetaTimestampToIso(msg?.timestamp);

        messages.push({
          customerPhone,
          customerName,
          waId,
          messageType,
          body: msgBody,
          wamid,
          timestamp,
          phoneNumberId,
          mediaMetadata,
        });
      }

      const rawStatuses = Array.isArray(value?.statuses) ? value.statuses : [];
      for (const st of rawStatuses) {
        const wamid = String(st?.id || '').trim();
        const statusRaw = String(st?.status || '').toLowerCase().trim();
        if (!wamid || !['sent', 'delivered', 'read', 'failed'].includes(statusRaw)) continue;
        const firstErr = Array.isArray(st?.errors) && st.errors.length > 0 ? st.errors[0] : null;
        statuses.push({
          wamid,
          recipientPhone: normalizePhoneDigits(st?.recipient_id),
          status: statusRaw as 'sent' | 'delivered' | 'read' | 'failed',
          timestamp: parseMetaTimestampToIso(st?.timestamp),
          phoneNumberId,
          errorCode: typeof firstErr?.code === 'number' ? firstErr.code : null,
          errorTitle: firstErr?.title ? String(firstErr.title) : null,
          errorMessage: firstErr?.message
            ? String(firstErr.message)
            : firstErr?.error_data?.details
              ? String(firstErr.error_data.details)
              : null,
        });
      }
    }
  }

  return {
    messages,
    statuses,
    phoneNumberIds: Array.from(phoneNumberIds),
    webhookFields: Array.from(webhookFields),
  };
}

export function parseMetaWebhookMessages(body: any): ParsedWebhookInboundMessage[] {
  return parseMetaWebhookPayload(body).messages;
}

export function enqueuePendingWebhookMessages(
  messages: ParsedWebhookInboundMessage[],
  explicitRestaurantId?: number | null
): number {
  let queued = 0;
  for (const m of messages) {
    if (pendingWebhookQueue.some((existing) => existing.wamid === m.wamid)) {
      continue;
    }
    // A public webhook query cannot reassign a registered phone to another tenant.
    // Unregistered real phones remain quarantined until an authorized integration binds them.
    const registeredTenant = m.phoneNumberId ? runtimePhoneToRestaurant.get(m.phoneNumberId) : undefined;
    const mappedRestaurantId = registeredTenant ||
      ((!m.phoneNumberId || m.phoneNumberId === 'simulated_id') && explicitRestaurantId && Number.isInteger(explicitRestaurantId) && explicitRestaurantId > 0 ? explicitRestaurantId : null);

    pendingWebhookQueue.push({
      ...m,
      targetRestaurantId: mappedRestaurantId,
      receivedAt: m.timestamp || new Date().toISOString(),
    });
    if (pendingWebhookQueue.length > MAX_PENDING_WEBHOOK_QUEUE) {
      pendingWebhookQueue.shift();
    }
    queued += 1;
  }
  return queued;
}

export function drainPendingWebhookMessages(params: {
  restaurantId: number;
  phoneNumberId?: string | null;
}): QueuedWebhookInbound[] {
  const matched: QueuedWebhookInbound[] = [];
  const remaining: QueuedWebhookInbound[] = [];
  const phoneId = String(params.phoneNumberId || '').trim();

  for (const item of pendingWebhookQueue) {
    if (
      item.phoneNumberId === 'automated_probe_sandbox_test' ||
      String(item.wamid || '').startsWith('wamid.probe_')
    ) {
      continue;
    }

    const owner = item.targetRestaurantId ?? runtimePhoneToRestaurant.get(item.phoneNumberId || '');
    const matchesRestaurant = owner === params.restaurantId && (!phoneId || item.phoneNumberId === phoneId);
    if (matchesRestaurant) {
      matched.push(item);
    } else {
      remaining.push(item);
    }
  }

  pendingWebhookQueue.length = 0;
  pendingWebhookQueue.push(...remaining);
  return matched;
}

export function buildWhatsappMessageRecord(params: {
  id: number;
  restaurantId: number;
  ownerUid: string;
  customerPhone: string;
  customerName?: string;
  waId?: string | null;
  direction: WhatsappDirection;
  messageType?: WhatsappMessageType;
  body: string;
  wamid?: string | null;
  deliveryMode: WhatsappDeliveryMode;
  status: WhatsappMessageStatus;
  statusError?: string | null;
  statusUpdatedAt?: string | null;
  mediaMetadata?: WhatsappMediaMetadata | null;
  readByOperator?: boolean;
  customerId?: number | null;
  aiSuggestion?: WhatsappAiSuggestion | null;
  intent?: WhatsappIntentType | null;
  escalated?: boolean;
  repliedAt?: string | null;
  idempotencyKey?: string | null;
  createdAt?: string;
}): WhatsappMessageRecord {
  const cleanPhone = (normalizePhoneDigits(params.customerPhone) || '00000000').slice(0, 32);
  const cleanName = (String(params.customerName || '').trim() || `Customer ${cleanPhone.slice(-4)}`).slice(0, 160);
  const cleanBody = String(params.body || '').trim().slice(0, 4000);
  const cleanWamid = params.wamid ? String(params.wamid).trim().slice(0, 240) : null;

  const record: WhatsappMessageRecord = {
    id: params.id,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid.slice(0, 128),
    customerPhone: cleanPhone,
    customerName: cleanName,
    direction: params.direction,
    messageType: params.messageType || 'text',
    body: cleanBody,
    wamid: cleanWamid,
    deliveryMode: params.deliveryMode,
    status: params.status,
    createdAt: (params.createdAt || new Date().toISOString()).slice(0, 64),
  };

  if (params.waId) record.waId = String(params.waId).slice(0, 64);
  if (params.statusError) record.statusError = String(params.statusError).slice(0, 500);
  if (params.statusUpdatedAt) record.statusUpdatedAt = String(params.statusUpdatedAt).slice(0, 64);
  if (params.mediaMetadata) record.mediaMetadata = params.mediaMetadata;
  if (typeof params.readByOperator === 'boolean') record.readByOperator = params.readByOperator;
  if (typeof params.customerId === 'number' && params.customerId > 0) record.customerId = params.customerId;
  if (params.aiSuggestion) record.aiSuggestion = params.aiSuggestion;
  if (params.intent) record.intent = params.intent;
  if (typeof params.escalated === 'boolean') record.escalated = params.escalated;
  if (params.repliedAt) record.repliedAt = String(params.repliedAt).slice(0, 64);
  if (params.idempotencyKey) record.idempotencyKey = String(params.idempotencyKey).slice(0, 160);

  return record;
}

export type WhatsappOutboundMode =
  | 'text'
  | 'template'
  | 'image'
  | 'video'
  | 'document'
  | 'audio'
  | 'interactive_buttons'
  | 'interactive_list';

export interface WhatsappInteractiveButton {
  id: string;
  title: string;
}

export interface WhatsappInteractiveListRow {
  id: string;
  title: string;
  description?: string;
}

export interface WhatsappInteractiveListSection {
  title: string;
  rows: WhatsappInteractiveListRow[];
}

export function buildMetaGraphMessagePayload(params: {
  recipientPhone: string;
  mode: WhatsappOutboundMode;
  templateName?: string;
  languageCode?: string;
  templateComponents?: any[];
  messageText?: string;
  mediaUrl?: string;
  mediaId?: string;
  caption?: string;
  filename?: string;
  interactiveHeader?: string;
  interactiveFooter?: string;
  buttons?: WhatsappInteractiveButton[];
  listButtonText?: string;
  listSections?: WhatsappInteractiveListSection[];
}): Record<string, any> {
  const base = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: params.recipientPhone,
  };

  if (params.mode === 'text' && params.messageText && params.messageText.trim()) {
    return {
      ...base,
      type: 'text',
      text: {
        preview_url: false,
        body: params.messageText.trim().slice(0, 4096),
      },
    };
  }

  if (params.mode === 'image' || params.mode === 'video' || params.mode === 'document' || params.mode === 'audio') {
    const mediaObj: Record<string, any> = {};
    if (params.mediaId) {
      mediaObj.id = String(params.mediaId).trim();
    } else if (params.mediaUrl) {
      mediaObj.link = String(params.mediaUrl).trim();
    }
    if (params.mode !== 'audio' && (params.caption || params.messageText)) {
      mediaObj.caption = String(params.caption || params.messageText).trim().slice(0, 1024);
    }
    if (params.mode === 'document' && params.filename) {
      mediaObj.filename = String(params.filename).trim().slice(0, 240);
    }
    return {
      ...base,
      type: params.mode,
      [params.mode]: mediaObj,
    };
  }

  if (params.mode === 'interactive_buttons') {
    const cleanButtons = (params.buttons || []).slice(0, 3).map((b, idx) => ({
      type: 'reply',
      reply: {
        id: String(b.id || `btn_${idx + 1}`).slice(0, 256),
        title: String(b.title || `Option ${idx + 1}`).slice(0, 20),
      },
    }));
    return {
      ...base,
      type: 'interactive',
      interactive: {
        type: 'button',
        ...(params.interactiveHeader
          ? { header: { type: 'text', text: params.interactiveHeader.slice(0, 60) } }
          : {}),
        body: { text: String(params.messageText || 'Please choose an option:').slice(0, 1024) },
        ...(params.interactiveFooter
          ? { footer: { text: params.interactiveFooter.slice(0, 60) } }
          : {}),
        action: {
          buttons: cleanButtons,
        },
      },
    };
  }

  if (params.mode === 'interactive_list') {
    const cleanSections = (params.listSections || []).slice(0, 10).map((sec, sIdx) => ({
      title: String(sec.title || `Section ${sIdx + 1}`).slice(0, 24),
      rows: (sec.rows || []).slice(0, 10).map((r, rIdx) => ({
        id: String(r.id || `row_${sIdx}_${rIdx}`).slice(0, 200),
        title: String(r.title || `Item ${rIdx + 1}`).slice(0, 24),
        ...(r.description ? { description: String(r.description).slice(0, 72) } : {}),
      })),
    }));
    return {
      ...base,
      type: 'interactive',
      interactive: {
        type: 'list',
        ...(params.interactiveHeader
          ? { header: { type: 'text', text: params.interactiveHeader.slice(0, 60) } }
          : {}),
        body: { text: String(params.messageText || 'Browse options below:').slice(0, 1024) },
        ...(params.interactiveFooter
          ? { footer: { text: params.interactiveFooter.slice(0, 60) } }
          : {}),
        action: {
          button: String(params.listButtonText || 'View Options').slice(0, 20),
          sections: cleanSections,
        },
      },
    };
  }

  return {
    ...base,
    type: 'template',
    template: {
      name: String(params.templateName || 'hello_world').trim() || 'hello_world',
      language: { code: String(params.languageCode || 'en_US').trim() || 'en_US' },
      ...(Array.isArray(params.templateComponents) && params.templateComponents.length > 0
        ? { components: params.templateComponents }
        : {}),
    },
  };
}

export function evaluate24HourServiceWindow(
  lastInboundAtIso: string | null | undefined,
  nowMs = Date.now()
): {
  isOpen: boolean;
  lastInboundAt: string | null;
  expiresAt: string | null;
  remainingMinutes: number;
} {
  if (!lastInboundAtIso) {
    return {
      isOpen: false,
      lastInboundAt: null,
      expiresAt: null,
      remainingMinutes: 0,
    };
  }
  const inboundMs = Date.parse(lastInboundAtIso);
  if (!Number.isFinite(inboundMs)) {
    return {
      isOpen: false,
      lastInboundAt: null,
      expiresAt: null,
      remainingMinutes: 0,
    };
  }
  const expiresMs = inboundMs + WHATSAPP_SERVICE_WINDOW_MS;
  const remainingMs = expiresMs - nowMs;
  return {
    isOpen: remainingMs > 0,
    lastInboundAt: new Date(inboundMs).toISOString(),
    expiresAt: new Date(expiresMs).toISOString(),
    remainingMinutes: remainingMs > 0 ? Math.ceil(remainingMs / 60000) : 0,
  };
}

const SECRET_KEY_RE = /(access_?token|app_?secret|authorization|bearer|encryptedPayload|authTag|api_?key)/i;
const META_TOKEN_VALUE_RE = /\b(EAA[A-Za-z0-9]{20,}|sk-or-v1-[A-Za-z0-9]{16,})\b/g;

export function redactWhatsappSecretString(raw: string): string {
  return String(raw || '').replace(META_TOKEN_VALUE_RE, '[REDACTED_SECRET]');
}

export function redactWhatsappSecrets<T>(input: T): T {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    return redactWhatsappSecretString(input) as unknown as T;
  }
  if (Array.isArray(input)) {
    return input.map((item) => redactWhatsappSecrets(item)) as unknown as T;
  }
  if (typeof input === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(input as Record<string, any>)) {
      if (typeof v === 'boolean' && ['hasAccessTokenVaulted', 'metaAppSecretConfigured', 'whatsappAppSecretConfigured', 'webhookVerifyTokenConfigured'].includes(k)) {
        out[k] = v;
      } else if (SECRET_KEY_RE.test(k) || /^(?:(?:webhook_?)?verify_?token|expected_?token)$/i.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactWhatsappSecrets(v);
      }
    }
    return out as T;
  }
  return input;
}

export type WhatsappAutoReplyCategory =
  | 'reservations'
  | 'hours_location'
  | 'menu_specials'
  | 'takeaway_delivery'
  | 'catering'
  | 'support'
  | 'custom';

export type WhatsappAutoReplyMatchType = 'keywords' | 'contains_all' | 'exact' | 'fallback';

export interface WhatsappAutoReplyRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  title: string;
  category: WhatsappAutoReplyCategory;
  matchType: WhatsappAutoReplyMatchType;
  keywords: string[];
  replyBody: string;
  language: 'en' | 'ta' | 'bilingual';
  priority: number;
  active: boolean;
  requireManualReview: boolean;
  triggerCount: number;
  lastTriggeredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WhatsappAutoReplySettings {
  enabled: boolean;
  cooldownMinutes: number;
  fallbackEnabled: boolean;
}

export const DEFAULT_WHATSAPP_AUTO_REPLY_SETTINGS: WhatsappAutoReplySettings = {
  enabled: false,
  cooldownMinutes: 15,
  fallbackEnabled: true,
};

export const DEFAULT_WHATSAPP_AUTO_REPLY_PRESETS: Array<{
  title: string;
  category: WhatsappAutoReplyCategory;
  matchType: WhatsappAutoReplyMatchType;
  keywords: string[];
  replyBody: string;
  language: 'en' | 'ta' | 'bilingual';
  priority: number;
  requireManualReview: boolean;
}> = [
  {
    title: 'Table Reservation Inquiry',
    category: 'reservations',
    matchType: 'keywords',
    keywords: ['table', 'book', 'booking', 'reserve', 'reservation', 'guests', 'seat', 'முன்பதிவு'],
    replyBody:
      'Vanakkam {{customerName}}! Thank you for contacting {{restaurantName}} for a table reservation. Please share your preferred date, time, and guest count — our dining host will confirm your table shortly!',
    language: 'bilingual',
    priority: 10,
    requireManualReview: false,
  },
  {
    title: 'Opening Hours & Address',
    category: 'hours_location',
    matchType: 'keywords',
    keywords: ['hours', 'open', 'timing', 'close', 'location', 'address', 'directions', 'where', 'நேரம்', 'முகவரி'],
    replyBody:
      'Vanakkam {{customerName}}! {{restaurantName}} is open daily from 11:30 AM to 10:30 PM. Reply with "table" to reserve seats or "menu" to see today’s Chettinad & South Indian specials.',
    language: 'en',
    priority: 20,
    requireManualReview: false,
  },
  {
    title: 'Today’s Specials & Menu',
    category: 'menu_specials',
    matchType: 'keywords',
    keywords: ['menu', 'special', 'specials', 'dish', 'biryani', 'price', 'today', 'மெனு', 'சிறப்பு'],
    replyBody:
      'Vanakkam {{customerName}}! Today’s kitchen favourites at {{restaurantName}} include our signature Chettinad Mutton Biryani, Filter Coffee, and Elaneer Payasam. Would you like dine-in or takeaway?',
    language: 'bilingual',
    priority: 30,
    requireManualReview: false,
  },
  {
    title: 'Takeaway & Order Pickup',
    category: 'takeaway_delivery',
    matchType: 'keywords',
    keywords: ['takeaway', 'pickup', 'parcel', 'delivery', 'order', 'ready', 'பார்சல்'],
    replyBody:
      'Vanakkam {{customerName}}! Fresh takeaway parcels at {{restaurantName}} typically take 20–25 minutes. Please share your order items or name and our counter team will prepare it right away.',
    language: 'en',
    priority: 40,
    requireManualReview: false,
  },
  {
    title: 'Catering & Bulk Orders',
    category: 'catering',
    matchType: 'keywords',
    keywords: ['catering', 'event', 'party', 'wedding', 'bulk', 'function', 'விழா'],
    replyBody:
      'Vanakkam {{customerName}}! Thank you for reaching out to {{restaurantName}} for catering. Please share your event date and approximate guest count — our hospitality manager will call you with custom menu packages.',
    language: 'en',
    priority: 50,
    requireManualReview: true,
  },
];

export function sanitizeAutoReplyKeywords(raw: unknown): string[] {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : [];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const item of arr) {
    const val = String(item ?? '').trim().slice(0, 60);
    if (!val) continue;
    const lower = val.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    clean.push(val);
    if (clean.length >= 20) break;
  }
  return clean;
}

export function buildWhatsappAutoReplyRecord(params: {
  id: number;
  restaurantId: number;
  ownerUid: string;
  title: string;
  category?: WhatsappAutoReplyCategory;
  matchType?: WhatsappAutoReplyMatchType;
  keywords?: string[] | string;
  replyBody: string;
  language?: 'en' | 'ta' | 'bilingual';
  priority?: number;
  active?: boolean;
  requireManualReview?: boolean;
  triggerCount?: number;
  lastTriggeredAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}): WhatsappAutoReplyRecord {
  const nowIso = new Date().toISOString();
  const validCategories: WhatsappAutoReplyCategory[] = [
    'reservations',
    'hours_location',
    'menu_specials',
    'takeaway_delivery',
    'catering',
    'support',
    'custom',
  ];
  const validMatchTypes: WhatsappAutoReplyMatchType[] = ['keywords', 'contains_all', 'exact', 'fallback'];
  const validLangs = ['en', 'ta', 'bilingual'] as const;

  const category = validCategories.includes(params.category as WhatsappAutoReplyCategory)
    ? (params.category as WhatsappAutoReplyCategory)
    : 'custom';
  const matchType = validMatchTypes.includes(params.matchType as WhatsappAutoReplyMatchType)
    ? (params.matchType as WhatsappAutoReplyMatchType)
    : 'keywords';
  const language = validLangs.includes(params.language as any)
    ? (params.language as 'en' | 'ta' | 'bilingual')
    : 'bilingual';
  const rawPriority = Number(params.priority);
  const priority = Number.isFinite(rawPriority)
    ? Math.max(1, Math.min(999, Math.round(rawPriority)))
    : 50;

  return {
    id: params.id,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid.slice(0, 128),
    title: String(params.title || 'Automated Response').trim().slice(0, 160),
    category,
    matchType,
    keywords: matchType === 'fallback' ? [] : sanitizeAutoReplyKeywords(params.keywords),
    replyBody: String(params.replyBody || '').trim().slice(0, 2000),
    language,
    priority,
    active: params.active !== false,
    requireManualReview: Boolean(params.requireManualReview),
    triggerCount: Math.max(0, Math.round(Number(params.triggerCount || 0))),
    lastTriggeredAt: params.lastTriggeredAt ? String(params.lastTriggeredAt).slice(0, 64) : null,
    createdAt: (params.createdAt || nowIso).slice(0, 64),
    updatedAt: (params.updatedAt || nowIso).slice(0, 64),
  };
}

export function renderAutoReplyTemplate(
  replyBody: string,
  context: { restaurantName?: string; customerName?: string }
): string {
  const restName = (context.restaurantName || 'our restaurant').trim();
  const custName = (context.customerName || 'Guest').trim();
  return String(replyBody || '')
    .replace(/\{\{\s*restaurantName\s*\}\}/gi, restName)
    .replace(/\{\{\s*customerName\s*\}\}/gi, custName)
    .slice(0, 4000);
}

export function matchWhatsappAutoReply(params: {
  inboundText: string;
  customerName?: string;
  restaurantName?: string;
  rules: WhatsappAutoReplyRecord[];
  allowFallback?: boolean;
}): {
  matched: boolean;
  rule: WhatsappAutoReplyRecord | null;
  matchedKeywords: string[];
  renderedReply: string | null;
} {
  const normalizedInput = String(params.inboundText || '').trim().toLowerCase();
  if (!normalizedInput) {
    return { matched: false, rule: null, matchedKeywords: [], renderedReply: null };
  }

  const activeSorted = [...params.rules]
    .filter((r) => r.active && r.replyBody.trim().length > 0)
    .sort((a, b) => a.priority - b.priority || a.id - b.id);

  // 1. Evaluate explicit match rules first (exact, contains_all, keywords)
  for (const rule of activeSorted) {
    if (rule.matchType === 'fallback') continue;
    const cleanKeywords = rule.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
    if (cleanKeywords.length === 0) continue;

    if (rule.matchType === 'exact') {
      const hit = cleanKeywords.find((k) => normalizedInput === k);
      if (hit) {
        return {
          matched: true,
          rule,
          matchedKeywords: [hit],
          renderedReply: renderAutoReplyTemplate(rule.replyBody, {
            restaurantName: params.restaurantName,
            customerName: params.customerName,
          }),
        };
      }
      continue;
    }

    if (rule.matchType === 'contains_all') {
      const allMatched = cleanKeywords.every((k) => normalizedInput.includes(k));
      if (allMatched) {
        return {
          matched: true,
          rule,
          matchedKeywords: cleanKeywords,
          renderedReply: renderAutoReplyTemplate(rule.replyBody, {
            restaurantName: params.restaurantName,
            customerName: params.customerName,
          }),
        };
      }
      continue;
    }

    // Default: 'keywords' (match any keyword/phrase)
    const matchedKeywords = cleanKeywords.filter((k) => normalizedInput.includes(k));
    if (matchedKeywords.length > 0) {
      return {
        matched: true,
        rule,
        matchedKeywords,
        renderedReply: renderAutoReplyTemplate(rule.replyBody, {
          restaurantName: params.restaurantName,
          customerName: params.customerName,
        }),
      };
    }
  }

  // 2. Fallback rule if enabled and defined
  if (params.allowFallback !== false) {
    const fallbackRule = activeSorted.find((r) => r.matchType === 'fallback');
    if (fallbackRule) {
      return {
        matched: true,
        rule: fallbackRule,
        matchedKeywords: ['fallback'],
        renderedReply: renderAutoReplyTemplate(fallbackRule.replyBody, {
          restaurantName: params.restaurantName,
          customerName: params.customerName,
        }),
      };
    }
  }

  return { matched: false, rule: null, matchedKeywords: [], renderedReply: null };
}

const autoReplyCooldownMap = new Map<string, number>();

export function isAutoReplyOnCooldown(params: {
  restaurantId: number;
  customerPhone: string;
  ruleId: number;
  cooldownMinutes: number;
  nowMs?: number;
}): boolean {
  const mins = Math.max(0, Number(params.cooldownMinutes || 0));
  if (mins <= 0) return false;
  const key = `${params.restaurantId}:${normalizePhoneDigits(params.customerPhone)}:${params.ruleId}`;
  const lastMs = autoReplyCooldownMap.get(key);
  if (!lastMs) return false;
  const current = params.nowMs ?? Date.now();
  return current - lastMs < mins * 60_000;
}

export function markAutoReplyDispatched(params: {
  restaurantId: number;
  customerPhone: string;
  ruleId: number;
  nowMs?: number;
}): void {
  const key = `${params.restaurantId}:${normalizePhoneDigits(params.customerPhone)}:${params.ruleId}`;
  autoReplyCooldownMap.set(key, params.nowMs ?? Date.now());
}

export interface WhatsappAutoReplyTriggerEvent {
  id: string | number;
  ruleId: number | null;
  ruleTitle: string;
  category: WhatsappAutoReplyCategory | 'general';
  customerPhone: string;
  customerName: string;
  deliveryMode: 'meta_cloud_api' | 'inbox_sandbox' | string;
  timestamp: string;
}

export interface WhatsappAutoReplyAnalytics {
  restaurantId: number;
  engineEnabled: boolean;
  totalTriggers: number;
  activeRulesCount: number;
  totalRulesCount: number;
  inboundMessagesCount: number;
  triggersPerRule: Array<{
    ruleId: number;
    ruleTitle: string;
    category: WhatsappAutoReplyCategory;
    categoryLabel: string;
    triggerCount: number;
    active: boolean;
    lastTriggeredAt: string | null;
  }>;
  commonTopics: Array<{
    category: string;
    topic: string;
    inboundCount: number;
    triggeredCount: number;
  }>;
  dailyVolume: Array<{
    date: string;
    label: string;
    triggeredCount: number;
    inboundCount: number;
  }>;
  recentTriggers: WhatsappAutoReplyTriggerEvent[];
  generatedAt: string;
}

const TOPIC_DISPLAY_LABELS: Record<string, string> = {
  reservations: 'Table Reservations',
  hours_location: 'Hours & Location',
  menu_specials: 'Menu & Specials',
  takeaway_delivery: 'Takeaway & Orders',
  catering: 'Catering & Events',
  support: 'Guest Support',
  custom: 'Custom Rules',
  general: 'General Inquiry',
};

const TOPIC_KEYWORD_FALLBACKS: Array<{
  category: WhatsappAutoReplyCategory;
  keywords: string[];
}> = [
  {
    category: 'reservations',
    keywords: ['table', 'book', 'booking', 'reserve', 'reservation', 'seat', 'guests', 'முன்பதிவு'],
  },
  {
    category: 'hours_location',
    keywords: ['hours', 'open', 'timing', 'close', 'location', 'address', 'directions', 'where', 'நேரம்', 'முகவரி'],
  },
  {
    category: 'menu_specials',
    keywords: ['menu', 'special', 'specials', 'dish', 'biryani', 'price', 'today', 'coffee', 'மெனு', 'சிறப்பு'],
  },
  {
    category: 'takeaway_delivery',
    keywords: ['takeaway', 'pickup', 'parcel', 'delivery', 'order', 'ready', 'பார்சல்'],
  },
  {
    category: 'catering',
    keywords: ['catering', 'event', 'party', 'wedding', 'bulk', 'function', 'விழா'],
  },
  {
    category: 'support',
    keywords: ['feedback', 'complaint', 'help', 'issue', 'support', 'refund', 'wait'],
  },
];

export function classifyWhatsappInquiryTopic(
  body: string,
  rules: WhatsappAutoReplyRecord[] = []
): { category: string; topic: string } {
  const normalized = String(body || '').trim().toLowerCase();
  if (!normalized) {
    return { category: 'general', topic: TOPIC_DISPLAY_LABELS.general };
  }

  // First try matching configured rules (active or paused) by priority
  const sortedRules = [...rules].sort((a, b) => a.priority - b.priority || a.id - b.id);
  for (const rule of sortedRules) {
    if (rule.matchType === 'fallback') continue;
    const kws = (rule.keywords || []).map((k) => k.trim().toLowerCase()).filter(Boolean);
    if (kws.some((k) => normalized.includes(k))) {
      return {
        category: rule.category,
        topic: TOPIC_DISPLAY_LABELS[rule.category] || rule.title || 'Custom Rules',
      };
    }
  }

  // Fallback to standard hospitality inquiry topic taxonomy
  for (const bucket of TOPIC_KEYWORD_FALLBACKS) {
    if (bucket.keywords.some((k) => normalized.includes(k))) {
      return {
        category: bucket.category,
        topic: TOPIC_DISPLAY_LABELS[bucket.category],
      };
    }
  }

  return { category: 'general', topic: TOPIC_DISPLAY_LABELS.general };
}

export function buildWhatsappAutoReplyAnalytics(params: {
  restaurantId: number;
  engineEnabled: boolean;
  rules: WhatsappAutoReplyRecord[];
  messages: WhatsappMessageRecord[];
  triggerAuditLogs: Array<{
    id: string | number;
    entityId?: string;
    metadata?: Record<string, any>;
    createdAt: string;
  }>;
  days?: number;
  nowMs?: number;
}): WhatsappAutoReplyAnalytics {
  const nowMs = params.nowMs ?? Date.now();
  const windowDays = Math.max(7, Math.min(30, Math.round(params.days || 14)));
  const cleanMessages = params.messages.filter((m) => {
    const wamid = String(m?.wamid || '');
    return !(
      m?.deliveryMode === 'simulated_inbound' ||
      m?.customerName === 'Automated Probe' ||
      wamid.startsWith('wamid.probe_') ||
      wamid.startsWith('wamid.sim_')
    );
  });

  // 1. Triggers per rule
  const triggersPerRule = [...params.rules]
    .map((r) => ({
      ruleId: Number(r.id),
      ruleTitle: String(r.title || `Rule #${r.id}`),
      category: r.category,
      categoryLabel: TOPIC_DISPLAY_LABELS[r.category] || r.category,
      triggerCount: Math.max(0, Number(r.triggerCount || 0)),
      active: Boolean(r.active),
      lastTriggeredAt: r.lastTriggeredAt || null,
    }))
    .sort((a, b) => b.triggerCount - a.triggerCount || a.ruleId - b.ruleId);

  const ruleCountSum = triggersPerRule.reduce((acc, r) => acc + r.triggerCount, 0);

  // 2. Build recent trigger events from audit logs first, then supplement from auto-reply messages
  const ruleMap = new Map<number, WhatsappAutoReplyRecord>();
  for (const r of params.rules) ruleMap.set(Number(r.id), r);

  const triggerEvents: WhatsappAutoReplyTriggerEvent[] = [];
  const loggedMsgIds = new Set<string>();

  for (const log of params.triggerAuditLogs) {
    const meta = (log.metadata || {}) as Record<string, any>;
    const rId = meta.ruleId !== undefined ? Number(meta.ruleId) : Number(log.entityId || 0);
    const matchedRule = Number.isFinite(rId) && rId > 0 ? ruleMap.get(rId) : undefined;
    const wamid = meta.wamid ? String(meta.wamid) : '';
    if (wamid) loggedMsgIds.add(wamid);
    triggerEvents.push({
      id: `audit-${log.id}`,
      ruleId: Number.isFinite(rId) && rId > 0 ? rId : null,
      ruleTitle: String(meta.ruleTitle || matchedRule?.title || 'Automated Response'),
      category: (meta.category || matchedRule?.category || 'custom') as WhatsappAutoReplyCategory,
      customerPhone: String(meta.customerPhone || ''),
      customerName: String(meta.customerName || 'Guest'),
      deliveryMode: String(meta.deliveryMode || 'inbox_sandbox'),
      timestamp: String(log.createdAt || new Date(nowMs).toISOString()),
    });
  }

  // Supplement from outbound wamid.auto_* messages if not already captured in audit logs
  const autoMessages = cleanMessages.filter(
    (m) => m.direction === 'outbound' && String(m.wamid || '').startsWith('wamid.auto_')
  );
  for (const msg of autoMessages) {
    if (msg.wamid && loggedMsgIds.has(msg.wamid)) continue;
    // Try finding preceding inbound message from same phone to infer rule title
    const msgTime = new Date(msg.createdAt).getTime();
    const precedingInbound = cleanMessages
      .filter(
        (inMsg) =>
          inMsg.direction === 'inbound' &&
          inMsg.customerPhone === msg.customerPhone &&
          new Date(inMsg.createdAt).getTime() <= msgTime
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
    const inferredTopic = precedingInbound
      ? classifyWhatsappInquiryTopic(precedingInbound.body, params.rules)
      : { category: 'custom', topic: 'Automated Reply' };
    const matchedRule = params.rules.find((r) => r.category === inferredTopic.category);
    triggerEvents.push({
      id: `msg-${msg.id}`,
      ruleId: matchedRule ? Number(matchedRule.id) : null,
      ruleTitle: matchedRule?.title || inferredTopic.topic,
      category: (matchedRule?.category || inferredTopic.category || 'custom') as WhatsappAutoReplyCategory,
      customerPhone: msg.customerPhone,
      customerName: msg.customerName,
      deliveryMode: msg.deliveryMode,
      timestamp: msg.createdAt,
    });
  }

  triggerEvents.sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  // 3. Common conversation topics (inbound messages + triggered counts)
  const topicBuckets = new Map<
    string,
    { category: string; topic: string; inboundCount: number; triggeredCount: number }
  >();
  const ensureTopicBucket = (category: string, topic: string) => {
    const existing = topicBuckets.get(category);
    if (existing) return existing;
    const created = { category, topic, inboundCount: 0, triggeredCount: 0 };
    topicBuckets.set(category, created);
    return created;
  };

  const inboundMessages = cleanMessages.filter((m) => m.direction === 'inbound');
  for (const inMsg of inboundMessages) {
    const { category, topic } = classifyWhatsappInquiryTopic(inMsg.body, params.rules);
    ensureTopicBucket(category, topic).inboundCount += 1;
  }

  for (const rule of triggersPerRule) {
    if (rule.triggerCount > 0) {
      const b = ensureTopicBucket(
        rule.category,
        TOPIC_DISPLAY_LABELS[rule.category] || rule.categoryLabel
      );
      b.triggeredCount += rule.triggerCount;
    }
  }

  const commonTopics = Array.from(topicBuckets.values()).sort(
    (a, b) =>
      b.inboundCount + b.triggeredCount - (a.inboundCount + a.triggeredCount) ||
      b.triggeredCount - a.triggeredCount
  );

  // 4. Daily volume over time (last `windowDays` days ending today UTC)
  const dayMap = new Map<
    string,
    { date: string; label: string; triggeredCount: number; inboundCount: number }
  >();
  for (let i = windowDays - 1; i >= 0; i -= 1) {
    const d = new Date(nowMs - i * 86_400_000);
    const isoDate = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
    dayMap.set(isoDate, { date: isoDate, label, triggeredCount: 0, inboundCount: 0 });
  }

  for (const ev of triggerEvents) {
    const dayKey = String(ev.timestamp || '').slice(0, 10);
    const bucket = dayMap.get(dayKey);
    if (bucket) bucket.triggeredCount += 1;
  }
  for (const inMsg of inboundMessages) {
    const dayKey = String(inMsg.createdAt || '').slice(0, 10);
    const bucket = dayMap.get(dayKey);
    if (bucket) bucket.inboundCount += 1;
  }

  const dailyVolume = Array.from(dayMap.values());
  const totalTriggers = Math.max(ruleCountSum, triggerEvents.length);

  return {
    restaurantId: params.restaurantId,
    engineEnabled: params.engineEnabled,
    totalTriggers,
    activeRulesCount: params.rules.filter((r) => r.active).length,
    totalRulesCount: params.rules.length,
    inboundMessagesCount: inboundMessages.length,
    triggersPerRule,
    commonTopics,
    dailyVolume,
    recentTriggers: triggerEvents.slice(0, 5),
    generatedAt: new Date(nowMs).toISOString(),
  };
}

export type WhatsappSentimentLabel = 'positive' | 'neutral' | 'negative';

const WHATSAPP_NEGATIVE_SENTIMENT_RE =
  /(complain|worst|bad|cold food|stale|rude|refund|spoiled|hair|dirty|wrong order|missing item|overcharg|disgust|horrible|unacceptable|terrible|late delivery|delayed|cheat|mosam|kevalam|sari illa|pugar|மோசம்|தாமதம்|புகார்|சரி இல்ல)/i;
const WHATSAPP_POSITIVE_SENTIMENT_RE =
  /(feedback|review|delicious|amazing|tasty|loved|superb|awesome|good food|great|excellent|wonderful|thank you|thanks|nandri|super|arumai|nalla|நன்றி|சூப்பர்|அருமை|நல்லா|சுவை)/i;

export function classifyWhatsappMessageSentiment(
  body: string,
  existingSentiment?: string | null
): WhatsappSentimentLabel {
  const normalizedExisting = String(existingSentiment || '').trim().toLowerCase();
  if (
    normalizedExisting === 'positive' ||
    normalizedExisting === 'neutral' ||
    normalizedExisting === 'negative'
  ) {
    return normalizedExisting;
  }

  const text = String(body || '').trim();
  if (!text) return 'neutral';
  if (WHATSAPP_NEGATIVE_SENTIMENT_RE.test(text)) return 'negative';
  if (WHATSAPP_POSITIVE_SENTIMENT_RE.test(text)) return 'positive';
  return 'neutral';
}

export interface WhatsappInboxDailyMetricPoint {
  date: string;
  label: string;
  inboundCount: number;
  outboundCount: number;
  triggeredCount: number;
  totalVolume: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  sentimentScore: number | null;
  avgResponseMinutes: number | null;
  medianResponseMinutes: number | null;
  repliedCount: number;
  withinSlaCount: number;
}

export interface WhatsappResponseTimeBucket {
  id: string;
  label: string;
  count: number;
  sharePct: number;
}

export interface WhatsappInboxChartMetrics {
  restaurantId: number;
  windowDays: number;
  dailySeries: WhatsappInboxDailyMetricPoint[];
  volumeSummary: {
    totalVolume: number;
    totalInbound: number;
    totalOutbound: number;
    totalTriggered: number;
    avgDailyVolume: number;
    peakDay: {
      date: string;
      label: string;
      totalVolume: number;
      inboundCount: number;
      outboundCount: number;
    } | null;
  };
  sentimentSummary: {
    positiveCount: number;
    neutralCount: number;
    negativeCount: number;
    totalScored: number;
    positivePct: number | null;
    neutralPct: number | null;
    negativePct: number | null;
    avgSentimentScore: number | null;
  };
  responseTimeSummary: {
    avgMinutes: number | null;
    medianMinutes: number | null;
    fastestMinutes: number | null;
    p90Minutes: number | null;
    repliedCount: number;
    totalInboundInWindow: number;
    responseRatePct: number | null;
    slaWithin15mPct: number | null;
  };
  responseTimeBuckets: WhatsappResponseTimeBucket[];
  generatedAt: string;
}

function computePercentile(sortedValues: number[], percentile: number): number | null {
  if (sortedValues.length === 0) return null;
  const idx = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil((percentile / 100) * sortedValues.length) - 1)
  );
  return Math.round(sortedValues[idx] * 10) / 10;
}

function computeMedian(sortedValues: number[]): number | null {
  if (sortedValues.length === 0) return null;
  const mid = Math.floor(sortedValues.length / 2);
  const value =
    sortedValues.length % 2 === 0
      ? (sortedValues[mid - 1] + sortedValues[mid]) / 2
      : sortedValues[mid];
  return Math.round(value * 10) / 10;
}

/**
 * Computes daily message volume, sentiment trends, and response-time metrics
 * by composing the existing buildWhatsappAutoReplyAnalytics helper with
 * per-conversation reply latency pairing and bilingual sentiment scoring.
 */
export function buildWhatsappInboxChartMetrics(params: {
  restaurantId: number;
  messages: WhatsappMessageRecord[];
  rules?: WhatsappAutoReplyRecord[];
  triggerAuditLogs?: Array<{
    id: string | number;
    entityId?: string;
    metadata?: Record<string, any>;
    createdAt: string;
  }>;
  days?: number;
  nowMs?: number;
}): WhatsappInboxChartMetrics {
  const nowMs = params.nowMs ?? Date.now();
  const windowDays = Math.max(7, Math.min(30, Math.round(params.days || 14)));

  const cleanMessages = (params.messages || []).filter((m) => {
    const wamid = String(m?.wamid || '');
    return !(
      m?.deliveryMode === 'simulated_inbound' ||
      m?.customerName === 'Automated Probe' ||
      wamid.startsWith('wamid.probe_') ||
      wamid.startsWith('wamid.sim_')
    );
  });

  // Reuse the authoritative daily volume and trigger buckets from buildWhatsappAutoReplyAnalytics
  const baseAnalytics = buildWhatsappAutoReplyAnalytics({
    restaurantId: params.restaurantId,
    engineEnabled: true,
    rules: params.rules || [],
    messages: cleanMessages,
    triggerAuditLogs: params.triggerAuditLogs || [],
    days: windowDays,
    nowMs,
  });

  interface MutableDayBucket {
    date: string;
    label: string;
    inboundCount: number;
    outboundCount: number;
    triggeredCount: number;
    positiveCount: number;
    neutralCount: number;
    negativeCount: number;
    responseMinutes: number[];
  }

  const dayMap = new Map<string, MutableDayBucket>();
  for (const day of baseAnalytics.dailyVolume) {
    dayMap.set(day.date, {
      date: day.date,
      label: day.label,
      inboundCount: day.inboundCount,
      outboundCount: 0,
      triggeredCount: day.triggeredCount,
      positiveCount: 0,
      neutralCount: 0,
      negativeCount: 0,
      responseMinutes: [],
    });
  }

  // Group all clean messages by normalized customer phone to compute true first-reply latencies
  const byPhone = new Map<string, WhatsappMessageRecord[]>();
  for (const msg of cleanMessages) {
    const dayKey = String(msg.createdAt || '').slice(0, 10);
    const bucket = dayMap.get(dayKey);

    if (msg.direction === 'outbound' && bucket) {
      bucket.outboundCount += 1;
    }

    if (msg.direction === 'inbound' && bucket) {
      const sentiment = classifyWhatsappMessageSentiment(
        msg.body,
        msg.aiSuggestion?.sentiment || null
      );
      if (sentiment === 'positive') bucket.positiveCount += 1;
      else if (sentiment === 'negative') bucket.negativeCount += 1;
      else bucket.neutralCount += 1;
    }

    const phone = normalizePhoneDigits(msg.customerPhone);
    if (phone.length >= 6) {
      const list = byPhone.get(phone) || [];
      list.push(msg);
      byPhone.set(phone, list);
    }
  }

  const allResponseMinutes: number[] = [];
  for (const thread of byPhone.values()) {
    thread.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

    for (let i = 0; i < thread.length; i += 1) {
      const msg = thread[i];
      if (msg.direction !== 'inbound') continue;

      const dayKey = String(msg.createdAt || '').slice(0, 10);
      const bucket = dayMap.get(dayKey);
      if (!bucket) continue;

      const inMs = Date.parse(msg.createdAt);
      if (!Number.isFinite(inMs)) continue;

      // Find earliest outbound response in this customer thread within the 24-hour service window
      let replyMs: number | null = null;
      for (let j = i + 1; j < thread.length; j += 1) {
        const candidate = thread[j];
        if (candidate.direction === 'inbound') {
          // Next customer message starts a new turn unless already replied
          continue;
        }
        const outMs = Date.parse(candidate.createdAt);
        if (Number.isFinite(outMs) && outMs >= inMs && outMs - inMs <= WHATSAPP_SERVICE_WINDOW_MS) {
          replyMs = outMs;
          break;
        }
      }

      // Fallback to msg.repliedAt if no explicit outbound record exists
      if (replyMs === null && msg.repliedAt) {
        const repMs = Date.parse(msg.repliedAt);
        if (Number.isFinite(repMs) && repMs >= inMs && repMs - inMs <= WHATSAPP_SERVICE_WINDOW_MS) {
          replyMs = repMs;
        }
      }

      if (replyMs !== null) {
        const diffMin = Math.max(0.1, Math.round(((replyMs - inMs) / 60_000) * 10) / 10);
        bucket.responseMinutes.push(diffMin);
        allResponseMinutes.push(diffMin);
      }
    }
  }

  const dailySeries: WhatsappInboxDailyMetricPoint[] = [];
  let totalInbound = 0;
  let totalOutbound = 0;
  let totalTriggered = 0;
  let positiveTotal = 0;
  let neutralTotal = 0;
  let negativeTotal = 0;

  for (const bucket of dayMap.values()) {
    const totalVolume = bucket.inboundCount + bucket.outboundCount;
    totalInbound += bucket.inboundCount;
    totalOutbound += bucket.outboundCount;
    totalTriggered += bucket.triggeredCount;
    positiveTotal += bucket.positiveCount;
    neutralTotal += bucket.neutralCount;
    negativeTotal += bucket.negativeCount;

    const scoredDay = bucket.positiveCount + bucket.neutralCount + bucket.negativeCount;
    const sentimentScore =
      scoredDay > 0
        ? Math.round(
            ((bucket.positiveCount * 100 + bucket.neutralCount * 50) / scoredDay)
          )
        : null;

    const sortedResp = [...bucket.responseMinutes].sort((a, b) => a - b);
    const avgResponseMinutes =
      sortedResp.length > 0
        ? Math.round(
            (sortedResp.reduce((sum, v) => sum + v, 0) / sortedResp.length) * 10
          ) / 10
        : null;
    const medianResponseMinutes = computeMedian(sortedResp);
    const withinSlaCount = sortedResp.filter((m) => m <= 15).length;

    dailySeries.push({
      date: bucket.date,
      label: bucket.label,
      inboundCount: bucket.inboundCount,
      outboundCount: bucket.outboundCount,
      triggeredCount: bucket.triggeredCount,
      totalVolume,
      positiveCount: bucket.positiveCount,
      neutralCount: bucket.neutralCount,
      negativeCount: bucket.negativeCount,
      sentimentScore,
      avgResponseMinutes,
      medianResponseMinutes,
      repliedCount: sortedResp.length,
      withinSlaCount,
    });
  }

  const totalVolume = totalInbound + totalOutbound;
  const peakCandidate = dailySeries.reduce<WhatsappInboxDailyMetricPoint | null>((best, cur) => {
    if (!best || cur.totalVolume > best.totalVolume) return cur;
    return best;
  }, null);
  const peakDay =
    peakCandidate && peakCandidate.totalVolume > 0
      ? {
          date: peakCandidate.date,
          label: peakCandidate.label,
          totalVolume: peakCandidate.totalVolume,
          inboundCount: peakCandidate.inboundCount,
          outboundCount: peakCandidate.outboundCount,
        }
      : null;

  const totalScored = positiveTotal + neutralTotal + negativeTotal;
  const avgSentimentScore =
    totalScored > 0
      ? Math.round((positiveTotal * 100 + neutralTotal * 50) / totalScored)
      : null;

  const sortedAllResp = [...allResponseMinutes].sort((a, b) => a - b);
  const avgMinutes =
    sortedAllResp.length > 0
      ? Math.round(
          (sortedAllResp.reduce((sum, v) => sum + v, 0) / sortedAllResp.length) * 10
        ) / 10
      : null;
  const medianMinutes = computeMedian(sortedAllResp);
  const fastestMinutes = sortedAllResp.length > 0 ? sortedAllResp[0] : null;
  const p90Minutes = computePercentile(sortedAllResp, 90);
  const slaWithin15mCount = sortedAllResp.filter((m) => m <= 15).length;

  const bucketDefs: Array<{ id: string; label: string; test: (m: number) => boolean }> = [
    { id: 'under_2m', label: '< 2m', test: (m) => m < 2 },
    { id: '2_to_5m', label: '2–5m', test: (m) => m >= 2 && m < 5 },
    { id: '5_to_15m', label: '5–15m', test: (m) => m >= 5 && m <= 15 },
    { id: '15_to_60m', label: '15–60m', test: (m) => m > 15 && m <= 60 },
    { id: 'over_60m', label: '> 60m', test: (m) => m > 60 },
  ];
  const responseTimeBuckets: WhatsappResponseTimeBucket[] = bucketDefs.map((b) => {
    const count = sortedAllResp.filter(b.test).length;
    return {
      id: b.id,
      label: b.label,
      count,
      sharePct: sortedAllResp.length > 0 ? Math.round((count / sortedAllResp.length) * 100) : 0,
    };
  });

  return {
    restaurantId: params.restaurantId,
    windowDays,
    dailySeries,
    volumeSummary: {
      totalVolume,
      totalInbound,
      totalOutbound,
      totalTriggered,
      avgDailyVolume: Math.round((totalVolume / windowDays) * 10) / 10,
      peakDay,
    },
    sentimentSummary: {
      positiveCount: positiveTotal,
      neutralCount: neutralTotal,
      negativeCount: negativeTotal,
      totalScored,
      positivePct: totalScored > 0 ? Math.round((positiveTotal / totalScored) * 100) : null,
      neutralPct: totalScored > 0 ? Math.round((neutralTotal / totalScored) * 100) : null,
      negativePct: totalScored > 0 ? Math.round((negativeTotal / totalScored) * 100) : null,
      avgSentimentScore,
    },
    responseTimeSummary: {
      avgMinutes,
      medianMinutes,
      fastestMinutes,
      p90Minutes,
      repliedCount: sortedAllResp.length,
      totalInboundInWindow: totalInbound,
      responseRatePct:
        totalInbound > 0 ? Math.min(100, Math.round((sortedAllResp.length / totalInbound) * 100)) : null,
      slaWithin15mPct:
        sortedAllResp.length > 0
          ? Math.round((slaWithin15mCount / sortedAllResp.length) * 100)
          : null,
    },
    responseTimeBuckets,
    generatedAt: new Date(nowMs).toISOString(),
  };
}


