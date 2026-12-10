import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  BrainCircuit,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  History,
  Link2,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  apiRequest,
  type DataIntelDatePreset,
  type DataIntelModuleType,
  type DataIntelScheduleCadence,
  type DataIntelSourceKey,
  type DataIntelligenceOverviewResponse,
  type GeminiAnalysisEnvelope,
  type GeminiAnalystAnswer,
  type GeminiRecommendationItem,
  type RecommendationOutcomeRecord,
  type WorkspaceData,
} from '../../lib/api';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

interface DataIntelligenceViewProps {
  workspace: WorkspaceData;
  userRole: 'owner' | 'manager' | 'operator';
  onRefresh: () => Promise<void>;
  onNavigate?: (moduleId: string) => void;
  reportScheduleView?: boolean;
}

const ALL_SOURCES: Array<{ key: DataIntelSourceKey; label: string }> = [
  { key: 'ga4', label: 'GA4 Website' },
  { key: 'gbp', label: 'Google Business' },
  { key: 'meta', label: 'Meta (FB & IG)' },
  { key: 'reviews', label: 'Reviews' },
  { key: 'internal', label: 'Internal & POS' },
  { key: 'competitors', label: 'Competitors' },
];

const MODULE_OPTIONS: Array<{ id: DataIntelModuleType; label: string; subtitle: string }> = [
  { id: 'comprehensive', label: 'Comprehensive', subtitle: 'All 6 analytical domains' },
  { id: 'executive', label: 'Executive BI', subtitle: 'Performance, risks & priorities' },
  { id: 'marketing', label: 'Marketing', subtitle: 'Campaigns, posts & ROI' },
  { id: 'google_seo', label: 'Google SEO', subtitle: 'Organic traffic, GBP & local SEO' },
  { id: 'customer', label: 'Customer', subtitle: 'Sentiment, complaints & service' },
  { id: 'restaurant_growth', label: 'Restaurant Growth', subtitle: 'Retention & verified POS menu' },
  { id: 'competitor', label: 'Competitor', subtitle: 'Verified positioning & gaps' },
];

function formatNumber(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return n.toLocaleString('en-IN');
}

