import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/app.js';
import { env } from '../../server/config/env.js';
import * as firebaseAdmin from '../../server/integrations/firebaseAdmin.js';

describe('Owner-Only Authentication & Fail-Closed Authorization', () => {
  const app = createApp();

  beforeEach(() => {
    vi.restoreAllMocks();
    env.OWNER_UID = 'owner-uid-123';
    env.OWNER_EMAIL = 'owner@paanagam.in';
  });

  it('fails closed with 503 when OWNER_UID is not configured', async () => {
    env.OWNER_UID = '';
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer some-token');

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('AUTH_UNCONFIGURED');
  });

  it('rejects missing Authorization header with 401', async () => {
    const res = await request(app).get('/api/v1/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects invalid token with 401', async () => {
    vi.spyOn(firebaseAdmin, 'verifyFirebaseIdToken').mockRejectedValue(
      new Error('Decoding Firebase ID token failed'),
    );

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer invalid-token');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects expired token with 401', async () => {
    vi.spyOn(firebaseAdmin, 'verifyFirebaseIdToken').mockRejectedValue({
      code: 'auth/id-token-expired',
      message: 'Token expired',
    });

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer expired-token');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects revoked token with 401', async () => {
    vi.spyOn(firebaseAdmin, 'verifyFirebaseIdToken').mockRejectedValue({
      code: 'auth/id-token-revoked',
      message: 'Token revoked',
    });

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer revoked-token');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects non-owner UID with 403 FORBIDDEN', async () => {
    vi.spyOn(firebaseAdmin, 'verifyFirebaseIdToken').mockResolvedValue({
      uid: 'other-user-999',
      email: 'other@example.com',
    } as never);

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer non-owner-token');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('allows verified owner token with 200 and org/outlet context', async () => {
    vi.spyOn(firebaseAdmin, 'verifyFirebaseIdToken').mockResolvedValue({
      uid: 'owner-uid-123',
      email: 'owner@paanagam.in',
    } as never);

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer valid-owner-token');

    expect(res.status).toBe(200);
    expect(res.body.owner).toEqual({
      uid: 'owner-uid-123',
      email: 'owner@paanagam.in',
      orgId: 'paanagam-cafe',
      outletId: 'valayapatty-namakkal',
    });
  });
});
