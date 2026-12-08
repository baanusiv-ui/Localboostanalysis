import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fetchMetaSocial } from '../../server/integrations/meta.js';
import { resolveIstDateRange } from '../../shared/utils/dateRange.js';

describe('Meta Marketing Pipeline Regression Tests', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('returns not_configured when Meta asset IDs or token are missing', async () => {
    const range = resolveIstDateRange({ preset: '7d' });
    const result = await fetchMetaSocial(range);
    expect(result.facebook.status.status).toBe('not_configured');
    expect(result.instagram.status.status).toBe('not_configured');
    expect(result.facebook.profile).toBeNull();
    expect(result.instagram.profile).toBeNull();
  });

  it('never calls Meta Ads, WhatsApp, or 96degree.co.in endpoints', async () => {
    const calledUrls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      calledUrls.push(String(input));
      return new Response(JSON.stringify({ id: '1461618607026081', name: 'Paanagam', followers_count: 3 }), { status: 200 });
    }) as typeof fetch;

    const range = resolveIstDateRange({ preset: 'today' });
    await fetchMetaSocial(range);

    for (const url of calledUrls) {
      expect(url).not.toContain('whatsapp');
      expect(url).not.toContain('act_');
      expect(url).not.toContain('96degree.co.in');
    }
  });
});
