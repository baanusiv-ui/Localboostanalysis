import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../server/config/env.js';
import { triggerMakeEu2Scenario } from '../../server/services/makeEu2Service.js';

describe('Make EU2 Scenario Execution', () => {
  beforeEach(() => {
    env.MAKE_EU2_WEBHOOK_URL = '';
    env.MAKE_EU2_API_KEY = '';
  });

  it('returns not_configured when webhook URL is missing', async () => {
    const res = await triggerMakeEu2Scenario('daily-briefing', '2026-12-27', {});
    expect(res.status).toBe('not_configured');
    expect(res.idempotencyKey).toBe('daily-briefing:2026-12-27');
  });

  it('executes authenticated webhook with idempotency key', async () => {
    env.MAKE_EU2_WEBHOOK_URL = 'https://hook.eu2.make.com/test';
    env.MAKE_EU2_API_KEY = 'make-key';

    const mockFetch = vi.fn().mockResolvedValue({ ok: true }) as unknown as typeof fetch;
    const res = await triggerMakeEu2Scenario('daily-briefing', '2026-12-27', { ok: true }, mockFetch);
    expect(res.status).toBe('executed');
  });
});
