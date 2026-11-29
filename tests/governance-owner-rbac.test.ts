import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  INVITABLE_ROLES,
  OwnerPermissionError,
  createOwnerGuardedAction,
  isOwnerRole,
  validateInviteMemberInput,
} from '../src/lib/governance-permissions.ts';
import { requireRole, type AuthRequest } from '../src/middleware/auth.ts';

test('1. Owner permission check wrapper allows only owner role to trigger user addition API calls', async () => {
  assert.equal(isOwnerRole('owner'), true);
  assert.equal(isOwnerRole('manager'), false);
  assert.equal(isOwnerRole('operator'), false);
  assert.equal(isOwnerRole('viewer'), false);

  let apiCalls = 0;
  const mockInviteApi = async (email: string, role: string) => {
    apiCalls += 1;
    return { ok: true, email, role };
  };

  for (const deniedRole of ['manager', 'operator', 'viewer'] as const) {
    const guarded = createOwnerGuardedAction(deniedRole, mockInviteApi);
    await assert.rejects(
      () => guarded('newuser@paanagam.app', 'viewer'),
      (err: unknown) => {
        assert.ok(err instanceof OwnerPermissionError);
        assert.equal(err.code, 'OWNER_ROLE_REQUIRED');
        assert.equal(err.attemptedRole, deniedRole);
        return true;
      }
    );
  }
  assert.equal(apiCalls, 0, 'Non-owners must never trigger the user addition API');

  const ownerGuarded = createOwnerGuardedAction('owner', mockInviteApi);
  const result = await ownerGuarded('manager@paanagam.app', 'manager');
  assert.equal(apiCalls, 1);
  assert.deepEqual(result, { ok: true, email: 'manager@paanagam.app', role: 'manager' });
});

test('2. Invite validation supports all PBOS invitable roles + legacy roles and blocks invalid/duplicate/owner escalation inputs', () => {
  assert.deepEqual(
    [...INVITABLE_ROLES],
    ['administrator', 'manager', 'cashier', 'kitchen_staff', 'marketing_staff', 'customer', 'operator', 'viewer']
  );

  for (const role of ['administrator', 'manager', 'cashier', 'kitchen_staff', 'marketing_staff', 'customer', 'operator', 'viewer']) {
    const res = validateInviteMemberInput({
      email: `  Test.${role}@Paanagam.app `,
      displayName: `Test ${role}`,
      role,
      existingEmails: ['existing@paanagam.app'],
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.payload.email, `test.${role}@paanagam.app`);
      assert.equal(res.payload.role, role);
    }
  }

  const badEmail = validateInviteMemberInput({ email: 'not-an-email', role: 'viewer' });
  assert.equal(badEmail.ok, false);

  const ownerEscalation = validateInviteMemberInput({ email: 'staff@paanagam.app', role: 'owner' });
  assert.equal(ownerEscalation.ok, false);

  const duplicate = validateInviteMemberInput({
    email: 'EXISTING@paanagam.app',
    role: 'operator',
    existingEmails: ['existing@paanagam.app'],
  });
  assert.equal(duplicate.ok, false);
});

test('3. Express requireRole([owner]) middleware returns 403 for non-owner roles and passes owner', () => {
  const middleware = requireRole(['owner']);

  for (const role of ['manager', 'cashier', 'kitchen_staff', 'marketing_staff', 'customer', 'operator', 'viewer'] as const) {
    let statusCode = 0;
    let body: any = null;
    let nextCalled = false;

    const req = { memberRole: role } as AuthRequest;
    const res = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: unknown) {
        body = payload;
        return this;
      },
    } as any;

    middleware(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(statusCode, 403);
    assert.match(String(body?.error || ''), /Forbidden/);
  }

  let ownerNextCalled = false;
  middleware({ memberRole: 'owner' } as AuthRequest, {} as any, () => {
    ownerNextCalled = true;
  });
  assert.equal(ownerNextCalled, true);
});

test('4. Firestore rules, blueprint, and GovernanceAndAuditView wire OwnerPermissionWrapper, AddUserForm, and PBOS 7-role enum', () => {
  const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  assert.match(
    rules,
    /data\.role in \['owner', 'administrator', 'manager', 'cashier', 'kitchen_staff', 'accountant', 'marketing_staff', 'customer', 'operator', 'viewer'\]/
  );

  const blueprint = JSON.parse(fs.readFileSync(path.resolve('firebase-blueprint.json'), 'utf8'));
  assert.deepEqual(blueprint.entities.OrganisationMember.properties.role.enum, [
    'owner',
    'administrator',
    'manager',
    'cashier',
    'kitchen_staff',
    'accountant',
    'marketing_staff',
    'customer',
    'operator',
    'viewer',
  ]);

  const moduleSrc = fs.readFileSync(
    path.resolve('src/components/modules/CampaignsAndGovernance.tsx'),
    'utf8'
  );
  assert.ok(moduleSrc.includes('export function OwnerPermissionWrapper'));
  assert.ok(moduleSrc.includes('export function AddUserForm'));
  assert.ok(moduleSrc.includes('<OwnerPermissionWrapper userRole={userRole}>'));
  assert.ok(moduleSrc.includes('<AddUserForm'));
});
