import { useId, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, ArrowUpRight, ChevronRight, Sparkles } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { PosSalesSummary } from '../../lib/api';
import type { DataState } from '../../lib/dataState';
import {
  EXECUTIVE_PERIODS, buildExecutiveAlerts, buildExecutiveSales, buildPeakHours, buildRecommendedActions,
  computeBusinessHealth, formatInr, formatIstDateTime, reputationScore, salesMomentumScore,
  type BusinessHealth, type ExecutivePeriod,
} from '../../lib/executiveDashboard';
import { ChartCard, DataStateChip, DateRangeControl, KpiCard, KpiGrid, cardClass, type KpiCardProps } from '../ui/primitives';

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
  reviewsInRange: number;
  sentiment: Array<{ name: string; value: number }>;
  pendingReplyDrafts: number;
  unreadWhatsapp: number;
  publishedCampaigns: number;
  scheduledPosts: number;
  whatsappConversations: number;
  gbpHeadline: string | null;
  aiRecommendations: string[];
  serviceIssues: Array<{ provider: string; label: string; detail: string }>;
  /** Unverified live telemetry, shown only as a labelled secondary figure. */
  telemetry?: { salesInr: number | null; orders: number | null; receivedAt: string | null } | null;
  /** True while the selection is being refreshed or the shown data belongs to another selection. */
  stale?: boolean;
  now?: number;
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
const linkBtn = `inline-flex items-center gap-1 min-h-[44px] px-1 text-xs font-medium text-[#C66A32] dark:text-[#D6A437] hover:underline cursor-pointer`;

