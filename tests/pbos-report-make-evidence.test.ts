import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('report exports require the current scope and explicit credential exclusion', () => {
  const s = readFileSync('src/components/modules/MasterReportsModule.tsx', 'utf8');
  assert.ok(s.includes('reportScope === scope'));
  assert.ok(s.includes('report.credentialsIncluded === false'));
  assert.ok(s.includes('requestRef.current?.abort()'));
  assert.equal(s.match(/if \(!report \|\| !canExport\) return;/g)?.length, 2);
});

test('Make configuration does not infer a scenario or enable channels without owner choice', () => {
  const s = readFileSync('src/components/modules/MakeAutomationModule.tsx', 'utf8');
  assert.ok(!s.includes('DEFAULT_MAKE_SCENARIO_ID'));
  assert.ok(s.includes('setTargetPlatforms(res.config.defaultTargetPlatforms)'));
  assert.ok(s.includes('defaultTargetPlatforms: targetPlatforms,'));
  assert.ok(s.includes('workspaceReady'));
  assert.ok(s.includes('workspaceRequest.current?.abort()'));
});
