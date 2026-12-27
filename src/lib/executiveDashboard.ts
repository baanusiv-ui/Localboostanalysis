/**
 * Pure business logic for the Executive Dashboard.
 *
 * Rules enforced here (and covered by tests/executive-dashboard.test.ts):
 *  - Business day = Asia/Kolkata calendar day. Currency = INR.
 *  - A missing figure is `null`, never 0. Missing days stay `null` in series.
 *  - Nothing is hardcoded: every output derives from the rows/inputs passed in.
 *  - POS rows are read-only inputs; nothing here writes anywhere.
 *  - Multi-day periods cover COMPLETED days only (today is in progress and is shown separately).
 *  - Period comparisons are withheld unless both periods are fully covered.
 *  - Malformed, future-dated, future-stamped or internally inconsistent rows never affect a metric.
 */

/**
 * Daily POS summary row consumed by the Executive Dashboard. Declared here (structurally identical to the
 * legacy API row) so the dashboard runtime has no import path into the legacy Firebase client.
 */
export interface PosSalesSummary {
  id: number;
  restaurantId: number;
  periodDate: string;
  periodType: 'daily' | 'weekly' | 'monthly';
  grossSales: number;
  netSales: number;
  taxAmount?: number;
  discountAmount?: number;
  orderCount: number;
  avgOrderValue: number;
  dineInOrders?: number | null;
  takeawayOrders?: number | null;
  uniqueCustomers?: number | null;
  repeatCustomers?: number | null;
  peakHour?: string | null;
  hourlyOrders?: Record<string, number>;
  dedupeKey: string;
  sourceProvider: string;
  syncedAt: string;
}
import { deduplicatePosSummaries } from './posSummaryDedup.ts';
import { STALE_AFTER_MS, parseSyncTimestamp, sourceDataState, type DataState } from './dataState.ts';

export const BUSINESS_TIME_ZONE = 'Asia/Kolkata';
export type ExecutivePeriod = 'today' | 'yesterday' | '7d' | '30d' | '90d';
export const EXECUTIVE_PERIODS: ReadonlyArray<{ id: ExecutivePeriod; label: string; days: number }> = [
  { id: 'today', label: 'Today', days: 1 },
  { id: 'yesterday', label: 'Yesterday', days: 1 },
  { id: '7d', label: '7 Days', days: 7 },
  { id: '30d', label: '30 Days', days: 30 },
  { id: '90d', label: '90 Days', days: 90 },
];

/** Minimum rated reviews before an average rating may feed the health score or a rating alert. */
export const MIN_RATED_REVIEWS = 5;
/** Business pillars (sales, reputation, digital) required before any health score is shown. */
export const MIN_BUSINESS_PILLARS = 2;

const DAY_MS = 86_400_000;

/* ───────────────────────── Navigation targets ───────────────────────── */

export interface NavTarget { section: string; subTab: string }

/**
 * Canonical retained PBOS routes (each is a direct entry in ROUTE_REGISTRY, never a legacy redirect).
 * tests/executive-dashboard.test.ts verifies every entry against the registry.
 */
export const EXEC_TARGETS = {
  salesAnalytics: { section: 'sales_intelligence', subTab: 'sales_analytics' },
  gbp: { section: 'seo_geo', subTab: 'gbp' },
  reviews: { section: 'seo_geo', subTab: 'review_intelligence' },
  social: { section: 'marketing', subTab: 'meta_social' },
  metaSetup: { section: 'settings', subTab: 'meta_connections' },
  whatsappSetup: { section: 'settings', subTab: 'whatsapp_setup' },
  briefing: { section: 'ai_advisor', subTab: 'advisor_brief' },
  posConnection: { section: 'automations', subTab: 'active_workflows' },
  diagnostics: { section: 'automations', subTab: 'system_diagnostics' },
  alerts: { section: 'reports_alerts', subTab: 'priority_alerts' },
  reports: { section: 'reports_alerts', subTab: 'scheduled_reports' },
} as const satisfies Record<string, NavTarget>;

