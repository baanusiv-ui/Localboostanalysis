import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../server/app.js';
import { healthResponseSchema, readinessResponseSchema } from '../../shared/contracts/api.js';

describe('API v1 Foundation Endpoints', () => {
  const app = createApp();

  it('GET /api/v1/health returns 200 with valid schema and correlation ID', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-correlation-id']).toBeTruthy();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');

    const parsed = healthResponseSchema.safeParse(res.body);
    expect(parsed.success).toBe(true);
  });

  it('GET /api/v1/readiness accurately reports unconfigured dependencies as 503 degraded', async () => {
    const res = await request(app).get('/api/v1/readiness');
    expect(res.status).toBe(503);

    const parsed = readinessResponseSchema.safeParse(res.body);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.status).toBe('degraded');
      expect(parsed.data.dependencies.firebaseAdmin.status).toBe('not_configured');
      expect(parsed.data.dependencies.aiRouter.status).toBe('not_configured');
      expect(parsed.data.dependencies.makeEu2.status).toBe('not_configured');
    }
  });

  it('returns 404 JSON for unknown routes', async () => {
    const res = await request(app).get('/api/v1/non-existent');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
