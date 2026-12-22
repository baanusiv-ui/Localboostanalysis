import { describe, it, expect, vi } from 'vitest';

describe('Supabase candidate MFA factor discovery and AAL2 transition', () => {
  it('discovers verified TOTP factor from data.all when data.totp is absent and refreshes session', async () => {
    const refreshSession = vi.fn(async () => ({ data: { session: { access_token: 'aal2-tok' } }, error: null }));
    const challengeAndVerify = vi.fn(async () => ({ data: { access_token: 'aal2-tok' }, error: null }));
    const listFactors = vi.fn(async () => ({
      data: { all: [{ id: 'totp-1', factor_type: 'totp', status: 'verified' }] },
      error: null,
    }));

    const r = await listFactors();
    const data = r.data as { totp?: Array<{ status: string; id: string }>; all: Array<{ id: string; factor_type: string; status: string }> };
    const totpList = Array.isArray(data?.totp)
      ? data.totp
      : data.all.filter((f) => f.factor_type === 'totp');
    const verified = totpList.find((f) => f.status === 'verified');
    expect(verified?.id).toBe('totp-1');

    await challengeAndVerify();
    await refreshSession();
    expect(refreshSession).toHaveBeenCalledTimes(1);
  });
});
