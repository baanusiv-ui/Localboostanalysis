/**
 * Pure business logic for the Executive Dashboard.
 *
 * Rules enforced here (and covered by tests/executive-dashboard.test.ts):
 *  - Business day = Asia/Kolkata calendar day. Currency = INR.
 *  - A missing figure is `null`, never 0. Missing days stay `null` in series.
 *  - Nothing is hardcoded: every output derives from the rows/inputs passed in.
 *  - POS rows are read-only inputs; nothing here writes anywhere.
 */
import type { PosSalesSummary } from './api';
import { deduplicatePosSummaries } from './posSummaryDedup';
import { STALE_AFTER_MS, sourceDataState, type DataState } from './dataState';

export const BUSINESS_TIME_ZONE = 'Asia/Kolkata';
export type ExecutivePeriod = 'today' | '7d' | '30d' | '90d';
export const EXECUTIVE_PERIODS: ReadonlyArray<{ id: ExecutivePeriod; label: string; days: number }> = [
  { id: 'today', label: 'Today', days: 1 },
  { id: '7d', label: '7 days', days: 7 },
  { id: '30d', label: '30 days', days: 30 },
  { id: '90d', label: '90 days', days: 90 },
];

const DAY_MS = 86_400_000;

/* ───────────────────────── IST + INR helpers ───────────────────────── */

/** YYYY-MM-DD of the Asia/Kolkata calendar day containing `instant`. */
export function istDateKey(instant: Date | number = Date.now()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDays(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + delta * DAY_MS).toISOString().slice(0, 10);
}

