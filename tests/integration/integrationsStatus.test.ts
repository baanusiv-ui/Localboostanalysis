import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/app.js';
import { env } from '../../server/config/env.js';
import * as firebaseAdmin from '../../server/integrations/firebaseAdmin.js';

describe('Unified Integration Status API', () => {
  const app = createApp();

  beforeEach(() => {
    vi.restoreAllMocks();
    env.OWNER_UID = 'owner-uid-123';
    env.OWNER_EMAIL = 'owner@paanagam.in';
  });

  it('rejects unauthenticated requests with 401', async () => {
    const res = await request(app).get('/api/v1/intelligence/integrations/status');
    expect(res.status).toBe(401);
  });

  it('returns genuine statuses with Meta Ads/WhatsApp on_hold and 96degree.co.in excluded', async () => {
    vi.spyOn(firebaseAdmin, 'verifyFirebaseIdToken').mockResolvedValue({
      uid: 'owner-uid-123',
      email: 'owner@paanagam.in',
    } as never);

    const res = await request(app)
      .get('/api/v1/intelligence/integrations/status')
      .set('Authorization', 'Bearer valid-owner-token');

    expect(res.status).toBe(200);
    const list = res.body.integrations as Array<{ id: string; status: string }>;
    expect(list.find((i) => i.id === 'meta_ads')?.status).toBe('on_hold');
    expect(list.find((i) => i.id === 'whatsapp')?.status).toBe('on_hold');
    expect(list.find((i) => i.id === 'website')?.status).toBe('excluded');
    expect(JSON.stringify(res.body)).not.toContain('PRIVATE KEY');
  });
});
