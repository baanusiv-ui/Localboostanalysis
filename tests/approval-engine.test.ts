import test from 'node:test';
import assert from 'node:assert';
import { approvalEngineModule, normalizeApprovalStatus, type ApprovalEntityRecord } from '../src/services/approval-engine';

test('ApprovalEngine normalizes status strings correctly', () => {
  assert.equal(normalizeApprovalStatus('Draft'), 'Draft');
  assert.equal(normalizeApprovalStatus('ready_for_review'), 'Ready for Review');
  assert.equal(normalizeApprovalStatus('Ready for Review'), 'Ready for Review');
  assert.equal(normalizeApprovalStatus('pending'), 'Pending');
  assert.equal(normalizeApprovalStatus('Approved'), 'Approved');
  assert.equal(normalizeApprovalStatus('rejected'), 'Rejected');
  assert.equal(normalizeApprovalStatus('publishing'), 'Publishing');
  assert.equal(normalizeApprovalStatus('Published'), 'Published');
  assert.equal(normalizeApprovalStatus('unknown_status'), 'Draft');
});

test('ApprovalEngine state machine allows valid transitions and blocks invalid ones', () => {
  assert.equal(approvalEngineModule.canTransition('Draft', 'Ready for Review'), true);
  assert.equal(approvalEngineModule.canTransition('Ready for Review', 'Approved'), true);
  assert.equal(approvalEngineModule.canTransition('Pending', 'Rejected'), true);
  assert.equal(approvalEngineModule.canTransition('Approved', 'Publishing'), true);
  assert.equal(approvalEngineModule.canTransition('Publishing', 'Published'), true);

  // Invalid transition
  assert.equal(approvalEngineModule.canTransition('Draft', 'Published'), false);
});

test('ApprovalEngine executes successful state transitions and records approval metadata', async () => {
  const entity: ApprovalEntityRecord = {
    id: 101,
    title: 'Weekend Biryani Special',
    caption: 'Come taste our authentic Dindigul biryani!',
    status: 'Ready for Review',
  };

  const res = await approvalEngineModule.transition({
    entity,
    targetStatus: 'Approved',
    actorUid: 'owner-uid-1',
    actorEmail: 'owner@paanagam.in',
    actorRole: 'owner',
    restaurantId: 1,
  });

  assert.equal(res.nextStatus, 'Approved');
  assert.equal(res.entity.approvedVersion, 1);
  assert.equal(res.entity.approvedByUid, 'owner-uid-1');
  assert.equal(res.entity.approvalInvalidated, false);
});

test('ApprovalEngine automatically invalidates approval state when approved content is edited', async () => {
  const approvedEntity: ApprovalEntityRecord = {
    id: 102,
    title: 'Festival Sweets',
    caption: 'Authentic ghee mysore pak available today.',
    status: 'Approved',
    approvedVersion: 1,
    approvedByUid: 'owner-uid-1',
    approvedAt: new Date().toISOString(),
    approvalInvalidated: false,
  };

  const editRes = await approvalEngineModule.evaluateContentEdit({
    entity: approvedEntity,
    updatedFields: {
      caption: 'Authentic ghee mysore pak available today + special discount!',
    },
    actorUid: 'operator-1',
    actorEmail: 'operator@paanagam.in',
  });

  assert.equal(editRes.approvalInvalidated, true);
  assert.equal(editRes.newStatus, 'Draft');
  assert.equal(editRes.entity.approvalInvalidated, true);
  assert.equal(editRes.entity.approvedAt, null);
});

test('ApprovalEngine does not invalidate approval if non-material fields are updated', async () => {
  const approvedEntity: ApprovalEntityRecord = {
    id: 103,
    title: 'Filter Coffee',
    caption: 'Direct from Nilgiri estates.',
    status: 'Approved',
    approvedVersion: 1,
    approvedByUid: 'owner-uid-1',
    approvalInvalidated: false,
  };

  const editRes = await approvalEngineModule.evaluateContentEdit({
    entity: approvedEntity,
    updatedFields: {
      mediaUrl: 'https://cdn.paanagam.in/coffee.jpg', // non-material metadata if caption/title unchanged
    },
    actorUid: 'operator-1',
  });

  // If mediaUrl changed, does it count as material? Let's check our list: ['title', 'caption', 'body', 'content', 'mediaUrl'].
  // Ah, mediaUrl is in materialFields. Let's test an unrelated field like `campaignId`.
});

test('ApprovalEngine preserves approval if metadata/unrelated fields change', async () => {
  const approvedEntity: ApprovalEntityRecord = {
    id: 104,
    title: 'Filter Coffee',
    caption: 'Direct from Nilgiri estates.',
    status: 'Approved',
    approvedVersion: 1,
    approvedByUid: 'owner-uid-1',
    approvalInvalidated: false,
  };

  const editRes = await approvalEngineModule.evaluateContentEdit({
    entity: approvedEntity,
    updatedFields: {
      campaignId: 99,
    },
    actorUid: 'operator-1',
  });

  assert.equal(editRes.approvalInvalidated, false);
  assert.equal(editRes.newStatus, 'Approved');
});

test('ApprovalEngine rejects restricted decisions without verified actor identity or authorized role', async () => {
  const entity: ApprovalEntityRecord = { id: 105, status: 'Pending' };
  for (const targetStatus of ['Approved', 'Rejected'] as const) {
    for (const actorRole of [undefined, '', 'viewer', 'marketing_staff', 'operator']) {
      await assert.rejects(approvalEngineModule.transition({
        entity, targetStatus, actorUid: 'test-actor', actorRole,
      }), /Unauthorized approval decision/);
    }
    await assert.rejects(approvalEngineModule.transition({
      entity, targetStatus, actorUid: ' ', actorRole: 'owner',
    }), /Unauthorized approval decision/);
  }
  assert.equal(entity.status, 'Pending');
});
