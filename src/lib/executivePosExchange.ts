/**
 * Browser-safe adapter between the approved read-only candidate POS exchange
 * (GET /api/candidate/pos-exchange/range?start=YYYY-MM-DD&end=YYYY-MM-DD) and the Executive Dashboard's daily-summary rows.
 * No Firebase, no writes. Missing days stay missing (never zero).
 */
import {validateCandidateEconomics,type CandidateEconomics} from './candidateEconomics.ts';
import {validateCandidateFinancials,type CandidateFinancialsByDay} from './candidateFinancials.ts';
import { validatedDemand, type DemandRow } from './unitEconomics.ts';
import { EXECUTIVE_PERIODS, addDays, isValidDateKey, istDateKey, periodWindow, type ExecutivePeriod, type PosSalesSummary } from './executiveDashboard.ts';

export const EXCHANGE_PROVIDER = 'pos_candidate_exchange';
export const MAX_EXCHANGE_DAYS = 62;

export type DateRangePage = { start: string; end: string; days: string[] };

/**
 * Splits an arbitrary closed IST date range (including >62 days such as 90d/180d/365d)
 * into ordered, non-overlapping pages bounded by `pageSize` (default `MAX_EXCHANGE_DAYS`).
 * Preserves server safety cap per request while enabling extended historical analysis.
 */
export function paginateDateRange(
  startDate: string,
  endDate: string,
  pageSize: number = MAX_EXCHANGE_DAYS
): DateRangePage[] {
  if (!isValidDateKey(startDate) || !isValidDateKey(endDate)) {
    throw new RangeError('Invalid start or end date');
  }
  if (startDate > endDate) {
    throw new RangeError('startDate must be on or before endDate');
  }
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > MAX_EXCHANGE_DAYS) {
    throw new RangeError(`pageSize must be an integer between 1 and ${MAX_EXCHANGE_DAYS}`);
  }
  const pages: DateRangePage[] = [];
  let cursor = startDate;
  while (cursor <= endDate) {
    const days: string[] = [];
    for (let i = 0; i < pageSize && cursor <= endDate; i++) {
      days.push(cursor);
      cursor = addDays(cursor, 1);
    }
    pages.push({ start: days[0], end: days[days.length - 1], days });
  }
  return pages;
}

/** Exchange periods offered by the candidate: a bounded 62-day range, so 90 days is not offered. */
export const CANDIDATE_PERIODS = EXECUTIVE_PERIODS.filter((p) => p.days <= 30);

/** IST dates to read: today (provisional) plus the current and previous completed windows for the period. */
export function exchangeDaysForPeriod(period: ExecutivePeriod, now: number = Date.now()): string[] {
  const today = istDateKey(now);
  const win = periodWindow(period, now);
  const days = new Set<string>([today]);
  if (period !== 'today') for (let i = 0; i < win.days * 2; i++) days.add(addDays(win.startDate, -win.days + i));
  const list = [...days].sort();
  if (list.length > MAX_EXCHANGE_DAYS) throw new RangeError('Too many exchange days requested');
  return list;
}

interface HourRow { hour: number; bills: number }
export interface ExchangeReply {
  ok?: boolean;
  day?: string;
  state?: string;
  authoritative?: boolean;
  revision?: number;
  publishedAt?: string | null;
  snapshot?: {
    totals?: { bills?: number; netRevenuePaise?: number; grossCollectedPaise?: number };
    hourlySales?: HourRow[] | null;
    productDemand?: unknown;
    economics?: unknown;
    financials?: unknown;
  } | null;
}

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n);

/** Maps one validated candidate reply to a summary row, or null if it is not a usable candidate snapshot. */
export function replyToSummary(day: string, reply: ExchangeReply): PosSalesSummary | null {
  if (!isValidDateKey(day) || !reply || reply.ok !== true || reply.day !== day || reply.state !== 'candidate' || reply.authoritative !== false) return null;
  const totals = reply.snapshot?.totals;
  if (!totals || !isInt(totals.bills) || !isInt(totals.netRevenuePaise) || !isInt(reply.revision) || reply.revision < 1) return null;
  const net = totals.netRevenuePaise / 100;
  const gross = isInt(totals.grossCollectedPaise) ? totals.grossCollectedPaise / 100 : net;
  const hourly = reply.snapshot?.hourlySales;
  let hourlyOrders: Record<string, number> | undefined;
  if (Array.isArray(hourly)) {
    const seen = new Set<number>();
    hourlyOrders = {};
    for (const h of hourly) {
      if (!h || !isInt(h.hour) || h.hour < 0 || h.hour > 23 || !isInt(h.bills) || h.bills < 0 || seen.has(h.hour)) { hourlyOrders = undefined; break; }
      seen.add(h.hour);
      hourlyOrders[String(h.hour)] = h.bills;
    }
  }
  return {
    id: reply.revision,
    restaurantId: 0,
    periodDate: day,
    periodType: 'daily',
    grossSales: gross,
    netSales: net,
    orderCount: totals.bills,
    avgOrderValue: totals.bills > 0 ? Math.round((net / totals.bills) * 100) / 100 : 0,
    ...(hourlyOrders ? { hourlyOrders } : {}),
    dedupeKey: `${EXCHANGE_PROVIDER}:${day}:r${reply.revision}`,
    sourceProvider: EXCHANGE_PROVIDER,
    // An absent or unparseable publication time leaves syncedAt empty, which the dashboard rejects as unverified.
    syncedAt: typeof reply.publishedAt === 'string' ? reply.publishedAt : '',
  };
}

