import { useCallback, useEffect, useState } from 'react';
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

  const loadDashboard = useCallback(async () => {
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
          headers: driveToken ? { 'X-Google-Drive-Token': driveToken } : undefined,
        }
      );
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Unable to load dashboard telemetry.');
    } finally {
      setLoading(false);
    }
  }, [restaurantId, range, customFrom, customTo]);

  const loadDailyBriefing = useCallback(
    async (bypassCache = false) => {
      setBriefingLoading(true);
      try {
        const res = await apiRequest<{ briefing: DailyBriefingData }>(
          `/api/v1/restaurants/${restaurantId}/master/ai/daily-briefing`,
          {
            method: 'POST',
            body: JSON.stringify({
              bypassCache,
              rangeLabel: data?.range.label || 'Last 30 Days',
            }),
          }
        );
        setBriefing(res.briefing);
      } catch (err: any) {
        setError(err?.message || 'Unable to generate Paanagam AI Daily Briefing.');
      } finally {
        setBriefingLoading(false);
      }
    },
    [restaurantId, data?.range.label]
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (subTab === 'daily_briefing' && !briefing && !briefingLoading) {
      void loadDailyBriefing(false);
    }
  }, [subTab, briefing, briefingLoading, loadDailyBriefing]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-36 rounded-xl bg-[#FFF8E7] dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-24 rounded-xl bg-[#FFF8E7] dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-5 text-sm text-red-800 dark:text-red-200 flex items-center justify-between gap-4">
        <span>{error}</span>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          className="px-3 py-2 rounded-lg bg-[#3B261C] text-[#FFF8E7] text-xs font-medium cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const totalSentimentCount = data.sentimentBreakdown.reduce((acc, s) => acc + s.value, 0);
  const pos = data.posPerformance;
  const fbService = data.services.find((s) => s.provider === 'meta_facebook');
  const igService = data.services.find((s) => s.provider === 'meta_instagram');
  const waService = data.services.find((s) => s.provider === 'whatsapp_cloud_api');
  const nonConnectedAlerts = data.services.filter((s) => s.state !== 'CONNECTED');

  return (
    <div className="space-y-6">
      {/* Top Toolbar: Date Filter + Opening Countdown + Refresh */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {DATE_RANGES.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setRange(opt.id)}
              className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                range === opt.id
                  ? 'bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C]'
                  : 'bg-white dark:bg-[#221712] text-[#6B5142] dark:text-[#D4C2AD] border border-[#E8DEC8] dark:border-[#3E2B21] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17]'
              }`}
            >
              {opt.label}
            </button>
          ))}
          {range === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="px-2 py-1.5 text-xs rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] text-[#3B261C] dark:text-[#FFF8E7]"
              />
              <span className="text-xs text-[#6B5142]">to</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="px-2 py-1.5 text-xs rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] text-[#3B261C] dark:text-[#FFF8E7]"
              />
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
            Refreshed {new Date(data.freshness.dashboardComputedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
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

      {/* SUB-TAB 1: BUSINESS SUMMARY (Executive Scorecard + 6 Ordered Sections) */}
      {subTab === 'overview' && (
        <>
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
                  <span>1. Actual POS Business Performance ({data.range.label})</span>
                </h2>
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
                  Live in-memory POS telemetry only — zero duplicate business records stored in Intelligence.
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
              <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 text-xs tabular-nums">
                <div className="rounded-lg bg-[#FFF8E7]/70 dark:bg-[#2C1E17] p-3">
                  <p className="text-[#6B5142] dark:text-[#D4C2AD]">Sales</p>
                  <p className="mt-1 font-display text-lg font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                    {formatInrOrUnavailable(pos.todaySalesInr)}
                  </p>
                </div>
                <div className="rounded-lg bg-[#FFF8E7]/70 dark:bg-[#2C1E17] p-3">
                  <p className="text-[#6B5142] dark:text-[#D4C2AD]">Net Profit</p>
                  <p className="mt-1 font-display text-lg font-bold text-emerald-700 dark:text-emerald-400">
                    {formatInrOrUnavailable(pos.todayProfitInr)}
                  </p>
                </div>
                <div className="rounded-lg bg-[#FFF8E7]/70 dark:bg-[#2C1E17] p-3">
                  <p className="text-[#6B5142] dark:text-[#D4C2AD]">Expenses</p>
                  <p className="mt-1 font-display text-lg font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                    {formatInrOrUnavailable(pos.todayExpensesInr)}
                  </p>
                </div>
                <div className="rounded-lg bg-[#FFF8E7]/70 dark:bg-[#2C1E17] p-3">
                  <p className="text-[#6B5142] dark:text-[#D4C2AD]">Orders / Avg Bill</p>
                  <p className="mt-1 font-display text-lg font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                    {pos.ordersCount ?? '—'} · {formatInrOrUnavailable(pos.averageBillInr)}
                  </p>
                </div>
                <div className="rounded-lg bg-[#FFF8E7]/70 dark:bg-[#2C1E17] p-3">
                  <p className="text-[#6B5142] dark:text-[#D4C2AD]">Food Cost</p>
                  <p className="mt-1 font-display text-lg font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                    {pos.foodCostPct !== null ? `${pos.foodCostPct.toFixed(1)}%` : '—'}
                  </p>
                </div>
                <div className="rounded-lg bg-[#FFF8E7]/70 dark:bg-[#2C1E17] p-3">
                  <p className="text-[#6B5142] dark:text-[#D4C2AD]">Wastage</p>
                  <p className="mt-1 font-display text-lg font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                    {formatInrOrUnavailable(pos.wastageInr)}
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#1C130E] px-4 py-3.5 text-xs text-[#6B5142] dark:text-[#D4C2AD] flex flex-wrap items-center justify-between gap-2">
                <span>
                  No live POS sales/expense/wastage summary pushed yet for this window. Metrics populate automatically as soon as POS commits signed updates.
                </span>
                <span className="font-mono text-[11px] text-[#8E7463]">
                  POS Last Sync: {data.freshness.posLastSyncAt ? new Date(data.freshness.posLastSyncAt).toLocaleString() : 'Not yet received'}
                </span>
              </div>
            )}

            {/* Daily Revenue vs Target Circular Progress Widget */}
            <div className="pt-4 border-t border-[#E8DEC8] dark:border-[#3E2B21] flex flex-col md:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-4 w-full md:w-auto">
                <div className="relative w-20 h-20 flex items-center justify-center shrink-0">
                  <svg className="w-20 h-20 transform -rotate-90" viewBox="0 0 80 80">
                    <circle
                      cx="40"
                      cy="40"
                      r="32"
                      stroke="currentColor"
                      strokeWidth="7"
                      className="text-[#E8DEC8] dark:text-[#3E2B21] fill-none"
                    />
                    <circle
                      cx="40"
                      cy="40"
                      r="32"
                      stroke="currentColor"
                      strokeWidth="7"
                      strokeDasharray="201.06"
                      strokeDashoffset={201.06 - (Math.min(100, Math.max(0, (pos?.todaySalesInr || 0) / (pos?.dailyTargetInr || 25000))) * 201.06)}
                      strokeLinecap="round"
                      className="text-[#C66A32] dark:text-[#D6A437] fill-none transition-all duration-700 ease-out"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center tabular-nums">
                    <span className="font-display text-xs font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                      {Math.round((((pos?.todaySalesInr || 0) / (pos?.dailyTargetInr || 25000)) * 100))}%
                    </span>
                    <span className="text-[10px] text-[#6B5142] dark:text-[#D4C2AD]">Target</span>
                  </div>
                </div>
                <div>
                  <h3 className="font-display text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                    Daily Revenue vs. Target Tracking
                  </h3>
                  <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5 tabular-nums">
                    Actual: <strong className="text-[#3B261C] dark:text-[#FFF8E7]">{formatInrOrUnavailable(pos?.todaySalesInr ?? 0)}</strong> · Target: <strong className="text-[#3B261C] dark:text-[#FFF8E7]">{formatInrOrUnavailable(pos?.dailyTargetInr || 25000)}</strong>
                  </p>
                  <p className="text-[11px] text-[#8E7463] dark:text-[#A89080] mt-1">
                    {(pos?.todaySalesInr || 0) >= (pos?.dailyTargetInr || 25000)
                      ? 'Daily revenue target achieved successfully.'
                      : `₹${(((pos?.dailyTargetInr || 25000) - (pos?.todaySalesInr || 0))).toLocaleString('en-IN')} remaining to hit daily target.`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigateTarget('sales_intelligence', 'sales_analytics')}
                  className="px-3.5 py-2 rounded-lg bg-[#3B261C] hover:bg-[#4F3528] dark:bg-[#D6A437] dark:hover:bg-[#C6922B] text-[#FFF8E7] dark:text-[#17100C] text-xs font-medium transition-colors cursor-pointer"
                >
                  View Sales Analytics
                </button>
              </div>
            </div>
          </section>

          {/* 7-Day Predictive Demand Forecast (Recharts ComposedChart) */}
          <DemandForecastChart
            workspace={workspace}
            salesSummaries={data.posSalesSummaries}
            onNavigateTarget={onNavigateTarget}
            sectionHeading="7-Day Predictive Demand Forecast"
          />

          {/* 2. Google Business Profile Performance */}
          <section className="space-y-4">
            <PlaceCard
              data={data.placeCard}
              onViewReviews={() => onNavigateTarget('seo_geo', 'gbp')}
              onAnalyseCompetitors={() => onNavigateTarget('competitor_intelligence', 'competitor_radar')}
              onGenerateGrowthRecommendations={() => onNavigateTarget('executive_dashboard', 'data_intelligence')}
              onEditProfile={() => onNavigateTarget('settings', 'business_profile')}
            />

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                    2. Review Sentiment Split
                  </h3>
                  <span className="text-xs font-mono tabular-nums text-[#6B5142] dark:text-[#D4C2AD]">
                    {data.kpis.reviewsInRange} in range
                  </span>
                </div>
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mb-4">
                  {data.kpis.pendingReplyDrafts} draft(s) awaiting approval · {data.kpis.totalReviews} total synced
                </p>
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
              </div>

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
                <div className="h-52 w-full">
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
                  onClick={() => onNavigateTarget('settings', 'whatsapp_inbox')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#C66A32] dark:text-[#D6A437] hover:underline cursor-pointer"
                >
                  <span>Open WhatsApp Inbox</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.dailyTrendSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E8DEC8" opacity={0.45} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(v) => String(v).slice(5)} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="reviews" name="Reviews" stroke="#C66A32" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="campaigns" name="Campaigns" stroke="#D6A437" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="whatsapp" name="WhatsApp" stroke="#3B261C" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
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
                  onClick={() => onNavigateTarget('executive_dashboard', 'data_intelligence')}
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
              {nonConnectedAlerts.length === 0 ? (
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
                disabled={briefingLoading}
                onClick={() => void loadDailyBriefing(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-medium disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${briefingLoading ? 'animate-spin' : ''}`} />
                <span>{briefingLoading ? 'Synthesizing...' : 'Regenerate Briefing'}</span>
              </button>
            </div>

            {briefing ? (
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
                    <p className="text-sm text-[#3B261C] dark:text-[#FFF8E7] leading-relaxed">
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
                          <p className="text-xs text-[#C66A32] dark:text-[#D6A437]">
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
                      Optimal Posting Window (Asia/Kolkata):{' '}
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
                    {briefing.modelUsed} {briefing.cached ? '· cached' : '· live'}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                Loading grounded Tamil &amp; English executive briefing...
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
                      onNavigateTarget('settings', 'google_services');
                    } else if (s.provider.startsWith('meta_')) {
                      onNavigateTarget('settings', 'meta_connections');
                    } else if (s.provider === 'whatsapp_cloud_api') {
                      onNavigateTarget('settings', 'whatsapp_setup');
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
            {nonConnectedAlerts.length === 0 && (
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