/** ₹ with Indian digit grouping; `null` when the value is not a finite number. */
export function formatInr(value: number | null | undefined, maximumFractionDigits = 0): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits })}`;
}

export function formatIstDateTime(iso: string | null | undefined): string | null {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return null;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: BUSINESS_TIME_ZONE, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true,
  }).format(new Date(ms)) + ' IST';
}

/* ───────────────────────── Source state ───────────────────────── */

const NOT_CONNECTED_STATES = new Set(['NOT_CONFIGURED', 'DISCONNECTED']);

/**
 * Verified / Stale / Unavailable / Not connected.
 * `service === undefined` means the backend reported no evidence for this source.
 */
export function executiveSourceState(
  input: { service?: { canonicalState?: string | null } | null; lastSyncAt?: string | null; loading?: boolean },
  now: number = Date.now(),
): DataState {
  if (input.loading) return 'loading';
  const canonical = input.service?.canonicalState ?? null;
  if (canonical && NOT_CONNECTED_STATES.has(canonical)) return 'not_connected';
  return sourceDataState({ canonicalState: canonical, lastSyncAt: input.lastSyncAt ?? null }, now);
}

/* ───────────────────────── Sales + comparison ───────────────────────── */

export interface SalesDay {
  date: string;
  netSales: number | null;
  orders: number | null;
  /** null = no row for that day (not zero). */
  hasData: boolean;
}

export interface PeriodTotals {
  startDate: string;
  endDate: string;
  days: number;
  /** Days that actually have a POS row. */
  daysWithData: number;
  netSales: number | null;
  orders: number | null;
  avgTransactionValue: number | null;
}

export interface ExecutiveSales {
  period: ExecutivePeriod;
  today: { date: string; netSales: number | null; orders: number | null; avgTransactionValue: number | null };
  current: PeriodTotals;
  previous: PeriodTotals;
  /** null when either side has no data, or the previous side is 0. */
  deltaSalesPct: number | null;
  deltaOrdersPct: number | null;
  deltaAvgValuePct: number | null;
  series: SalesDay[];
  latestDataDate: string | null;
}

function valid(row: PosSalesSummary): boolean {
  return Number.isFinite(row.netSales) && Number.isSafeInteger(row.orderCount) && row.orderCount >= 0 && /^\d{4}-\d{2}-\d{2}/.test(String(row.periodDate || ''));
}

function pctChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function totals(byDay: Map<string, { net: number; orders: number }>, endDate: string, days: number): PeriodTotals {
  const startDate = addDays(endDate, -(days - 1));
  let net = 0; let orders = 0; let present = 0;
  for (let i = 0; i < days; i++) {
    const row = byDay.get(addDays(startDate, i));
    if (!row) continue;
    present++; net += row.net; orders += row.orders;
  }
  const has = present > 0;
  return {
    startDate, endDate, days, daysWithData: present,
    netSales: has ? Math.round(net * 100) / 100 : null,
    orders: has ? orders : null,
    avgTransactionValue: has && orders > 0 ? Math.round((net / orders) * 100) / 100 : null,
  };
}

/** Builds today's figures, the selected period, and the equal-length previous period (IST days). */
export function buildExecutiveSales(
  summaries: readonly PosSalesSummary[] | null | undefined,
  period: ExecutivePeriod,
  now: number = Date.now(),
): ExecutiveSales {
  const days = EXECUTIVE_PERIODS.find((p) => p.id === period)!.days;
  const rows = deduplicatePosSummaries((summaries ?? []).filter((r) => r.periodType === 'daily' && valid(r)));
  const byDay = new Map<string, { net: number; orders: number }>();
  for (const r of rows) {
    const key = String(r.periodDate).slice(0, 10);
    const prev = byDay.get(key) ?? { net: 0, orders: 0 };
    prev.net += Number(r.netSales); prev.orders += Number(r.orderCount);
    byDay.set(key, prev);
  }
  const todayKey = istDateKey(now);
  const todayRow = byDay.get(todayKey);
  const current = totals(byDay, todayKey, days);
  const previous = totals(byDay, addDays(todayKey, -days), days);
  const series: SalesDay[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(current.startDate, i);
    const row = byDay.get(date);
    series.push({ date, netSales: row ? Math.round(row.net * 100) / 100 : null, orders: row ? row.orders : null, hasData: Boolean(row) });
  }
  const dates = [...byDay.keys()].sort();
  return {
    period,
    today: {
      date: todayKey,
      netSales: todayRow ? Math.round(todayRow.net * 100) / 100 : null,
      orders: todayRow ? todayRow.orders : null,
      avgTransactionValue: todayRow && todayRow.orders > 0 ? Math.round((todayRow.net / todayRow.orders) * 100) / 100 : null,
    },
    current, previous,
    deltaSalesPct: pctChange(current.netSales, previous.netSales),
    deltaOrdersPct: pctChange(current.orders, previous.orders),
    deltaAvgValuePct: pctChange(current.avgTransactionValue, previous.avgTransactionValue),
    series,
    latestDataDate: dates.length ? dates[dates.length - 1] : null,
  };
}

/* ───────────────────────── Footfall / peak hours ───────────────────────── */

export interface HourBucket { hour: number; label: string; orders: number }
export interface PeakHours {
  buckets: HourBucket[];
  peak: HourBucket | null;
  /** Total unique customers over the window when every row reports it; otherwise null. */
  uniqueCustomers: number | null;
}

/** Accepts "14", "14:00", "2 PM", "2PM". Returns 0-23 or null. */
export function parseHourKey(key: string): number | null {
  const raw = String(key).trim().toUpperCase();
  const m = raw.match(/^(\d{1,2})(?::\d{2})?\s*(AM|PM)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  if (m[2]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[2] === 'PM' ? 12 : 0);
  }
  return h >= 0 && h <= 23 ? h : null;
}

function hourLabel(h: number): string {
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`;
}

export function buildPeakHours(
  summaries: readonly PosSalesSummary[] | null | undefined,
  period: ExecutivePeriod,
  now: number = Date.now(),
): PeakHours | null {
  const days = EXECUTIVE_PERIODS.find((p) => p.id === period)!.days;
  const end = istDateKey(now);
  const start = addDays(end, -(days - 1));
  const rows = deduplicatePosSummaries((summaries ?? []).filter((r) => r.periodType === 'daily' && valid(r)))
    .filter((r) => { const d = String(r.periodDate).slice(0, 10); return d >= start && d <= end; });
  const map = new Map<number, number>();
  for (const r of rows) {
    if (!r.hourlyOrders || typeof r.hourlyOrders !== 'object') continue;
    for (const [k, v] of Object.entries(r.hourlyOrders)) {
      const h = parseHourKey(k); const n = Number(v);
      if (h === null || !Number.isFinite(n) || n < 0) continue;
      map.set(h, (map.get(h) ?? 0) + n);
    }
  }
  const customers = rows.map((r) => r.uniqueCustomers);
  const uniqueCustomers = rows.length > 0 && customers.every((c) => typeof c === 'number' && Number.isFinite(c) && c >= 0)
    ? (customers as number[]).reduce((a, b) => a + b, 0) : null;
  if (map.size === 0 && uniqueCustomers === null) return null;
  const buckets = [...map.entries()].sort(([a], [b]) => a - b).map(([hour, orders]) => ({ hour, label: hourLabel(hour), orders }));
  const peak = buckets.reduce<HourBucket | null>((best, b) => (!best || b.orders > best.orders ? b : best), null);
  return { buckets, peak: peak && peak.orders > 0 ? peak : null, uniqueCustomers };
}

