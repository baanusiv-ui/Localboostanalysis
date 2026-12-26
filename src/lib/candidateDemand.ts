import { isValidDateKey, periodWindow, type ExecutivePeriod } from './executiveDashboard.ts';
import { parseSyncTimestamp } from './dataState.ts';
import { validatedDemand, type DemandRow } from './unitEconomics.ts';
import type { ExchangeLoad } from './executivePosExchange.ts';

/** Aggregate only reported gross units, never infer net revenue or absent days. */
export function candidateDemand(exchange: ExchangeLoad | null, period: ExecutivePeriod, now: number) {
  const window = periodWindow(period, now);
  const byDay = new Map<string, { revision: number; rows: DemandRow[] }>();
  if (exchange && !exchange.disabled) {
    for (const day of exchange.productDemandByDay ?? []) {
      if (!isValidDateKey(day.day) || day.day < window.startDate || day.day > window.endDate ||
          parseSyncTimestamp(day.publishedAt, now) === null ||
          !Number.isSafeInteger(day.revision) || day.revision < 1) continue;
      const rows = validatedDemand(day.rows);
      if (rows === null) continue;
      if ((byDay.get(day.day)?.revision ?? 0) < day.revision) byDay.set(day.day, { revision: day.revision, rows });
    }
  }
  const totals = new Map<string, number>();
  for (const day of byDay.values()) for (const row of day.rows) {
    const total = (totals.get(row.productId) ?? 0) + row.grossUnitsSold;
    if (!Number.isSafeInteger(total)) return { window, reportedDays: byDay.size, ranked: null };
    totals.set(row.productId, total);
  }
  const ranked = byDay.size ? [...totals].map(([productId, grossUnitsSold]) => ({ productId, grossUnitsSold }))
    .sort((a, b) => b.grossUnitsSold - a.grossUnitsSold || a.productId.localeCompare(b.productId)) : null;
  return { window, reportedDays: byDay.size, ranked };
}
