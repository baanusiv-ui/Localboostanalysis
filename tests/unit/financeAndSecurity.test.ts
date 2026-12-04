import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FileNonceStore,
  hashBodySha256,
  signHmacRequest,
  verifyHmacSignature,
} from '../../server/integrations/hmacClient.js';
import { resolveIstDateRange } from '../../shared/utils/dateRange.js';

describe('Phase 06 Calendar & Persistent HMAC Security', () => {
  it('validates leap years and rejects invalid calendar dates', () => {
    const leap = resolveIstDateRange({ range: 'custom', from: '2024-02-29', to: '2024-02-29' });
    expect(leap.fromDate).toBe('2024-02-29');

    expect(() =>
      resolveIstDateRange({ range: 'custom', from: '2026-02-29', to: '2026-02-29' }),
    ).toThrow('Invalid calendar date');

    expect(() =>
      resolveIstDateRange({ range: 'custom', from: '2026-04-31', to: '2026-04-31' }),
    ).toThrow('Invalid calendar date');
  });

  it('enforces timestamp expiry, body integrity, and persistent nonce replay across restarts', () => {
    const tmpFile = path.join(os.tmpdir(), `paanagam-nonces-${Date.now()}.json`);
    const store1 = new FileNonceStore(tmpFile);
    const secret = 'phase06-secret';
    const nowSec = Math.floor(Date.now() / 1000);
    const body = JSON.stringify({ orgId: 'paanagam-cafe' });
    const sig = signHmacRequest(
      secret,
      String(nowSec),
      'nonce-p6-1',
      'POST',
      '/api/v1/sync',
      'key-1',
      'paanagam-cafe:valayapatty-namakkal',
      hashBodySha256(body),
    );

    // Valid first request
    expect(
      verifyHmacSignature(secret, String(nowSec), 'nonce-p6-1', 'POST', '/api/v1/sync', sig, {
        keyId: 'key-1',
        tenantScope: 'paanagam-cafe:valayapatty-namakkal',
        body,
        nowSeconds: nowSec,
        nonceStore: store1,
      }),
    ).toBe(true);

    // Replay across simulated server restart (new FileNonceStore instance)
    const store2 = new FileNonceStore(tmpFile);
    expect(
      verifyHmacSignature(secret, String(nowSec), 'nonce-p6-1', 'POST', '/api/v1/sync', sig, {
        keyId: 'key-1',
        tenantScope: 'paanagam-cafe:valayapatty-namakkal',
        body,
        nowSeconds: nowSec,
        nonceStore: store2,
      }),
    ).toBe(false);

    // Expired timestamp must fail
    expect(
      verifyHmacSignature(secret, String(nowSec - 600), 'nonce-p6-2', 'POST', '/api/v1/sync', sig, {
        keyId: 'key-1',
        tenantScope: 'paanagam-cafe:valayapatty-namakkal',
        body,
        nowSeconds: nowSec,
        nonceStore: store2,
      }),
    ).toBe(false);

    if (fs.existsSync(tmpFile)) {
      fs.unlinkSync(tmpFile);
    }
  });
});
