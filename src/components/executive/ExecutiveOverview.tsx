import { useId, useMemo, type ReactNode } from 'react';
import { AlertTriangle, ArrowUpRight, ChevronRight, Sparkles } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { DataState } from '../../lib/dataState';
import {
  EXECUTIVE_PERIODS, EXEC_TARGETS, MIN_BUSINESS_PILLARS, MIN_RATED_REVIEWS, buildExecutiveAlerts, buildExecutiveSales, buildHourlyTransactions,
  buildRecommendedActions, computeBusinessHealth, formatInr, formatIstDateTime, reputationScore, salesMomentumScore,
  type BusinessHealth, type ExecutivePeriod, type NavTarget, type PosSalesSummary,
} from '../../lib/executiveDashboard';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';
import { ChartCard, DataStateChip, KpiCard, KpiGrid, cardClass, type KpiCardProps } from '../ui/primitives';

export interface ExecutiveSource {
  provider: string;
  label: string;
  state: DataState;
  lastSyncAt: string | null;
}

export interface ExecutiveOverviewProps {
  salesSummaries?: PosSalesSummary[];
  pos: ExecutiveSource;
  /** Non-POS sources, already classified. */
  sources: ExecutiveSource[];
  /** Overall digital-growth score (0-100) from the existing growth scorecard, or null. */
  growthScore: number | null;
  avgRating: number | null;
  ratedReviewCount: number | null;
  reviewsInRange: number | null;
  sentiment: Array<{ name: string; value: number }>;
  pendingReplyDrafts: number | null;
  unreadWhatsapp: number | null;
  publishedCampaigns: number | null;
  scheduledPosts: number | null;
  whatsappConversations: number | null;
  gbpHeadline: string | null;
  aiRecommendations: string[];
  serviceIssues: Array<{ provider: string; label: string; detail: string }>;
  /** Unverified live telemetry, shown only as a labelled secondary figure. */
  telemetry?: { salesInr: number | null; orders: number | null; receivedAt: string | null } | null;
  now?: number;
  /** Shown at the top when the figures come from a non-authoritative candidate source. */
  candidateNotice?: string | null;
  /** Candidate-only scoped, validated product demand projection. */
  productDemand?: ReactNode;
  /** The single dashboard period filter (the page toolbar), mapped to a POS period. */
  period: ExecutivePeriod;
  /** Shown when the toolbar selection has no POS equivalent and a fallback period is used. */
  periodNote?: string | null;
  /** loading: withhold figures; error: last good figures are shown as Stale. */
  status?: 'ready' | 'loading' | 'error';
  /** RBAC: links to routes the signed-in role cannot open are not rendered. */
  canNavigate: (target: NavTarget) => boolean;
  onNavigateTarget: (section: string, subTab?: string) => void;
}

const BAND_LABEL: Record<BusinessHealth['band'], string> = {
  excellent: 'Excellent', healthy: 'Healthy', needs_attention: 'Needs attention', critical: 'Action required', unavailable: 'Not enough data',
};
const BAND_TONE: Record<BusinessHealth['band'], string> = {
  excellent: 'text-emerald-700 dark:text-emerald-400', healthy: 'text-emerald-700 dark:text-emerald-400',
  needs_attention: 'text-amber-800 dark:text-amber-300', critical: 'text-rose-700 dark:text-rose-400',
  unavailable: 'text-[#6B5142] dark:text-[#D4C2AD]',
};
const SEVERITY_LABEL = { high: 'High', medium: 'Medium', low: 'Low' } as const;
const muted = 'text-[#6B5142] dark:text-[#D4C2AD]';
const strong = 'text-[#3E2723] dark:text-[#FFF8E7]';
const linkBtn = `inline-flex items-center gap-1 min-h-[44px] px-1 text-xs font-medium text-[#8F421F] dark:text-[#D6A437] hover:underline cursor-pointer`;

