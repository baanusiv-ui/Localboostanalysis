import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSevenDayDemandForecast } from '../src/lib/demandForecast.ts';
import type { PosSalesSummary } from '../src/lib/api.ts';

let nextId = 1;
function makeSummary(periodDate: string, orderCount: number, netSales: number): PosSalesSummary {
  return {
    id: nextId++,
    restaurantId: 1,
    periodDate,
    periodType: 'daily',
    orderCount,
    grossSales: netSales,
    netSales,
    avgOrderValue: orderCount > 0 ? Math.round((netSales / orderCount) * 100) / 100 : 0,
    dedupeKey: `pos:1:${periodDate}`,
    sourceProvider: 'paanagam_pos',
    syncedAt: `${periodDate}T18:00:00.000Z`,
  };
}

test('buildSevenDayDemandForecast returns honest empty state when no POS history exists', () => {
  const result = buildSevenDayDemandForecast([], 14);
  assert.equal(result.hasData, false);
  assert.equal(result.confidence, 'none');
  assert.equal(result.forecastDays.length, 0);
  assert.equal(result.points.length, 0);
  assert.equal(result.summary.projected7DayOrders, 0);
  assert.equal(result.summary.peakForecastDay, null);
});

test('buildSevenDayDemandForecast produces 7 forecast points with 80% confidence bands and weekend peak', () => {
  // 21 days of daily sales where Sat/Sun are markedly busier
  const rows: PosSalesSummary[] = [];
  const baseMs = Date.parse('2026-11-01T00:00:00Z');
  for (let i = 0; i < 21; i++) {
    const dt = new Date(baseMs + i * 86400000);
    const iso = dt.toISOString().slice(0, 10);
    const dow = dt.getUTCDay();
    const isWeekend = dow === 0 || dow === 6;
    const orders = isWeekend ? 140 : 90;
    rows.push(makeSummary(iso, orders, orders * 260));
  }

  const result = buildSevenDayDemandForecast(rows, 14);
  assert.equal(result.hasData, true);
  assert.equal(result.confidence, 'high');
  assert.equal(result.historyDaysUsed, 21);
  assert.equal(result.forecastDays.length, 7);
  // 14 historical lookback days + 7 future forecast days
  assert.equal(result.points.length, 21);

  // Bridge point connects historical line seamlessly to predicted line
  const bridge = result.points[13];
  assert.equal(bridge.isForecast, false);
  assert.equal(bridge.isBridgePoint, true);
  assert.equal(bridge.actualOrders, bridge.predictedOrders);

  for (const day of result.forecastDays) {
    assert.equal(day.isForecast, true);
    assert.ok((day.predictedOrders ?? 0) > 0);
    assert.ok((day.lowerBoundOrders ?? 0) >= 0);
    assert.ok((day.upperBoundOrders ?? 0) >= (day.predictedOrders ?? 0));
    assert.equal(day.bandSpread, (day.upperBoundOrders ?? 0) - (day.lowerBoundOrders ?? 0));
    assert.ok((day.predictedRevenue ?? 0) > 0);
  }

  assert.ok(result.summary.peakForecastDay !== null);
  assert.ok(
    result.summary.peakForecastDay!.dayOfWeek === 'Sat' ||
      result.summary.peakForecastDay!.dayOfWeek === 'Sun',
    `Expected weekend peak day, got ${result.summary.peakForecastDay!.dayOfWeek}`
  );
  assert.equal(result.summary.trailingAvgOrderValue, 260);
});


test('Demand forecast does not double-count repeated imports or replace zero net sales', () => {
  const first = {...makeSummary('2026-11-20',3,900),grossSales:1000,syncedAt:'2026-11-20T10:00:00Z'};
  const latest = {...first,netSales:0,syncedAt:'2026-11-20T11:00:00Z'};
  const result = buildSevenDayDemandForecast([latest,first,latest],14);
  const day = result.points.find(p=>!p.isForecast);
  assert.ok(day);
  assert.equal(day.actualOrders,3);
  assert.equal(day.actualNetSales,0);
});


test('reported zero days and negative refund revenue remain historical evidence', () => {
  const rows = [makeSummary('2026-11-19', 0, 0), {...makeSummary('2026-11-20', 0, -100), grossSales: 0}];
  const result = buildSevenDayDemandForecast(rows, 14);
  assert.equal(result.historyDaysUsed, 2);
  assert.equal(result.points[0].actualOrders, 0);
  assert.equal(result.points[1].actualNetSales, -100);
  assert.equal(result.summary.projected7DayOrders, 0);
  assert.equal(buildSevenDayDemandForecast([], 14).hasData, false);
});
