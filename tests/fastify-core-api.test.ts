import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { buildFastifyApp } from '../src/fastify/app.ts';

const TEST_JWT_CONFIG = {
  accessSecret: randomBytes(32).toString('hex'),
  refreshSecret: randomBytes(32).toString('hex'),
};

test('Fastify /api/v1/auth lifecycle: register, login, /me, refresh rotation, reuse detection, logout', async () => {
  const app = await buildFastifyApp({
    jwtConfig: TEST_JWT_CONFIG,
    enableRateLimit: false,
  });

  try {
    // Health endpoint
    const health = await app.inject({ method: 'GET', url: '/api/v1/health' });
    assert.equal(health.statusCode, 200);
    assert.equal(health.json().status, 'ok');

    // Reject weak password
    const weakReg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'owner@tenant-a.test',
        password: 'weakpassword',
        name: 'Owner A',
      },
    });
    assert.equal(weakReg.statusCode, 400);

    // Reject unknown body properties (additionalProperties: false)
    const extraFieldReg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'owner@tenant-a.test',
        password: 'StrongPassword123',
        name: 'Owner A',
        role: 'owner',
      },
    });
    assert.equal(extraFieldReg.statusCode, 400);

    // Register Tenant A owner
    const regRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'owner@tenant-a.test',
        password: 'StrongPassword123',
        name: 'Owner A',
        organisationName: 'Paanagam Hospitality',
      },
    });
    assert.equal(regRes.statusCode, 201);
    const regBody = regRes.json();
    assert.equal(regBody.user.email, 'owner@tenant-a.test');
    assert.equal(regBody.user.passwordHash, undefined);
    assert.equal(regBody.organisation.name, 'Paanagam Hospitality');
    assert.equal(regBody.membership.role, 'owner');
    assert.ok(regBody.session.accessToken);
    assert.ok(regBody.session.refreshToken);

    // Reject duplicate email registration
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'OWNER@tenant-a.test',
        password: 'StrongPassword123',
        name: 'Duplicate',
      },
    });
    assert.equal(dupRes.statusCode, 409);

    // Unauthenticated /me fails with 401
    const unauthMe = await app.inject({ method: 'GET', url: '/api/v1/auth/me' });
    assert.equal(unauthMe.statusCode, 401);

    // Authenticated /me succeeds
    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { Authorization: `Bearer ${regBody.session.accessToken}` },
    });
    assert.equal(meRes.statusCode, 200);
    assert.equal(meRes.json().organisations.length, 1);
    assert.equal(meRes.json().organisations[0].role, 'owner');

    // Login with unknown email fails with generic 401 (constant-time path)
    const unknownLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: 'nonexistent@tenant-a.test',
        password: 'WrongPassword999',
      },
    });
    assert.equal(unknownLogin.statusCode, 401);

    // Login with wrong password fails
    const badLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: 'owner@tenant-a.test',
        password: 'WrongPassword999',
      },
    });
    assert.equal(badLogin.statusCode, 401);

    // Login with valid password creates fresh session
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: 'owner@tenant-a.test',
        password: 'StrongPassword123',
      },
    });
    assert.equal(loginRes.statusCode, 200);
    const loginSession = loginRes.json().session;

    // Rotate refresh token
    const refreshRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: loginSession.refreshToken },
    });
    assert.equal(refreshRes.statusCode, 200);
    const rotatedSession = refreshRes.json().session;
    assert.notEqual(rotatedSession.id, loginSession.id);

    // Reusing old refresh token triggers family revocation
    const reuseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: loginSession.refreshToken },
    });
    assert.equal(reuseRes.statusCode, 401);

    // Access token from the compromised family is now immediately rejected
    const revokedAccessCheck = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { Authorization: `Bearer ${rotatedSession.accessToken}` },
    });
    assert.equal(revokedAccessCheck.statusCode, 401);

    // Logout revokes the registration session
    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { Authorization: `Bearer ${regBody.session.accessToken}` },
      payload: {},
    });
    assert.equal(logoutRes.statusCode, 200);

    const postLogoutMe = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { Authorization: `Bearer ${regBody.session.accessToken}` },
    });
    assert.equal(postLogoutMe.statusCode, 401);
  } finally {
    await app.close();
  }
});

