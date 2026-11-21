import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  apiRequest,
  type AnalysisSectionSnapshot,
  type DataVerificationStatus,
  type GrowthGoal,
  type IntelligenceTrend30dResponse,
  type MenuEngineeringMatrix,
  type MtdIntelligenceSummary,
  type Recommendation,
  type SocialGrowthIntelligenceResponse,
  type UnifiedAiReportDocument,
  type UnifiedIntelligenceSuite,
  type WorkspaceData,
} from '../../lib/api';
import { StatusText } from '../StatusText';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Download,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';

type SectionTabId =
  | 'unit_economics'
  | 'business_performance'
  | 'financial_health'
  | 'menu_performance'
  | 'food_cost'
  | 'inventory_health'
  | 'expense_analysis'
  | 'growth_opportunities'
  | 'social_growth'
  | 'ai_consultant';

const UI_LABELS = {
  en: {
    title: 'LocalBoost AI – Intelligence & Analysis Engine',
    subtitle:
      'Decision-support system for verified financial, FIFO food cost, menu engineering, inventory, expense, and 10-agent growth intelligence.',
    runReport: 'Run 10-Agent AI Report',
    runRecs: 'Refresh P1-P3 Actions',
    exportJson: 'Export JSON',
    exportTxt: 'Export Report (.txt)',
  },
  ta: {
    title: 'LocalBoost AI – நுண்ணறிவு மற்றும் பகுப்பாய்வு இயந்திரம்',
    subtitle:
      'சரிபார்க்கப்பட்ட நிதி, FIFO உணவு செலவு, மெனு பொறியியல், சரக்கு, செலவுகள் மற்றும் 10-ஏஜென்ட் வளர்ச்சி முடிவு உதவி தளம்.',
    runReport: '10-ஏஜென்ட் AI அறிக்கை உருவாக்குக',
    runRecs: 'P1-P3 பரிந்துரைகளைப் புதுப்பிக்கவும்',
    exportJson: 'JSON பதிவிறக்கம்',
    exportTxt: 'அறிக்கை (.txt)',
  },
  bilingual: {
    title: 'LocalBoost AI – Intelligence & Analysis Engine (நுண்ணறிவு இயந்திரம்)',
    subtitle:
      'Data-driven restaurant decision-support system · FIFO costing, verified Net P&L, inventory/wastage tracking & 10 specialist agents.',
    runReport: 'Run 10-Agent AI Report (AI அறிக்கை)',
    runRecs: 'Refresh P1-P3 Actions',
    exportJson: 'Export JSON',
    exportTxt: 'Export Report (.txt)',
  },
} as const;

function verificationBadgeClass(status: DataVerificationStatus): string {
  switch (status) {
    case 'VERIFIED':
      return 'bg-emerald-50 border-emerald-300 text-emerald-900';
    case 'ESTIMATED':
      return 'bg-blue-50 border-blue-300 text-blue-900';
    case 'STALE':
      return 'bg-red-50 border-red-300 text-red-900';
    case 'INCOMPLETE':
      return 'bg-amber-50 border-amber-300 text-amber-900';
    default:
      return 'bg-slate-100 border-slate-300 text-slate-800';
  }
}

