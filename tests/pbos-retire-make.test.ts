import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

test('retired Make runtime has no mounted router or automatic scheduler', () => {
  const s = readFileSync('server.ts', 'utf8');
  assert.ok(!s.includes('makeDaily6AmScheduler.start()'));
  assert.ok(!s.includes("app.use('/api/v1/pbos', makeProtectedRouter)"));
  assert.ok(!s.includes("app.use('/api/v1/make', makeCallbackRouter)"));
  assert.ok(s.includes("app.use('/api/v1/pbos/make'"));
});

test('active navigation and analytics workspaces do not activate Make', () => {
  const nav = readFileSync('src/config/navigation.ts', 'utf8');
  const app = readFileSync('src/App.tsx', 'utf8');
  const growth = readFileSync('src/services/digital-growth-engine.ts', 'utf8');
  const marketing = readFileSync('src/services/marketing-os-service.ts', 'utf8');
  assert.ok(!nav.includes("id: 'make_automation'"));
  assert.ok(!app.includes('MakeAutomationModule'));
  assert.ok(!growth.includes('getOrCreateMakeConfig'));
  assert.ok(growth.includes('native-social-content-writer.ts'));
  assert.ok(!growth.includes('make-automation-engine.ts'));
  const writer = readFileSync('src/services/native-social-content-writer.ts', 'utf8');
  assert.ok(!writer.includes('C.makeAnalytics'));
  assert.ok(!writer.includes('C.makeConfig'));
  assert.ok(!writer.includes('makeJobId'));
  const workspace = marketing.slice(marketing.indexOf('export async function getMarketingOsWorkspace'));
  assert.ok(!workspace.includes('getOrCreateMakeConfig'));
  assert.ok(!workspace.includes('C.makeAnalytics'));
  assert.ok(!workspace.includes('C.marketingOutbox'));
});

test('retired external automation engine is physically absent', () => {
  assert.equal(existsSync('src/services/make-automation-engine.ts'), false);
  const marketing = readFileSync('src/services/marketing-os-service.ts', 'utf8');
  assert.ok(!marketing.includes('make-automation-engine.ts'));
});
