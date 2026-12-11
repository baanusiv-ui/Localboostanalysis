import crypto from 'node:crypto';

const HANDSHAKE_PATH = '/api/v1/intelligence-export/handshake';
const TENANT_SCOPE = 'paanagam-cafe:valayapatty-namakkal';

export type PosHandshakeResult =
  | { status: 'Verified connected'; errorCode: null; errorMessage: null; salesExport: 'unavailable' | 'unverified' }
  | { status: 'Configuration required' | 'Permission required' | 'Offline' | 'Error'; errorCode: string; errorMessage: string };

function trustedOrigin(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/' || url.port) return null;
    return url.origin;
  } catch { return null; }
}

/** Server-side GET only. Never disclose the secret, follow redirects or sign an unapproved origin. */
export async function probePosExportHandshake(params: {
  registeredUrl: string | null;
  trustedUrl: string;
  secret: string;
  keyId?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<PosHandshakeResult> {
  const origin = trustedOrigin(params.trustedUrl);
  const registered = trustedOrigin(params.registeredUrl || '');
  const secret = params.secret.trim();
  const keyId = (params.keyId || 'pbos-v1').trim();
  if (!origin || origin !== registered || !secret || !/^[a-zA-Z0-9_-]{1,64}$/.test(keyId)) {
    return { status: 'Configuration required', errorCode: 'POS_HANDSHAKE_CONFIG', errorMessage: 'Configure the approved POS HTTPS origin and server-side HMAC credential. The registered POS origin must match.' };
  }
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomBytes(16).toString('hex');
  const bodyHash = crypto.createHash('sha256').update('').digest('hex');
  const canonical = [timestamp, nonce, keyId, TENANT_SCOPE, 'GET', HANDSHAKE_PATH, bodyHash].join('.');
  const signature = crypto.createHmac('sha256', secret).update(canonical).digest('hex');
  try {
    const response = await (params.fetchImpl || fetch)(origin + HANDSHAKE_PATH, {
      method: 'GET', redirect: 'error',
      headers: { Accept: 'application/json', 'x-signature': signature, 'x-timestamp': timestamp, 'x-nonce': nonce, 'x-key-id': keyId, 'x-tenant-scope': TENANT_SCOPE },
      signal: AbortSignal.timeout(params.timeoutMs ?? 5000),
    });
    if (response.status === 401 || response.status === 403) {
      return { status: 'Permission required', errorCode: 'HTTP_' + response.status, errorMessage: 'POS rejected the signed handshake. Check the HMAC credential and tenant scope.' };
    }
    if (!response.ok) {
      return { status: 'Error', errorCode: 'HTTP_' + response.status, errorMessage: 'POS handshake returned HTTP ' + response.status + '.' };
    }
    const data = await response.json().catch(() => null);
    if (!data || data.status !== 'ok' || data.service !== 'paanagam-ai-pos' || data.orgId !== 'paanagam-cafe' ||
        data.outletId !== 'valayapatty-namakkal' || data.currency !== 'INR' || data.timezone !== 'Asia/Kolkata' || data.monetaryUnit !== 'integer_paise') {
      return { status: 'Error', errorCode: 'POS_IDENTITY_MISMATCH', errorMessage: 'POS handshake response did not match the expected identity and outlet contract.' };
    }
    return { status: 'Verified connected', errorCode: null, errorMessage: null, salesExport: data.salesExport?.status === 'unavailable' ? 'unavailable' : 'unverified' };
  } catch {
    return { status: 'Offline', errorCode: 'POS_HANDSHAKE_UNREACHABLE', errorMessage: 'POS authenticated handshake could not be reached.' };
  }
}
