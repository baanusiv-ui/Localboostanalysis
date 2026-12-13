import { deduplicatePosSummaries } from './posSummaryDedup';
import type { PosSalesSummary } from './api';

export type ForecastLookbackDays = 7 | 14 | 30;
export type ForecastConfidenceLevel = 'high' | 'medium' | 'low' | 'none';
export type PrepStaffingHint = 'Peak Prep' | 'Elevated' | 'Normal' | 'Light';

export interface DemandForecastPoint {
  date: string; // YYYY-MM-DD
  label: string; // e.g. "27 Nov"
  fullDateLabel: string; // e.g. "Fri, 27 Nov 2026"
  dayOfWeek: string; // Sun..Sat
  isForecast: boolean;
  isBridgePoint: boolean;
  actualOrders: number | null;
  actualNetSales: number | null;
  predictedOrders: number | null;
  predictedRevenue: number | null;
  lowerBoundOrders: number | null;
  upperBoundOrders: number | null;
  // Stacked confidence band helpers for universal Recharts compatibility
  bandBase: number | null;
  bandSpread: number | null;
  revenueBandBase: number | null;
  revenueBandSpread: number | null;
  lowerBoundRevenue: number | null;
  upperBoundRevenue: number | null;
  seasonalIndex: number | null;
  prepHint: PrepStaffingHint | null;
}