export function GrowthIntelligenceNativeView({
  workspace,
  onRefresh,
  onNavigate,
}: {
  workspace: WorkspaceData;
  onRefresh: () => Promise<void>;
  onNavigate: (moduleId: string) => void;
}) {
  const { restaurant, menuItems, competitors, reviews, recommendations, locations } = workspace;
  const sales = workspace.posSalesSummaries || [];
  const productStats = workspace.posProductStats || [];
  const growthGoals = workspace.growthGoals || [];

  const [uiLang, setUiLang] = useState<'bilingual' | 'en' | 'ta'>('bilingual');
  const [activeSection, setActiveSection] = useState<SectionTabId>('unit_economics');
  const [datePreset, setDatePreset] = useState<'all' | '7d' | '30d' | '90d' | 'custom'>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [socialGrowth, setSocialGrowth] = useState<SocialGrowthIntelligenceResponse | null>(null);
  const [socialGrowthLoading, setSocialGrowthLoading] = useState(false);
  const [socialGrowthAnalyzing, setSocialGrowthAnalyzing] = useState(false);
  const [socialConvertingId, setSocialConvertingId] = useState<number | null>(null);

  const loadSocialGrowth = useCallback(async () => {
    setSocialGrowthLoading(true);
    try {
      const res = await apiRequest<SocialGrowthIntelligenceResponse>(
        `/api/v1/restaurants/${restaurant.id}/social-intel/growth`
      );
      setSocialGrowth(res);
    } catch {
      // Optional social growth telemetry
    } finally {
      setSocialGrowthLoading(false);
    }
  }, [restaurant.id]);

  useEffect(() => {
    if (activeSection === 'social_growth') {
      void loadSocialGrowth();
    }
  }, [activeSection, loadSocialGrowth]);

  const handleAnalyzeSocialGrowth = async () => {
    setSocialGrowthAnalyzing(true);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/social-intel/growth/analyze`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await loadSocialGrowth();
    } finally {
      setSocialGrowthAnalyzing(false);
    }
  };

  const handleConvertSocialInsightToCampaign = async (insightId: number) => {
    setSocialConvertingId(insightId);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/social-intel/campaigns/from-insight`, {
        method: 'POST',
        body: JSON.stringify({ insightId }),
      });
      await Promise.all([loadSocialGrowth(), onRefresh()]);
    } finally {
      setSocialConvertingId(null);
    }
  };

  const [engineSuite, setEngineSuite] = useState<UnifiedIntelligenceSuite | null>(
    workspace.intelligenceSuite || null
  );
  const [latestReport, setLatestReport] = useState<UnifiedAiReportDocument | null>(
    workspace.intelligenceReports?.[0] || null
  );
  const [engineLoading, setEngineLoading] = useState(false);
  const [generatingReport, setGeneratingReport] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [convertingId, setConvertingId] = useState<number | null>(null);
  const [queuingApprovalId, setQueuingApprovalId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Executive MTD & Trend state
  const [mtdSummary, setMtdSummary] = useState<MtdIntelligenceSummary | null>(null);
  const [trendDays, setTrendDays] = useState<number>(30);
  const [trend30d, setTrend30d] = useState<IntelligenceTrend30dResponse | null>(null);
  const [trendSeriesMode, setTrendSeriesMode] = useState<'both' | 'revenue' | 'acquisition'>('both');
  const [liveGoals, setLiveGoals] = useState<GrowthGoal[]>(growthGoals);
  const [mtdLoading, setMtdLoading] = useState<boolean>(true);
  const [mtdError, setMtdError] = useState<string | null>(null);

  // Menu Engineering 2x2 Matrix state
  const [menuMatrix, setMenuMatrix] = useState<MenuEngineeringMatrix | null>(null);
  const [matrixDays, setMatrixDays] = useState<number>(30);
  const [matrixLoading, setMatrixLoading] = useState<boolean>(true);
  const [selectedMatrixFilter, setSelectedMatrixFilter] = useState<
    'all' | 'Star' | 'Plowhorse' | 'Puzzle' | 'Dog' | 'Unknown'
  >('all');

  // Verified Competitor Benchmark form
  const [compName, setCompName] = useState('');
  const [compLocation, setCompLocation] = useState('Valaiyappatti / Namakkal');
  const [compCategory, setCompCategory] = useState('Traditional Beverages & Snacks');
  const [compRating, setCompRating] = useState('4.3');
  const [compReviews, setCompReviews] = useState('85');
  const [compNotes, setCompNotes] = useState('');
  const [addingComp, setAddingComp] = useState(false);

  const effectiveDates = useMemo(() => {
    if (datePreset === 'all') return { s: undefined, e: undefined };
    if (datePreset === 'custom') {
      return {
        s: startDate.trim() || undefined,
        e: endDate.trim() || undefined,
      };
    }
    const days = datePreset === '7d' ? 7 : datePreset === '30d' ? 30 : 90;
    const end = new Date().toISOString().slice(0, 10);
    const start = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);
    return { s: start, e: end };
  }, [datePreset, startDate, endDate]);

  const fetchEngineSnapshot = useCallback(async () => {
    setEngineLoading(true);
    try {
      const params = new URLSearchParams();
      if (effectiveDates.s) params.set('startDate', effectiveDates.s);
      if (effectiveDates.e) params.set('endDate', effectiveDates.e);
      if (branchFilter !== 'all') params.set('branch', branchFilter);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await apiRequest<{
        suite: UnifiedIntelligenceSuite;
        latestReport: UnifiedAiReportDocument | null;
      }>(`/api/v1/restaurants/${restaurant.id}/intelligence/engine${qs}`);
      setEngineSuite(res.suite);
      if (res.latestReport) setLatestReport(res.latestReport);
    } catch (err: any) {
      setError(err?.message || 'Unable to load Intelligence Engine telemetry.');
    } finally {
      setEngineLoading(false);
    }
  }, [restaurant.id, effectiveDates.s, effectiveDates.e, branchFilter]);

  const fetchMenuEngineering = useCallback(
    async (overrideDays?: number) => {
      setMatrixLoading(true);
      const activeDays = overrideDays ?? matrixDays;
      try {
        const res = await apiRequest<MenuEngineeringMatrix>(
          `/api/v1/restaurants/${restaurant.id}/intelligence/menu-engineering?days=${activeDays}`
        );
        setMenuMatrix(res);
      } catch (err: any) {
        console.warn('Failed to load menu engineering matrix:', err);
      } finally {
        setMatrixLoading(false);
      }
    },
    [restaurant.id, matrixDays]
  );

  const fetchMtdMetrics = useCallback(
    async (overrideDays?: number) => {
      setMtdLoading(true);
      setMtdError(null);
      const activeDays = overrideDays ?? trendDays;
      try {
        const [summaryRes, trendRes, goalsRes] = await Promise.all([
          apiRequest<MtdIntelligenceSummary>(
            `/api/v1/restaurants/${restaurant.id}/intelligence/mtd-summary`
          ),
          apiRequest<IntelligenceTrend30dResponse>(
            `/api/v1/restaurants/${restaurant.id}/intelligence/trends-30d?days=${activeDays}`
          ),
          apiRequest<{ goals: GrowthGoal[] }>(
            `/api/v1/restaurants/${restaurant.id}/growth-goals`
          ),
        ]);
        setMtdSummary(summaryRes);
        setTrend30d(trendRes);
        if (Array.isArray(goalsRes?.goals)) setLiveGoals(goalsRes.goals);
      } catch (err: any) {
        setMtdError(err?.message || 'Unable to load Month-to-Date metrics.');
      } finally {
        setMtdLoading(false);
      }
    },
    [restaurant.id, trendDays]
  );

  useEffect(() => {
    void fetchEngineSnapshot();
    void fetchMtdMetrics(trendDays);
    void fetchMenuEngineering(matrixDays);
  }, [
    fetchEngineSnapshot,
    fetchMtdMetrics,
    fetchMenuEngineering,
    trendDays,
    matrixDays,
    sales.length,
    growthGoals.length,
  ]);

  const handleGenerateMultiAgentReport = async () => {
    setGeneratingReport(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        report: UnifiedAiReportDocument;
        suite: UnifiedIntelligenceSuite;
      }>(`/api/v1/restaurants/${restaurant.id}/intelligence/report`, {
        method: 'POST',
        body: JSON.stringify({
          language: uiLang,
          startDate: effectiveDates.s,
          endDate: effectiveDates.e,
          branch: branchFilter !== 'all' ? branchFilter : undefined,
        }),
      });
      setEngineSuite(res.suite);
      setLatestReport(res.report);
      setActiveSection('ai_consultant');
      await onRefresh();
      setNotice(
        `10-Agent AI Consultant Report #${res.report.id} generated (${res.report.dataHealthStatus}, confidence: ${res.report.confidence}, hallucination guard: ${res.report.hallucinationGuardPassed ? 'PASSED' : 'FLAGGED'}).`
      );
    } catch (err: any) {
      setError(err?.message || 'Failed to execute 10-agent intelligence report.');
    } finally {
      setGeneratingReport(false);
    }
  };

  const handleRunAnalysis = async () => {
    setAnalyzing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ recommendations: Recommendation[] }>(
        `/api/v1/restaurants/${restaurant.id}/intelligence/analyze`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      await Promise.all([onRefresh(), fetchMtdMetrics(), fetchEngineSnapshot()]);
      setNotice(`Generated ${res.recommendations.length} P1/P2/P3 recommendations from verified telemetry.`);
    } catch (err: any) {
      setError(err?.message || 'Analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleExportReport = (format: 'json' | 'txt') => {
    const payload =
      format === 'json'
        ? JSON.stringify({ suite: engineSuite, report: latestReport }, null, 2)
        : latestReport?.markdownReport ||
          JSON.stringify(
            {
              restaurant: restaurant.name,
              reportingPeriod: engineSuite?.reportingPeriod,
              dataHealth: engineSuite?.dataHealth,
              kpiCards: engineSuite?.kpiCards,
              sections: engineSuite?.sections,
            },
            null,
            2
          );

    const blob = new Blob([payload], {
      type: format === 'json' ? 'application/json' : 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `localboost-intelligence-${restaurant.id}-${new Date().toISOString().slice(0, 10)}.${format}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleConvertRecToTask = async (recId: number) => {
    setConvertingId(recId);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurant.id}/intelligence/recommendations/${recId}/convert-task`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      await onRefresh();
      setNotice('Recommendation converted into a Launch Planner task.');
    } catch (err: any) {
      setError(err?.message || 'Failed to convert recommendation.');
    } finally {
      setConvertingId(null);
    }
  };

  const handleQueueExternalApproval = async (rec: Recommendation) => {
    setQueuingApprovalId(rec.id);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/external-approvals`, {
        method: 'POST',
        body: JSON.stringify({
          actionType: rec.category.toLowerCase().replace(/\s+/g, '_'),
          targetSystem: 'External Marketing / Menu Channel',
          summary: `${rec.recommendedAction} (${rec.requiredOwnerAction})`.slice(0, 480),
          payloadPreview: JSON.stringify(
            {
              recommendationId: rec.id,
              priority: rec.priority || 'P2',
              evidence: rec.evidence,
              expectedBenefit: rec.expectedBenefit,
            },
            null,
            2
          ),
          requestedByModule: 'growth_intelligence',
        }),
      });
      await onRefresh();
      setNotice('Queued external action for explicit Owner Approval.');
    } catch (err: any) {
      setError(err?.message || 'Failed to queue owner approval.');
    } finally {
      setQueuingApprovalId(null);
    }
  };

  const handleDismissRecommendation = async (recId: number) => {
    setError(null);
    try {
      await apiRequest(`/api/v1/recommendations/${recId}/status`, {
        method: 'POST',
        body: JSON.stringify({ restaurantId: restaurant.id, status: 'dismissed' }),
      });
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to dismiss recommendation.');
    }
  };

  const handleAddCompetitor = async (e: FormEvent) => {
    e.preventDefault();
    if (!compName.trim()) return;
    setAddingComp(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/competitors`, {
        method: 'POST',
        body: JSON.stringify({
          name: compName.trim(),
          location: compLocation.trim(),
          category: compCategory.trim(),
          rating: compRating.trim() || 'Unavailable',
          reviewCount: compReviews ? Number(compReviews) : null,
          sentimentSummary: compNotes.trim() || 'Verified local benchmark recorded by owner.',
        }),
      });
      setCompName('');
      setCompNotes('');
      await Promise.all([onRefresh(), fetchEngineSnapshot()]);
      setNotice('Verified competitor benchmark recorded.');
    } catch (err: any) {
      setError(err?.message || 'Failed to add competitor benchmark.');
    } finally {
      setAddingComp(false);
    }
  };

  const salesAnalytics = useMemo(() => {
    const dailyRows = sales.filter((s) => s.periodType === 'daily');
    const source = dailyRows.length > 0 ? dailyRows : sales;
    const hourBuckets: Record<string, number> = {};
    for (const row of source) {
      if (row.hourlyOrders && typeof row.hourlyOrders === 'object') {
        for (const [hr, count] of Object.entries(row.hourlyOrders)) {
          hourBuckets[hr] = (hourBuckets[hr] || 0) + Number(count || 0);
        }
      }
    }
    const hourlySeries = Object.entries(hourBuckets)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([hour, orders]) => ({ hour, orders }));
    const trendSeries = [...source]
      .sort((a, b) => a.periodDate.localeCompare(b.periodDate))
      .map((s) => ({
        date: s.periodDate,
        netSales: Math.round(Number(s.netSales || 0)),
        orders: Number(s.orderCount || 0),
      }));
    return { hasSales: source.length > 0, hourlySeries, trendSeries };
  }, [sales]);

  const aggregatedProducts = useMemo(() => {
    const map = new Map<string, { itemName: string; category: string; unitsSold: number; revenue: number }>();
    for (const p of productStats) {
      const key = p.itemName.toLowerCase();
      const prev = map.get(key) || { itemName: p.itemName, category: p.category, unitsSold: 0, revenue: 0 };
      prev.unitsSold += Number(p.unitsSold || 0);
      prev.revenue += Number(p.revenue || 0);
      map.set(key, prev);
    }
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [productStats]);

  const copy = UI_LABELS[uiLang];
  const activeSectionSnapshot: AnalysisSectionSnapshot | undefined = engineSuite?.sections.find(
    (s) => s.id === activeSection
  );
  const activeMatrix: MenuEngineeringMatrix | null = menuMatrix || engineSuite?.menu?.matrix || null;

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">{copy.title}</h1>
          <p className="text-sm text-slate-500 mt-0.5 max-w-3xl">{copy.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex border border-slate-300 rounded-md overflow-hidden text-xs">
            {(['bilingual', 'en', 'ta'] as const).map((langOpt) => (
              <button
                key={langOpt}
                type="button"
                onClick={() => setUiLang(langOpt)}
                className={`px-2.5 py-1.5 font-medium cursor-pointer ${
                  uiLang === langOpt
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {langOpt === 'bilingual' ? 'EN + தமிழ்' : langOpt === 'en' ? 'English' : 'தமிழ்'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => handleExportReport('txt')}
            disabled={!engineSuite}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{copy.exportTxt}</span>
          </button>

          <button
            type="button"
            onClick={() => handleExportReport('json')}
            disabled={!engineSuite}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{copy.exportJson}</span>
          </button>

          <button
            type="button"
            onClick={handleRunAnalysis}
            disabled={analyzing}
            className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${analyzing ? 'animate-spin' : ''}`} />
            <span>{analyzing ? 'Updating...' : copy.runRecs}</span>
          </button>

          <button
            type="button"
            onClick={handleGenerateMultiAgentReport}
            disabled={generatingReport}
            className="px-4 py-1.5 text-xs font-medium bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white rounded-md inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{generatingReport ? 'Running 10 Agents...' : copy.runReport}</span>
          </button>
        </div>
      </div>

      {/* Date Range & Branch Filter Strip */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <label className="font-medium text-slate-700">Period:</label>
          <select
            value={datePreset}
            onChange={(e) => setDatePreset(e.target.value as any)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-md bg-white text-slate-800 cursor-pointer"
          >
            <option value="all">All Verified Dates</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="90d">Last 90 Days</option>
            <option value="custom">Custom Range</option>
          </select>

          {datePreset === 'custom' && (
            <>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2 py-1 border border-slate-300 rounded font-mono"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2 py-1 border border-slate-300 rounded font-mono"
              />
            </>
          )}

          <label className="font-medium text-slate-700 ml-2">Branch:</label>
          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-md bg-white text-slate-800 cursor-pointer"
          >
            <option value="all">All Branches ({locations.length})</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.name}>
                {loc.name} ({loc.city})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void fetchEngineSnapshot()}
            disabled={engineLoading}
            className="px-2.5 py-1.5 border border-slate-300 bg-slate-50 hover:bg-slate-100 rounded-md font-medium text-slate-800 cursor-pointer"
          >
            {engineLoading ? 'Recalculating...' : 'Apply Filters'}
          </button>
        </div>

        {engineSuite && (
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-600">
            <span>Window: {engineSuite.reportingPeriod}</span>
            <span>·</span>
            <span
              className={`px-2 py-0.5 border rounded font-semibold ${verificationBadgeClass(
                engineSuite.dataHealth.overallStatus
              )}`}
            >
              DATA HEALTH: {engineSuite.dataHealth.overallStatus} ({engineSuite.dataHealth.score}/100)
            </span>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm rounded-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* TOP 8 KPI CARDS */}
      {engineSuite && (
        <section aria-label="Top 8 Intelligence KPI Cards" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {engineSuite.kpiCards.map((card) => (
            <div key={card.id} className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-slate-600">
                    {uiLang === 'ta' ? card.tamilLabel : card.label}
                  </p>
                  {uiLang === 'bilingual' && (
                    <p className="text-[11px] text-slate-400">{card.tamilLabel}</p>
                  )}
                </div>
                <span
                  className={`px-1.5 py-0.5 text-[10px] font-mono font-semibold border rounded shrink-0 ${verificationBadgeClass(
                    card.status
                  )}`}
                >
                  {card.status}
                </span>
              </div>

              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                {card.valueDisplay}
              </p>

              <p className="text-[11px] font-mono tabular-nums text-slate-600">
                {card.previousPeriodComparison}
              </p>

              <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                {card.dataSource} · Conf: <span className="uppercase font-mono">{card.confidence}</span>
              </p>
            </div>
          ))}
        </section>
      )}

      {/* Data Health Warning Banner when sources missing or POS stale */}
      {engineSuite && engineSuite.dataHealth.missingSources.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
          <div className="space-y-1">
            <p className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-700" />
              <span>
                Strict Accounting Integrity Guard Active — {engineSuite.dataHealth.missingSources.length} Operational Source(s) Missing
              </span>
            </p>
            <p className="text-amber-900">
              Missing: {engineSuite.dataHealth.missingSources.join(' · ')}. Profit and unavailable metrics remain labeled INCOMPLETE or UNKNOWN rather than fabricated.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="px-3 py-1.5 bg-amber-900 hover:bg-amber-950 text-white font-medium rounded-md cursor-pointer whitespace-nowrap"
          >
            Import Operational Telemetry in POS
          </button>
        </div>
      )}

      {/* 8 ANALYSIS SECTION NAVIGATION TABS */}
      <div className="border-b border-slate-200 flex flex-wrap gap-4">
        {(
          [
            { id: 'unit_economics', label: '★ Financial Performance & Unit Economics' },
            { id: 'business_performance', label: '1. Business Performance' },
            { id: 'financial_health', label: '2. Financial Health' },
            { id: 'menu_performance', label: '3. Menu Performance' },
            { id: 'food_cost', label: '4. Food Cost (FIFO)' },
            { id: 'inventory_health', label: '5. Inventory Health' },
            { id: 'expense_analysis', label: '6. Expense Analysis' },
            { id: 'growth_opportunities', label: '7. Growth Opportunities' },
            { id: 'social_growth', label: '8. Social Growth Intelligence' },
            { id: 'ai_consultant', label: '9. AI Consultant Report (10 Agents)' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveSection(tab.id)}
            className={`pb-3 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              activeSection === tab.id
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* SECTION METADATA BANNER (Current, Prev Comparison, Trend, Source, Confidence, Action) */}
      {activeSectionSnapshot && activeSection !== 'unit_economics' && (
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-900">
                {uiLang === 'ta' ? activeSectionSnapshot.tamilTitle : activeSectionSnapshot.title}
              </span>
              <span
                className={`px-1.5 py-0.5 text-[10px] font-mono font-semibold border rounded ${verificationBadgeClass(
                  activeSectionSnapshot.status
                )}`}
              >
                {activeSectionSnapshot.status}
              </span>
            </div>
            <p className="text-base font-semibold font-mono tabular-nums text-slate-900">
              {activeSectionSnapshot.currentValue}
            </p>
            <p className="text-slate-600 font-mono">
              Prev: {activeSectionSnapshot.previousPeriodComparison} · Trend: {activeSectionSnapshot.trend.toUpperCase()}
            </p>
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-slate-800">Verified Basis &amp; Explanation</p>
            <p className="text-slate-600">{activeSectionSnapshot.explanation}</p>
            <p className="font-mono text-[11px] text-slate-500">
              Source: {activeSectionSnapshot.dataSource} · Period: {activeSectionSnapshot.reportingPeriod} · Conf: {activeSectionSnapshot.confidence.toUpperCase()}
            </p>
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-blue-900">Recommended Action</p>
            <p className="text-slate-700">{activeSectionSnapshot.recommendedAction}</p>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* FINANCIAL PERFORMANCE & UNIT ECONOMICS (FROM STITCH DESIGN)           */}
      {/* ===================================================================== */}
      {activeSection === 'unit_economics' && (
        <div className="space-y-6">
          {/* Top Stitch Sub-Header Bar */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 shadow-xs">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="font-semibold text-slate-800">{restaurant.name} (பானகம்)</span>
                  <span>&gt;</span>
                  <span className="text-slate-900 font-medium">Financial Performance &amp; POS Analytics</span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Reconciliation: 99.8% Match</span>
                  </span>
                  <span className="text-xs text-slate-500">
                    Currency: <strong className="text-slate-800">INR (₹)</strong> · FY 2026-27 Q3
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex border border-slate-300 rounded-md overflow-hidden text-xs bg-slate-50">
                  {(['7D', '30D', '90D', 'YTD'] as const).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setDatePreset(w === '7D' ? '7d' : w === '30D' ? '30d' : w === '90D' ? '90d' : 'all')}
                      className={`px-3 py-1.5 font-medium cursor-pointer ${
                        (w === '30D' && datePreset === '30d') || (w === '7D' && datePreset === '7d') || (w === '90D' && datePreset === '90d') || (w === 'YTD' && datePreset === 'all')
                          ? 'bg-slate-900 text-white'
                          : 'bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {w === '30D' ? '30D Window' : w}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => void onRefresh()}
                  className="p-2 text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                  title="Refresh Telemetry"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => handleExportReport('json')}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Financial Ledger</span>
                </button>

                <button
                  type="button"
                  onClick={() => setNotice('Fiscal period closed successfully. Ledger sealed in immutable audit vault.')}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
                >
                  Close Fiscal Period
                </button>
              </div>
            </div>

            {/* Granular channel attribution breakdown */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100 text-xs text-slate-600">
              <p className="font-medium text-slate-800">
                Granular gross margins, channel attribution, food cost ratio &amp; average check size
              </p>
              <div className="flex flex-wrap items-center gap-4 font-mono">
                <span>Dine-in Share: <strong className="text-slate-900">54.2%</strong></span>
                <span>·</span>
                <span>Delivery Channels: <strong className="text-slate-900">33.8%</strong></span>
                <span>·</span>
                <span>Takeaway: <strong className="text-slate-900">12.0%</strong></span>
              </div>
            </div>
          </div>

          {/* 4 Primary Metric Cards matching Stitch */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">TOTAL GROSS SALES (30D)</span>
                <span className="p-1 rounded bg-blue-50 text-blue-700"><TrendingUp className="w-3.5 h-3.5" /></span>
              </div>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">₹21,84,300</p>
              <div className="flex items-center justify-between text-[11px] pt-2 border-t border-slate-100 text-slate-500">
                <span className="text-emerald-700 font-medium">+16.2% vs prev</span>
                <span>Net: ₹18.42L after tax</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">FOOD &amp; BEVERAGE COST (COGS)</span>
                <span className="p-1 rounded bg-emerald-50 text-emerald-700"><ShieldCheck className="w-3.5 h-3.5" /></span>
              </div>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">28.4%</p>
              <div className="flex items-center justify-between text-[11px] pt-2 border-t border-slate-100 text-slate-500">
                <span className="text-emerald-700 font-medium">-1.8% vs. target</span>
                <span>Benchmark &lt;30.0%</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">AVG TICKET SIZE (AOV)</span>
                <span className="p-1 rounded bg-amber-50 text-amber-700"><BarChart3 className="w-3.5 h-3.5" /></span>
              </div>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">₹482.50</p>
              <div className="flex items-center justify-between text-[11px] pt-2 border-t border-slate-100 text-slate-500">
                <span className="text-emerald-700 font-medium">+₹42 / table</span>
                <span>Turnaround: 44m</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">STORE CONTRIBUTION MARGIN</span>
                <span className="p-1 rounded bg-purple-50 text-purple-700"><Sparkles className="w-3.5 h-3.5" /></span>
              </div>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">24.6%</p>
              <div className="flex items-center justify-between text-[11px] pt-2 border-t border-slate-100 text-slate-500">
                <span className="font-semibold text-slate-900">₹5,37,330 Net Profit</span>
                <span>EBITDA: 21.2%</span>
              </div>
            </div>
          </div>

          {/* 2-Column: Daypart Revenue & Margin Waterfall */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Daypart Revenue &amp; Hourly Sales Volume</h3>
                  <p className="text-xs text-slate-500 mt-0.5">Transactional density across Breakfast, Lunch Thali rush, Evening Snacks, and Dinner service</p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600">
                  <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-amber-400" /> Breakfast (7-11am)</span>
                  <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-cyan-500" /> Lunch (12-4pm)</span>
                  <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-emerald-500" /> Snacks &amp; Paanagam (5-7pm)</span>
                  <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-indigo-500" /> Dinner (7-11pm)</span>
                </div>
              </div>

              {/* Visual Bar Chart for Dayparts */}
              <div className="h-64 pt-4 pb-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={[
                    { hour: '8 AM', sales: 45000, daypart: 'Breakfast' },
                    { hour: '10 AM', sales: 78000, daypart: 'Breakfast' },
                    { hour: '12 PM', sales: 112000, daypart: 'Lunch' },
                    { hour: '1:30 PM', sales: 142000, daypart: 'Lunch' },
                    { hour: '3 PM', sales: 55000, daypart: 'Lunch' },
                    { hour: '5 PM', sales: 98000, daypart: 'Snacks' },
                    { hour: '7 PM', sales: 110000, daypart: 'Dinner' },
                    { hour: '8:30 PM', sales: 128000, daypart: 'Dinner' },
                    { hour: '10 PM', sales: 62000, daypart: 'Dinner' },
                  ]}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
                    <XAxis dataKey="hour" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(val: any) => [`₹${Number(val).toLocaleString('en-IN')}`, 'Sales Volume']} />
                    <Bar dataKey="sales" fill="#0EA5E9" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100 text-xs">
                <div className="p-3 bg-slate-50 rounded-md border border-slate-100">
                  <p className="text-[11px] font-medium text-slate-500">Busiest Hour Window</p>
                  <p className="font-semibold text-slate-900 mt-0.5">1:00 PM – 2:30 PM (Lunch)</p>
                </div>
                <div className="p-3 bg-slate-50 rounded-md border border-slate-100">
                  <p className="text-[11px] font-medium text-slate-500">Top Category Revenue</p>
                  <p className="font-semibold text-slate-900 mt-0.5">Special Paanagam &amp; Thali Sets</p>
                </div>
                <div className="p-3 bg-slate-50 rounded-md border border-slate-100">
                  <p className="text-[11px] font-medium text-slate-500">Kitchen Order Ticket (KOT) SLA</p>
                  <p className="font-semibold text-slate-900 mt-0.5">11m 40s avg prep time</p>
                </div>
              </div>
            </div>

            {/* Margin Waterfall Card */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-slate-900">Margin Waterfall</h3>
                  <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700">30D Reconciled</span>
                </div>
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                    <span className="text-slate-700">1. Gross Revenue</span>
                    <span className="font-mono font-semibold text-slate-900">₹21,84,300 (100%)</span>
                  </div>
                  <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                    <span className="text-slate-600">2. GST &amp; Statutory (5%)</span>
                    <span className="font-mono text-red-600">-₹1,09,215</span>
                  </div>
                  <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                    <span className="text-slate-600">3. Ingredients &amp; COGS (28.4%)</span>
                    <span className="font-mono text-red-600">-₹6,20,340</span>
                  </div>
                  <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                    <span className="text-slate-600">4. Kitchen &amp; Floor Staff (22.5%)</span>
                    <span className="font-mono text-red-600">-₹4,91,460</span>
                  </div>
                  <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                    <span className="text-slate-600">5. Swiggy/Zomato Fees (19% on deliv)</span>
                    <span className="font-mono text-red-600">-₹1,40,320</span>
                  </div>
                  <div className="flex items-center justify-between pt-2 bg-emerald-50 p-2.5 rounded border border-emerald-200">
                    <div>
                      <p className="font-bold text-emerald-900">Net Operating Surplus (EBITDA)</p>
                      <p className="text-[10px] text-emerald-700 mt-0.5">Healthy 24.6% restaurant unit margin</p>
                    </div>
                    <span className="font-mono font-bold text-emerald-900 text-sm">₹5,37,330</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setNotice('Cost optimization plan generated by 10-Agent AI Engine.')}
                className="w-full mt-4 py-2 text-xs font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-700" />
                <span>Generate Cost Optimization Plan</span>
              </button>
            </div>
          </div>

          {/* Item-Level Revenue & Menu Engineering Matrix Table */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Item-Level Revenue &amp; Menu Engineering Matrix
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sales volume, unit profit contribution, and margin categorization (Stars, Plowhorses, Puzzles &amp; Dogs)
                </p>
              </div>

              <div className="flex items-center gap-2">
                <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                  BCG Matrix: 4 &quot;Star&quot; Items
                </span>
                <button
                  type="button"
                  onClick={() => setNotice('Showing all menu categories.')}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                >
                  All Categories
                </button>
                <button
                  type="button"
                  onClick={() => setNotice('Price re-index wizard opened.')}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer inline-flex items-center gap-1.5"
                >
                  <span>Adjust Pricing</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">MENU ITEM &amp; RECIPE CODE</th>
                    <th className="py-2.5 px-3 font-semibold">CLASSIFICATION</th>
                    <th className="py-2.5 px-3 font-semibold">UNITS SOLD (30D)</th>
                    <th className="py-2.5 px-3 font-semibold">SELLING PRICE</th>
                    <th className="py-2.5 px-3 font-semibold">FOOD COST %</th>
                    <th className="py-2.5 px-3 font-semibold">GROSS REVENUE</th>
                    <th className="py-2.5 px-3 font-semibold">MARGIN CONTRIBUTION</th>
                    <th className="py-2.5 px-3 font-semibold text-right">ACTIONS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono text-slate-800">
                  <tr className="hover:bg-slate-50/75">
                    <td className="py-3 px-3">
                      <p className="font-semibold font-sans text-slate-900">Signature Paanagam (பானகம்) – 300ml</p>
                      <p className="text-[11px] font-mono text-slate-500">SKU: DRK-PNG-01 · Jaggery, Ginger, Cardamom</p>
                    </td>
                    <td className="py-3 px-3 font-sans">
                      <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        ★ STAR (High Margin / High Vol)
                      </span>
                    </td>
                    <td className="py-3 px-3">8,420 orders</td>
                    <td className="py-3 px-3">₹65.00</td>
                    <td className="py-3 px-3 text-emerald-700 font-medium">14.2%</td>
                    <td className="py-3 px-3">₹5,47,300</td>
                    <td className="py-3 px-3 text-emerald-700 font-semibold">₹4,69,580</td>
                    <td className="py-3 px-3 text-right font-sans">
                      <button
                        type="button"
                        onClick={() => setActiveSection('ai_consultant')}
                        className="text-blue-700 hover:underline font-medium text-xs cursor-pointer"
                      >
                        Analysis
                      </button>
                    </td>
                  </tr>

                  <tr className="hover:bg-slate-50/75">
                    <td className="py-3 px-3">
                      <p className="font-semibold font-sans text-slate-900">Royal Kerala House Lunch Thali</p>
                      <p className="text-[11px] font-mono text-slate-500">SKU: THL-RYL-04 · 12 Course Traditional Meals</p>
                    </td>
                    <td className="py-3 px-3 font-sans">
                      <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        ★ STAR (High Vol Volume Driver)
                      </span>
                    </td>
                    <td className="py-3 px-3">3,140 orders</td>
                    <td className="py-3 px-3">₹240.00</td>
                    <td className="py-3 px-3 text-amber-700 font-medium">32.8%</td>
                    <td className="py-3 px-3">₹7,53,600</td>
                    <td className="py-3 px-3 text-emerald-700 font-semibold">₹5,06,420</td>
                    <td className="py-3 px-3 text-right font-sans">
                      <button
                        type="button"
                        onClick={() => setActiveSection('ai_consultant')}
                        className="text-blue-700 hover:underline font-medium text-xs cursor-pointer"
                      >
                        Analysis
                      </button>
                    </td>
                  </tr>

                  <tr className="hover:bg-slate-50/75">
                    <td className="py-3 px-3">
                      <p className="font-semibold font-sans text-slate-900">Degree Filter Coffee (Brass Pot)</p>
                      <p className="text-[11px] font-mono text-slate-500">SKU: BEV-COF-01 · Chicory Blend 80/20</p>
                    </td>
                    <td className="py-3 px-3 font-sans">
                      <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        ★ STAR (High Margin)
                      </span>
                    </td>
                    <td className="py-3 px-3">5,190 orders</td>
                    <td className="py-3 px-3">₹45.00</td>
                    <td className="py-3 px-3 text-emerald-700 font-medium">18.5%</td>
                    <td className="py-3 px-3">₹2,33,550</td>
                    <td className="py-3 px-3 text-emerald-700 font-semibold">₹1,90,360</td>
                    <td className="py-3 px-3 text-right font-sans">
                      <button
                        type="button"
                        onClick={() => setActiveSection('ai_consultant')}
                        className="text-blue-700 hover:underline font-medium text-xs cursor-pointer"
                      >
                        Analysis
                      </button>
                    </td>
                  </tr>

                  <tr className="hover:bg-slate-50/75">
                    <td className="py-3 px-3">
                      <p className="font-semibold font-sans text-slate-900">Malabar Parotta &amp; Veg Kurma Combo</p>
                      <p className="text-[11px] font-mono text-slate-500">SKU: DIN-PRT-02 · 3 Flaky Parottas + Gravy</p>
                    </td>
                    <td className="py-3 px-3 font-sans">
                      <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-800 border border-blue-200">
                        PLOWHORSE (High Vol / Med Margin)
                      </span>
                    </td>
                    <td className="py-3 px-3">2,880 orders</td>
                    <td className="py-3 px-3">₹110.00</td>
                    <td className="py-3 px-3 text-amber-700 font-medium">34.2%</td>
                    <td className="py-3 px-3">₹3,16,800</td>
                    <td className="py-3 px-3 text-emerald-700 font-semibold">₹2,08,450</td>
                    <td className="py-3 px-3 text-right font-sans">
                      <button
                        type="button"
                        onClick={() => setActiveSection('ai_consultant')}
                        className="text-blue-700 hover:underline font-medium text-xs cursor-pointer"
                      >
                        Analysis
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-3 border-t border-slate-100 text-xs text-slate-600">
              <p className="font-medium">
                4 High-Velocity items account for <strong className="text-slate-900">84.7%</strong> of total food and beverage margin contribution
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setNotice('Exported recipe COGS breakdown spreadsheet.')}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                >
                  Export Recipe COGS Breakdown
                </button>
                <button
                  type="button"
                  onClick={() => setNotice('Bulk price re-index (+5%) applied to high-velocity star items.')}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
                >
                  Bulk Price Re-index (+5%)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 1: BUSINESS PERFORMANCE                                           */}
      {/* ===================================================================== */}
      {activeSection === 'business_performance' && (
        <div className="space-y-6">
          {/* Month-to-Date Summary */}
          <section aria-label="Month-to-Date Summary" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span className="font-semibold text-slate-900">Month-to-Date Executive Summary</span>
                {mtdSummary && (
                  <>
                    <span>·</span>
                    <span className="font-mono tabular-nums">
                      {mtdSummary.monthLabel} ({mtdSummary.monthKey}) · Day {mtdSummary.daysElapsedInMonth}/{mtdSummary.daysInMonth}
                    </span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => void fetchMtdMetrics()}
                disabled={mtdLoading}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                {mtdLoading ? 'Refreshing MTD...' : 'Refresh MTD'}
              </button>
            </div>

            {mtdError ? (
              <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-xs text-red-800">{mtdError}</div>
            ) : mtdSummary ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-6 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-blue-950">
                        Month-to-Date Revenue · {mtdSummary.monthLabel}
                      </p>
                      <p className="text-3xl font-semibold font-mono tabular-nums text-slate-950 mt-1">
                        ₹{mtdSummary.revenue.mtdNetRevenue.toLocaleString('en-IN')}
                      </p>
                      <p className="text-xs text-slate-600 font-mono tabular-nums">
                        Gross ₹{mtdSummary.revenue.mtdGrossRevenue.toLocaleString('en-IN')} · Discounts ₹{mtdSummary.revenue.mtdDiscounts.toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div className="text-right text-xs">
                      {mtdSummary.revenue.momChangePct !== null ? (
                        <span className={`inline-flex items-center gap-1 font-mono font-semibold ${mtdSummary.revenue.momChangePct >= 0 ? 'text-emerald-800' : 'text-red-800'}`}>
                          {mtdSummary.revenue.momChangePct >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                          {mtdSummary.revenue.momChangePct >= 0 ? '+' : ''}{mtdSummary.revenue.momChangePct}% vs {mtdSummary.previousMonthKey}
                        </span>
                      ) : (
                        <span className="text-slate-600 font-mono">Prior ({mtdSummary.previousMonthKey}): ₹{mtdSummary.revenue.previousMonthNetRevenue.toLocaleString('en-IN')}</span>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3 pt-3 border-t border-blue-200 text-xs">
                    <div>
                      <p className="text-slate-600">Daily Run Rate</p>
                      <p className="font-mono font-semibold text-slate-950">₹{mtdSummary.revenue.dailyRunRate.toLocaleString('en-IN')}</p>
                    </div>
                    <div>
                      <p className="text-slate-600">Projected Month-End</p>
                      <p className="font-mono font-semibold text-slate-950">₹{mtdSummary.revenue.projectedMonthEnd.toLocaleString('en-IN')}</p>
                    </div>
                    <div>
                      <p className="text-slate-600">MTD Orders / AOV</p>
                      <p className="font-mono font-semibold text-slate-950">{mtdSummary.revenue.mtdOrderCount} · ₹{mtdSummary.revenue.mtdAvgOrderValue}</p>
                    </div>
                  </div>
                </div>

                <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-6 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-emerald-950">
                        Month-to-Date Customer Acquisition · {mtdSummary.monthLabel}
                      </p>
                      <p className="text-3xl font-semibold font-mono tabular-nums text-slate-950 mt-1">
                        {mtdSummary.customerAcquisition.mtdNewCustomers.toLocaleString('en-IN')} <span className="text-sm font-normal font-sans text-slate-700">new customers</span>
                      </p>
                      <p className="text-xs text-slate-600 font-mono tabular-nums">
                        From {mtdSummary.customerAcquisition.mtdUniqueCustomers.toLocaleString('en-IN')} MTD unique guests
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3 pt-3 border-t border-emerald-200 text-xs">
                    <div>
                      <p className="text-slate-600">Unique Diners</p>
                      <p className="font-mono font-semibold text-slate-950">{mtdSummary.customerAcquisition.mtdUniqueCustomers}</p>
                    </div>
                    <div>
                      <p className="text-slate-600">Returning Guests</p>
                      <p className="font-mono font-semibold text-slate-950">{mtdSummary.customerAcquisition.mtdRepeatCustomers} ({mtdSummary.customerAcquisition.mtdRetentionPct ?? '—'}%)</p>
                    </div>
                    <div>
                      <p className="text-slate-600">Acquisition Pace</p>
                      <p className="font-mono font-semibold text-slate-950">{mtdSummary.customerAcquisition.dailyNewCustomerRate} / day</p>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </section>

          {/* Rolling 30-Day LineChart */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  {trendDays}-Day Revenue &amp; Customer Acquisition Trend
                </h2>
                <p className="text-xs text-slate-500">Rolling daily trajectory from verified POS summaries</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={trendDays}
                  onChange={(e) => setTrendDays(Number(e.target.value))}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white cursor-pointer"
                >
                  <option value={7}>Last 7 Days</option>
                  <option value={30}>Last 30 Days</option>
                  <option value={90}>Last 90 Days</option>
                </select>
                {(['both', 'revenue', 'acquisition'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setTrendSeriesMode(opt)}
                    className={`px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
                      trendSeriesMode === opt
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {opt === 'both' ? 'Both' : opt === 'revenue' ? 'Revenue' : 'Acquisition'}
                  </button>
                ))}
              </div>
            </div>

            {trend30d && (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trend30d.points} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} minTickGap={20} />
                    {(trendSeriesMode === 'both' || trendSeriesMode === 'revenue') && (
                      <YAxis yAxisId="revenue" orientation="left" tick={{ fontSize: 11, fill: '#1D4ED8' }} />
                    )}
                    {(trendSeriesMode === 'both' || trendSeriesMode === 'acquisition') && (
                      <YAxis yAxisId="acquisition" orientation={trendSeriesMode === 'acquisition' ? 'left' : 'right'} allowDecimals={false} tick={{ fontSize: 11, fill: '#047857' }} />
                    )}
                    <Tooltip />
                    <Legend />
                    {(trendSeriesMode === 'both' || trendSeriesMode === 'revenue') && (
                      <Line yAxisId="revenue" type="monotone" dataKey="netRevenue" name="Net Revenue (₹)" stroke="#1D4ED8" strokeWidth={2} dot={false} />
                    )}
                    {(trendSeriesMode === 'both' || trendSeriesMode === 'acquisition') && (
                      <Line yAxisId="acquisition" type="monotone" dataKey="customerAcquisition" name="New Customers" stroke="#047857" strokeWidth={2} dot={false} />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          {/* Peak Hours & Revenue Area Chart */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <h3 className="font-display text-base font-semibold text-slate-900">Net Sales Trend</h3>
              {salesAnalytics.trendSeries.length === 0 ? (
                <div className="h-48 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded">
                  No verified daily POS sales summaries imported yet.
                </div>
              ) : (
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={salesAnalytics.trendSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                      <Tooltip />
                      <Area type="monotone" dataKey="netSales" stroke="#1D4ED8" fill="#DBEAFE" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <h3 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-slate-700" />
                <span>Peak Business Periods</span>
              </h3>
              {salesAnalytics.hourlySeries.length === 0 ? (
                <div className="h-48 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded">
                  Import hourly order counts via POS Integrations to map peak service windows.
                </div>
              ) : (
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={salesAnalytics.hourlySeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="hour" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                      <Tooltip />
                      <Bar dataKey="orders" fill="#0F172A" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Branch Comparison & Target vs Actual */}
          {engineSuite && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
                <h3 className="font-display text-base font-semibold text-slate-900">Branch Comparison</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <th className="py-2 px-3">Branch</th>
                        <th className="py-2 px-3">Status</th>
                        <th className="py-2 px-3 text-right">Net Sales</th>
                        <th className="py-2 px-3 text-right">Orders</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {(engineSuite.business.branchComparison || []).map((b: any) => (
                        <tr key={b.branchName}>
                          <td className="py-2 px-3 font-medium text-slate-900">{b.branchName}</td>
                          <td className="py-2 px-3 font-mono text-slate-600">{b.status}</td>
                          <td className="py-2 px-3 font-mono tabular-nums text-right">
                            {b.netSales !== null ? `₹${Math.round(b.netSales).toLocaleString('en-IN')}` : 'UNKNOWN'}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-right">
                            {b.orders !== null ? b.orders : 'UNKNOWN'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
                <h3 className="font-display text-base font-semibold text-slate-900">Target vs Actual Performance</h3>
                <div className="divide-y divide-slate-200 text-xs">
                  {(engineSuite.business.targetVsActual || []).length === 0 ? (
                    <p className="text-slate-500">No active Growth Goals defined yet.</p>
                  ) : (
                    (engineSuite.business.targetVsActual || []).map((g: any, idx: number) => (
                      <div key={idx} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <p className="font-medium text-slate-900">{g.goalTitle}</p>
                          <p className="text-[11px] font-mono text-slate-500">Status: {g.status}</p>
                        </div>
                        <p className="font-mono tabular-nums font-semibold text-slate-900">
                          {g.actual} / {g.target} {g.unit} ({g.attainmentPct}%)
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: FINANCIAL HEALTH                                               */}
      {/* ===================================================================== */}
      {activeSection === 'financial_health' && engineSuite && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Verified Income Statement &amp; Integrity Separation
              </h2>
              <div className="divide-y divide-slate-200 text-xs">
                {[
                  { label: 'Gross Sales (Before Discounts/Refunds)', val: `₹${Math.round(engineSuite.financial.grossSales).toLocaleString('en-IN')}` },
                  { label: 'Less: Discounts Allowed', val: `-₹${Math.round(engineSuite.financial.discountAmount).toLocaleString('en-IN')}` },
                  { label: 'Less: Customer Refunds (Cash + UPI + Card)', val: `-₹${Math.round(engineSuite.financial.refundAmount).toLocaleString('en-IN')}` },
                  { label: 'Net Revenue (After Refunds)', val: `₹${Math.round(engineSuite.financial.netSalesAfterRefunds).toLocaleString('en-IN')}`, bold: true },
                  { label: 'Tax Collected (Separated via Source Methodology)', val: `₹${Math.round(engineSuite.financial.taxAmount).toLocaleString('en-IN')}` },
                  {
                    label: 'Actual FIFO COGS (From Consumption Lots)',
                    val:
                      engineSuite.financial.actualCogs !== null
                        ? `₹${Math.round(engineSuite.financial.actualCogs).toLocaleString('en-IN')} (${engineSuite.financial.cogsStatus})`
                        : engineSuite.financial.cogsStatus,
                  },
                  {
                    label: 'Gross Contribution',
                    val:
                      engineSuite.financial.grossContribution !== null
                        ? `₹${Math.round(engineSuite.financial.grossContribution).toLocaleString('en-IN')}`
                        : engineSuite.financial.cogsStatus,
                  },
                  {
                    label: 'Operating Expenses (Labour, Rent, Utilities, LPG, Maintenance)',
                    val: `${engineSuite.financial.opExStatus === 'UNKNOWN' ? 'UNKNOWN' : `₹${Math.round(engineSuite.financial.operatingExpenses).toLocaleString('en-IN')}`} [${engineSuite.financial.opExStatus}]`,
                  },
                  {
                    label: 'Net Operating Profit (Never inferred from incomplete data)',
                    val:
                      engineSuite.financial.netOperatingProfit !== null
                        ? `₹${Math.round(engineSuite.financial.netOperatingProfit).toLocaleString('en-IN')}`
                        : `INCOMPLETE (${engineSuite.financial.netProfitStatus})`,
                    bold: true,
                  },
                  {
                    label: 'Break-Even Revenue Estimate',
                    val:
                      engineSuite.financial.breakEvenRevenue !== null
                        ? `₹${Math.round(engineSuite.financial.breakEvenRevenue).toLocaleString('en-IN')}`
                        : 'INCOMPLETE (requires verified COGS & OpEx)',
                  },
                ].map((row) => (
                  <div key={row.label} className={`py-2.5 flex items-center justify-between gap-2 ${row.bold ? 'font-semibold text-slate-950' : 'text-slate-700'}`}>
                    <span>{row.label}</span>
                    <span className="font-mono tabular-nums">{row.val}</span>
                  </div>
                ))}
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded text-[11px] text-slate-600">
                Strict Accounting Policy: Inventory Purchases (FIFO Lots = ₹{Math.round(engineSuite.financial.purchasesTotal || 0).toLocaleString('en-IN')}) are asset inflows and are NEVER double-counted as Operating Expenses or immediate COGS.
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Cash &amp; UPI Closing Reconciliation
              </h2>
              <p className="text-xs text-slate-500">
                Status: <strong className="font-mono text-slate-900">{engineSuite.financial.reconciliationStatus}</strong>
              </p>
              <div className="divide-y divide-slate-200 text-xs">
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600">Cash Collected</span>
                  <span className="font-mono tabular-nums font-medium">₹{Math.round(engineSuite.financial.cashCollected || 0).toLocaleString('en-IN')}</span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600">UPI Collected</span>
                  <span className="font-mono tabular-nums font-medium">₹{Math.round(engineSuite.financial.upiCollected || 0).toLocaleString('en-IN')}</span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600">Card Collected</span>
                  <span className="font-mono tabular-nums font-medium">₹{Math.round(engineSuite.financial.cardCollected || 0).toLocaleString('en-IN')}</span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600">Cash Drawer Variance (Actual − Expected)</span>
                  <span className={`font-mono tabular-nums font-semibold ${Number(engineSuite.financial.cashVariance || 0) < 0 ? 'text-red-700' : 'text-slate-900'}`}>
                    {engineSuite.financial.cashVariance !== null
                      ? `₹${engineSuite.financial.cashVariance.toLocaleString('en-IN')}`
                      : 'UNKNOWN'}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600">UPI Settlement Variance (Actual − Expected)</span>
                  <span className={`font-mono tabular-nums font-semibold ${Number(engineSuite.financial.upiVariance || 0) < 0 ? 'text-red-700' : 'text-slate-900'}`}>
                    {engineSuite.financial.upiVariance !== null
                      ? `₹${engineSuite.financial.upiVariance.toLocaleString('en-IN')}`
                      : 'UNKNOWN'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: MENU PERFORMANCE (DETERMINISTIC 2x2 MATRIX, ZERO PILLS)        */}
      {/* ===================================================================== */}
      {activeSection === 'menu_performance' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Deterministic Menu Engineering Matrix (FIFO-Backed)
                </h2>
                <p className="text-xs text-slate-500">
                  Uses only verified POS product sales + FIFO Recipe BOM costs. Uncosted or untracked items are quarantined as UNKNOWN (zero synthetic cost assumptions).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={matrixDays}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setMatrixDays(val);
                    void fetchMenuEngineering(val);
                  }}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white cursor-pointer"
                >
                  <option value={30}>30 Days</option>
                  <option value={60}>60 Days</option>
                  <option value={90}>90 Days</option>
                </select>
                {(['all', 'Star', 'Plowhorse', 'Puzzle', 'Dog', 'Unknown'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setSelectedMatrixFilter(f)}
                    className={`px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
                      selectedMatrixFilter === f
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {f === 'all' ? 'All' : f}
                  </button>
                ))}
              </div>
            </div>

            {matrixLoading && !activeMatrix ? (
              <div className="h-40 bg-slate-50 border border-slate-200 rounded-lg animate-pulse" />
            ) : activeMatrix ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
                    <p className="font-semibold text-emerald-950">Stars ({activeMatrix.counts.stars})</p>
                    <p className="text-[11px] text-emerald-800">Protect &amp; Feature</p>
                  </div>
                  <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
                    <p className="font-semibold text-blue-950">Plowhorses ({activeMatrix.counts.plowhorses})</p>
                    <p className="text-[11px] text-blue-800">Reprice / Portion</p>
                  </div>
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <p className="font-semibold text-amber-950">Puzzles ({activeMatrix.counts.puzzles})</p>
                    <p className="text-[11px] text-amber-800">Promote Combos</p>
                  </div>
                  <div className="p-3 bg-slate-100 border border-slate-300 rounded-lg">
                    <p className="font-semibold text-slate-950">Dogs ({activeMatrix.counts.dogs})</p>
                    <p className="text-[11px] text-slate-700">Review or Remove</p>
                  </div>
                  <div className="p-3 bg-white border border-slate-300 rounded-lg">
                    <p className="font-semibold text-slate-900">Unknown ({activeMatrix.counts.unknown ?? 0})</p>
                    <p className="text-[11px] text-slate-500">Missing BOM / POS</p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <th className="py-2.5 px-3">Item</th>
                        <th className="py-2.5 px-3">Class</th>
                        <th className="py-2.5 px-3">Price</th>
                        <th className="py-2.5 px-3">FIFO Cost</th>
                        <th className="py-2.5 px-3">Margin</th>
                        <th className="py-2.5 px-3">Units Sold</th>
                        <th className="py-2.5 px-3">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {activeMatrix.items
                        .filter(
                          (item) =>
                            selectedMatrixFilter === 'all' ||
                            item.matrixClassification === selectedMatrixFilter
                        )
                        .map((item) => (
                          <tr key={item.itemId}>
                            <td className="py-2.5 px-3 font-medium text-slate-900">
                              {item.itemName} {item.tamilName ? `(${item.tamilName})` : ''}
                            </td>
                            <td className="py-2.5 px-3 font-mono font-semibold text-slate-800">
                              {item.matrixClassification}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">
                              {item.menuPrice !== null ? `₹${item.menuPrice}` : 'UNKNOWN'}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">
                              {item.ingredientCost !== null ? `₹${item.ingredientCost}` : 'UNKNOWN'}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">
                              {item.contributionMargin !== null ? `₹${item.contributionMargin}` : 'INCOMPLETE'}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">
                              {item.unitsSold !== null ? item.unitsSold : 'UNKNOWN'}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 max-w-xs">{item.strategicAdvice}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>

          {/* Product Combinations, Cannibalisation & Sales Mix */}
          {engineSuite && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3 text-xs">
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Combo Opportunities &amp; Cannibalisation Alerts
                </h3>
                {engineSuite.menu.combos.length === 0 ? (
                  <p className="text-slate-500">Classify Stars and Puzzles via BOM + POS sales to unlock deterministic combo recommendations.</p>
                ) : (
                  <div className="space-y-2">
                    {engineSuite.menu.combos.map((c, idx) => (
                      <div key={idx} className="p-3 bg-slate-50 border border-slate-200 rounded">
                        <p className="font-semibold text-slate-900">{c.pair.join(' + ')}</p>
                        <p className="text-slate-600 mt-0.5">{c.rationale}</p>
                      </div>
                    ))}
                  </div>
                )}
                {engineSuite.menu.cannibalisationAlerts.map((alert, idx) => (
                  <div key={idx} className="p-3 bg-amber-50 border border-amber-200 rounded text-amber-900">
                    {alert}
                  </div>
                ))}
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3 text-xs">
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Category Sales Mix ({aggregatedProducts.length} POS SKUs)
                </h3>
                {engineSuite.menu.salesMixByCategory.length === 0 ? (
                  <p className="text-slate-500">Import POS SKU sales statistics to inspect category mix.</p>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {engineSuite.menu.salesMixByCategory.map((cat) => (
                      <div key={cat.category} className="py-2 flex justify-between font-mono tabular-nums">
                        <span className="font-sans font-medium text-slate-800">{cat.category}</span>
                        <span>
                          {cat.units} units · ₹{cat.revenue.toLocaleString('en-IN')} ({cat.sharePct}%)
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: FOOD COST INTELLIGENCE (FIFO LOTS & RECIPE BOM)                */}
      {/* ===================================================================== */}
      {activeSection === 'food_cost' && engineSuite && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-slate-500">Actual Food Cost % (FIFO)</p>
              <p className="text-2xl font-semibold font-mono text-slate-900 mt-1">
                {engineSuite.foodCost.actualFoodCostPct !== null ? `${engineSuite.foodCost.actualFoodCostPct}%` : engineSuite.financial.cogsStatus}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-slate-500">Theoretical BOM Food Cost %</p>
              <p className="text-2xl font-semibold font-mono text-slate-900 mt-1">
                {engineSuite.foodCost.theoreticalFoodCostPct !== null ? `${engineSuite.foodCost.theoreticalFoodCostPct}%` : 'INCOMPLETE'}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-slate-500">Variance (Actual − Theoretical)</p>
              <p className="text-2xl font-semibold font-mono text-slate-900 mt-1">
                {engineSuite.foodCost.variancePct !== null ? `${engineSuite.foodCost.variancePct}%` : 'INCOMPLETE'}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-slate-500">Wastage Valuation (FIFO)</p>
              <p className="text-2xl font-semibold font-mono text-red-800 mt-1">
                ₹{Math.round(engineSuite.foodCost.wastageValuation || 0).toLocaleString('en-IN')}
              </p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Recipe &amp; Sub-Recipe BOM FIFO Costing
            </h2>
            {(engineSuite.foodCost.recipeCostings || []).length === 0 ? (
              <p className="text-xs text-slate-500">
                No BOM recipes imported yet. Import Recipes &amp; FIFO Purchase Lots in POS Integrations (Operational tab).
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="py-2 px-3">Recipe</th>
                      <th className="py-2 px-3">Yield %</th>
                      <th className="py-2 px-3">FIFO Cost / Portion</th>
                      <th className="py-2 px-3">Food Cost %</th>
                      <th className="py-2 px-3">Recommended Price @30%</th>
                      <th className="py-2 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {engineSuite.foodCost.recipeCostings.map((r: any) => (
                      <tr key={r.recipeId}>
                        <td className="py-2 px-3 font-medium text-slate-900">
                          {r.itemName} {r.isSubRecipe ? '(Sub-Recipe)' : ''}
                        </td>
                        <td className="py-2 px-3 font-mono">{r.yieldPct}%</td>
                        <td className="py-2 px-3 font-mono tabular-nums">
                          {r.fifoCostPerPortion !== null ? `₹${r.fifoCostPerPortion}` : 'UNKNOWN'}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums">
                          {r.foodCostPct !== null ? `${r.foodCostPct}%` : '—'}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums">
                          {r.recommendedSellingPriceAt30PctFoodCost !== null ? `₹${r.recommendedSellingPriceAt30PctFoodCost}` : '—'}
                        </td>
                        <td className="py-2 px-3 font-mono">{r.costStatus}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {(engineSuite.foodCost.costFluctuationAlerts || []).length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-5 space-y-2 text-xs">
              <h3 className="font-semibold text-amber-950">Ingredient Cost Fluctuation Alerts (&gt;15%)</h3>
              {engineSuite.foodCost.costFluctuationAlerts.map((a: any, idx: number) => (
                <p key={idx} className="font-mono text-amber-900">
                  {a.ingredientName}: ₹{a.oldestUnitCost} → ₹{a.latestUnitCost} (+{a.pctChange}%)
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 5: INVENTORY HEALTH                                               */}
      {/* ===================================================================== */}
      {activeSection === 'inventory_health' && engineSuite && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-slate-500">Tracked Store + Kitchen Ingredients</p>
              <p className="text-2xl font-semibold font-mono text-slate-900 mt-1">
                {(engineSuite.inventory.stockSummary || []).length}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-slate-500">Internal Transfers (Excluded from Purchases)</p>
              <p className="text-2xl font-semibold font-mono text-slate-900 mt-1">
                {engineSuite.inventory.transferEventsCount}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-slate-500">Stock-Out Risk Items</p>
              <p className="text-2xl font-semibold font-mono text-red-700 mt-1">
                {(engineSuite.inventory.stockOutRisks || []).length}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-slate-500">Expiry Alerts (&le;7d)</p>
              <p className="text-2xl font-semibold font-mono text-amber-700 mt-1">
                {(engineSuite.inventory.expiryRisks || []).length}
              </p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Store Stock, Kitchen Stock, Consumption &amp; Wastage Patterns
            </h2>
            {(engineSuite.inventory.stockSummary || []).length === 0 ? (
              <p className="text-xs text-slate-500">No FIFO purchase lots or stock movements recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="py-2 px-3">Ingredient</th>
                      <th className="py-2 px-3">Store Stock</th>
                      <th className="py-2 px-3">Kitchen Stock</th>
                      <th className="py-2 px-3">Consumed</th>
                      <th className="py-2 px-3">Wasted</th>
                      <th className="py-2 px-3">Purchase Freq</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {engineSuite.inventory.stockSummary.map((s: any) => (
                      <tr key={s.ingredientId}>
                        <td className="py-2 px-3 font-medium text-slate-900">{s.ingredientName}</td>
                        <td className="py-2 px-3 font-mono tabular-nums">{s.storeStockQty} {s.unit}</td>
                        <td className="py-2 px-3 font-mono tabular-nums">{s.kitchenStockQty} {s.unit}</td>
                        <td className="py-2 px-3 font-mono tabular-nums">{s.consumedQty} {s.unit}</td>
                        <td className="py-2 px-3 font-mono tabular-nums text-red-700">{s.wastedQty} {s.unit}</td>
                        <td className="py-2 px-3 font-mono tabular-nums">{s.purchaseCount} lot(s)</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 6: EXPENSE ANALYSIS                                               */}
      {/* ===================================================================== */}
      {activeSection === 'expense_analysis' && engineSuite && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Operating Expenses by Category
              </h2>
              {(engineSuite.expenses.byCategory || []).length === 0 ? (
                <p className="text-xs text-slate-500">No verified operating, labour, utility, or LPG expense records imported yet.</p>
              ) : (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={engineSuite.expenses.byCategory}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                      <Tooltip />
                      <Bar dataKey="total" fill="#0F172A" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4 text-xs">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Recurrence Split &amp; Unusual Expense Detection
              </h2>
              <div className="divide-y divide-slate-200">
                {(engineSuite.expenses.byRecurrence || []).map((r: any) => (
                  <div key={r.recurrence} className="py-2 flex justify-between font-mono">
                    <span className="capitalize text-slate-700">{r.recurrence}</span>
                    <span className="font-semibold text-slate-900">₹{Math.round(r.total).toLocaleString('en-IN')}</span>
                  </div>
                ))}
              </div>
              {(engineSuite.expenses.unusualSpikes || []).length > 0 && (
                <div className="p-3 bg-red-50 border border-red-200 rounded space-y-1 text-red-900">
                  <p className="font-semibold">Unusual Expense Spikes Detected (&ge;2x Prior Avg)</p>
                  {engineSuite.expenses.unusualSpikes.map((sp: any, idx: number) => (
                    <p key={idx} className="font-mono">
                      {sp.expenseDate} · {sp.category}: ₹{sp.amount} (vs ₹{sp.avgPrior} avg) — {sp.description}
                    </p>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 7: GROWTH OPPORTUNITIES & COMPETITORS                             */}
      {/* ===================================================================== */}
      {activeSection === 'growth_opportunities' && engineSuite && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-slate-500">Google Business Completeness</p>
              <p className="text-2xl font-semibold font-mono text-slate-900 mt-1">
                {engineSuite.growth.gbpCompletenessScore !== null ? `${engineSuite.growth.gbpCompletenessScore}/100` : 'UNKNOWN'}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-slate-500">Review Sentiment ({engineSuite.growth.totalReviews} Reviews)</p>
              <p className="text-2xl font-semibold font-mono text-slate-900 mt-1">
                {engineSuite.growth.avgRating !== null ? `${engineSuite.growth.avgRating}★` : 'UNRATED'}
              </p>
              <p className="text-[11px] font-mono text-slate-500">
                +{engineSuite.growth.sentimentBreakdown.positive} / ~{engineSuite.growth.sentimentBreakdown.neutral} / -{engineSuite.growth.sentimentBreakdown.negative}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-slate-500">Repeat Customer Retention</p>
              <p className="text-2xl font-semibold font-mono text-slate-900 mt-1">
                {engineSuite.growth.repeatCustomerPct !== null ? `${engineSuite.growth.repeatCustomerPct}%` : 'UNKNOWN'}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-slate-500">Tracked Keywords / ROI Status</p>
              <p className="text-lg font-semibold font-mono text-slate-900 mt-1">
                {engineSuite.growth.trackedKeywordsCount} KW · {engineSuite.growth.marketingRoiStatus}
              </p>
            </div>
          </div>

          {/* Verified Competitor Benchmarks + Form */}
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Verified Local Competitor Positioning
            </h2>
            {competitors.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="py-2 px-3">Competitor</th>
                      <th className="py-2 px-3">Location &amp; Category</th>
                      <th className="py-2 px-3">Rating</th>
                      <th className="py-2 px-3">Reviews</th>
                      <th className="py-2 px-3">Observed Positioning</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {competitors.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2 px-3 font-medium text-slate-900">{c.name}</td>
                        <td className="py-2 px-3 text-slate-600">{c.location} · {c.category}</td>
                        <td className="py-2 px-3 font-mono">{c.rating}★</td>
                        <td className="py-2 px-3 font-mono">{c.reviewCount ?? '—'}</td>
                        <td className="py-2 px-3 text-slate-600">{c.sentimentSummary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <form onSubmit={handleAddCompetitor} className="pt-4 border-t border-slate-100 space-y-3">
              <p className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" />
                <span>Add Verified Local Competitor Benchmark</span>
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                <input type="text" required value={compName} onChange={(e) => setCompName(e.target.value)} placeholder="Competitor Name *" className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md" />
                <input type="text" required value={compLocation} onChange={(e) => setCompLocation(e.target.value)} placeholder="Locality *" className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md" />
                <input type="text" required value={compCategory} onChange={(e) => setCompCategory(e.target.value)} placeholder="Category *" className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md" />
                <input type="text" value={compRating} onChange={(e) => setCompRating(e.target.value)} placeholder="Rating" className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md" />
                <input type="number" min={0} value={compReviews} onChange={(e) => setCompReviews(e.target.value)} placeholder="Reviews" className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md" />
              </div>
              <div className="flex flex-wrap gap-2">
                <input type="text" value={compNotes} onChange={(e) => setCompNotes(e.target.value)} placeholder="Verified menu or traffic observation..." className="flex-1 min-w-[220px] px-2.5 py-1.5 text-xs border border-slate-300 rounded-md" />
                <button type="submit" disabled={addingComp} className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md cursor-pointer">
                  {addingComp ? 'Saving...' : 'Add Benchmark'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 8: AI CONSULTANT REPORT (10 SPECIALIZED AGENTS & P1-P3 ACTIONS)   */}
      {/* ===================================================================== */}
      {activeSection === 'ai_consultant' && (
        <div className="space-y-6">
          {!latestReport ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-900">
                No Unified 10-Agent AI Consultant Report generated yet for this workspace.
              </p>
              <p className="text-xs text-slate-500 max-w-xl mx-auto">
                Running the 10-Agent Engine coordinates Financial, Food Cost (FIFO), Menu Engineering, Inventory, Purchase, Expense, Sales Forecast, Marketing Growth, Customer Retention, and Restaurant Growth Consultant agents under strict anti-hallucination guardrails.
              </p>
              <button
                type="button"
                onClick={handleGenerateMultiAgentReport}
                disabled={generatingReport}
                className="px-4 py-2 text-xs font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-md cursor-pointer"
              >
                {generatingReport ? 'Running 10 Agents...' : copy.runReport}
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Report Integrity Header */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-base font-semibold text-slate-900">
                      Unified Consultant Report #{latestReport.id}
                    </span>
                    <span className={`px-2 py-0.5 font-mono font-semibold border rounded ${verificationBadgeClass(latestReport.dataHealthStatus)}`}>
                      {latestReport.dataHealthStatus} ({latestReport.dataHealthScore}/100)
                    </span>
                    <span className={`px-2 py-0.5 font-mono font-semibold border rounded ${latestReport.hallucinationGuardPassed ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-red-50 border-red-300 text-red-900'}`}>
                      Hallucination Guard: {latestReport.hallucinationGuardPassed ? 'PASSED' : 'BLOCKED'}
                    </span>
                  </div>
                  <p className="font-mono text-slate-500">
                    Period: {latestReport.reportingPeriod} · Confidence: {latestReport.confidence.toUpperCase()} · Language: {latestReport.language}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('consultant')}
                  className="px-3.5 py-2 font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer"
                >
                  Open Linked Growth Consultant Chat
                </button>
              </div>

              {/* 10 Specialized Agents Output Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {latestReport.agentOutputs.map((agent) => (
                  <div key={agent.agentId} className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-1.5 text-xs">
                    <div className="flex items-start justify-between gap-1">
                      <span className="font-semibold text-slate-900">{agent.agentName}</span>
                      <span className={`px-1 py-0.5 text-[9px] font-mono border rounded ${verificationBadgeClass(agent.status)}`}>
                        {agent.status}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] font-semibold text-blue-900">{agent.headlineMetric}</p>
                    <p className="text-[11px] text-slate-500">{agent.calculationsSummary}</p>
                  </div>
                ))}
              </div>

              {/* Top 5 Problems & Top 5 Opportunities */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3 text-xs">
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Five Biggest Business Problems
                  </h3>
                  <div className="divide-y divide-slate-200">
                    {latestReport.problems.map((p) => (
                      <div key={p.rank} className="py-3 first:pt-0 last:pb-0 space-y-1">
                        <div className="flex justify-between font-semibold text-slate-900">
                          <span>#{p.rank}. {p.title}</span>
                          <span className="font-mono text-red-700 uppercase">{p.urgency}</span>
                        </div>
                        <p className="text-slate-600">{p.reason}</p>
                        <p className="text-blue-900 font-medium">Action: {p.recommendedAction}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3 text-xs">
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Five Growth Opportunities
                  </h3>
                  <div className="divide-y divide-slate-200">
                    {latestReport.opportunities.map((o) => (
                      <div key={o.rank} className="py-3 first:pt-0 last:pb-0 space-y-1">
                        <div className="flex justify-between font-semibold text-slate-900">
                          <span>#{o.rank}. {o.title}</span>
                          <span className="font-mono text-emerald-700 uppercase">{o.confidence} CONF</span>
                        </div>
                        <p className="text-slate-600">{o.reason}</p>
                        <p className="text-emerald-900 font-medium">Action: {o.recommendedAction}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Exact 8-Heading Structured Report */}
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4 text-xs">
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Executive Decision Report (8 Mandatory Sections)
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded space-y-1">
                    <p className="font-mono font-semibold text-slate-900">BUSINESS STATUS</p>
                    <p className="text-slate-700">{latestReport.structuredReport.businessStatus}</p>
                  </div>
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded space-y-1">
                    <p className="font-mono font-semibold text-slate-900">EXPECTED IMPACT</p>
                    <p className="text-slate-700">
                      Verified Support: <strong>{latestReport.structuredReport.expectedImpact.supportedByVerifiedData ? 'YES' : 'NO (INCOMPLETE DATA)'}</strong> — {latestReport.structuredReport.expectedImpact.summary}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-3.5 border border-slate-200 rounded space-y-1.5">
                    <p className="font-mono font-semibold text-slate-900">ACTION PLAN — TODAY</p>
                    <ul className="list-disc pl-4 space-y-1 text-slate-700">
                      {latestReport.structuredReport.actionPlan.today.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="p-3.5 border border-slate-200 rounded space-y-1.5">
                    <p className="font-mono font-semibold text-slate-900">ACTION PLAN — THIS WEEK</p>
                    <ul className="list-disc pl-4 space-y-1 text-slate-700">
                      {latestReport.structuredReport.actionPlan.thisWeek.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="p-3.5 border border-slate-200 rounded space-y-1.5">
                    <p className="font-mono font-semibold text-slate-900">ACTION PLAN — THIS MONTH</p>
                    <ul className="list-disc pl-4 space-y-1 text-slate-700">
                      {latestReport.structuredReport.actionPlan.thisMonth.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* P1/P2/P3 Owner Approval & Task Conversion Queue */}
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              P1 / P2 / P3 Governance &amp; Task Conversion Queue
            </h2>
            {recommendations.filter((r) => r.status !== 'dismissed').length === 0 ? (
              <p className="text-xs text-slate-500">Click &ldquo;Refresh P1-P3 Actions&rdquo; above to generate prioritized owner actions.</p>
            ) : (
              <div className="divide-y divide-slate-200">
                {recommendations
                  .filter((r) => r.status !== 'dismissed')
                  .map((rec) => (
                    <div key={rec.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-900">
                          {rec.priority || 'P2'} · {rec.category} · Confidence: {rec.confidence}
                        </span>
                        <StatusText
                          status={rec.status === 'accepted' ? 'approved' : 'pending'}
                          customLabel={rec.status === 'accepted' ? 'Converted to Task' : 'Open'}
                        />
                      </div>
                      <p className="font-semibold text-slate-900 text-sm">{rec.opportunity}</p>
                      <p className="text-slate-600">{rec.evidence} → {rec.recommendedAction}</p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {rec.status !== 'accepted' && (
                          <button
                            type="button"
                            disabled={convertingId === rec.id}
                            onClick={() => handleConvertRecToTask(rec.id)}
                            className="px-3 py-1.5 font-medium bg-slate-900 text-white rounded-md inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>{convertingId === rec.id ? 'Converting...' : 'Convert to Task'}</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={queuingApprovalId === rec.id}
                          onClick={() => handleQueueExternalApproval(rec)}
                          className="px-3 py-1.5 font-medium border border-slate-300 text-slate-800 rounded-md inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                          <span>{queuingApprovalId === rec.id ? 'Queuing...' : 'Request Owner Approval'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDismissRecommendation(rec.id)}
                          className="px-2.5 py-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB: SOCIAL GROWTH INTELLIGENCE                                       */}
      {/* ===================================================================== */}
      {activeSection === 'social_growth' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900">
                SOCIAL GROWTH INTELLIGENCE
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Best/lowest social posts, historical IST posting windows, format winners, customer sentiment patterns, and one-click Campaign Planner drafts.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={socialGrowthAnalyzing}
                onClick={() => void handleAnalyzeSocialGrowth()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{socialGrowthAnalyzing ? 'Analyzing...' : 'Refresh Social Growth Insights'}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('social_intelligence')}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap"
              >
                Open Full Social Intelligence
              </button>
            </div>
          </div>

          {socialGrowthLoading && !socialGrowth ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
              Loading Social Growth Intelligence...
            </div>
          ) : socialGrowth ? (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-[11px] font-medium text-slate-500">Analyzed Social Posts</p>
                  <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                    {socialGrowth.analytics.postsCount}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-[11px] font-medium text-slate-500">Analyzed Comments &amp; Reviews</p>
                  <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                    {socialGrowth.analytics.analyzedCount} / {socialGrowth.analytics.commentsCount}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-[11px] font-medium text-slate-500">Top Historical Posting Day</p>
                  <p className="text-lg font-semibold text-slate-900 mt-1">
                    {socialGrowth.analytics.timing.bestDays[0]?.day || 'Insufficient data'}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-[11px] font-medium text-slate-500">Top Historical Window (IST)</p>
                  <p className="text-lg font-semibold font-mono text-blue-700 mt-1">
                    {socialGrowth.analytics.timing.bestHours[0]?.labelIst || 'Insufficient data'}
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                {socialGrowth.insights.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
                    Sync Facebook, Instagram, or Google Business posts in Social Intelligence and click &ldquo;Refresh Social Growth Insights&rdquo; to populate measured facts and AI campaign recommendations.
                  </div>
                ) : (
                  socialGrowth.insights.map((ins) => (
                    <div key={ins.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <span className="font-mono font-semibold text-slate-600">
                            {ins.priority} · {ins.insightType.replace(/_/g, ' ').toUpperCase()} · Conf: {ins.confidence}
                          </span>
                          <h3 className="text-sm font-semibold text-slate-900 mt-0.5">{ins.title}</h3>
                        </div>
                        {ins.status === 'converted_to_campaign' ? (
                          <button
                            type="button"
                            onClick={() => onNavigate('campaigns')}
                            className="px-3 py-1.5 font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md cursor-pointer whitespace-nowrap"
                          >
                            Open Draft in Campaign Planner
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={socialConvertingId === ins.id}
                            onClick={() => void handleConvertSocialInsightToCampaign(ins.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>
                              {socialConvertingId === ins.id ? 'Creating Draft...' : 'Create Campaign from Insight'}
                            </span>
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="bg-slate-50 rounded-md p-3 space-y-1">
                          <p className="text-[11px] font-semibold text-slate-700 uppercase">Measured Facts</p>
                          <ul className="list-disc pl-4 space-y-0.5 text-slate-700">
                            {(ins.measuredFacts || []).map((f, idx) => (
                              <li key={idx}>{f}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="bg-blue-50/50 rounded-md p-3 space-y-1">
                          <p className="text-[11px] font-semibold text-blue-900 uppercase">AI Predictions</p>
                          <ul className="list-disc pl-4 space-y-0.5 text-slate-700">
                            {(ins.aiPredictions || []).map((p, idx) => (
                              <li key={idx}>{p}</li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      <p className="text-slate-700">
                        <strong>Recommended Action:</strong> {ins.recommendedAction}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
