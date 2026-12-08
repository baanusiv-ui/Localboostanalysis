import { Router, type Request, type Response, type NextFunction } from 'express';

const DEFAULT_MAX_BODY_BYTES = 8 * 1024; // 8 KB hard cap for lead submissions
const DEFAULT_RATE_LIMIT_MAX = 10;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_UPSTREAM_TIMEOUT_MS = 10_000;

export interface LeadPayload {
  name: string;
  phone: string;
  message: string;
  email?: string;
  company?: string;
  page?: string;
  source?: 'website-widget' | 'pos-receipt';
  receiptNumber?: string;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAtMs: number;
  limit: number;
}

/**
 * Pluggable rate-limiter store interface.
 * - Default `InMemoryLeadRateLimiterStore`: zero dependencies, ideal for single-instance deploys.
 *   Trade-off: counts reset on restart and are not shared across multiple horizontal replicas.
 * - `createUpstashRedisRateLimiterStore`: shared atomic counter over HTTPS Redis REST API for
 *   multi-instance Cloud Run / Kubernetes deploys. Trade-off: adds one small network hop per lead.
 */
export interface LeadRateLimiterStore {
  consume(key: string, limit: number, windowMs: number, nowMs?: number): Promise<RateLimitResult>;
}

export class InMemoryLeadRateLimiterStore implements LeadRateLimiterStore {
  private readonly buckets = new Map<string, { count: number; resetAtMs: number }>();

  async consume(
    key: string,
    limit: number,
    windowMs: number,
    nowMs: number = Date.now()
  ): Promise<RateLimitResult> {
    // Periodic opportunistic pruning to bound memory usage
    if (this.buckets.size > 5000) {
      for (const [k, entry] of this.buckets.entries()) {
        if (entry.resetAtMs <= nowMs) this.buckets.delete(k);
      }
    }

    const existing = this.buckets.get(key);
    if (!existing || existing.resetAtMs <= nowMs) {
      const resetAtMs = nowMs + windowMs;
      this.buckets.set(key, { count: 1, resetAtMs });
      return {
        allowed: true,
        remaining: Math.max(0, limit - 1),
        resetAtMs,
        limit,
      };
    }

    if (existing.count >= limit) {
      return {
        allowed: false,
        remaining: 0,
        resetAtMs: existing.resetAtMs,
        limit,
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, limit - existing.count),
      resetAtMs: existing.resetAtMs,
      limit,
    };
  }
}

/**
 * Optional shared-store rate limiter for multi-instance deployments using an Upstash/Redis REST endpoint.
 */
