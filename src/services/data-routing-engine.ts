import crypto from 'node:crypto';
import { RETAINED_CANONICAL_EVENTS, RETAINED_ROUTING_EVENTS, isRetainedRoutingEvent } from './retained-ecosystem-scope.ts';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { executeAIRouterJson, shouldUseAIRouterForText } from './airouter-provider.ts';
import {
  loadRegistryStore,
  PERMANENT_ECOSYSTEM_APPS,
  recordTransferTelemetry,
  resolveAppKeyFromIdentifier,
  type EcosystemAppKey,
} from './ecosystem-registry.ts';
import { signAppRequest } from '../lib/pos-handshake.ts';
import {
  DEFAULT_WHATSAPP_API_VERSION,
  DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
  normalizePhoneDigits,
  resolveEffectiveWhatsappPhoneNumberId,
  resolveWhatsappGraphApiVersion,
  verifyMetaWebhookSignature,
} from '../lib/whatsapp.ts';

// ============================================================================
// 1. Unified Canonical 13-Event Standard + Legacy Alias Compatibility Matrix
// ============================================================================

export const CANONICAL_ECOSYSTEM_EVENTS = [
  'order.requested',
  'order.accepted',
  'order.rejected',
  'order.status.updated',
  'catalogue.updated',
  'inventory.availability.updated',
  'customer.feedback.received',
  'campaign.publish.requested',
  'payment.confirmed',
  'receipt.requested',
  'recipe.published',
  'sop.updated',
  'pos.analysis.updated',
] as const;

export type CanonicalEcosystemEventType = (typeof CANONICAL_ECOSYSTEM_EVENTS)[number];

export const LEGACY_TO_CANONICAL_EVENT_MAP: Record<string, CanonicalEcosystemEventType> = {
  'order.created': 'order.requested',
  'order.cancelled': 'order.rejected',
  'order.completed': 'order.status.updated',
  'menu.updated': 'catalogue.updated',
  'price.updated': 'catalogue.updated',
  'stock.updated': 'inventory.availability.updated',
  'review.received': 'customer.feedback.received',
  'payment.completed': 'payment.confirmed',
  'recipe.updated': 'recipe.published',
  'shift.closed': 'pos.analysis.updated',
};

export const SUPPORTED_ROUTING_EVENT_TYPES = [
  ...CANONICAL_ECOSYSTEM_EVENTS,
  'payment.completed',
  'order.created',
  'order.completed',
  'order.cancelled',
  'menu.updated',
  'price.updated',
  'stock.updated',
  'recipe.updated',
  'customer.consent.updated',
  'reward.issued',
  'reward.redeemed',
  'shift.closed',
  'review.received',
] as const;

export type RoutingEventType = (typeof SUPPORTED_ROUTING_EVENT_TYPES)[number];

export function normalizeToCanonicalEventType(eventType: RoutingEventType | string): string {
  const trimmed = String(eventType || '').trim();
  return LEGACY_TO_CANONICAL_EVENT_MAP[trimmed] || trimmed;
}

export interface RoutingEventEnvelope<TPayload = Record<string, unknown>> {
  eventId: string;
  eventType: RoutingEventType;
  canonicalEventType?: string;
  originApp: EcosystemAppKey;
  destinationApp: EcosystemAppKey;
  outletId?: string;
  timestamp: string;
  schemaVersion: string;
  idempotencyKey: string;
  payload: TPayload;
}

/**
 * Strict Stateless Metadata Record — NEVER contains business payloads, invoices, recipes, or customer PII.
 */
export interface RoutingActivityMetadataRecord {
  eventId: string;
  idempotencyKey: string;
  eventType: RoutingEventType;
  canonicalEventType?: string;
  originApp: EcosystemAppKey;
  destinationApp: EcosystemAppKey;
  outletId?: string;
  schemaVersion: string;
  status:
    | 'acknowledged'
    | 'duplicate_blocked'
    | 'rejected_validation'
    | 'rejected_unauthorized'
    | 'failed_at_destination'
    | 'uncertain_provider_state';
  destinationAckId: string | null;
  providerMessageId: string | null;
  latencyMs: number;
  errorCode: string | null;
  sanitizedError: string | null;
  payloadRetained: false; // Invariant always false
  processedAt: string;
}

/**
 * Receipt Tracking Metadata — tracks API Submitted vs Delivery Status separately.
 * NEVER stores invoice line items, totals, or customer bill contents.
 */
export interface WhatsAppReceiptTrackingRecord {
  receiptRefId: string;
  orderOrInvoiceId: string;
  eventId: string;
  idempotencyKey: string;
  apiSubmitted: boolean;
  apiSubmittedAt: string | null;
  providerMessageId: string | null;
  deliveryStatus: 'pending' | 'sent' | 'delivered' | 'read' | 'failed' | 'uncertain_lock';
  deliveryUpdatedAt: string | null;
  posNotifiedOfStatus: boolean;
  sanitizedError: string | null;
  invoicePayloadRetained: false; // Invariant always false
}

const EVENT_AUTHORIZATION_RULES: Record<
  RoutingEventType,
  { allowedOrigins: EcosystemAppKey[]; allowedDestinations: EcosystemAppKey[] }
> = {
  // Canonical 13 ecosystem events
  'order.requested': { allowedOrigins: ['website', 'intelligence'], allowedDestinations: ['pos'] },
  'order.accepted': { allowedOrigins: ['pos'], allowedDestinations: ['website', 'intelligence'] },
  'order.rejected': { allowedOrigins: ['pos', 'website', 'intelligence'], allowedDestinations: ['pos', 'website', 'intelligence'] },
  'order.status.updated': { allowedOrigins: ['pos'], allowedDestinations: ['website', 'intelligence'] },
  'catalogue.updated': { allowedOrigins: ['pos'], allowedDestinations: ['website', 'intelligence'] },
  'inventory.availability.updated': { allowedOrigins: ['pos'], allowedDestinations: ['website', 'intelligence'] },
  'customer.feedback.received': { allowedOrigins: ['website', 'intelligence'], allowedDestinations: ['intelligence', 'website'] },
  'campaign.publish.requested': { allowedOrigins: ['intelligence'], allowedDestinations: ['website', 'pos'] },
  'payment.confirmed': { allowedOrigins: ['pos'], allowedDestinations: ['intelligence'] },
  'receipt.requested': { allowedOrigins: ['pos', 'intelligence'], allowedDestinations: ['intelligence', 'pos'] },
  'recipe.published': { allowedOrigins: ['sop'], allowedDestinations: ['pos', 'intelligence'] },
  'sop.updated': { allowedOrigins: ['sop'], allowedDestinations: ['pos', 'intelligence'] },
  'pos.analysis.updated': { allowedOrigins: ['pos'], allowedDestinations: ['intelligence'] },
  // Legacy alias compatibility rules (mapped deterministically to canonical events without duplicates)
  'payment.completed': { allowedOrigins: ['pos'], allowedDestinations: ['intelligence'] },
  'order.created': { allowedOrigins: ['website', 'intelligence'], allowedDestinations: ['pos'] },
  'order.completed': { allowedOrigins: ['pos'], allowedDestinations: ['website', 'intelligence'] },
  'order.cancelled': { allowedOrigins: ['pos', 'website', 'intelligence'], allowedDestinations: ['pos', 'website', 'intelligence'] },
  'menu.updated': { allowedOrigins: ['pos'], allowedDestinations: ['website', 'intelligence'] },
  'price.updated': { allowedOrigins: ['pos'], allowedDestinations: ['website', 'intelligence'] },
  'stock.updated': { allowedOrigins: ['pos'], allowedDestinations: ['website', 'intelligence'] },
  'recipe.updated': { allowedOrigins: ['sop'], allowedDestinations: ['pos', 'intelligence'] },
  'customer.consent.updated': { allowedOrigins: ['intelligence', 'website', 'pos'], allowedDestinations: ['pos', 'website', 'intelligence'] },
  'reward.issued': { allowedOrigins: ['intelligence'], allowedDestinations: ['pos', 'website'] },
  'reward.redeemed': { allowedOrigins: ['pos', 'website', 'intelligence'], allowedDestinations: ['intelligence', 'pos', 'website'] },
  'shift.closed': { allowedOrigins: ['pos'], allowedDestinations: ['intelligence'] },
  'review.received': { allowedOrigins: ['intelligence', 'website'], allowedDestinations: ['intelligence', 'website'] },
};

// Fields strictly stripped when pushing POS catalog updates to public Website
const INTERNAL_POS_SENSITIVE_KEYS = new Set([
  'ingredients',
  'bom',
  'recipe',
  'recipeId',
  'costPrice',
  'unitCost',
  'foodCost',
  'foodCostPercent',
  'targetFoodCostPercent',
  'wastagePercent',
  'packagingCost',
  'profitMargin',
  'marginPercent',
  'purchaseCost',
  'supplierCost',
  'prepStepsEn',
  'prepStepsTa',
  'cookingStepsEn',
  'cookingStepsTa',
  'ccpNotesEn',
  'ccpNotesTa',
  'internalNotes',
  'purchaseLots',
  'fifoLayers',
]);

// ============================================================================
// 2. Redaction, Rate Limiter, & Metadata-Only Durable Deduplication Store
// ============================================================================