test('Fastify /api/v1/organisations enforces strict multi-tenant isolation and RBAC', async () => {
  const app = await buildFastifyApp({
    jwtConfig: TEST_JWT_CONFIG,
    enableRateLimit: false,
  });

  try {
    // Register Tenant A Owner
    const tenantA = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: 'owner-a@example.test',
          password: 'StrongPassword123',
          name: 'Tenant A Owner',
          organisationName: 'Tenant A Foods',
        },
      })
    ).json();

    // Register Tenant B Owner
    const tenantB = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: 'owner-b@example.test',
          password: 'StrongPassword123',
          name: 'Tenant B Owner',
          organisationName: 'Tenant B Kitchen',
        },
      })
    ).json();

    // Register an operator user
    const staffUser = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: 'staff@example.test',
          password: 'StrongPassword123',
          name: 'Operations Staff',
          organisationName: 'Staff Personal Org',
        },
      })
    ).json();

    const orgAId = tenantA.organisation.id;
    const orgBId = tenantB.organisation.id;

    // Unsafe website URL is rejected
    const badWebsiteRes = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${orgAId}/restaurants`,
      headers: { Authorization: `Bearer ${tenantA.session.accessToken}` },
      payload: {
        name: 'Unsafe Link Test',
        website: 'javascript:alert(1)',
      },
    });
    assert.equal(badWebsiteRes.statusCode, 400);

    // Tenant A creates a restaurant in Org A
    const createRestA = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${orgAId}/restaurants`,
      headers: {
        Authorization: `Bearer ${tenantA.session.accessToken}`,
        'X-Organisation-Id': String(orgAId),
      },
      payload: {
        name: 'Valayapatty Flagship',
        cuisineCategories: ['South Indian', 'Filter Coffee'],
        serviceArea: 'Namakkal',
        website: 'https://paanagam.example.test',
      },
    });
    assert.equal(createRestA.statusCode, 201);
    const restA = createRestA.json().restaurant;
    assert.equal(restA.organisationId, orgAId);

    // Header mismatch on Tenant A request is rejected with 403
    const mismatchRes = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${orgAId}/restaurants`,
      headers: {
        Authorization: `Bearer ${tenantA.session.accessToken}`,
        'X-Organisation-Id': String(orgBId),
      },
    });
    assert.equal(mismatchRes.statusCode, 403);

    // Cross-tenant isolation: Tenant B cannot view Org A, its members, or its restaurants
    const crossOrgGet = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${orgAId}`,
      headers: { Authorization: `Bearer ${tenantB.session.accessToken}` },
    });
    assert.equal(crossOrgGet.statusCode, 403);

    const crossMembersGet = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${orgAId}/members`,
      headers: { Authorization: `Bearer ${tenantB.session.accessToken}` },
    });
    assert.equal(crossMembersGet.statusCode, 403);

    const crossRestGet = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${orgAId}/restaurants/${restA.id}`,
      headers: { Authorization: `Bearer ${tenantB.session.accessToken}` },
    });
    assert.equal(crossRestGet.statusCode, 403);

    // Cross-tenant restaurant ID queried under Org B returns 404 (not found in Org B)
    const crossRestUnderOrgB = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${orgBId}/restaurants/${restA.id}`,
      headers: { Authorization: `Bearer ${tenantB.session.accessToken}` },
    });
    assert.equal(crossRestUnderOrgB.statusCode, 404);

    // Tenant A adds staff user as manager
    const addMgr = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${orgAId}/members`,
      headers: { Authorization: `Bearer ${tenantA.session.accessToken}` },
      payload: {
        email: 'staff@example.test',
        role: 'manager',
      },
    });
    assert.equal(addMgr.statusCode, 201);
    const mgrMember = addMgr.json().member;

    // Manager can read Org A and update restaurant, but CANNOT change billing plan or grant owner role
    const mgrPlanAttempt = await app.inject({
      method: 'PATCH',
      url: `/api/v1/organisations/${orgAId}`,
      headers: { Authorization: `Bearer ${staffUser.session.accessToken}` },
      payload: { plan: 'enterprise' },
    });
    assert.equal(mgrPlanAttempt.statusCode, 403);

    const mgrPromoteOwnerAttempt = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${orgAId}/members`,
      headers: { Authorization: `Bearer ${staffUser.session.accessToken}` },
      payload: { email: 'owner-b@example.test', role: 'owner' },
    });
    assert.equal(mgrPromoteOwnerAttempt.statusCode, 403);

    const mgrUpdateRest = await app.inject({
      method: 'PATCH',
      url: `/api/v1/organisations/${orgAId}/restaurants/${restA.id}`,
      headers: { Authorization: `Bearer ${staffUser.session.accessToken}` },
      payload: { serviceArea: 'Namakkal & Salem Highway' },
    });
    assert.equal(mgrUpdateRest.statusCode, 200);
    assert.equal(mgrUpdateRest.json().restaurant.serviceArea, 'Namakkal & Salem Highway');

    // Last active owner cannot demote themselves
    const selfDemote = await app.inject({
      method: 'PATCH',
      url: `/api/v1/organisations/${orgAId}/members/${tenantA.membership.id}`,
      headers: { Authorization: `Bearer ${tenantA.session.accessToken}` },
      payload: { role: 'manager' },
    });
    assert.equal(selfDemote.statusCode, 400);

    // Owner can suspend manager; suspended member immediately loses access
    const suspendMgr = await app.inject({
      method: 'PATCH',
      url: `/api/v1/organisations/${orgAId}/members/${mgrMember.id}`,
      headers: { Authorization: `Bearer ${tenantA.session.accessToken}` },
      payload: { status: 'suspended' },
    });
    assert.equal(suspendMgr.statusCode, 200);

    const suspendedAccess = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${orgAId}`,
      headers: { Authorization: `Bearer ${staffUser.session.accessToken}` },
    });
    assert.equal(suspendedAccess.statusCode, 403);
  } finally {
    await app.close();
  }
});

