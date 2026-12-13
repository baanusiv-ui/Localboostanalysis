import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyRetiredGrowthRecord } from '../scripts/retired-growth-record-plan.mjs';

test('retired-only growth rows are deletion candidates; native rows get precise field operations', () => {
  assert.deepEqual(classifyRetiredGrowthRecord({ kind: 'make_scheduled_post', channel: 'instagram' }), { action: 'delete', fields: [] });
  assert.deepEqual(classifyRetiredGrowthRecord({ kind: 'social_post', channel: 'make_router' }), { action: 'delete', fields: [] });
  const native = { kind: 'social_post', channel: 'facebook', makeJobId: null, lastDryRunJobId: 'old', lastDryRunAt: 'old', dailyBatchIstDate: 'old', captionOrBody: 'Preserve', publishedPostIds: { facebook: 'confirmed' } };
  const before = structuredClone(native);
  assert.deepEqual(classifyRetiredGrowthRecord(native), { action: 'strip_fields', fields: ['makeJobId','lastDryRunJobId','lastDryRunAt','dailyBatchIstDate'] });
  assert.deepEqual(native, before);
  assert.equal(classifyRetiredGrowthRecord({ kind: 'social_post', channel: 'facebook', captionOrBody: 'Preserve' }), null);
  assert.deepEqual(classifyRetiredGrowthRecord({ kind: 'unknown', channel: 'facebook', makeJobId: 'old' }), { action: 'review', fields: [] });
});
