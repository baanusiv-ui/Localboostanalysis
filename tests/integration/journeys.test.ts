import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/app.js';
import { env } from '../../server/config/env.js';
import * as firebaseAdmin from '../../server/integrations/firebaseAdmin.js';

describe('End-to-End Authenticated Module & Export Journeys', () => {
  const app = createApp();

  beforeEach(() => {
    vi.restoreAllMocks();
    env.OWNER_UID = 'owner-uid-123';
    env.OWNER_EMAIL = 'owner@paanagam.in';
  });

  it('blocks unauthenticated access to all protected intelligence routes', async () => {
    const routes = [
      '/api/v1/intelligence/executive',
      '/api/v1/intelligence/sales',
      '/api/v1/intelligence/finance',
      '/api/v1/intelligence/inventory',
      '/api/v1/intelligence/customers',
      '/api/v1/intelligence/digital-growth',
      '/api/v1/intelligence/whatsapp',
      '/api/v1/intelligence/ai-advisor',
      '/api/v1/intelligence/automations',
      '/api/v1/intelligence/reports/sales-performance/export.csv',
    ];

    for (const route of routes) {
      const res = await request(app).get(route);
      expect(res.status).toBe(401);
    }
  });

  it('serves authenticated owner requests and CSV report exports', async () => {
    vi.spyOn(firebaseAdmin, 'verifyFirebaseIdToken').mockResolvedValue({
      uid: 'owner-uid-123',
      email: 'owner@paanagam.in',
    } as never);

    const execRes = await request(app)
      .get('/api/v1/intelligence/executive?range=weekly')
      .set('Authorization', 'Bearer valid-owner-token');
    expect(execRes.status).toBe(200);
    expect(execRes.body.range.range).toBe('weekly');

    const csvRes = await request(app)
      .get('/api/v1/intelligence/reports/sales-performance/export.csv')
      .set('Authorization', 'Bearer valid-owner-token');
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('reportType,metric,value');
  });
});
