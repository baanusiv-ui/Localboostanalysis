import { ChartCard, KpiCard, KpiGrid, StateBlock } from '../ui/primitives';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Store,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest, type PosSalesSummary, type WorkspaceData } from '../../lib/api';
import { getGoogleDriveAccessToken } from '../../lib/firebase';
import { PlaceCard, type PlaceCardData } from '../PlaceCard';
import { ApplicationHealthSummary } from '../ApplicationHealthSummary';
import { DemandForecastChart } from '../DemandForecastChart';
import { DailyActivityHeatmap } from '../DailyActivityHeatmap';
import { DataStateChip, DateRangeControl } from '../ui/primitives';
import { sourceDataState } from '../../lib/dataState';
import { ModuleErrorBoundary } from '../ErrorBoundary';
import {
  ConnectionStatusBadge,
  type CanonicalConnectionState,
} from '../ConnectionStatusBadge';
import {
  GrowthScorecardWidget,
  type GrowthScorecardPayload,
} from '../GrowthScorecardWidget';

export type DashboardSubTab = 'overview' | 'daily_briefing' | 'action_centre' | 'alerts';

interface PosPerformanceSummary {
  available: boolean;
  source: string;
  lastUpdatedAt: string | null;
  todaySalesInr: number | null;
  todayProfitInr: number | null;
  todayExpensesInr: number | null;
  ordersCount: number | null;
  averageBillInr: number | null;
  foodCostPct: number | null;
  wastageInr: number | null;
  inventoryAlertsCount: number | null;
  paymentReconciliationNote: string | null;
  dailyTargetInr?: number | null;
}

interface MasterDashboardPayload {
  generatedAt: string;
  range: { rangeKey: string; label: string; days: number };
  openingCountdownDays: number | null;
  growthScorecard?: GrowthScorecardPayload;
  placeCard: PlaceCardData;
  posPerformance?: PosPerformanceSummary;
  growthOpportunity?: {
    title: string;
    category: string;
    impact: string;
    summary: string;
    actionLabel: string;
    targetModule: string;
    targetSubTab: string;
  };
  aiRecommendations?: string[];
  kpis: {
    googleRating: number | null;
    totalReviews: number;
    reviewsInRange: number;
    pendingReplyDrafts: number;
    publishedCampaigns: number;
    scheduledPosts: number;
    whatsappConversations: number;
    unreadWhatsapp: number;
    menuItemsCount: number;
    connectedServicesCount: number;
    totalServicesCount: number;
    verifiedBackupsCount: number;
    lastBackupAt: string | null;
  };
  sentimentBreakdown: Array<{ name: string; value: number; fill: string }>;
  channelComparison: Array<{ channel: string; status: string; activity: number }>;
  dailyTrendSeries: Array<{ date: string; reviews: number; campaigns: number; whatsapp: number }>;
  posSalesSummaries?: PosSalesSummary[];
  services: Array<{
    provider: string;
    label: string;
    state: string;
    canonicalState?: CanonicalConnectionState;
    healthMessage: string;
  }>;
  freshness: {
    dashboardComputedAt: string;
    posLastSyncAt?: string | null;
    gbpLastSyncAt: string | null;
    metaLastSyncAt: string | null;
    whatsappLastSyncAt: string | null;
  };
}

interface DailyBriefingData {
  generatedAt: string;
  modelUsed: string;
  cached: boolean;
  verifiedObservations: string[];
  summaryEnglish: string;
  summaryTamil: string;
  priorityActions: Array<{
    priority: 'high' | 'medium' | 'low';
    titleEnglish: string;
    titleTamil: string;
    rationale: string;
    category: string;
  }>;
  postingTimeRecommendation: {
    bestWindowIst: string;
    rationaleEnglish: string;
    rationaleTamil: string;
    confidence: string;
  };
  missingDataDisclosures: string[];
}