export function redactRoutingError(input: string): string {
  return String(input || '')
    .replace(/Bearer\s+[A-Za-z0-9._\-]{12,}/gi, 'Bearer [REDACTED]')
    .replace(/EA[A-Za-z0-9]{18,}/g, '[REDACTED_META_TOKEN]')
    .replace(/AIza[0-9A-Za-z\-_]{18,}/g, '[REDACTED_API_KEY]')
    .replace(/\b\+?\d[\d\s\-]{8,14}\d\b/g, '[REDACTED_PHONE]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]')
    .slice(0, 300);
}

interface RoutingMetadataPersistence {
  version: 2;
  seenIdempotencyKeys: Record<string, { eventId: string; status: string; processedAt: string; providerMessageId: string | null }>;
  seenEventIds: Record<string, string>;
  activity: RoutingActivityMetadataRecord[];
  receipts: Record<string, WhatsAppReceiptTrackingRecord>;
  uncertainReceiptLocks: Record<string, { lockedAt: string; reason: string }>;
}

const DEFAULT_ROUTING_META_PATH = path.resolve(process.cwd(), '.data', 'routing-metadata-only.json');
let activeRoutingMetaPath = DEFAULT_ROUTING_META_PATH;
let metaCache: RoutingMetadataPersistence | null = null;

// Per-origin sliding-window rate limiter (120 events/minute per app)
const appRateBuckets = new Map<string, number[]>();
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_PER_MIN = 240;

export function setRoutingMetadataPathForTest(customPath: string | null): void {
  activeRoutingMetaPath = customPath || DEFAULT_ROUTING_META_PATH;
  metaCache = null;
  appRateBuckets.clear();
}

export function resetRoutingMetadataForTest(): void {
  metaCache = {
    version: 2,
    seenIdempotencyKeys: {},
    seenEventIds: {},
    activity: [],
    receipts: {},
    uncertainReceiptLocks: {},
  };
  appRateBuckets.clear();
  saveRoutingMeta(metaCache);
}

function loadRoutingMeta(): RoutingMetadataPersistence {
  if (metaCache) return metaCache;
  try {
    if (fs.existsSync(activeRoutingMetaPath)) {
      const parsed = JSON.parse(fs.readFileSync(activeRoutingMetaPath, 'utf8'));
      if (parsed && parsed.version === 2) {
        metaCache = {
          version: 2,
          seenIdempotencyKeys: parsed.seenIdempotencyKeys || {},
          seenEventIds: parsed.seenEventIds || {},
          activity: Array.isArray(parsed.activity) ? parsed.activity : [],
          receipts: parsed.receipts || {},
          uncertainReceiptLocks: parsed.uncertainReceiptLocks || {},
        };
        return metaCache;
      }
    }
  } catch {
    // Re-initialize cleanly
  }
  metaCache = {
    version: 2,
    seenIdempotencyKeys: {},
    seenEventIds: {},
    activity: [],
    receipts: {},
    uncertainReceiptLocks: {},
  };
  return metaCache;
}

function saveRoutingMeta(store: RoutingMetadataPersistence): void {
  metaCache = store;
  // Cap retained metadata logs strictly (never holds payloads)
  if (store.activity.length > 300) {
    store.activity = store.activity.slice(0, 300);
  }
  try {
    const dir = path.dirname(activeRoutingMetaPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(activeRoutingMetaPath, JSON.stringify(store, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal in read-only filesystems
  }
}

function checkOriginRateLimit(originApp: EcosystemAppKey): boolean {
  const now = Date.now();
  const bucket = (appRateBuckets.get(originApp) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (bucket.length >= RATE_LIMIT_MAX_PER_MIN) {
    appRateBuckets.set(originApp, bucket);
    return false;
  }
  bucket.push(now);
  appRateBuckets.set(originApp, bucket);
  return true;
}

// ============================================================================
// 3. Pluggable Transports (Real HTTPS / Meta Cloud API + Safe Test Doubles)
// ============================================================================

export type DestinationDeliveryTransport = (params: {
  destinationApp: EcosystemAppKey;
  url: string;
  envelope: RoutingEventEnvelope;
  headers: Record<string, string>;
  timeoutMs: number;
}) => Promise<{ ok: boolean; statusCode: number; ackId: string | null; error?: string }>;

export type WhatsAppCloudDispatchTransport = (params: {
  toPhone: string;
  kind: 'receipt_template' | 'receipt_text' | 'order_confirmation';
  templateName?: string;
  languageCode?: string;
  parameters?: string[];
  textBody?: string;
  timeoutMs: number;
}) => Promise<{
  ok: boolean;
  uncertain?: boolean;
  httpStatus: number | null;
  providerMessageId: string | null;
  error?: string;
}>;

let customDestinationTransport: DestinationDeliveryTransport | null = null;
let customWhatsAppTransport: WhatsAppCloudDispatchTransport | null = null;

export function __setRoutingDestinationTransportForTest(fn: DestinationDeliveryTransport | null): void {
  customDestinationTransport = fn;
}

export function __setWhatsAppDispatchTransportForTest(fn: WhatsAppCloudDispatchTransport | null): void {
  customWhatsAppTransport = fn;
}

async function defaultDestinationHttpsTransport(params: {
  destinationApp: EcosystemAppKey;
  url: string;
  envelope: RoutingEventEnvelope;
  headers: Record<string, string>;
  timeoutMs: number;
}): Promise<{ ok: boolean; statusCode: number; ackId: string | null; error?: string }> {
  const maxAttempts = 3; // Initial attempt + 2 automatic retries for Cloud Run scale-to-zero cold starts
  const backoffDelaysMs = [750, 1800];
  let parsedPath = '/api/v1/routing/events';
  try {
    parsedPath = new URL(params.url).pathname || '/api/v1/routing/events';
  } catch {
    // Keep canonical fallback path
  }

  let lastResult: { ok: boolean; statusCode: number; ackId: string | null; error?: string } = {
    ok: false,
    statusCode: 503,
    ackId: null,
    error: 'Destination endpoint unreachable.',
  };

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const attemptHeaders =
      attempt === 0
        ? params.headers
        : (signAppRequest({
            originApp: 'intelligence',
            method: 'POST',
            path: parsedPath,
            body: params.envelope,
          }) as unknown as Record<string, string>);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs);
    try {
      const res = await fetch(params.url, {
        method: 'POST',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...attemptHeaders,
        },
        body: JSON.stringify(params.envelope),
      });

      const redirectLocation = String(res.headers.get('location') || '');
      if (
        res.status >= 300 &&
        res.status < 400 &&
        /__cookie_check\.html|accounts\.google\.com|\/login/i.test(redirectLocation)
      ) {
        return {
          ok: false,
          statusCode: 502,
          ackId: null,
          error: `Destination redirected to browser cookie authentication (${redirectLocation}). Deploy destination to a public Cloud Run endpoint without preview cookie gating.`,
        };
      }

      const text = await res.text().catch(() => '');
      let parsed: any = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = null;
      }

      if (res.ok) {
        return {
          ok: true,
          statusCode: res.status,
          ackId: String(parsed?.ackId || parsed?.eventId || `ack_${params.destinationApp}_${Date.now()}`),
        };
      }

      lastResult = {
        ok: false,
        statusCode: res.status,
        ackId: null,
        error: redactRoutingError(parsed?.error || parsed?.message || `HTTP ${res.status}`),
      };

      const isTransientColdStart = res.status === 502 || res.status === 503 || res.status === 504 || res.status === 429;
      if (!isTransientColdStart || attempt === maxAttempts - 1) {
        return lastResult;
      }
    } catch (err: any) {
      lastResult = {
        ok: false,
        statusCode: err?.name === 'AbortError' ? 504 : 503,
        ackId: null,
        error: redactRoutingError(err?.message || 'Destination endpoint unreachable.'),
      };
      if (attempt === maxAttempts - 1) {
        return lastResult;
      }
    } finally {
      clearTimeout(timer);
    }

    await new Promise((resolve) => setTimeout(resolve, backoffDelaysMs[attempt] ?? 1500));
  }

  return lastResult;
}