/* ───────────────────────── Business health score ───────────────────────── */

export interface HealthPillarInput { id: 'sales' | 'reputation' | 'digital' | 'connectivity'; label: string; score: number | null; weight: number }
export interface HealthPillar extends HealthPillarInput { available: boolean }
export interface BusinessHealth {
  score: number | null;
  band: 'excellent' | 'healthy' | 'needs_attention' | 'critical' | 'unavailable';
  pillars: HealthPillar[];
  /** Pillars with no data; the score is computed from the others only. */
  missing: string[];
  partial: boolean;
}

const clamp = (n: number) => Math.max(0, Math.min(100, n));

/** Sales momentum 0-100 from % change vs previous period: -30% → 0, flat → 60, +20% or more → 100. */
export function salesMomentumScore(deltaPct: number | null): number | null {
  if (deltaPct === null) return null;
  return Math.round(clamp(deltaPct >= 0 ? 60 + (deltaPct / 20) * 40 : 60 + (deltaPct / 30) * 60));
}

/** Reputation 0-100 from a 1-5 average rating (1★ → 0, 5★ → 100). */
export function reputationScore(avgRating: number | null): number | null {
  if (avgRating === null || !Number.isFinite(avgRating) || avgRating <= 0) return null;
  return Math.round(clamp(((avgRating - 1) / 4) * 100));
}

export function computeBusinessHealth(pillars: readonly HealthPillarInput[]): BusinessHealth {
  const rated: HealthPillar[] = pillars.map((p) => ({ ...p, available: p.score !== null && Number.isFinite(p.score) }));
  const usable = rated.filter((p) => p.available);
  const weight = usable.reduce((a, p) => a + p.weight, 0);
  const missing = rated.filter((p) => !p.available).map((p) => p.label);
  if (usable.length === 0 || weight <= 0) return { score: null, band: 'unavailable', pillars: rated, missing, partial: false };
  const score = Math.round(usable.reduce((a, p) => a + clamp(p.score as number) * p.weight, 0) / weight);
  const band = score >= 85 ? 'excellent' : score >= 70 ? 'healthy' : score >= 50 ? 'needs_attention' : 'critical';
  return { score, band, pillars: rated, missing, partial: missing.length > 0 };
}

/* ───────────────────────── Alerts + recommended actions ───────────────────────── */

export type Severity = 'high' | 'medium' | 'low';
export interface ExecutiveAlert { id: string; severity: Severity; title: string; detail: string; target: { section: string; subTab?: string } }

export interface AlertInputs {
  sales: ExecutiveSales;
  posState: DataState;
  pendingReplyDrafts: number;
  unreadWhatsapp: number;
  avgRating: number | null;
  sources: ReadonlyArray<{ provider: string; label: string; state: DataState }>;
  /** Integrations the backend reports as not verified/connected (existing connection evidence). */
  serviceIssues?: ReadonlyArray<{ provider: string; label: string; detail: string }>;
}

const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

