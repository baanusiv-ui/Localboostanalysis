import crypto from 'node:crypto';
import {
  ECOSYSTEM_APP_ORDER,
  getGlobalEcosystemSigningSecret,
  getPersistentAppServiceToken,
  getPersistentAppSigningSecret,
  getValidAppServiceTokens,
  getValidAppSigningSecrets,
  resolveAppKeyFromIdentifier,
  type EcosystemAppKey,
} from '../services/ecosystem-registry.ts';
import { getMasterFirestore } from './firebase-admin.ts';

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

export interface WebsiteCompatibleSignedHeaders extends SignedAppRequestHeaders {
  'x-paanagam-token': string;
}

export interface HandshakeNonceStore {
  tryConsume(params: { nonceKey: string; ttlMs: number; nowMs: number }): Promise<boolean>;
}

// Bounded nonce anti-replay cache (10-minute window)
const seenRequestNonces = new Map<string, number>();
const NONCE_TTL_MS = 10 * 60 * 1000;
const TIMESTAMP_SKEW_MS = 5 * 60 * 1000;

function pruneExpiredNonces(nowMs: number, map: Map<string, number> = seenRequestNonces): void {
  const cutoff = nowMs - NONCE_TTL_MS;
  for (const [key, ts] of map.entries()) {
    if (ts < cutoff) map.delete(key);
  }
}

export function createInMemoryHandshakeNonceStore(): HandshakeNonceStore {
  const map = new Map<string, number>();
  return {
    async tryConsume({ nonceKey, ttlMs, nowMs }) {
      const cutoff = nowMs - ttlMs;
      for (const [k, exp] of map.entries()) {
        if (exp <= nowMs || exp < cutoff) map.delete(k);
      }
      const existingExp = map.get(nonceKey);
      if (existingExp && existingExp > nowMs) {
        return false;
      }
      map.set(nonceKey, nowMs + ttlMs);
      return true;
    },
  };
}

export const firestoreHandshakeNonceStore: HandshakeNonceStore = {
  async tryConsume({ nonceKey, ttlMs, nowMs }) {
    if (process.env.NODE_ENV === 'test' && !process.env.FIRESTORE_EMULATOR_HOST) {
      pruneExpiredNonces(nowMs);
      if (seenRequestNonces.has(nonceKey)) return false;
      seenRequestNonces.set(nonceKey, nowMs);
      return true;
    }

    const docId = crypto.createHash('sha256').update(nonceKey).digest('hex').slice(0, 48);
    try {
      const db = getMasterFirestore();
      const ref = db.collection('pbosHandshakeNonces').doc(docId);
      return await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists) {
          const data = snap.data() as { expiresAtMs?: number };
          if (Number(data?.expiresAtMs || 0) > nowMs) {
            return false;
          }
        }
        tx.set(ref, {
          nonceKey,
          consumedAtMs: nowMs,
          expiresAtMs: nowMs + ttlMs,
          updatedAt: new Date(nowMs).toISOString(),
        });
        return true;
      });
    } catch {
      pruneExpiredNonces(nowMs);
      if (seenRequestNonces.has(nonceKey)) return false;
      seenRequestNonces.set(nonceKey, nowMs);
      return true;
    }
  },
};

let activeNonceStoreOverride: HandshakeNonceStore | null = null;

export function setHandshakeNonceStoreForTests(store: HandshakeNonceStore | null): void {
  activeNonceStoreOverride = store;
}

export function clearSeenRequestNoncesForTest(): void {
  seenRequestNonces.clear();
}

