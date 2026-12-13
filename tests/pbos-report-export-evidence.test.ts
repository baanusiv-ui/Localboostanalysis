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
