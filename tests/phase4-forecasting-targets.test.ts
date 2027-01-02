import assert from 'node:assert/strict';
import test from 'node:test';
import {
  forecastNextPeriodRevenue,
  backtestRevenueForecast,
  compareActualVsTarget,
} from '../src/lib/forecastingAndTargets.ts';

test('forecastNextPeriodRevenue suppresses predictions with insufficient history', () => {
  const short = Array.from({ length: 10 }, (_, i) => ({
    date: `2027-01-${String(i + 1).padStart(2, '0')}`,
    netRevenuePaise: 100000,
  }));
  const res = forecastNextPeriodRevenue(short, 14);
  assert.equal(res.ready, false);
  assert.equal(res.daysUsed, 10);
  assert.equal(res.dailyMeanPaise, null);
  assert.equal(res.weeklyForecastPaise, null);
  assert.equal(res.monthlyForecastPaise, null);
});

test('forecastNextPeriodRevenue computes mean, 95% CI, weekly and monthly projections with >=14 days', () => {
  const stable = Array.from({ length: 14 }, (_, i) => ({
    date: `2027-01-${String(i + 1).padStart(2, '0')}`,
    netRevenuePaise: 100000, // ₹1,000/day exact
  }));
  const res = forecastNextPeriodRevenue(stable, 14);
  assert.equal(res.ready, true);
  assert.equal(res.dailyMeanPaise, 100000);
  assert.equal(res.dailyLower95Paise, 100000);
  assert.equal(res.dailyUpper95Paise, 100000);
  assert.equal(res.futureDayLower95Paise, 100000);
  assert.equal(res.futureDayUpper95Paise, 100000);
  assert.equal(res.weeklyForecastPaise, 700000);
  assert.equal(res.monthlyForecastPaise, 3000000);

  const variable = Array.from({ length: 14 }, (_, i) => ({
    date: `2027-01-${String(i + 1).padStart(2, '0')}`,
    netRevenuePaise: i % 2 === 0 ? 80000 : 120000,
  }));
  const varRes = forecastNextPeriodRevenue(variable, 14);
  assert.equal(varRes.ready, true);
  assert.ok(varRes.futureDayUpper95Paise! > varRes.dailyUpper95Paise!);
  assert.ok(varRes.futureDayLower95Paise! < varRes.dailyLower95Paise!);
});

test('backtestRevenueForecast computes MAPE and returns null when insufficient history', () => {
  const short = Array.from({ length: 5 }, (_, i) => ({ date: `2027-01-0${i + 1}`, netRevenuePaise: 10000 }));
  assert.equal(backtestRevenueForecast(short, 7), null);

  const stable = Array.from({ length: 10 }, (_, i) => ({
    date: `2027-01-${String(i + 1).padStart(2, '0')}`,
    netRevenuePaise: 100000,
  }));
  const bt = backtestRevenueForecast(stable, 7);
  assert.ok(bt);
  assert.equal(bt.observations, 3);
  assert.equal(bt.mapePct, 0);
});

test('compareActualVsTarget handles above, below, zero target and missing values', () => {
  assert.deepEqual(compareActualVsTarget(120000, 100000), {
    variancePaise: 20000,
    variancePct: 20,
    status: 'on_or_above',
  });
  assert.deepEqual(compareActualVsTarget(80000, 100000), {
    variancePaise: -20000,
    variancePct: -20,
    status: 'below',
  });
  assert.equal(compareActualVsTarget(80000, 0).variancePaise, null);
  assert.equal(compareActualVsTarget(null, 100000).variancePaise, null);
});