export function createUpstashRedisRateLimiterStore(
  restUrl: string,
  restToken: string,
  fetchImpl: typeof fetch = fetch
): LeadRateLimiterStore {
  const cleanUrl = restUrl.replace(/\/+$/, '');
  return {
    async consume(key, limit, windowMs, nowMs = Date.now()): Promise<RateLimitResult> {
      const windowBucket = Math.floor(nowMs / windowMs);
      const redisKey = `wacrm:lead:rl:${key}:${windowBucket}`;
      const resetAtMs = (windowBucket + 1) * windowMs;
      const ttlSeconds = Math.max(1, Math.ceil(windowMs / 1000) + 5);

      const res = await fetchImpl(`${cleanUrl}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${restToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          ['INCR', redisKey],
          ['EXPIRE', redisKey, String(ttlSeconds), 'NX'],
        ]),
      });

      if (!res.ok) {
        throw new Error(`Shared rate-limiter store error (HTTP ${res.status})`);
      }

      const body = (await res.json()) as Array<{ result?: number }>;
      const count = Number(body?.[0]?.result ?? 1);
      return {
        allowed: count <= limit,
        remaining: Math.max(0, limit - count),
        resetAtMs,
        limit,
      };
    },
  };
}

/**
 * Strict E.164 phone validator/normalizer (e.g., +919843677065).
 * Accepts spaces, hyphens, or parentheses in input and normalizes to +<digits>.
 * Rejects numbers without a leading '+' country code or outside 8-15 digits.
 */
export function normalizeE164Phone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('+')) return null;
  const digits = trimmed.slice(1).replace(/[\s\-().]/g, '');
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  return `+${digits}`;
}

export function sanitizePageUrl(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, 500);
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    if (parsed.username || parsed.password) return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function validateLeadPayload(
  body: unknown
): { ok: true; data: LeadPayload } | { ok: false; error: string; field?: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const record = body as Record<string, unknown>;

  const rawName = typeof record.name === 'string' ? record.name.replace(/[\r\n\t]+/g, ' ').trim() : '';
  if (!rawName || rawName.length < 1 || rawName.length > 120) {
    return {
      ok: false,
      field: 'name',
      error: 'Please enter your name (1 to 120 characters).',
    };
  }

  const phone = normalizeE164Phone(record.phone);
  if (!phone) {
    return {
      ok: false,
      field: 'phone',
      error: 'Please enter a valid WhatsApp phone number in international E.164 format (e.g. +919843677065).',
    };
  }

  const rawMessage = typeof record.message === 'string' ? record.message.trim() : '';
  if (!rawMessage || rawMessage.length < 1) {
    return {
      ok: false,
      field: 'message',
      error: 'Please enter a message before sending.',
    };
  }
  if (rawMessage.length > 2000) {
    return {
      ok: false,
      field: 'message',
      error: 'Message must be 2000 characters or fewer.',
    };
  }

  let email: string | undefined;
  if (record.email !== undefined && record.email !== null && record.email !== '') {
    if (typeof record.email !== 'string') {
      return { ok: false, field: 'email', error: 'Email must be a valid string.' };
    }
    const cleanEmail = record.email.trim();
    if (cleanEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, field: 'email', error: 'Please provide a valid email address.' };
    }
    email = cleanEmail;
  }

  let company: string | undefined;
  if (record.company !== undefined && record.company !== null && record.company !== '') {
    if (typeof record.company !== 'string') {
      return { ok: false, field: 'company', error: 'Company must be a string.' };
    }
    company = record.company.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120) || undefined;
  }

  const page = sanitizePageUrl(record.page);

  let receiptNumber: string | undefined;
  if (record.receiptNumber !== undefined && record.receiptNumber !== null && record.receiptNumber !== '') {
    if (typeof record.receiptNumber !== 'string') {
      return { ok: false, field: 'receiptNumber', error: 'Receipt number must be a string.' };
    }
    const cleanReceipt = record.receiptNumber.replace(/[\r\n\t]+/g, ' ').trim();
    if (cleanReceipt.length > 64 || !/^[A-Za-z0-9_./# -]+$/.test(cleanReceipt)) {
      return { ok: false, field: 'receiptNumber', error: 'Invalid receipt number format.' };
    }
    receiptNumber = cleanReceipt;
  }

  const source: 'website-widget' | 'pos-receipt' =
    record.source === 'pos-receipt' || Boolean(receiptNumber) ? 'pos-receipt' : 'website-widget';

  return {
    ok: true,
    data: {
      name: rawName,
      phone,
      message: rawMessage,
      source,
      ...(receiptNumber ? { receiptNumber } : {}),
      ...(email ? { email } : {}),
      ...(company ? { company } : {}),
      ...(page ? { page } : {}),
    },
  };
}

function isBlockedPrivateHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '169.254.169.254' ||
    lower === 'metadata.google.internal' ||
    lower === 'metadata' ||
    lower === '0.0.0.0' ||
    lower === '::' ||
    /^127\./.test(lower) ||
    /^10\./.test(lower) ||
    /^192\.168\./.test(lower) ||
    /^169\.254\./.test(lower) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(lower)
  ) {
    return true;
  }
  return false;
}

export function validateWacrmBaseUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    if (isBlockedPrivateHost(parsed.hostname)) return null;
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function parseAllowedOrigins(rawWidgetOrigin: string | undefined): Set<string> {
  const allowed = new Set<string>();
  if (!rawWidgetOrigin) return allowed;
  for (const part of rawWidgetOrigin.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        allowed.add(parsed.origin);
      }
    } catch {
      // ignore invalid origin entries
    }
  }
  return allowed;
}

function is24HourWindowError(status: number, bodyText: string): boolean {
  if (status < 400 || status >= 500) return false;
  return /131047|24[\s-]*hour|re-?engagement|outside.*window|session.*window|template.*required/i.test(
    bodyText
  );
}

export interface WacrmLeadRouterOptions {
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  rateLimiter?: LeadRateLimiterStore;
  maxBodyBytes?: number;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
  upstreamTimeoutMs?: number;
  now?: () => number;
}

export function createWacrmLeadRouter(options: WacrmLeadRouterOptions = {}): Router {
  const router = Router();
  const getEnv = () => options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  const upstreamTimeoutMs = options.upstreamTimeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;
  const nowFn = options.now ?? (() => Date.now());

  const rateLimiter: LeadRateLimiterStore =
    options.rateLimiter ??
    (() => {
      const env = getEnv();
      if (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) {
        return createUpstashRedisRateLimiterStore(
          env.UPSTASH_REDIS_REST_URL,
          env.UPSTASH_REDIS_REST_TOKEN,
          fetchImpl
        );
      }
      return new InMemoryLeadRateLimiterStore();
    })();

  const applyCors = (req: Request, res: Response): { allowed: boolean } => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    res.setHeader('Vary', 'Origin');

    if (!origin) {
      // Same-origin non-CORS or server-to-server call
      return { allowed: true };
    }

    const env = getEnv();
    const allowedOrigins = parseAllowedOrigins(env.WIDGET_ORIGIN);

    // Always allow the server's own host origin (same-origin requests from /web storefront)
    const host = req.get('host');
    if (host) {
      const proto = req.protocol || 'https';
      allowedOrigins.add(`${proto}://${host}`);
      allowedOrigins.add(`https://${host}`);
      allowedOrigins.add(`http://${host}`);
    }
    if (env.APP_URL) {
      for (const o of parseAllowedOrigins(env.APP_URL)) allowedOrigins.add(o);
    }

    if (!allowedOrigins.has(origin)) {
      return { allowed: false };
    }

    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '600');
    return { allowed: true };
  };

  router.options('/lead', (req: Request, res: Response) => {
    const cors = applyCors(req, res);
    if (!cors.allowed) {
      res.status(403).json({ ok: false, error: 'Origin not allowed.' });
      return;
    }
    res.status(204).end();
  });

  // Guard oversized bodies before validation (server.ts global express.json allows 15mb for uploads)
  const enforceBodySize = (req: Request, res: Response, next: NextFunction) => {
    const contentLength = Number(req.headers['content-length'] || 0);
    const rawBody = (req as any).rawBody as Buffer | undefined;
    const actualSize = rawBody ? rawBody.byteLength : Buffer.byteLength(JSON.stringify(req.body ?? {}));

    if (
      (Number.isFinite(contentLength) && contentLength > maxBodyBytes) ||
      actualSize > maxBodyBytes
    ) {
      res.status(413).json({
        ok: false,
        error: `Payload too large. Maximum allowed size is ${maxBodyBytes} bytes.`,
      });
      return;
    }
    next();
  };

  router.post('/lead', enforceBodySize, async (req: Request, res: Response) => {
    const cors = applyCors(req, res);
    if (!cors.allowed) {
      res.status(403).json({ ok: false, error: 'Origin not allowed.' });
      return;
    }

    const env = getEnv();
    const limitMax =
      options.rateLimitMax ??
      (Number(env.WACRM_LEAD_RATE_LIMIT_MAX) > 0
        ? Number(env.WACRM_LEAD_RATE_LIMIT_MAX)
        : DEFAULT_RATE_LIMIT_MAX);
    const windowMs =
      options.rateLimitWindowMs ??
      (Number(env.WACRM_LEAD_RATE_LIMIT_WINDOW_MS) > 0
        ? Number(env.WACRM_LEAD_RATE_LIMIT_WINDOW_MS)
        : DEFAULT_RATE_LIMIT_WINDOW_MS);

    const clientIp =
      (typeof req.ip === 'string' && req.ip.trim()) ||
      req.socket?.remoteAddress ||
      'unknown';

    try {
      const rl = await rateLimiter.consume(clientIp, limitMax, windowMs, nowFn());
      res.setHeader('X-RateLimit-Limit', String(rl.limit));
      res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
      res.setHeader('X-RateLimit-Reset', String(Math.ceil(rl.resetAtMs / 1000)));

      if (!rl.allowed) {
        const retryAfterSec = Math.max(1, Math.ceil((rl.resetAtMs - nowFn()) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        res.status(429).json({
          ok: false,
          error: 'Too many requests. Please wait a moment before sending another message.',
          retryAfterSeconds: retryAfterSec,
        });
        return;
      }
    } catch {
      res.status(503).json({
        ok: false,
        error: 'Rate limiter unavailable. Please try again shortly.',
      });
      return;
    }

    const validation = validateLeadPayload(req.body);
    if (!validation.ok) {
      res.status(400).json({
        ok: false,
        error: validation.error,
        ...(validation.field ? { field: validation.field } : {}),
      });
      return;
    }

    const baseUrl = validateWacrmBaseUrl(env.WACRM_BASE_URL);
    const apiKey = (env.WACRM_API_KEY || '').trim();
    if (!baseUrl || !apiKey) {
      res.status(503).json({
        ok: false,
        error: 'WhatsApp CRM connection is not configured yet. Please set WACRM_BASE_URL and WACRM_API_KEY on the server.',
      });
      return;
    }

    const lead = validation.data;
    const authHeaders = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    const callUpstream = async (endpointPath: string, payload: Record<string, unknown>) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), upstreamTimeoutMs);
      try {
        const upstreamRes = await fetchImpl(`${baseUrl}${endpointPath}`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        const text = await upstreamRes.text();
        let json: Record<string, unknown> | null = null;
        try {
          json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
        } catch {
          json = null;
        }
        return { ok: upstreamRes.ok, status: upstreamRes.status, text, json };
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      const leadSource = lead.source === 'pos-receipt' ? 'pos-receipt' : 'website-widget';
      const leadTags =
        leadSource === 'pos-receipt' ? ['website-lead', 'pos-receipt'] : ['website-lead'];

      // Step 1: Upsert & tag contact in whcrm so the lead always appears & is filterable by tag
      const contactPayload: Record<string, unknown> = {
        phone: lead.phone,
        name: lead.name,
        tags: leadTags,
        ...(lead.email ? { email: lead.email } : {}),
        ...(lead.company ? { company: lead.company } : {}),
      };

      const contactRes = await callUpstream('/api/v1/contacts', contactPayload);
      if (!contactRes.ok) {
        const statusCode = contactRes.status >= 400 && contactRes.status < 500 ? 502 : 503;
        res.status(statusCode).json({
          ok: false,
          error: 'Unable to register your inquiry with our WhatsApp team right now. Please try again shortly.',
        });
        return;
      }

      const contactId =
        (contactRes.json?.id as string | undefined) ||
        ((contactRes.json?.data as Record<string, unknown> | undefined)?.id as string | undefined) ||
        null;

      // Step 2: Handle the 24-hour WhatsApp messaging window cleanly
      // Hybrid strategy:
      // - If WHATSAPP_LEAD_TEMPLATE is configured, trigger the approved first-contact template
      //   so Meta delivers outside the 24-hour window while passing the visitor's inquiry metadata.
      // - Otherwise, attempt /api/v1/messages with text; if Meta/CRM rejects due to the 24-hour
      //   window, keep the tagged CRM contact as captured so the team can initiate via template.
      const templateName = (env.WHATSAPP_LEAD_TEMPLATE || '').trim();
      const templateLang = (env.WHATSAPP_LEAD_TEMPLATE_LANG || 'en').trim() || 'en';
      const formattedLeadText = [
        leadSource === 'pos-receipt'
          ? `POS receipt inquiry from ${lead.name}`
          : `Website inquiry from ${lead.name}`,
        lead.receiptNumber ? `Receipt: ${lead.receiptNumber}` : null,
        lead.page ? `Page: ${lead.page}` : null,
        `Message: ${lead.message}`,
      ]
        .filter(Boolean)
        .join('\n');

      const sharedMetadata: Record<string, unknown> = {
        source: leadSource,
        tags: leadTags,
        ...(lead.receiptNumber ? { receiptNumber: lead.receiptNumber } : {}),
        ...(lead.page ? { page: lead.page } : {}),
      };

      if (templateName) {
        const templatePayload: Record<string, unknown> = {
          to: lead.phone,
          type: 'template',
          name: lead.name,
          template: {
            name: templateName,
            language: { code: templateLang },
            components: [
              {
                type: 'body',
                parameters: [
                  { type: 'text', text: lead.name.slice(0, 120) },
                  {
                    type: 'text',
                    text: (lead.receiptNumber
                      ? `[Receipt ${lead.receiptNumber}] ${lead.message}`
                      : lead.message
                    ).slice(0, 900),
                  },
                ],
              },
            ],
          },
          text: formattedLeadText,
          metadata: {
            ...sharedMetadata,
            visitorMessage: lead.message,
          },
        };

        const tplRes = await callUpstream('/api/v1/messages', templatePayload);
        if (tplRes.ok) {
          res.status(200).json({
            ok: true,
            mode: 'template_sent',
            contactId,
            tag: 'website-lead',
            tags: leadTags,
            message: 'Thanks! Your inquiry was received and we have messaged you on WhatsApp.',
          });
          return;
        }

        // Contact is already captured & tagged in CRM; report graceful capture if template delivery fails
        res.status(200).json({
          ok: true,
          mode: 'contact_captured',
          contactId,
          tag: 'website-lead',
          tags: leadTags,
          message: 'Thanks! Your details have been saved for our team to reach out on WhatsApp.',
        });
        return;
      }

      const msgPayload: Record<string, unknown> = {
        to: lead.phone,
        type: 'text',
        text: formattedLeadText,
        name: lead.name,
        metadata: sharedMetadata,
      };

      const msgRes = await callUpstream('/api/v1/messages', msgPayload);
      if (msgRes.ok) {
        res.status(200).json({
          ok: true,
          mode: 'message_sent',
          contactId,
          tag: 'website-lead',
          tags: leadTags,
          message: 'Thanks! Your message has been sent to our WhatsApp team.',
        });
        return;
      }

      if (is24HourWindowError(msgRes.status, msgRes.text)) {
        res.status(200).json({
          ok: true,
          mode: 'contact_captured_24h_window',
          contactId,
          tag: 'website-lead',
          tags: leadTags,
          message:
            'Thanks! Your inquiry has been logged in our CRM inbox and our team will reply to you on WhatsApp shortly.',
        });
        return;
      }

      res.status(502).json({
        ok: false,
        error: 'We saved your contact, but could not deliver your message yet. Please try again shortly.',
        contactId,
      });
    } catch (err: any) {
      const isTimeout = err?.name === 'AbortError';
      res.status(isTimeout ? 504 : 502).json({
        ok: false,
        error: isTimeout
          ? 'The WhatsApp CRM took too long to respond. Please try again.'
          : 'Unable to reach our WhatsApp CRM right now. Please try again shortly.',
      });
    }
  });

  return router;
}

export const wacrmLeadRouter = createWacrmLeadRouter();