function delta(pct: number | null, label = 'vs previous period'): KpiCardProps['trend'] | undefined {
  if (pct === null) return undefined;
  return { direction: pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat', label: `${pct > 0 ? '+' : ''}${pct}% ${label}` };
}

function Section({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-executive-card={title} className={`${cardClass} p-3.5 sm:p-4 min-w-0 space-y-3`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={id} className={`text-sm font-semibold ${strong} break-words`}>{title}</h3>
          {hint && <p className={`text-xs ${muted} break-words`}>{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** One insight/alert row that expands to show the reason and a link to the owning module. */
function ExpandableRow({ title, badge, detail, onOpen, openLabel }: { title: string; badge?: ReactNode; detail: string; onOpen?: () => void; openLabel?: string }) {
  return (
    <details className="group rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#1C130E]">
      <summary className="min-h-[44px] flex items-center justify-between gap-2 px-3 py-2 cursor-pointer list-none">
        <span className="flex flex-wrap items-center gap-2 min-w-0">
          {badge}
          <span className={`text-xs font-semibold ${strong} break-words`}>{title}</span>
        </span>
        <ChevronRight className="w-4 h-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden="true" />
      </summary>
      <div className="px-3 pb-3 space-y-1">
        <p className={`text-xs ${muted} leading-relaxed break-words`}>{detail}</p>
        {onOpen && <button type="button" onClick={onOpen} className={linkBtn}><span>{openLabel ?? 'Open'}</span><ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" /></button>}
      </div>
    </details>
  );
}

function HealthRing({ score, band }: { score: number | null; band: BusinessHealth['band'] }) {
  const c = 2 * Math.PI * 40;
  const off = score === null ? c : c - (score / 100) * c;
  return (
    <div className="relative w-24 h-24 shrink-0" aria-hidden="true">
      <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
        <circle cx="50" cy="50" r="40" fill="none" strokeWidth="9" className="stroke-[#E8DEC8] dark:stroke-[#3E2B21]" />
        <circle cx="50" cy="50" r="40" fill="none" strokeWidth="9" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={off} className={`${BAND_TONE[band]} stroke-current`} />
      </svg>
      <span className={`absolute inset-0 flex items-center justify-center text-2xl font-bold tabular-nums ${strong}`}>{score ?? '—'}</span>
    </div>
  );
}

export function ExecutiveOverview(p: ExecutiveOverviewProps) {
  const period = p.period;
  const periodLabel = EXECUTIVE_PERIODS.find((x) => x.id === period)!.label;
  const now = p.now ?? Date.now();
  const loading = p.status === 'loading';
  const errored = p.status === 'error';
  // Loading withholds every figure; a failed refresh keeps the last good figures but never as "Verified".
  const summaries = loading ? [] : p.salesSummaries;
  const shown = (state: DataState): DataState => (loading ? 'loading' : errored && state === 'verified' ? 'stale' : state);
  const pos = { ...p.pos, state: shown(p.pos.state) };
  const sources = p.sources.map((s) => ({ ...s, state: shown(s.state) }));

  const sales = useMemo(() => buildExecutiveSales(summaries, period, now), [summaries, period, now]);
  const hourly = useMemo(() => buildHourlyTransactions(summaries, period, now), [summaries, period, now]);

  const link = (target: NavTarget, label: string, key?: string): ReactNode => p.canNavigate(target)
    ? <button key={key} type="button" onClick={() => p.onNavigateTarget(target.section, target.subTab)} className={linkBtn}><span>{label}</span><ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" /></button>
    : null;
  const open = (target: NavTarget) => (p.canNavigate(target) ? () => p.onNavigateTarget(target.section, target.subTab) : undefined);

  const gbpVerified = sources.find((s) => s.provider === 'google_business_profile')?.state === 'verified';
  const salesScore = pos.state === 'verified' && sales.comparable ? salesMomentumScore(sales.deltaSalesPct) : null;
  const ratingScore = gbpVerified ? reputationScore(p.avgRating, p.ratedReviewCount) : null;
  const digitalScore = p.status === 'ready' ? p.growthScore : null;
  // Integration health alone says nothing about the business, so it only counts alongside real business data.
  const hasBusinessSignal = salesScore !== null || ratingScore !== null || digitalScore !== null;
  const connectivityScore = (() => {
    const all = [pos, ...sources];
    return hasBusinessSignal && all.length ? Math.round((all.filter((s) => s.state === 'verified').length / all.length) * 100) : null;
  })();
  const health = computeBusinessHealth([
    { id: 'sales', label: 'Sales momentum', score: salesScore, weight: 35 },
    { id: 'reputation', label: 'Reputation', score: ratingScore, weight: 25 },
    { id: 'digital', label: 'Digital growth', score: digitalScore, weight: 25 },
    { id: 'connectivity', label: 'Integration health', score: connectivityScore, weight: 15 },
  ]);
  const alerts = useMemo(() => (loading ? [] : buildExecutiveAlerts({
    sales, posState: pos.state, pendingReplyDrafts: p.pendingReplyDrafts ?? 0, unreadWhatsapp: p.unreadWhatsapp ?? 0,
    avgRating: p.avgRating, ratedReviewCount: p.ratedReviewCount,
    sources: [pos, ...sources].map(({ provider, label, state }) => ({ provider, label, state })), serviceIssues: p.serviceIssues,
  })), [loading, sales, pos, sources, p.pendingReplyDrafts, p.unreadWhatsapp, p.avgRating, p.ratedReviewCount, p.serviceIssues]);
  const actions = buildRecommendedActions(alerts);
  const candidate = Boolean(p.candidateNotice);

  const posNote = pos.state === 'loading' ? 'Refreshing POS data…' : pos.state === 'not_connected' ? 'POS is not connected.' : pos.state === 'unavailable' ? 'POS has not delivered valid data.' : pos.state === 'stale' ? 'POS data is stale.' : null;
  const freshnessText = pos.lastSyncAt ? `POS synced ${formatIstDateTime(pos.lastSyncAt)}` : undefined;
  const chartData = sales.series.map((d) => ({ date: d.date.slice(5), net: d.netSales }));
  const hasSeries = sales.series.some((d) => d.hasData);
  const cur = sales.current;
  const coverageText = `${cur.daysWithData} of ${cur.days} day${cur.days === 1 ? '' : 's'} with POS data`;
  const provisional = cur.provisional || !cur.complete || (Boolean(p.candidateNotice) && pos.state !== 'verified');
  const chartSummary = hasSeries
    ? `Net sales per day, ${cur.startDate} to ${cur.endDate}. ${coverageText}.${provisional ? ' Provisional figures.' : ''}`
    : 'No POS sales data for this period.';
  const sentimentTotal = p.sentiment.reduce((a, s) => a + s.value, 0);
  const axis = { fill: 'currentColor', fontSize: 11 } as const;
  const todayHours = useMemo(() => buildHourlyTransactions(summaries, "today", now), [summaries, now]);
  const primary = candidate ? cur : sales.today;
  const peak = candidate ? hourly : todayHours;
  const primaryFreshness = candidate ? provisional ? 'Provisional' : undefined : 'Provisional';
  const showPrimaryTrends = candidate && !provisional && sales.comparable;
  const primaryTitle = candidate && period !== 'today' ? `${periodLabel} (POS)` : 'Today so far (POS)';

  const priorityAlerts = (<Section title={`Priority alerts (${alerts.length})`} hint="Rule-based checks on the data above, not AI." action={link(EXEC_TARGETS.alerts, 'All alerts')}>
        {alerts.length === 0 ? <p className={`text-xs ${muted}`}>{loading ? 'Refreshing…' : 'No priority alerts from available evidence. Unavailable sources are not confirmed healthy.'}</p> : (
          <div className="space-y-2">{alerts.map((a) => <ExpandableRow key={a.id} badge={<span className="inline-flex items-center gap-1 rounded-full border border-[#D9CBB0] dark:border-[#4A3328] px-2 py-0.5 text-[11px] font-semibold"><AlertTriangle className="w-3 h-3" aria-hidden="true" />{SEVERITY_LABEL[a.severity]}</span>} title={a.title} detail={a.detail} onOpen={open(a.target)} openLabel="Fix this" />)}</div>
        )}
      </Section>);

  return (
    <div className={p.candidateNotice?'candidate-executive-feed space-y-4':'space-y-4'} data-testid="executive-overview">
      {errored && <p role="status" className={`rounded-lg border border-amber-400 dark:border-amber-800 p-2.5 text-xs ${muted}`}>{candidate ? 'POS refresh incomplete. Any displayed candidate figures are partial or stale; missing data is not zero.' : 'Refresh failed — figures below are the last loaded values and are shown as Stale.'}</p>}
      {p.candidateNotice && <p role="note" data-testid="candidate-notice" className={`rounded-lg border border-[#D9CBB0] dark:border-[#4A3328] p-2.5 text-xs ${muted}`}>{p.candidateNotice}</p>}
      {p.periodNote && <p role="note" className={`text-xs ${muted}`}>{p.periodNote}</p>}

      {/* Today from POS */}
      <Section title={primaryTitle} hint={candidate ? `${cur.startDate} to ${cur.endDate} IST. ${coverageText}. Read-only POS exchange.` : `Asia/Kolkata business day ${sales.today.date}. Provisional until the day closes. Read-only POS exchange.`} action={<DataStateChip state={pos.state} label="POS" detail={freshnessText?.replace('POS ', '')} />}>
        {posNote && <p role="status" className={`text-xs ${muted}`}>{posNote} Missing sales are not zero sales.</p>}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3" data-testid="today-kpis">
          <KpiCard label={candidate && period !== "today" ? "Revenue" : "Today's revenue"} value={formatInr(primary.netSales)} trend={showPrimaryTrends ? delta(sales.deltaSalesPct) : undefined} freshness={primaryFreshness} onClick={candidate ? open(EXEC_TARGETS.salesAnalytics) : undefined} />
          <KpiCard label="Transactions" value={primary.orders === null ? null : primary.orders.toLocaleString('en-IN')} trend={showPrimaryTrends ? delta(sales.deltaOrdersPct) : undefined} freshness={primaryFreshness} onClick={candidate ? open(EXEC_TARGETS.salesAnalytics) : undefined} />
          <KpiCard label="Avg transaction value" value={formatInr(primary.avgTransactionValue, 2)} trend={showPrimaryTrends ? delta(sales.deltaAvgValuePct) : undefined} freshness={primaryFreshness} onClick={candidate ? open(EXEC_TARGETS.salesAnalytics) : undefined} />
          <KpiCard label="Peak hour (transactions)" value={peak?.peak?.label ?? null} freshness={peak?.peak ? `${peak.peak.transactions} bills · ${candidate ? periodLabel : "Today"} IST${peak.complete ? "" : " · partial"}` : undefined} onClick={candidate ? open(EXEC_TARGETS.salesAnalytics) : undefined} />
        </div>
        {p.telemetry && (p.telemetry.salesInr !== null || p.telemetry.orders !== null) && !loading && (
          <details className="text-xs">
            <summary className={`min-h-[44px] flex items-center cursor-pointer ${muted}`}>Unverified live telemetry</summary>
            <p className={muted}>Reported {formatInr(p.telemetry.salesInr) ?? 'sales n/a'} · {p.telemetry.orders ?? 'orders n/a'} orders{p.telemetry.receivedAt ? ` · received ${formatIstDateTime(p.telemetry.receivedAt)}` : ''}. Not verified by the authoritative export and never used for any figure above.</p>
          </details>
        )}
        {link(EXEC_TARGETS.salesAnalytics, 'View Sales Intelligence')}
      </Section>

      {candidate && priorityAlerts}
      {/* Business health */}
      <Section title="Business health" hint="Combines sales momentum, reputation, digital growth and integration health. Only verified, sufficiently covered inputs count; missing pillars are excluded, never counted as zero.">
        <div className="flex items-center gap-4">
          {health.score !== null && <HealthRing score={health.score} band={health.band} />}
          <div className="min-w-0 space-y-1">
            <p className={`text-base font-semibold ${BAND_TONE[health.band]}`}>{BAND_LABEL[health.band]}</p>
            <p className={`text-xs ${muted}`}>
              {loading ? 'Refreshing…' : health.score === null
                ? `No score: at least ${MIN_BUSINESS_PILLARS} business pillars need verified, sufficiently covered data.`
                : health.partial ? `Partial score from ${health.pillars.filter((x) => x.available).length} of ${health.pillars.length} pillars. Missing: ${health.missing.join(', ')}.` : 'Based on all four pillars.'}
            </p>
          </div>
        </div>
        <details className="group">
          <summary className={`min-h-[44px] flex items-center gap-1 text-xs font-medium cursor-pointer list-none ${strong}`}>
            <ChevronRight className="w-4 h-4 transition-transform group-open:rotate-90" aria-hidden="true" /> Score breakdown
          </summary>
          <ul className="space-y-1.5 pt-1">
            {health.pillars.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-3 text-xs">
                <span className={muted}>{x.label} · weight {x.weight}</span>
                <span className={`font-semibold tabular-nums ${strong}`}>{x.available ? `${Math.round(x.score as number)}/100` : 'Not available'}</span>
              </li>
            ))}
          </ul>
          <p className={`text-[11px] pt-1 ${muted}`}>Sales momentum needs a verified POS and a full-coverage comparison. Reputation needs a verified Google profile and at least {MIN_RATED_REVIEWS} rated reviews.</p>
        </details>
      </Section>

      {/* Sales trend */}
      <ChartCard
        title="Sales trend"
        description={`${period === 'today' ? 'Today so far' : `Last ${cur.days} completed days`}: ${cur.startDate} → ${cur.endDate} · previous ${sales.previous.startDate} → ${sales.previous.endDate}`}
        summary={chartSummary}
        freshness={freshnessText}
      >
        {!hasSeries ? (
          <p className={`h-40 flex items-center justify-center text-center text-xs ${muted}`}>{loading ? 'Refreshing…' : 'No POS sales data for this period.'}</p>
        ) : (
          <div className={`h-48 w-full ${muted}`}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ left: -12, right: 8, top: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.15} />
                <XAxis dataKey="date" tick={axis} minTickGap={16} />
                <YAxis tick={axis} tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} width={44} />
                <Tooltip formatter={(v) => [formatInr(typeof v === 'number' ? v : null) ?? 'No data', 'Net sales']} />
                <Area type="monotone" dataKey="net" stroke="#C66A32" fill="#C66A32" fillOpacity={0.18} strokeWidth={2} connectNulls={false} dot={chartData.length <= 14} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
        <p className={`mt-2 text-[11px] ${muted}`} data-testid="period-coverage">
          Coverage: {coverageText} (previous period: {sales.previous.daysWithData} of {sales.previous.days}).{' '}
          <strong className={strong}>{provisional ? 'Provisional' : 'Complete'}</strong>
        </p>
        {sales.comparisonNote && <p role="note" className={`text-[11px] ${muted}`}>{sales.comparisonNote}</p>}
        {!candidate && period !== 'today' && <KpiGrid>
          <KpiCard label="Revenue" value={formatInr(cur.netSales)} trend={delta(sales.deltaSalesPct)} freshness={provisional ? 'Provisional' : undefined} />
          <KpiCard label="Transactions" value={cur.orders === null ? null : cur.orders.toLocaleString('en-IN')} trend={delta(sales.deltaOrdersPct)} freshness={provisional ? 'Provisional' : undefined} />
          <KpiCard label="Avg transaction value" value={formatInr(cur.avgTransactionValue, 2)} trend={delta(sales.deltaAvgValuePct)} freshness={provisional ? 'Provisional' : undefined} />
        </KpiGrid>}
        {hasSeries && cur.daysWithData < cur.days && <p className={`mt-2 text-[11px] ${muted}`}>{cur.days - cur.daysWithData} day(s) have no POS row and are left blank, not counted as zero.</p>}
        {sales.rejectedRows > 0 && <p className={`text-[11px] ${muted}`}>{sales.rejectedRows} POS record(s) with invalid dates, future dates, bad numbers or unusable timestamps were excluded.</p>}
        {hasSeries && (
          <details className="mt-2">
            <summary className={`min-h-[44px] flex items-center text-xs cursor-pointer ${muted}`}>View data table</summary>
            <ResponsiveTableContainer ariaLabel="Daily net sales table">
            <table className="w-full text-xs"><caption className="sr-only">Daily net sales and transactions</caption>
              <thead><tr><th scope="col" className="text-left">Date</th><th scope="col" className="text-right">Net sales</th><th scope="col" className="text-right">Transactions</th></tr></thead>
              <tbody>{sales.series.map((d) => <tr key={d.date}><td>{d.date}</td><td className="text-right tabular-nums">{formatInr(d.netSales) ?? 'No data'}</td><td className="text-right tabular-nums">{d.orders ?? 'No data'}</td></tr>)}</tbody>
            </table>
            </ResponsiveTableContainer>
          </details>
        )}
      </ChartCard>

      {/* Hourly transactions (not footfall) */}
      <ChartCard title="Hourly transactions" description={`POS bills by hour of day · ${periodLabel} · counts transactions, not visitors`} summary={hourly?.peak ? `Busiest hour ${hourly.peak.label} with ${hourly.peak.transactions} transactions.` : 'No hourly POS data.'}>
        {hourly && hourly.buckets.length > 0 ? (
          <div className={`h-44 w-full ${muted}`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hourly.buckets} margin={{ left: -20, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.15} />
                <XAxis dataKey="label" tick={axis} interval="preserveStartEnd" minTickGap={12} />
                <YAxis allowDecimals={false} tick={axis} />
                <Tooltip />
                <Bar dataKey="transactions" name="Transactions" fill="#D6A437" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : <p className={`h-24 flex items-center justify-center text-center text-xs ${muted}`}>{loading ? 'Refreshing…' : 'Hourly transaction data is not available from POS for this period.'}</p>}
        {hourly && !hourly.complete && <p role="note" className={`mt-2 text-[11px] ${muted}`}>Partial: valid hourly figures cover {hourly.daysWithHourly} of {hourly.days} day(s), or do not add up to the day&apos;s bills. The peak hour is provisional.</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <DataStateChip state="not_connected" label="Actual footfall (door counter / camera)" />
          <span className={muted}>Visitor counts are not available; unique customers cannot be derived from daily POS totals.</span>
        </div>
      </ChartCard>

      {candidate && p.productDemand}
      {/* Channels, reputation, marketing */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Section title="Google, Instagram & Facebook" action={link(EXEC_TARGETS.gbp, 'GBP')}>
          <ul className="space-y-2">
            {sources.filter((s) => ['google_business_profile', 'meta_instagram', 'meta_facebook'].includes(s.provider)).map((s) => (
              <li key={s.provider} className="flex flex-wrap items-center justify-between gap-2"><DataStateChip state={s.state} label={s.label} detail={s.lastSyncAt ? `synced ${formatIstDateTime(s.lastSyncAt)}` : undefined} /></li>
            ))}
          </ul>
          <p className={`text-xs ${muted}`}>Google Business Profile: {loading ? 'Refreshing…' : (p.gbpHeadline ?? 'Performance metrics not available.')}</p>
          <p className={`text-xs ${muted}`}>Instagram and Facebook reach and engagement are not supplied by the current backend payload; only connection state and campaign counts are shown.</p>
          <div className="flex flex-wrap gap-x-3">{link(EXEC_TARGETS.metaSetup, 'Meta connections')}</div>
        </Section>

        <Section title="Customer sentiment" hint={p.reviewsInRange === null ? 'Review data not available' : `${p.reviewsInRange} review(s) in range`} action={link(EXEC_TARGETS.reviews, 'Reviews')}>
          <KpiGrid>
            <KpiCard label="Average rating" value={p.avgRating === null ? null : p.avgRating.toFixed(1)} unit={p.avgRating === null ? undefined : '/ 5'} freshness={p.ratedReviewCount ? `${p.ratedReviewCount} rated reviews` : undefined} />
            <KpiCard label="Reply drafts waiting" value={p.pendingReplyDrafts} />
          </KpiGrid>
          <p className={`text-xs ${muted}`}>{p.reviewsInRange === null ? 'Review and sentiment data are not available from this data source.' : sentimentTotal === 0 ? 'No rated reviews in the selected window.' : p.sentiment.map((s) => `${s.name}: ${s.value}`).join(' · ')}</p>
        </Section>
      </div>

      <Section title="Marketing & conversion" action={link(EXEC_TARGETS.social, 'Marketing')}>
        <KpiGrid>
          <KpiCard label="Published campaigns" value={p.publishedCampaigns} />
          <KpiCard label="Scheduled posts" value={p.scheduledPosts} />
          <KpiCard label="WhatsApp conversations" value={p.whatsappConversations} />
          <KpiCard label="Awaiting reply" value={p.unreadWhatsapp} onClick={open(EXEC_TARGETS.whatsappSetup)} />
        </KpiGrid>
        <p className={`text-xs ${muted}`}>Conversion rate: Not available — campaign-to-sale attribution is not provided by the current backend.</p>
      </Section>

      {/* Insights, alerts, actions */}
      <Section title={candidate ? "Owner advisory" : "AI insights"} hint={candidate ? "Rule-based guidance; no AI model is enabled." : "AI-generated by the Daily Briefing. Verify against the figures above."} action={link(EXEC_TARGETS.briefing, candidate ? "Rule-based briefing" : "Daily briefing")}>
        {p.aiRecommendations.length === 0 ? <p className={`text-xs ${muted}`}>{candidate ? 'AI-generated insights unavailable. Review the evidence-based briefing.' : `No AI insights generated yet.${p.canNavigate(EXEC_TARGETS.briefing) ? ' Open the Daily Briefing to create one.' : ''}`}</p> : (
          <div className="space-y-2">{p.aiRecommendations.map((r, i) => <ExpandableRow key={i} badge={<span className="inline-flex items-center gap-1 rounded-full border border-[#D9CBB0] dark:border-[#4A3328] px-2 py-0.5 text-[11px] font-semibold"><Sparkles className="w-3 h-3 text-[#C66A32] dark:text-[#D6A437]" aria-hidden="true" />AI-generated</span>} title={r.length > 80 ? `${r.slice(0, 77)}…` : r} detail={r} onOpen={open(EXEC_TARGETS.briefing)} openLabel="Open Daily Briefing" />)}</div>
        )}
      </Section>

      {!candidate && <>
      {priorityAlerts}
      <Section title="Recommended actions for the owner" hint="Rule-based (not AI): the top alerts above, in priority order.">
        {actions.length === 0 ? <p className={`text-xs ${muted}`}>Nothing needs your attention right now.</p> : (
          <ol className="space-y-1.5 list-decimal pl-5">{actions.map((a) => <li key={a.id} className="text-xs">{p.canNavigate(a.target)
            ? <button type="button" onClick={() => p.onNavigateTarget(a.target.section, a.target.subTab)} className={`min-h-[44px] text-left font-medium underline ${strong}`}>{a.title}</button>
            : <span className={`font-medium ${strong}`}>{a.title}</span>}</li>)}</ol>
        )}
      </Section>

      </>}

      <Section title="Integration connectivity & data freshness">
        <ul aria-label="Data source status" className="flex flex-wrap gap-2">
          {[pos, ...sources].map((s) => <li key={s.provider}><DataStateChip state={s.state} label={s.label} detail={s.lastSyncAt ? `synced ${formatIstDateTime(s.lastSyncAt)}` : undefined} /></li>)}
        </ul>
        <div className="flex flex-wrap gap-x-3">{link(EXEC_TARGETS.diagnostics, 'System diagnostics')}{link(EXEC_TARGETS.reports, 'Scheduled reports')}</div>
      </Section>
    </div>
  );
}