export interface DemandForecastResult {
  hasData: boolean;
  historyDaysUsed: number;
  lookbackDays: ForecastLookbackDays;
  forecastHorizonDays: 7;
  confidence: ForecastConfidenceLevel;
  methodologyNote: string;
  forecastStartLabel: string | null;
  forecastEndLabel: string | null;
  points: DemandForecastPoint[];
  forecastDays: DemandForecastPoint[];
  summary: {
    historicalAvgDailyOrders: number | null;
    projected7DayOrders: number;
    avgDailyPredictedOrders: number | null;
    trendDeltaPct: number | null;
    projected7DayRevenue: number;
    trailingAvgOrderValue: number | null;
    peakForecastDay: {
      date: string;
      label: string;
      dayOfWeek: string;
      predictedOrders: number;
      upperBoundOrders: number;
      predictedRevenue: number;
    } | null;
  };
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function parseIsoDay(raw?: string | null): string | null {
  if (!raw) return null;
  const m = String(raw).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

function addUtcDays(isoDate: string, offsetDays: number): string {
  const ms = Date.parse(`${isoDate}T00:00:00Z`);
  return new Date(ms + offsetDays * 86400000).toISOString().slice(0, 10);
}

function getDateMeta(isoDate: string): { label: string; fullDateLabel: string; dayOfWeek: string; dowIdx: number } {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const mon = MONTH_SHORT[dt.getUTCMonth()] || '';
  const dowIdx = dt.getUTCDay();
  const dayOfWeek = DAY_SHORT[dowIdx] || '';
  return {
    label: `${d} ${mon}`,
    fullDateLabel: `${dayOfWeek}, ${d} ${mon} ${y}`,
    dayOfWeek,
    dowIdx,
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function buildSevenDayDemandForecast(
  summaries: PosSalesSummary[],
  lookbackDays: ForecastLookbackDays = 14
): DemandForecastResult {
  const rawList = Array.isArray(summaries) ? summaries : [];
  const dailyOnly = rawList.filter((s) => s.periodType === 'daily' && parseIsoDay(s.periodDate) !== null);
  const sourceRows =
    dailyOnly.length > 0
      ? dailyOnly
      : rawList.filter((s) => parseIsoDay(s.periodDate) !== null);

  // Deduplicate & aggregate by ISO date
  const byDate = new Map<string, { orders: number; netSales: number; grossSales: number }>();
  for (const row of deduplicatePosSummaries(sourceRows)) {
    const day = parseIsoDay(row.periodDate);
    if (!day || !Number.isFinite(row.netSales) || !Number.isFinite(row.grossSales) || !Number.isSafeInteger(row.orderCount) || row.orderCount < 0) continue;
    const prev = byDate.get(day) || { orders: 0, netSales: 0, grossSales: 0 };
    const gross = Math.max(0, Number(row.grossSales || 0));
    const netRaw = Number(row.netSales);
    const net = netRaw;
    const orders = Math.max(0, Math.round(Number(row.orderCount || 0)));

    prev.orders += orders;
    prev.netSales += net;
    prev.grossSales += gross;
    byDate.set(day, prev);
  }

  const allHistory = Array.from(byDate.entries())
    .map(([date, agg]) => ({
      date,
      orders: agg.orders,
      netSales: round2(agg.netSales),
      grossSales: round2(agg.grossSales),
      ...getDateMeta(date),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  if (allHistory.length === 0) {
    return {
      hasData: false,
      historyDaysUsed: 0,
      lookbackDays,
      forecastHorizonDays: 7,
      confidence: 'none',
      methodologyNote: 'Awaiting reported daily POS order volume history to compute 7-day forecast.',
      forecastStartLabel: null,
      forecastEndLabel: null,
      points: [],
      forecastDays: [],
      summary: {
        historicalAvgDailyOrders: null,
        projected7DayOrders: 0,
        avgDailyPredictedOrders: null,
        trendDeltaPct: null,
        projected7DayRevenue: 0,
        trailingAvgOrderValue: null,
        peakForecastDay: null,
      },
    };
  }

  // Use up to 42 most recent days for seasonal calibration
  const calibrationSlice = allHistory.slice(-42);
  const n = calibrationSlice.length;

  // Overall mean orders and recency-weighted baseline
  const totalCalOrders = calibrationSlice.reduce((s, d) => s + d.orders, 0);
  const totalCalNetSales = calibrationSlice.reduce((s, d) => s + d.netSales, 0);
  const trailingAov = totalCalOrders > 0 ? Math.max(0, round2(totalCalNetSales / totalCalOrders)) : 0;
  const meanOrders = totalCalOrders / n;

  // Recency-weighted moving baseline (exponential decay toward latest days)
  let weightSum = 0;
  let weightedOrderSum = 0;
  for (let i = 0; i < n; i++) {
    const recencyWeight = Math.pow(1.08, i);
    weightSum += recencyWeight;
    weightedOrderSum += calibrationSlice[i].orders * recencyWeight;
  }
  const weightedBaseline = weightSum > 0 ? weightedOrderSum / weightSum : meanOrders;

  // Day-of-week seasonal index (Sun=0 .. Sat=6)
  const dowTotals = Array(7).fill(0);
  const dowCounts = Array(7).fill(0);
  for (const row of calibrationSlice) {
    dowTotals[row.dowIdx] += row.orders;
    dowCounts[row.dowIdx] += 1;
  }
  const dowSeasonalIndex: number[] = Array(7).fill(1);
  if (n >= 7 && meanOrders > 0) {
    for (let dow = 0; dow < 7; dow++) {
      if (dowCounts[dow] > 0) {
        const rawRatio = (dowTotals[dow] / dowCounts[dow]) / meanOrders;
        // Shrinkage toward 1.0 when few observations exist for a weekday
        const shrinkage = dowCounts[dow] / (dowCounts[dow] + 1.5);
        dowSeasonalIndex[dow] = round2(clamp(1 + shrinkage * (rawRatio - 1), 0.65, 1.55));
      }
    }
  }

  // Dampened OLS trend slope on deseasonalized recent observations (up to last 21 days)
  const trendSlice = calibrationSlice.slice(-Math.min(21, n));
  let slopePerDay = 0;
  if (trendSlice.length >= 4) {
    const m = trendSlice.length;
    const xMean = (m - 1) / 2;
    const yVals = trendSlice.map((d) => d.orders / (dowSeasonalIndex[d.dowIdx] || 1));
    const yMean = yVals.reduce((s, v) => s + v, 0) / m;
    let num = 0;
    let den = 0;
    for (let i = 0; i < m; i++) {
      num += (i - xMean) * (yVals[i] - yMean);
      den += (i - xMean) * (i - xMean);
    }
    const rawSlope = den > 0 ? num / den : 0;
    // Cap daily drift conservatively to +/- 3% of baseline per day to avoid runaway forecasts
    const maxSlope = Math.max(1, weightedBaseline * 0.03);
    slopePerDay = clamp(rawSlope * 0.5, -maxSlope, maxSlope);
  }

  // Empirical residual standard deviation for 80% confidence band
  let sqErrSum = 0;
  for (const d of calibrationSlice) {
    const fitted = weightedBaseline * (dowSeasonalIndex[d.dowIdx] || 1);
    const err = d.orders - fitted;
    sqErrSum += err * err;
  }
  const residualStd = n > 1 ? Math.sqrt(sqErrSum / (n - 1)) : Math.max(2, weightedBaseline * 0.15);
  const effectiveSigma = Math.max(residualStd, Math.max(1.5, weightedBaseline * 0.08));

  // Visible historical window slice
  const visibleHistory = allHistory.slice(-lookbackDays);
  const lastHistoryDay = visibleHistory[visibleHistory.length - 1];

  const historicalPoints: DemandForecastPoint[] = visibleHistory.map((d, idx) => {
    const isBridge = idx === visibleHistory.length - 1;
    return {
      date: d.date,
      label: d.label,
      fullDateLabel: d.fullDateLabel,
      dayOfWeek: d.dayOfWeek,
      isForecast: false,
      isBridgePoint: isBridge,
      actualOrders: d.orders,
      actualNetSales: d.netSales,
      predictedOrders: isBridge ? d.orders : null,
      predictedRevenue: isBridge ? d.netSales : null,
      lowerBoundOrders: isBridge ? d.orders : null,
      upperBoundOrders: isBridge ? d.orders : null,
      bandBase: isBridge ? d.orders : null,
      bandSpread: isBridge ? 0 : null,
      revenueBandBase: isBridge ? d.netSales : null,
      revenueBandSpread: isBridge ? 0 : null,
      lowerBoundRevenue: isBridge ? d.netSales : null,
      upperBoundRevenue: isBridge ? d.netSales : null,
      seasonalIndex: dowSeasonalIndex[d.dowIdx] || 1,
      prepHint: null,
    };
  });

  // Build 7-day future forecast points
  const forecastDays: DemandForecastPoint[] = [];
  for (let h = 1; h <= 7; h++) {
    const futureDate = addUtcDays(lastHistoryDay.date, h);
    const meta = getDateMeta(futureDate);
    const seasonal = dowSeasonalIndex[meta.dowIdx] || 1;
    const trendComponent = slopePerDay * Math.sqrt(h);
    const rawPredicted = Math.max(0, (weightedBaseline + trendComponent) * seasonal);
    const predictedOrders = Math.max(0, Math.round(rawPredicted));

    // 80% CI (~1.28 * sigma * sqrt(1 + 0.12*h))
    const halfBand = Math.max(1, Math.round(1.28 * effectiveSigma * Math.sqrt(1 + 0.12 * h)));
    const lowerBoundOrders = Math.max(0, predictedOrders - halfBand);
    const upperBoundOrders = predictedOrders + halfBand;

    const predictedRevenue = round2(predictedOrders * trailingAov);
    const lowerBoundRevenue = round2(lowerBoundOrders * trailingAov);
    const upperBoundRevenue = round2(upperBoundOrders * trailingAov);

    const ratioToAvg = meanOrders > 0 ? predictedOrders / meanOrders : 1;
    const prepHint: PrepStaffingHint =
      ratioToAvg >= 1.18
        ? 'Peak Prep'
        : ratioToAvg >= 1.05
        ? 'Elevated'
        : ratioToAvg <= 0.85
        ? 'Light'
        : 'Normal';

    forecastDays.push({
      date: futureDate,
      label: meta.label,
      fullDateLabel: meta.fullDateLabel,
      dayOfWeek: meta.dayOfWeek,
      isForecast: true,
      isBridgePoint: false,
      actualOrders: null,
      actualNetSales: null,
      predictedOrders,
      predictedRevenue,
      lowerBoundOrders,
      upperBoundOrders,
      bandBase: lowerBoundOrders,
      bandSpread: Math.max(0, upperBoundOrders - lowerBoundOrders),
      revenueBandBase: lowerBoundRevenue,
      revenueBandSpread: Math.max(0, round2(upperBoundRevenue - lowerBoundRevenue)),
      lowerBoundRevenue,
      upperBoundRevenue,
      seasonalIndex: seasonal,
      prepHint,
    });
  }

  const projected7DayOrders = forecastDays.reduce((s, d) => s + (d.predictedOrders || 0), 0);
  const projected7DayRevenue = round2(forecastDays.reduce((s, d) => s + (d.predictedRevenue || 0), 0));
  const avgDailyPredictedOrders = round1(projected7DayOrders / 7);

  const histVisibleAvg =
    visibleHistory.length > 0
      ? round1(visibleHistory.reduce((s, d) => s + d.orders, 0) / visibleHistory.length)
      : null;

  const trendDeltaPct =
    histVisibleAvg !== null && histVisibleAvg > 0
      ? round1(((avgDailyPredictedOrders - histVisibleAvg) / histVisibleAvg) * 100)
      : null;

  const peakForecastPoint = forecastDays.reduce<DemandForecastPoint | null>(
    (best, cur) =>
      !best || (cur.predictedOrders || 0) > (best.predictedOrders || 0) ? cur : best,
    null
  );

  const confidence: ForecastConfidenceLevel =
    n >= 14 ? 'high' : n >= 7 ? 'medium' : 'low';

  const methodologyNote =
    confidence === 'high'
      ? `Calibrated on ${n} reported POS sales days using day-of-week seasonality, recency-weighted baseline, and dampened trend with an 80% prediction band.`
      : confidence === 'medium'
      ? `Calibrated on ${n} reported POS sales days using weekly seasonality and recency weighting. Sync 14+ days for higher confidence.`
      : `Low-sample baseline from ${n} reported POS day(s). Sync at least 7–14 days of daily POS summaries to unlock weekday seasonality.`;

  return {
    hasData: true,
    historyDaysUsed: n,
    lookbackDays,
    forecastHorizonDays: 7,
    confidence,
    methodologyNote,
    forecastStartLabel: lastHistoryDay.label,
    forecastEndLabel: forecastDays[forecastDays.length - 1]?.label || null,
    points: [...historicalPoints, ...forecastDays],
    forecastDays,
    summary: {
      historicalAvgDailyOrders: histVisibleAvg,
      projected7DayOrders,
      avgDailyPredictedOrders,
      trendDeltaPct,
      projected7DayRevenue,
      trailingAvgOrderValue: trailingAov > 0 ? trailingAov : null,
      peakForecastDay: peakForecastPoint
        ? {
            date: peakForecastPoint.date,
            label: peakForecastPoint.label,
            dayOfWeek: peakForecastPoint.dayOfWeek,
            predictedOrders: peakForecastPoint.predictedOrders || 0,
            upperBoundOrders: peakForecastPoint.upperBoundOrders || 0,
            predictedRevenue: peakForecastPoint.predictedRevenue || 0,
          }
        : null,
    },
  };
}
