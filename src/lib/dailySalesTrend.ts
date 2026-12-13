import { deduplicatePosSummaries } from './posSummaryDedup';
import type { PosSalesSummary } from './api';

export type SalesTrendWindowKey = '7d' | '14d' | '30d' | 'all';

export interface DailySalesTrendPoint {
  date: string; // YYYY-MM-DD
  label: string; // e.g. "20 Nov"
  fullDateLabel: string; // e.g. "Thu, 20 Nov 2026"
  grossSales: number;
  netSales: number;
  taxAmount: number;
  orderCount: number;
  avgOrderValue: number;
  dineInOrders: number | null;
  takeawayOrders: number | null;
  deliveryOrders: number | null;
}

export interface DailySalesTrendSummary {
  window: SalesTrendWindowKey;
  points: DailySalesTrendPoint[];
  totalNetSales: number;
  totalGrossSales: number;
  totalOrders: number;
  avgDailyNetSales: number | null;
  avgTicketSize: number | null;
  peakDay: {
    date: string;
    label: string;
    netSales: number;
    orderCount: number;
  } | null;
  deltaPctVsPrior: number | null;
  hasData: boolean;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function parseIsoDay(raw?: string | null): string | null {
  if (!raw) return null;
  const match = String(raw).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function formatDayLabels(isoDate: string): { label: string; fullDateLabel: string } {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return { label: isoDate, fullDateLabel: isoDate };
  const dt = new Date(Date.UTC(y, m - 1, d));
  const mon = MONTH_SHORT[dt.getUTCMonth()] || '';
  const dow = DAY_SHORT[dt.getUTCDay()] || '';
  return {
    label: `${d} ${mon}`,
    fullDateLabel: `${dow}, ${d} ${mon} ${y}`,
  };
}

export function buildDailySalesTrendSeries(
  summaries: PosSalesSummary[],
  windowKey: SalesTrendWindowKey = '30d',
  referenceDate?: Date
): DailySalesTrendSummary {
  const rawList = Array.isArray(summaries) ? summaries : [];

  // Prefer explicit daily records; fall back to any valid YYYY-MM-DD rows if none tagged 'daily'
  const dailyOnly = rawList.filter((s) => s.periodType === 'daily' && parseIsoDay(s.periodDate) !== null);
  const sourceRows =
    dailyOnly.length > 0
      ? dailyOnly
      : rawList.filter((s) => parseIsoDay(s.periodDate) !== null);

  // Merge/aggregate by YYYY-MM-DD
  const byDate = new Map<
    string,
    {
      grossSales: number;
      netSales: number;
      taxAmount: number;
      orderCount: number;
      dineInOrders: number;
      takeawayOrders: number;
      completeDineIn: boolean;
      completeTakeaway: boolean;
    }
  >();

  for (const row of deduplicatePosSummaries(sourceRows)) {
    const day = parseIsoDay(row.periodDate);
    if (!day || !Number.isFinite(row.netSales) || !Number.isFinite(row.grossSales) || !Number.isSafeInteger(row.orderCount) || row.orderCount < 0) continue;
    const prev = byDate.get(day) || {
      grossSales: 0,
      netSales: 0,
      taxAmount: 0,
      orderCount: 0,
      dineInOrders: 0,
      takeawayOrders: 0,
      completeDineIn: true,
      completeTakeaway: true,
    };
    const gross = Math.max(0, Number(row.grossSales || 0));
    const netRaw = Number(row.netSales);
    const net = netRaw;
    const tax = Math.max(0, Number(row.taxAmount ?? Math.max(0, gross - net)));
    const orders = Math.max(0, Math.round(Number(row.orderCount || 0)));

    prev.grossSales += gross;
    prev.netSales += net;
    prev.taxAmount += tax;
    prev.orderCount += orders;

    if (typeof row.dineInOrders === 'number' && Number.isSafeInteger(row.dineInOrders) && row.dineInOrders >= 0) prev.dineInOrders += row.dineInOrders;
    else prev.completeDineIn = false;
    if (typeof row.takeawayOrders === 'number' && Number.isSafeInteger(row.takeawayOrders) && row.takeawayOrders >= 0) prev.takeawayOrders += row.takeawayOrders;
    else prev.completeTakeaway = false;

    byDate.set(day, prev);
  }

  const allPoints: DailySalesTrendPoint[] = Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, agg]) => {
      const { label, fullDateLabel } = formatDayLabels(date);
      const grossSales = round2(agg.grossSales);
      const netSales = round2(agg.netSales);
      const avgOrderValue =
        agg.orderCount > 0 ? round2((grossSales > 0 ? grossSales : netSales) / agg.orderCount) : 0;
      const dineInOrders = agg.completeDineIn ? agg.dineInOrders : null;
      const takeawayOrders = agg.completeTakeaway ? agg.takeawayOrders : null;
      // No explicit delivery field in the reported summary contract.
      const deliveryOrders = null;

      return {
        date,
        label,
        fullDateLabel,
        grossSales,
        netSales,
        taxAmount: round2(agg.taxAmount),
        orderCount: agg.orderCount,
        avgOrderValue,
        dineInOrders,
        takeawayOrders,
        deliveryOrders,
      };
    });

  if (allPoints.length === 0) {
    return {
      window: windowKey,
      points: [],
      totalNetSales: 0,
      totalGrossSales: 0,
      totalOrders: 0,
      avgDailyNetSales: null,
      avgTicketSize: null,
      peakDay: null,
      deltaPctVsPrior: null,
      hasData: false,
    };
  }

  // Filter by trailing window anchored to the latest synced sales date (or referenceDate if newer & within data)
  let filteredPoints = allPoints;
  let priorPoints: DailySalesTrendPoint[] = [];

  if (windowKey !== 'all') {
    const windowDays = windowKey === '7d' ? 7 : windowKey === '14d' ? 14 : 30;
    const latestPointDate = allPoints[allPoints.length - 1].date;
    const anchorMs = referenceDate
      ? Math.min(referenceDate.getTime(), Date.parse(`${latestPointDate}T23:59:59Z`))
      : Date.parse(`${latestPointDate}T23:59:59Z`);
    const effectiveAnchorMs = Number.isFinite(anchorMs)
      ? Math.max(anchorMs, Date.parse(`${latestPointDate}T00:00:00Z`))
      : Date.parse(`${latestPointDate}T00:00:00Z`);

    const windowStartIso = new Date(effectiveAnchorMs - (windowDays - 1) * 86400000)
      .toISOString()
      .slice(0, 10);
    const priorEndIso = new Date(Date.parse(`${windowStartIso}T00:00:00Z`) - 86400000)
      .toISOString()
      .slice(0, 10);
    const priorStartIso = new Date(
      Date.parse(`${priorEndIso}T00:00:00Z`) - (windowDays - 1) * 86400000
    )
      .toISOString()
      .slice(0, 10);

    filteredPoints = allPoints.filter((p) => p.date >= windowStartIso && p.date <= latestPointDate);
    priorPoints = allPoints.filter((p) => p.date >= priorStartIso && p.date <= priorEndIso);
  }

  const totalNetSales = round2(filteredPoints.reduce((sum, p) => sum + p.netSales, 0));
  const totalGrossSales = round2(filteredPoints.reduce((sum, p) => sum + p.grossSales, 0));
  const totalOrders = filteredPoints.reduce((sum, p) => sum + p.orderCount, 0);
  const avgDailyNetSales =
    filteredPoints.length > 0 ? round2(totalNetSales / filteredPoints.length) : null;
  const avgTicketSize =
    totalOrders > 0 ? round2((totalGrossSales > 0 ? totalGrossSales : totalNetSales) / totalOrders) : null;

  const peakPoint = filteredPoints.reduce<DailySalesTrendPoint | null>(
    (best, cur) => (!best || cur.netSales > best.netSales ? cur : best),
    null
  );

  const priorNetSales = round2(priorPoints.reduce((sum, p) => sum + p.netSales, 0));
  const deltaPctVsPrior =
    priorPoints.length > 0 && priorNetSales > 0
      ? round2(((totalNetSales - priorNetSales) / priorNetSales) * 100)
      : null;

  return {
    window: windowKey,
    points: filteredPoints,
    totalNetSales,
    totalGrossSales,
    totalOrders,
    avgDailyNetSales,
    avgTicketSize,
    peakDay: peakPoint
      ? {
          date: peakPoint.date,
          label: peakPoint.label,
          netSales: peakPoint.netSales,
          orderCount: peakPoint.orderCount,
        }
      : null,
    deltaPctVsPrior,
    hasData: filteredPoints.length > 0,
  };
}