async function defaultWhatsAppCloudTransport(params: {
  toPhone: string;
  kind: 'receipt_template' | 'receipt_text' | 'order_confirmation';
  templateName?: string;
  languageCode?: string;
  parameters?: string[];
  textBody?: string;
  timeoutMs: number;
}): Promise<{
  ok: boolean;
  uncertain?: boolean;
  httpStatus: number | null;
  providerMessageId: string | null;
  error?: string;
}> {
  const accessToken = String(process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const phoneNumberId = resolveEffectiveWhatsappPhoneNumberId(undefined, process.env.WHATSAPP_PHONE_NUMBER_ID);
  const apiVersion = resolveWhatsappGraphApiVersion(process.env);

  if (!accessToken) {
    return {
      ok: false,
      httpStatus: 503,
      providerMessageId: null,
      error: 'WHATSAPP_ACCESS_TOKEN is not configured on the server.',
    };
  }

  const endpoint = `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`;
  const body =
    params.kind === 'receipt_template' && params.templateName
      ? {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: params.toPhone,
          type: 'template',
          template: {
            name: params.templateName,
            language: { code: params.languageCode || 'en' },
            components:
              params.parameters && params.parameters.length > 0
                ? [
                    {
                      type: 'body',
                      parameters: params.parameters.map((text) => ({ type: 'text', text: String(text).slice(0, 200) })),
                    },
                  ]
                : [],
          },
        }
      : {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: params.toPhone,
          type: 'text',
          text: {
            preview_url: false,
            body: String(params.textBody || '').slice(0, 4096),
          },
        };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        httpStatus: res.status,
        providerMessageId: null,
        error: redactRoutingError(data?.error?.message || `Meta WhatsApp Cloud API HTTP ${res.status}`),
      };
    }
    const providerMessageId = String(data?.messages?.[0]?.id || '').trim() || null;
    if (!providerMessageId) {
      return {
        ok: false,
        uncertain: true,
        httpStatus: res.status,
        providerMessageId: null,
        error: 'Meta WhatsApp API returned HTTP 200 without provider message ID; locking against duplicate resend.',
      };
    }
    return {
      ok: true,
      httpStatus: res.status,
      providerMessageId,
    };
  } catch (err: any) {
    const isTimeoutOrAbort = err?.name === 'AbortError' || /timeout|aborted|socket hang up/i.test(String(err?.message || ''));
    return {
      ok: false,
      uncertain: isTimeoutOrAbort,
      httpStatus: isTimeoutOrAbort ? 504 : 503,
      providerMessageId: null,
      error: redactRoutingError(err?.message || 'WhatsApp Cloud API network error.'),
    };
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// 4. Sanitization & Payload Transformations (Strictly In-Memory)
// ============================================================================

/**
 * Strips all internal POS recipe, BOM, ingredient costing, and margin fields before
 * routing catalog updates to the public Website storefront.
 */
export function sanitizePublicCatalogPayloadForWebsite(
  payload: Record<string, unknown>
): Record<string, unknown> {
  const cleanRecord = (obj: unknown): unknown => {
    if (Array.isArray(obj)) return obj.map(cleanRecord);
    if (obj && typeof obj === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
        if (INTERNAL_POS_SENSITIVE_KEYS.has(k)) continue;
        out[k] = cleanRecord(v);
      }
      return out;
    }
    return obj;
  };
  return cleanRecord(payload) as Record<string, unknown>;
}

// ============================================================================
// 5. Envelope Validation & Stateless Immediate Automatic Routing Engine
// ============================================================================

export function validateRoutingEnvelope(
  raw: unknown,
  authenticatedOrigin?: EcosystemAppKey
):
  | { valid: true; envelope: RoutingEventEnvelope }
  | { valid: false; statusCode: 400 | 403; errorCode: string; reason: string } {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, statusCode: 400, errorCode: 'INVALID_ENVELOPE', reason: 'Event envelope must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  const eventId = String(obj.eventId || '').trim();
  const eventType = String(obj.eventType || '').trim() as RoutingEventType;
  const originApp = resolveAppKeyFromIdentifier(String(obj.originApp || obj.source || ''));
  const destinationApp = resolveAppKeyFromIdentifier(String(obj.destinationApp || obj.destination || ''));
  const outletId = String(obj.outletId || obj.outlet || 'paanagam-valayapatty').trim().slice(0, 80);
  const timestamp = String(obj.timestamp || '').trim();
  const schemaVersion = String(obj.schemaVersion || '').trim();
  const idempotencyKey = String(obj.idempotencyKey || '').trim();
  const payload = obj.payload;

  if (!eventId || eventId.length > 128) {
    return { valid: false, statusCode: 400, errorCode: 'MISSING_EVENT_ID', reason: 'Valid eventId is required.' };
  }
  if (!SUPPORTED_ROUTING_EVENT_TYPES.includes(eventType)) {
    return {
      valid: false,
      statusCode: 400,
      errorCode: 'UNSUPPORTED_EVENT_TYPE',
      reason: `Unsupported eventType "${eventType}".`,
    };
  }
  if (!originApp || !destinationApp) {
    return {
      valid: false,
      statusCode: 400,
      errorCode: 'INVALID_APP_IDENTITY',
      reason: 'Valid originApp/source and destinationApp/destination (intelligence, pos, website, sop) are required.',
    };
  }
  if (authenticatedOrigin && authenticatedOrigin !== originApp) {
    return {
      valid: false,
      statusCode: 403,
      errorCode: 'ORIGIN_SPOOF_BLOCKED',
      reason: `Authenticated origin "${authenticatedOrigin}" does not match envelope originApp "${originApp}".`,
    };
  }
  const tsMs = Date.parse(timestamp);
  if (!timestamp || Number.isNaN(tsMs) || Math.abs(Date.now() - tsMs) > 15 * 60 * 1000) {
    return {
      valid: false,
      statusCode: 400,
      errorCode: 'INVALID_TIMESTAMP',
      reason: 'Valid ISO timestamp within ±15 minutes is required.',
    };
  }
  if (!schemaVersion || schemaVersion.length > 32) {
    return { valid: false, statusCode: 400, errorCode: 'MISSING_SCHEMA_VERSION', reason: 'schemaVersion is required.' };
  }
  if (!idempotencyKey || idempotencyKey.length < 6 || idempotencyKey.length > 160) {
    return { valid: false, statusCode: 400, errorCode: 'MISSING_IDEMPOTENCY_KEY', reason: 'Valid idempotencyKey (6–160 chars) is required.' };
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, statusCode: 400, errorCode: 'INVALID_PAYLOAD', reason: 'Event payload must be a JSON object.' };
  }

  const rule = EVENT_AUTHORIZATION_RULES[eventType];
  if (!rule.allowedOrigins.includes(originApp) || !rule.allowedDestinations.includes(destinationApp)) {
    return {
      valid: false,
      statusCode: 403,
      errorCode: 'UNAUTHORIZED_ROUTE',
      reason: `Event "${eventType}" is not authorized from "${originApp}" to "${destinationApp}".`,
    };
  }

  const canonicalEventType = normalizeToCanonicalEventType(eventType);

  return {
    valid: true,
    envelope: {
      eventId,
      eventType,
      canonicalEventType,
      originApp,
      destinationApp,
      outletId,
      timestamp,
      schemaVersion,
      idempotencyKey,
      payload: payload as Record<string, unknown>,
    },
  };
}

export interface RouteEventResult {
  ok: boolean;
  statusCode: number;
  duplicate: boolean;
  eventId: string;
  eventType: RoutingEventType | string;
  canonicalEventType?: string;
  originApp: EcosystemAppKey | null;
  destinationApp: EcosystemAppKey | null;
  outletId?: string;
  destinationAckId: string | null;
  providerMessageId: string | null;
  receiptTracking?: WhatsAppReceiptTrackingRecord | null;
  errorCode?: string | null;
  error?: string | null;
  payloadRetained: false;
  retryAtOriginRequired: boolean;
}

/**
 * Executes immediate, stateless automatic routing for all 17 ecosystem event types.
 * Zero approval screens, zero manual Sync/Send buttons, zero scheduled outbox delays,
 * and ZERO business payload storage inside Paanagam Intelligence.
 */
