/**
 * Browser-safe adapter between the approved read-only candidate POS exchange
 * (GET /api/candidate/pos-exchange/daily?day=YYYY-MM-DD) and the Executive Dashboard's daily-summary rows.
 * No Firebase, no writes, no new backend. Missing days stay missing (never zero).
 */
import {validateCandidateEconomics,type CandidateEconomics} from './candidateEconomics.ts';
import { validatedDemand, type DemandRow } from './unitEconomics.ts';
import { EXECUTIVE_PERIODS, addDays, isValidDateKey, istDateKey, periodWindow, type ExecutivePeriod, type PosSalesSummary } from './executiveDashboard.ts';

export const EXCHANGE_PROVIDER = 'pos_candidate_exchange';
export const MAX_EXCHANGE_DAYS = 62;

/** Exchange periods offered by the candidate: one request per day, so 90 days is not offered (documented dependency). */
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
  productDemandByDay?: {day:string;revision:number;publishedAt:string;rows:DemandRow[]}[];
}

export async function loadExchangeSales(opts: {
  getToken: () => Promise<string | null>;
  days: string[];
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  concurrency?: number;
}): Promise<ExchangeLoad> {
  const doFetch = opts.fetchImpl ?? fetch;
  const token = await opts.getToken();
  if (!token) throw new Error('Authorized PBOS session required');
  const out: ExchangeLoad = { rows: [], missingDays: [], failedDays: [], disabled: false, productDemandByDay: [], economicsByDay: [] };
  const queue = [...opts.days];
  const worker = async () => {
    for (let day = queue.shift(); day !== undefined; day = queue.shift()) {
      if (opts.signal?.aborted) return;
      try {
        const r = await doFetch('/api/candidate/pos-exchange/daily?day=' + encodeURIComponent(day), {
          signal: opts.signal, cache: 'no-store', credentials: 'omit', headers: { Authorization: 'Bearer ' + token },
        });
        const v = (await r.json()) as ExchangeReply;
        if (r.status === 503 && v?.state === 'disabled') { out.disabled = true; continue; }
        if (!r.ok || !v || v.ok !== true || v.day !== day) { out.failedDays.push(day); continue; }
        if (v.state === 'missing') { out.missingDays.push(day); continue; }
        const row = replyToSummary(day, v);
        if (row) {
          const demand=validatedDemand(v.snapshot?.productDemand);
          const economics=validateCandidateEconomics(v.snapshot?.economics,demand??[],v.snapshot?.totals?.grossCollectedPaise);
          if(economics&&demand===null)throw Error('Missing product demand');
          out.rows.push(row);
          if(economics&&typeof v.publishedAt==='string'&&typeof v.revision==='number')
            out.economicsByDay!.push({day,revision:v.revision,publishedAt:v.publishedAt,economics});
          if(demand!==null&&typeof v.publishedAt==='string'&&typeof v.revision==='number')
            out.productDemandByDay!.push({day,revision:v.revision,publishedAt:v.publishedAt,rows:demand});
        } else out.failedDays.push(day);
      } catch {
        if (opts.signal?.aborted) return;
        out.failedDays.push(day);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.concurrency ?? 6, 8)) }, worker));
  out.rows.sort((a, b) => a.periodDate.localeCompare(b.periodDate));
  out.failedDays.sort(); out.missingDays.sort();
  out.economicsByDay!.sort((a,b)=>a.day.localeCompare(b.day));
  out.productDemandByDay!.sort((a,b)=>a.day.localeCompare(b.day));
  return out;
}
