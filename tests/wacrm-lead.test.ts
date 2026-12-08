import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import {
  createWacrmLeadRouter,
  InMemoryLeadRateLimiterStore,
  normalizeE164Phone,
  validateLeadPayload,
} from '../src/routes/wacrm-lead.ts';

async function startTestServer(router: express.Router) {
  const app = express();
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as any).rawBody = buf;
      },
    })
  );
  app.use('/api/wacrm', router);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

test('normalizeE164Phone & validateLeadPayload reject invalid phones and empty messages', () => {
  assert.equal(normalizeE164Phone('9843677065'), null);
  assert.equal(normalizeE164Phone('+0123456789'), null);
  assert.equal(normalizeE164Phone('+91 98436-77065'), '+919843677065');

  const badPhone = validateLeadPayload({
    name: 'Karthik',
    phone: '9843677065',
    message: 'Hello',
  });
  assert.equal(badPhone.ok, false);
  if (!badPhone.ok) assert.equal(badPhone.field, 'phone');

  const emptyMsg = validateLeadPayload({
    name: 'Karthik',
    phone: '+919843677065',
    message: '   ',
  });
  assert.equal(emptyMsg.ok, false);
  if (!emptyMsg.ok) assert.equal(emptyMsg.field, 'message');
});

test('POST /api/wacrm/lead rejects invalid phone and empty message with 400', async () => {
  const router = createWacrmLeadRouter({
    env: {
      WACRM_BASE_URL: 'https://crm.example.com',
      WACRM_API_KEY: 'test-key-placeholder',
    },
    fetchImpl: async () => {
      throw new Error('Upstream fetch should not be called on invalid input');
    },
  });
  const srv = await startTestServer(router);
  try {
    const resPhone = await fetch(`${srv.baseUrl}/api/wacrm/lead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Arun', phone: '9876543210', message: 'Menu inquiry' }),
    });
    assert.equal(resPhone.status, 400);
    const bodyPhone = (await resPhone.json()) as any;
    assert.equal(bodyPhone.ok, false);
    assert.equal(bodyPhone.field, 'phone');

    const resMsg = await fetch(`${srv.baseUrl}/api/wacrm/lead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Arun', phone: '+919876543210', message: '' }),
    });
    assert.equal(resMsg.status, 400);
    const bodyMsg = (await resMsg.json()) as any;
    assert.equal(bodyMsg.ok, false);
    assert.equal(bodyMsg.field, 'message');
  } finally {
    await srv.close();
  }
});