export async function routeEcosystemEvent(params: {
  rawEnvelope: unknown;
  authenticatedOrigin?: EcosystemAppKey;
  timeoutMs?: number;
  retainedOnly?: boolean;
}): Promise<RouteEventResult> {
  const startedAt = Date.now();
  const timeoutMs = Math.max(1500, Math.min(25_000, params.timeoutMs ?? 8000));
  const validation = validateRoutingEnvelope(params.rawEnvelope, params.authenticatedOrigin);

  if (!validation.valid) {
    return {
      ok: false,
      statusCode: validation.statusCode,
      duplicate: false,
      eventId: String((params.rawEnvelope as any)?.eventId || 'unknown'),
      eventType: String((params.rawEnvelope as any)?.eventType || 'unknown'),
      originApp: params.authenticatedOrigin || null,
      destinationApp: null,
      destinationAckId: null,
      providerMessageId: null,
      errorCode: validation.errorCode,
      error: validation.reason,
      payloadRetained: false,
      retryAtOriginRequired: false,
    };
  }

  const envelope = validation.envelope;
  if (params.retainedOnly && !isRetainedRoutingEvent(envelope.eventType)) {
    return {
      ok: false, statusCode: 410, duplicate: false,
      eventId: envelope.eventId, eventType: envelope.eventType,
      originApp: envelope.originApp, destinationApp: envelope.destinationApp,
      destinationAckId: null, providerMessageId: null,
      errorCode: 'RETIRED_OPERATIONAL_EVENT',
      error: 'Event is outside PBOS Intelligence & Growth. Use the authoritative application.',
      payloadRetained: false, retryAtOriginRequired: false,
    };
  }
  if (!checkOriginRateLimit(envelope.originApp)) {
    return {
      ok: false,
      statusCode: 429,
      duplicate: false,
      eventId: envelope.eventId,
      eventType: envelope.eventType,
      originApp: envelope.originApp,
      destinationApp: envelope.destinationApp,
      destinationAckId: null,
      providerMessageId: null,
      errorCode: 'RATE_LIMIT_EXCEEDED',
      error: `Rate limit exceeded for origin "${envelope.originApp}".`,
      payloadRetained: false,
      retryAtOriginRequired: true,
    };
  }

  const meta = loadRoutingMeta();
  const canonicalType = envelope.canonicalEventType || normalizeToCanonicalEventType(envelope.eventType);
  // Canonical deduplication key ensures legacy alias + canonical event with the same idempotencyKey NEVER double-fire
  const dedupeKey = `${envelope.originApp}:${canonicalType}:${envelope.idempotencyKey}`;
  const prior = meta.seenIdempotencyKeys[dedupeKey];
  if (prior || meta.seenEventIds[envelope.eventId]) {
    const duplicateMeta: RoutingActivityMetadataRecord = {
      eventId: envelope.eventId,
      idempotencyKey: envelope.idempotencyKey,
      eventType: envelope.eventType,
      canonicalEventType: canonicalType,
      originApp: envelope.originApp,
      destinationApp: envelope.destinationApp,
      outletId: envelope.outletId,
      schemaVersion: envelope.schemaVersion,
      status: 'duplicate_blocked',
      destinationAckId: prior?.eventId || envelope.eventId,
      providerMessageId: prior?.providerMessageId || null,
      latencyMs: Date.now() - startedAt,
      errorCode: 'DUPLICATE_EVENT',
      sanitizedError: null,
      payloadRetained: false,
      processedAt: new Date().toISOString(),
    };
    meta.activity.unshift(duplicateMeta);
    saveRoutingMeta(meta);
    return {
      ok: true,
      statusCode: 200,
      duplicate: true,
      eventId: envelope.eventId,
      eventType: envelope.eventType,
      canonicalEventType: canonicalType,
      originApp: envelope.originApp,
      destinationApp: envelope.destinationApp,
      outletId: envelope.outletId,
      destinationAckId: prior?.eventId || envelope.eventId,
      providerMessageId: prior?.providerMessageId || null,
      errorCode: null,
      error: null,
      payloadRetained: false,
      retryAtOriginRequired: false,
    };
  }

  // SPECIALIZED IMMEDIATE HANDLER 1: Automatic WhatsApp Receipt on POS Payment Confirmation
  if (
    (canonicalType === 'payment.confirmed' || canonicalType === 'receipt.requested') &&
    envelope.destinationApp === 'intelligence'
  ) {
    return handleAutomaticWhatsAppReceipt({ envelope, startedAt, timeoutMs });
  }

  // SPECIALIZED IMMEDIATE HANDLER 2: Forward immediately to Destination App (POS, Website, or SOP)
  let outboundPayload: Record<string, unknown> = envelope.payload;
  if (
    envelope.destinationApp === 'website' &&
    (canonicalType === 'catalogue.updated' || canonicalType === 'inventory.availability.updated')
  ) {
    outboundPayload = sanitizePublicCatalogPayloadForWebsite(envelope.payload);
  }

  const outboundEnvelope: RoutingEventEnvelope = {
    ...envelope,
    canonicalEventType: canonicalType,
    payload: outboundPayload,
  };

  // If destination is Intelligence itself (e.g. pos.analysis.updated, shift.closed, customer.feedback.received, reward.redeemed, customer.consent.updated)
  if (envelope.destinationApp === 'intelligence') {
    const ackId = `ack_intel_${crypto.randomBytes(6).toString('hex')}`;
    const processedAt = new Date().toISOString();
    meta.seenIdempotencyKeys[dedupeKey] = {
      eventId: envelope.eventId,
      status: 'acknowledged',
      processedAt,
      providerMessageId: null,
    };
    meta.seenEventIds[envelope.eventId] = processedAt;
    meta.activity.unshift({
      eventId: envelope.eventId,
      idempotencyKey: envelope.idempotencyKey,
      eventType: envelope.eventType,
      canonicalEventType: canonicalType,
      originApp: envelope.originApp,
      destinationApp: envelope.destinationApp,
      outletId: envelope.outletId,
      schemaVersion: envelope.schemaVersion,
      status: 'acknowledged',
      destinationAckId: ackId,
      providerMessageId: null,
      latencyMs: Date.now() - startedAt,
      errorCode: null,
      sanitizedError: null,
      payloadRetained: false,
      processedAt,
    });
    saveRoutingMeta(meta);
    recordTransferTelemetry({ appKey: envelope.originApp, success: true });
    return {
      ok: true,
      statusCode: 200,
      duplicate: false,
      eventId: envelope.eventId,
      eventType: envelope.eventType,
      canonicalEventType: canonicalType,
      originApp: envelope.originApp,
      destinationApp: envelope.destinationApp,
      outletId: envelope.outletId,
      destinationAckId: ackId,
      providerMessageId: null,
      payloadRetained: false,
      retryAtOriginRequired: false,
    };
  }

  // Forward to remote destination app immediately via signed HTTPS
  const registry = loadRegistryStore();
  const destRecord = registry.apps[envelope.destinationApp];
  const targetUrl =
    destRecord?.webhookUrl ||
    (destRecord?.deploymentUrl ? `${destRecord.deploymentUrl.replace(/\/+$/, '')}/api/v1/routing/events` : '');

  if (!targetUrl && !customDestinationTransport) {
    const errMsg = `Destination "${PERMANENT_ECOSYSTEM_APPS[envelope.destinationApp].displayName}" has no registered HTTPS endpoint URL. Origin must retain and retry.`;
    recordTransferTelemetry({ appKey: envelope.destinationApp, success: false, errorMessage: errMsg });
    meta.activity.unshift({
      eventId: envelope.eventId,
      idempotencyKey: envelope.idempotencyKey,
      eventType: envelope.eventType,
      originApp: envelope.originApp,
      destinationApp: envelope.destinationApp,
      schemaVersion: envelope.schemaVersion,
      status: 'failed_at_destination',
      destinationAckId: null,
      providerMessageId: null,
      latencyMs: Date.now() - startedAt,
      errorCode: 'DESTINATION_ENDPOINT_MISSING',
      sanitizedError: redactRoutingError(errMsg),
      payloadRetained: false,
      processedAt: new Date().toISOString(),
    });
    saveRoutingMeta(meta);
    return {
      ok: false,
      statusCode: 503,
      duplicate: false,
      eventId: envelope.eventId,
      eventType: envelope.eventType,
      originApp: envelope.originApp,
      destinationApp: envelope.destinationApp,
      destinationAckId: null,
      providerMessageId: null,
      errorCode: 'DESTINATION_ENDPOINT_MISSING',
      error: errMsg,
      payloadRetained: false,
      retryAtOriginRequired: true,
    };
  }

  const effectiveUrl = targetUrl || `https://${envelope.destinationApp}.paanagam.internal/api/v1/routing/events`;
  const signedHeaders = signAppRequest({
    originApp: 'intelligence',
    method: 'POST',
    path: '/api/v1/routing/events',
    body: outboundEnvelope,
  });

  const transport = customDestinationTransport || defaultDestinationHttpsTransport;
  const delivery = await transport({
    destinationApp: envelope.destinationApp,
    url: effectiveUrl,
    envelope: outboundEnvelope,
    headers: signedHeaders as unknown as Record<string, string>,
    timeoutMs,
  });

  const processedAt = new Date().toISOString();
  if (!delivery.ok) {
    const sanitized = redactRoutingError(delivery.error || `Destination returned HTTP ${delivery.statusCode}`);
    recordTransferTelemetry({ appKey: envelope.destinationApp, success: false, errorMessage: sanitized });
    meta.activity.unshift({
      eventId: envelope.eventId,
      idempotencyKey: envelope.idempotencyKey,
      eventType: envelope.eventType,
      originApp: envelope.originApp,
      destinationApp: envelope.destinationApp,
      schemaVersion: envelope.schemaVersion,
      status: 'failed_at_destination',
      destinationAckId: null,
      providerMessageId: null,
      latencyMs: Date.now() - startedAt,
      errorCode: 'DESTINATION_DELIVERY_FAILED',
      sanitizedError: sanitized,
      payloadRetained: false,
      processedAt,
    });
    saveRoutingMeta(meta);
    return {
      ok: false,
      statusCode: delivery.statusCode >= 400 ? delivery.statusCode : 502,
      duplicate: false,
      eventId: envelope.eventId,
      eventType: envelope.eventType,
      originApp: envelope.originApp,
      destinationApp: envelope.destinationApp,
      destinationAckId: null,
      providerMessageId: null,
      errorCode: 'DESTINATION_DELIVERY_FAILED',
      error: sanitized,
      payloadRetained: false,
      retryAtOriginRequired: true,
    };
  }

  // Destination durably accepted — mark idempotency key (metadata only, zero payload!)
  meta.seenIdempotencyKeys[dedupeKey] = {
    eventId: envelope.eventId,
    status: 'acknowledged',
    processedAt,
    providerMessageId: null,
  };
  meta.seenEventIds[envelope.eventId] = processedAt;
  meta.activity.unshift({
    eventId: envelope.eventId,
    idempotencyKey: envelope.idempotencyKey,
    eventType: envelope.eventType,
    canonicalEventType: canonicalType,
    originApp: envelope.originApp,
    destinationApp: envelope.destinationApp,
    outletId: envelope.outletId,
    schemaVersion: envelope.schemaVersion,
    status: 'acknowledged',
    destinationAckId: delivery.ackId,
    providerMessageId: null,
    latencyMs: Date.now() - startedAt,
    errorCode: null,
    sanitizedError: null,
    payloadRetained: false,
    processedAt,
  });
  saveRoutingMeta(meta);
  recordTransferTelemetry({ appKey: envelope.originApp, success: true });
  recordTransferTelemetry({ appKey: envelope.destinationApp, success: true });

  return {
    ok: true,
    statusCode: 200,
    duplicate: false,
    eventId: envelope.eventId,
    eventType: envelope.eventType,
    canonicalEventType: canonicalType,
    originApp: envelope.originApp,
    destinationApp: envelope.destinationApp,
    outletId: envelope.outletId,
    destinationAckId: delivery.ackId,
    providerMessageId: null,
    payloadRetained: false,
    retryAtOriginRequired: false,
  };
}

