import crypto from 'node:crypto';

/**
 * The Express HTTP server in server.ts always binds on port 3000.
 * Do NOT read process.env.PORT (which Cloud Run / proxies may set to 8080)
 * when making internal loopback GET requests to /integration/localboost/v1/*.
 */
export const LOCAL_EXPRESS_PORT = 3000;

const DEV_FALLBACK_PAANAGAM_KEY = 'paanagam-localboost-secure-key-2026';

let ephemeralProdHandshakeKey: string | null = null;

function getEphemeralProdHandshakeKey(): string {
  if (!ephemeralProdHandshakeKey) {
    ephemeralProdHandshakeKey = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralProdHandshakeKey;
}

export function getPaanagamHandshakeSecret(): string {
  const configured = (process.env.LOCALBOOST_API_KEY || '').trim();
  if (configured) return configured;
  if (process.env.NODE_ENV !== 'production') {
    return DEV_FALLBACK_PAANAGAM_KEY;
  }
  return getEphemeralProdHandshakeKey();
}

export function getAllowedPaanagamHandshakeSecrets(): string[] {
  const keys = new Set<string>();
  const configured = (process.env.LOCALBOOST_API_KEY || '').trim();
  if (configured) keys.add(configured);
  keys.add(getPaanagamHandshakeSecret());
  if (process.env.NODE_ENV !== 'production') {
    keys.add(DEV_FALLBACK_PAANAGAM_KEY);
  }
  return Array.from(keys).filter(Boolean);
}
