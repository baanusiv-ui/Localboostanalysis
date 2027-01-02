/** Phase 4 fail-closed forecasting, backtesting, and target-tracking engine.
 * Suppresses all predictions whenever closed-day history is insufficient.
 * Pure deterministic math — zero fabricated data, zero external paid APIs.
 */
export type DailyRevenuePoint = { date: string; netRevenuePaise: number | null };

export function forecastNextPeriodRevenue(
  history: readonly DailyRevenuePoint[],
  minDays = 14
) {
  const valid = history
    .map((p) => p.netRevenuePaise)
    .filter((v): v is number => v !== null && Number.isSafeInteger(v) && v >= 0);

  if (valid.length < minDays || minDays < 2) {
    return {
      ready: false as const,
      daysUsed: valid.length,
      minDaysRequired: minDays,
      dailyMeanPaise: null,
      dailyLower95Paise: null,
      dailyUpper95Paise: null,
      futureDayLower95Paise: null,
      futureDayUpper95Paise: null,
      weeklyForecastPaise: null,
      monthlyForecastPaise: null,
    };
  }

  const n = valid.length;
  const mean = valid.reduce((a, b) => a + b, 0) / n;
  const variance = valid.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (n - 1);
  const stdDev = Math.sqrt(variance);
  // Confidence interval for the estimated mean daily revenue
  const meanMargin95 = 1.96 * (stdDev / Math.sqrt(n));
  // Prediction interval for a single future day (strictly wider than mean CI)
  const futureMargin95 = 1.96 * stdDev * Math.sqrt(1 + 1 / n);
  const dailyMeanPaise = Math.round(mean);
  const dailyLower95Paise = Math.max(0, Math.round(mean - meanMargin95));
  const dailyUpper95Paise = Math.round(mean + meanMargin95);
  const futureDayLower95Paise = Math.max(0, Math.round(mean - futureMargin95));
  const futureDayUpper95Paise = Math.round(mean + futureMargin95);

  return {
    ready: true as const,
    daysUsed: n,
    minDaysRequired: minDays,
    dailyMeanPaise,
    dailyLower95Paise,
    dailyUpper95Paise,
    futureDayLower95Paise,
    futureDayUpper95Paise,
    weeklyForecastPaise: dailyMeanPaise * 7,
    monthlyForecastPaise: dailyMeanPaise * 30,
  };
}

/** Rolling one-step-ahead holdout backtest returning MAPE (%) over actual positive days.
 * Returns null if fewer than `windowDays + 1` valid positive points exist.
 */
export function backtestRevenueForecast(
  history: readonly DailyRevenuePoint[],
  windowDays = 7
): { observations: number; mapePct: number } | null {
  const valid = history
    .map((p) => p.netRevenuePaise)
    .filter((v): v is number => v !== null && Number.isSafeInteger(v) && v >= 0);
  if (windowDays < 1 || valid.length < windowDays + 1) return null;

  let errorSum = 0;
  let observations = 0;
  for (let i = windowDays; i < valid.length; i++) {
    const actual = valid[i];
    if (actual <= 0) continue;
    const window = valid.slice(i - windowDays, i);
    const pred = window.reduce((a, b) => a + b, 0) / window.length;
    errorSum += Math.abs(actual - pred) / actual;
    observations += 1;
  }
  if (observations === 0) return null;
  return { observations, mapePct: (errorSum / observations) * 100 };
}

/** Actual vs. owner-approved target variance (integer paise). Fails closed on missing/zero target. */
export function compareActualVsTarget(
  actualPaise: number | null,
  targetPaise: number | null
) {
  if (
    actualPaise === null ||
    targetPaise === null ||
    !Number.isSafeInteger(actualPaise) ||
    !Number.isSafeInteger(targetPaise) ||
    actualPaise < 0 ||
    targetPaise <= 0
  ) {
    return { variancePaise: null, variancePct: null, status: null as null };
  }
  const variancePaise = actualPaise - targetPaise;
  const variancePct = (variancePaise / targetPaise) * 100;
  const status: 'on_or_above' | 'below' = variancePaise >= 0 ? 'on_or_above' : 'below';
  return { variancePaise, variancePct, status };
}
