import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCopy,
  Download,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

type MakeAuthMode = 'hmac_and_bearer' | 'header_token' | 'hmac_sha256';
type MakeScenarioStatus = 'not_configured' | 'draft' | 'active' | 'paused' | 'error';
type MakePublishPlatform = 'facebook' | 'instagram' | 'google_business';

interface MakeExecutionJobRecord {
  jobId: string;
  outletId: string;
  idempotencyKey: string;
  jobType: 'connection_test' | 'social_publish' | 'analytics_collect' | 'daily_6am_batch';
  contentQueueItemId: string | null;
  status: 'queued' | 'dispatched' | 'dry_run_passed' | 'succeeded' | 'failed' | 'blocked';
  dryRun: boolean;
  targetPlatforms: MakePublishPlatform[];
  scheduledForIst: string | null;
  httpStatus: number | null;
  postIds: Partial<Record<MakePublishPlatform, string>>;
  creditsEstimated: number;
  creditsReported: number | null;
  retryCount: number;
  maxRetries: number;
  errorMessage: string | null;
  payloadSummary: string;
  createdAt: string;
  completedAt: string | null;
}

interface MakeWorkspaceResponse {
  ok: boolean;
  outletId: string;
  config: {
    id: string;
    outletId: string;
    webhookConfigured: boolean;
    webhookUrlMasked: string | null;
    webhookUrl: string;
    analyticsWebhookUrl: string;
    authMode: MakeAuthMode;
    hasWebhookAuthToken: boolean;
    authTokenPreview: string | null;
    authTokenMatchesScenarioId?: boolean;
    hasCallbackSecret: boolean;
    callbackSecretPreview: string | null;
    scenarioId: string;
    scenarioName: string;
    scenarioStatus: MakeScenarioStatus;
    activeScenariosCount: number;
    analyticsScenarioActive: boolean;
    autoDaily6AmIstEnabled: boolean;
    preferredDailyLanguage: 'bilingual' | 'ta' | 'en' | 'tanglish';
    defaultTargetPlatforms: MakePublishPlatform[];
    freeTier: {
      planName: string;
      creditsMonthKey: string;
      creditsUsedThisMonth: number;
      monthlyCreditsLimit: number;
      creditsRemaining: number;
      usagePct: number;
      activeScenariosCount: number;
      maxActiveScenarios: number;
      minPollingIntervalMinutes: number;
      paidPlanRequiredFeatures: string[];
    };
    lastSuccessfulExecutionAt: string | null;
    lastSuccessfulJobId: string | null;
    lastDailyBatchIstDate: string | null;
    lastErrorAt: string | null;
    lastErrorMessage: string | null;
    updatedAt: string;
  };
  scheduler?: {
    enabled: boolean;
    status: string;
    istDate: string;
    lastSuccessfulIstDate: string | null;
    failedAt: string | null;
    leaseExpiresAt: string | null;
    schedule: string;
    retryIntervalMinutes: number;
    requiresHumanApproval: boolean;
  };
  scenarioReadiness: {
    webhookConfigured: boolean;
    callbackAuthConfigured: boolean;
    lastDryRunPassed: boolean;
    approvedPostsReadyCount: number;
    pendingApprovalCount: number;
    publishedCount: number;
    overallReady: boolean;
  };
  executionHistory: MakeExecutionJobRecord[];
  errorLogs: MakeExecutionJobRecord[];
  analyticsRecords: Array<{
    id: string;
    platform: MakePublishPlatform;
    externalPostId: string;
    language: string;
    impressions: number;
    reach: number;
    likes: number;
    comments: number;
    shares: number;
    clicks: number;
    engagementTotal: number;
    engagementRatePct: number | null;
    collectedAt: string;
  }>;
  performanceInsights: {
    hasObservedData: boolean;
    totalPostsAnalyzed: number;
    totalObservedReach: number;
    totalObservedEngagements: number;
    topLanguage: string;
    topPlatform: string | null;
    bestIstWindows: string[];
    winningHooks: string[];
    topThemes: string[];
    promptGuidanceSummary: string;
  };
  approvedQueue: Array<{
    id: string;
    title: string;
    language: string;
    hook?: string | null;
    scheduledForIst?: string | null;
    targetPlatforms?: MakePublishPlatform[];
    lastDryRunJobId?: string | null;
    makeJobId?: string | null;
  }>;
  blueprintsBundle: {
    freePlanDesignNotes: {
      maxActiveScenarios: number;
      monthlyCreditsLimit: number;
      estimatedDailyCreditBurn: string;
      paidFeaturesAvoided: string[];
    };
    setupInstructions: string[];
    connectionMappings: Array<{
      module: string;
      connectionType: string;
      requiredScopes?: string[];
      targetEndpoint?: string;
    }>;
    blueprints: {
      socialPublishRouter: Record<string, unknown>;
      analyticsCollector: Record<string, unknown>;
    };
  };
}

