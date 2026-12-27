import { isValidDateKey, periodWindow, type ExecutivePeriod } from './executiveDashboard.ts';
import { parseSyncTimestamp } from './dataState.ts';
import { validatedDemand, type DemandRow } from './unitEconomics.ts';
import type { ExchangeLoad } from './executivePosExchange.ts';

/** A revision replaces a full day. Withhold ties instead of selecting by input order. */
export function latestDailySnapshots<T extends {day:string;revision:number;publishedAt:string}>(
  records:readonly T[], window:{startDate:string;endDate:string}, now:number
): T[] {
  const latest = new Map<string,T>();
  const conflicts = new Set<string>();
  for (const record of records) {
    const {day,revision}=record;
    if (!isValidDateKey(day) || day<window.startDate || day>window.endDate ||
        !Number.isSafeInteger(revision) || revision<1) continue;
    const prior=latest.get(day);
    if (prior && prior.revision>revision) continue;
    if (prior?.revision===revision) conflicts.add(day);
    else conflicts.delete(day);
    latest.set(day,record);
  }
  return [...latest.values()].filter(r=>!conflicts.has(r.day)&&parseSyncTimestamp(r.publishedAt,now)!==null);
}

/** Aggregate only reported gross units, never infer net revenue or absent days. */
export function candidateDemand(exchange: ExchangeLoad | null, period: ExecutivePeriod, now: number) {
  const window = periodWindow(period, now);
  const byDay = new Map<string, { rows: DemandRow[] }>();
  for (const day of latestDailySnapshots(exchange?.disabled?[]:exchange?.productDemandByDay??[],window,now)) {
    const rows=validatedDemand(day.rows);
    if(rows)byDay.set(day.day,{rows});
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
