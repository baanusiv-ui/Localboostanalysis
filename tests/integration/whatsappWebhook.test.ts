import crypto from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../server/app.js';

describe('WhatsApp Raw-Body Webhook Signature Verification', () => {
  const app = createApp();

  beforeEach(() => {
    process.env['META_APP_SECRET'] = 'test-meta-secret';
  });

  it('accepts valid sha256 signature over raw request bytes', async () => {
    const rawPayload = '{"object":"whatsapp_business_account","entry":[]}';
    const sig =
      'sha256=' +
      crypto.createHmac('sha256', 'test-meta-secret').update(rawPayload, 'utf8').digest('hex');

    const res = await request(app)
      .post('/api/v1/whatsapp/webhook')
      .set('Content-Type', 'application/json')
      .set('x-hub-signature-256', sig)
      .send(rawPayload);

    expect(res.status).toBe(200);
    expect(res.body.received).toBe(true);
  });

  it('rejects invalid signature with 401', async () => {
    const res = await request(app)
      .post('/api/v1/whatsapp/webhook')
      .set('Content-Type', 'application/json')
      .set('x-hub-signature-256', 'sha256=invalid')
      .send('{"object":"whatsapp_business_account"}');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_SIGNATURE');
  });
});
