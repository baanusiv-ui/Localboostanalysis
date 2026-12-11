import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesVerifiedMemberIdentity } from '../src/middleware/auth.ts';

test('active and suspended memberships are bound to the verified UID, not email', () => {
  for (const status of ['active', 'suspended']) {
    const member = { userUid: 'uid_a', email: 'staff@example.invalid', status };
    assert.equal(matchesVerifiedMemberIdentity(member, 'uid_a', 'other@example.invalid'), true);
    assert.equal(matchesVerifiedMemberIdentity(member, 'uid_b', 'staff@example.invalid'), false);
  }
});

test('only a matching verified email can claim an invitation; unknown states fail closed', () => {
  const member = { userUid: 'pending_invitation', email: 'staff@example.invalid', status: 'invited' };
  assert.equal(matchesVerifiedMemberIdentity(member, 'uid_a', ' STAFF@example.invalid '), true);
  assert.equal(matchesVerifiedMemberIdentity(member, 'uid_a', 'other@example.invalid'), false);
  assert.equal(matchesVerifiedMemberIdentity(member, 'uid_a', ''), false);
  assert.equal(matchesVerifiedMemberIdentity({ ...member, status: 'unknown' }, 'uid_a', 'staff@example.invalid'), false);
});
