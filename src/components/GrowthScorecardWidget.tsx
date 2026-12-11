import {
  AlertCircle,
  ArrowUpRight,
  Globe,
  Minus,
  Search,
  Star,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export interface GrowthScorecardPillar {
  id: 'google_business' | 'reviews' | 'seo';
  label: string;
  available: boolean;
  score: number | null;
  weight: number;
  headlineMetric: string;
  detailText: string;
  unavailableReason: string | null;
  lastUpdatedAt: string | null;
  targetSection: string;
  targetSubTab: string;
  actionLabel: string;
}

export interface GrowthScorecardTrendPoint {
  date: string;
  label: string;
  score: number;
  gbpScore: number | null;
  reviewScore: number | null;
  seoScore: number | null;
}

export interface GrowthScorecardPayload {
  generatedAt: string;
  overallScore: number | null;
  band: 'excellent' | 'healthy' | 'needs_attention' | 'critical' | 'unavailable';
  availableModulesCount: number;
  totalModulesCount: 3;
  isPartial: boolean;
  trendDelta: number | null;
  trendDirection: 'up' | 'down' | 'flat' | 'unavailable';
  trendlineAvailable: boolean;
  trendline: GrowthScorecardTrendPoint[];
  pillars: GrowthScorecardPillar[];
}

interface GrowthScorecardWidgetProps {
  scorecard?: GrowthScorecardPayload | null;
  rangeLabel?: string;
  onNavigateTarget: (section: string, subTab?: string) => void;
}

const BAND_META: Record<
  GrowthScorecardPayload['band'],
  { label: string; ringClass: string; badgeClass: string }
> = {
  excellent: {
    label: 'Excellent Health',
    ringClass: 'text-emerald-600 dark:text-emerald-400',
    badgeClass:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
  },
  healthy: {
    label: 'Healthy Growth',
    ringClass: 'text-[#26966C] dark:text-emerald-400',
    badgeClass:
      'bg-emerald-50/80 text-emerald-800 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800',
  },
  needs_attention: {
    label: 'Needs Attention',
    ringClass: 'text-[#C66A32] dark:text-[#D6A437]',
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  },
  critical: {
    label: 'Action Required',
    ringClass: 'text-red-600 dark:text-red-400',
    badgeClass:
      'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800',
  },
  unavailable: {
    label: 'Data Unavailable',
    ringClass: 'text-[#B8A692] dark:text-[#5B473C]',
    badgeClass:
      'bg-[#FFF8E7] text-[#6B5142] border-[#E8DEC8] dark:bg-[#2C1E17] dark:text-[#D4C2AD] dark:border-[#3E2B21]',
  },
};

function PillarIcon({ id }: { id: GrowthScorecardPillar['id'] }) {
  if (id === 'google_business') {
    return <Globe className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437]" />;
  }
  if (id === 'reviews') {
    return <Star className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437]" />;
  }
  return <Search className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437]" />;
}

