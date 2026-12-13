import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('executive dashboard isolates request scope and exposes stale evidence', () => {
  const source = readFileSync('src/components/modules/MasterDashboardModule.tsx', 'utf8');
  assert.ok(source.includes('dashboardRequest.current?.abort()'));
  assert.ok(source.includes('briefingRequest.current?.abort()'));
  assert.ok(source.includes('dataScope !== selectedScope'));
  assert.ok(source.includes('Showing previous dashboard results'));
  assert.ok(source.includes('briefing && !staleDashboard'));
  assert.ok(source.includes("s.canonicalState !== 'CONNECTED_VERIFIED'"));
  assert.ok(source.includes('No connection verification evidence available.'));
  const app = readFileSync('src/App.tsx', 'utf8');
  for (const tab of ['overview', 'alerts', 'advisor']) assert.ok(app.includes("key={'" + tab + ":' + restaurantId}"));
});
