import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeBusinessPeriod } from '../src/lib/businessIntelligence.ts';
import { addDays, type PosSalesSummary } from '../src/lib/executiveDashboard.ts';
const now = Date.parse('2026-12-18T05:00:00Z');
const row = (date: string, net: number): PosSalesSummary => ({ id: 1, restaurantId: 0, periodDate: date, periodType: 'daily', grossSales: net, netSales: net, orderCount: 1, avgOrderValue: net, dedupeKey: date, sourceProvider: 'pos_candidate_exchange', syncedAt: '2026-12-18T04:00:00Z' });
const full = () => Array.from({ length: 14 }, (_, i) => row(addDays('2026-12-04', i), i < 7 ? 100 : 140));
test('complete IST periods compare, rule-based deviations have a complete baseline', () => {
  const result = analyzeBusinessPeriod(full(), '7d', now);
  assert.equal(result.sales.deltaSalesPct, 40);
  assert.equal(result.averagePerReportedDay, 140);
  assert.equal(result.baseline, 100);
  assert.equal(result.deviations.length, 7);
  assert.equal(result.best?.netSales, 140);
});
test('missing days never become zero or comparable, no deviation or best day', () => {
  const result = analyzeBusinessPeriod(full().slice(0, -1), '7d', now);
  assert.equal(result.sales.deltaSalesPct, null);
  assert.equal(result.sales.current.daysWithData, 6);
  assert.equal(result.baseline, null);
  assert.deepEqual(result.deviations, []);
  assert.equal(result.best, null);
});
test('today is provisional and an empty dataset does not report zero', () => {
  const result = analyzeBusinessPeriod([], 'today', now);
  assert.equal(result.averagePerReportedDay, null);
  assert.equal(result.sales.deltaSalesPct, null);
  assert.equal(result.best, null);
});
test('explicit zero snapshots are retained but do not create a divide-by-zero baseline', () => {
  const rows = full().map(r => ({ ...r, netSales: 0, grossSales: 0, orderCount: 0, avgOrderValue: 0 }));
  const result = analyzeBusinessPeriod(rows, '7d', now);
  assert.equal(result.averagePerReportedDay, 0);
  assert.equal(result.baseline, null);
  assert.equal(result.sales.deltaSalesPct, null);
});

test('stale or failed exchange does not make trend, best day or anomaly claims',()=>{
 const result=analyzeBusinessPeriod(full(),'7d',now,false);
 assert.equal(result.sales.deltaSalesPct,null);
 assert.equal(result.sales.comparable,false);
 assert.match(result.sales.comparisonNote??'',/stale or a read failed/);
 assert.equal(result.best,null);assert.equal(result.baseline,null);assert.deepEqual(result.deviations,[]);
});
