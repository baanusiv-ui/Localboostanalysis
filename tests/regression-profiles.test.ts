import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { discoverTestSuites } from '../scripts/test-inventory.mjs';

test('acceptance profiles separate retained UI from historical POS UI without skipping either', () => {
  const inventory = discoverTestSuites(process.cwd());
  assert.ok(inventory.node.length > 0, 'node test group must be non-empty');
  assert.ok(inventory.vitest.length > 0, 'vitest test group must be non-empty');
  assert.ok(inventory.emulator.length > 0, 'emulator test group must be non-empty');
  assert.ok(inventory.ui.includes('tests/ui/intelligence-growth.test.tsx'), 'retained UI suite must be present');
  assert.ok(inventory.ui.includes('tests/ui/canonical-pos.test.tsx'), 'historical POS UI suite must be preserved');

  const runnerSource = fs.readFileSync(path.join(process.cwd(), 'scripts/run-full-regression.mjs'), 'utf8');
  assert.ok(runnerSource.includes("tests/ui/intelligence-growth.test.tsx"), 'retained UI must run as mandatory phase');
  assert.ok(runnerSource.includes("'ui-historical'"), 'historical POS UI must run as separate phase');
  assert.ok(runnerSource.includes('report.phases.filter(p=>!p.historicalOnly).every(p=>p.exitCode===0)'), 'only non-historical phases block allPassed');
  assert.ok(runnerSource.includes("env.PBOS_ISOLATED_TEST_RUN='1'"), 'isolated test run flag must be enforced');
  assert.ok(runnerSource.includes('test-network-guard.mjs'), 'network guard must be enforced');
});