function timingSafeMatchString(actual: string, expected: string): boolean {
  const actualBuf = Buffer.from(actual, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  return actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function buildCanonicalPathCandidates(rawPath: string): string[] {
  const clean = String(rawPath || '/').split('?')[0].trim() || '/';
  const normalized = clean.startsWith('/') ? clean : `/${clean}`;
  const stripped = normalized.replace(/^\/api(?:\/v1)?(?=\/|$)/i, '') || '/';
  const candidates = new Set<string>([
    normalized,
    stripped,
    `/api${stripped === '/' ? '' : stripped}`,
    `/api/v1${stripped === '/' ? '' : stripped}`,
  ]);
  return Array.from(candidates);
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
  for (const appKey of ECOSYSTEM_APP_ORDER) {
    for (const secret of getValidAppSigningSecrets(appKey)) {
      keys.add(secret);
    }
  }
  return Array.from(keys).filter(Boolean);
}

function computeCanonicalHmac(params: {
  originApp: EcosystemAppKey;
  method: string;
  path: string;
  bodyHash: string;
  timestamp: string;
  nonce: string;
  secret: string;
}): string {
  const canonical = [
    params.originApp,
    params.method.toUpperCase(),
    params.path,
    params.timestamp,
    params.nonce,
    params.bodyHash,
  ].join('|');
  return crypto.createHmac('sha256', params.secret).update(canonical).digest('hex');
}

function hashBody(body: unknown): string {
  const bodyString =
    typeof body === 'string'
      ? body
      : body === undefined || body === null
        ? ''
        : JSON.stringify(body);
  return crypto.createHash('sha256').update(bodyString).digest('hex');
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
  const bodyHash = hashBody(params.body);
  const secret = (params.secretOverride || getPersistentAppSigningSecret(params.originApp)).trim();
  const signature = computeCanonicalHmac({
    originApp: params.originApp,
    method: params.method,
    path: params.path,
    bodyHash,
    timestamp,
    nonce,
    secret,
  });

  return {
    'x-paanagam-app': params.originApp,
    'x-paanagam-timestamp': timestamp,
    'x-paanagam-nonce': nonce,
    'x-paanagam-signature': signature,
  };
}

/**
 * Computes Website-compatible headers combining scoped X-Paanagam-Token with HMAC-SHA256
 * X-Paanagam-Signature, timestamp freshness, and replay-preventing nonce.
 */
export function signWebsiteCompatibleRequest(params: {
  originApp?: EcosystemAppKey;
  method: string;
  path: string;
  body: unknown;
  timestamp?: string;
  nonce?: string;
  tokenOverride?: string;
  secretOverride?: string;
}): WebsiteCompatibleSignedHeaders {
  const originApp = params.originApp || 'website';
  const base = signAppRequest({ ...params, originApp });
  const token = (params.tokenOverride || getPersistentAppServiceToken(originApp)).trim();
  return {
    ...base,
    'x-paanagam-token': token,
  };
}

function resolveAppKeyFromServiceToken(token: string): EcosystemAppKey | null {
  if (!token || token.length < 16) return null;
  for (const appKey of ECOSYSTEM_APP_ORDER) {
    const validTokens = getValidAppServiceTokens(appKey);
    if (validTokens.some((candidate) => timingSafeMatchString(token, candidate))) {
      return appKey;
    }
  }
  return null;
}

type VerifyAppRequestResult =
  | {
      valid: true;
      originApp: EcosystemAppKey;
      nonce: string;
      timestamp: string;
      authMode: 'hmac' | 'token_hmac';
    }
  | { valid: false; statusCode: 400 | 401 | 403 | 409; reason: string };

function validateSignedRequestHeadersAndSignature(params: {
  headers: Record<string, string | string[] | undefined>;
  method: string;
  path: string;
  body: unknown;
  secretOverride?: string;
}):
  | {
      ok: true;
      originApp: EcosystemAppKey;
      nonce: string;
      nonceKey: string;
      timestamp: string;
      authMode: 'hmac' | 'token_hmac';
      nowMs: number;
    }
  | { ok: false; statusCode: 400 | 401 | 403 | 409; reason: string } {
  const readHeader = (name: string): string => {
    const lower = name.toLowerCase();
    for (const [k, v] of Object.entries(params.headers || {})) {
      if (k.toLowerCase() === lower) {
        if (Array.isArray(v)) return String(v[0] || '').trim();
        return String(v || '').trim();
      }
    }
    return '';
  };

  const rawApp = readHeader('x-paanagam-app');
  if (rawApp.toLowerCase().includes('whatsapp-crm') || rawApp.toLowerCase().includes('whatsapp_crm')) {
    return { ok: false, statusCode: 403, reason: 'Standalone WhatsApp CRM is excluded from Paanagam ecosystem.' };
  }

  const rawToken = readHeader('x-paanagam-token');
  let originApp = resolveAppKeyFromIdentifier(rawApp);
  let authMode: 'hmac' | 'token_hmac' = 'hmac';

  if (rawToken) {
    const tokenApp = resolveAppKeyFromServiceToken(rawToken);
    if (!tokenApp) {
      return { ok: false, statusCode: 401, reason: 'Invalid or revoked x-paanagam-token credential.' };
    }
    if (originApp && originApp !== tokenApp) {
      return {
        ok: false,
        statusCode: 403,
        reason: `x-paanagam-token scope ("${tokenApp}") does not match x-paanagam-app ("${originApp}").`,
      };
    }
    originApp = tokenApp;
    authMode = 'token_hmac';
  }

  if (!originApp) {
    return {
      ok: false,
      statusCode: 401,
      reason: 'Missing or unrecognized x-paanagam-app or x-paanagam-token identity header.',
    };
  }

  const timestamp = readHeader('x-paanagam-timestamp');
  const tsMs = Date.parse(timestamp);
  const nowMs = Date.now();
  if (!timestamp || Number.isNaN(tsMs) || Math.abs(nowMs - tsMs) > TIMESTAMP_SKEW_MS) {
    return {
      ok: false,
      statusCode: 401,
      reason: 'Missing or expired x-paanagam-timestamp (must be within ±5 minutes).',
    };
  }

  const nonce = readHeader('x-paanagam-nonce');
  if (nonce.length < 16 || nonce.length > 128) {
    return { ok: false, statusCode: 400, reason: 'Invalid x-paanagam-nonce (16–128 chars required).' };
  }

  const signature = readHeader('x-paanagam-signature');
  if (!signature) {
    return { ok: false, statusCode: 401, reason: 'Missing x-paanagam-signature header.' };
  }

  const candidateSecrets = params.secretOverride
    ? [params.secretOverride.trim()]
    : getValidAppSigningSecrets(originApp);
  const candidatePaths = buildCanonicalPathCandidates(params.path);
  const bodyHash = hashBody(params.body);
  const normalizedSig = signature.replace(/^sha256=/i, '');

  let matched = false;
  for (const secret of candidateSecrets) {
    for (const candidatePath of candidatePaths) {
      const expected = computeCanonicalHmac({
        originApp,
        method: params.method,
        path: candidatePath,
        bodyHash,
        timestamp,
        nonce,
        secret,
      });
      if (timingSafeMatchString(normalizedSig, expected)) {
        matched = true;
        break;
      }
    }
    if (matched) break;
  }

  if (!matched) {
    return { ok: false, statusCode: 401, reason: 'Cryptographic HMAC-SHA256 request signature verification failed.' };
  }

  return {
    ok: true,
    originApp,
    nonce,
    nonceKey: `${originApp}:${nonce}`,
    timestamp,
    authMode,
    nowMs,
  };
}

/**
 * Verifies an incoming signed cross-app HTTPS request under the unified authentication contract:
 * - Standard HMAC mode: x-paanagam-app + x-paanagam-timestamp + x-paanagam-nonce + x-paanagam-signature
 * - Website compatibility mode: X-Paanagam-Token + X-Paanagam-Signature (+ timestamp & nonce)
 * Enforces timing-safe HMAC check (including active + previous key during rotation grace window),
 * timestamp freshness window (±5 min), and replay-preventing nonce tracking.
 */
export function verifyAppRequest(params: {
  headers: Record<string, string | string[] | undefined>;
  method: string;
  path: string;
  body: unknown;
  secretOverride?: string;
}): VerifyAppRequestResult {
  const checked = validateSignedRequestHeadersAndSignature(params);
  if (!checked.ok) {
    return { valid: false, statusCode: checked.statusCode, reason: checked.reason };
  }
  pruneExpiredNonces(checked.nowMs);
  if (seenRequestNonces.has(checked.nonceKey)) {
    return { valid: false, statusCode: 409, reason: 'Replay rejected: request nonce already consumed.' };
  }
  seenRequestNonces.set(checked.nonceKey, checked.nowMs);
  return {
    valid: true,
    originApp: checked.originApp,
    nonce: checked.nonce,
    timestamp: checked.timestamp,
    authMode: checked.authMode,
  };
}

/**
 * Multi-instance Cloud Run async verification using Firestore-backed transactional nonce store.
 */
export async function verifyAppRequestAsync(params: {
  headers: Record<string, string | string[] | undefined>;
  method: string;
  path: string;
  body: unknown;
  secretOverride?: string;
  nonceStore?: HandshakeNonceStore;
}): Promise<VerifyAppRequestResult> {
  const checked = validateSignedRequestHeadersAndSignature(params);
  if (!checked.ok) {
    return { valid: false, statusCode: checked.statusCode, reason: checked.reason };
  }
  const store = params.nonceStore || activeNonceStoreOverride || firestoreHandshakeNonceStore;
  const fresh = await store.tryConsume({
    nonceKey: checked.nonceKey,
    ttlMs: NONCE_TTL_MS,
    nowMs: checked.nowMs,
  });
  if (!fresh) {
    return { valid: false, statusCode: 409, reason: 'Replay rejected: request nonce already consumed.' };
  }
  return {
    valid: true,
    originApp: checked.originApp,
    nonce: checked.nonce,
    timestamp: checked.timestamp,
    authMode: checked.authMode,
  };
}