export interface ExchangeLoad {
  rows: PosSalesSummary[];
  /** Days the exchange answered as "no snapshot published" (not zero sales). */
  missingDays: string[];
  /** Days that could not be read (network, auth, validation). */
  failedDays: string[];
  /** The exchange reported it is disabled. */
  disabled: boolean;
  /** Gross posted units before refunds; absent is not zero or net sales. */
  economicsByDay?: {day:string;revision:number;publishedAt:string;economics:CandidateEconomics}[];
  /** Optional post-refund ledger financials; absent stays null (never zero). */
  financialsByDay?: CandidateFinancialsByDay[];
  productDemandByDay?: {day:string;revision:number;publishedAt:string;rows:DemandRow[]}[];
}

export async function loadExchangeSales(opts: {
  getToken: () => Promise<string | null>;
  days: string[];
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<ExchangeLoad> {
  const doFetch = opts.fetchImpl ?? fetch;
  const token = await opts.getToken();
  if (!token) throw new Error('Authorized PBOS session required');
  const out: ExchangeLoad = { rows: [], missingDays: [], failedDays: [], disabled: false, productDemandByDay: [], economicsByDay: [], financialsByDay: [] };
  const days = [...opts.days].sort();
  if (!days.length || days.length > MAX_EXCHANGE_DAYS || days.some((day,i) => !isValidDateKey(day) || (i>0 && day!==addDays(days[i-1],1)))) throw new RangeError('Invalid contiguous exchange range');
  const start=days[0], end=days[days.length-1];
  try {
    if(opts.signal?.aborted)return out;
    const response=await doFetch('/api/candidate/pos-exchange/range?start='+encodeURIComponent(start)+'&end='+encodeURIComponent(end),{
      signal:opts.signal,cache:'no-store',credentials:'omit',headers:{Authorization:'Bearer '+token},
    });
    const v=await response.json();
    if(opts.signal?.aborted)return out;
    if(response.status===503&&v?.state==='disabled'){out.disabled=true;return out;}
    if(!response.ok||v?.ok!==true||v.authoritative!==false||v.start!==start||v.end!==end||!Array.isArray(v.replies)||v.replies.length!==days.length)throw Error('Invalid exchange range');
    const byDay=new Map<string,ExchangeReply>();
    for(const reply of v.replies){
      if(!reply||typeof reply.day!=='string'||!days.includes(reply.day)||byDay.has(reply.day))throw Error('Invalid range day identity');
      byDay.set(reply.day,reply);
    }
    for(const day of days){
      const reply=byDay.get(day)!;
      if(reply.ok===true&&reply.authoritative===false&&reply.state==='missing'&&reply.snapshot===null){out.missingDays.push(day);continue;}
      try{
        const row=replyToSummary(day,reply);
        if(!row)throw Error('Invalid candidate snapshot');
        const demand=validatedDemand(reply.snapshot?.productDemand);
        const economics=validateCandidateEconomics(reply.snapshot?.economics,demand??[],reply.snapshot?.totals?.grossCollectedPaise);
        const financials=validateCandidateFinancials(reply.snapshot?.financials);
        if(economics&&demand===null)throw Error('Missing product demand');
        out.rows.push(row);
        if(economics&&typeof reply.publishedAt==='string'&&typeof reply.revision==='number')
          out.economicsByDay!.push({day,revision:reply.revision,publishedAt:reply.publishedAt,economics});
        if(financials&&typeof reply.publishedAt==='string'&&typeof reply.revision==='number')
          out.financialsByDay!.push({day,revision:reply.revision,publishedAt:reply.publishedAt,financials});
        if(demand!==null&&typeof reply.publishedAt==='string'&&typeof reply.revision==='number')
          out.productDemandByDay!.push({day,revision:reply.revision,publishedAt:reply.publishedAt,rows:demand});
      }catch{out.failedDays.push(day);}
    }
  }catch{
    if(!opts.signal?.aborted)out.failedDays=days;
  }
  return out;
}
