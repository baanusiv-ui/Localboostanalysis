import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

test('obsolete integration component and router are physically absent', () => {
  assert.equal(existsSync('src/components/modules/MakeAutomationModule.tsx'), false);
  assert.equal(existsSync('src/routes/make-automation.ts'), false);
  const routes = readFileSync('src/routes/marketing-os.ts', 'utf8');
  assert.ok(!routes.includes('marketingOsCallbackRouter'));
  assert.ok(!routes.includes('verifyInboundMakeCallbackAuth'));
  assert.ok(!routes.includes('recordMakeOutboxCallback'));
  assert.ok(routes.includes("marketingOsProtectedRouter.post('/marketing-os/outbox/:jobId/dispatch'"));
  assert.ok(routes.includes('status(410)'));
});