// ============================================================================
// 6. Automatic WhatsApp Payment Receipts (Immediate, Zero Approval, Zero Payload Retention)
// ============================================================================

async function handleAutomaticWhatsAppReceipt(params: {
  envelope: RoutingEventEnvelope;
  startedAt: number;
  timeoutMs: number;
}): Promise<RouteEventResult> {
  const { envelope, startedAt, timeoutMs } = params;
  const meta = loadRoutingMeta();
  const payload = envelope.payload as Record<string, any>;
  const orderOrInvoiceId = String(payload.invoiceNumber || payload.orderId || payload.receiptId || '').trim();
  const paymentStatus = String(payload.paymentStatus || '').trim().toLowerCase();
  const customerPhone = normalizePhoneDigits(payload.customerPhone || payload.toPhone || '');
  const hasConsent = payload.whatsappConsent !== false && payload.doNotContact !== true;
  const serviceWindowOpen = Boolean(payload.serviceWindowOpen);
  const approvedTemplateName = String(payload.approvedTemplateName || process.env.WHATSAPP_RECEIPT_TEMPLATE || 'paanagam_payment_receipt').trim();

  // Rule 1: NEVER send a receipt for failed, unpaid, pending, or cancelled payments
  if (paymentStatus !== 'succeeded' && paymentStatus !== 'paid' && paymentStatus !== 'confirmed') {
    const errMsg = `Receipt blocked: paymentStatus "${paymentStatus || 'missing'}" is not succeeded/paid.`;
    meta.activity.unshift({
      eventId: envelope.eventId,
      idempotencyKey: envelope.idempotencyKey,
      eventType: envelope.eventType,
      originApp: envelope.originApp,
      destinationApp: envelope.destinationApp,
      schemaVersion: envelope.schemaVersion,
      status: 'rejected_validation',
      destinationAckId: null,
      providerMessageId: null,
      latencyMs: Date.now() - startedAt,
      errorCode: 'PAYMENT_NOT_CONFIRMED',
      sanitizedError: errMsg,
      payloadRetained: false,
      processedAt: new Date().toISOString(),
    });
    saveRoutingMeta(meta);
    return {
      ok: false,
      statusCode: 422,
      duplicate: false,
      eventId: envelope.eventId,
      eventType: envelope.eventType,
      originApp: envelope.originApp,
      destinationApp: envelope.destinationApp,
      destinationAckId: null,
      providerMessageId: null,
      errorCode: 'PAYMENT_NOT_CONFIRMED',
      error: errMsg,
      payloadRetained: false,
      retryAtOriginRequired: false,
    };
  }

  if (!orderOrInvoiceId || customerPhone.length < 10) {
    return {
      ok: false,
      statusCode: 400,
      duplicate: false,
      eventId: envelope.eventId,
      eventType: envelope.eventType,
      originApp: envelope.originApp,
      destinationApp: envelope.destinationApp,
      destinationAckId: null,
      providerMessageId: null,
      errorCode: 'INVALID_RECEIPT_FIELDS',
      error: 'Valid invoiceNumber/orderId and customerPhone are required for WhatsApp receipt dispatch.',
      payloadRetained: false,
      retryAtOriginRequired: false,
    };
  }

  if (!hasConsent) {
    return {
      ok: false,
      statusCode: 403,
      duplicate: false,
      eventId: envelope.eventId,
      eventType: envelope.eventType,
      originApp: envelope.originApp,
      destinationApp: envelope.destinationApp,
      destinationAckId: null,
      providerMessageId: null,
      errorCode: 'CUSTOMER_CONSENT_REQUIRED',
      error: 'Customer has not opted in to WhatsApp receipts or is marked Do-Not-Contact.',
      payloadRetained: false,
      retryAtOriginRequired: false,
    };
  }

  // Rule 2: Prevent duplicate receipt dispatch if prior attempt had uncertain provider outcome
  const receiptLockKey = `receipt:${orderOrInvoiceId}`;
  if (meta.uncertainReceiptLocks[receiptLockKey]) {
    return {
      ok: false,
      statusCode: 409,
      duplicate: true,
      eventId: envelope.eventId,
      eventType: envelope.eventType,
      originApp: envelope.originApp,
      destinationApp: envelope.destinationApp,
      destinationAckId: null,
      providerMessageId: null,
      errorCode: 'UNCERTAIN_RECEIPT_LOCKED',
      error: 'Prior receipt attempt timed out with uncertain Meta API outcome; duplicate resend safely blocked pending webhook reconciliation.',
      payloadRetained: false,
      retryAtOriginRequired: false,
    };
  }

  // Format concise bilingual receipt strictly in memory (NEVER persisted to disk or Firestore)
  const customerName = String(payload.customerName || 'Valued Guest').trim().slice(0, 80);
  const amountInr = Number(payload.totalAmountInr ?? payload.amountInr ?? 0);
  const paymentMethod = String(payload.paymentMethod || 'UPI/Cash').trim().slice(0, 40);
  const receiptText = [
    `Paanagam Café (பானகம்) — Payment Receipt`,
    `Receipt: ${orderOrInvoiceId}`,
    `Guest: ${customerName}`,
    `Paid: ₹${Number.isFinite(amountInr) ? amountInr.toFixed(2) : '0.00'} (${paymentMethod})`,
    `Thank you / நன்றி! 3/15 Trichy Road, Valayapatty.`,
  ].join('\n');

  const transport = customWhatsAppTransport || defaultWhatsAppCloudTransport;
  const dispatch = await transport({
    toPhone: customerPhone,
    kind: serviceWindowOpen ? 'receipt_text' : 'receipt_template',
    templateName: serviceWindowOpen ? undefined : approvedTemplateName,
    languageCode: String(payload.languageCode || 'en'),
    parameters: [customerName, orderOrInvoiceId, `₹${Number.isFinite(amountInr) ? amountInr.toFixed(2) : '0.00'}`, paymentMethod],
    textBody: receiptText,
    timeoutMs,
  });

  const nowIso = new Date().toISOString();
  const canonicalType = envelope.canonicalEventType || normalizeToCanonicalEventType(envelope.eventType);
  const dedupeKey = `${envelope.originApp}:${canonicalType}:${envelope.idempotencyKey}`;

  if (!dispatch.ok) {
    if (dispatch.uncertain) {
      meta.uncertainReceiptLocks[receiptLockKey] = {
        lockedAt: nowIso,
        reason: redactRoutingError(dispatch.error || 'Uncertain provider timeout'),
      };
    }
    const tracking: WhatsAppReceiptTrackingRecord = {
      receiptRefId: `rcpt_${crypto.randomBytes(6).toString('hex')}`,
      orderOrInvoiceId,
      eventId: envelope.eventId,
      idempotencyKey: envelope.idempotencyKey,
      apiSubmitted: false,
      apiSubmittedAt: null,
      providerMessageId: null,
      deliveryStatus: dispatch.uncertain ? 'uncertain_lock' : 'failed',
      deliveryUpdatedAt: nowIso,
      posNotifiedOfStatus: false,
      sanitizedError: redactRoutingError(dispatch.error || 'WhatsApp dispatch failed'),
      invoicePayloadRetained: false,
    };
    meta.receipts[tracking.receiptRefId] = tracking;
    meta.activity.unshift({
      eventId: envelope.eventId,
      idempotencyKey: envelope.idempotencyKey,
      eventType: envelope.eventType,
      originApp: envelope.originApp,
      destinationApp: envelope.destinationApp,
      schemaVersion: envelope.schemaVersion,
      status: dispatch.uncertain ? 'uncertain_provider_state' : 'failed_at_destination',
      destinationAckId: null,
      providerMessageId: null,
      latencyMs: Date.now() - startedAt,
      errorCode: dispatch.uncertain ? 'UNCERTAIN_PROVIDER_RESPONSE' : 'WHATSAPP_SEND_FAILED',
      sanitizedError: tracking.sanitizedError,
      payloadRetained: false,
      processedAt: nowIso,
    });
    saveRoutingMeta(meta);
    return {
      ok: false,
      statusCode: dispatch.httpStatus || 502,
      duplicate: false,
      eventId: envelope.eventId,
      eventType: envelope.eventType,
      originApp: envelope.originApp,
      destinationApp: envelope.destinationApp,
      destinationAckId: null,
      providerMessageId: null,
      receiptTracking: tracking,
      errorCode: dispatch.uncertain ? 'UNCERTAIN_PROVIDER_RESPONSE' : 'WHATSAPP_SEND_FAILED',
      error: tracking.sanitizedError,
      payloadRetained: false,
      retryAtOriginRequired: !dispatch.uncertain,
    };
  }

  // Success: API Submitted is true, Delivery Status starts at 'pending' until Meta webhook confirms sent/delivered/read
  const tracking: WhatsAppReceiptTrackingRecord = {
    receiptRefId: `rcpt_${crypto.randomBytes(6).toString('hex')}`,
    orderOrInvoiceId,
    eventId: envelope.eventId,
    idempotencyKey: envelope.idempotencyKey,
    apiSubmitted: true,
    apiSubmittedAt: nowIso,
    providerMessageId: dispatch.providerMessageId,
    deliveryStatus: 'pending',
    deliveryUpdatedAt: null,
    posNotifiedOfStatus: false,
    sanitizedError: null,
    invoicePayloadRetained: false,
  };
  meta.receipts[dispatch.providerMessageId || tracking.receiptRefId] = tracking;
  meta.seenIdempotencyKeys[dedupeKey] = {
    eventId: envelope.eventId,
    status: 'acknowledged',
    processedAt: nowIso,
    providerMessageId: dispatch.providerMessageId,
  };
  meta.seenEventIds[envelope.eventId] = nowIso;
  meta.activity.unshift({
    eventId: envelope.eventId,
    idempotencyKey: envelope.idempotencyKey,
    eventType: envelope.eventType,
    originApp: envelope.originApp,
    destinationApp: envelope.destinationApp,
    schemaVersion: envelope.schemaVersion,
    status: 'acknowledged',
    destinationAckId: tracking.receiptRefId,
    providerMessageId: dispatch.providerMessageId,
    latencyMs: Date.now() - startedAt,
    errorCode: null,
    sanitizedError: null,
    payloadRetained: false,
    processedAt: nowIso,
  });
  saveRoutingMeta(meta);
  recordTransferTelemetry({ appKey: 'pos', success: true });

  return {
    ok: true,
    statusCode: 200,
    duplicate: false,
    eventId: envelope.eventId,
    eventType: envelope.eventType,
    originApp: envelope.originApp,
    destinationApp: envelope.destinationApp,
    destinationAckId: tracking.receiptRefId,
    providerMessageId: dispatch.providerMessageId,
    receiptTracking: tracking,
    payloadRetained: false,
    retryAtOriginRequired: false,
  };
}

