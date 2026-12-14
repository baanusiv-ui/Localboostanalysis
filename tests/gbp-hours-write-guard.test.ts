import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateGbpHoursUpdate, selectGbpWriteLocation, normalizeGbpWriteLocation, isUsableGbpWriteGrant } from '../src/services/gbp-hours-write-guard.ts';

test('GBP write validates exact provided hours without silently defaulting missing values', () => {
  const period = { openDay: 'MONDAY', closeDay: 'MONDAY', openTime: '05:00', closeTime: '20:00' };
  const result = validateGbpHoursUpdate({ regularHours: [period] });
  assert.deepEqual(result, { updateMasks: ['regularHours'], patchPayload: { regularHours: { periods: [{ openDay: 'MONDAY', closeDay: 'MONDAY', openTime: {hours:5,minutes:0}, closeTime:{hours:20,minutes:0} }] } } });
  for (const invalid of [{...period, openTime: undefined}, {...period, closeTime: '25:00'}, {...period, openDay:'INVALID'}, null]) {
    assert.throws(() => validateGbpHoursUpdate({ regularHours:[invalid] }));
  }
  assert.throws(() => validateGbpHoursUpdate({}));
  assert.throws(() => validateGbpHoursUpdate({ regularHours: [], specialHours: 'invalid' }));
  assert.throws(() => validateGbpHoursUpdate({ specialHours:[{ startDate:'2026-02-30', endDate:'2026-03-01', closed:true }] }));
  assert.throws(() => validateGbpHoursUpdate({ specialHours:[{ startDate:'2026-12-20', endDate:'2026-12-20', closed:'false' }] }));
  assert.deepEqual(validateGbpHoursUpdate({ specialHours: [{ startDate:'2026-12-20', endDate:'2026-12-20', closed:true }] }).updateMasks,['specialHours']);
});

test('GBP writer cannot select an unknown, stale, ambiguous or path-injected location', () => {
  assert.equal(normalizeGbpWriteLocation('accounts/123/locations/456'), 'locations/456');
  for (const raw of ['locations/456?x=1', 'locations/456/other', 'https://example.org/locations/456', 'locations/abc']) assert.equal(normalizeGbpWriteLocation(raw), null);
  const locations = [{name:'locations/123',index:0}, {name:'locations/456',index:1}];
  assert.equal(selectGbpWriteLocation({locations}), null);
  assert.equal(selectGbpWriteLocation({locations,selectedLocationResource:'locations/456',selectedLocationIndex:1}), 'locations/456');
  assert.equal(selectGbpWriteLocation({locations,selectedLocationResource:'locations/456',selectedLocationIndex:0}), null);
  assert.equal(selectGbpWriteLocation({locations,selectedLocationResource:'locations/789'}), null);
  assert.equal(selectGbpWriteLocation({locations:[locations[0]]}), 'locations/123');
});

test('GBP write needs known current expiry and business.manage scope', () => {
  const now = Date.parse('2026-12-14T00:00:00Z');
  const grant = { accessToken: 'fixture', scope: 'https://www.googleapis.com/auth/business.manage', expiresAt: '2026-12-14T01:00:00Z' };
  assert.equal(isUsableGbpWriteGrant(grant, now), true);
  assert.equal(isUsableGbpWriteGrant({...grant,expiresAt:'invalid'},now),false);
  assert.equal(isUsableGbpWriteGrant({...grant,expiresAt:'2026-12-14T00:00:00Z'},now),false);
  assert.equal(isUsableGbpWriteGrant({...grant,scope:'openid'},now),false);
  assert.equal(isUsableGbpWriteGrant({...grant,accessToken:''},now),false);
});

test('Existing profile mutation endpoint requires actual owner and uses guarded selected location', () => {
  const source = readFileSync('server.ts','utf8');
  const start = source.indexOf("app.post('/api/v1/restaurants/:restaurantId/google/profile/update'");
  const end = source.indexOf('// Step 2 of secure OAuth2 flow', start);
  assert.ok(start >= 0 && end > start);
  const route = source.slice(start,end);
  assert.ok(route.includes("requireRole(['owner'])"));
  assert.ok(route.includes('restaurant.ownerUid !== uid'));
  assert.ok(route.includes('ownerApproved !== true'));
  assert.ok(route.includes('credRow.ownerUid !== uid'));
  assert.ok(route.includes('isUsableGbpWriteGrant('));
  assert.ok(route.includes('selectGbpWriteLocation('));
  assert.ok(!route.includes('refreshGoogleAccessToken('));
});
