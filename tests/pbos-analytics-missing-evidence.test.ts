import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('business intelligence retains missing cross-channel metrics as null instead of zero', () => {
  const s = readFileSync('src/components/modules/DataIntelligenceModule.tsx', 'utf8');
  assert.ok(s.includes('reachOrUsers: c.reachOrUsers,'));
  assert.ok(s.includes('engagementsOrClicks: c.engagementsOrClicks,'));
  assert.ok(!s.includes('reachOrUsers: c.reachOrUsers ?? 0'));
  assert.ok(!s.includes('engagementsOrClicks: c.engagementsOrClicks ?? 0'));
});

test('social analytics displays unavailable counts before provider records arrive', () => {
  const s = readFileSync('src/components/modules/SocialIntelligenceModule.tsx', 'utf8');
  for (const field of ['totalPosts', 'totalCommentsAndReviews', 'unrepliedCount', 'facebookPosts', 'instagramPosts', 'googlePosts']) {
    assert.ok(s.includes("overview?.summary." + field + " ?? '—'"));
    assert.ok(!s.includes('overview?.summary.' + field + ' ?? 0'));
  }
});
