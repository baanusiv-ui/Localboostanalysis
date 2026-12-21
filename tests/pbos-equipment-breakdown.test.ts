import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('equipment breakdown routes enforce auth, tenant isolation, role checks, and input bounds', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'src/routes/compliance-facilities.ts'), 'utf8');
  for (const method of ['get', 'post']) {
    const marker = `complianceFacilitiesRouter.${method}(\n  '/restaurants/:restaurantId/facilities/equipment-breakdowns'`;
    const normalized = src.replace(/\r\n/g, '\n');
    const idx = normalized.indexOf(marker);
    assert.ok(idx >= 0, `Missing ${method.toUpperCase()} /facilities/equipment-breakdowns route`);
    const guard = normalized.slice(idx, normalized.indexOf('async (req:', idx));
    assert.ok(guard.includes('requireAuth'), `Missing requireAuth on ${method}`);
    assert.ok(guard.includes('requireRestaurantTenant'), `Missing requireRestaurantTenant on ${method}`);
    assert.ok(guard.includes("requireRole(['owner', 'administrator', 'manager'])"), `Missing requireRole on ${method}`);
  }
  assert.ok(src.includes("downtimeMinutes < 0 || downtimeMinutes > 10080"), 'Missing downtimeMinutes bounds check');
  assert.ok(src.includes("['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(severity)"), 'Missing severity allowlist');
  assert.ok(src.includes("action: 'facility.equipment.breakdown_recorded'"), 'Missing audit trail event');
});
