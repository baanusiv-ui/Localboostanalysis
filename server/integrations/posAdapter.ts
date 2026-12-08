import crypto from 'node:crypto';
import type { DependencyCheck } from '../../shared/types/index.js';
import { hashBodySha256, signHmacRequest } from './hmacClient.js';

export function checkPosAdapterReadiness(): DependencyCheck {
  const baseUrl = (process.env['POS_API_BASE_URL'] ?? '').trim();
  const apiKey = (process.env['POS_API_KEY'] ?? '').trim();
  const secret = (process.env['INTELLIGENCE_HMAC_SECRET'] ?? '').trim();

  if (!baseUrl || !apiKey || !secret) {
    return {
      status: 'not_configured',
      configured: false,
      details: 'Read-only POS adapter (baanusiv-ui/paanagam-ai-pos) is not configured.',
    };
  }

  return {
    status: 'degraded',
    configured: true,
    details: 'POS adapter credentials present; awaiting live handshake verification.',
  };
}

export async function performPosHandshake(
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status: number; data?: unknown; error?: string }> {
  const baseUrl = (process.env['POS_API_BASE_URL'] ?? '').trim().replace(/\/+$/, '');
  const keyId = (process.env['POS_API_KEY'] ?? 'pnm_intel_export_v1').trim();
  const tenantScope = (process.env['POS_TENANT_SCOPE'] ?? 'paanagam-cafe:valayapatty-namakkal').trim();
  const secret = (process.env['INTELLIGENCE_HMAC_SECRET'] ?? '').trim();

  if (!baseUrl || !secret) {
    return { ok: false, status: 503, error: 'POS_API_BASE_URL or INTELLIGENCE_HMAC_SECRET missing.' };
  }

  const reqPath = '/api/v1/intelligence-export/handshake';
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomUUID();
  const bodyHash = hashBodySha256('');
  const signature = signHmacRequest(
    secret,
    timestamp,
    nonce,
    'GET',
    reqPath,
    keyId,
    tenantScope,
    bodyHash,
  );

  const res = await fetchImpl(`${baseUrl}${reqPath}`, {
    method: 'GET',
    headers: {
      'x-timestamp': timestamp,
      'x-nonce': nonce,
      'x-key-id': keyId,
      'x-tenant-scope': tenantScope,
      'x-signature': signature,
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    return { ok: false, status: res.status, error: `POS handshake returned HTTP ${res.status}` };
  }
  return { ok: true, status: res.status, data: await res.json() };
}

async function signedPosGet(
  reqPathWithQuery: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status: number; data?: unknown; error?: string }> {
  const baseUrl = (process.env['POS_API_BASE_URL'] ?? '').trim().replace(/\/+$/, '');
  const keyId = (process.env['POS_API_KEY'] ?? 'pnm_intel_export_v1').trim();
  const tenantScope = (process.env['POS_TENANT_SCOPE'] ?? 'paanagam-cafe:valayapatty-namakkal').trim();
  const secret = (process.env['INTELLIGENCE_HMAC_SECRET'] ?? '').trim();

  if (!baseUrl || !secret) {
    return { ok: false, status: 503, error: 'POS_API_BASE_URL or INTELLIGENCE_HMAC_SECRET missing.' };
  }

  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomUUID();
  const bodyHash = hashBodySha256('');
  const signature = signHmacRequest(
    secret,
    timestamp,
    nonce,
    'GET',
    reqPathWithQuery,
    keyId,
    tenantScope,
    bodyHash,
  );

  const res = await fetchImpl(`${baseUrl}${reqPathWithQuery}`, {
    method: 'GET',
    headers: {
      'x-timestamp': timestamp,
      'x-nonce': nonce,
      'x-key-id': keyId,
      'x-tenant-scope': tenantScope,
      'x-signature': signature,
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    return { ok: false, status: res.status, error: `POS API returned HTTP ${res.status}` };
  }
  return { ok: true, status: res.status, data: await res.json() };
}

export async function fetchPosSales(fromDate: string, toDate: string, fetchImpl: typeof fetch = fetch) {
  return signedPosGet(`/api/v1/intelligence-export/sales?from=${fromDate}&to=${toDate}`, fetchImpl);
}

export async function fetchPosInventory(fetchImpl: typeof fetch = fetch) {
  return signedPosGet('/api/v1/intelligence-export/inventory', fetchImpl);
}
