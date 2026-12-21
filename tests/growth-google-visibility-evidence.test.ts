import test from 'node:test';
import assert from 'node:assert/strict';
import { queryGrowthGa4 } from '../src/services/growth-ga4-evidence.ts';
import { buildGoogleAuthorizationUrl } from '../src/lib/google-oauth.ts';

const input = { propertyId: '123456789', accessToken: 'fixture-only', startDate: '2026-11-01', endDate: '2026-11-30' };
test('GA4 growth reports observed values and uses Organic Search filter', async () => {
  const response = await queryGrowthGa4({ ...input, fetchImpl: async (url, init) => {
    assert.equal(String(url), 'https://analyticsdata.googleapis.com/v1beta/properties/123456789:runReport');
    assert.equal(init?.redirect, 'error');
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(body.dateRanges, [{ startDate: input.startDate, endDate: input.endDate }]);
    if (body.dimensionFilter) {
      assert.equal(body.dimensionFilter.filter.stringFilter.value, 'Organic Search');
      return Response.json({ rows: [{ metricValues: [{ value: '5' }] }] });
    }
    return Response.json({ rows: [{ metricValues: [{ value: '20' }, { value: '16' }] }] });
  } });
  assert.equal(response.connected, true);
  assert.equal(response.sessions, 20);
  assert.equal(response.users, 16);
  assert.equal(response.organicSessions, 5);
});
test('GA4 distinguishes no data, denied access and actual zero', async () => {
  const noData = await queryGrowthGa4({ ...input, fetchImpl: async () => Response.json({}) });
  assert.equal(noData.sessions, null);
  const denied = await queryGrowthGa4({ ...input, fetchImpl: async () => new Response(null, { status: 403 }) });
  assert.equal(denied.connected, false);
  assert.equal(denied.users, null);
  const zero = await queryGrowthGa4({ ...input, fetchImpl: async () => Response.json({ rows: [{ metricValues: [{ value: '0' }, { value: '0' }] }] }) });
  assert.equal(zero.sessions, 0);
  assert.equal(zero.organicSessions, 0);
});
test('visibility read scopes are opt-in and do not remove Business Profile scope', () => {
  const params = { state: 'fixture', clientOverride: { clientId: '123456.apps.googleusercontent.com', clientSecret: 'fixture' } };
  const basic = buildGoogleAuthorizationUrl(params);
  assert.ok(basic.scopes.includes('https://www.googleapis.com/auth/business.manage'));
  assert.ok(!basic.scopes.includes('https://www.googleapis.com/auth/webmasters.readonly'));
  const visibility = buildGoogleAuthorizationUrl({ ...params, includeVisibilityReadScopes: true });
  assert.ok(visibility.scopes.includes('https://www.googleapis.com/auth/business.manage'));
  assert.ok(visibility.scopes.includes('https://www.googleapis.com/auth/webmasters.readonly'));
  assert.ok(visibility.scopes.includes('https://www.googleapis.com/auth/analytics.readonly'));
});