test('Fastify IAM enforces granular allow/deny permission overrides, anti-escalation, and outlet scoping', async () => {
  const app = await buildFastifyApp({
    jwtConfig: TEST_JWT_CONFIG,
    enableRateLimit: false,
  });

  try {
    const owner = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: 'iam-owner@example.test',
          password: 'StrongPassword123',
          name: 'IAM Owner',
          organisationName: 'IAM Foods Group',
        },
      })
    ).json();

    const operator = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: 'iam-operator@example.test',
          password: 'StrongPassword123',
          name: 'Outlet Operator',
        },
      })
    ).json();

    const manager = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: 'iam-manager@example.test',
          password: 'StrongPassword123',
          name: 'Regional Manager',
        },
      })
    ).json();

    const orgId = owner.organisation.id;

    // Permission catalog & caller effective permissions
    const catalogRes = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${orgId}/iam/permissions`,
      headers: { Authorization: `Bearer ${owner.session.accessToken}` },
    });
    assert.equal(catalogRes.statusCode, 200);
    assert.ok(catalogRes.json().catalog.length >= 20);
    assert.ok(catalogRes.json().roleDefaults.owner.includes('members:permissions.manage'));

    const ownerIamMe = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${orgId}/iam/me`,
      headers: { Authorization: `Bearer ${owner.session.accessToken}` },
    });
    assert.equal(ownerIamMe.statusCode, 200);
    assert.ok(ownerIamMe.json().effectivePermissions.includes('org:billing.manage'));

    // Create 2 outlets in the same organisation
    const rest1 = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/organisations/${orgId}/restaurants`,
        headers: { Authorization: `Bearer ${owner.session.accessToken}` },
        payload: { name: 'Namakkal Central' },
      })
    ).json().restaurant;

    const rest2 = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/organisations/${orgId}/restaurants`,
        headers: { Authorization: `Bearer ${owner.session.accessToken}` },
        payload: { name: 'Salem Junction' },
      })
    ).json().restaurant;

    // Add operator scoped strictly to rest1
    const opMember = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/organisations/${orgId}/members`,
        headers: { Authorization: `Bearer ${owner.session.accessToken}` },
        payload: {
          email: 'iam-operator@example.test',
          role: 'operator',
          assignedOutletIds: [String(rest1.id)],
        },
      })
    ).json().member;

    const mgrMember = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/organisations/${orgId}/members`,
        headers: { Authorization: `Bearer ${owner.session.accessToken}` },
        payload: {
          email: 'iam-manager@example.test',
          role: 'manager',
        },
      })
    ).json().member;

    // Outlet-scoped operator sees ONLY rest1 in list, can read rest1, gets 403 on rest2
    const opListRest = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${orgId}/restaurants`,
      headers: { Authorization: `Bearer ${operator.session.accessToken}` },
    });
    assert.equal(opListRest.statusCode, 200);
    assert.deepEqual(
      opListRest.json().restaurants.map((r: any) => r.id),
      [rest1.id]
    );

    const opReadRest2 = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${orgId}/restaurants/${rest2.id}`,
      headers: { Authorization: `Bearer ${operator.session.accessToken}` },
    });
    assert.equal(opReadRest2.statusCode, 403);

    // Operator lacks restaurants:update by default
    const opPatchBefore = await app.inject({
      method: 'PATCH',
      url: `/api/v1/organisations/${orgId}/restaurants/${rest1.id}`,
      headers: { Authorization: `Bearer ${operator.session.accessToken}` },
      payload: { serviceArea: 'Namakkal Town' },
    });
    assert.equal(opPatchBefore.statusCode, 403);

    // Manager cannot edit permission overrides (lacks members:permissions.manage)
    const mgrOverrideAttempt = await app.inject({
      method: 'PUT',
      url: `/api/v1/organisations/${orgId}/members/${opMember.id}/permissions`,
      headers: { Authorization: `Bearer ${manager.session.accessToken}` },
      payload: {
        overrides: [{ permission: 'restaurants:update', effect: 'allow' }],
      },
    });
    assert.equal(mgrOverrideAttempt.statusCode, 403);

    // Owner grants restaurants:update allow override to operator
    const grantOverride = await app.inject({
      method: 'PUT',
      url: `/api/v1/organisations/${orgId}/members/${opMember.id}/permissions`,
      headers: { Authorization: `Bearer ${owner.session.accessToken}` },
      payload: {
        overrides: [{ permission: 'restaurants:update', effect: 'allow' }],
      },
    });
    assert.equal(grantOverride.statusCode, 200);
    assert.ok(grantOverride.json().effectivePermissions.includes('restaurants:update'));

    // Operator can now update assigned rest1, but still gets 403 on unassigned rest2
    const opPatchRest1 = await app.inject({
      method: 'PATCH',
      url: `/api/v1/organisations/${orgId}/restaurants/${rest1.id}`,
      headers: { Authorization: `Bearer ${operator.session.accessToken}` },
      payload: { serviceArea: 'Namakkal Town' },
    });
    assert.equal(opPatchRest1.statusCode, 200);

    const opPatchRest2 = await app.inject({
      method: 'PATCH',
      url: `/api/v1/organisations/${orgId}/restaurants/${rest2.id}`,
      headers: { Authorization: `Bearer ${operator.session.accessToken}` },
      payload: { serviceArea: 'Salem Town' },
    });
    assert.equal(opPatchRest2.statusCode, 403);

    // Explicit DENY override revokes base role capability from manager
    const denyMgrCreate = await app.inject({
      method: 'PUT',
      url: `/api/v1/organisations/${orgId}/members/${mgrMember.id}/permissions`,
      headers: { Authorization: `Bearer ${owner.session.accessToken}` },
      payload: {
        overrides: [
          { permission: 'restaurants:create', effect: 'deny' },
          { permission: 'members:permissions.manage', effect: 'allow' },
        ],
      },
    });
    assert.equal(denyMgrCreate.statusCode, 200);
    assert.ok(!denyMgrCreate.json().effectivePermissions.includes('restaurants:create'));

    const mgrCreateDenied = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${orgId}/restaurants`,
      headers: { Authorization: `Bearer ${manager.session.accessToken}` },
      payload: { name: 'Should Be Denied' },
    });
    assert.equal(mgrCreateDenied.statusCode, 403);

    // Anti-privilege-escalation: manager with delegated members:permissions.manage CANNOT grant org:billing.manage
    const escalationAttempt = await app.inject({
      method: 'PUT',
      url: `/api/v1/organisations/${orgId}/members/${opMember.id}/permissions`,
      headers: { Authorization: `Bearer ${manager.session.accessToken}` },
      payload: {
        overrides: [{ permission: 'org:billing.manage', effect: 'allow' }],
      },
    });
    assert.equal(escalationAttempt.statusCode, 403);

    // Anti-lockout: sole owner cannot revoke own members:permissions.manage
    const selfLockout = await app.inject({
      method: 'PUT',
      url: `/api/v1/organisations/${orgId}/members/${owner.membership.id}/permissions`,
      headers: { Authorization: `Bearer ${owner.session.accessToken}` },
      payload: {
        overrides: [{ permission: 'members:permissions.manage', effect: 'deny' }],
      },
    });
    assert.equal(selfLockout.statusCode, 400);
  } finally {
    await app.close();
  }
});

test('Fastify IAM handles sessions, password rotation, invitations, and tenant-scoped audit logs', async () => {
  const app = await buildFastifyApp({
    jwtConfig: TEST_JWT_CONFIG,
    enableRateLimit: false,
  });

  try {
    const owner = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: 'owner-sec@example.test',
          password: 'InitialPassword123',
          name: 'Security Owner',
          organisationName: 'Secure Kitchen Org',
        },
      })
    ).json();

    // Create a second session for owner
    const secondLogin = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          email: 'owner-sec@example.test',
          password: 'InitialPassword123',
        },
      })
    ).json();

    const invitee = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: 'invitee@example.test',
          password: 'InviteePassword123',
          name: 'Invited Member',
        },
      })
    ).json();

    const outsider = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: 'outsider@example.test',
          password: 'OutsiderPassword123',
          name: 'Outsider',
        },
      })
    ).json();

    // List sessions redacts refreshTokenHash and marks current session
    const sessionsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/sessions',
      headers: { Authorization: `Bearer ${owner.session.accessToken}` },
    });
    assert.equal(sessionsRes.statusCode, 200);
    const sessions = sessionsRes.json().sessions;
    assert.equal(sessions.length, 2);
    assert.equal(sessions[0].refreshTokenHash, undefined);
    assert.ok(sessions.some((s: any) => s.id === owner.session.id && s.isCurrent === true));

    // Outsider cannot revoke owner's session (404 to avoid probing)
    const crossSessionRevoke = await app.inject({
      method: 'DELETE',
      url: `/api/v1/auth/sessions/${secondLogin.session.id}`,
      headers: { Authorization: `Bearer ${outsider.session.accessToken}` },
    });
    assert.equal(crossSessionRevoke.statusCode, 404);

    // Owner changes password: other sessions revoked, current session remains valid
    const changePwdRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      headers: { Authorization: `Bearer ${owner.session.accessToken}` },
      payload: {
        currentPassword: 'InitialPassword123',
        newPassword: 'RotatedPassword456',
      },
    });
    assert.equal(changePwdRes.statusCode, 200);

    const revokedSecondSession = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { Authorization: `Bearer ${secondLogin.session.accessToken}` },
    });
    assert.equal(revokedSecondSession.statusCode, 401);

    const currentSessionStillWorks = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { Authorization: `Bearer ${owner.session.accessToken}` },
    });
    assert.equal(currentSessionStillWorks.statusCode, 200);

    // Old password rejected; new password succeeds
    const oldPwdLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'owner-sec@example.test', password: 'InitialPassword123' },
    });
    assert.equal(oldPwdLogin.statusCode, 401);

    const newPwdLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'owner-sec@example.test', password: 'RotatedPassword456' },
    });
    assert.equal(newPwdLogin.statusCode, 200);

    // Owner invites invitee@example.test as viewer
    const orgId = owner.organisation.id;
    const createInvRes = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${orgId}/invitations`,
      headers: { Authorization: `Bearer ${owner.session.accessToken}` },
      payload: {
        email: 'invitee@example.test',
        role: 'viewer',
        expiresInHours: 24,
      },
    });
    assert.equal(createInvRes.statusCode, 201);
    const { invitation, inviteToken } = createInvRes.json();
    assert.equal(invitation.status, 'pending');
    assert.equal(invitation.tokenHash, undefined);
    assert.ok(inviteToken);

    // Outsider cannot accept an invitation bound to invitee@example.test
    const wrongEmailAccept = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/invitations/accept',
      headers: { Authorization: `Bearer ${outsider.session.accessToken}` },
      payload: { token: inviteToken },
    });
    assert.equal(wrongEmailAccept.statusCode, 403);

    // Invitee accepts invitation and joins org as viewer
    const acceptRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/invitations/accept',
      headers: { Authorization: `Bearer ${invitee.session.accessToken}` },
      payload: { token: inviteToken },
    });
    assert.equal(acceptRes.statusCode, 200);
    assert.equal(acceptRes.json().membership.role, 'viewer');
    assert.equal(acceptRes.json().invitation.status, 'accepted');

    // Re-accepting used invitation returns 409
    const duplicateAccept = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/invitations/accept',
      headers: { Authorization: `Bearer ${invitee.session.accessToken}` },
      payload: { token: inviteToken },
    });
    assert.equal(duplicateAccept.statusCode, 409);

    // Revoking an invitation blocks later acceptance (410 Gone)
    const secondInv = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/organisations/${orgId}/invitations`,
        headers: { Authorization: `Bearer ${owner.session.accessToken}` },
        payload: { email: 'outsider@example.test', role: 'operator' },
      })
    ).json();

    const revokeInv = await app.inject({
      method: 'DELETE',
      url: `/api/v1/organisations/${orgId}/invitations/${secondInv.invitation.id}`,
      headers: { Authorization: `Bearer ${owner.session.accessToken}` },
    });
    assert.equal(revokeInv.statusCode, 200);
    assert.equal(revokeInv.json().invitation.status, 'revoked');

    const acceptRevoked = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/invitations/accept',
      headers: { Authorization: `Bearer ${outsider.session.accessToken}` },
      payload: { token: secondInv.inviteToken },
    });
    assert.equal(acceptRevoked.statusCode, 410);

    // Tenant-scoped audit logs: owner can read; viewer lacks audit:read (403); outsider gets 403
    const ownerLogs = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${orgId}/iam/audit-logs`,
      headers: { Authorization: `Bearer ${owner.session.accessToken}` },
    });
    assert.equal(ownerLogs.statusCode, 200);
    const actions = ownerLogs.json().auditLogs.map((l: any) => l.action);
    assert.ok(actions.includes('iam.invitation.created'));
    assert.ok(actions.includes('iam.invitation.accepted'));
    assert.ok(actions.includes('iam.invitation.revoked'));

    const viewerLogs = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${orgId}/iam/audit-logs`,
      headers: { Authorization: `Bearer ${invitee.session.accessToken}` },
    });
    assert.equal(viewerLogs.statusCode, 403);

    const outsiderLogs = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${orgId}/iam/audit-logs`,
      headers: { Authorization: `Bearer ${outsider.session.accessToken}` },
    });
    assert.equal(outsiderLogs.statusCode, 403);
  } finally {
    await app.close();
  }
});

test('Fastify fallback health reports dependency failure and recovery without exposing errors', async () => {
  let available = false;
  const app = await buildFastifyApp({
    jwtConfig: TEST_JWT_CONFIG,
    enableRateLimit: false,
    readinessProbe: async () => {
      if (!available) throw new Error('internal dependency failure');
    },
  });
  try {
    const failed = await app.inject({ method: 'GET', url: '/api/v1/health' });
    assert.equal(failed.statusCode, 503);
    assert.equal(failed.json().status, 'unavailable');
    assert.doesNotMatch(failed.body, /internal dependency failure/);
    available = true;
    const recovered = await app.inject({ method: 'GET', url: '/api/v1/health' });
    assert.equal(recovered.statusCode, 200);
    assert.equal(recovered.json().status, 'ok');
  } finally {
    await app.close();
  }
});