export function GrowthScorecardWidget({
  scorecard,
  rangeLabel = 'Last 30 Days',
  onNavigateTarget,
}: GrowthScorecardWidgetProps) {
  const band = scorecard?.band ?? 'unavailable';
  const meta = BAND_META[band];
  const score = typeof scorecard?.overallScore === 'number' ? scorecard.overallScore : null;
  const circumference = 2 * Math.PI * 44;
  const dashOffset =
    score !== null ? circumference - (Math.max(0, Math.min(100, score)) / 100) * circumference : circumference;

  const pillars: GrowthScorecardPillar[] =
    scorecard?.pillars && scorecard.pillars.length > 0
      ? scorecard.pillars
      : [
          {
            id: 'google_business',
            label: 'Google Business',
            available: false,
            score: null,
            weight: 0.35,
            headlineMetric: 'Data unavailable',
            detailText: 'Connect Google Business Profile to score local listing health.',
            unavailableReason: 'Google Business Profile data unavailable',
            lastUpdatedAt: null,
            targetSection: 'seo_geo',
            targetSubTab: 'gbp',
            actionLabel: 'GBP Analytics',
          },
          {
            id: 'reviews',
            label: 'Reviews & Sentiment',
            available: false,
            score: null,
            weight: 0.35,
            headlineMetric: 'Data unavailable',
            detailText: 'Sync guest reviews to calculate rating and sentiment health.',
            unavailableReason: 'Review data unavailable',
            lastUpdatedAt: null,
            targetSection: 'reviews',
            targetSubTab: 'overview',
            actionLabel: 'Review Analytics',
          },
          {
            id: 'seo',
            label: 'SEO & Digital Growth',
            available: false,
            score: null,
            weight: 0.3,
            headlineMetric: 'Data unavailable',
            detailText: 'Run a Website SEO/GEO audit to measure technical search readiness.',
            unavailableReason: 'SEO audit data unavailable',
            lastUpdatedAt: null,
            targetSection: 'seo_geo',
            targetSubTab: 'digital_growth',
            actionLabel: 'SEO Analytics',
          },
        ];

  return (
    <section
      aria-label="Growth Scorecard"
      className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
            Growth Scorecard
          </h2>
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
            Unified digital health across Google Business, Reviews, and SEO ({rangeLabel})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-medium ${meta.badgeClass}`}
          >
            {meta.label}
          </span>
          <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-[#FFF8E7] dark:bg-[#2C1E17] border border-[#E8DEC8] dark:border-[#3E2B21] text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
            {scorecard
              ? `${scorecard.availableModulesCount}/${scorecard.totalModulesCount} modules active`
              : '0/3 modules active'}
          </span>
        </div>
      </div>

      {/* Main Row: Health Score Gauge + Visual Trendline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Unified Health Score */}
        <div className="lg:col-span-4 rounded-xl bg-[#FFFBF2] dark:bg-[#1B120E] border border-[#E8DEC8] dark:border-[#3E2B21] p-4 flex flex-col items-center justify-center text-center space-y-3">
          <div className="relative w-28 h-28 flex items-center justify-center">
            <svg className="w-28 h-28 -rotate-90" viewBox="0 0 104 104" aria-hidden="true">
              <circle
                cx="52"
                cy="52"
                r="44"
                stroke="currentColor"
                strokeWidth="9"
                className="text-[#E8DEC8] dark:text-[#3E2B21] fill-none"
              />
              <circle
                cx="52"
                cy="52"
                r="44"
                stroke="currentColor"
                strokeWidth="9"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                strokeLinecap="round"
                className={`${meta.ringClass} fill-none transition-all duration-700 ease-out`}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center tabular-nums">
              <span className="font-display text-3xl font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                {score !== null ? score : '—'}
              </span>
              <span className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                {score !== null ? 'out of 100' : 'Unavailable'}
              </span>
            </div>
          </div>

          <div className="space-y-1">
            {scorecard?.trendDirection === 'up' && scorecard.trendDelta !== null && (
              <p className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                <TrendingUp className="w-3.5 h-3.5" />
                <span>+{scorecard.trendDelta} pts vs period start</span>
              </p>
            )}
            {scorecard?.trendDirection === 'down' && scorecard.trendDelta !== null && (
              <p className="inline-flex items-center gap-1 text-xs font-semibold text-[#C66A32] dark:text-amber-400 tabular-nums">
                <TrendingDown className="w-3.5 h-3.5" />
                <span>{scorecard.trendDelta} pts vs period start</span>
              </p>
            )}
            {scorecard?.trendDirection === 'flat' && (
              <p className="inline-flex items-center gap-1 text-xs font-medium text-[#6B5142] dark:text-[#D4C2AD]">
                <Minus className="w-3.5 h-3.5" />
                <span>Steady across period</span>
              </p>
            )}
            {(!scorecard || scorecard.trendDirection === 'unavailable') && (
              <p className="text-xs text-[#8E7463] dark:text-[#A89080]">
                Trend delta unavailable until 2+ dated snapshots exist
              </p>
            )}
            {scorecard?.isPartial && (
              <p className="text-[11px] text-[#8E7463] dark:text-[#A89080]">
                Weighted from {scorecard.availableModulesCount} reporting module
                {scorecard.availableModulesCount === 1 ? '' : 's'}; connect remaining modules for complete scoring.
              </p>
            )}
          </div>
        </div>

        {/* Visual Trendline */}
        <div className="lg:col-span-8 rounded-xl bg-[#FFFBF2] dark:bg-[#1B120E] border border-[#E8DEC8] dark:border-[#3E2B21] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
              Health Score Trendline
            </span>
            <span className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
              Verified GBP · Reviews · SEO signals
            </span>
          </div>

          {scorecard?.trendlineAvailable && scorecard.trendline.length >= 2 ? (
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={scorecard.trendline} margin={{ top: 6, right: 8, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="growthScorecardGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#C66A32" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#C66A32" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E8DEC8" opacity={0.5} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#6B5142' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fontSize: 11, fill: '#6B5142' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#221712',
                      borderColor: '#3E2B21',
                      borderRadius: '10px',
                      color: '#FFF8E7',
                      fontSize: '12px',
                    }}
                    formatter={(value: any, name: any) => {
                      const labelMap: Record<string, string> = {
                        score: 'Composite Health',
                        gbpScore: 'Google Business',
                        reviewScore: 'Reviews',
                        seoScore: 'SEO',
                      };
                      return [`${value}/100`, labelMap[String(name)] || String(name)];
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="score"
                    stroke="#C66A32"
                    strokeWidth={2.5}
                    fill="url(#growthScorecardGrad)"
                    dot={{ r: 3, fill: '#3B261C', stroke: '#FFF8E7', strokeWidth: 1.5 }}
                    activeDot={{ r: 5, fill: '#D6A437' }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-44 rounded-lg border border-dashed border-[#E8DEC8] dark:border-[#3E2B21] flex flex-col items-center justify-center text-center px-4 gap-2">
              <AlertCircle className="w-5 h-5 text-[#8E7463] dark:text-[#A89080]" />
              <p className="text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7]">
                Trendline data unavailable
              </p>
              <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD] max-w-md">
                Sync Google Business reviews or run at least two Website SEO audits on separate days to plot your real growth trajectory.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* 3 Module Pillar Breakdown Cards with Deep Analytics Links */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {pillars.map((pillar) => (
          <div
            key={pillar.id}
            className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2]/70 dark:bg-[#1B120E] p-4 flex flex-col justify-between gap-3"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                  <PillarIcon id={pillar.id} />
                  <span>{pillar.label}</span>
                </span>
                {pillar.available && pillar.score !== null ? (
                  <span className="font-display text-base font-bold text-[#3B261C] dark:text-[#FFF8E7] tabular-nums">
                    {pillar.score}
                    <span className="text-[11px] font-normal text-[#8E7463]">/100</span>
                  </span>
                ) : (
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[#F3E8D3] dark:bg-[#2C1E17] text-[#6B5142] dark:text-[#D4C2AD]">
                    Data unavailable
                  </span>
                )}
              </div>

              <div className="h-1.5 w-full rounded-full bg-[#E8DEC8] dark:bg-[#3E2B21] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    pillar.available && pillar.score !== null
                      ? pillar.score >= 70
                        ? 'bg-emerald-600 dark:bg-emerald-400'
                        : pillar.score >= 45
                          ? 'bg-[#C66A32] dark:bg-[#D6A437]'
                          : 'bg-red-600 dark:bg-red-400'
                      : 'bg-transparent'
                  }`}
                  style={{
                    width:
                      pillar.available && pillar.score !== null
                        ? `${Math.max(4, Math.min(100, pillar.score))}%`
                        : '0%',
                  }}
                />
              </div>

              <p className="text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7]">
                {pillar.headlineMetric}
              </p>
              <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD] leading-relaxed">
                {pillar.available ? pillar.detailText : pillar.unavailableReason || pillar.detailText}
              </p>
            </div>

            <div className="pt-2 border-t border-[#E8DEC8]/70 dark:border-[#3E2B21]/70 flex items-center justify-between gap-2">
              <span className="text-[10px] text-[#8E7463] dark:text-[#A89080] tabular-nums">
                Weight {Math.round(pillar.weight * 100)}%
              </span>
              <button
                type="button"
                onClick={() => onNavigateTarget(pillar.targetSection, pillar.targetSubTab)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#C66A32] dark:text-[#D6A437] hover:underline cursor-pointer"
              >
                <span>{pillar.actionLabel}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