/**
 * Updates receipt Delivery Status independently of API Submitted upon Meta WhatsApp webhook delivery
 * and automatically notifies POS of the receipt delivery outcome.
 */
export async function applyWhatsAppReceiptWebhookStatus(params: {
  providerMessageId: string;
  deliveryStatus: 'sent' | 'delivered' | 'read' | 'failed';
  errorMessage?: string | null;
}): Promise<{ updated: boolean; tracking: WhatsAppReceiptTrackingRecord | null; posNotified: boolean }> {
  const meta = loadRoutingMeta();
  const tracking = meta.receipts[params.providerMessageId] || null;
  if (!tracking) {
    return { updated: false, tracking: null, posNotified: false };
  }
  const nowIso = new Date().toISOString();
  tracking.deliveryStatus = params.deliveryStatus;
  tracking.deliveryUpdatedAt = nowIso;
  if (params.errorMessage) {
    tracking.sanitizedError = redactRoutingError(params.errorMessage);
  }
  saveRoutingMeta(meta);

  // Route delivery status notification back to POS automatically (if POS endpoint or test transport exists)
  let posNotified = false;
  const registry = loadRegistryStore();
  if (customDestinationTransport || registry.apps.pos?.webhookUrl || registry.apps.pos?.deploymentUrl) {
    const statusEvent: RoutingEventEnvelope = {
      eventId: `evt_rcpt_status_${crypto.randomBytes(6).toString('hex')}`,
      eventType: 'receipt.requested',
      originApp: 'intelligence',
      destinationApp: 'pos',
      timestamp: nowIso,
      schemaVersion: '2.0',
      idempotencyKey: `rcpt-status:${params.providerMessageId}:${params.deliveryStatus}`,
      payload: {
        orderOrInvoiceId: tracking.orderOrInvoiceId,
        providerMessageId: params.providerMessageId,
        apiSubmitted: tracking.apiSubmitted,
        deliveryStatus: params.deliveryStatus,
        updatedAt: nowIso,
      },
    };
    const res = await routeEcosystemEvent({ rawEnvelope: statusEvent, authenticatedOrigin: 'intelligence' });
    posNotified = res.ok;
    tracking.posNotifiedOfStatus = posNotified;
    saveRoutingMeta(meta);
  }

  return { updated: true, tracking, posNotified };
}

// ============================================================================
// 7. Bilingual Tamil + English WhatsApp Classification & Validated Ordering
// ============================================================================

export type WhatsAppRoutedCategory =
  | 'food_order'
  | 'menu_availability_enquiry'
  | 'customer_info_enquiry'
  | 'internal_operational_enquiry'
  | 'complaint'
  | 'receipt_request'
  | 'loyalty_enquiry';

export interface AuthoritativeMenuItemSnapshot {
  sku: string;
  name: string;
  tamilName?: string;
  priceInr: number;
  inStock: boolean;
  stockQty?: number;
}

export interface WhatsAppOrderRoutingOutcome {
  category: WhatsAppRoutedCategory;
  targetApp: EcosystemAppKey | 'customer_service' | 'loyalty';
  detectedLanguage: 'ta' | 'en' | 'bilingual';
  confidence: number;
  requiresCustomerConfirmation: boolean;
  orderPlacedInPos: boolean;
  posAckId: string | null;
  confirmationMessageId: string | null;
  validatedItems: Array<{
    sku: string;
    name: string;
    quantity: number;
    unitPriceInr: number;
    lineTotalInr: number;
  }>;
  unavailableItems: string[];
  deterministicTotalInr: number;
  replyText: string;
  webhookSafeToAcknowledge: boolean;
  sensitiveDataBlocked?: boolean;
}

const SENSITIVE_INTERNAL_QUERY_RE =
  /(secret recipe|exact recipe|ingredient ratio|bom|batch yield|food cost|profit margin|net profit|daily revenue|total sales|salary|salaries|employee phone|staff salary|payroll|bank account|supplier rate|purchase cost|செய்முறை|லாபம்|சம்பளம்|வருமானம்)/i;

function deterministicClassifyWhatsAppText(text: string): {
  category: WhatsAppRoutedCategory;
  detectedLanguage: 'ta' | 'en' | 'bilingual';
} {
  const hasTamil = /[\u0B80-\u0BFF]/.test(text);
  const hasLatin = /[A-Za-z]/.test(text);
  const detectedLanguage: 'ta' | 'en' | 'bilingual' =
    hasTamil && hasLatin ? 'bilingual' : hasTamil ? 'ta' : 'en';
  const lower = text.toLowerCase();

  if (/(?:\breceipt\b|\bbill\b|\binvoice\b|ரசீது|(?:^|\s)பில்(?:\s|$|[.,?!]))/i.test(text)) {
    return { category: 'receipt_request', detectedLanguage };
  }
  if (/(complaint|bad|spoiled|cold|rude|refund|delay|புகார்|சரியில்லை|மிக மோசம்)/i.test(text)) {
    return { category: 'complaint', detectedLanguage };
  }
  if (/(sop|recipe|bom|batch yield|ccp|ingredient ratio|profit margin|daily revenue|salary|payroll|செய்முறை|பயிற்சி|லாபம்|சம்பளம்)/i.test(text)) {
    return { category: 'internal_operational_enquiry', detectedLanguage };
  }
  if (/(loyalty|points|reward|rewards|vip|offer|coupon|cashback|புள்ளிகள்|வெகுமதி|சலுகை)/i.test(text)) {
    return { category: 'loyalty_enquiry', detectedLanguage };
  }
  if (/(order|need|want|send|parcel|takeaway|confirm|வேணும்|வேண்டும்|ஆர்டர்|பார்சல்|கொடுங்க|உறுதி)/i.test(text)) {
    return { category: 'food_order', detectedLanguage };
  }
  if (/(menu|price|rate|available|stock|இருக்கா|விலை|மெனு|என்ன இருக்கு)/i.test(text)) {
    return { category: 'menu_availability_enquiry', detectedLanguage };
  }
  if (/(address|location|timing|open|hours|phone|directions|முகவரி|நேரம்|எங்கே|வழி)/i.test(lower)) {
    return { category: 'customer_info_enquiry', detectedLanguage };
  }
  return { category: 'customer_info_enquiry', detectedLanguage };
}

