import assert from 'node:assert/strict';
import test from 'node:test';
import type { Response } from 'express';
import { adminAuth } from '../src/lib/firebase-admin.ts';
import { requireAuth, verifyRestaurantTenant, type AuthRequest } from '../src/middleware/auth.ts';

test('protected requests fail closed when session revocation cannot be checked', async (t) => {
  const verify = t.mock.method(adminAuth, 'verifyIdToken', async () => {
    throw Object.assign(new Error('internal authorization details'), { code: 'auth/insufficient-permission' });
  });
  let code = 0;
  let body: unknown;
  const res = {
    status(status: number) { code = status; return this; },
    json(value: unknown) { body = value; return this; },
  } as Response;
  await requireAuth({ headers: { authorization: 'Bearer example-session' } } as AuthRequest, res, () => {
    assert.fail('Protected request continued without a revocation check');
  });
  assert.equal(code, 503);
  assert.deepEqual(body, { error: 'Session verification is temporarily unavailable.' });
  assert.deepEqual(verify.mock.calls.map((call) => call.arguments), [['example-session', true]]);
});

test('tenant lookup cannot use another caller’s successful Firestore read', async (t) => {
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const canRead = new Headers(init.headers).get('authorization') === 'Bearer entitled-session';
    return canRead
      ? Response.json({ fields: { organisationId: { integerValue: '12' } } })
      : Response.json({}, { status: 403 });
  });
  assert.deepEqual(await verifyRestaurantTenant(9876544, 12, 'entitled-session'), { organisationId: 12 });
  assert.equal(await verifyRestaurantTenant(9876544, 12, 'unentitled-session'), null);
  assert.equal(await verifyRestaurantTenant(9876544, 99, 'entitled-session'), null);
});
