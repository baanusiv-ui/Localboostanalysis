import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Content Studio uses native workflow actions and no retired transport', () => {
  const source = readFileSync('src/components/content-studio/CampaignCreationAndLifecycleSections.tsx', 'utf8');
  assert.ok(!source.includes('/api/v1/pbos/make'));
  assert.ok(!source.includes('MAKE_WEBHOOK_URL'));
  assert.ok(source.includes('/api/v1/compliance/validate'));
  assert.ok(source.includes("action: 'publish'"));
  assert.ok(source.includes('onWorkflowAction'));
});
test('active skill instructions and data permissions exclude retired provider', () => {
  const source = readFileSync('src/services/marketing-skill-engine.ts', 'utf8');
  assert.ok(!source.includes('pbosMake'));
  assert.ok(!source.includes('estimatedMakeOps'));
  assert.ok(source.includes("skillId: 'campaign-scheduler'"));
  const schema = readFileSync('firebase-blueprint.json', 'utf8');
  assert.ok(!schema.includes('/pbosMake'));
});