function matchMenuItemsDeterministically(
  text: string,
  catalog: AuthoritativeMenuItemSnapshot[]
): {
  matched: Array<{ item: AuthoritativeMenuItemSnapshot; quantity: number }>;
  unavailable: string[];
} {
  const lower = text.toLowerCase();
  const matched: Array<{ item: AuthoritativeMenuItemSnapshot; quantity: number }> = [];
  const unavailable: string[] = [];

  for (const item of catalog) {
    const enKey = item.name.toLowerCase();
    const taKey = (item.tamilName || '').trim();
    const aliases = [enKey, ...enKey.split(/\s+/).filter((w) => w.length >= 4)];
    if (taKey) aliases.push(taKey.toLowerCase());

    const isMatch =
      lower.includes(enKey) ||
      (taKey && text.includes(taKey)) ||
      aliases.some((a) => a.length >= 5 && lower.includes(a));

    if (!isMatch) continue;

    // Extract quantity immediately before or after item mention (default 1, capped at 50)
    const qtyMatch =
      text.match(new RegExp(`(\\d{1,2})\\s*(?:x|nos?|cups?|plates?)?\\s*(?:${enKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|${(taKey || '___').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'i')) ||
      text.match(/\b(\d{1,2})\b/);
    const quantity = Math.max(1, Math.min(50, qtyMatch ? Number(qtyMatch[1]) : 1));

    if (!item.inStock || (typeof item.stockQty === 'number' && item.stockQty < quantity)) {
      unavailable.push(item.name);
    } else {
      matched.push({ item, quantity });
    }
  }

  return { matched, unavailable };
}

/**
 * Classifies incoming Tamil/English WhatsApp message using Gemini (`gemini-4-hydrogen`,
 * `User-Agent: aistudio-build`) with deterministic verification of menu items, quantities,
 * INR prices, stock, and explicit customer confirmation before routing orders to POS.
 * AI NEVER invents prices, stock availability, or payment confirmations.
 */
export async function classifyAndRouteWhatsAppMessage(params: {
  messageId: string;
  customerPhone: string;
  customerName?: string | null;
  text: string;
  customerConfirmed?: boolean;
  isAuthorizedStaff?: boolean;
  authoritativeMenu: AuthoritativeMenuItemSnapshot[];
  rawWebhookBody?: string;
  metaSignatureHeader?: string | null;
  appSecret?: string;
  useGemini?: boolean;
}): Promise<WhatsAppOrderRoutingOutcome> {
  // Enforce Meta X-Hub-Signature-256 verification when raw webhook payload & secret are supplied
  if (params.rawWebhookBody !== undefined && params.appSecret) {
    const sigCheck = verifyMetaWebhookSignature({
      rawBody: params.rawWebhookBody,
      signatureHeader: params.metaSignatureHeader || undefined,
      appSecret: params.appSecret,
    });
    if (!sigCheck.valid) {
      throw new Error(`Meta X-Hub-Signature-256 verification failed: ${sigCheck.reason}`);
    }
  }

  const deterministic = deterministicClassifyWhatsAppText(params.text);
  let category: WhatsAppRoutedCategory = deterministic.category;
  let detectedLanguage = deterministic.detectedLanguage;
  let confidence = 0.85;

  // Phase 10 Hard Security Guard: Block unauthorized access to internal recipes, financial/profit data, or employee records
  const isSensitiveInternalAsk =
    SENSITIVE_INTERNAL_QUERY_RE.test(params.text) || category === 'internal_operational_enquiry';
  if (isSensitiveInternalAsk && params.isAuthorizedStaff === false) {
    return {
      category: 'internal_operational_enquiry',
      targetApp: 'sop',
      detectedLanguage,
      confidence: 0.99,
      requiresCustomerConfirmation: false,
      orderPlacedInPos: false,
      posAckId: null,
      confirmationMessageId: null,
      validatedItems: [],
      unavailableItems: [],
      deterministicTotalInr: 0,
      replyText:
        detectedLanguage === 'ta'
          ? 'மன்னிக்கவும், சமையல் செய்முறைகள், நிதி விவரங்கள் மற்றும் ஊழியர் தகவல்கள் அங்கீகரிக்கப்பட்ட பணியாளர்களுக்கு மட்டுமே.'
          : 'Sorry, internal recipes, financial details, and employee records are restricted to authorized Paanagam staff only. I can help you with our menu, orders, or café hours!',
      webhookSafeToAcknowledge: true,
      sensitiveDataBlocked: true,
    };
  }

  // Optional AI classification refinement (never overrides deterministic pricing/stock)
  const useAIRouter = shouldUseAIRouterForText();
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (params.useGemini !== false && (useAIRouter || apiKey)) {
    try {
      const classifyPrompt = `Classify this Paanagam Café WhatsApp message into exactly one JSON object {"category":"food_order"|"menu_availability_enquiry"|"customer_info_enquiry"|"internal_operational_enquiry"|"complaint"|"receipt_request"|"loyalty_enquiry","language":"ta"|"en"|"bilingual","confidence":0.0-1.0}. Message: ${params.text.slice(0, 600)}`;
      let parsed: any;
      if (useAIRouter) {
        const routerRes = await executeAIRouterJson<any>({
          systemPrompt: 'Return strictly valid JSON with keys: category, language, confidence.',
          userPrompt: classifyPrompt,
          temperature: 0.1,
          maxTokens: 200,
        });
        parsed = routerRes.parsed;
      } else {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        const res = await ai.models.generateContent({
          model: (process.env.GEMINI_MODEL || 'gemini-4-hydrogen').trim() || 'gemini-4-hydrogen',
          contents: classifyPrompt,
          config: { responseMimeType: 'application/json' },
        });
        parsed = JSON.parse(String(res.text || '{}'));
      }
      const validCategories: WhatsAppRoutedCategory[] = [
        'food_order',
        'menu_availability_enquiry',
        'customer_info_enquiry',
        'internal_operational_enquiry',
        'complaint',
        'receipt_request',
        'loyalty_enquiry',
      ];
      if (validCategories.includes(parsed.category)) {
        category = parsed.category;
        confidence = Math.max(0.5, Math.min(1, Number(parsed.confidence) || 0.88));
      }
      if (parsed.language === 'ta' || parsed.language === 'en' || parsed.language === 'bilingual') {
        detectedLanguage = parsed.language;
      }
    } catch {
      // Deterministic classifier remains authoritative fallback
    }
  }

  const targetAppMap: Record<WhatsAppRoutedCategory, EcosystemAppKey | 'customer_service' | 'loyalty'> = {
    food_order: 'pos',
    menu_availability_enquiry: 'pos',
    customer_info_enquiry: 'website',
    internal_operational_enquiry: 'sop',
    complaint: 'customer_service',
    receipt_request: 'pos',
    loyalty_enquiry: 'loyalty',
  };
  const targetApp = targetAppMap[category];

  // Handle food_order with deterministic price/stock validation & confirmation guard
  if (category === 'food_order') {
    const { matched, unavailable } = matchMenuItemsDeterministically(params.text, params.authoritativeMenu);
    const validatedItems = matched.map(({ item, quantity }) => ({
      sku: item.sku,
      name: item.name,
      quantity,
      unitPriceInr: item.priceInr,
      lineTotalInr: Number((item.priceInr * quantity).toFixed(2)),
    }));
    const deterministicTotalInr = Number(
      validatedItems.reduce((sum, i) => sum + i.lineTotalInr, 0).toFixed(2)
    );

    if (validatedItems.length === 0) {
      const replyText =
        detectedLanguage === 'ta'
          ? unavailable.length > 0
            ? `மன்னிக்கவும், ${unavailable.join(', ')} தற்போது கையிருப்பில் இல்லை.`
            : 'உங்கள் ஆர்டரை உறுதிப்படுத்த மெனு பெயர் மற்றும் எண்ணிக்கையை குறிப்பிடவும் (உதா: 2 Filter Coffee).'
          : unavailable.length > 0
            ? `Sorry, ${unavailable.join(', ')} is currently out of stock.`
            : 'Please share the exact menu items and quantities you would like to order (e.g., 2 Filter Coffee).';
      return {
        category,
        targetApp: 'pos',
        detectedLanguage,
        confidence,
        requiresCustomerConfirmation: true,
        orderPlacedInPos: false,
        posAckId: null,
        confirmationMessageId: null,
        validatedItems: [],
        unavailableItems: unavailable,
        deterministicTotalInr: 0,
        replyText,
        webhookSafeToAcknowledge: true,
      };
    }

    const explicitlyConfirmed =
      params.customerConfirmed === true || /(confirm|yes|ok proceed|உறுதி|சரி)/i.test(params.text);

    if (!explicitlyConfirmed) {
      const summary = validatedItems.map((i) => `${i.quantity}x ${i.name} (₹${i.lineTotalInr})`).join(', ');
      const replyText =
        detectedLanguage === 'ta'
          ? `உங்கள் ஆர்டர்: ${summary}. மொத்தம்: ₹${deterministicTotalInr}. உறுதிப்படுத்த "CONFIRM" என பதில் அனுப்பவும்.`
          : `Order preview: ${summary}. Verified total: ₹${deterministicTotalInr}. Reply "CONFIRM" to place your order with Paanagam POS.`;
      return {
        category,
        targetApp: 'pos',
        detectedLanguage,
        confidence,
        requiresCustomerConfirmation: true,
        orderPlacedInPos: false,
        posAckId: null,
        confirmationMessageId: null,
        validatedItems,
        unavailableItems: unavailable,
        deterministicTotalInr,
        replyText,
        webhookSafeToAcknowledge: true,
      };
    }

    // Confirmed order → immediately route order.created to POS and wait for durable POS acknowledgment
    const orderEnvelope: RoutingEventEnvelope = {
      eventId: `evt_wa_order_${crypto.randomBytes(6).toString('hex')}`,
      eventType: 'order.created',
      originApp: 'intelligence',
      destinationApp: 'pos',
      timestamp: new Date().toISOString(),
      schemaVersion: '2.0',
      idempotencyKey: `wa-order:${params.messageId}`,
      payload: {
        channel: 'whatsapp',
        customerPhone: normalizePhoneDigits(params.customerPhone),
        customerName: params.customerName || 'WhatsApp Guest',
        items: validatedItems,
        totalAmountInr: deterministicTotalInr,
        paymentStatus: 'unpaid', // AI NEVER invents payment confirmation
      },
    };

    const posRoute = await routeEcosystemEvent({
      rawEnvelope: orderEnvelope,
      authenticatedOrigin: 'intelligence',
    });

    if (!posRoute.ok) {
      return {
        category,
        targetApp: 'pos',
        detectedLanguage,
        confidence,
        requiresCustomerConfirmation: false,
        orderPlacedInPos: false,
        posAckId: null,
        confirmationMessageId: null,
        validatedItems,
        unavailableItems: unavailable,
        deterministicTotalInr,
        replyText:
          'We could not reach Paanagam POS right now. Your order has not been confirmed yet; please retry shortly.',
        // Rule: Acknowledge external webhook ONLY after authorized destination durably accepts
        webhookSafeToAcknowledge: false,
      };
    }

    const summary = validatedItems.map((i) => `${i.quantity}x ${i.name}`).join(', ');
    const confirmReply =
      detectedLanguage === 'ta'
        ? `பானகம் (Paanagam Café) ஆர்டர் உறுதி செய்யப்பட்டது (${posRoute.destinationAckId})! ${summary} · மொத்தம்: ₹${deterministicTotalInr}.`
        : `Paanagam Café order confirmed (${posRoute.destinationAckId})! ${summary} · Verified total: ₹${deterministicTotalInr}.`;

    const waTransport = customWhatsAppTransport || defaultWhatsAppCloudTransport;
    const confirmSend = await waTransport({
      toPhone: normalizePhoneDigits(params.customerPhone),
      kind: 'order_confirmation',
      textBody: confirmReply,
      timeoutMs: 6000,
    });

    return {
      category,
      targetApp: 'pos',
      detectedLanguage,
      confidence,
      requiresCustomerConfirmation: false,
      orderPlacedInPos: true,
      posAckId: posRoute.destinationAckId,
      confirmationMessageId: confirmSend.providerMessageId,
      validatedItems,
      unavailableItems: unavailable,
      deterministicTotalInr,
      replyText: confirmReply,
      webhookSafeToAcknowledge: true,
    };
  }

  // Non-order informational & escalation replies
  const replyByCategory: Record<Exclude<WhatsAppRoutedCategory, 'food_order'>, string> = {
    menu_availability_enquiry:
      detectedLanguage === 'ta'
        ? 'பானகம் மெனு மற்றும் தற்போதைய விலைகள் POS & இணையதளத்துடன் நேரடியாக இணைக்கப்பட்டுள்ளன (96degree.co.in/valayapatty-cafe).'
        : 'Live Paanagam Café menu and verified INR pricing are synced directly from POS at https://96degree.co.in/valayapatty-cafe.',
    customer_info_enquiry:
      detectedLanguage === 'ta'
        ? 'பானகம் (Paanagam Café): 3/15 திருச்சி சாலை, வளையபட்டி, நாமக்கல் 637020 · நேரம்: 05:00–20:00 · +91 7871797171.'
        : 'Paanagam Café: 3/15 Trichy Road, Valayapatty, Namakkal 637020 · Hours: 05:00–20:00 · Phone: +91 7871797171.',
    internal_operational_enquiry:
      'Internal operational/SOP query routed to Paanagam SOP for authorized staff handling.',
    complaint:
      detectedLanguage === 'ta'
        ? 'உங்கள் கருத்திற்கு நன்றி. எங்கள் மேலாளர் உடனடியாக உங்களைத் தொடர்பு கொள்வார்.'
        : 'Thank you for letting us know. Your concern has been escalated immediately to our café manager.',
    receipt_request:
      detectedLanguage === 'ta'
        ? 'உங்கள் ரசீது கோரிக்கை Paanagam POS-க்கு அனுப்பப்பட்டுள்ளது.'
        : 'Your receipt request has been routed to Paanagam POS for verified dispatch.',
    loyalty_enquiry:
      detectedLanguage === 'ta'
        ? 'உங்கள் பானகம் விசுவாசப் புள்ளிகள் மற்றும் தனிப்பயன் வெகுமதிகள் Paanagam Loyalty மூலம் சரிபார்க்கப்படுகின்றன.'
        : 'Your Paanagam loyalty points and personalized rewards are being checked through Paanagam Loyalty.',
  };

  return {
    category,
    targetApp,
    detectedLanguage,
    confidence,
    requiresCustomerConfirmation: false,
    orderPlacedInPos: false,
    posAckId: null,
    confirmationMessageId: null,
    validatedItems: [],
    unavailableItems: [],
    deterministicTotalInr: 0,
    replyText: replyByCategory[category],
    webhookSafeToAcknowledge: true,
  };
}

// ============================================================================
// 8. Metadata Inspection & Zero-Payload Verification Helpers
// ============================================================================

export function acknowledgeRoutedEvent(params: {
  authenticatedApp: EcosystemAppKey;
  eventId: string;
  idempotencyKey?: string;
  ackStatus: 'acknowledged' | 'failed' | 'rejected';
  destinationAckId?: string | null;
  errorMessage?: string | null;
  retainedOnly?: boolean;
}): {
  ok: boolean;
  statusCode: number;
  eventId: string;
  ackId: string;
  acknowledgedBy: EcosystemAppKey;
  ackStatus: 'acknowledged' | 'failed' | 'rejected';
  recordedAt: string;
  payloadRetained: false;
} {
  const meta = loadRoutingMeta();
  const nowIso = new Date().toISOString();
  const eventId = String(params.eventId || '').trim();
  const ackId = String(params.destinationAckId || '').trim() || `ack_${params.authenticatedApp}_${crypto.randomBytes(6).toString('hex')}`;
  const sanitizedErr = params.errorMessage ? redactRoutingError(params.errorMessage) : null;

  const existing = meta.activity.find((a) => a.eventId === eventId);
  if (params.retainedOnly && (!existing || !isRetainedRoutingEvent(existing.eventType) ||
      existing.destinationApp !== params.authenticatedApp ||
      (params.idempotencyKey && params.idempotencyKey !== existing.idempotencyKey))) {
    return {
      ok: false, statusCode: existing ? 403 : 404, eventId, ackId: '',
      acknowledgedBy: params.authenticatedApp, ackStatus: params.ackStatus,
      recordedAt: nowIso, payloadRetained: false,
    };
  }
  if (existing) {
    existing.status =
      params.ackStatus === 'acknowledged'
        ? 'acknowledged'
        : params.ackStatus === 'rejected'
          ? 'rejected_validation'
          : 'failed_at_destination';
    existing.destinationAckId = ackId;
    existing.sanitizedError = sanitizedErr;
    existing.processedAt = nowIso;
  } else {
    meta.activity.unshift({
      eventId,
      idempotencyKey: String(params.idempotencyKey || `ack:${eventId}`).trim().slice(0, 160),
      eventType: 'order.status.updated',
      canonicalEventType: 'order.status.updated',
      originApp: 'intelligence',
      destinationApp: params.authenticatedApp,
      schemaVersion: '2.0',
      status:
        params.ackStatus === 'acknowledged'
          ? 'acknowledged'
          : params.ackStatus === 'rejected'
            ? 'rejected_validation'
            : 'failed_at_destination',
      destinationAckId: ackId,
      providerMessageId: null,
      latencyMs: 0,
      errorCode: params.ackStatus === 'acknowledged' ? null : 'DESTINATION_ACK_FAILURE',
      sanitizedError: sanitizedErr,
      payloadRetained: false,
      processedAt: nowIso,
    });
  }

  meta.seenEventIds[eventId] = nowIso;
  saveRoutingMeta(meta);
  recordTransferTelemetry({
    appKey: params.authenticatedApp,
    success: params.ackStatus === 'acknowledged',
    errorMessage: sanitizedErr,
  });

  return {
    ok: true,
    statusCode: 200,
    eventId,
    ackId,
    acknowledgedBy: params.authenticatedApp,
    ackStatus: params.ackStatus,
    recordedAt: nowIso,
    payloadRetained: false,
  };
}

export function getRoutingMonitorSnapshot(): {
  canonicalEventTypes: readonly CanonicalEcosystemEventType[];
  supportedEventTypes: readonly RoutingEventType[];
  totalProcessed: number;
  acknowledgedCount: number;
  duplicateBlockedCount: number;
  failedCount: number;
  payloadRetainedCount: 0;
  recentActivity: RoutingActivityMetadataRecord[];
  receipts: WhatsAppReceiptTrackingRecord[];
} {
  const meta = loadRoutingMeta();
  const activity = meta.activity || [];
  const receipts = Object.values(meta.receipts || {}).sort((a, b) =>
    (b.apiSubmittedAt || b.deliveryUpdatedAt || '').localeCompare(a.apiSubmittedAt || a.deliveryUpdatedAt || '')
  );

  return {
    canonicalEventTypes: CANONICAL_ECOSYSTEM_EVENTS,
    supportedEventTypes: SUPPORTED_ROUTING_EVENT_TYPES,
    totalProcessed: activity.length,
    acknowledgedCount: activity.filter((a) => a.status === 'acknowledged').length,
    duplicateBlockedCount: activity.filter((a) => a.status === 'duplicate_blocked').length,
    failedCount: activity.filter((a) => a.status === 'failed_at_destination' || a.status === 'uncertain_provider_state').length,
    payloadRetainedCount: 0,
    recentActivity: activity.slice(0, 100),
    receipts: receipts.slice(0, 100),
  };
}

/** Active monitoring excludes retired events without deleting historical records. */
export function getRetainedRoutingMonitorSnapshot() {
  const activity = loadRoutingMeta().activity.filter((a) => isRetainedRoutingEvent(a.eventType));
  return {
    canonicalEventTypes: RETAINED_CANONICAL_EVENTS,
    supportedEventTypes: RETAINED_ROUTING_EVENTS,
    totalProcessed: activity.length,
    acknowledgedCount: activity.filter((a) => a.status === 'acknowledged').length,
    duplicateBlockedCount: activity.filter((a) => a.status === 'duplicate_blocked').length,
    failedCount: activity.filter((a) => a.status === 'failed_at_destination' || a.status === 'uncertain_provider_state').length,
    payloadRetainedCount: 0 as const,
    recentActivity: activity.slice(0, 100),
    receipts: [],
  };
}
