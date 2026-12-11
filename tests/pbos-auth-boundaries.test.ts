import assert from 'node:assert/strict';
import test from 'node:test';
import type { Response } from 'express';
import { adminAuth } from '../src/lib/firebase-admin.ts';
import { verifyOutletAccess } from '../src/lib/pbos-rbac.ts';
import { requireAuth, setAuthMemberResolverForTests, verifyRestaurantTenant, type AuthRequest } from '../src/middleware/auth.ts';

async function callAuth(headers: AuthRequest['headers']) {
  let status = 200;
  let body: unknown;
  let allowed = false;
  const req = { headers, query: {}, body: {} } as AuthRequest;
  const res = {
    status(value: number) { status = value; return this; },
    json(value: unknown) { body = value; return this; },
  } as Response;
  await requireAuth(req, res, () => { allowed = true; });
  return { status, body, allowed, req };
}

test('Firebase session rejection differs from infrastructure failure and recovers without bypass', async (t) => {
  let failure: string | null = null;
  let uid = 'firebase-bound-user';
  let tenant: string | undefined;
  const verify = t.mock.method(adminAuth, 'verifyIdToken', async () => {
    if (failure) throw Object.assign(new Error('internal Firebase detail'), { code: failure });
    return { uid, email_verified: true, email: 'member@example.invalid', firebase: { tenant } };
  });
  setAuthMemberResolverForTests(async () => ({
    organisationId: 7812, role: 'viewer', status: 'active',
    assignedOutletIds: ['outlet-one'], authorizedOutletIds: ['outlet-one'],
  }));
  t.after(() => setAuthMemberResolverForTests(null));
  for (const reason of ['auth/id-token-expired', 'auth/id-token-revoked', 'auth/user-disabled', 'auth/user-not-found', 'auth/invalid-uid']) {
    failure = reason;
    const result = await callAuth({ authorization: 'Bearer example-session' });
    assert.equal(result.status, 401, reason);
    assert.equal(result.allowed, false);
    assert.equal(result.req.user, undefined);
  }
  for (const reason of ['app/network-error', 'auth/internal-error', 'auth/insufficient-permission']) {
    failure = reason;
    const result = await callAuth({ authorization: 'Bearer example-session' });
    assert.equal(result.status, 503, reason);
    assert.deepEqual(result.body, { error: 'Session verification is temporarily unavailable.' });
    assert.equal(result.allowed, false);
  }
  failure = null;
  uid = 'invalid/uid';
  assert.equal((await callAuth({ authorization: 'Bearer example-session' })).status, 401);
  uid = 'firebase-bound-user';
  tenant = 'other-firebase-tenant';
  assert.equal((await callAuth({ authorization: 'Bearer example-session' })).status, 401);
  tenant = undefined;
  setAuthMemberResolverForTests(async () => { throw new Error('Private Firestore dependency detail'); });
  const membershipOutage = await callAuth({ authorization: 'Bearer example-session', 'x-organisation-id': '7812' });
  assert.equal(membershipOutage.status, 503);
  assert.equal(membershipOutage.allowed, false);
  assert.ok(!JSON.stringify(membershipOutage.body).includes('Private Firestore dependency detail'));
  setAuthMemberResolverForTests(async () => ({
    organisationId: 7812, role: 'viewer', status: 'active',
    assignedOutletIds: ['outlet-one'], authorizedOutletIds: ['outlet-one'],
  }));
  assert.equal((await callAuth({ authorization: 'Bearer example-session', 'x-organisation-id': '999' })).status, 403);
  const recovered = await callAuth({ authorization: 'Bearer example-session', 'x-organisation-id': '7812' });
  assert.equal(recovered.allowed, true);
  assert.equal(recovered.req.user?.uid, uid);
  assert.equal(recovered.req.memberRole, 'viewer');
  assert.deepEqual(recovered.req.authorizedOutletIds, ['outlet-one']);
  for (const [requestedOutletId, expected] of [['outlet-one', true], ['foreign-outlet', false]] as const) {
    assert.equal(verifyOutletAccess({
      requestedOutletId, role: recovered.req.memberRole,
      assignedOutletIds: recovered.req.assignedOutletIds,
      authorizedOutletIds: recovered.req.authorizedOutletIds,
    }).allowed, expected);
  }
  assert.ok(verify.mock.calls.every(({ arguments: args }) => args[1] === true));
});

test('a stalled Firebase verification returns 503 at the authorization deadline', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(adminAuth, 'verifyIdToken', () => new Promise(() => {}));
  const pending = callAuth({ authorization: 'Bearer example-session' });
  t.mock.timers.tick(5_000);
  const result = await pending;
  assert.equal(result.status, 503);
  assert.equal(result.allowed, false);
});

test('an email match alone cannot bootstrap ownership or grant an owner membership role', async (t) => {
  const oldEmail = process.env.PBOS_BOOTSTRAP_OWNER_EMAIL;
  process.env.PBOS_BOOTSTRAP_OWNER_EMAIL = 'owner@example.invalid';
  t.after(() => {
    if (oldEmail === undefined) delete process.env.PBOS_BOOTSTRAP_OWNER_EMAIL;
    else process.env.PBOS_BOOTSTRAP_OWNER_EMAIL = oldEmail;
    setAuthMemberResolverForTests(null);
  });
  t.mock.method(adminAuth, 'verifyIdToken', async () => ({
    uid: 'another-bound-user', email_verified: true, email: 'owner@example.invalid',
  }));
  setAuthMemberResolverForTests(async () => null);
  assert.equal((await callAuth({ authorization: 'Bearer example-session' })).status, 403);
  setAuthMemberResolverForTests(async () => ({
    organisationId: 7813, role: 'owner', status: 'active', ownerUid: 'different-user',
    assignedOutletIds: ['outlet-one'], authorizedOutletIds: ['outlet-one'],
  }));
  const membership = await callAuth({ authorization: 'Bearer example-session' });
  assert.equal(membership.allowed, true);
  assert.equal(membership.req.memberRole, 'administrator');
});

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