export interface MakeAutomationModuleProps {
  restaurantId?: number;
  outletId?: string;
  canManage?: boolean;
  onRefreshGrowth?: () => Promise<void> | void;
}

const MAKE_WEBHOOK_PLACEHOLDER = 'https://hook.eu2.make.com/...';

const cardClass =
  'rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#231812] p-4';

function formatIstTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function downloadJsonFile(filename: string, obj: unknown) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function MakeAutomationModule({
  restaurantId = 1,
  outletId = 'valayapatty-main',
  canManage = true,
  onRefreshGrowth,
}: MakeAutomationModuleProps) {
  const [data, setData] = useState<MakeWorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: 'success' | 'error' | 'info'; text: string } | null>(null);

  // Config inputs
  const [webhookUrl, setWebhookUrl] = useState('');
  const [analyticsWebhookUrl, setAnalyticsWebhookUrl] = useState('');
  const [authMode, setAuthMode] = useState<MakeAuthMode>('hmac_and_bearer');
  const [webhookAuthToken, setWebhookAuthToken] = useState('');
  const [scenarioId, setScenarioId] = useState('');
  const [scenarioName, setScenarioName] = useState('');
  const [scenarioStatus, setScenarioStatus] = useState<MakeScenarioStatus>('not_configured');
  const [activeScenariosCount, setActiveScenariosCount] = useState(0);
  const [autoDaily6Am, setAutoDaily6Am] = useState(false);
  const [preferredLanguage, setPreferredLanguage] = useState<'bilingual' | 'ta' | 'en' | 'tanglish'>('bilingual');
  const [targetPlatforms, setTargetPlatforms] = useState<MakePublishPlatform[]>([]);

  const [issuedSecretOnce, setIssuedSecretOnce] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [generatingBatch, setGeneratingBatch] = useState(false);
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);
  const [activeLogTab, setActiveLogTab] = useState<'history' | 'errors' | 'analytics' | 'blueprints'>('history');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const workspaceRequest = useRef<AbortController | null>(null);
  const scope = JSON.stringify([restaurantId, outletId]);
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const workspaceReady = Boolean(data && loadedScope === scope && !loading && !errorMsg);
  const loadWorkspace = useCallback(async () => {
    workspaceRequest.current?.abort();
    const request = new AbortController();
    workspaceRequest.current = request;
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams({
        restaurantId: String(restaurantId),
        outletId,
      });
      const res = await apiRequest<MakeWorkspaceResponse>(`/api/v1/pbos/make/workspace?${qs.toString()}`, { signal: request.signal });
      if (request.signal.aborted) return;
      setData(res);
      setLoadedScope(scope);
      setWebhookUrl(res.config.webhookUrl || '');
      setAnalyticsWebhookUrl(res.config.analyticsWebhookUrl || '');
      setAuthMode(res.config.authMode);
      setScenarioId(res.config.scenarioId || '');
      setScenarioName(res.config.scenarioName || '');
      setScenarioStatus(res.config.scenarioStatus);
      setActiveScenariosCount(res.config.activeScenariosCount);
      setAutoDaily6Am(res.config.autoDaily6AmIstEnabled);
      setPreferredLanguage(res.config.preferredDailyLanguage);
      setTargetPlatforms(res.config.defaultTargetPlatforms);
    } catch (err: any) {
      if (!request.signal.aborted) setErrorMsg(err?.message || 'Unable to load Make.com Automation workspace.');
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, [restaurantId, outletId, scope]);

  useEffect(() => {
    void loadWorkspace();
    return () => workspaceRequest.current?.abort();
  }, [loadWorkspace]);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 2000);
    } catch {
      setBanner({ kind: 'error', text: 'Clipboard access blocked; please copy manually.' });
    }
  };

  const togglePlatform = (plat: MakePublishPlatform) => {
    setTargetPlatforms((prev) =>
      prev.includes(plat) ? prev.filter((p) => p !== plat) : [...prev, plat]
    );
  };

  const handleSaveConfig = async (rotateSecret = false) => {
    if (!canManage || !workspaceReady) return;
    if (!targetPlatforms.length) { setBanner({ kind: 'error', text: 'Select the intended target channels explicitly before saving.' }); return; }
    setSaving(true);
    setBanner(null);
    try {
      const payload: Record<string, unknown> = {
        outletId,
        analyticsWebhookUrl: analyticsWebhookUrl.trim(),
        authMode,
        scenarioId: scenarioId.trim(),
        scenarioName: scenarioName.trim(),
        scenarioStatus,
        activeScenariosCount,
        autoDaily6AmIstEnabled: autoDaily6Am,
        preferredDailyLanguage: preferredLanguage,
        defaultTargetPlatforms: targetPlatforms,
        rotateCallbackSecret: rotateSecret,
      };
      if (webhookUrl.trim()) {
        payload.webhookUrl = webhookUrl.trim();
      }
      const trimmedToken = webhookAuthToken.trim();
      const trimmedScenarioId = scenarioId.trim();
      if (trimmedToken && trimmedScenarioId && trimmedToken === trimmedScenarioId) {
        setBanner({
          kind: 'error',
          text: `Outbound Webhook Auth Token must not be set to the Make Scenario ID (${trimmedScenarioId}). Leave it blank or enter a separate secret token.`,
        });
        setSaving(false);
        return;
      }
      if (trimmedToken) {
        payload.webhookAuthToken = trimmedToken;
      }
      const res = await apiRequest<{
        ok: boolean;
        issuedCallbackSecretOnce?: string;
        paidPlanWarning?: string;
      }>('/api/v1/pbos/make/config', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setWebhookAuthToken('');
      if (res.issuedCallbackSecretOnce) {
        setIssuedSecretOnce(res.issuedCallbackSecretOnce);
      }
      setBanner({
        kind: res.paidPlanWarning ? 'info' : 'success',
        text: res.paidPlanWarning
          ? `Configuration saved. Free Plan notice: ${res.paidPlanWarning}`
          : rotateSecret
            ? 'Make Callback Secret rotated. Copy it into your Make HTTP Callback module now.'
            : 'Make.com automation settings saved securely.',
      });
      await loadWorkspace();
      await onRefreshGrowth?.();
    } catch (err: any) {
      setBanner({ kind: 'error', text: err?.message || 'Failed to save Make configuration.' });
    } finally {
      setSaving(false);
    }
  };

  const handleClearAuthToken = async () => {
    if (!canManage || !workspaceReady) return;
    setSaving(true);
    setBanner(null);
    try {
      await apiRequest<{ ok: boolean }>('/api/v1/pbos/make/config', {
        method: 'PATCH',
        body: JSON.stringify({
          outletId,
          clearWebhookAuthToken: true,
        }),
      });
      setWebhookAuthToken('');
      setBanner({
        kind: 'success',
        text: 'Cleared stored Outbound Webhook Auth Token.',
      });
      await loadWorkspace();
      await onRefreshGrowth?.();
    } catch (err: any) {
      setBanner({ kind: 'error', text: err?.message || 'Failed to clear Outbound Webhook Auth Token.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDryRunTest = async () => {
    if (!canManage || !workspaceReady) return;
    setTesting(true);
    setBanner(null);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/v1/pbos/make/test-connection', {
        method: 'POST',
        body: JSON.stringify({
          outletId,
          ...(webhookUrl.trim() ? { webhookUrl: webhookUrl.trim() } : {}),
        }),
      });
      setBanner({ kind: res.ok ? 'success' : 'error', text: res.message });
      await loadWorkspace();
      await onRefreshGrowth?.();
    } catch (err: any) {
      setBanner({ kind: 'error', text: err?.message || 'Dry-run connection check failed.' });
      await loadWorkspace();
    } finally {
      setTesting(false);
    }
  };

  const handleRunDaily6AmDraft = async () => {
    if (!canManage || !workspaceReady) return;
    setGeneratingBatch(true);
    setBanner(null);
    try {
      const res = await apiRequest<{ ok: boolean; executed: boolean; istDate: string }>(
        '/api/v1/pbos/make/daily-generate',
        {
          method: 'POST',
          body: JSON.stringify({
            outletId,
            restaurantId,
            forceManual: true,
            language: preferredLanguage,
          }),
        }
      );
      setBanner({
        kind: 'success',
        text: res.executed
          ? `Generated daily Social Media Post Writer draft for ${res.istDate} IST and queued for admin approval.`
          : 'Daily draft already processed for today IST.',
      });
      await loadWorkspace();
      await onRefreshGrowth?.();
    } catch (err: any) {
      setBanner({ kind: 'error', text: err?.message || 'Failed to generate daily Gemini draft.' });
    } finally {
      setGeneratingBatch(false);
    }
  };

  const handleDispatch = async (itemId: string, dryRun: boolean) => {
    if (!canManage || !workspaceReady) return;
    setDispatchingId(itemId);
    setBanner(null);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/v1/pbos/make/dispatch', {
        method: 'POST',
        body: JSON.stringify({
          outletId,
          itemId,
          dryRun,
          targetPlatforms,
        }),
      });
      setBanner({ kind: res.ok ? 'success' : 'error', text: res.message });
      await loadWorkspace();
      await onRefreshGrowth?.();
    } catch (err: any) {
      setBanner({ kind: 'error', text: err?.message || 'Dispatch to Make failed.' });
    } finally {
      setDispatchingId(null);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    if (!canManage || !workspaceReady) return;
    setRetryingJobId(jobId);
    setBanner(null);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>(
        `/api/v1/pbos/make/jobs/${encodeURIComponent(jobId)}/retry`,
        {
          method: 'POST',
          body: JSON.stringify({ outletId }),
        }
      );
      setBanner({ kind: res.ok ? 'success' : 'error', text: res.message });
      await loadWorkspace();
    } catch (err: any) {
      setBanner({ kind: 'error', text: err?.message || 'Retry failed.' });
    } finally {
      setRetryingJobId(null);
    }
  };

  if (loading || (loadedScope !== scope && !errorMsg)) {
    return (
      <div className={cardClass}>
        <div className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
          Loading Make.com Automation Engine...
        </div>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className={cardClass}>
        <div className="text-xs text-rose-700 dark:text-rose-300">{errorMsg}</div>
        <button
          type="button"
          onClick={() => void loadWorkspace()}
          className="mt-3 px-3 py-1.5 rounded-lg bg-[#3E2723] text-[#FFF8E7] text-xs font-medium"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data || !workspaceReady) return null;

  const { config, scenarioReadiness, executionHistory, errorLogs, analyticsRecords, performanceInsights, approvedQueue, blueprintsBundle } =
    data;

  return (
    <div className="space-y-5">
      {/* Header & Top Action Bar */}
      <div className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-[#3E2723] dark:text-[#FFF8E7]">
              Make.com Social Automation & Scheduler Control
            </h2>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
              Paanagam Intelligence remains the central controller and Firebase the authoritative store · Event-driven webhooks preserve Make Free Plan credits · POS, Website, and SOP writes blocked.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadWorkspace()}
              className="px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
            {canManage && (
              <button
                type="button"
                disabled={generatingBatch}
                onClick={() => void handleRunDaily6AmDraft()}
                className="px-3.5 py-2 rounded-lg bg-[#D97706] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
              >
                <Play className="w-3.5 h-3.5" />
                {generatingBatch ? 'Generating Draft...' : 'Run 6:00 AM IST Draft'}
              </button>
            )}
          </div>
        </div>

        {banner && (
          <div
            className={`mt-3 rounded-lg border px-3 py-2 text-xs flex items-center justify-between gap-2 ${
              banner.kind === 'error'
                ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200'
                : banner.kind === 'success'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200'
                  : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200'
            }`}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-[11px] font-semibold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      <section className={cardClass} aria-label="Daily scheduler monitoring">
        <h3 className="font-display text-sm font-bold">Daily scheduler monitoring</h3>
        <p className="text-xs mt-1">Outlet: {data.outletId} · Firebase execution status (refresh to update)</p>
        {data.scheduler ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-3 text-xs">
              <div><div>Status</div><strong className="capitalize">{data.scheduler.status.replace(/_/g, ' ')}</strong></div>
              <div><div>Daily schedule</div><strong>{data.scheduler.schedule}</strong></div>
              <div><div>Last completed date</div><strong>{data.scheduler.lastSuccessfulIstDate || 'Not recorded'}</strong></div>
              <div><div>Retry interval</div><strong>{data.scheduler.retryIntervalMinutes} minutes</strong></div>
              <div><div>Last failure today</div><strong>{formatIstTimestamp(data.scheduler.failedAt)}</strong></div>
              <div><div>Active lock expiry</div><strong>{formatIstTimestamp(data.scheduler.leaseExpiresAt)}</strong></div>
            </div>
            {['retry_pending', 'recovery_pending'].includes(data.scheduler.status) && (
              <p role="status" className="mt-3 text-xs text-amber-700 dark:text-amber-300">Recovery pending. The scheduler will retry while enabled and the server is running.</p>
            )}
            <p className="mt-3 text-xs">Publishing requires human approval. {canManage ? 'Use the daily scheduler setting below and save to enable or disable automatic drafts.' : 'Only authorized managers can change scheduler settings.'}</p>
          </>
        ) : <p className="mt-3 text-xs">Scheduler telemetry unavailable. Refresh after the backend is updated.</p>}
      </section>

      {/* 4-Column KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className={cardClass}>
          <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Scenario Readiness</div>
          <div className="mt-1 flex items-center gap-1.5 text-sm font-bold">
            {scenarioReadiness.overallReady ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : config.scenarioStatus === 'error' ? (
              <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            <span className="capitalize">{config.scenarioStatus.replace(/_/g, ' ')}</span>
          </div>
          <div className="mt-1 text-[11px] text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
            Last success: {formatIstTimestamp(config.lastSuccessfulExecutionAt)}
          </div>
        </div>

        <div className={cardClass}>
          <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Make Free Plan Credits</div>
          <div className="mt-1 text-lg font-bold tabular-nums">
            {config.freeTier.creditsUsedThisMonth} / {config.freeTier.monthlyCreditsLimit} ops
          </div>
          <div className="mt-1 text-[11px] text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
            Scenarios: {config.freeTier.activeScenariosCount}/{config.freeTier.maxActiveScenarios} active · {config.freeTier.creditsMonthKey}
          </div>
        </div>

        <div className={cardClass}>
          <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Daily 6:00 AM IST Queue</div>
          <div className="mt-1 text-lg font-bold tabular-nums">
            {scenarioReadiness.approvedPostsReadyCount} ready · {scenarioReadiness.pendingApprovalCount} pending
          </div>
          <div className="mt-1 text-[11px] text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
            Last batch: {config.lastDailyBatchIstDate || 'Not run yet'} · Published: {scenarioReadiness.publishedCount}
          </div>
        </div>

        <div className={cardClass}>
          <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Analytics Feedback Loop</div>
          <div className="mt-1 text-lg font-bold tabular-nums">
            {performanceInsights.totalPostsAnalyzed} analyzed
          </div>
          <div className="mt-1 text-[11px] text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
            Reach: {performanceInsights.totalObservedReach.toLocaleString('en-IN')} · Top: {performanceInsights.topLanguage.toUpperCase()}
          </div>
        </div>
      </div>

      {/* Paid Plan Warning Banner if near/above Free Tier boundaries */}
      {config.freeTier.paidPlanRequiredFeatures.length > 0 && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
          <div className="font-semibold">Make Free Plan Boundary Notice (Billing NOT Enabled)</div>
          {config.freeTier.paidPlanRequiredFeatures.map((note, idx) => (
            <div key={idx}>{note}</div>
          ))}
        </div>
      )}

      {/* Webhook & Security Configuration */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className={cardClass}>
          <h3 className="font-display text-sm font-bold mb-1">
            Make.com Webhook & Authentication Settings
          </h3>
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mb-3">
            Requests use HMAC-SHA256 + Bearer token signing with unique job IDs and idempotency keys.
          </p>

          <div className="space-y-3 text-xs">
            <label className="block space-y-1">
              <span className="font-medium">
                Make Publish Router Custom Webhook URL{' '}
                {config.webhookUrlMasked ? `(${config.webhookUrlMasked})` : ''}
              </span>
              <input
                type="url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder={config.webhookUrlMasked ? 'Leave blank to keep server webhook URL' : MAKE_WEBHOOK_PLACEHOLDER}
                className="w-full px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D]"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="font-medium">Outbound Auth Mode</span>
                <select
                  value={authMode}
                  onChange={(e) => setAuthMode(e.target.value as MakeAuthMode)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D]"
                >
                  <option value="hmac_and_bearer">HMAC-SHA256 + Bearer Header</option>
                  <option value="header_token">Bearer / x-make-apikey Header</option>
                  <option value="hmac_sha256">HMAC-SHA256 Signature Only</option>
                </select>
              </label>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="make-outbound-auth-token" className="font-medium">
                    Outbound Webhook Auth Token {config.authTokenPreview ? `(${config.authTokenPreview})` : ''}
                  </label>
                  {canManage && config.hasWebhookAuthToken && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleClearAuthToken()}
                      className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 underline hover:opacity-80 disabled:opacity-50"
                    >
                      Clear Stored Token
                    </button>
                  )}
                </div>
                <input
                  id="make-outbound-auth-token"
                  name="make_outbound_webhook_auth_token"
                  type="password"
                  autoComplete="new-password"
                  value={webhookAuthToken}
                  onChange={(e) => setWebhookAuthToken(e.target.value)}
                  placeholder={config.hasWebhookAuthToken ? 'Leave blank to keep stored token' : 'Optional Make API key / secret'}
                  className="w-full px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D]"
                />
                {config.authTokenMatchesScenarioId && (
                  <div className="rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-800 dark:text-rose-200 flex items-center justify-between gap-2">
                    <span>
                      Stored Auth Token matches Scenario ID ({config.scenarioId}). Clear it to avoid invalid Make headers.
                    </span>
                    {canManage && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleClearAuthToken()}
                        className="px-2 py-0.5 rounded bg-rose-700 text-white font-semibold shrink-0"
                      >
                        Clear Now
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block space-y-1">
                <span className="font-medium">Scenario Status</span>
                <select
                  value={scenarioStatus}
                  onChange={(e) => setScenarioStatus(e.target.value as MakeScenarioStatus)}
                  className="w-full px-2.5 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D]"
                >
                  <option value="not_configured">Not Configured</option>
                  <option value="draft">Draft</option>
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                  <option value="error">Error</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="font-medium">Scenario ID (Optional)</span>
                <input
                  type="text"
                  value={scenarioId}
                  onChange={(e) => setScenarioId(e.target.value)}
                  placeholder="Enter configured scenario ID"
                  className="w-full px-2.5 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D]"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-medium">Active Scenarios (Max 2 Free)</span>
                <input
                  type="number"
                  min={0}
                  max={5}
                  value={activeScenariosCount}
                  onChange={(e) => setActiveScenariosCount(Number(e.target.value || 0))}
                  className="w-full px-2.5 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D] tabular-nums"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={autoDaily6Am}
                  onChange={(e) => setAutoDaily6Am(e.target.checked)}
                />
                <span>Auto-generate daily Gemini draft at 06:00 IST</span>
              </label>
              <label className="flex items-center gap-2">
                <span className="font-medium shrink-0">Daily Lang:</span>
                <select
                  value={preferredLanguage}
                  onChange={(e) => setPreferredLanguage(e.target.value as any)}
                  className="px-2 py-1 rounded-md border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D]"
                >
                  <option value="bilingual">Tamil + English</option>
                  <option value="ta">Pure Tamil</option>
                  <option value="tanglish">Tanglish</option>
                  <option value="en">English</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <span className="font-medium">Target Channels:</span>
              {(['facebook', 'instagram', 'google_business'] as MakePublishPlatform[]).map((plat) => (
                <label key={plat} className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={targetPlatforms.includes(plat)}
                    onChange={() => togglePlatform(plat)}
                  />
                  <span className="capitalize">{plat.replace('_', ' ')}</span>
                </label>
              ))}
            </div>

            <div className="pt-2 border-t border-[#E8DEC8] dark:border-[#3E2B21] flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                <ShieldCheck className="w-3.5 h-3.5 inline mr-1 text-emerald-600" />
                Inbound Callback Secret:{' '}
                <span className="font-mono">
                  {config.hasCallbackSecret ? config.callbackSecretPreview || 'Configured' : 'Not issued yet'}
                </span>
              </div>
              {canManage && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveConfig(true)}
                  className="px-2.5 py-1 rounded-md border border-[#E8DEC8] dark:border-[#3E2B21] text-[11px] font-semibold hover:bg-[#FFF8E7] dark:hover:bg-[#19110D]"
                >
                  Rotate Callback Secret
                </button>
              )}
            </div>

            {issuedSecretOnce && (
              <div className="p-2.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-[11px] space-y-1">
                <div className="font-semibold">Copy Callback Secret Now (Shown Once)</div>
                <div className="flex items-center justify-between gap-2 font-mono break-all">
                  <span>{issuedSecretOnce}</span>
                  <button
                    type="button"
                    onClick={() => void handleCopy('cb_secret', issuedSecretOnce)}
                    className="px-2 py-1 rounded bg-emerald-700 text-white shrink-0"
                  >
                    {copiedKey === 'cb_secret' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            )}

            {canManage && (
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveConfig(false)}
                  className="px-4 py-2 rounded-lg bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D97706] text-xs font-semibold whitespace-nowrap disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Configuration'}
                </button>
                <button
                  type="button"
                  disabled={testing}
                  onClick={() => void handleDryRunTest()}
                  className="px-4 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-semibold whitespace-nowrap disabled:opacity-60"
                >
                  {testing ? 'Sending Dry Run...' : 'Test Connection (Dry Run)'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Approved Content Ready for Make Dispatch */}
        <div className={cardClass}>
          <div className="flex items-center justify-between gap-2 mb-1">
            <h3 className="font-display text-sm font-bold">
              Approved Content Ready for Make Dispatch ({approvedQueue.length})
            </h3>
          </div>
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mb-3">
            Only admin-approved items appear here. Always test with <strong>Send Dry Run</strong> before scheduling live publishing.
          </p>

          <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
            {approvedQueue.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#6B5142] dark:text-[#D4C2AD] border border-dashed border-[#E8DEC8] dark:border-[#3E2B21] rounded-lg">
                No approved posts waiting for Make dispatch. Generate & approve a Social Media Post Writer draft first.
              </div>
            ) : (
              approvedQueue.map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold truncate">{item.title}</span>
                    <span className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD] shrink-0">
                      {item.language.toUpperCase()}
                    </span>
                  </div>
                  {item.hook && (
                    <div className="text-[11px] text-[#3E2723] dark:text-[#FFF8E7]">
                      Hook: {item.hook}
                    </div>
                  )}
                  <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
                    Window: {item.scheduledForIst || 'Immediate on approval'} · Dry-run:{' '}
                    {item.lastDryRunJobId ? `Passed (${item.lastDryRunJobId})` : 'Not tested'}
                  </div>
                  {canManage && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={dispatchingId === item.id || !config.webhookConfigured}
                        onClick={() => void handleDispatch(item.id, true)}
                        className="px-2.5 py-1.5 rounded-md border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#231812] text-[11px] font-semibold disabled:opacity-50"
                      >
                        {dispatchingId === item.id ? 'Sending...' : 'Send Dry Run to Make'}
                      </button>
                      <button
                        type="button"
                        disabled={
                          dispatchingId === item.id ||
                          !config.webhookConfigured ||
                          Boolean(item.makeJobId)
                        }
                        onClick={() => void handleDispatch(item.id, false)}
                        className="px-2.5 py-1.5 rounded-md bg-emerald-700 text-white text-[11px] font-semibold disabled:opacity-50"
                      >
                        {item.makeJobId ? `Dispatched (${item.makeJobId})` : 'Schedule Live via Make'}
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-[#E8DEC8] dark:border-[#3E2B21] text-xs space-y-1">
            <div className="font-semibold">Analytics Learning Guidance Injected Into Gemini</div>
            <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
              {performanceInsights.promptGuidanceSummary}
            </p>
          </div>
        </div>
      </div>

      {/* History / Errors / Analytics / Blueprints Switcher */}
      <div className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D] border border-[#E8DEC8] dark:border-[#3E2B21]">
            {(
              [
                ['history', `Execution History (${executionHistory.length})`],
                ['errors', `Error Logs (${errorLogs.length})`],
                ['analytics', `Collected Analytics (${analyticsRecords.length})`],
                ['blueprints', 'Make Blueprints & Setup'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveLogTab(key)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  activeLogTab === key
                    ? 'bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D97706]'
                    : 'text-[#6B5142] dark:text-[#D4C2AD] hover:text-[#3E2723]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {activeLogTab === 'history' && (
          <ResponsiveTableContainer ariaLabel="Make automation execution history">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#E8DEC8] dark:border-[#3E2B21] text-left text-[#6B5142] dark:text-[#D4C2AD]">
                  <th className="py-2 pr-3 font-medium">Job ID</th>
                  <th className="py-2 pr-3 font-medium">Type</th>
                  <th className="py-2 pr-3 font-medium">Mode</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">Platforms / Post IDs</th>
                  <th className="py-2 pr-3 font-medium text-right">Credits</th>
                  <th className="py-2 pr-3 font-medium text-right">Retries</th>
                  <th className="py-2 pr-3 font-medium">Created</th>
                  <th className="py-2 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {executionHistory.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-6 text-center text-[#6B5142] dark:text-[#D4C2AD]">
                      No Make automation executions recorded yet. Run a Dry-Run Connection Test above to verify your webhook.
                    </td>
                  </tr>
                ) : (
                  executionHistory.map((job) => (
                    <tr
                      key={job.jobId}
                      className="border-b border-[#E8DEC8]/60 dark:border-[#3E2B21]/60 hover:bg-[#FFF8E7]/60 dark:hover:bg-[#19110D]/60"
                    >
                      <td className="py-2 pr-3 font-mono tabular-nums">{job.jobId}</td>
                      <td className="py-2 pr-3">{job.jobType.replace(/_/g, ' ')}</td>
                      <td className="py-2 pr-3">{job.dryRun ? 'Dry Run' : 'Live'}</td>
                      <td className="py-2 pr-3 font-semibold capitalize">
                        {job.status.replace(/_/g, ' ')}
                      </td>
                      <td className="py-2 pr-3 max-w-xs truncate">
                        {Object.keys(job.postIds || {}).length > 0
                          ? Object.entries(job.postIds)
                              .map(([k, v]) => `${k}:${v}`)
                              .join(' · ')
                          : job.targetPlatforms.join(', ')}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {job.creditsReported ?? job.creditsEstimated}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {job.retryCount}/{job.maxRetries}
                      </td>
                      <td className="py-2 pr-3 tabular-nums whitespace-nowrap">
                        {formatIstTimestamp(job.createdAt)}
                      </td>
                      <td className="py-2 text-right">
                        {canManage &&
                        (job.status === 'failed' || job.status === 'blocked') &&
                        job.retryCount < job.maxRetries ? (
                          <button
                            type="button"
                            disabled={retryingJobId === job.jobId}
                            onClick={() => void handleRetryJob(job.jobId)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E8DEC8] dark:border-[#3E2B21] text-[11px] font-semibold"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Retry
                          </button>
                        ) : (
                          <span className="text-[#6B5142] dark:text-[#D4C2AD]">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </ResponsiveTableContainer>
        )}

        {activeLogTab === 'errors' && (
          <ResponsiveTableContainer ariaLabel="Make automation error logs">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#E8DEC8] dark:border-[#3E2B21] text-left text-[#6B5142] dark:text-[#D4C2AD]">
                  <th className="py-2 pr-3 font-medium">Job ID</th>
                  <th className="py-2 pr-3 font-medium">HTTP</th>
                  <th className="py-2 pr-3 font-medium">Error</th>
                  <th className="py-2 pr-3 font-medium text-right">Retries</th>
                  <th className="py-2 pr-3 font-medium">Time</th>
                  <th className="py-2 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {errorLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-[#6B5142] dark:text-[#D4C2AD]">
                      No Make webhook errors logged.
                    </td>
                  </tr>
                ) : (
                  errorLogs.map((job) => (
                    <tr key={job.jobId} className="border-b border-[#E8DEC8]/60 dark:border-[#3E2B21]/60">
                      <td className="py-2 pr-3 font-mono tabular-nums">{job.jobId}</td>
                      <td className="py-2 pr-3 tabular-nums">{job.httpStatus ?? '—'}</td>
                      <td className="py-2 pr-3 text-rose-700 dark:text-rose-300">
                        {job.errorMessage || job.payloadSummary}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {job.retryCount}/{job.maxRetries}
                      </td>
                      <td className="py-2 pr-3 tabular-nums whitespace-nowrap">
                        {formatIstTimestamp(job.createdAt)}
                      </td>
                      <td className="py-2 text-right">
                        {canManage && job.retryCount < job.maxRetries ? (
                          <button
                            type="button"
                            disabled={retryingJobId === job.jobId}
                            onClick={() => void handleRetryJob(job.jobId)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E8DEC8] dark:border-[#3E2B21] text-[11px] font-semibold"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Retry
                          </button>
                        ) : (
                          <span>Max retries reached</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </ResponsiveTableContainer>
        )}

        {activeLogTab === 'analytics' && (
          <ResponsiveTableContainer ariaLabel="Collected Make post analytics">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#E8DEC8] dark:border-[#3E2B21] text-left text-[#6B5142] dark:text-[#D4C2AD]">
                  <th className="py-2 pr-3 font-medium">Platform</th>
                  <th className="py-2 pr-3 font-medium">External Post ID</th>
                  <th className="py-2 pr-3 font-medium">Lang</th>
                  <th className="py-2 pr-3 font-medium text-right">Impressions</th>
                  <th className="py-2 pr-3 font-medium text-right">Reach</th>
                  <th className="py-2 pr-3 font-medium text-right">Engagements</th>
                  <th className="py-2 pr-3 font-medium text-right">ER %</th>
                  <th className="py-2 font-medium">Collected</th>
                </tr>
              </thead>
              <tbody>
                {analyticsRecords.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-[#6B5142] dark:text-[#D4C2AD]">
                      No analytics snapshots received from Make callbacks yet.
                    </td>
                  </tr>
                ) : (
                  analyticsRecords.map((rec) => (
                    <tr key={rec.id} className="border-b border-[#E8DEC8]/60 dark:border-[#3E2B21]/60">
                      <td className="py-2 pr-3 capitalize">{rec.platform.replace('_', ' ')}</td>
                      <td className="py-2 pr-3 font-mono tabular-nums">{rec.externalPostId}</td>
                      <td className="py-2 pr-3 uppercase">{rec.language}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {rec.impressions.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {rec.reach.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {rec.engagementTotal.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {rec.engagementRatePct !== null ? `${rec.engagementRatePct}%` : '—'}
                      </td>
                      <td className="py-2 tabular-nums whitespace-nowrap">
                        {formatIstTimestamp(rec.collectedAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </ResponsiveTableContainer>
        )}

        {activeLogTab === 'blueprints' && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadJsonFile(
                    'paanagam-social-publish-router.blueprint.json',
                    blueprintsBundle.blueprints.socialPublishRouter
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D97706] font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                Download Publisher Router Blueprint (.json)
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadJsonFile(
                    'paanagam-analytics-collector.blueprint.json',
                    blueprintsBundle.blueprints.analyticsCollector
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                Download Analytics Collector Blueprint (.json)
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleCopy(
                    'pub_bp',
                    JSON.stringify(blueprintsBundle.blueprints.socialPublishRouter, null, 2)
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] font-semibold"
              >
                <ClipboardCopy className="w-3.5 h-3.5" />
                {copiedKey === 'pub_bp' ? 'Copied Blueprint JSON' : 'Copy Publisher Blueprint'}
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-3 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-2">
                <div className="font-bold">Step-by-Step Make.com Import Instructions</div>
                <ol className="space-y-1.5 text-[#6B5142] dark:text-[#D4C2AD]">
                  {blueprintsBundle.setupInstructions.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
                <div className="pt-2 border-t border-[#E8DEC8] dark:border-[#3E2B21] text-[11px]">
                  <strong>Free Plan Credit Budget:</strong> {blueprintsBundle.freePlanDesignNotes.estimatedDailyCreditBurn}
                </div>
              </div>

              <div className="p-3 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-2">
                <div className="font-bold">Required Make.com Connection Mappings</div>
                <div className="space-y-2">
                  {blueprintsBundle.connectionMappings.map((m, idx) => (
                    <div key={idx} className="pb-2 border-b last:border-b-0 border-[#E8DEC8]/70 dark:border-[#3E2B21]/70">
                      <div className="font-semibold">{m.module}</div>
                      <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                        {m.connectionType}
                        {m.requiredScopes ? ` · Scopes: ${m.requiredScopes.join(', ')}` : ''}
                        {m.targetEndpoint ? ` · Target: ${m.targetEndpoint}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
