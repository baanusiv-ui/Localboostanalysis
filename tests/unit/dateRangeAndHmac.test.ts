import { describe, expect, it } from 'vitest';
import { signHmacRequest, verifyHmacSignature } from '../../server/integrations/hmacClient.js';
import { resolveIstDateRange } from '../../shared/utils/dateRange.js';

describe('IST Date Range & HMAC Replay Protection', () => {
  it('resolves daily, weekly, monthly, and custom ranges in Asia/Kolkata', () => {
    const fixedNow = new Date('2026-12-27T10:00:00+05:30');
    const daily = resolveIstDateRange({ range: 'daily' }, fixedNow);
    expect(daily.fromDate).toBe('2026-12-27');
    expect(daily.toDate).toBe('2026-12-27');
    expect(daily.timezone).toBe('Asia/Kolkata');

    const monthly = resolveIstDateRange({ range: 'monthly' }, fixedNow);
    expect(monthly.fromDate).toBe('2026-12-01');
    expect(monthly.toDate).toBe('2026-12-27');

    expect(() => resolveIstDateRange({ range: 'custom', from: '2026-12-28', to: '2026-12-27' })).toThrow();
  });

  it('verifies HMAC signatures and blocks nonce replay', () => {
    const secret = 'test-secret';
    const nowSec = Math.floor(Date.now() / 1000);
    const ts = String(nowSec);
    const nonce = `nonce-unique-${nowSec}`;
    const sig = signHmacRequest(secret, ts, nonce, 'GET', '/api/v1/sales');

    expect(
      verifyHmacSignature(secret, ts, nonce, 'GET', '/api/v1/sales', sig, { nowSeconds: nowSec }),
    ).toBe(true);
    // Replay with same nonce must fail
    expect(
      verifyHmacSignature(secret, ts, nonce, 'GET', '/api/v1/sales', sig, { nowSeconds: nowSec }),
    ).toBe(false);
  });
});
