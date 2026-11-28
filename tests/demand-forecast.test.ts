import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSevenDayDemandForecast } from '../src/lib/demandForecast.ts';
import type { PosSalesSummary } from '../src/lib/api.ts';

function makeDailySummary(date: string, orderCount: number, aov = 400): PosSalesSummary {
  const netSales = orderCount * aov;
  const grossSales = Math.round(netSales * 1.05);
  return {
    id: Math.floor(Math.random() * 100000),
    restaurantId: 1,
    periodDate: date,
    periodType: 'daily',
    grossSales,
    netSales,
    taxAmount: grossSales - netSales,
    orderCount,
    avgOrderValue: aov,
    dedupeKey: `k-${date}`,
    sourceProvider: 'Paanagam POS',
    syncedAt: `${date}T22:00:00Z`,
  };
}

test('Demand Forecast: returns empty zero-fabrication state when no POS history exists', () => {
  const res = buildSevenDayDemandForecast([], 14);
  assert.equal(res.hasData, false);
  assert.equal(res.confidence, 'none');
  assert.equal(res.forecastDays.length, 0);
  assert.equal(res.points.length, 0);
  assert.equal(res.summary.projected7DayOrders, 0);
});

test('Demand Forecast: generates 7 future days with weekend seasonality, confidence band, and bridge anchor', () => {
  // Build 21 consecutive days from 2026-11-01 to 2026-11-21 with clear Sat/Sun lift
  const summaries: PosSalesSummary[] = [];
  const startMs = Date.parse('2026-11-01T00:00:00Z');
  for (let i = 0; i < 21; i++) {
    const dt = new Date(startMs + i * 86400000);
    const iso = dt.toISOString().slice(0, 10);
    const dow = dt.getUTCDay(); // 0=Sun, 6=Sat
    const orders = dow === 0 || dow === 6 ? 160 : 100;
    summaries.push(makeDailySummary(iso, orders, 450));
  }

  const res = buildSevenDayDemandForecast(summaries, 14);
  assert.equal(res.hasData, true);
  assert.equal(res.confidence, 'high');
  assert.equal(res.historyDaysUsed, 21);
  assert.equal(res.forecastDays.length, 7);
  // 14 visible historical days + 7 forecast days
  assert.equal(res.points.length, 21);

  // First forecast day should be 2026-11-22 (Sunday), last should be 2026-11-28 (Saturday)
  assert.equal(res.forecastDays[0].date, '2026-11-22');
  assert.equal(res.forecastDays[0].dayOfWeek, 'Sun');
  assert.equal(res.forecastDays[6].date, '2026-11-28');
  assert.equal(res.forecastDays[6].dayOfWeek, 'Sat');

  // Bridge point on last historical day connects actual line to forecast line seamlessly
  const bridge = res.points[13];
  assert.equal(bridge.isBridgePoint, true);
  assert.equal(bridge.actualOrders, bridge.predictedOrders);

  // Weekend days should be predicted higher than mid-week (Tuesday)
  const sunPred = res.forecastDays.find((d) => d.dayOfWeek === 'Sun')!;
  const tuePred = res.forecastDays.find((d) => d.dayOfWeek === 'Tue')!;
  assert.ok((sunPred.predictedOrders || 0) > (tuePred.predictedOrders || 0));

  // Every forecast day must have a valid confidence band & revenue projection
  for (const day of res.forecastDays) {
    assert.equal(day.isForecast, true);
    assert.ok(day.predictedOrders !== null && day.predictedOrders > 0);
    assert.ok((day.lowerBoundOrders ?? 0) <= (day.predictedOrders ?? 0));
    assert.ok((day.upperBoundOrders ?? 0) >= (day.predictedOrders ?? 0));
    assert.equal(day.bandSpread, (day.upperBoundOrders ?? 0) - (day.lowerBoundOrders ?? 0));
    assert.ok((day.predictedRevenue ?? 0) > 0);
  }

  assert.equal(
    res.summary.projected7DayOrders,
    res.forecastDays.reduce((s, d) => s + (d.predictedOrders || 0), 0)
  );
  assert.ok(res.summary.peakForecastDay);
});