/* ───────────────────────── IST + INR helpers ───────────────────────── */

/** YYYY-MM-DD of the Asia/Kolkata calendar day containing `instant`. */
export function istDateKey(instant: Date | number = Date.now()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** True only for real calendar dates in strict YYYY-MM-DD form (rejects 2026-02-31, 2026-13-01). */
export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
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

/* ───────────────────────── Row validation ───────────────────────── */

interface CleanRow {
  date: string;
  net: number;
  orders: number;
  syncedAtMs: number;
  /** hour → transactions; null when absent or invalid. */
  hourly: Map<number, number> | null;
  /** True only when the hourly figures were valid and add up to the day's order count. */
  hourlyComplete: boolean;
}

/** Accepts "14", "14:00", "2 PM", "2PM". Returns 0-23 or null. */
export function parseHourKey(key: string): number | null {
  const raw = String(key).trim().toUpperCase();
  const m = raw.match(/^(\d{1,2})(?::00)?\s*(AM|PM)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  if (m[2]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[2] === 'PM' ? 12 : 0);
  }
  return h >= 0 && h <= 23 ? h : null;
}

/** Valid only if every key parses, no hour repeats, every count is a non-negative integer. */
function parseHourly(source: unknown): Map<number, number> | null {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const entries = Object.entries(source as Record<string, unknown>);
  if (entries.length === 0) return null;
  const out = new Map<number, number>();
  for (const [key, value] of entries) {
    const hour = parseHourKey(key);
    const count = typeof value === 'number' ? value : NaN;
    if (hour === null || out.has(hour) || !Number.isSafeInteger(count) || count < 0) return null;
    out.set(hour, count);
  }
  return out;
}

export interface CleanResult { rows: CleanRow[]; rejected: number }

/** Dedupe, then keep only valid daily rows: real IST date not in the future, sane numbers, usable timestamp. */
function cleanRows(summaries: readonly PosSalesSummary[] | null | undefined, now: number): CleanResult {
  const today = istDateKey(now);
  const input = (summaries ?? []).filter((r) => r && r.periodType === 'daily');
  const deduped = deduplicatePosSummaries(input);
  const byDate = new Map<string, CleanRow & { poisoned: boolean }>();
  let rejected = 0;
  for (const r of deduped) {
    const date = String(r.periodDate ?? '').slice(0, 10);
    const syncedAtMs = parseSyncTimestamp(r.syncedAt, now);
    const net = r.netSales;
    const orders = r.orderCount;
    const ok = isValidDateKey(date) && date <= today && syncedAtMs !== null
      && Number.isSafeInteger(Math.round(net * 100)) && Number.isFinite(net) && net >= 0 && Number.isSafeInteger(orders) && orders >= 0
      && !(orders === 0 && net > 0);
    if (!ok) { rejected++; continue; }
    let hourly = parseHourly((r as { hourlyOrders?: unknown }).hourlyOrders);
    if (hourly && [...hourly.values()].reduce((a, b) => a + b, 0) > orders) hourly = null; // more hourly than total orders: inconsistent
    const prev = byDate.get(date);
    if (!prev) {
      byDate.set(date, { date, net, orders, syncedAtMs, hourly, hourlyComplete: false, poisoned: false });
      continue;
    }
    prev.net += net; prev.orders += orders; prev.syncedAtMs = Math.max(prev.syncedAtMs, syncedAtMs);
    if (prev.hourly && hourly) for (const [h, c] of hourly) prev.hourly.set(h, (prev.hourly.get(h) ?? 0) + c);
    else prev.hourly = null; // one batch without valid hourly data: the day's hourly figures are incomplete
  }
  const rows = [...byDate.values()].map(({ poisoned: _p, ...row }) => {
    const sum = row.hourly ? [...row.hourly.values()].reduce((a, b) => a + b, 0) : 0;
    return { ...row, net: Math.round(row.net * 100) / 100, hourlyComplete: Boolean(row.hourly) && sum === row.orders };
  });
  return { rows, rejected };
}

/* ───────────────────────── Sales + comparison ───────────────────────── */

export interface SalesDay { date: string; netSales: number | null; orders: number | null; hasData: boolean }

export interface PeriodTotals {
  startDate: string;
  endDate: string;
  days: number;
  /** Days that actually have a valid POS row. */
  daysWithData: number;
  /** daysWithData / days, 0-1. */
  coverage: number;
  /** Every day in the period has a POS row. */
  complete: boolean;
  netSales: number | null;
  orders: number | null;
  avgTransactionValue: number | null;
}

export interface ExecutiveSales {
  period: ExecutivePeriod;
  /** Today's IST date; today is always in progress, so every figure for it is provisional. */
  today: { date: string; netSales: number | null; orders: number | null; avgTransactionValue: number | null; provisional: true };
  current: PeriodTotals & { provisional: boolean };
  previous: PeriodTotals;
  /** Deltas are null unless `comparable`. */
  comparable: boolean;
  /** Why the comparison is withheld, or null when comparable. */
  comparisonNote: string | null;
  deltaSalesPct: number | null;
  deltaOrdersPct: number | null;
  deltaAvgValuePct: number | null;
  series: SalesDay[];
  latestDataDate: string | null;
  /** Rows dropped for malformed numbers/dates, future dates or unusable timestamps. */
  rejectedRows: number;
}

function pctChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function totals(byDay: Map<string, { net: number; orders: number }>, startDate: string, days: number): PeriodTotals {
  let net = 0; let orders = 0; let present = 0;
  for (let i = 0; i < days; i++) {
    const row = byDay.get(addDays(startDate, i));
    if (!row) continue;
    present++; net += row.net; orders += row.orders;
  }
  const has = present > 0;
  return {
    startDate, endDate: addDays(startDate, days - 1), days, daysWithData: present,
    coverage: Math.round((present / days) * 100) / 100, complete: present === days,
    netSales: has ? Math.round(net * 100) / 100 : null,
    orders: has ? orders : null,
    avgTransactionValue: has && orders > 0 ? Math.round((net / orders) * 100) / 100 : null,
  };
}

/** Window for a period: "today" is today so far; N-day periods are the N most recent COMPLETED IST days. */
export function periodWindow(period: ExecutivePeriod, now: number = Date.now()): { startDate: string; endDate: string; days: number; provisional: boolean } {
  const days = EXECUTIVE_PERIODS.find((p) => p.id === period)!.days;
  const today = istDateKey(now);
  if (period === 'today') return { startDate: today, endDate: today, days: 1, provisional: true };
  const endDate = addDays(today, -1);
  return { startDate: addDays(endDate, -(days - 1)), endDate, days, provisional: false };
}

export function buildExecutiveSales(
  summaries: readonly PosSalesSummary[] | null | undefined,
  period: ExecutivePeriod,
  now: number = Date.now(),
): ExecutiveSales {
  const { rows, rejected } = cleanRows(summaries, now);
  const byDay = new Map<string, { net: number; orders: number }>(rows.map((r) => [r.date, { net: r.net, orders: r.orders }]));
  const todayKey = istDateKey(now);
  const todayRow = byDay.get(todayKey);
  const win = periodWindow(period, now);
  const currentTotals = totals(byDay, win.startDate, win.days);
  const previous = totals(byDay, addDays(win.startDate, -win.days), win.days);
  const current = { ...currentTotals, provisional: win.provisional };

  let note: string | null = null;
  if (win.provisional) note = 'Today is still in progress, so it is not compared with a full day.';
  else if (!current.complete || !previous.complete) {
    note = `Comparison withheld: POS data covers ${current.daysWithData} of ${current.days} days in this period and ${previous.daysWithData} of ${previous.days} in the previous one.`;
  }
  const comparable = note === null;

  const series: SalesDay[] = [];
  for (let i = 0; i < win.days; i++) {
    const date = addDays(win.startDate, i);
    const row = byDay.get(date);
    series.push({ date, netSales: row ? Math.round(row.net * 100) / 100 : null, orders: row ? row.orders : null, hasData: Boolean(row) });
  }
  const dates = [...byDay.keys()].sort();
  return {
    period,
    today: {
      date: todayKey, provisional: true,
      netSales: todayRow ? Math.round(todayRow.net * 100) / 100 : null,
      orders: todayRow ? todayRow.orders : null,
      avgTransactionValue: todayRow && todayRow.orders > 0 ? Math.round((todayRow.net / todayRow.orders) * 100) / 100 : null,
    },
    current, previous, comparable, comparisonNote: note,
    deltaSalesPct: comparable ? pctChange(current.netSales, previous.netSales) : null,
    deltaOrdersPct: comparable ? pctChange(current.orders, previous.orders) : null,
    deltaAvgValuePct: comparable ? pctChange(current.avgTransactionValue, previous.avgTransactionValue) : null,
    series,
    latestDataDate: dates.length ? dates[dates.length - 1] : null,
    rejectedRows: rejected,
  };
}

/* ───────────────────────── Hourly transactions (NOT footfall) ───────────────────────── */

export interface HourBucket { hour: number; label: string; transactions: number }
export interface HourlyTransactions {
  buckets: HourBucket[];
  peak: HourBucket | null;
  /** Every day in the window has valid hourly figures that add up to that day's order count. */
  complete: boolean;
  daysWithHourly: number;
  days: number;
}

function hourLabel(h: number): string { return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`; }

/**
 * POS transactions per hour of day. This counts bills, not visitors: actual footfall needs a
 * door counter / camera feed, which is not connected. Returns null when no day has valid hourly data.
 */
export function buildHourlyTransactions(
  summaries: readonly PosSalesSummary[] | null | undefined,
  period: ExecutivePeriod,
  now: number = Date.now(),
): HourlyTransactions | null {
  const win = periodWindow(period, now);
  const { rows } = cleanRows(summaries, now);
  const inWindow = rows.filter((r) => r.date >= win.startDate && r.date <= win.endDate);
  const usable = inWindow.filter((r) => r.hourly && r.hourly.size > 0);
  if (usable.length === 0) return null;
  const map = new Map<number, number>();
  for (const r of usable) for (const [h, c] of r.hourly!) map.set(h, (map.get(h) ?? 0) + c);
  const buckets = [...map.entries()].sort(([a], [b]) => a - b).map(([hour, transactions]) => ({ hour, label: hourLabel(hour), transactions }));
  const peak = buckets.reduce<HourBucket | null>((best, b) => (!best || b.transactions > best.transactions ? b : best), null);
  const complete = inWindow.length === win.days && inWindow.every((r) => r.hourlyComplete);
  return { buckets, peak: peak && peak.transactions > 0 ? peak : null, complete, daysWithHourly: usable.length, days: win.days };
}

/* ───────────────────────── Business health score ───────────────────────── */

export interface HealthPillarInput { id: 'sales' | 'reputation' | 'digital' | 'connectivity'; label: string; score: number | null; weight: number }
export interface HealthPillar extends HealthPillarInput { available: boolean }
export interface BusinessHealth {
  score: number | null;
  band: 'excellent' | 'healthy' | 'needs_attention' | 'critical' | 'unavailable';
  pillars: HealthPillar[];
  /** Pillars with no usable data; the score is computed from the others only. */
  missing: string[];
  partial: boolean;
  /** Fewer than MIN_BUSINESS_PILLARS business pillars had usable data, so no score is shown. */
  insufficient: boolean;
}

const clamp = (n: number) => Math.max(0, Math.min(100, n));

/** Sales momentum 0-100 from % change vs previous period: -30% → 0, flat → 60, +20% or more → 100. */
export function salesMomentumScore(deltaPct: number | null): number | null {
  if (deltaPct === null || !Number.isFinite(deltaPct)) return null;
  return Math.round(clamp(deltaPct >= 0 ? 60 + (deltaPct / 20) * 40 : 60 + (deltaPct / 30) * 60));
}

/** Reputation 0-100 from a 1-5 average, only with enough rated reviews to mean something. */
export function reputationScore(avgRating: number | null, ratedReviews: number | null = null): number | null {
  if (avgRating === null || !Number.isFinite(avgRating) || avgRating < 1 || avgRating > 5) return null;
  if (ratedReviews === null || !Number.isFinite(ratedReviews) || ratedReviews < MIN_RATED_REVIEWS) return null;
  return Math.round(clamp(((avgRating - 1) / 4) * 100));
}

export function computeBusinessHealth(pillars: readonly HealthPillarInput[]): BusinessHealth {
  const rated: HealthPillar[] = pillars.map((p) => ({ ...p, available: p.score !== null && Number.isFinite(p.score) }));
  const usable = rated.filter((p) => p.available);
  const missing = rated.filter((p) => !p.available).map((p) => p.label);
  const businessCount = usable.filter((p) => p.id !== 'connectivity').length;
  const weight = usable.reduce((a, p) => a + p.weight, 0);
  if (businessCount < MIN_BUSINESS_PILLARS || weight <= 0) {
    return { score: null, band: 'unavailable', pillars: rated, missing, partial: false, insufficient: true };
  }
  const score = Math.round(usable.reduce((a, p) => a + clamp(p.score as number) * p.weight, 0) / weight);
  const band = score >= 85 ? 'excellent' : score >= 70 ? 'healthy' : score >= 50 ? 'needs_attention' : 'critical';
  return { score, band, pillars: rated, missing, partial: missing.length > 0, insufficient: false };
}

/* ───────────────────────── Alerts + recommended actions ───────────────────────── */

export type Severity = 'high' | 'medium' | 'low';
export interface ExecutiveAlert { id: string; severity: Severity; title: string; detail: string; target: NavTarget }

export interface AlertInputs {
  sales: ExecutiveSales;
  posState: DataState;
  pendingReplyDrafts: number;
  unreadWhatsapp: number;
  avgRating: number | null;
  ratedReviewCount?: number | null;
  sources: ReadonlyArray<{ provider: string; label: string; state: DataState }>;
  /** Integrations the backend reports as not verified/connected (existing connection evidence). */
  serviceIssues?: ReadonlyArray<{ provider: string; label: string; detail: string }>;
}

const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

export function buildExecutiveAlerts(i: AlertInputs): ExecutiveAlert[] {
  const out: ExecutiveAlert[] = [];
  if (i.posState === 'not_connected' || i.posState === 'unavailable') {
    out.push({ id: 'pos-unavailable', severity: 'high', title: 'POS sales are not available', detail: 'Revenue and transactions cannot be shown until the POS exchange delivers valid data. Missing sales are not zero sales.', target: EXEC_TARGETS.posConnection });
  } else if (i.posState === 'stale') {
    out.push({ id: 'pos-stale', severity: 'medium', title: 'POS data is stale', detail: 'The newest valid POS record is more than 24 hours old; today\u2019s figures may be incomplete.', target: EXEC_TARGETS.posConnection });
  }
  if (i.posState === 'verified' && i.sales.comparable && i.sales.deltaSalesPct !== null && i.sales.deltaSalesPct <= -15) {
    out.push({ id: 'sales-drop', severity: 'high', title: `Sales down ${Math.abs(i.sales.deltaSalesPct)}% vs previous period`, detail: 'Both periods have full POS coverage. Compare them day by day in Sales Intelligence.', target: EXEC_TARGETS.salesAnalytics });
  }
  if (i.sales.rejectedRows > 0) {
    out.push({ id: 'pos-rejected', severity: 'medium', title: `${i.sales.rejectedRows} POS record${i.sales.rejectedRows === 1 ? '' : 's'} excluded`, detail: 'Records with invalid dates, future dates, bad numbers or unusable timestamps are ignored and do not affect any figure.', target: EXEC_TARGETS.posConnection });
  }
  const rated = i.ratedReviewCount ?? null;
  if (i.avgRating !== null && rated !== null && rated >= MIN_RATED_REVIEWS && i.avgRating < 4) {
    out.push({ id: 'rating-low', severity: 'medium', title: `Average rating is ${i.avgRating.toFixed(1)}`, detail: `Based on ${rated} rated reviews. Review recent feedback and reply to negative reviews.`, target: EXEC_TARGETS.reviews });
  }
  if (i.pendingReplyDrafts > 0) {
    out.push({ id: 'reply-drafts', severity: 'medium', title: `${i.pendingReplyDrafts} review repl${i.pendingReplyDrafts === 1 ? 'y' : 'ies'} awaiting approval`, detail: 'Replies are only posted after owner sign-off.', target: EXEC_TARGETS.reviews });
  }
  if (i.unreadWhatsapp > 0) {
    out.push({ id: 'wa-unread', severity: 'low', title: `${i.unreadWhatsapp} WhatsApp message${i.unreadWhatsapp === 1 ? '' : 's'} awaiting reply`, detail: 'Customer enquiries without a reply.', target: EXEC_TARGETS.whatsappSetup });
  }
  for (const s of i.sources) {
    if (s.provider === 'pos') continue;
    if (s.state === 'stale' || s.state === 'unavailable') {
      out.push({ id: `source-${s.provider}`, severity: 'low', title: `${s.label} data is ${s.state}`, detail: 'Reconnect or re-sync this integration to refresh its figures.', target: EXEC_TARGETS.diagnostics });
    }
  }
  const raised = new Set(out.map((a) => a.id));
  for (const svc of i.serviceIssues ?? []) {
    if (raised.has(`source-${svc.provider}`) || raised.has(`service-${svc.provider}`)) continue;
    raised.add(`service-${svc.provider}`);
    out.push({ id: `service-${svc.provider}`, severity: 'low', title: `${svc.label} is not verified`, detail: svc.detail || 'Connection could not be verified.', target: EXEC_TARGETS.diagnostics });
  }
  return out.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

/** Owner actions derived only from the alerts above (rule-based, not AI). */
export function buildRecommendedActions(alerts: readonly ExecutiveAlert[]): Array<{ id: string; title: string; target: NavTarget }> {
  return alerts.slice(0, 3).map((a) => ({ id: a.id, title: a.title, target: a.target }));
}

/* ───────────────────────── POS source state ───────────────────────── */

/**
 * POS state comes ONLY from the valid sales rows. Live telemetry never validates sales records:
 * a fresh telemetry ping beside week-old rows is still stale.
 * The payload has no POS connection record, so a fresh valid row from the read-only exchange
 * (API returns only rows with explicit provenance) is the verification evidence.
 */
export function posSourceState(
  summaries: readonly PosSalesSummary[] | null | undefined,
  loading = false,
  now: number = Date.now(),
): { state: DataState; lastSyncAt: string | null } {
  if (loading) return { state: 'loading', lastSyncAt: null };
  const { rows } = cleanRows(summaries, now);
  if (rows.length === 0) return { state: 'unavailable', lastSyncAt: null };
  const newest = Math.max(...rows.map((r) => r.syncedAtMs));
  return { state: now - newest <= STALE_AFTER_MS ? 'verified' : 'stale', lastSyncAt: new Date(newest).toISOString() };
}