export function buildExecutiveAlerts(i: AlertInputs): ExecutiveAlert[] {
  const out: ExecutiveAlert[] = [];
  if (i.posState === 'not_connected' || i.posState === 'unavailable') {
    out.push({ id: 'pos-unavailable', severity: 'high', title: 'POS sales are not available', detail: 'Revenue, transactions and peak hours cannot be shown until the POS exchange delivers verified data. Missing sales are not zero sales.', target: { section: 'automations', subTab: 'active_workflows' } });
  } else if (i.posState === 'stale') {
    out.push({ id: 'pos-stale', severity: 'medium', title: 'POS data is stale', detail: 'The last POS sync is older than 24 hours; today\u2019s figures may be incomplete.', target: { section: 'automations', subTab: 'active_workflows' } });
  }
  if (i.sales.deltaSalesPct !== null && i.sales.deltaSalesPct <= -15) {
    out.push({ id: 'sales-drop', severity: 'high', title: `Sales down ${Math.abs(i.sales.deltaSalesPct)}% vs previous period`, detail: 'Compare against the previous equal-length period in Sales Intelligence.', target: { section: 'sales_intelligence', subTab: 'sales_analytics' } });
  }
  if (i.avgRating !== null && i.avgRating < 4) {
    out.push({ id: 'rating-low', severity: 'medium', title: `Average rating is ${i.avgRating.toFixed(1)}`, detail: 'Review recent feedback and reply to negative reviews.', target: { section: 'seo_geo', subTab: 'gbp' } });
  }
  if (i.pendingReplyDrafts > 0) {
    out.push({ id: 'reply-drafts', severity: 'medium', title: `${i.pendingReplyDrafts} review repl${i.pendingReplyDrafts === 1 ? 'y' : 'ies'} awaiting approval`, detail: 'Replies are only posted after owner sign-off.', target: { section: 'seo_geo', subTab: 'gbp' } });
  }
  if (i.unreadWhatsapp > 0) {
    out.push({ id: 'wa-unread', severity: 'low', title: `${i.unreadWhatsapp} WhatsApp message${i.unreadWhatsapp === 1 ? '' : 's'} awaiting reply`, detail: 'Customer enquiries without a reply.', target: { section: 'whatsapp_communications', subTab: 'whatsapp_inbox' } });
  }
  for (const s of i.sources) {
    if (s.provider === 'pos') continue;
    if (s.state === 'stale' || s.state === 'unavailable') {
      out.push({ id: `source-${s.provider}`, severity: 'low', title: `${s.label} data is ${s.state}`, detail: 'Reconnect or re-sync this integration to refresh its figures.', target: { section: 'automations', subTab: 'system_diagnostics' } });
    }
  }
  const raised = new Set(out.map((a) => a.id));
  for (const svc of i.serviceIssues ?? []) {
    const id = `source-${svc.provider}`;
    if (raised.has(id)) continue;
    out.push({ id: `service-${svc.provider}`, severity: 'low', title: `${svc.label} is not verified`, detail: svc.detail || 'Connection could not be verified.', target: { section: 'automations', subTab: 'system_diagnostics' } });
  }
  return out.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

/** Owner actions derived only from the alerts and data above (rule-based, not AI). */
export function buildRecommendedActions(alerts: readonly ExecutiveAlert[]): Array<{ id: string; title: string; target: ExecutiveAlert['target'] }> {
  return alerts.slice(0, 3).map((a) => ({ id: a.id, title: a.title, target: a.target }));
}

/* ───────────────────────── POS source state ───────────────────────── */

/**
 * The dashboard payload has no POS connection record, so POS state is derived from the rows the
 * read-only exchange delivered. The API only returns rows with explicit provenance, so a fresh row
 * counts as verified; an old one is stale; no rows (and no telemetry) is unavailable.
 */
export function posSourceState(
  summaries: readonly PosSalesSummary[] | null | undefined,
  telemetryAt: string | null | undefined,
  loading = false,
  now: number = Date.now(),
): { state: DataState; lastSyncAt: string | null } {
  if (loading) return { state: 'loading', lastSyncAt: null };
  const stamps = [...(summaries ?? []).map((r) => r.syncedAt), telemetryAt ?? '']
    .filter((v): v is string => Boolean(v) && Number.isFinite(Date.parse(v as string)))
    .sort();
  const lastSyncAt = stamps.length ? stamps[stamps.length - 1] : null;
  if (!lastSyncAt) return { state: 'unavailable', lastSyncAt: null };
  const hasRows = (summaries ?? []).length > 0;
  const fresh = now - Date.parse(lastSyncAt) <= STALE_AFTER_MS;
  return { state: hasRows && fresh ? 'verified' : 'stale', lastSyncAt };
}
