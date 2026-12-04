import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../server/config/env.js';
import { queryAiRouter } from '../../server/services/aiRouterService.js';

describe('AIRouter Service Execution', () => {
  beforeEach(() => {
    env.AIROUTER_API_KEY = '';
    env.AIROUTER_BASE_URL = '';
  });

  it('returns not_configured when credentials are missing', async () => {
    const res = await queryAiRouter('Why did sales drop?', {});
    expect(res.status).toBe('not_configured');
    expect(res.answer).toBeNull();
  });

  it('executes authenticated fetch and returns grounded answer', async () => {
    env.AIROUTER_API_KEY = 'test-key';
    env.AIROUTER_BASE_URL = 'https://airouter.example.com';

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'Filter coffee sales dipped 10% between 06:00–07:00 IST.' } }],
      }),
    }) as unknown as typeof fetch;

    const res = await queryAiRouter('Why did sales drop?', { netSalesPaise: 500000 }, mockFetch);
    expect(res.status).toBe('ready');
    expect(res.answer).toContain('Filter coffee');
  });
});
