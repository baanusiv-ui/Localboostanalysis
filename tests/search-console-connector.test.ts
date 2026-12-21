import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasSearchConsoleScope, validSearchConsoleProperty, querySearchConsole } from '../src/services/search-console-connector.ts';

const input = { property: 'sc-domain:example.com', accessToken: 'test-only', scope: 'https://www.googleapis.com/auth/webmasters.readonly', startDate: '2026-11-01', endDate: '2026-11-30' };
test('Search Console validates exact properties and Google read scopes', () => {
  assert.equal(validSearchConsoleProperty('sc-domain:example.com'), true);
  assert.equal(validSearchConsoleProperty('https://example.com/'), true);
  assert.equal(validSearchConsoleProperty('https://user@example.com/'), false);
  assert.equal(validSearchConsoleProperty('https://example.com/?private=1'), false);
  assert.equal(hasSearchConsoleScope('https://www.googleapis.com/auth/business.manage'), false);
  assert.equal(hasSearchConsoleScope(input.scope), true);
});
test('Search Console reports only observed aggregate web metrics', async () => {
  const result = await querySearchConsole({ ...input, fetchImpl: async (url, init) => {
    assert.equal(String(url), 'https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Aexample.com/searchAnalytics/query');
    assert.equal(init?.redirect, 'error');
    assert.deepEqual(JSON.parse(String(init?.body)), { startDate: input.startDate, endDate: input.endDate, type: 'web', dataState: 'final', dimensions: [], rowLimit: 1 });
    return Response.json({ rows: [{ clicks: 4, impressions: 100, ctr: 0.04, position: 7.3 }] });
  } });
  assert.equal(result.connected, true);
  assert.equal(result.status, 'healthy');
  assert.equal(result.ctrPct, 4);
  assert.equal(result.impressions, 100);
  assert.equal(result.avgPosition, 7.3);
});
test('missing authorization, denied requests, no rows and malformed metrics never fabricate numbers', async () => {
  const noScope = await querySearchConsole({ ...input, scope: '', fetchImpl: async () => { assert.fail('no network call without scope'); } });
  assert.equal(noScope.connected, false);
  assert.equal(noScope.impressions, null);
  const denied = await querySearchConsole({ ...input, fetchImpl: async () => new Response(null, { status: 403 }) });
  assert.equal(denied.connected, false);
  assert.equal(denied.clicks, null);
  const empty = await querySearchConsole({ ...input, fetchImpl: async () => Response.json({}) });
  assert.equal(empty.connected, true);
  assert.equal(empty.status, 'insufficient_data');
  assert.equal(empty.clicks, null);
  const malformed = await querySearchConsole({ ...input, fetchImpl: async () => Response.json({ rows: [{ clicks: -1, impressions: 1, ctr: 0, position: 1 }] }) });
  assert.equal(malformed.status, 'warning');
  assert.equal(malformed.clicks, null);
});
