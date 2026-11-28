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
import { apiRequest } from '../../lib/api';
import { getGoogleDriveAccessToken } from '../../lib/firebase';
import { PlaceCard, type PlaceCardData } from '../PlaceCard';
import { ApplicationHealthSummary } from '../ApplicationHealthSummary';

export type DashboardSubTab = 'overview' | 'daily_briefing' | 'action_centre' | 'alerts';

interface MasterDashboardPayload {
  generatedAt: string;
  range: { rangeKey: string; label: string; days: number };
  openingCountdownDays: number | null;
  placeCard: PlaceCardData;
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
  services: Array<{
    provider: string;
    label: string;
    state: string;
    healthMessage: string;
  }>;
  freshness: {
    dashboardComputedAt: string;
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

export function MasterDashboardModule({
  restaurantId,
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
        setError(err?.message || 'Unable to generate Gemini AI Daily Briefing.');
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
            Synced {new Date(data.freshness.dashboardComputedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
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

      {/* SUB-TAB 1: BUSINESS OVERVIEW */}
      {subTab === 'overview' && (
        <>
          <PlaceCard
            data={data.placeCard}
            onViewReviews={() => onNavigateTarget('customers', 'reviews')}
            onAnalyseCompetitors={() => onNavigateTarget('local_growth', 'competitors')}
            onGenerateGrowthRecommendations={() => onNavigateTarget('local_growth', 'recommendations')}
            onEditProfile={() => onNavigateTarget('settings', 'profile')}
          />

          <ApplicationHealthSummary
            restaurantId={restaurantId}
            onNavigateProjectConnections={() => onNavigateTarget('settings', 'project_connections')}
          />

          {/* Clickable Verified KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => onNavigateTarget('customers', 'reviews')}
              className="text-left rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4 hover:border-[#D6A437] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                <span>Customer Reviews ({data.range.label})</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
              <p className="mt-2 font-display text-2xl font-bold text-[#3B261C] dark:text-[#FFF8E7] tabular-nums">
                {data.kpis.reviewsInRange}
              </p>
              <p className="mt-1 text-xs text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
                {data.kpis.pendingReplyDrafts} draft(s) awaiting approval · {data.kpis.totalReviews} total
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTarget('marketing', 'campaigns')}
              className="text-left rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4 hover:border-[#D6A437] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                <span>Campaigns &amp; Publishing</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
              <p className="mt-2 font-display text-2xl font-bold text-[#3B261C] dark:text-[#FFF8E7] tabular-nums">
                {data.kpis.publishedCampaigns}
              </p>
              <p className="mt-1 text-xs text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
                {data.kpis.scheduledPosts} scheduled in Asia/Kolkata · {data.kpis.menuItemsCount} menu SKUs
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTarget('customers', 'whatsapp')}
              className="text-left rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4 hover:border-[#D6A437] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                <span>WhatsApp Conversations</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
              <p className="mt-2 font-display text-2xl font-bold text-[#3B261C] dark:text-[#FFF8E7] tabular-nums">
                {data.kpis.whatsappConversations}
              </p>
              <p className="mt-1 text-xs text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
                {data.kpis.unreadWhatsapp} awaiting response
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTarget('settings', 'backups')}
              className="text-left rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4 hover:border-[#D6A437] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                <span>Connected &amp; Protected</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
              <p className="mt-2 font-display text-2xl font-bold text-[#3B261C] dark:text-[#FFF8E7] tabular-nums">
                {data.kpis.connectedServicesCount}/{data.kpis.totalServicesCount}
              </p>
              <p className="mt-1 text-xs text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
                {data.kpis.verifiedBackupsCount} verified AES-256-GCM backup(s)
              </p>
            </button>
          </div>

          {/* Interactive Charts Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                    Verified Daily Activity Trend
                  </h3>
                  <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                    Reviews, published campaigns, and WhatsApp activity ({data.range.label})
                  </p>
                </div>
              </div>
              <div className="h-64 w-full">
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
            </div>

            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5">
              <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                Review Sentiment Split
              </h3>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mb-4">
                Grounded strictly in synced ratings
              </p>
              {totalSentimentCount === 0 ? (
                <div className="h-56 flex items-center justify-center text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                  Not Available — No rated reviews in selected window
                </div>
              ) : (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={data.sentimentBreakdown}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={48}
                        outerRadius={76}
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
          </div>

          {/* Channel Comparison Chart */}
          <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5">
            <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
              Platform Activity Comparison
            </h3>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mb-4">
              Verified records across connected channels (disconnected channels display actual 0 synced items)
            </p>
            <div className="h-56 w-full">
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
                  Powered by built-in server-side Gemini · Separates verified telemetry from AI recommendations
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
              onClick={() => onNavigateTarget('customers', 'reviews')}
              className="px-4 py-2 min-h-[40px] rounded-lg bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-medium cursor-pointer"
            >
              Open Review Responder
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
              onClick={() => onNavigateTarget('settings', 'backups')}
              className="px-4 py-2 min-h-[40px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] text-xs font-medium cursor-pointer"
            >
              Manage Backups &amp; Restore
            </button>
          </div>

          <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
              Project Connections (Integration Centre)
            </h3>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
              Manage distributed handshakes, read-only data sync, SOP recipe imports, recipe images, and WhatsApp gateway routing for Paanagam AI POS, SOP, Website, and Campaign.
            </p>
            <button
              type="button"
              onClick={() => onNavigateTarget('settings', 'project_connections')}
              className="px-4 py-2 min-h-[40px] rounded-lg bg-[#C66A32] text-white text-xs font-medium cursor-pointer"
            >
              Open Project Connections
            </button>
          </div>

          <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
              Independent Firebase Configuration
            </h3>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
              Inspect independent Firebase backend status, run connection diagnostics, or validate web configuration JSON.
            </p>
            <button
              type="button"
              onClick={() => onNavigateTarget('settings', 'firebase_config')}
              className="px-4 py-2 min-h-[40px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] text-xs font-medium cursor-pointer"
            >
              Open Firebase Configuration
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
              onClick={() => onNavigateTarget('settings', 'health')}
              className="text-xs font-medium text-[#C66A32] dark:text-[#D6A437] hover:underline cursor-pointer"
            >
              Open System Health →
            </button>
          </div>
          <div className="divide-y divide-[#E8DEC8] dark:divide-[#3E2B21]">
            {data.services
              .filter((s) => s.state !== 'CONNECTED')
              .map((s) => (
                <div key={s.provider} className="py-3 flex items-start justify-between gap-4">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                        {s.label} — {s.state}
                      </p>
                      <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
                        {s.healthMessage}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTarget('settings', 'connections')}
                    className="text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] underline shrink-0 cursor-pointer"
                  >
                    Configure
                  </button>
                </div>
              ))}
            {data.services.every((s) => s.state === 'CONNECTED') && (
              <div className="py-6 flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="w-4 h-4" />
                <span>All monitored integrations are connected and healthy.</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