test('POST /api/wacrm/lead enforces oversized body cap (413) and per-IP rate limiting (429)', async () => {
  const router = createWacrmLeadRouter({
    env: {
      WACRM_BASE_URL: 'https://crm.example.com',
      WACRM_API_KEY: 'test-key-placeholder',
    },
    rateLimiter: new InMemoryLeadRateLimiterStore(),
    rateLimitMax: 2,
    rateLimitWindowMs: 60_000,
    maxBodyBytes: 512,
    fetchImpl: async () =>
      new Response(JSON.stringify({ id: 'contact_1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  const srv = await startTestServer(router);
  try {
    const huge = await fetch(`${srv.baseUrl}/api/wacrm/lead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Arun',
        phone: '+919876543210',
        message: 'A'.repeat(1000),
      }),
    });
    assert.equal(huge.status, 413);

    const payload = JSON.stringify({
      name: 'Arun',
      phone: '+919876543210',
      message: 'Hi there',
    });

    const r1 = await fetch(`${srv.baseUrl}/api/wacrm/lead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });
    assert.equal(r1.status, 200);

    const r2 = await fetch(`${srv.baseUrl}/api/wacrm/lead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });
    assert.equal(r2.status, 200);

    const r3 = await fetch(`${srv.baseUrl}/api/wacrm/lead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });
    assert.equal(r3.status, 429);
    assert.ok(Number(r3.headers.get('retry-after')) >= 1);
  } finally {
    await srv.close();
  }
});

test('POST /api/wacrm/lead calls mocked whcrm /contacts (tagged website-lead) and /messages with Bearer key', async () => {
  const calls: Array<{ url: string; auth: string | null; body: any }> = [];

  const router = createWacrmLeadRouter({
    env: {
      WACRM_BASE_URL: 'https://crm.example.com',
      WACRM_API_KEY: 'secret-crm-token',
      WIDGET_ORIGIN: 'https://96degree.co.in',
    },
    fetchImpl: async (url, init) => {
      const headers = new Headers(init?.headers);
      const parsedBody = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url: String(url), auth: headers.get('authorization'), body: parsedBody });
      if (String(url).endsWith('/api/v1/contacts')) {
        return new Response(JSON.stringify({ id: 'cnt_42' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ id: 'msg_99', status: 'queued' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  const srv = await startTestServer(router);
  try {
    // Disallowed cross-origin fails closed
    const blocked = await fetch(`${srv.baseUrl}/api/wacrm/lead`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example.net' },
    });
    assert.equal(blocked.status, 403);

    // Allowed WIDGET_ORIGIN succeeds
    const res = await fetch(`${srv.baseUrl}/api/wacrm/lead`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://96degree.co.in',
      },
      body: JSON.stringify({
        name: 'Divya',
        phone: '+91 98436 77065',
        message: 'Do you accept bulk filter coffee orders?',
        page: 'https://96degree.co.in/web',
      }),
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://96degree.co.in');
    const json = (await res.json()) as any;
    assert.equal(json.ok, true);
    assert.equal(json.mode, 'message_sent');
    assert.equal(json.contactId, 'cnt_42');
    assert.equal(json.tag, 'website-lead');

    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, 'https://crm.example.com/api/v1/contacts');
    assert.equal(calls[0].auth, 'Bearer secret-crm-token');
    assert.deepEqual(calls[0].body.tags, ['website-lead']);
    assert.equal(calls[0].body.phone, '+919843677065');

    assert.equal(calls[1].url, 'https://crm.example.com/api/v1/messages');
    assert.equal(calls[1].auth, 'Bearer secret-crm-token');
    assert.equal(calls[1].body.to, '+919843677065');
    assert.equal(calls[1].body.type, 'text');
    assert.match(calls[1].body.text, /bulk filter coffee orders/i);
  } finally {
    await srv.close();
  }
});

test('POST /api/wacrm/lead uses WHATSAPP_LEAD_TEMPLATE when set and gracefully falls back on 24-hour window rejection', async () => {
  // 1) Template path
  const tplCalls: any[] = [];
  const tplRouter = createWacrmLeadRouter({
    env: {
      WACRM_BASE_URL: 'https://crm.example.com',
      WACRM_API_KEY: 'secret-crm-token',
      WHATSAPP_LEAD_TEMPLATE: 'website_lead_welcome',
      WHATSAPP_LEAD_TEMPLATE_LANG: 'en',
    },
    fetchImpl: async (url, init) => {
      tplCalls.push({ url: String(url), body: JSON.parse(String(init?.body || '{}')) });
      return new Response(JSON.stringify({ id: 'ok_1' }), { status: 200 });
    },
  });
  const tplSrv = await startTestServer(tplRouter);
  try {
    const res = await fetch(`${tplSrv.baseUrl}/api/wacrm/lead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Meena',
        phone: '+919843677065',
        message: 'Is Valayapatty cafe open today?',
      }),
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as any;
    assert.equal(data.ok, true);
    assert.equal(data.mode, 'template_sent');
    assert.equal(tplCalls[1].body.type, 'template');
    assert.equal(tplCalls[1].body.template.name, 'website_lead_welcome');
  } finally {
    await tplSrv.close();
  }

  // 2) 24-hour window fallback when no template is configured
  const fallbackRouter = createWacrmLeadRouter({
    env: {
      WACRM_BASE_URL: 'https://crm.example.com',
      WACRM_API_KEY: 'secret-crm-token',
    },
    fetchImpl: async (url) => {
      if (String(url).endsWith('/api/v1/contacts')) {
        return new Response(JSON.stringify({ id: 'cnt_window' }), { status: 201 });
      }
      return new Response(
        JSON.stringify({
          error: 'Meta 131047: Re-engagement message required outside 24-hour window',
        }),
        { status: 422 }
      );
    },
  });
  const fbSrv = await startTestServer(fallbackRouter);
  try {
    const res = await fetch(`${fbSrv.baseUrl}/api/wacrm/lead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Suresh',
        phone: '+919843677065',
        message: 'Need table for 6 tonight',
      }),
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as any;
    assert.equal(data.ok, true);
    assert.equal(data.mode, 'contact_captured_24h_window');
    assert.equal(data.contactId, 'cnt_window');
    assert.equal(data.tag, 'website-lead');
  } finally {
    await fbSrv.close();
  }
});

test('POST /api/wacrm/lead tags POS receipt inquiries with pos-receipt and includes receipt number', async () => {
  const calls: Array<{ url: string; body: any }> = [];
  const router = createWacrmLeadRouter({
    env: {
      WACRM_BASE_URL: 'https://crm.example.com',
      WACRM_API_KEY: 'secret-crm-token',
    },
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body || '{}')) });
      return new Response(JSON.stringify({ id: 'cnt_receipt_1' }), { status: 200 });
    },
  });
  const srv = await startTestServer(router);
  try {
    const res = await fetch(`${srv.baseUrl}/api/wacrm/lead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Lakshmi',
        phone: '+919843677065',
        message: 'Loved the filter coffee! Can I order a flask tomorrow?',
        source: 'pos-receipt',
        receiptNumber: 'PBOS-2026-0042',
        page: 'https://96degree.co.in/receipt/0123456789abcdef0123456789abcdef',
      }),
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as any;
    assert.equal(data.ok, true);
    assert.deepEqual(data.tags, ['website-lead', 'pos-receipt']);
    assert.deepEqual(calls[0].body.tags, ['website-lead', 'pos-receipt']);
    assert.match(calls[1].body.text, /Receipt: PBOS-2026-0042/);
    assert.equal(calls[1].body.metadata.source, 'pos-receipt');
    assert.equal(calls[1].body.metadata.receiptNumber, 'PBOS-2026-0042');
  } finally {
    await srv.close();
  }
});