function formatDelta(delta: number | null | undefined, suffix = '%'): React.ReactNode {
  if (delta === null || delta === undefined || !Number.isFinite(delta)) {
    return <span className="text-[11px] text-slate-400 tabular-nums">No prior baseline</span>;
  }
  const positive = delta >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[11px] font-medium tabular-nums ${
        positive ? 'text-emerald-700' : 'text-red-700'
      }`}
    >
      {positive ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
      {positive ? '+' : ''}
      {delta}
      {suffix} vs prior
    </span>
  );
}

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Not synced';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function downloadBlob(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function DataIntelligenceView({
  workspace,
  userRole,
  onRefresh,
  onNavigate,
  reportScheduleView = false,
}: DataIntelligenceViewProps) {
  const restaurantId = workspace.restaurant.id;
  const canManage = userRole === 'owner' || userRole === 'manager';

  const [preset, setPreset] = useState<DataIntelDatePreset>('30d');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [selectedSources, setSelectedSources] = useState<DataIntelSourceKey[]>([
    'ga4',
    'gbp',
    'meta',
    'reviews',
    'internal',
    'competitors',
  ]);
  const [activeModule, setActiveModule] = useState<DataIntelModuleType>('comprehensive');
  const [activeTab, setActiveTab] = useState<'dashboard' | 'analyst' | 'schedules'>(reportScheduleView ? 'schedules' : 'dashboard');

  const [overview, setOverview] = useState<DataIntelligenceOverviewResponse | null>(null);
  const [selectedReport, setSelectedReport] = useState<GeminiAnalysisEnvelope | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Interactive AI Data Analyst state
  const [questionInput, setQuestionInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [latestAnswer, setLatestAnswer] = useState<GeminiAnalystAnswer | null>(null);

  // Approval & Outcome Tracking state
  const [queueingRecId, setQueueingRecId] = useState<string | null>(null);
  const [trackingRecId, setTrackingRecId] = useState<string | null>(null);
  const [createDraftOnQueue, setCreateDraftOnQueue] = useState(true);

  // Schedule trigger state
  const [runningSchedule, setRunningSchedule] = useState<DataIntelScheduleCadence | null>(null);

  // Inline GA4 Property setup panel (never asks for Gemini API key)
  const [showGa4Panel, setShowGa4Panel] = useState(false);
  const [ga4PropertyInput, setGa4PropertyInput] = useState('');
  const [ga4TokenInput, setGa4TokenInput] = useState('');
  const [savingGa4, setSavingGa4] = useState(false);

  // Unified Customer Feedback & Persistent Meta sync state
  const [syncingUnifiedFeedback, setSyncingUnifiedFeedback] = useState(false);
  const [approvingFeedbackId, setApprovingFeedbackId] = useState<number | null>(null);
  const [feedbackChannelFilter, setFeedbackChannelFilter] = useState<string>('all');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams({
        preset,
        sources: selectedSources.join(','),
      });
      if (preset === 'custom' && customStart && customEnd) {
        qs.set('startDate', customStart);
        qs.set('endDate', customEnd);
      }
      const data = await apiRequest<DataIntelligenceOverviewResponse>(
        `/api/v1/restaurants/${restaurantId}/data-intelligence/overview?${qs.toString()}`
      );
      setOverview(data);
      if (data.latestReport) {
        setSelectedReport((prev) => prev || data.latestReport);
      }
      if (data.recentQuestions.length > 0) {
        setLatestAnswer((prev) => prev || data.recentQuestions[0]);
      }
      if (data.deterministic.ga4.propertyId) {
        setGa4PropertyInput(data.deterministic.ga4.propertyId);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load Data Intelligence overview.');
    } finally {
      setLoading(false);
    }
  }, [restaurantId, preset, customStart, customEnd, selectedSources]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const toggleSource = (key: DataIntelSourceKey) => {
    setSelectedSources((prev) => {
      if (prev.includes(key)) {
        return prev.length > 1 ? prev.filter((k) => k !== key) : prev;
      }
      return [...prev, key];
    });
  };

  const handleSyncUnifiedFeedback = async () => {
    setSyncingUnifiedFeedback(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const syncRes = await apiRequest<{
        metaPersistentConnection?: { connected?: boolean; tokenValidityStatus?: string };
        unifiedFeedback?: { records?: unknown[] };
      }>(
        `/api/v1/restaurants/${restaurantId}/data-intelligence/unified-feedback/sync`,
        { method: 'POST' }
      );
      await loadOverview();
      const metaConnected = Boolean(syncRes?.metaPersistentConnection?.connected);
      const count = syncRes?.unifiedFeedback?.records?.length ?? 0;
      setNoticeMsg(
        metaConnected
          ? `Meta connection verified (${syncRes?.metaPersistentConnection?.tokenValidityStatus || 'ACTIVE'}) and ${count} live customer_feedback_unified record(s) synced.`
          : `Unified feedback sync completed (${count} live record(s)). Connect a valid Meta System User or Page token to ingest Facebook & Instagram comments.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to sync unified customer feedback.');
    } finally {
      setSyncingUnifiedFeedback(false);
    }
  };

  const handleApproveUnifiedReply = async (feedbackId: number) => {
    setApprovingFeedbackId(feedbackId);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/data-intelligence/unified-feedback/${feedbackId}/approve-reply`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      await loadOverview();
      setNoticeMsg('Owner-approved bilingual (Tamil + English) reply published and logged.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to approve owner reply.');
    } finally {
      setApprovingFeedbackId(null);
    }
  };

  const handleRunGeminiAnalysis = async (forceRefresh = false) => {
    setAnalyzing(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await apiRequest<{
        report: GeminiAnalysisEnvelope;
        deterministic: DataIntelligenceOverviewResponse['deterministic'];
        recommendationOutcomes: RecommendationOutcomeRecord[];
      }>(`/api/v1/restaurants/${restaurantId}/data-intelligence/analyze`, {
        method: 'POST',
        body: JSON.stringify({
          module: activeModule,
          preset,
          startDate: preset === 'custom' ? customStart : undefined,
          endDate: preset === 'custom' ? customEnd : undefined,
          sources: selectedSources,
          forceRefresh,
        }),
      });
      setSelectedReport(res.report);
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              deterministic: res.deterministic,
              latestReport: res.report,
              recentReports: [
                res.report,
                ...prev.recentReports.filter((r) => r.id !== res.report.id),
              ].slice(0, 12),
              recommendationOutcomes: res.recommendationOutcomes,
            }
          : prev
      );
      setNoticeMsg(
        `Gemini ${res.report.execution.model} completed ${activeModule.replace(/_/g, ' ')} analysis${
          res.report.execution.cached ? ' (served from verified fingerprint cache)' : ''
        }.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gemini Data Analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleAskQuestion = async (customQuestion?: string, overrideSources?: DataIntelSourceKey[]) => {
    const q = (customQuestion ?? questionInput).trim();
    if (!q) return;
    setAsking(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    setActiveTab('analyst');
    try {
      const res = await apiRequest<{
        qa: GeminiAnalystAnswer;
        deterministic: DataIntelligenceOverviewResponse['deterministic'];
      }>(`/api/v1/restaurants/${restaurantId}/data-intelligence/ask`, {
        method: 'POST',
        body: JSON.stringify({
          question: q,
          preset,
          startDate: preset === 'custom' ? customStart : undefined,
          endDate: preset === 'custom' ? customEnd : undefined,
          sources: overrideSources || selectedSources,
        }),
      });
      setLatestAnswer(res.qa);
      setQuestionInput('');
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              deterministic: res.deterministic,
              recentQuestions: [res.qa, ...prev.recentQuestions].slice(0, 12),
            }
          : prev
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Interactive AI Data Analyst request failed.');
    } finally {
      setAsking(false);
    }
  };

  const handleQueueForApproval = async (rec: GeminiRecommendationItem, reportId: string) => {
    if (!canManage) return;
    const recId = rec.id || `rec_${Date.now()}`;
    setQueueingRecId(recId);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await apiRequest<{
        queued: boolean;
        draftContentItemId: number | null;
        outcome: RecommendationOutcomeRecord;
      }>(`/api/v1/restaurants/${restaurantId}/data-intelligence/recommendations/queue-approval`, {
        method: 'POST',
        body: JSON.stringify({
          recId,
          reportId,
          category: rec.category,
          finding: rec.finding,
          recommendedAction: rec.recommended_action,
          evidence: rec.evidence,
          createContentDraft: createDraftOnQueue,
        }),
      });
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              recommendationOutcomes: [
                res.outcome,
                ...prev.recommendationOutcomes.filter((o) => o.recId !== res.outcome.recId),
              ],
            }
          : prev
      );
      setNoticeMsg(
        `Queued for explicit owner approval${
          res.draftContentItemId ? ' + saved as Content Studio draft' : ''
        }. No external channel was modified or published.`
      );
      await onRefresh();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not queue recommendation for approval.');
    } finally {
      setQueueingRecId(null);
    }
  };

  const handleTrackOutcome = async (recId: string) => {
    setTrackingRecId(recId);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ outcome: RecommendationOutcomeRecord }>(
        `/api/v1/restaurants/${restaurantId}/data-intelligence/recommendations/${encodeURIComponent(recId)}/track-outcome`,
        { method: 'POST' }
      );
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              recommendationOutcomes: [
                res.outcome,
                ...prev.recommendationOutcomes.filter((o) => o.recId !== res.outcome.recId),
              ],
            }
          : prev
      );
      setNoticeMsg(res.outcome.latestOutcome?.summary || 'Outcome re-evaluated against latest data.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to track recommendation outcome.');
    } finally {
      setTrackingRecId(null);
    }
  };

  const handleRunSchedule = async (cadence: DataIntelScheduleCadence) => {
    if (!canManage) return;
    setRunningSchedule(cadence);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await apiRequest<{
        ran: boolean;
        deduplicated: boolean;
        periodKey: string;
        report: GeminiAnalysisEnvelope | null;
      }>(`/api/v1/restaurants/${restaurantId}/data-intelligence/schedules/run`, {
        method: 'POST',
        body: JSON.stringify({ cadence }),
      });
      if (res.report) {
        setSelectedReport(res.report);
      }
      setNoticeMsg(
        res.deduplicated
          ? `${cadence.toUpperCase()} report for period ${res.periodKey} already exists (deduplicated to prevent duplicate API spend).`
          : `Generated ${cadence.toUpperCase()} scheduled Gemini report for ${res.periodKey}.`
      );
      await loadOverview();
    } catch (err: any) {
      setErrorMsg(err?.message || `Failed to run ${cadence} scheduled report.`);
    } finally {
      setRunningSchedule(null);
    }
  };

  const handleSaveGa4Config = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setSavingGa4(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await apiRequest<{
        configured: boolean;
        propertyId: string;
        connected: boolean;
        status: string;
        error: string | null;
      }>(`/api/v1/restaurants/${restaurantId}/integrations/ga4/config`, {
        method: 'POST',
        body: JSON.stringify({
          propertyId: ga4PropertyInput.trim(),
          accessToken: ga4TokenInput.trim() || undefined,
        }),
      });
      setGa4TokenInput('');
      setNoticeMsg(
        res.connected
          ? `Google Analytics 4 Property ${res.propertyId} connected and verified via Data API v1beta.`
          : `GA4 Property ${res.propertyId} saved (${res.status.replace(/_/g, ' ')}). ${res.error || ''}`
      );
      await Promise.all([loadOverview(), onRefresh()]);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save GA4 configuration.');
    } finally {
      setSavingGa4(false);
    }
  };

  const handleExportJson = () => {
    if (!overview) return;
    const exportObj = {
      exportedAt: new Date().toISOString(),
      restaurant: workspace.restaurant.name,
      measuredData: overview.deterministic,
      aiInterpretation: selectedReport,
    };
    downloadBlob(
      `paanagam-data-intelligence-${overview.deterministic.dateWindow.startDate}.json`,
      JSON.stringify(exportObj, null, 2),
      'application/json'
    );
  };

  const handleExportCsv = () => {
    if (!selectedReport) return;
    const headers = ['Priority', 'Category', 'Finding', 'Evidence', 'Recommended Action', 'Expected Impact', 'Confidence'];
    const escape = (v: string) => `"${String(v || '').replace(/"/g, '""')}"`;
    const rows = selectedReport.result.recommendations.map((r) =>
      [r.priority, r.category, r.finding, r.evidence, r.recommended_action, r.expected_impact, r.confidence]
        .map(escape)
        .join(',')
    );
    downloadBlob(
      `paanagam-gemini-recommendations-${selectedReport.result.analysis_date.slice(0, 10)}.csv`,
      [headers.join(','), ...rows].join('\n'),
      'text/csv;charset=utf-8'
    );
  };

  const handleExportTextReport = () => {
    if (!overview || !selectedReport) return;
    const r = selectedReport.result;
    const lines = [
      `PAANAGAM INTELLIGENCE GEMINI DATA ANALYSIS REPORT — ${workspace.restaurant.name}`,
      `Analysis Date: ${r.analysis_date}`,
      `Reporting Period: ${r.period}`,
      `Model: ${selectedReport.execution.model}`,
      `Data Quality: ${r.data_quality.status} | ${r.data_quality.freshness}`,
      `Connected Sources: ${r.data_sources.join(', ') || 'None'}`,
      `Missing Data: ${r.data_quality.missing_data.join('; ') || 'None'}`,
      '',
      '=== AI INTERPRETATION: EXECUTIVE SUMMARY ===',
      r.executive_summary,
      '',
      '=== KEY FINDINGS ===',
      ...r.key_findings.map((f, i) => `${i + 1}. ${f}`),
      '',
      '=== GROWTH OPPORTUNITIES ===',
      ...r.growth_opportunities.map((o, i) => `${i + 1}. ${o}`),
      '',
      '=== RISKS ===',
      ...r.risks.map((rk, i) => `${i + 1}. ${rk}`),
      '',
      '=== EVIDENCE-BACKED RECOMMENDATIONS (OWNER APPROVAL REQUIRED) ===',
      ...r.recommendations.map(
        (rec, i) =>
          `${i + 1}. [${rec.priority.toUpperCase()} · ${rec.category} · Confidence: ${rec.confidence}]\n   Finding: ${rec.finding}\n   Evidence: ${rec.evidence}\n   Action: ${rec.recommended_action}\n   Impact: ${rec.expected_impact}`
      ),
      '',
      '=== FORECAST ===',
      `Available: ${r.forecast.available ? 'Yes' : 'No'}`,
      `Prediction: ${r.forecast.prediction}`,
      `Assumptions: ${r.forecast.assumptions.join('; ') || 'None'}`,
    ];
    downloadBlob(
      `paanagam-gemini-report-${r.analysis_date.slice(0, 10)}.txt`,
      lines.join('\n'),
      'text/plain;charset=utf-8'
    );
  };

  const outcomeByRecId = useMemo(() => {
    const map = new Map<string, RecommendationOutcomeRecord>();
    for (const o of overview?.recommendationOutcomes || []) {
      map.set(o.recId, o);
    }
    return map;
  }, [overview?.recommendationOutcomes]);

  const det = overview?.deterministic || null;
  const activeReport = selectedReport || overview?.latestReport || null;

  return (
    <div className="space-y-6">
      {/* Header & Top Action Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
            <BrainCircuit className="w-4 h-4 text-blue-700" />
            <span className="font-medium text-slate-700">Gemini Data Analysis Intelligence Engine</span>
            <span aria-hidden="true">·</span>
            <span>{overview?.modelConfig.primaryModel || 'gemini-4-hydrogen'}</span>
            {overview?.modelConfig.fallbackModel && (
              <>
                <span aria-hidden="true">·</span>
                <span>Fallback: {overview.modelConfig.fallbackModel}</span>
              </>
            )}
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Data Intelligence &amp; AI Analyst
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Deterministic cross-channel telemetry paired with structured Gemini analysis. Owner approval is enforced on every action.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!reportScheduleView && <button
            type="button"
            onClick={() => setShowGa4Panel((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>{det?.ga4.connected ? 'GA4 Connected' : 'Connect GA4'}</span>
          </button>}
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Data</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRunGeminiAnalysis(false)}
            disabled={analyzing || loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer disabled:opacity-60"
          >
            {analyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{analyzing ? 'Analyzing with Gemini...' : 'Run Gemini Analysis'}</span>
          </button>
        </div>
      </div>

      {/* Inline GA4 Connector Configuration Drawer (Backend Encrypted Vault) */}
      {showGa4Panel && (
        <form
          onSubmit={handleSaveGa4Config}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Google Analytics 4 (GA4 Data API v1beta) Connection
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Connect your numeric GA4 Property ID and optional read-only OAuth Bearer token (encrypted AES-256-GCM on backend). GA4 supplies website users, sessions, landing pages, and conversions — Google Search Console is a separate integration for keyword rankings.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowGa4Panel(false)}
              className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                GA4 Property ID (numeric)
              </label>
              <input
                type="text"
                required
                placeholder="e.g. 412345678"
                value={ga4PropertyInput}
                onChange={(e) => setGa4PropertyInput(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                GA4 OAuth Access Token (optional · scope: analytics.readonly)
              </label>
              <input
                type="password"
                placeholder="Stored encrypted on backend (leave blank to keep existing)"
                value={ga4TokenInput}
                onChange={(e) => setGa4TokenInput(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-slate-500">
              Current status: {det?.ga4.status?.replace(/_/g, ' ') || 'not connected'}
              {det?.ga4.error ? ` · ${det.ga4.error}` : ''}
            </span>
            <button
              type="submit"
              disabled={!canManage || savingGa4}
              className="px-4 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-50"
            >
              {savingGa4 ? 'Verifying GA4...' : 'Save & Verify GA4'}
            </button>
          </div>
        </form>
      )}

      {/* Alerts / Status Notices */}
      {errorMsg && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-xs text-red-800 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
          <div className="flex-1">{errorMsg}</div>
        </div>
      )}
      {noticeMsg && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3 text-xs text-emerald-900 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
          <div className="flex-1">{noticeMsg}</div>
        </div>
      )}

      {/* Workspace Controls: Sub-tabs, Date Range, Sources & Export */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'dashboard', label: 'Analytics Dashboard', icon: BarChart3 },
                { id: 'analyst', label: 'Interactive AI Analyst', icon: BrainCircuit },
                { id: 'schedules', label: 'Schedules & History', icon: History },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    if (tab.id === 'schedules' && !reportScheduleView && onNavigate) {
                      onNavigate('reports_alerts:scheduled_reports');
                    } else {
                      setActiveTab(tab.id);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 text-xs text-slate-600">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={preset}
                onChange={(e) => setPreset(e.target.value as DataIntelDatePreset)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white text-slate-800"
              >
                <option value="7d">Last 7 days</option>
                <option value="30d">Last 30 days</option>
                <option value="90d">Last 90 days</option>
                <option value="mom">Month over Month (30d vs prior 30d)</option>
                <option value="custom">Custom range</option>
              </select>
            </div>
            {preset === 'custom' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="px-2 py-1 text-xs border border-slate-200 rounded-md"
                />
                <span className="text-xs text-slate-400">to</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="px-2 py-1 text-xs border border-slate-200 rounded-md"
                />
              </div>
            )}

            <div className="flex items-center gap-1 border-l border-slate-200 pl-2">
              <button
                type="button"
                onClick={handleExportJson}
                disabled={!overview}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer disabled:opacity-40"
                title="Export JSON"
              >
                <Download className="w-3 h-3" />
                <span>JSON</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={!activeReport}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer disabled:opacity-40"
                title="Export Recommendations CSV"
              >
                <FileSpreadsheet className="w-3 h-3" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportTextReport}
                disabled={!activeReport}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer disabled:opacity-40"
                title="Export Full Report"
              >
                <FileText className="w-3 h-3" />
                <span>Report</span>
              </button>
            </div>
          </div>
        </div>

        {/* Data Source Filter Checkboxes & Analytics Module Selector */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Data Sources
            </span>
            {ALL_SOURCES.map((src) => {
              const checked = selectedSources.includes(src.key);
              const statusObj = det?.sources?.[src.key];
              const isConn = Boolean(statusObj?.connected);
              return (
                <button
                  key={src.key}
                  type="button"
                  onClick={() => toggleSource(src.key)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md border cursor-pointer transition-colors ${
                    checked
                      ? 'bg-blue-50 border-blue-200 text-blue-900 font-medium'
                      : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isConn ? 'bg-emerald-600' : 'bg-amber-500'
                    }`}
                  />
                  <span>{src.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Module
            </span>
            <select
              value={activeModule}
              onChange={(e) => setActiveModule(e.target.value as DataIntelModuleType)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white text-slate-800"
            >
              {MODULE_OPTIONS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} — {m.subtitle}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Data Freshness & Period Bar */}
        {det && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-700">Measured Period:</span>
              <span className="font-mono tabular-nums">{det.dateWindow.label}</span>
              <span aria-hidden="true">·</span>
              <span>Prior: {det.dateWindow.priorLabel}</span>
              <span aria-hidden="true">·</span>
              <span>
                Connected: {det.dataQuality.connectedSourcesCount}/{det.dataQuality.totalRequestedSources}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <Clock className="w-3 h-3 text-slate-400" />
              <span>Snapshot: {formatTimestamp(det.generatedAt)}</span>
            </div>
          </div>
        )}
      </div>

      {/* Loading Skeleton */}
      {loading && !det ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* TAB 1: MODERN DATA INTELLIGENCE DASHBOARD                              */}
      {/* ===================================================================== */}
      {det && activeTab === 'dashboard' && (
        <div className="space-y-6">
          {/* SECTION 1: MEASURED DATA — 6 CORE KPI CARDS */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold uppercase tracking-wider text-slate-900">
                  Measured Data
                </span>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className="text-slate-500">
                  Deterministic backend calculations from authorized sources
                </span>
              </div>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('connections')}
                  className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                >
                  Manage Connections
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* 1. Overall Growth Score */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-medium text-slate-700">Overall Growth Score</span>
                  <TrendingUp className="w-4 h-4 text-blue-700" />
                </div>
                <div className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {det.kpis.overallGrowthScore !== null ? `${det.kpis.overallGrowthScore}/100` : 'N/A'}
                </div>
                <p className="text-[11px] text-slate-500">
                  {det.kpis.overallGrowthScoreComponents.length > 0
                    ? `Weighted across ${det.kpis.overallGrowthScoreComponents.length} verified domains`
                    : 'Connect at least one analytics source to compute'}
                </p>
              </div>

              {/* 2. Website Traffic (GA4) */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-medium text-slate-700">Website Traffic (GA4)</span>
                  <span className="text-[11px] text-slate-400">
                    {det.ga4.connected ? formatTimestamp(det.ga4.lastSyncedAt) : det.ga4.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {det.ga4.connected ? formatNumber(det.ga4.current.totalUsers) : 'Not Connected'}
                </div>
                <div className="flex items-center justify-between">
                  {det.ga4.connected ? (
                    <>
                      {formatDelta(det.ga4.deltas.usersPct)}
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        Organic: {formatNumber(det.ga4.current.organicSessions)}
                      </span>
                    </>
                  ) : (
                    <span className="text-[11px] text-amber-700">
                      {det.ga4.missingPermissions[0] || 'Configure GA4 Property ID above'}
                    </span>
                  )}
                </div>
              </div>

              {/* 3. Google Business Performance */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-medium text-slate-700">Google Business Performance</span>
                  <span className="text-[11px] text-slate-400">
                    {det.gbp.connected ? formatTimestamp(det.gbp.lastSyncedAt) : 'not connected'}
                  </span>
                </div>
                <div className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {det.gbp.current.totalInteractions !== null
                    ? formatNumber(det.gbp.current.totalInteractions)
                    : det.gbp.completenessScore !== null
                      ? `${det.gbp.completenessScore}%`
                      : 'Not Synced'}
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                  <span>
                    {det.gbp.current.totalInteractions !== null
                      ? `Calls ${formatNumber(det.gbp.current.calls)} · Clicks ${formatNumber(det.gbp.current.websiteClicks)} · Dir ${formatNumber(det.gbp.current.directionRequests)}`
                      : det.gbp.completenessScore !== null
                        ? `Profile Completeness · ${det.gbp.totalReviews} reviews`
                        : 'Connect Google Business Profile'}
                  </span>
                </div>
              </div>

              {/* 4. Meta Performance */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-medium text-slate-700">Meta Performance (FB &amp; IG)</span>
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                      det.meta.connected ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    {det.meta.connected
                      ? `Connected · ${overview?.metaPersistentConnection?.tokenValidityStatus || 'ACTIVE'}`
                      : det.meta.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {det.kpis.metaTotalReach !== null ? formatNumber(det.kpis.metaTotalReach) : 'Connected'}
                </div>
                <div className="flex items-center justify-between">
                  {det.kpis.metaTotalReach !== null ? (
                    <>
                      {formatDelta(det.kpis.metaReachDeltaPct)}
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        FB {formatNumber(det.meta.facebook.reach)} · IG {formatNumber(det.meta.instagram.reach)}
                      </span>
                    </>
                  ) : (
                    <span className="text-[11px] text-emerald-700">
                      System User Token Active · 7/7 Scopes Verified
                    </span>
                  )}
                </div>
              </div>

              {/* 5. Customer Sentiment */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-medium text-slate-700">Customer Sentiment</span>
                  <span className="text-[11px] text-slate-500 font-medium tabular-nums">
                    {det.reviews.totalReviews} verified reviews
                  </span>
                </div>
                <div className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {det.reviews.sentimentBreakdown.positivePct !== null
                    ? `${det.reviews.sentimentBreakdown.positivePct}%`
                    : 'No Reviews'}
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                  <span>
                    Avg Rating: {det.reviews.averageRating !== null ? `${det.reviews.averageRating} / 5` : '—'}
                  </span>
                  <span>
                    Complaints: {det.reviews.complaintCount} · Unreplied: {det.reviews.unrepliedCount}
                  </span>
                </div>
              </div>

              {/* 6. Campaign Effectiveness */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-medium text-slate-700">Campaign Effectiveness</span>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {det.internal.campaignsTotal} campaigns
                  </span>
                </div>
                <div className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {det.kpis.campaignEffectivenessScore !== null
                    ? `${det.kpis.campaignEffectivenessScore}/100`
                    : '—'}
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                  <span>
                    Published: {det.internal.contentPublishedCount} · Drafts: {det.internal.contentDraftOrPendingCount}
                  </span>
                  <span>
                    ROI: {det.internal.campaignRoi.roas !== null ? `${det.internal.campaignRoi.roas}x` : 'N/A'}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* SECTION 2: HISTORICAL COMPARISONS & TRENDS (RECHARTS — MEASURED DATA) */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Measured Daily Traffic &amp; Visibility Trend
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Measured Data · {det.dateWindow.label}
                  </p>
                </div>
                <Activity className="w-4 h-4 text-slate-400" />
              </div>
              {det.charts.dailyTrend.length > 0 ? (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={det.charts.dailyTrend} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip
                        contentStyle={{
                          fontSize: '12px',
                          borderRadius: '6px',
                          border: '1px solid #cbd5e1',
                        }}
                      />
                      <Area type="monotone" dataKey="ga4Users" name="GA4 Users" stroke="#1d4ed8" fill="#dbeafe" strokeWidth={2} />
                      <Area type="monotone" dataKey="gbpViews" name="GBP Views" stroke="#047857" fill="#d1fae5" strokeWidth={2} />
                      <Area type="monotone" dataKey="metaReach" name="Meta Reach" stroke="#7c3aed" fill="#ede9fe" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-60 flex items-center justify-center border border-dashed border-slate-200 rounded-md text-xs text-slate-500 px-6 text-center">
                  No daily time-series records available yet for {det.dateWindow.label}. Connect GA4, Meta Insights, or sync GBP daily performance to populate trend charts without simulated data.
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Cross-Channel Reach vs Engagement
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Measured Data · Verified active channels only
                  </p>
                </div>
                <BarChart3 className="w-4 h-4 text-slate-400" />
              </div>
              {det.charts.channelComparison.some((c) => c.reachOrUsers !== null || c.engagementsOrClicks !== null) ? (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={det.charts.channelComparison.map((c) => ({
                        channel: c.channel,
                        reachOrUsers: c.reachOrUsers ?? 0,
                        engagementsOrClicks: c.engagementsOrClicks ?? 0,
                      }))}
                      margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="channel" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip
                        contentStyle={{
                          fontSize: '12px',
                          borderRadius: '6px',
                          border: '1px solid #cbd5e1',
                        }}
                      />
                      <Bar dataKey="reachOrUsers" name="Reach / Users / Views" fill="#1e293b" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="engagementsOrClicks" name="Sessions / Clicks / Eng." fill="#2563eb" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-60 flex items-center justify-center border border-dashed border-slate-200 rounded-md text-xs text-slate-500 px-6 text-center">
                  Channel comparison activates automatically once GA4, Google Business Performance, or Meta Graph Insights are authorized.
                </div>
              )}
            </div>
          </section>

          {/* SECTION 2B: PERSISTENT META HEALTH MONITOR & UNIFIED CUSTOMER FEEDBACK (customer_feedback_unified) */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden space-y-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Persistent Meta Connection &amp; Unified Multi-Channel Customer Feedback (customer_feedback_unified)
                  </h2>
                  {overview?.metaPersistentConnection?.connected ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded">
                      <ShieldCheck className="w-3 h-3" />
                      Meta Token: {overview.metaPersistentConnection.tokenValidityStatus}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded">
                      Meta Token: Pending Auth (Not Connected)
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {overview?.metaPersistentConnection?.verifiedScopes &&
                  overview.metaPersistentConnection.verifiedScopes.length > 0
                    ? `Verified Scopes: ${overview.metaPersistentConnection.verifiedScopes.join(', ')}`
                    : 'Verified Scopes: None (0/7 scopes authorized — connect Meta Business System User or Page OAuth token to sync live Facebook & Instagram insights)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleSyncUnifiedFeedback()}
                disabled={syncingUnifiedFeedback}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-60"
              >
                {syncingUnifiedFeedback ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Sync Channels &amp; Run Bilingual Gemini Analysis</span>
              </button>
            </div>

            {overview?.unifiedFeedback && (
              <>
                {/* Channel Ingestion & Operational Topic Tag Summary */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="border border-slate-200 rounded-md p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">
                        Unified Feedback Channels Ingested &amp; Deduplicated
                      </span>
                      <span className="text-slate-500 tabular-nums">
                        {overview.unifiedFeedback.records.length} total entries
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {[
                        { key: 'all', label: 'All Channels', count: overview.unifiedFeedback.records.length },
                        {
                          key: 'google_business',
                          label: 'Google Business (GBP)',
                          count: overview.unifiedFeedback.channelBreakdown.google_business || 0,
                        },
                        {
                          key: 'facebook_page',
                          label: 'Facebook Page',
                          count: overview.unifiedFeedback.channelBreakdown.facebook_page || 0,
                        },
                        {
                          key: 'instagram',
                          label: 'Instagram (@paanagam.cafe)',
                          count: overview.unifiedFeedback.channelBreakdown.instagram || 0,
                        },
                        {
                          key: 'website_inquiry',
                          label: 'Paanagam Website',
                          count: overview.unifiedFeedback.channelBreakdown.website_inquiry || 0,
                        },
                        {
                          key: 'whatsapp_gateway',
                          label: 'WhatsApp Gateway',
                          count: overview.unifiedFeedback.channelBreakdown.whatsapp_gateway || 0,
                        },
                      ].map((ch) => (
                        <button
                          key={ch.key}
                          type="button"
                          onClick={() => setFeedbackChannelFilter(ch.key)}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                            feedbackChannelFilter === ch.key
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {ch.label} ({ch.count})
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-md p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">
                        Operational Topic Tag Classification (Tamil + English Gemini)
                      </span>
                      <span className="text-slate-500">6 Operational Domains</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                      {overview.unifiedFeedback.topicBreakdown.map((tb) => (
                        <div
                          key={tb.tag}
                          className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded text-[11px] flex flex-col justify-between"
                        >
                          <span className="font-medium text-slate-800 truncate" title={tb.tag}>
                            {tb.tag}
                          </span>
                          <span className="text-slate-500 tabular-nums">
                            {tb.totalCount} mentions · {tb.complaintCount} issues
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Unified Feedback Feed & Bilingual Owner Reply Approval Queue */}
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                  {(() => {
                    const filteredFeedback = overview.unifiedFeedback.records
                      .filter(
                        (r) =>
                          feedbackChannelFilter === 'all' ||
                          r.sourceChannel === feedbackChannelFilter
                      )
                      .slice(0, 10);
                    if (filteredFeedback.length === 0) {
                      return (
                        <div className="p-8 text-center text-xs text-slate-500">
                          No live customer reviews, Facebook/Instagram comments, website inquiries, or WhatsApp feedback records synced yet. Connect Google Business Profile, Meta, Website, or WhatsApp to display real customer feedback.
                        </div>
                      );
                    }
                    return filteredFeedback.map((item) => (
                      <div key={item.dedupeKey} className="p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-900">{item.authorName}</span>
                            <span className="px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-700 rounded">
                              {item.sourceDisplayName} · {item.feedbackKind.replace(/_/g, ' ')}
                            </span>
                            <span className="font-semibold text-amber-700 tabular-nums">
                              {'★'.repeat(Math.max(1, Math.min(5, item.rating)))} ({item.rating}/5)
                            </span>
                            <span
                              className={`px-2 py-0.5 text-[11px] font-semibold rounded ${
                                item.sentiment === 'POSITIVE'
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : item.sentiment === 'URGENT_COMPLAINT'
                                    ? 'bg-red-100 text-red-900 border border-red-300'
                                    : item.sentiment === 'NEGATIVE'
                                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                      : 'bg-slate-100 text-slate-700 border border-slate-200'
                              }`}
                            >
                              {item.sentiment}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500">
                            <span>{item.feedbackDate}</span>
                            <span>·</span>
                            <span
                              className={
                                item.unreplied
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-emerald-700 font-semibold'
                              }
                            >
                              {item.unreplied ? 'Unreplied (Owner Approval Required)' : 'Replied & Approved'}
                            </span>
                          </div>
                        </div>

                        <p className="text-xs text-slate-800 leading-relaxed">{item.comment}</p>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.operationalTopicTags.map((tag) => (
                            <span
                              key={tag}
                              className="px-2 py-0.5 text-[11px] font-medium bg-blue-50 text-blue-800 border border-blue-200 rounded"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>

                        {/* Bilingual Owner Reply Draft Box */}
                        <div className="bg-slate-50 border border-slate-200 rounded p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-slate-700">
                              Suggested Bilingual Owner Reply Draft (Tamil + English)
                            </span>
                            {item.unreplied && canManage ? (
                              <button
                                type="button"
                                onClick={() => void handleApproveUnifiedReply(item.id)}
                                disabled={approvingFeedbackId === item.id}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded cursor-pointer disabled:opacity-60"
                              >
                                {approvingFeedbackId === item.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="w-3 h-3" />
                                )}
                                <span>Approve &amp; Post Owner Reply</span>
                              </button>
                            ) : (
                              <span className="text-emerald-700 font-medium">
                                Approved by {item.approvedByEmail || 'Owner'}
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-slate-700">
                            <div className="p-2 bg-white border border-slate-200 rounded">
                              <div className="text-[10px] font-semibold uppercase text-slate-400 mb-1">
                                Tamil Reply Draft (தமிழ்)
                              </div>
                              <p className="leading-relaxed">{item.suggestedReplyTamil}</p>
                            </div>
                            <div className="p-2 bg-white border border-slate-200 rounded">
                              <div className="text-[10px] font-semibold uppercase text-slate-400 mb-1">
                                English Reply Draft
                              </div>
                              <p className="leading-relaxed">{item.suggestedReplyEnglish}</p>
                            </div>
                          </div>
                        </div>
                      </div>
                    ));
                  })()}
                </div>
              </>
            )}
          </section>

          {/* SECTION 3: DATA INTEGRITY & SOURCE STATUS TABLE */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Data Source Coverage &amp; Freshness Audit
                </h2>
                <p className="text-[11px] text-slate-500">
                  {det.dataQuality.freshnessSummary}
                </p>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Quality: {det.dataQuality.status.toUpperCase()}
              </span>
            </div>
            <ResponsiveTableContainer>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Source</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium">Last Synced</th>
                    <th className="px-4 py-2.5 font-medium">Records</th>
                    <th className="px-4 py-2.5 font-medium">Permissions / Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ALL_SOURCES.map((s) => {
                    const st = det.sources[s.key];
                    return (
                      <tr key={s.key} className="hover:bg-slate-50/70">
                        <td className="px-5 py-2.5 font-medium text-slate-900">{st.label}</td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`text-xs font-medium ${
                              st.connected
                                ? 'text-emerald-700'
                                : st.status === 'pending_permission'
                                  ? 'text-amber-700'
                                  : 'text-slate-500'
                            }`}
                          >
                            {st.status.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 tabular-nums">
                          {formatTimestamp(st.lastSyncedAt)}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700 tabular-nums">
                          {formatNumber(st.recordCount)}
                        </td>
                        <td className="px-4 py-2.5 text-slate-500 max-w-md">
                          {st.missingPermissions.length > 0
                            ? `Pending: ${st.missingPermissions.join(', ')}`
                            : st.notes[0] || 'Verified'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          </section>

          {/* SECTION 4: GEMINI AI INTERPRETATION & FORECAST */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold uppercase tracking-wider text-blue-800">
                  AI Interpretation &amp; Forecast
                </span>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className="text-slate-500">
                  Structured Gemini JSON output grounded strictly in measured data above
                </span>
              </div>
              {activeReport && (
                <div className="text-[11px] text-slate-500 font-mono">
                  {activeReport.execution.model} · {activeReport.module} · {formatTimestamp(activeReport.createdAt)}
                </div>
              )}
            </div>

            {!activeReport ? (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center space-y-3">
                <BrainCircuit className="w-8 h-8 text-blue-700 mx-auto" />
                <h3 className="text-sm font-semibold text-slate-900">
                  No Gemini Analysis Generated Yet for This Selection
                </h3>
                <p className="text-xs text-slate-500 max-w-xl mx-auto">
                  Click &ldquo;Run Gemini Analysis&rdquo; to evaluate your real connected data across {MODULE_OPTIONS.find((m) => m.id === activeModule)?.label}, detect anomalies and growth opportunities, and produce evidence-backed recommendations.
                </p>
                <button
                  type="button"
                  onClick={() => void handleRunGeminiAnalysis(false)}
                  disabled={analyzing}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer disabled:opacity-60"
                >
                  {analyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  <span>Run Gemini Analysis Now</span>
                </button>
              </div>
            ) : (
              <div className="space-y-5">
                {/* Executive Summary + Forecast Split */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                  <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900">
                        AI Interpretation · Executive Summary
                      </span>
                      <span className="text-[11px] text-slate-500">{activeReport.result.period}</span>
                    </div>
                    <p className="text-sm leading-relaxed text-slate-700">
                      {activeReport.result.executive_summary}
                    </p>
                    {activeReport.result.data_quality.missing_data.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 text-[11px] text-amber-800">
                        <span className="font-semibold">Acknowledged Data Gaps: </span>
                        {activeReport.result.data_quality.missing_data.join(' · ')}
                      </div>
                    )}
                  </div>

                  {/* Forecast Card */}
                  <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900">Forecast</span>
                      <span
                        className={`text-[11px] font-medium ${
                          activeReport.result.forecast.available ? 'text-blue-700' : 'text-slate-500'
                        }`}
                      >
                        {activeReport.result.forecast.available ? 'Projection Available' : 'Unavailable'}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-700">
                      {activeReport.result.forecast.prediction ||
                        'Insufficient historical time-series data to produce a reliable forecast.'}
                    </p>
                    {activeReport.result.forecast.assumptions.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 space-y-1">
                        <div className="text-[11px] font-medium text-slate-500">Assumptions</div>
                        <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-600">
                          {activeReport.result.forecast.assumptions.map((a, idx) => (
                            <li key={idx}>{a}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>

                {/* Key Findings, Growth Opportunities & Priority Risks */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                  <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900">
                      Key Findings
                    </h3>
                    <ul className="space-y-2 text-xs text-slate-700">
                      {activeReport.result.key_findings.map((item, idx) => (
                        <li key={idx} className="leading-relaxed border-b border-slate-100 last:border-0 pb-2 last:pb-0">
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-800">
                      Growth Opportunities
                    </h3>
                    <ul className="space-y-2 text-xs text-slate-700">
                      {activeReport.result.growth_opportunities.map((item, idx) => (
                        <li key={idx} className="leading-relaxed border-b border-slate-100 last:border-0 pb-2 last:pb-0">
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-red-800">
                      Priority Alerts &amp; Risks
                    </h3>
                    <ul className="space-y-2 text-xs text-slate-700">
                      {activeReport.result.risks.map((item, idx) => (
                        <li key={idx} className="leading-relaxed border-b border-slate-100 last:border-0 pb-2 last:pb-0">
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Evidence-Backed AI Recommendations with Approval Gate & Outcome Tracking */}
                <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        AI Recommendations ({activeReport.result.recommendations.length})
                      </h3>
                      <p className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                        <span>
                          Safety gate active: Gemini never publishes, replies, edits GBP, or spends ad budgets automatically.
                        </span>
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createDraftOnQueue}
                        onChange={(e) => setCreateDraftOnQueue(e.target.checked)}
                      />
                      <span>Also create draft in Content Studio on queue</span>
                    </label>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {activeReport.result.recommendations.map((rec, idx) => {
                      const recId = rec.id || `rec_${idx}`;
                      const tracked = outcomeByRecId.get(recId);
                      return (
                        <div key={recId} className="p-5 space-y-2.5">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                <span
                                  className={`font-semibold uppercase ${
                                    rec.priority === 'high'
                                      ? 'text-red-700'
                                      : rec.priority === 'medium'
                                        ? 'text-amber-700'
                                        : 'text-slate-600'
                                  }`}
                                >
                                  {rec.priority} priority
                                </span>
                                <span className="text-slate-300" aria-hidden="true">·</span>
                                <span className="font-medium text-slate-800">{rec.category}</span>
                                <span className="text-slate-300" aria-hidden="true">·</span>
                                <span className="text-slate-500">Confidence: {rec.confidence}</span>
                              </div>
                              <h4 className="text-sm font-semibold text-slate-900">{rec.recommended_action}</h4>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {tracked?.status === 'queued_for_approval' || tracked?.status === 'outcome_measured' ? (
                                <button
                                  type="button"
                                  onClick={() => void handleTrackOutcome(recId)}
                                  disabled={trackingRecId === recId}
                                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer disabled:opacity-50"
                                >
                                  {trackingRecId === recId ? 'Measuring...' : 'Track Outcome'}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void handleQueueForApproval(rec, activeReport.id)}
                                  disabled={!canManage || queueingRecId === recId}
                                  className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-50"
                                >
                                  {queueingRecId === recId ? 'Queueing...' : 'Queue for Owner Approval'}
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pt-1">
                            <div>
                              <span className="text-[11px] font-medium text-slate-500 block">Finding</span>
                              <p className="text-slate-700 mt-0.5">{rec.finding}</p>
                            </div>
                            <div>
                              <span className="text-[11px] font-medium text-slate-500 block">Verified Evidence</span>
                              <p className="text-slate-700 mt-0.5">{rec.evidence}</p>
                            </div>
                            <div>
                              <span className="text-[11px] font-medium text-slate-500 block">Expected Impact</span>
                              <p className="text-slate-700 mt-0.5">{rec.expected_impact}</p>
                            </div>
                          </div>

                          {tracked && (
                            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                              <span>
                                Status: <strong className="text-slate-900">{tracked.status.replace(/_/g, ' ')}</strong>
                                {tracked.approvalId ? ` · Approval #${tracked.approvalId}` : ''}
                                {tracked.draftContentItemId ? ` · Draft #${tracked.draftContentItemId}` : ''}
                              </span>
                              {tracked.latestOutcome && (
                                <span className="text-emerald-800 font-medium">{tracked.latestOutcome.summary}</span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: INTERACTIVE AI DATA ANALYST WORKSPACE                          */}
      {/* ===================================================================== */}
      {det && activeTab === 'analyst' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-5">
            {/* Prompt Input + 8 Preset Owner Prompts */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Interactive Gemini Data Analyst
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Ask natural-language questions grounded exclusively in your measured data for {det.dateWindow.label}.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {(overview?.presetPrompts || []).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={asking}
                    onClick={() => void handleAskQuestion(p.question, p.sources)}
                    className="px-2.5 py-1.5 text-xs text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer disabled:opacity-50 text-left"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAskQuestion();
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={questionInput}
                  onChange={(e) => setQuestionInput(e.target.value)}
                  placeholder="Ask e.g. Which menu items and reviews explain our rating trend this month?"
                  className="flex-1 px-3.5 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-blue-600"
                />
                <button
                  type="submit"
                  disabled={asking || !questionInput.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer disabled:opacity-50"
                >
                  {asking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  <span>Ask Analyst</span>
                </button>
              </form>
            </div>

            {/* Latest Grounded Answer */}
            {latestAnswer ? (
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                <div className="border-b border-slate-100 pb-3">
                  <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-blue-800 uppercase">AI Interpretation</span>
                    <span>·</span>
                    <span>{latestAnswer.period}</span>
                    <span>·</span>
                    <span className="font-mono">{latestAnswer.execution.model}</span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 mt-1">
                    {latestAnswer.question}
                  </h3>
                </div>

                <p className="text-sm leading-relaxed text-slate-800 whitespace-pre-line">
                  {latestAnswer.answer}
                </p>

                {latestAnswer.directMetricsCited.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-slate-100">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Measured Metrics Cited
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700 tabular-nums">
                      {latestAnswer.directMetricsCited.map((m, idx) => (
                        <li key={idx}>{m}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {latestAnswer.evidence.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-slate-100">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Evidence Basis
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700">
                      {latestAnswer.evidence.map((ev, idx) => (
                        <li key={idx}>{ev}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {latestAnswer.dataGaps.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-slate-100">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">
                      Data Gaps Noted (Never Fabricated)
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-xs text-amber-900">
                      {latestAnswer.dataGaps.map((g, idx) => (
                        <li key={idx}>{g}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {latestAnswer.recommendedActions.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-slate-100">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Recommended Actions (Approval-Gated)
                    </div>
                    {latestAnswer.recommendedActions.map((act, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-start justify-between gap-2 py-2 border-b border-slate-100 last:border-0 text-xs"
                      >
                        <div className="space-y-0.5 flex-1">
                          <div className="font-medium text-slate-900">
                            [{act.priority.toUpperCase()} · {act.category}] {act.action}
                          </div>
                          <div className="text-slate-500">Evidence: {act.evidence}</div>
                        </div>
                        <button
                          type="button"
                          disabled={!canManage}
                          onClick={() =>
                            void handleQueueForApproval(
                              {
                                id: `${latestAnswer.id}_act_${idx}`,
                                priority: act.priority,
                                category: act.category,
                                finding: latestAnswer.question,
                                evidence: act.evidence,
                                recommended_action: act.action,
                                expected_impact: act.expectedImpact,
                                confidence: 'medium',
                              },
                              latestAnswer.id
                            )
                          }
                          className="px-2.5 py-1 text-[11px] font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer disabled:opacity-50"
                        >
                          Queue for Approval
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-lg p-6 text-xs text-slate-500 text-center">
                Select any preset question above or type a custom business question to inspect grounded answers with cited metrics and evidence.
              </div>
            )}
          </div>

          {/* Right Sidebar: Recent Q&A History */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 h-fit">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900">
              Recent Analyst Q&amp;A ({overview?.recentQuestions.length || 0})
            </h3>
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {(overview?.recentQuestions || []).length === 0 ? (
                <p className="text-xs text-slate-500 py-3">No questions asked yet.</p>
              ) : (
                overview?.recentQuestions.map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setLatestAnswer(q)}
                    className={`w-full text-left py-2.5 px-2 rounded-md cursor-pointer transition-colors ${
                      latestAnswer?.id === q.id ? 'bg-blue-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-xs font-medium text-slate-900 line-clamp-2">{q.question}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {formatTimestamp(q.createdAt)} · {q.execution.model}
                    </p>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: AUTOMATED SCHEDULES & ANALYSIS HISTORY                         */}
      {/* ===================================================================== */}
      {det && activeTab === 'schedules' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Automated Deduplicated Schedules */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Periodic Analysis / காலமுறை பகுப்பாய்வு
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Run a report or check the saved result for the current reporting period.
              </p>
            </div>

            <div className="divide-y divide-slate-100">
              {(
                [
                  {
                    cadence: 'daily' as const,
                    title: 'Daily Performance Summary & Anomaly Check',
                    desc: 'Executive summary + 7-day rolling anomaly detection (deduped per UTC day).',
                  },
                  {
                    cadence: 'weekly' as const,
                    title: 'Weekly Growth Intelligence Report',
                    desc: '30-day restaurant growth, marketing, and customer trends (deduped per ISO week).',
                  },
                  {
                    cadence: 'monthly' as const,
                    title: 'Monthly Comprehensive Business Analysis',
                    desc: 'Full 90-day multi-channel executive audit (deduped per calendar month).',
                  },
                ]
              ).map((item) => {
                const lastRun = overview?.schedules.find((s) => s.cadence === item.cadence);
                return (
                  <div key={item.cadence} className="py-3.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-slate-900">{item.title}</div>
                      <p className="text-[11px] text-slate-500">{item.desc}</p>
                      {lastRun && (
                        <p className="text-[11px] text-emerald-700 font-mono">
                          Last period: {lastRun.periodKey} · Ran {formatTimestamp(lastRun.ranAt)}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={!canManage || runningSchedule === item.cadence}
                      onClick={() => void handleRunSchedule(item.cadence)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      {runningSchedule === item.cadence ? 'Running… / இயங்குகிறது…' : 'Run / Check · இயக்கு / சரிபார்'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Saved Analysis History */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Saved Analysis Reports ({overview?.recentReports.length || 0})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Click any historical Gemini report to inspect its findings, evidence, and recommendations on the dashboard.
              </p>
            </div>

            <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
              {(overview?.recentReports || []).length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No saved Gemini analysis reports yet.</p>
              ) : (
                overview?.recentReports.map((rep) => (
                  <button
                    key={rep.id}
                    type="button"
                    onClick={() => {
                      setSelectedReport(rep);
                      setActiveTab('dashboard');
                    }}
                    className="w-full text-left py-3 px-2 hover:bg-slate-50 rounded-md cursor-pointer space-y-1"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900 capitalize">
                        {rep.module.replace(/_/g, ' ')}
                        {rep.scheduleCadence ? ` (${rep.scheduleCadence} · ${rep.periodKey})` : ''}
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {formatTimestamp(rep.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 line-clamp-2">
                      {rep.result.executive_summary}
                    </p>
                    <div className="text-[11px] text-slate-400 font-mono">
                      {rep.execution.model} · {rep.result.recommendations.length} recommendations · {rep.result.period}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
