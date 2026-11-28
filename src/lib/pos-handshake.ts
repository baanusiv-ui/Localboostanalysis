import crypto from 'node:crypto';
import {
  getGlobalEcosystemSigningSecret,
  getPersistentAppSigningSecret,
  resolveAppKeyFromIdentifier,
  type EcosystemAppKey,
} from '../services/ecosystem-registry.ts';

/**
 * The Express HTTP server in server.ts always binds on port 3000.
 */
export const LOCAL_EXPRESS_PORT = 3000;

export interface SignedAppRequestHeaders {
  'x-paanagam-app': EcosystemAppKey;
  'x-paanagam-timestamp': string;
  'x-paanagam-nonce': string;
  'x-paanagam-signature': string;
}

// Bounded nonce anti-replay cache (10-minute window)
const seenRequestNonces = new Map<string, number>();
const NONCE_TTL_MS = 10 * 60 * 1000;
const TIMESTAMP_SKEW_MS = 5 * 60 * 1000;

function pruneExpiredNonces(nowMs: number): void {
  const cutoff = nowMs - NONCE_TTL_MS;
  for (const [key, ts] of seenRequestNonces.entries()) {
    if (ts < cutoff) seenRequestNonces.delete(key);
  }
}

export function clearSeenRequestNoncesForTest(): void {
  seenRequestNonces.clear();
}

/**
 * Persistent signing secret derived from configured server env secret or stable persisted registry salt.
 * NEVER falls back to an ephemeral random secret in production that breaks on restart.
 */
export function getPaanagamHandshakeSecret(appKey?: EcosystemAppKey): string {
  if (appKey) {
    return getPersistentAppSigningSecret(appKey);
  }
  return getGlobalEcosystemSigningSecret();
}

/**
 * Returns valid persistent keys for backward-compatible cutover aliases (e.g. /integration/localboost/v1/*).
 */
export function getAllowedPaanagamHandshakeSecrets(): string[] {
  const keys = new Set<string>();
  const envCandidates = [
    process.env.PAANAGAM_ECOSYSTEM_SECRET,
    process.env.PAANAGAM_FEDERATION_SECRET,
    process.env.LOCALBOOST_API_KEY,
  ];
  for (const c of envCandidates) {
    const trimmed = String(c || '').trim();
    if (trimmed.length >= 16) keys.add(trimmed);
  }
  keys.add(getGlobalEcosystemSigningSecret());
  keys.add(getPersistentAppSigningSecret('pos'));
  keys.add(getPersistentAppSigningSecret('website'));
  keys.add(getPersistentAppSigningSecret('sop'));
  keys.add(getPersistentAppSigningSecret('intelligence'));
  return Array.from(keys).filter(Boolean);
}

/**
 * Computes canonical HMAC-SHA256 signature for authenticated cross-app HTTPS requests.
 */
export function signAppRequest(params: {
  originApp: EcosystemAppKey;
  method: string;
  path: string;
  body: unknown;
  timestamp?: string;
  nonce?: string;
  secretOverride?: string;
}): SignedAppRequestHeaders {
  const timestamp = params.timestamp || new Date().toISOString();
  const nonce = params.nonce || crypto.randomBytes(16).toString('hex');
  const bodyString =
    typeof params.body === 'string'
      ? params.body
      : params.body === undefined || params.body === null
        ? ''
        : JSON.stringify(params.body);
  const bodyHash = crypto.createHash('sha256').update(bodyString).digest('hex');
  const canonical = [
    params.originApp,
    params.method.toUpperCase(),
    params.path,
    timestamp,
    nonce,
    bodyHash,
  ].join('|');

  const secret = (params.secretOverride || getPersistentAppSigningSecret(params.originApp)).trim();
  const signature = crypto.createHmac('sha256', secret).update(canonical).digest('hex');

  return {
    'x-paanagam-app': params.originApp,
    'x-paanagam-timestamp': timestamp,
    'x-paanagam-nonce': nonce,
    'x-paanagam-signature': signature,
  };
}

/**
 * Verifies an incoming signed cross-app HTTPS request with timing-safe HMAC check,
 * timestamp freshness window (±5 min), and replay-preventing nonce tracking.
 */
export function verifyAppRequest(params: {
  headers: Record<string, string | string[] | undefined>;
  method: string;
  path: string;
  body: unknown;
  secretOverride?: string;
}):
  | { valid: true; originApp: EcosystemAppKey; nonce: string; timestamp: string }
  | { valid: false; statusCode: 400 | 401 | 403 | 409; reason: string } {
  const readHeader = (name: string): string => {
    const val = params.headers[name] ?? params.headers[name.toLowerCase()];
    if (Array.isArray(val)) return String(val[0] || '').trim();
    return String(val || '').trim();
  };

  const rawApp = readHeader('x-paanagam-app');
  if (rawApp.toLowerCase().includes('whatsapp-crm') || rawApp.toLowerCase().includes('whatsapp_crm')) {
    return { valid: false, statusCode: 403, reason: 'Standalone WhatsApp CRM is excluded from Paanagam ecosystem.' };
  }

  const originApp = resolveAppKeyFromIdentifier(rawApp);
  if (!originApp) {
    return { valid: false, statusCode: 401, reason: 'Missing or unrecognized x-paanagam-app identity header.' };
  }

  const timestamp = readHeader('x-paanagam-timestamp');
  const tsMs = Date.parse(timestamp);
  const nowMs = Date.now();
  if (!timestamp || Number.isNaN(tsMs) || Math.abs(nowMs - tsMs) > TIMESTAMP_SKEW_MS) {
    return {
      valid: false,
      statusCode: 401,
      reason: 'Missing or expired x-paanagam-timestamp (must be within ±5 minutes).',
    };
  }

  const nonce = readHeader('x-paanagam-nonce');
  if (nonce.length < 16 || nonce.length > 128) {
    return { valid: false, statusCode: 400, reason: 'Invalid x-paanagam-nonce (16–128 chars required).' };
  }

  pruneExpiredNonces(nowMs);
  const nonceKey = `${originApp}:${nonce}`;
  if (seenRequestNonces.has(nonceKey)) {
    return { valid: false, statusCode: 409, reason: 'Replay rejected: request nonce already consumed.' };
  }

  const signature = readHeader('x-paanagam-signature');
  if (!signature) {
    return { valid: false, statusCode: 401, reason: 'Missing x-paanagam-signature header.' };
  }

  const expected = signAppRequest({
    originApp,
    method: params.method,
    path: params.path,
    body: params.body,
    timestamp,
    nonce,
    secretOverride: params.secretOverride,
  })['x-paanagam-signature'];

  const actualBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return { valid: false, statusCode: 401, reason: 'Cryptographic HMAC-SHA256 request signature verification failed.' };
  }

  seenRequestNonces.set(nonceKey, nowMs);
  return { valid: true, originApp, nonce, timestamp };
}
