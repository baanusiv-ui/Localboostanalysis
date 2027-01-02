/**
 * Authoritative Supabase Auth & DB endpoint configuration resolver.
 * - Production mode (default): preserves exact production Supabase URL and issuer unchanged.
 * - Staging mode (PBOS_STAGING_MODE=1): strictly requires isolated staging Auth & DB URLs,
 *   rejects production hosts, rejects mixed configurations, and fails closed on missing values.
 */

export const PRODUCTION_PROJECT_REF = 'dmazzhiyljwxwthkzsuv';
export const PRODUCTION_SUPABASE_URL = `https://${PRODUCTION_PROJECT_REF}.supabase.co`;
export const PRODUCTION_AUTH_ISSUER = `${PRODUCTION_SUPABASE_URL}/auth/v1`;

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const PROD_KEY_RE = /^sb_publishable_[A-Za-z0-9_-]+$/;
const LOCAL_STAGING_KEY_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

export function isStagingMode(env = process.env) {
  return env?.PBOS_STAGING_MODE === '1';
}

function normalizeAuthBase(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('Explicit staging Supabase Auth URL is required');
  }
  const parsed = new URL(rawUrl.trim());
  const isLoopback = LOOPBACK_HOSTS.has(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new Error('Staging Auth URL must use https (or http only on loopback)');
  }
  if (parsed.hostname.includes(PRODUCTION_PROJECT_REF)) {
    throw new Error('Production Supabase Auth endpoint is forbidden in staging mode');
  }
  if (parsed.search || parsed.hash) {
    throw new Error('Auth URL must not include query string or hash');
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

function validateStagingDatabaseUrl(rawDbUrl, env) {
  if (typeof rawDbUrl !== 'string' || !rawDbUrl.trim()) {
    throw new Error('Explicit staging database URL is required');
  }
  const parsed = new URL(rawDbUrl.trim());
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('Staging database URL must use postgres/postgresql protocol');
  }
  if (
    parsed.hostname.includes(PRODUCTION_PROJECT_REF) ||
    parsed.username.includes(PRODUCTION_PROJECT_REF)
  ) {
    throw new Error('Production database host or user is forbidden in staging mode');
  }
  if (
    typeof env?.PBOS_SUPABASE_DATABASE_URL === 'string' &&
    env.PBOS_SUPABASE_DATABASE_URL.includes(PRODUCTION_PROJECT_REF)
  ) {
    throw new Error('Mixed staging and production database configuration is forbidden');
  }
  return rawDbUrl.trim();
}

export function resolveSupabaseConfig(env = process.env) {
  if (!isStagingMode(env)) {
    return Object.freeze({
      mode: 'production',
      supabaseUrl: PRODUCTION_SUPABASE_URL,
      authIssuer: PRODUCTION_AUTH_ISSUER,
      databaseUrl: env?.PBOS_SUPABASE_DATABASE_URL ?? null,
    });
  }

  const supabaseUrl = normalizeAuthBase(env?.PBOS_STAGING_SUPABASE_URL);
  const databaseUrl = validateStagingDatabaseUrl(env?.PBOS_STAGING_DATABASE_URL, env);

  return Object.freeze({
    mode: 'staging',
    supabaseUrl,
    authIssuer: `${supabaseUrl}/auth/v1`,
    databaseUrl,
  });
}

export function isValidPublishableKey(key, mode = 'production') {
  if (typeof key !== 'string' || key.length === 0) return false;
  if (key.startsWith('sb_secret_')) return false;
  if (PROD_KEY_RE.test(key)) return true;
  if (mode === 'staging' && LOCAL_STAGING_KEY_RE.test(key)) {
    // Reject privileged service_role JWTs even in staging mode (browser-safe base64url decode).
    try {
      const b64 = key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const raw = typeof atob === 'function' ? atob(padded) : Buffer.from(padded, 'base64').toString('utf8');
      const payload = JSON.parse(raw);
      if (payload?.role === 'service_role') return false;
    } catch {
      return false;
    }
    return true;
  }
  return false;
}