function delta(pct: number | null, label = 'vs previous period'): KpiCardProps['trend'] | undefined {
  if (pct === null) return undefined;
  return { direction: pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat', label: `${pct > 0 ? '+' : ''}${pct}% ${label}` };
}

function Section({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={`${cardClass} p-3.5 sm:p-4 min-w-0 space-y-3`}>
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
  const [period, setPeriod] = useState<ExecutivePeriod>('7d');
  const now = p.now ?? Date.now();
  const sales = useMemo(() => buildExecutiveSales(p.salesSummaries, period, now), [p.salesSummaries, period, now]);
  const peak = useMemo(() => buildPeakHours(p.salesSummaries, period, now), [p.salesSummaries, period, now]);

  const posReady = p.pos.state === 'verified' || p.pos.state === 'stale';
  const salesScore = posReady ? salesMomentumScore(sales.deltaSalesPct) : null;
  const ratingScore = reputationScore(p.avgRating);
  // Integration health alone says nothing about the business, so it only counts alongside real business data.
  const hasBusinessSignal = salesScore !== null || ratingScore !== null || p.growthScore !== null;
  const connectivityScore = (() => {
    const all = [p.pos, ...p.sources];
    return hasBusinessSignal && all.length ? Math.round((all.filter((s) => s.state === 'verified').length / all.length) * 100) : null;
  })();
  const health = computeBusinessHealth([
    { id: 'sales', label: 'Sales momentum', score: salesScore, weight: 35 },
    { id: 'reputation', label: 'Reputation', score: ratingScore, weight: 25 },
    { id: 'digital', label: 'Digital growth', score: p.growthScore, weight: 25 },
    { id: 'connectivity', label: 'Integration health', score: connectivityScore, weight: 15 },
  ]);
  const alerts = useMemo(() => buildExecutiveAlerts({
    sales, posState: p.pos.state, pendingReplyDrafts: p.pendingReplyDrafts, unreadWhatsapp: p.unreadWhatsapp, avgRating: p.avgRating,
    sources: [p.pos, ...p.sources].map(({ provider, label, state }) => ({ provider, label, state })), serviceIssues: p.serviceIssues,
  }), [sales, p.pos, p.sources, p.pendingReplyDrafts, p.unreadWhatsapp, p.avgRating, p.serviceIssues]);
  const actions = buildRecommendedActions(alerts);
  const go = (t: { section: string; subTab?: string }) => () => p.onNavigateTarget(t.section, t.subTab);

  const posNote = p.pos.state === 'not_connected' ? 'POS is not connected.' : p.pos.state === 'unavailable' ? 'POS has not delivered verified data.' : p.pos.state === 'stale' ? 'POS data is stale.' : null;
  const freshnessText = p.pos.lastSyncAt ? `POS synced ${formatIstDateTime(p.pos.lastSyncAt)}` : undefined;
  const chartData = sales.series.map((d) => ({ date: d.date.slice(5), net: d.netSales }));
  const hasSeries = sales.series.some((d) => d.hasData);
  const chartSummary = hasSeries
    ? `Net sales per day, ${sales.current.startDate} to ${sales.current.endDate}. ${sales.current.daysWithData} of ${sales.current.days} days have POS data.`
    : 'No POS sales data for this period.';
  const sentimentTotal = p.sentiment.reduce((a, s) => a + s.value, 0);
  const axis = { fill: 'currentColor', fontSize: 11 } as const;

  return (
    <div className="space-y-4" data-testid="executive-overview">
      {p.stale && <p role="status" className={`rounded-lg border border-amber-400 dark:border-amber-800 p-2.5 text-xs ${muted}`}>Refreshing — figures below may belong to a previous selection.</p>}

      {/* Business health */}
      <Section title="Business health" hint="Combines sales momentum, reputation, digital growth and integration health. Missing pillars are excluded, never counted as zero.">
        <div className="flex items-center gap-4">
          <HealthRing score={health.score} band={health.band} />
          <div className="min-w-0 space-y-1">
            <p className={`text-base font-semibold ${BAND_TONE[health.band]}`}>{BAND_LABEL[health.band]}</p>
            <p className={`text-xs ${muted}`}>
              {health.score === null ? 'No pillar has verified data yet.' : health.partial ? `Based on ${health.pillars.filter((x) => x.available).length} of ${health.pillars.length} pillars. Missing: ${health.missing.join(', ')}.` : 'Based on all four pillars.'}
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
        </details>
      </Section>

      {/* Today from POS */}
      <Section title="Today (POS)" hint={`Asia/Kolkata business day ${sales.today.date}. Read-only POS exchange.`} action={<DataStateChip state={p.pos.state} label="POS" detail={freshnessText?.replace('POS ', '')} />}>
        {posNote && <p role="status" className={`text-xs ${muted}`}>{posNote} Missing sales are not zero sales.</p>}
        <KpiGrid>
          <KpiCard label="Today's revenue" value={formatInr(sales.today.netSales)} />
          <KpiCard label="Transactions" value={sales.today.orders === null ? null : sales.today.orders.toLocaleString('en-IN')} />
          <KpiCard label="Avg transaction value" value={formatInr(sales.today.avgTransactionValue, 2)} />
          <KpiCard label="Peak hour" value={peak?.peak ? peak.peak.label : null} freshness={peak?.peak ? `${peak.peak.orders} orders · ${EXECUTIVE_PERIODS.find((x) => x.id === period)!.label}` : undefined} />
        </KpiGrid>
        {p.telemetry && (p.telemetry.salesInr !== null || p.telemetry.orders !== null) && (
          <details className="text-xs">
            <summary className={`min-h-[44px] flex items-center cursor-pointer ${muted}`}>Unverified live telemetry</summary>
            <p className={muted}>Reported {formatInr(p.telemetry.salesInr) ?? 'sales n/a'} · {p.telemetry.orders ?? 'orders n/a'} orders{p.telemetry.receivedAt ? ` · received ${formatIstDateTime(p.telemetry.receivedAt)}` : ''}. Not verified by the authoritative export.</p>
          </details>
        )}
        <button type="button" onClick={() => p.onNavigateTarget('sales_intelligence', 'sales_analytics')} className={linkBtn}><span>View Sales Intelligence</span><ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" /></button>
      </Section>

      {/* Sales trend */}
      <ChartCard
        title="Sales trend"
        description={`${sales.current.startDate} → ${sales.current.endDate} vs ${sales.previous.startDate} → ${sales.previous.endDate}`}
        summary={chartSummary}
        freshness={freshnessText}
        actions={<DateRangeControl value={period} onChange={setPeriod} options={EXECUTIVE_PERIODS} ariaLabel="Sales period" />}
      >
        {!hasSeries ? (
          <p className={`h-40 flex items-center justify-center text-center text-xs ${muted}`}>No POS sales data for this period.</p>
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
        <KpiGrid>
          <KpiCard label="Revenue" value={formatInr(sales.current.netSales)} trend={delta(sales.deltaSalesPct)} />
          <KpiCard label="Transactions" value={sales.current.orders === null ? null : sales.current.orders.toLocaleString('en-IN')} trend={delta(sales.deltaOrdersPct)} />
          <KpiCard label="Avg transaction value" value={formatInr(sales.current.avgTransactionValue, 2)} trend={delta(sales.deltaAvgValuePct)} />
        </KpiGrid>
        {hasSeries && sales.current.daysWithData < sales.current.days && <p className={`mt-2 text-[11px] ${muted}`}>{sales.current.days - sales.current.daysWithData} day(s) have no POS row and are left blank, not counted as zero.</p>}
        {hasSeries && (
          <details className="mt-2">
            <summary className={`min-h-[44px] flex items-center text-xs cursor-pointer ${muted}`}>View data table</summary>
            <table className="w-full text-xs"><caption className="sr-only">Daily net sales</caption>
              <thead><tr><th scope="col" className="text-left">Date</th><th scope="col" className="text-right">Net sales</th><th scope="col" className="text-right">Orders</th></tr></thead>
              <tbody>{sales.series.map((d) => <tr key={d.date}><td>{d.date}</td><td className="text-right tabular-nums">{formatInr(d.netSales) ?? 'No data'}</td><td className="text-right tabular-nums">{d.orders ?? 'No data'}</td></tr>)}</tbody>
            </table>
          </details>
        )}
      </ChartCard>

      {/* Footfall */}
      <ChartCard title="Customer footfall & peak hours" description={`Orders by hour of day · ${EXECUTIVE_PERIODS.find((x) => x.id === period)!.label}`} summary={peak?.peak ? `Busiest hour ${peak.peak.label} with ${peak.peak.orders} orders.` : 'No hourly POS data.'}>
        {peak && peak.buckets.length > 0 ? (
          <div className={`h-44 w-full ${muted}`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={peak.buckets} margin={{ left: -20, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.15} />
                <XAxis dataKey="label" tick={axis} interval="preserveStartEnd" minTickGap={12} />
                <YAxis allowDecimals={false} tick={axis} />
                <Tooltip />
                <Bar dataKey="orders" name="Orders" fill="#D6A437" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : <p className={`h-24 flex items-center justify-center text-center text-xs ${muted}`}>Hourly order data is not available from POS for this period.</p>}
        <p className={`mt-2 text-xs ${muted}`}>Unique customers: <strong className={strong}>{peak?.uniqueCustomers == null ? 'Not available' : peak.uniqueCustomers.toLocaleString('en-IN')}</strong></p>
      </ChartCard>

      {/* Channels, reputation, marketing */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Section title="Google, Instagram & Facebook" action={<button type="button" onClick={() => p.onNavigateTarget('seo_geo', 'gbp')} className={linkBtn}><span>GBP</span><ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" /></button>}>
          <ul className="space-y-2">
            {p.sources.filter((s) => ['google_business_profile', 'meta_instagram', 'meta_facebook'].includes(s.provider)).map((s) => (
              <li key={s.provider} className="flex flex-wrap items-center justify-between gap-2"><DataStateChip state={s.state} label={s.label} detail={s.lastSyncAt ? `synced ${formatIstDateTime(s.lastSyncAt)}` : undefined} /></li>
            ))}
          </ul>
          <p className={`text-xs ${muted}`}>Google Business Profile: {p.gbpHeadline ?? 'Performance metrics not available.'}</p>
          <p className={`text-xs ${muted}`}>Instagram and Facebook reach and engagement are not supplied by the current backend payload; only connection state and campaign counts are shown.</p>
        </Section>

        <Section title="Customer sentiment" hint={`${p.reviewsInRange} review(s) in range`} action={<button type="button" onClick={() => p.onNavigateTarget('seo_geo', 'gbp')} className={linkBtn}><span>Reviews</span><ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" /></button>}>
          <KpiGrid>
            <KpiCard label="Average rating" value={p.avgRating === null ? null : p.avgRating.toFixed(1)} unit={p.avgRating === null ? undefined : '/ 5'} freshness={p.ratedReviewCount ? `${p.ratedReviewCount} rated reviews` : undefined} />
            <KpiCard label="Reply drafts waiting" value={p.pendingReplyDrafts} />
          </KpiGrid>
          <p className={`text-xs ${muted}`}>{sentimentTotal === 0 ? 'No rated reviews in the selected window.' : p.sentiment.map((s) => `${s.name}: ${s.value}`).join(' · ')}</p>
        </Section>
      </div>

      <Section title="Marketing & conversion" action={<button type="button" onClick={() => p.onNavigateTarget('marketing', 'meta_connections')} className={linkBtn}><span>Marketing</span><ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" /></button>}>
        <KpiGrid>
          <KpiCard label="Published campaigns" value={p.publishedCampaigns} />
          <KpiCard label="Scheduled posts" value={p.scheduledPosts} />
          <KpiCard label="WhatsApp conversations" value={p.whatsappConversations} />
          <KpiCard label="Awaiting reply" value={p.unreadWhatsapp} onClick={() => p.onNavigateTarget('whatsapp_communications', 'whatsapp_inbox')} />
        </KpiGrid>
        <p className={`text-xs ${muted}`}>Conversion rate: Not available — campaign-to-sale attribution is not provided by the current backend.</p>
      </Section>

      {/* Insights, alerts, actions */}
      <Section title="AI insights" hint="AI-generated guidance. Verify against the figures above." action={<button type="button" onClick={() => p.onNavigateTarget('ai_advisor', 'advisor_brief')} className={linkBtn}><span>Daily briefing</span><ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" /></button>}>
        {p.aiRecommendations.length === 0 ? <p className={`text-xs ${muted}`}>No AI insights generated yet. Open the Daily Briefing to create one.</p> : (
          <div className="space-y-2">{p.aiRecommendations.map((r, i) => <ExpandableRow key={i} badge={<Sparkles className="w-3.5 h-3.5 text-[#C66A32] dark:text-[#D6A437]" aria-hidden="true" />} title={r.length > 80 ? `${r.slice(0, 77)}…` : r} detail={r} onOpen={() => p.onNavigateTarget('ai_advisor', 'advisor_brief')} openLabel="Open Daily Briefing" />)}</div>
        )}
      </Section>

      <Section title={`Priority alerts (${alerts.length})`} action={<button type="button" onClick={() => p.onNavigateTarget('automations', 'system_diagnostics')} className={linkBtn}><span>Diagnostics</span><ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" /></button>}>
        {alerts.length === 0 ? <p className={`text-xs ${muted}`}>No priority alerts from the verified data available.</p> : (
          <div className="space-y-2">{alerts.map((a) => <ExpandableRow key={a.id} badge={<span className="inline-flex items-center gap-1 rounded-full border border-[#D9CBB0] dark:border-[#4A3328] px-2 py-0.5 text-[11px] font-semibold"><AlertTriangle className="w-3 h-3" aria-hidden="true" />{SEVERITY_LABEL[a.severity]}</span>} title={a.title} detail={a.detail} onOpen={go(a.target)} openLabel="Fix this" />)}</div>
        )}
      </Section>

      <Section title="Recommended actions for the owner" hint="Rule-based from the alerts above.">
        {actions.length === 0 ? <p className={`text-xs ${muted}`}>Nothing needs your attention right now.</p> : (
          <ol className="space-y-1.5 list-decimal pl-5">{actions.map((a) => <li key={a.id} className="text-xs"><button type="button" onClick={go(a.target)} className={`min-h-[44px] text-left font-medium underline ${strong}`}>{a.title}</button></li>)}</ol>
        )}
      </Section>

      <Section title="Integration connectivity & data freshness">
        <ul aria-label="Data source status" className="flex flex-wrap gap-2">
          {[p.pos, ...p.sources].map((s) => <li key={s.provider}><DataStateChip state={s.state} label={s.label} detail={s.lastSyncAt ? `synced ${formatIstDateTime(s.lastSyncAt)}` : undefined} /></li>)}
        </ul>
      </Section>
    </div>
  );
}