interface MasterDashboardModuleProps {
  restaurantId: number;
  workspace?: WorkspaceData;
  subTab: DashboardSubTab;
  onNavigateTarget: (section: string, subTab?: string) => void;
}

const DATE_RANGES = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
  { id: '90d', label: '90 Days' },
  { id: 'custom', label: 'Custom' },
] as const;

function formatInrOrUnavailable(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'No data available';
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export function MasterDashboardModule({
  restaurantId,
  workspace,
  subTab,
  onNavigateTarget,
}: MasterDashboardModuleProps) {
  const [range, setRange] = useState<string>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [data, setData] = useState<MasterDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [briefing, setBriefing] = useState<DailyBriefingData | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);

  const dashboardRequest = useRef<AbortController | null>(null);
  const briefingRequest = useRef<AbortController | null>(null);
  const [dataScope, setDataScope] = useState<string | null>(null);
  const selectedScope = JSON.stringify([restaurantId, range, customFrom, customTo]);
  const invalidDateRange = range === 'custom' && Boolean(customFrom && customTo && customFrom > customTo);
  const loadDashboard = useCallback(async () => {
    if (invalidDateRange) return;
    dashboardRequest.current?.abort();
    briefingRequest.current?.abort();
    const request = new AbortController();
    dashboardRequest.current = request;
    setBriefing(null);
    setBriefingLoading(false);
    setBriefingError(null);
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ range });
      if (range === 'custom' && customFrom) params.set('from', customFrom);
      if (range === 'custom' && customTo) params.set('to', customTo);

      const driveToken = getGoogleDriveAccessToken();
      const res = await apiRequest<MasterDashboardPayload>(
        `/api/v1/restaurants/${restaurantId}/master/dashboard?${params.toString()}`,
        {
          signal: request.signal,
          headers: driveToken ? { 'X-Google-Drive-Token': driveToken } : undefined,
        }
      );
      if (!request.signal.aborted) { setData(res); setDataScope(selectedScope); }
    } catch (err: any) {
      if (!request.signal.aborted) setError(err?.message || 'Unable to load dashboard telemetry.');
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, [restaurantId, range, customFrom, customTo, invalidDateRange, selectedScope]);

  const loadDailyBriefing = useCallback(
    async (bypassCache = false) => {
      if (!data || dataScope !== selectedScope || loading || error || invalidDateRange) return;
      briefingRequest.current?.abort();
      const request = new AbortController();
      briefingRequest.current = request;
      setBriefing(null);
      setBriefingLoading(true);
      setBriefingError(null);
      try {
        const res = await apiRequest<{ briefing: DailyBriefingData }>(
          `/api/v1/restaurants/${restaurantId}/master/ai/daily-briefing`,
          {
            method: 'POST',
            signal: request.signal,
            body: JSON.stringify({
              bypassCache,
              rangeLabel: data.range.label,
            }),
          }
        );
        if (!request.signal.aborted) setBriefing(res.briefing);
      } catch (err: any) {
        if (!request.signal.aborted) setBriefingError(err?.message || 'Unable to generate Paanagam AI Daily Briefing.');
      } finally {
        if (!request.signal.aborted) setBriefingLoading(false);
      }
    },
    [restaurantId, data, dataScope, selectedScope, loading, error, invalidDateRange]
  );

  useEffect(() => {
    void loadDashboard();
    return () => { dashboardRequest.current?.abort(); briefingRequest.current?.abort(); };
  }, [loadDashboard]);

  useEffect(() => {
    if (subTab === 'daily_briefing' && data?.range.label) {
      void loadDailyBriefing(false);
    }
    return () => { briefingRequest.current?.abort(); };
  }, [subTab, data?.range.label, loadDailyBriefing]);

  if (loading && !data) return <StateBlock kind="loading" title="Loading executive dashboard" />;
  if (error && !data) return <StateBlock kind="error" title="Dashboard unavailable" message={error} onRetry={() => void loadDashboard()} />;
  if (!data) return <StateBlock kind="unavailable" title="Dashboard data unavailable" />;

  const totalSentimentCount = data.sentimentBreakdown.reduce((acc, s) => acc + s.value, 0);
  const pos = data.posPerformance;
  const fbService = data.services.find((s) => s.provider === 'meta_facebook');
  const igService = data.services.find((s) => s.provider === 'meta_instagram');
  const waService = data.services.find((s) => s.provider === 'whatsapp_cloud_api');
  const nonConnectedAlerts = data.services.filter((s) => s.canonicalState !== 'CONNECTED_VERIFIED');
  const serviceEvidenceAvailable = data.services.length > 0;
  const staleDashboard = Boolean(error || loading || invalidDateRange || dataScope !== selectedScope);
  const sources = [
    { label: 'Google profile', provider: 'google_business_profile', lastSyncAt: data.freshness.gbpLastSyncAt },
    { label: 'Meta', provider: 'meta_facebook', lastSyncAt: data.freshness.metaLastSyncAt },
    { label: 'WhatsApp', provider: 'whatsapp_cloud_api', lastSyncAt: data.freshness.whatsappLastSyncAt },
  ].map((source) => ({
    ...source,
    state: sourceDataState({
      canonicalState: staleDashboard ? undefined : data.services.find((s) => s.provider === source.provider)?.canonicalState,
      lastSyncAt: dataScope === selectedScope ? source.lastSyncAt : null,
      loading,
    }),
  }));
  const allSourcesVerified = !staleDashboard && sources.every((source) => source.state === 'verified');
  const hasChannelActivity = !staleDashboard && (data.channelComparison.some((c) => c.activity > 0) ||
    (allSourcesVerified && data.channelComparison.length > 0));
  const hasTrend = !staleDashboard && (data.dailyTrendSeries.some((d) => d.reviews + d.campaigns + d.whatsapp > 0) ||
    (allSourcesVerified && data.dailyTrendSeries.length > 0));

  return (
    <div className="space-y-6">
      {/* Top Toolbar: Date Filter + Opening Countdown + Refresh */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="max-w-full overflow-x-auto">
            <div className="min-w-max">
              <DateRangeControl value={range} onChange={setRange} options={DATE_RANGES} />
            </div>
          </div>
          {range === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                aria-label="Start date"
                aria-invalid={invalidDateRange}
                aria-describedby={invalidDateRange ? 'dashboard-date-error' : undefined}
                max={customTo || undefined}
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="px-2 py-1.5 text-xs rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] text-[#3B261C] dark:text-[#FFF8E7]"
              />
              <span className="text-xs text-[#6B5142]">to</span>
              <input
                type="date"
                aria-label="End date"
                aria-invalid={invalidDateRange}
                aria-describedby={invalidDateRange ? 'dashboard-date-error' : undefined}
                min={customFrom || undefined}
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="px-2 py-1.5 text-xs rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] text-[#3B261C] dark:text-[#FFF8E7]"
              />
              {invalidDateRange && <p id="dashboard-date-error" role="alert" className="text-xs text-red-700 dark:text-red-300">Choose an end date on or after the start date.</p>}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-[#6B5142] dark:text-[#D4C2AD]">
          {data.openingCountdownDays !== null && (
            <span className="inline-flex items-center gap-1.5 font-medium text-[#C66A32] dark:text-[#D6A437] tabular-nums">
              <Calendar className="w-3.5 h-3.5" />
              {data.openingCountdownDays > 0
                ? `${data.openingCountdownDays} days to Opening Day`
                : 'Paanagam Café Open'}
            </span>
          )}
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Clock className="w-3.5 h-3.5" />
            Computed {new Date(data.freshness.dashboardComputedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] font-medium cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {staleDashboard && <p role="status" className="rounded-lg border p-3 text-xs">Showing previous dashboard results ({data.range.label}). {error ? 'Refresh failed: ' + error : 'Current selection is not yet verified.'}</p>}

      {/* SUB-TAB 1: BUSINESS SUMMARY (Executive Scorecard + 6 Ordered Sections) */}
      {subTab === 'overview' && (
        <>
          <ul aria-label="Data source status" className="flex flex-wrap gap-2">
            {sources.map((source) => (
              <li key={source.provider}>
                <DataStateChip
                  state={source.state}
                  label={source.label}
                  detail={source.lastSyncAt ? `synced ${new Date(source.lastSyncAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : undefined}
                />
              </li>
            ))}
          </ul>

          <GrowthScorecardWidget
            scorecard={data.growthScorecard}
            rangeLabel={data.range.label}
            onNavigateTarget={onNavigateTarget}
          />

          {/* 1. Actual POS Business Performance */}
          <section className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7] flex items-center gap-2">
                  <Store className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437]" />
                  <span>1. POS Sales Intelligence</span>
                </h2>
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
                  Read-only POS sales intelligence. Handshake and authoritative sales verification are separate.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTarget('automations', 'active_workflows')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#C66A32] dark:text-[#D6A437] hover:underline cursor-pointer"
              >
                <span>POS Connection</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {pos?.available ? (
              <div className="space-y-3">
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                  Previously received POS telemetry — not verified by the authoritative sales export.
                </p>
                <KpiGrid>
                  <KpiCard label="Reported sales" value={formatInrOrUnavailable(pos.todaySalesInr)} />
                  <KpiCard label="Reported orders" value={pos.ordersCount ?? null} />
                  <KpiCard label="Reported average bill" value={formatInrOrUnavailable(pos.averageBillInr)} />
                </KpiGrid>
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">Last telemetry received: {pos.lastUpdatedAt ? new Date(pos.lastUpdatedAt).toLocaleString() : 'Unknown'}</p>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#1C130E] px-4 py-3.5 text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                No POS sales telemetry received. Authoritative sales remain unavailable until the authenticated export is verified. Missing sales are not zero sales.
              </div>
            )}
            <div className="pt-3 border-t border-[#E8DEC8] dark:border-[#3E2B21]">
              <button type="button" onClick={() => onNavigateTarget('sales_intelligence', 'sales_analytics')}
                className="px-3.5 py-2 min-h-[44px] rounded-lg bg-[#3B261C] dark:bg-[#D6A437] text-[#FFF8E7] dark:text-[#17100C] text-xs font-medium cursor-pointer">
                View Sales Intelligence
              </button>
            </div>
          </section>

          {/* 7-Day Predictive Demand Forecast (Recharts ComposedChart) */}
          <DemandForecastChart
            workspace={workspace}
            salesSummaries={data.posSalesSummaries}
            onNavigateTarget={onNavigateTarget}
            sectionHeading="7-Day Predictive Demand Forecast"
          />

          {/* Restore the corrected engagement heatmap on the active overview route. */}
          {workspace && workspace.restaurant.id === restaurantId && (
            <div data-preserve-theme>
            <ModuleErrorBoundary moduleLabel="Daily Customer Engagement Heatmap" resetKey={`heatmap:${restaurantId}`}>
              <DailyActivityHeatmap
                key={restaurantId}
                workspace={workspace}
                onNavigate={(target) => {
                  if (target === 'studio') onNavigateTarget('marketing', 'content_studio');
                  else if (target === 'growth_suite') onNavigateTarget('seo_geo', 'digital_growth');
                  else if (target === 'connections') onNavigateTarget('executive_dashboard', 'connection_health');
                }}
              />
            </ModuleErrorBoundary>
            </div>
          )}

          {/* 2. Google Business Profile Performance */}
          <section className="space-y-4">
            <PlaceCard
              data={data.placeCard}
              onViewReviews={() => onNavigateTarget('seo_geo', 'gbp')}
              onAnalyseCompetitors={() => onNavigateTarget('seo_geo', 'seo')}
              onGenerateGrowthRecommendations={() => onNavigateTarget('executive_dashboard', 'data_intelligence')}
              onEditProfile={() => onNavigateTarget('settings', 'business_profile')}
            />

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <ChartCard title="Review sentiment" description={`${data.kpis.reviewsInRange} in range · ${data.kpis.pendingReplyDrafts} drafts awaiting approval · ${data.kpis.totalReviews} total synced`} summary={totalSentimentCount ? data.sentimentBreakdown.map((item) => `${item.name}: ${item.value}`).join(', ') : 'No rated reviews in the selected window'}>
                {totalSentimentCount === 0 ? (
                  <div className="h-52 flex items-center justify-center text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                    No rated reviews in selected window
                  </div>
                ) : (
                  <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={data.sentimentBreakdown}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={46}
                          outerRadius={72}
                          paddingAngle={3}
                        >
                          {data.sentimentBreakdown.map((entry) => (
                            <Cell key={entry.name} fill={entry.fill} />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}
                <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs tabular-nums">
                  {data.sentimentBreakdown.map((s) => (
                    <div key={s.name}>
                      <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">{s.value}</p>
                      <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD] truncate">
                        {s.name.split(' ')[0]}
                      </p>
                    </div>
                  ))}
                </div>
              </ChartCard>

              {/* 3. Meta Performance (Facebook & Instagram) */}
              <div className="lg:col-span-2 rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                      3. Meta &amp; Multi-Channel Performance
                    </h3>
                    <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                      {data.kpis.publishedCampaigns} published campaign(s) · {data.kpis.scheduledPosts} scheduled in IST
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {fbService && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                        FB:
                        <ConnectionStatusBadge
                          canonicalState={fbService.canonicalState}
                          legacyState={fbService.state}
                        />
                      </span>
                    )}
                    {igService && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                        IG:
                        <ConnectionStatusBadge
                          canonicalState={igService.canonicalState}
                          legacyState={igService.state}
                        />
                      </span>
                    )}
                  </div>
                </div>
                {!hasChannelActivity ? (
                  <StateBlock kind="unavailable" title="Channel activity not confirmed" message="Current activity for this range is not confirmed. Check the source status above; zero alone does not establish availability." />
                ) : (
                <div className="h-52 w-full" role="img" aria-label={`Reported activity by channel: ${data.channelComparison.map((c) => `${c.channel} ${c.activity}`).join(', ')}`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.channelComparison}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E8DEC8" opacity={0.45} />
                      <XAxis dataKey="channel" tick={{ fontSize: 12 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="activity" name="Verified Activity" fill="#C66A32" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                )}
              </div>
            </div>
          </section>

          {/* 4. WhatsApp Activity & Daily Trend */}
          <section className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                  4. WhatsApp &amp; Customer Activity ({data.range.label})
                </h3>
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
                  {data.kpis.whatsappConversations} conversation(s) · {data.kpis.unreadWhatsapp} awaiting reply · {data.kpis.menuItemsCount} menu SKU(s)
                </p>
              </div>
              <div className="flex items-center gap-3">
                {waService && (
                  <ConnectionStatusBadge
                    canonicalState={waService.canonicalState}
                    legacyState={waService.state}
                  />
                )}
                <button
                  type="button"
                  onClick={() => onNavigateTarget('whatsapp_communications', 'whatsapp_inbox')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#C66A32] dark:text-[#D6A437] hover:underline cursor-pointer"
                >
                  <span>Open WhatsApp Inbox</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            {!hasTrend ? (
              <StateBlock kind="unavailable" title="Activity trend not confirmed" message="Current activity for this range is not confirmed. Check the source status above." />
            ) : (
            <div className="h-56 w-full" role="img" aria-label={`Daily reviews, campaigns and WhatsApp activity, ${data.range.label}`}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.dailyTrendSeries} margin={{ left: -24, right: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E8DEC8" opacity={0.45} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(v) => String(v).slice(5)} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="reviews" name="Reviews" stroke="#C66A32" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="campaigns" name="Campaigns" stroke="#D6A437" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="whatsapp" name="WhatsApp" stroke="#2A64A8" strokeWidth={2} strokeDasharray="5 3" dot={false} />
                  <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            )}
          </section>

          {/* Growth Opportunity Card */}
          {data.growthOpportunity && (
            <section className="rounded-xl border border-[#D6A437]/50 dark:border-[#D6A437]/40 bg-[#FFF8E7] dark:bg-[#221712] p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-[#D6A437]/20 text-[#C66A32] dark:text-[#D6A437] flex items-center justify-center shrink-0">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-[#D6A437]/25 text-[#3B261C] dark:text-[#FFF8E7]">
                        {data.growthOpportunity.category}
                      </span>
                      <span className="text-[11px] font-medium text-[#6B5142] dark:text-[#D4C2AD]">
                        Impact: {data.growthOpportunity.impact}
                      </span>
                    </div>
                    <h3 className="font-display text-base font-bold text-[#3B261C] dark:text-[#FFF8E7] mt-1">
                      Growth Opportunity: {data.growthOpportunity.title}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTarget(data.growthOpportunity!.targetModule, data.growthOpportunity!.targetSubTab)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#3B261C] hover:bg-[#4F3528] dark:bg-[#D6A437] dark:hover:bg-[#C6922B] text-[#FFF8E7] dark:text-[#17100C] text-xs font-semibold shadow-sm transition-colors cursor-pointer"
                >
                  <span>{data.growthOpportunity.actionLabel}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] leading-relaxed">
                {data.growthOpportunity.summary}
              </p>
            </section>
          )}

          {/* 5. AI Growth Recommendations & 6. Priority Business Alerts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437]" />
                  <span>5. AI Growth Recommendations</span>
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigateTarget('ai_advisor', 'advisor_brief')}
                  className="text-xs font-medium text-[#C66A32] dark:text-[#D6A437] hover:underline cursor-pointer"
                >
                  Open Daily Briefing →
                </button>
              </div>
              <ul className="space-y-2 text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                {(data.aiRecommendations && data.aiRecommendations.length > 0
                  ? data.aiRecommendations
                  : [
                      'Open Daily Briefing for Tamil & English executive recommendations grounded in live telemetry.',
                      'Open Digital Growth > Growth Hub to review live SEO, GEO, and local visibility recommendations.',
                    ]
                ).map((rec, idx) => (
                  <li key={idx} className="flex items-start gap-2 rounded-lg bg-[#FFF8E7]/60 dark:bg-[#2C1E17] p-2.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#C66A32] dark:text-[#D6A437] shrink-0 mt-0.5" />
                    <span>{rec}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437]" />
                  <span>6. Priority Business Alerts ({nonConnectedAlerts.length})</span>
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigateTarget('automations', 'system_diagnostics')}
                  className="text-xs font-medium text-[#C66A32] dark:text-[#D6A437] hover:underline cursor-pointer"
                >
                  Diagnostics →
                </button>
              </div>
              {!serviceEvidenceAvailable ? <p className="py-4 text-xs">No connection verification evidence available.</p> : nonConnectedAlerts.length === 0 ? (
                <div className="py-4 flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                  <ShieldCheck className="w-4 h-4" />
                  <span>All monitored external services are verified and connected.</span>
                </div>
              ) : (
                <div className="divide-y divide-[#E8DEC8] dark:divide-[#3E2B21] text-xs">
                  {nonConnectedAlerts.slice(0, 4).map((svc) => (
                    <div key={svc.provider} className="py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">{svc.label}</p>
                        <p className="text-[#6B5142] dark:text-[#D4C2AD] mt-0.5 line-clamp-2">
                          {svc.healthMessage}
                        </p>
                      </div>
                      <ConnectionStatusBadge
                        canonicalState={svc.canonicalState}
                        legacyState={svc.state}
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <ApplicationHealthSummary
            restaurantId={restaurantId}
            onNavigateProjectConnections={() => onNavigateTarget('automations', 'active_workflows')}
          />
        </>
      )}

      {/* SUB-TAB 2: AI DAILY BRIEFING */}
      {subTab === 'daily_briefing' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#3B261C] dark:text-[#FFF8E7] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437]" />
                  <span>Paanagam AI Daily Briefing (தமிழ் &amp; English)</span>
                </h2>
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-1">
                  Powered by Paanagam Intelligence AI · Separates verified telemetry from AI recommendations
                </p>
              </div>
              <button
                type="button"
                disabled={briefingLoading || staleDashboard}
                onClick={() => void loadDailyBriefing(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-medium disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${briefingLoading ? 'animate-spin' : ''}`} />
                <span>{briefingLoading ? 'Synthesizing...' : 'Regenerate Briefing'}</span>
              </button>
            </div>

            {briefingError && <p role="alert" className="text-xs text-red-700 dark:text-red-300">{briefingError} Use Regenerate Briefing to retry.</p>}
            {briefing && !staleDashboard ? (
              <div className="space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-lg bg-[#FFF8E7] dark:bg-[#2C1E17] p-4 space-y-1.5">
                    <p className="text-xs font-semibold text-[#C66A32] dark:text-[#D6A437]">
                      English Executive Summary
                    </p>
                    <p className="text-sm text-[#3B261C] dark:text-[#FFF8E7] leading-relaxed">
                      {briefing.summaryEnglish}
                    </p>
                  </div>
                  <div className="rounded-lg bg-[#FFF8E7] dark:bg-[#2C1E17] p-4 space-y-1.5">
                    <p className="text-xs font-semibold text-[#C66A32] dark:text-[#D6A437]">
                      தமிழ் தினசரி சுருக்கம்
                    </p>
                    <p lang="ta" className="text-sm text-[#3B261C] dark:text-[#FFF8E7] leading-relaxed">
                      {briefing.summaryTamil}
                    </p>
                  </div>
                </div>

                {/* Verified Observations vs AI Recommendations */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className="space-y-2.5">
                    <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                      Verified Business Observations
                    </h3>
                    <ul className="space-y-2 text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                      {briefing.verifiedObservations.map((obs, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <span>{obs}</span>
                        </li>
                      ))}
                    </ul>
                    {briefing.missingDataDisclosures.length > 0 && (
                      <div className="pt-2 border-t border-[#E8DEC8] dark:border-[#3E2B21] space-y-1">
                        <p className="text-[11px] font-semibold text-[#C66A32] dark:text-[#D6A437]">
                          Data Completeness Disclosures
                        </p>
                        {briefing.missingDataDisclosures.map((note, idx) => (
                          <p key={idx} className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                            • {note}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                      Recommended Next Actions (AI Guidance)
                    </h3>
                    <div className="space-y-2.5">
                      {briefing.priorityActions.map((act, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] p-3 space-y-1"
                        >
                          <p className="text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                            {act.titleEnglish}
                          </p>
                          <p lang="ta" className="text-xs text-[#C66A32] dark:text-[#D6A437]">
                            {act.titleTamil}
                          </p>
                          <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                            {act.rationale}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Posting Window Guidance */}
                <div className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/50 dark:bg-[#1C130E] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                      Suggested Posting Window (Asia/Kolkata):{' '}
                      <span className="text-[#C66A32] dark:text-[#D6A437]">
                        {briefing.postingTimeRecommendation.bestWindowIst}
                      </span>
                    </p>
                    <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-1">
                      {briefing.postingTimeRecommendation.rationaleEnglish}
                    </p>
                    <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
                      {briefing.postingTimeRecommendation.rationaleTamil}
                    </p>
                  </div>
                  <p className="text-[11px] font-mono text-[#6B5142] dark:text-[#D4C2AD] shrink-0">
                    {briefing.modelUsed} · {briefing.cached ? 'cached' : 'generated'} · {new Date(briefing.generatedAt).toLocaleString()}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                {briefingLoading ? 'Loading Tamil & English executive briefing…' : 'No briefing available yet.'}
              </p>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: ACTION CENTRE */}
      {subTab === 'action_centre' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
              Pending Review Approvals
            </h3>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
              {data.kpis.pendingReplyDrafts > 0
                ? `${data.kpis.pendingReplyDrafts} negative/manual review reply draft(s) require owner sign-off before posting.`
                : 'No pending review drafts right now.'}
            </p>
            <button
              type="button"
              onClick={() => onNavigateTarget('seo_geo', 'gbp')}
              className="px-4 py-2 min-h-[40px] rounded-lg bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-medium cursor-pointer"
            >
              Open GMB &amp; Reviews
            </button>
          </div>

          <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
              Encrypted Backup Checkpoint
            </h3>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
              {data.kpis.lastBackupAt
                ? `Latest verified AES-256-GCM backup: ${new Date(data.kpis.lastBackupAt).toLocaleString()}.`
                : 'No verified encrypted backup created yet.'}
            </p>
            <button
              type="button"
              onClick={() => onNavigateTarget('settings', 'backup_and_restore')}
              className="px-4 py-2 min-h-[40px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] text-xs font-medium cursor-pointer"
            >
              Manage Backups &amp; Restore
            </button>
          </div>

          <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
              Ecosystem Connections
            </h3>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
              Inspect signed HTTPS connectivity across Paanagam Intelligence, POS, Website, and SOP applications.
            </p>
            <button
              type="button"
              onClick={() => onNavigateTarget('automations', 'active_workflows')}
              className="px-4 py-2 min-h-[40px] rounded-lg bg-[#C66A32] text-white text-xs font-medium cursor-pointer"
            >
              Open Ecosystem Registry
            </button>
          </div>

          <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
              Firebase &amp; Security
            </h3>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
              Inspect independent Firebase backend status, Firestore reachability diagnostics, and security posture.
            </p>
            <button
              type="button"
              onClick={() => onNavigateTarget('settings', 'firebase_and_security')}
              className="px-4 py-2 min-h-[40px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] text-xs font-medium cursor-pointer"
            >
              Open Firebase &amp; Security
            </button>
          </div>
        </div>
      )}

      {/* SUB-TAB 4: IMPORTANT ALERTS */}
      {subTab === 'alerts' && (
        <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
              Important Operational Alerts
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTarget('automations', 'system_diagnostics')}
              className="text-xs font-medium text-[#C66A32] dark:text-[#D6A437] hover:underline cursor-pointer"
            >
              Open System Diagnostics →
            </button>
          </div>
          <div className="divide-y divide-[#E8DEC8] dark:divide-[#3E2B21]">
            {nonConnectedAlerts.map((s) => (
              <div key={s.provider} className="py-3 flex items-start justify-between gap-4">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437] shrink-0 mt-0.5" />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                        {s.label}
                      </p>
                      <ConnectionStatusBadge
                        canonicalState={s.canonicalState}
                        legacyState={s.state}
                      />
                    </div>
                    <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
                      {s.healthMessage}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (s.provider.startsWith('google_')) {
                      onNavigateTarget('seo_geo', 'google_services');
                    } else if (s.provider.startsWith('meta_')) {
                      onNavigateTarget('marketing', 'meta_connections');
                    } else if (s.provider === 'whatsapp_cloud_api') {
                      onNavigateTarget('whatsapp_communications', 'whatsapp_setup');
                    } else {
                      onNavigateTarget('automations', 'active_workflows');
                    }
                  }}
                  className="text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] underline shrink-0 cursor-pointer"
                >
                  Configure
                </button>
              </div>
            ))}
            {!serviceEvidenceAvailable && <p className="py-6 text-xs">No connection verification evidence available.</p>}
            {serviceEvidenceAvailable && nonConnectedAlerts.length === 0 && (
              <div className="py-6 flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="w-4 h-4" />
                <span>All monitored integrations are verified and connected.</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
