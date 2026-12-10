import React, { useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CompetitorInsightsModule } from './CompetitorInsightsModule';
import {
  apiRequest,
  type DailyViewsTrendPoint,
  type GbpSyncStatusSnapshot,
  type GmbConnectionStatusResponse,
  type GoogleApiQuotaTelemetry,
  type GoogleDiagnosticsReport,
  type GoogleProfileHoursPeriod,
  type WorkspaceData,
} from '../../lib/api';
import { ConnectionStatusBadge } from '../ConnectionStatusBadge';
import { SeoChecklist } from '../SeoChecklist';
import { deriveGoogleSeoAuditSummary } from '../GoogleSeoAuditWidget';
import {
  clearLegacyGoogleOAuthClientCache,
  DEFAULT_GMB_ACCOUNT_EMAIL,
  parseGoogleOAuthError,
} from '../../lib/firebase';
import {
  Activity,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Utensils,
  XCircle,
} from 'lucide-react';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

const GBP_QUOTA_NOTICE_COPY =
  'Google API request limit reached. Your existing performance data is safe. Paanagam Intelligence will automatically retry at the next permitted sync window.';

function getVerifiedTrendSeries(
  perfMetrics: WorkspaceData['googleProfile'] extends infer P
    ? P extends { performanceMetrics: infer M }
      ? M | undefined
      : undefined
    : undefined
): { series: DailyViewsTrendPoint[]; isLiveApiSeries: boolean } {
  const rawTrend = perfMetrics?.dailyViewsTrend;
  const hasRealData =
    Array.isArray(rawTrend) &&
    rawTrend.length > 0 &&
    (perfMetrics?.dataSource === 'google_performance_api' ||
      typeof perfMetrics?.searchViewsTotal === 'number' ||
      typeof perfMetrics?.mapsViewsTotal === 'number');

  if (hasRealData) {
    return { series: rawTrend.slice(-30), isLiveApiSeries: true };
  }

  return { series: [], isLiveApiSeries: false };
}

function formatIstDisplay(isoString: string | null | undefined): string {
  if (!isoString) return 'Not synced yet';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return 'Not synced yet';
  try {
    return `${new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(dt)} IST`;
  } catch {
    return `${dt.toISOString()} IST`;
  }
}

function parseDisabledGcpApiInfo(rawError: string | null | undefined): {
  isDisabledApi: boolean;
  projectId: string | null;
  shortLabel: string;
} {
  const msg = String(rawError || '').trim();
  if (!msg) return { isDisabledApi: false, projectId: null, shortLabel: '' };
  const lower = msg.toLowerCase();
  const isDisabledApi =
    lower.includes('has not been used in project') ||
    lower.includes('is disabled') ||
    lower.includes('service_disabled');
  const projectMatch = msg.match(/project(?:\s+|=)([a-z0-9-]+)/i);
  const projectId = projectMatch?.[1] || null;
  if (isDisabledApi) {
    return {
      isDisabledApi: true,
      projectId,
      shortLabel: projectId
        ? `GBP API disabled on Google Cloud project ${projectId}`
        : 'Google Business Profile API is disabled on the active Google Cloud project',
    };
  }
  return {
    isDisabledApi: false,
    projectId,
    shortLabel: msg.length > 110 ? `${msg.slice(0, 107)}...` : msg,
  };
}

export function GoogleBusinessView({
  workspace,
  userRole,
  onRefresh,
  onNavigate,
  gmbConnectionStatus,
  onGmbConnectionStatusChange,
}: {
  workspace: WorkspaceData;
  userRole: 'owner' | 'manager' | 'operator';
  onRefresh: () => Promise<void>;
  onNavigate?: (moduleId: string) => void;
  gmbConnectionStatus?: GmbConnectionStatusResponse | null;
  onGmbConnectionStatusChange?: (status: GmbConnectionStatusResponse) => void;
}) {
  const gmbIntegration = workspace.integrations.find((i) => i.provider === 'google_business');
  const gProfile = workspace.googleProfile;
  const canManage = userRole === 'owner' || userRole === 'manager';
  const auditSummary = useMemo(() => deriveGoogleSeoAuditSummary(workspace), [workspace]);

  const [localGmbStatus, setLocalGmbStatus] = useState<GmbConnectionStatusResponse | null>(
    gmbConnectionStatus ?? null
  );
  const activeGmbStatus = gmbConnectionStatus ?? localGmbStatus;
  const isGmbVerifiedConnected = activeGmbStatus?.state === 'CONNECTED';

  // Server-managed 1-hour GBP sync state (read-only cache; NEVER triggers Google API calls on mount or refresh)
  const [syncState, setSyncState] = useState<GbpSyncStatusSnapshot | null>(
    workspace.gbpSyncState ?? null
  );

  // Diagnostics & quick reconnect state
  const [oauthBusy, setOauthBusy] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [selectingLoc, setSelectingLoc] = useState(false);
  const [diagnostics, setDiagnostics] = useState<GoogleDiagnosticsReport | null>(null);
  const [quotaTelemetry, setQuotaTelemetry] = useState<GoogleApiQuotaTelemetry | null>(
    gmbConnectionStatus?.quotaTelemetry ?? null
  );
  const [loadingDiag, setLoadingDiag] = useState(false);
  const [loadingQuota, setLoadingQuota] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [hoursApproved, setHoursApproved] = useState(false);
  const [savingHours, setSavingHours] = useState(false);
  const [editableHours, setEditableHours] = useState<GoogleProfileHoursPeriod[]>(
    () => gProfile?.profileDetails?.regularHours || []
  );

  const [chartMode, setChartMode] = useState<'views' | 'actions'>('views');
  const [selectedLocIdx, setSelectedLocIdx] = useState<number>(
    Number(gmbIntegration?.metadata?.selectedLocationIndex ?? 0)
  );

  useEffect(() => {
    clearLegacyGoogleOAuthClientCache();
  }, [workspace.restaurant.id]);

  useEffect(() => {
    if (gmbConnectionStatus) {
      setLocalGmbStatus(gmbConnectionStatus);
      if (gmbConnectionStatus.quotaTelemetry) {
        setQuotaTelemetry(gmbConnectionStatus.quotaTelemetry);
      }
    }
  }, [gmbConnectionStatus]);

  useEffect(() => {
    if (Array.isArray(gProfile?.profileDetails?.regularHours)) {
      setEditableHours(gProfile.profileDetails.regularHours);
    }
  }, [gProfile?.profileDetails?.regularHours]);

  const handleStatusUpdate = (nextStatus: GmbConnectionStatusResponse) => {
    setLocalGmbStatus(nextStatus);
    if (nextStatus.quotaTelemetry) {
      setQuotaTelemetry(nextStatus.quotaTelemetry);
    }
    onGmbConnectionStatusChange?.(nextStatus);
  };

  useEffect(() => {
    if (workspace.gbpSyncState) {
      setSyncState(workspace.gbpSyncState);
    }
  }, [workspace.gbpSyncState]);

  useEffect(() => {
    if (typeof gmbIntegration?.metadata?.selectedLocationIndex === 'number') {
      setSelectedLocIdx(gmbIntegration.metadata.selectedLocationIndex);
    }
  }, [gmbIntegration?.metadata?.selectedLocationIndex]);

  // Effective cached performance metrics (prefer workspace googleProfile, fallback to scheduler cache)
  const effectivePerfMetrics = useMemo(() => {
    const profilePerf = gProfile?.performanceMetrics;
    const cachedPerf = syncState?.cached_performance;
    if (
      profilePerf &&
      (profilePerf.dataSource === 'google_performance_api' ||
        (Array.isArray(profilePerf.dailyViewsTrend) && profilePerf.dailyViewsTrend.length > 0))
    ) {
      return profilePerf;
    }
    return cachedPerf || profilePerf;
  }, [gProfile?.performanceMetrics, syncState?.cached_performance]);

  const { series: trendSeries, isLiveApiSeries } = useMemo(
    () => getVerifiedTrendSeries(effectivePerfMetrics),
    [effectivePerfMetrics]
  );

  const searchViews30d: number | null = useMemo(() => {
    if (!isLiveApiSeries) return null;
    if (typeof effectivePerfMetrics?.searchViewsTotal === 'number') {
      return effectivePerfMetrics.searchViewsTotal;
    }
    return trendSeries.reduce((acc, p) => acc + p.searchViews, 0);
  }, [effectivePerfMetrics?.searchViewsTotal, isLiveApiSeries, trendSeries]);

  const mapsViews30d: number | null = useMemo(() => {
    if (!isLiveApiSeries) return null;
    if (typeof effectivePerfMetrics?.mapsViewsTotal === 'number') {
      return effectivePerfMetrics.mapsViewsTotal;
    }
    return trendSeries.reduce((acc, p) => acc + p.mapsViews, 0);
  }, [effectivePerfMetrics?.mapsViewsTotal, isLiveApiSeries, trendSeries]);

  const directionRequests30d: number | null =
    isLiveApiSeries && typeof effectivePerfMetrics?.directionRequests === 'number'
      ? effectivePerfMetrics.directionRequests
      : null;

  const websiteClicks30d: number | null =
    isLiveApiSeries && typeof effectivePerfMetrics?.websiteClicks === 'number'
      ? effectivePerfMetrics.websiteClicks
      : null;

  const callClicks30d: number | null =
    isLiveApiSeries && typeof effectivePerfMetrics?.callClicks === 'number'
      ? effectivePerfMetrics.callClicks
      : null;

  const totalProfileViews: number | null =
    isLiveApiSeries
      ? (effectivePerfMetrics?.profileViews ??
          (searchViews30d ?? 0) + (mapsViews30d ?? 0))
      : null;

  const currentSyncStatus: GbpSyncStatusSnapshot['sync_status'] = syncState?.sync_status ?? (isLiveApiSeries ? 'synced' : 'pending');
  const isRateLimited = currentSyncStatus === 'rate_limited';
  const isTokenExpired = Boolean(syncState?.token_expired || gmbIntegration?.status === 'expired');

  const lastSyncedIstLabel =
    syncState?.last_successful_sync_ist ||
    formatIstDisplay(syncState?.last_successful_sync_at || gmbIntegration?.lastSyncAt || gProfile?.lastAuditAt);

  const nextSyncIstLabel =
    syncState?.next_sync_ist ||
    (syncState?.next_sync_at ? formatIstDisplay(syncState.next_sync_at) : 'Scheduled (Every 60 mins IST)');

  const performanceApiError =
    isRateLimited
      ? null
      : syncState?.last_error ||
        effectivePerfMetrics?.apiError ||
        (typeof gmbIntegration?.metadata?.performanceApiError === 'string'
          ? gmbIntegration.metadata.performanceApiError
          : null) ||
        (typeof gmbIntegration?.metadata?.apiNotice === 'string'
          ? gmbIntegration.metadata.apiNotice
          : null);

  const discoveredLocations: Array<{ index: number; name: string; title: string }> = Array.isArray(
    gmbIntegration?.metadata?.locations
  )
    ? gmbIntegration.metadata.locations
    : [];

  // CSV Download Report handler
  const handleDownloadCsvReport = () => {
    const escapeCsv = (val: unknown) => {
      const s = String(val ?? '');
      if (s.includes(',') || s.includes('"') || s.includes('\n')) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const lines: string[] = [
      ['Section', 'Metric / Date', 'Value / Search Views', 'Secondary / Maps Views', 'Details'].map(escapeCsv).join(','),
      ['Summary', 'Restaurant Name', workspace.restaurant.name, '', gProfile?.placeName || ''].map(escapeCsv).join(','),
      ['Summary', 'Completeness Score (%)', gProfile?.completenessScore ?? 'N/A', '', gProfile?.isVerifiedSource ? 'Verified OAuth' : 'Maps Audit'].map(escapeCsv).join(','),
      ['Summary', 'Performance Data Source', isLiveApiSeries ? 'Google Business Profile Performance API (Cached)' : 'Not Synced', '', effectivePerfMetrics?.syncedAt || ''].map(escapeCsv).join(','),
      ['Summary', 'Last Successful Sync (IST)', lastSyncedIstLabel, '', `Schedule: Server-side 1-hour scheduler (${currentSyncStatus})`].map(escapeCsv).join(','),
      ['Summary', 'Next Automatic Sync (IST)', nextSyncIstLabel, '', 'Asia/Kolkata (IST)'].map(escapeCsv).join(','),
      ['Summary', '30-Day Total Profile Views', totalProfileViews ?? 'Not synced', '', 'Combined Search + Maps'].map(escapeCsv).join(','),
      ['Summary', '30-Day Google Search Views', searchViews30d ?? 'Not synced', '', ''].map(escapeCsv).join(','),
      ['Summary', '30-Day Google Maps Views', mapsViews30d ?? 'Not synced', '', ''].map(escapeCsv).join(','),
      ['Summary', 'Direction Requests', directionRequests30d ?? 'Not synced', '', ''].map(escapeCsv).join(','),
      ['Summary', 'Call Clicks', callClicks30d ?? 'Not synced', '', ''].map(escapeCsv).join(','),
      ['Summary', 'Website Clicks', websiteClicks30d ?? 'Not synced', '', ''].map(escapeCsv).join(','),
    ];

    for (const check of gProfile?.auditChecks || []) {
      lines.push(
        ['Audit Check', check.label, check.status.toUpperCase(), '', check.detail]
          .map(escapeCsv)
          .join(',')
      );
    }

    for (const pt of trendSeries) {
      lines.push(
        [
          '30-Day Trend',
          pt.date,
          pt.searchViews,
          pt.mapsViews,
          `Total: ${pt.searchViews + pt.mapsViews} | Dir: ${pt.directionRequests ?? 0} | Web: ${pt.websiteClicks ?? 0} | Calls: ${pt.callClicks ?? 0}`,
        ]
          .map(escapeCsv)
          .join(',')
      );
    }

    const csvContent = lines.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeSlug = workspace.restaurant.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    link.href = url;
    link.download = `gmb-performance-report-${safeSlug}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setFeedback(null);
    try {
      const originParam =
        typeof window !== 'undefined' && window.location?.origin
          ? `&origin=${encodeURIComponent(window.location.origin)}`
          : '';
      const res = await apiRequest<GmbConnectionStatusResponse>(
        `/api/v1/restaurants/${workspace.restaurant.id}/google/connection-status?force=true${originParam}`
      );
      handleStatusUpdate(res);
      setFeedback({
        type: res.connected ? 'ok' : 'err',
        text: res.connected
          ? `Verified: ${res.locationTitle || res.accountEmail || res.accountName || 'Google Business Profile'}${res.autoRefreshed ? ' (token auto-refreshed)' : ''}.`
          : res.error || res.message,
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Google Business connection test failed.' });
    } finally {
      setTestingConn(false);
    }
  };

  const handleRefreshQuotaTelemetry = async () => {
    setLoadingQuota(true);
    try {
      const res = await apiRequest<{
        quotaTelemetry: GoogleApiQuotaTelemetry;
        syncState: GbpSyncStatusSnapshot;
        oauthConfig?: GmbConnectionStatusResponse['oauthConfig'];
      }>(
        `/api/v1/restaurants/${workspace.restaurant.id}/google/quota-status${
          typeof window !== 'undefined' && window.location?.origin
            ? `?origin=${encodeURIComponent(window.location.origin)}`
            : ''
        }`
      );
      setQuotaTelemetry(res.quotaTelemetry);
      if (res.syncState) setSyncState(res.syncState);
      if (res.oauthConfig && activeGmbStatus) {
        handleStatusUpdate({ ...activeGmbStatus, oauthConfig: res.oauthConfig });
      }
      setFeedback({
        type: 'ok',
        text: `Cached sync telemetry refreshed. Next automatic sync: ${res.syncState?.next_sync_ist || nextSyncIstLabel}.`,
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to read API quota status.' });
    } finally {
      setLoadingQuota(false);
    }
  };

  const handleSelectLocation = async (nextIdx: number) => {
    setSelectedLocIdx(nextIdx);
    setSelectingLoc(true);
    setFeedback(null);
    try {
      const chosen = discoveredLocations.find((l) => l.index === nextIdx) || discoveredLocations[nextIdx];
      const res = await apiRequest<{
        selected: boolean;
        locationTitle: string;
        locationName: string;
        syncState: GbpSyncStatusSnapshot;
      }>(`/api/v1/restaurants/${workspace.restaurant.id}/google/select-location`, {
        method: 'POST',
        body: JSON.stringify({
          locationIndex: nextIdx,
          locationName: chosen?.name,
        }),
      });
      if (res.syncState) setSyncState(res.syncState);
      setFeedback({
        type: 'ok',
        text: `Active storefront switched to ${res.locationTitle} (${res.locationName}).`,
      });
      await onRefresh();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to persist storefront selection.' });
    } finally {
      setSelectingLoc(false);
    }
  };

  const handleSaveApprovedHours = async () => {
    if (!canManage || !hoursApproved || editableHours.length === 0) return;
    setSavingHours(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ updated: boolean; locationName: string }>(
        `/api/v1/restaurants/${workspace.restaurant.id}/google/profile/update`,
        {
          method: 'POST',
          body: JSON.stringify({
            ownerApproved: true,
            regularHours: editableHours,
          }),
        }
      );
      setHoursApproved(false);
      setFeedback({
        type: 'ok',
        text: `Published owner-approved regular hours to Google Business Profile (${res.locationName}).`,
      });
      await onRefresh();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to update Google Business Profile hours.' });
    } finally {
      setSavingHours(false);
    }
  };

  const handleConnectBackendOAuth = async () => {
    setOauthBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        url: string;
        redirectUri: string;
        scopes: string[];
        loginHint: string | null;
      }>(`/api/v1/restaurants/${workspace.restaurant.id}/google/oauth/authorize-url`, {
        method: 'POST',
        body: JSON.stringify({
          loginHint: activeGmbStatus?.accountEmail || DEFAULT_GMB_ACCOUNT_EMAIL,
          locationIndex: selectedLocIdx,
          origin: typeof window !== 'undefined' ? window.location.origin : undefined,
        }),
      });

      const popup = window.open(
        res.url,
        'localboost_google_oauth',
        'width=600,height=720,scrollbars=yes,resizable=yes'
      );
      if (!popup) {
        setOauthBusy(false);
        setFeedback({
          type: 'err',
          text: 'Your browser blocked the Google OAuth popup window. Allow popups for this site and try again.',
        });
        return;
      }

      const pollTimer = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(pollTimer);
          setOauthBusy(false);
          void handleTestConnection();
          void onRefresh();
        }
      }, 600);
    } catch (err: any) {
      setOauthBusy(false);
      const parsed = parseGoogleOAuthError(err);
      setFeedback({ type: 'err', text: parsed.message });
    }
  };

  const handleRunDiagnostics = async () => {
    setLoadingDiag(true);
    setFeedback(null);
    try {
      const report = await apiRequest<GoogleDiagnosticsReport>(
        `/api/v1/restaurants/${workspace.restaurant.id}/google/diagnostics`
      );
      setDiagnostics(report);
      if (report.quotaTelemetry) {
        setQuotaTelemetry(report.quotaTelemetry);
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Diagnostics check failed.' });
    } finally {
      setLoadingDiag(false);
    }
  };

  const statusMeta = useMemo(() => {
    switch (currentSyncStatus) {
      case 'synced':
        return {
          label: 'Synced',
          dotClass: 'bg-emerald-500',
          textClass: 'text-emerald-700',
        };
      case 'rate_limited':
        return {
          label: 'Rate Limited',
          dotClass: 'bg-amber-500',
          textClass: 'text-amber-800',
        };
      case 'failed':
        return {
          label: 'Failed',
          dotClass: 'bg-rose-500',
          textClass: 'text-rose-700',
        };
      default:
        return {
          label: 'Pending',
          dotClass: 'bg-amber-500',
          textClass: 'text-amber-700',
        };
    }
  }, [currentSyncStatus]);

  return (
    <div className="space-y-6">
      {/* Header + Download Report CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            Google Business Profile Performance
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Cached Google Business Profile performance analytics synchronized automatically every 60 minutes (Asia/Kolkata IST) by the server scheduler.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canManage && (
            <button
              type="button"
              disabled={oauthBusy}
              onClick={handleConnectBackendOAuth}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>
                {oauthBusy
                  ? 'Connecting...'
                  : isGmbVerifiedConnected
                    ? 'Reconnect'
                    : 'Connect'}
              </span>
            </button>
          )}
          <button
            type="button"
            disabled={testingConn}
            onClick={handleTestConnection}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testingConn ? 'animate-spin' : ''}`} />
            <span>{testingConn ? 'Testing...' : 'Test Connection'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadCsvReport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Report</span>
          </button>
          <button
            type="button"
            disabled={loadingQuota}
            onClick={handleRefreshQuotaTelemetry}
            title={`1-hour server scheduler policy active. Next automatic sync: ${nextSyncIstLabel}`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 hover:bg-slate-100 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>{loadingQuota ? 'Checking...' : 'Sync Status (Hourly)'}</span>
          </button>
        </div>
      </div>

      {/* Daily Menu-Based Google Business Profile SEO (RTCF) Action Strip */}
      <div className="bg-white border border-slate-200 rounded-lg px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-900">
            Daily Menu-Based Google Business Profile SEO (RTCF Engine)
          </p>
          <p className="text-xs text-slate-600 mt-0.5">
            14-day menu repeat prevention · 30-day anti-repetition check (&lt;70%) · Tamil-first + English copy · 4:5 PNG Built-in Gemini Image · Explicit owner approval required
          </p>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('studio')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Open RTCF GBP SEO Studio</span>
          </button>
        )}
      </div>

      {/* Server-Side 1-Hour Synchronization Status Panel (IST) */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {currentSyncStatus === 'synced' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : currentSyncStatus === 'rate_limited' ? (
              <Clock className="w-5 h-5 text-amber-600 shrink-0" />
            ) : currentSyncStatus === 'failed' ? (
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
            ) : (
              <Clock className="w-5 h-5 text-amber-600 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Google Business Profile Performance Sync
                </h2>
                <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${statusMeta.textClass}`}>
                  <span className={`w-2 h-2 rounded-full ${statusMeta.dotClass}`} />
                  <span>{statusMeta.label}</span>
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Server-side 1-hour scheduler · Cached data served immediately with zero API calls on refresh
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRunDiagnostics}
              disabled={loadingDiag}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{loadingDiag ? 'Checking...' : 'OAuth2 Diagnostics'}</span>
            </button>
          </div>
        </div>

        {/* IST Timestamp Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-100">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Last Successful Sync (IST)
            </p>
            <p className="font-mono tabular-nums text-xs font-semibold text-slate-900 mt-1">
              {lastSyncedIstLabel}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Next Automatic Sync (IST)
            </p>
            <p className="font-mono tabular-nums text-xs font-semibold text-slate-900 mt-1">
              {isTokenExpired ? 'Paused until Google re-authorization' : nextSyncIstLabel}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Sync Policy &amp; Quota Guard
            </p>
            <p className="text-xs text-slate-700 mt-1">
              1 sync / hour max · Hourly scheduler only (no manual override)
            </p>
          </div>
        </div>

        {/* Exact User-Safe Quota Notice when Rate Limited */}
        {isRateLimited && (
          <div className="p-3.5 rounded-md bg-amber-50 border border-amber-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-xs font-medium text-amber-950 leading-relaxed">
                {syncState?.quota_notice || GBP_QUOTA_NOTICE_COPY}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-amber-800">
                Next permitted automatic retry window: {nextSyncIstLabel}
              </p>
            </div>
          </div>
        )}

        {/* Expired OAuth Token Auto-Resume Banner (Preserves Cached Data) */}
        {isTokenExpired && !isRateLimited && (
          <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-semibold text-slate-900">
                Google OAuth2 Session Expired — Hourly Sync Paused
              </p>
              <p className="text-xs text-slate-600">
                Your cached Google Business Profile performance data is safe. Reconnect Google Business Profile to automatically resume 1-hour syncing.
              </p>
            </div>
            {canManage && (
              <button
                type="button"
                disabled={oauthBusy}
                onClick={handleConnectBackendOAuth}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap shrink-0"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{oauthBusy ? 'Reconnecting...' : 'Reconnect Google Business Profile'}</span>
              </button>
            )}
          </div>
        )}

        {/* Failed Sync Error Detail & Recovery Actions (Preserves Cached Data) */}
        {currentSyncStatus === 'failed' && !isRateLimited && !isTokenExpired && (
          <div className="p-3.5 rounded-md bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs font-semibold text-rose-950">
                  Last Automated Sync Failed — Cached Data Preserved
                </p>
                <p className="text-xs font-medium text-rose-800 break-words [overflow-wrap:anywhere]">
                  {performanceApiError || 'Google rejected the latest Business Profile sync request.'}
                </p>
                <p className="text-xs text-rose-900/80 leading-relaxed">
                  {/permission|403|forbidden/i.test(performanceApiError || '')
                    ? 'Your Google OAuth login is valid, but Google denied permission for Business Profile metrics. Confirm the signed-in Google account is an Owner/Manager of this Business Profile and reconnect to re-grant business.manage access.'
                    : `Your cached metrics from ${lastSyncedIstLabel} are safe. The scheduler will retry automatically at ${nextSyncIstLabel}.`}
                </p>
              </div>
            </div>
            {canManage && (
              <button
                type="button"
                disabled={oauthBusy}
                onClick={handleConnectBackendOAuth}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap shrink-0 self-start"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{oauthBusy ? 'Reconnecting...' : 'Reconnect Google Account'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Actionable Google Cloud API Activation Card when GBP API is disabled on the GCP project */}
      {(() => {
        const disabledInfo = parseDisabledGcpApiInfo(feedback?.text || performanceApiError);
        if (!disabledInfo.isDisabledApi || isRateLimited) return null;
        const proj = disabledInfo.projectId || '';
        const projectSuffix = proj ? `?project=${encodeURIComponent(proj)}` : '';
        const apiLinks = [
          {
            label: '1. Enable Account Management API',
            href: `https://console.cloud.google.com/apis/library/mybusinessaccountmanagement.googleapis.com${projectSuffix}`,
          },
          {
            label: '2. Enable Business Information API',
            href: `https://console.cloud.google.com/apis/library/mybusinessbusinessinformation.googleapis.com${projectSuffix}`,
          },
          {
            label: '3. Enable Business Profile Performance API',
            href: `https://console.cloud.google.com/apis/library/businessprofileperformance.googleapis.com${projectSuffix}`,
          },
        ];

        return (
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 space-y-3 overflow-hidden">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs font-semibold text-amber-950">
                  Action Required in Google Cloud Console {proj ? `(Project ${proj})` : ''}
                </p>
                <p className="text-xs text-amber-900 leading-relaxed break-words">
                  Your Google OAuth2 sign-in succeeded, but Google rejected the live sync because the Google Business Profile APIs are not enabled on your Google Cloud project{proj ? <> (<span className="font-mono font-semibold">{proj}</span>)</> : ''}. Enable all 3 APIs below—the 1-hour scheduler will automatically pull live metrics at the next window ({nextSyncIstLabel}).
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {apiLinks.map((api) => (
                <a
                  key={api.href}
                  href={api.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded-md"
                >
                  <span>{api.label}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              ))}
            </div>
          </div>
        );
      })()}

      {feedback && !parseDisabledGcpApiInfo(feedback.text).isDisabledApi && (
        <div
          className={`p-3 rounded-md border text-xs break-words [overflow-wrap:anywhere] ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* GMB Performance Metrics Row — Strictly Real Data (Never Fabricated) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Completeness Score</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">
            {gProfile?.completenessScore !== null && gProfile?.completenessScore !== undefined
              ? `${gProfile.completenessScore}%`
              : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {gProfile?.isVerifiedSource ? 'Verified OAuth2 Source' : 'Maps Listing Audit'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Search Views (30d)</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-blue-700 mt-1">
            {searchViews30d !== null ? searchViews30d.toLocaleString('en-IN') : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {isLiveApiSeries ? 'Live GBP Performance API' : 'Awaiting live GBP sync'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Maps Views (30d)</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-emerald-700 mt-1">
            {mapsViews30d !== null ? mapsViews30d.toLocaleString('en-IN') : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {isLiveApiSeries ? 'Live GBP Performance API' : 'Awaiting live GBP sync'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Direction Requests</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">
            {directionRequests30d !== null ? directionRequests30d.toLocaleString('en-IN') : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {isLiveApiSeries ? 'Navigation taps (30d)' : 'Awaiting live GBP sync'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Website &amp; Call Clicks</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">
            {websiteClicks30d !== null || callClicks30d !== null
              ? ((websiteClicks30d ?? 0) + (callClicks30d ?? 0)).toLocaleString('en-IN')
              : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
            Web {websiteClicks30d !== null ? websiteClicks30d.toLocaleString('en-IN') : '—'} · Calls{' '}
            {callClicks30d !== null ? callClicks30d.toLocaleString('en-IN') : '—'}
          </p>
        </div>
      </div>

      {/* 30-Day Recharts Visualization: Real GBP Performance API Data Only */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              30-Day Discovery &amp; Engagement Trend: {workspace.restaurant.name}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isLiveApiSeries
                ? `Verified Google Business Profile Performance API data${
                    gProfile?.performanceMetrics?.dateRangeStart && gProfile?.performanceMetrics?.dateRangeEnd
                      ? ` (${gProfile.performanceMetrics.dateRangeStart} to ${gProfile.performanceMetrics.dateRangeEnd})`
                      : ''
                  }.`
                : 'Displays verified Google Business Profile Performance API daily metrics only — modeled estimates are disabled.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {discoveredLocations.length > 1 && canManage && (
              <select
                aria-label="Select Google Business storefront location"
                value={selectedLocIdx}
                disabled={selectingLoc}
                onChange={(e) => {
                  const nextIdx = Number(e.target.value);
                  void handleSelectLocation(nextIdx);
                }}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800 disabled:opacity-60"
              >
                {discoveredLocations.map((loc) => (
                  <option key={loc.name} value={loc.index}>
                    {loc.title}
                  </option>
                ))}
              </select>
            )}

            {isLiveApiSeries && (
              <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => setChartMode('views')}
                  className={`px-2.5 py-1 font-medium cursor-pointer ${
                    chartMode === 'views'
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Search vs Maps
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('actions')}
                  className={`px-2.5 py-1 font-medium cursor-pointer ${
                    chartMode === 'actions'
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Clicks &amp; Directions
                </button>
              </div>
            )}

            {isLiveApiSeries && totalProfileViews !== null && (
              <div className="text-xs font-mono tabular-nums text-slate-700">
                30d Combined: {totalProfileViews.toLocaleString('en-IN')} views
              </div>
            )}
          </div>
        </div>

        {isLiveApiSeries ? (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {chartMode === 'views' ? (
                <LineChart data={trendSeries} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickFormatter={(val: string) => val.slice(5)}
                  />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} width={40} />
                  <Tooltip
                    contentStyle={{
                      fontSize: '12px',
                      borderRadius: '6px',
                      border: '1px solid #e2e8f0',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Line
                    type="monotone"
                    dataKey="searchViews"
                    name="Search Views"
                    stroke="#1d4ed8"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="mapsViews"
                    name="Maps Views"
                    stroke="#059669"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                </LineChart>
              ) : (
                <LineChart data={trendSeries} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickFormatter={(val: string) => val.slice(5)}
                  />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} width={40} />
                  <Tooltip
                    contentStyle={{
                      fontSize: '12px',
                      borderRadius: '6px',
                      border: '1px solid #e2e8f0',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Line
                    type="monotone"
                    dataKey="directionRequests"
                    name="Direction Requests"
                    stroke="#0f766e"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="websiteClicks"
                    name="Website Clicks"
                    stroke="#2563eb"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="callClicks"
                    name="Call Clicks"
                    stroke="#d97706"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                </LineChart>
              )}
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="border border-dashed border-slate-300 rounded-lg bg-slate-50/70 p-6 flex flex-col items-start gap-3">
            <div className="flex items-start gap-2.5 min-w-0 w-full">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-900">
                  Live Google Business Profile Performance Data Not Synced Yet
                </p>
                <p className="text-xs text-slate-600 leading-relaxed break-words [overflow-wrap:anywhere]">
                  {isRateLimited
                    ? GBP_QUOTA_NOTICE_COPY
                    : performanceApiError
                      ? parseDisabledGcpApiInfo(performanceApiError).isDisabledApi
                        ? `${parseDisabledGcpApiInfo(performanceApiError).shortLabel}. Enable the 3 Google Business Profile APIs in Google Cloud Console using the links above. Paanagam Intelligence's 1-hour scheduler will automatically pull metrics at the next window.`
                        : performanceApiError
                      : isGmbVerifiedConnected
                        ? `Your Google Business listing is connected. Paanagam Intelligence's 1-hour server scheduler will automatically fetch live 30-day Performance API metrics at the next scheduled window (${nextSyncIstLabel}).`
                        : `Connect Google Business Profile below to pull real 30-day Search Views, Maps Views, Direction Requests, Website Clicks, and Call Clicks via the 1-hour server scheduler.`}
                </p>
              </div>
            </div>

            {canManage && !isGmbVerifiedConnected && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={oauthBusy}
                  onClick={handleConnectBackendOAuth}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{oauthBusy ? 'Connecting...' : 'Connect Google Business Profile'}</span>
                </button>
                <button
                  type="button"
                  disabled={loadingDiag}
                  onClick={handleRunDiagnostics}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{loadingDiag ? 'Checking...' : 'Inspect Sync Diagnostics'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compact GBP Connection Status Bar (Full OAuth & Google Services management lives in Connectivity > Google services) */}
      <div className="bg-white border border-slate-200 rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <span className="font-semibold text-slate-900">Google Business Profile Connection</span>
          <ConnectionStatusBadge
            canonicalState={
              isGmbVerifiedConnected
                ? 'CONNECTED_VERIFIED'
                : activeGmbStatus?.state === 'TOKEN_EXPIRED'
                  ? 'TOKEN_EXPIRED'
                  : activeGmbStatus?.state === 'API_ERROR'
                    ? 'DEGRADED'
                    : activeGmbStatus?.state === 'DISCONNECTED'
                      ? 'DISCONNECTED'
                      : 'NOT_CONFIGURED'
            }
          />
          <span className="text-slate-500 truncate">
            {activeGmbStatus?.accountEmail || activeGmbStatus?.locationTitle || 'Managed in Connectivity > Google services'}
          </span>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('connectivity:google_services')}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 font-medium cursor-pointer shrink-0"
          >
            <span>Manage Google Services</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Audit Overview: Google Score alongside Actionable Local SEO Checklist */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Google Score & Profile Audit Checks */}
        <section
          aria-label="Google Score and Profile Audit"
          className="xl:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden"
        >
          <div className="p-5 border-b border-slate-200 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900">Google Score</h2>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {auditSummary.placeName} ·{' '}
                  {auditSummary.isVerifiedSource ? 'Verified GBP Source' : 'Listing Audit'}
                </p>
              </div>
              <span
                className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                  auditSummary.scoreBand === 'Strong'
                    ? 'text-emerald-700'
                    : auditSummary.scoreBand === 'Moderate'
                      ? 'text-amber-700'
                      : auditSummary.scoreBand === 'Needs Attention'
                        ? 'text-rose-700'
                        : 'text-slate-600'
                }`}
              >
                {auditSummary.scoreBand}
              </span>
            </div>

            {(() => {
              const radius = 34;
              const circumference = 2 * Math.PI * radius;
              const progress = auditSummary.score !== null ? auditSummary.score / 100 : 0;
              const strokeDashoffset = circumference * (1 - progress);
              const strokeClass =
                auditSummary.scoreBand === 'Strong'
                  ? 'stroke-emerald-600'
                  : auditSummary.scoreBand === 'Moderate'
                    ? 'stroke-amber-500'
                    : auditSummary.scoreBand === 'Needs Attention'
                      ? 'stroke-rose-600'
                      : 'stroke-slate-300';

              return (
                <div className="flex items-center gap-4">
                  <div
                    className="relative w-20 h-20 shrink-0"
                    role="progressbar"
                    aria-valuenow={auditSummary.score ?? 0}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Google Score out of 100"
                  >
                    <svg viewBox="0 0 84 84" className="w-20 h-20 -rotate-90" aria-hidden="true">
                      <circle
                        cx="42"
                        cy="42"
                        r={radius}
                        fill="none"
                        strokeWidth="7"
                        className="stroke-slate-100"
                      />
                      <circle
                        cx="42"
                        cy="42"
                        r={radius}
                        fill="none"
                        strokeWidth="7"
                        strokeLinecap="round"
                        strokeDasharray={circumference}
                        strokeDashoffset={strokeDashoffset}
                        className={`${strokeClass} transition-all duration-300`}
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span className="font-mono tabular-nums text-lg font-semibold text-slate-900 leading-none">
                        {auditSummary.score !== null ? auditSummary.score : '—'}
                      </span>
                      <span className="font-mono tabular-nums text-[10px] text-slate-400 mt-0.5">
                        /100
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5 text-xs">
                    <p className="text-slate-600">
                      {auditSummary.totalChecks > 0
                        ? `${auditSummary.passedChecks} of ${auditSummary.totalChecks} automated Google listing checks passing.`
                        : 'Connect or sync your Google Business Profile to generate automated listing checks.'}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums text-[11px] text-slate-500">
                      <span className="text-emerald-700">{auditSummary.passedChecks} pass</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-700">{auditSummary.warningChecks} warning</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-rose-700">{auditSummary.failedChecks} fail</span>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Google Business Profile Audit Checks
              </h3>
              <span className="font-mono tabular-nums text-[11px] text-slate-500">
                {(gProfile?.auditChecks || []).length} checks
              </span>
            </div>

            {(gProfile?.auditChecks || []).length === 0 ? (
              <p className="text-xs text-slate-500 py-2">
                No automated Google Business Profile checks recorded yet. Complete the connection above to run a live listing audit.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {(gProfile?.auditChecks || []).map((chk) => (
                  <div
                    key={chk.key}
                    className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      {chk.status === 'pass' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : chk.status === 'warning' ? (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-slate-900">{chk.label}</p>
                        <p className="text-slate-500 break-words [overflow-wrap:anywhere]">
                          {chk.detail}
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] font-mono uppercase text-slate-500 shrink-0">
                      {chk.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right: Actionable Local Business SEO Checklist */}
        <div className="xl:col-span-7 min-w-0">
          <SeoChecklist
            workspace={workspace}
            onNavigate={onNavigate}
            currentModule="google"
          />
        </div>
      </div>

      {/* Synced Business Profile Details: Hours, Menus & Photos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Regular & Special Business Hours */}
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Business Hours &amp; Storefront Metadata
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {gProfile?.profileDetails?.locationName
                  ? `${gProfile.profileDetails.accountName || ''} · ${gProfile.profileDetails.locationName}`
                  : 'Synced via Google Business Information API'}
              </p>
            </div>
            <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
          </div>

          {gProfile?.profileDetails ? (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-md bg-slate-50 border border-slate-200">
                <div>
                  <span className="text-[11px] text-slate-500 block">Primary Category</span>
                  <span className="font-medium text-slate-900">
                    {gProfile.profileDetails.primaryCategory || 'Not set'}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 block">Open Status</span>
                  <span className="font-medium text-slate-900">
                    {gProfile.profileDetails.openInfoStatus || 'OPEN'}
                  </span>
                </div>
                {gProfile.profileDetails.address && (
                  <div className="sm:col-span-2">
                    <span className="text-[11px] text-slate-500 block">Address</span>
                    <span className="text-slate-800">{gProfile.profileDetails.address}</span>
                  </div>
                )}
              </div>

              {editableHours.length > 0 ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">
                      Regular Hours ({editableHours.length} period(s))
                    </span>
                    <span className="text-[11px] text-slate-500">IST / Local</span>
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-md px-3">
                    {editableHours.map((period, idx) => (
                      <div
                        key={`${period.openDay}-${idx}`}
                        className="py-2 flex items-center justify-between gap-2 font-mono tabular-nums"
                      >
                        <span className="text-slate-700 font-sans font-medium">
                          {period.openDay}
                        </span>
                        {canManage ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={period.openTime}
                              aria-label={`${period.openDay} open time`}
                              onChange={(e) => {
                                const next = [...editableHours];
                                next[idx] = { ...period, openTime: e.target.value };
                                setEditableHours(next);
                              }}
                              className="w-16 px-1.5 py-0.5 text-xs border border-slate-200 rounded bg-white text-slate-900"
                            />
                            <span className="text-slate-400">–</span>
                            <input
                              type="text"
                              value={period.closeTime}
                              aria-label={`${period.openDay} close time`}
                              onChange={(e) => {
                                const next = [...editableHours];
                                next[idx] = { ...period, closeTime: e.target.value };
                                setEditableHours(next);
                              }}
                              className="w-16 px-1.5 py-0.5 text-xs border border-slate-200 rounded bg-white text-slate-900"
                            />
                          </div>
                        ) : (
                          <span className="text-slate-700">
                            {period.openTime} – {period.closeTime}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>

                  {canManage && (
                    <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={hoursApproved}
                          onChange={(e) => setHoursApproved(e.target.checked)}
                          className="rounded border-slate-300"
                        />
                        <span>Owner approved to update live GBP hours</span>
                      </label>
                      <button
                        type="button"
                        disabled={!hoursApproved || savingHours}
                        onClick={handleSaveApprovedHours}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
                      >
                        {savingHours ? 'Publishing...' : 'Publish Approved Hours'}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-slate-500">
                  No regular opening periods returned yet. Check Google Business Profile hours.
                </p>
              )}

              {gProfile.profileDetails.specialHours.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-1">
                  <span className="font-semibold text-slate-800">
                    Special Hours ({gProfile.profileDetails.specialHours.length})
                  </span>
                  <div className="space-y-1 text-[11px] font-mono text-slate-600">
                    {gProfile.profileDetails.specialHours.slice(0, 5).map((sp, i) => (
                      <div key={`${sp.startDate}-${i}`}>
                        {sp.startDate}:{' '}
                        {sp.closed ? 'Closed' : `${sp.openTime || ''} – ${sp.closeTime || ''}`}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Connect and sync Google Business Profile to load live opening hours, category, and storefront attributes.
            </p>
          )}
        </section>

        {/* Synced Google Business Menus & Photos */}
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Google Business Menus &amp; Photos
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Synced media gallery and Google Food Menus from your verified location
              </p>
            </div>
            <div className="flex items-center gap-2 text-slate-400 shrink-0">
              <Utensils className="w-4 h-4" />
              <Camera className="w-4 h-4" />
            </div>
          </div>

          <div className="space-y-4 text-xs">
            <div>
              <p className="font-semibold text-slate-800 mb-2">
                Food Menus ({gProfile?.profileDetails?.menus?.length || 0} section(s))
              </p>
              {gProfile?.profileDetails?.menus && gProfile.profileDetails.menus.length > 0 ? (
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {gProfile.profileDetails.menus.map((sec, idx) => (
                    <div
                      key={`${sec.sectionName}-${idx}`}
                      className="p-2.5 rounded-md border border-slate-200 bg-slate-50"
                    >
                      <p className="font-medium text-slate-900">
                        {sec.sectionName} ({sec.items.length} items)
                      </p>
                      <div className="mt-1 space-y-0.5 text-[11px] text-slate-600">
                        {sec.items.slice(0, 6).map((item, j) => (
                          <div key={`${item.name}-${j}`} className="flex justify-between gap-2">
                            <span className="truncate">{item.name}</span>
                            {item.price && (
                              <span className="font-mono tabular-nums shrink-0">{item.price}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-slate-500">
                  No Google Food Menu sections synced yet. Ensure food menus are populated in Google Business Profile.
                </p>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100">
              <p className="font-semibold text-slate-800 mb-2">
                Photos &amp; Media ({gProfile?.profileDetails?.photos?.length || 0})
              </p>
              {gProfile?.profileDetails?.photos && gProfile.profileDetails.photos.length > 0 ? (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {gProfile.profileDetails.photos.slice(0, 8).map((photo, idx) => (
                    <a
                      key={photo.name || idx}
                      href={photo.googleUrl || photo.thumbnailUrl || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group relative aspect-square rounded-md overflow-hidden border border-slate-200 bg-slate-100 block"
                    >
                      {photo.thumbnailUrl || photo.googleUrl ? (
                        <img
                          src={photo.thumbnailUrl || photo.googleUrl || ''}
                          alt={photo.description || photo.category || 'GBP media'}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          loading="lazy"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-500">
                          {photo.category}
                        </div>
                      )}
                      <span className="absolute bottom-1 left-1 px-1 py-0.5 text-[9px] font-mono bg-slate-900/75 text-white rounded">
                        {photo.category}
                      </span>
                    </a>
                  ))}
                </div>
              ) : (
                <p className="text-slate-500">
                  No Google Business media items returned yet.
                </p>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* API Quota Monitoring & Caching Telemetry */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-blue-700" />
            <h2 className="text-sm font-semibold text-slate-900">
              API Quota Monitoring &amp; Caching Telemetry
            </h2>
          </div>
          <button
            type="button"
            disabled={loadingQuota}
            onClick={handleRefreshQuotaTelemetry}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingQuota ? 'animate-spin' : ''}`} />
            <span>{loadingQuota ? 'Refreshing...' : 'Refresh Quota Telemetry'}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-md bg-slate-50 border border-slate-200">
            <span className="text-[11px] text-slate-500 block">Outbound API Calls</span>
            <span className="font-mono tabular-nums text-base font-semibold text-slate-900">
              {quotaTelemetry ? quotaTelemetry.totalOutboundRequests : 0}
            </span>
          </div>
          <div className="p-3 rounded-md bg-slate-50 border border-slate-200">
            <span className="text-[11px] text-slate-500 block">Min Request Spacing</span>
            <span className="font-mono tabular-nums text-base font-semibold text-slate-900">
              {quotaTelemetry ? `${quotaTelemetry.minSpacingMs} ms` : '1200 ms'}
            </span>
          </div>
          <div className="p-3 rounded-md bg-slate-50 border border-slate-200">
            <span className="text-[11px] text-slate-500 block">Active Cooldowns</span>
            <span className="font-mono tabular-nums text-base font-semibold text-slate-900">
              {quotaTelemetry ? quotaTelemetry.activeCooldowns.length : 0}
            </span>
          </div>
          <div className="p-3 rounded-md bg-slate-50 border border-slate-200">
            <span className="text-[11px] text-slate-500 block">OAuth Callback Endpoint</span>
            <span className="font-mono text-[11px] text-slate-800 break-all">
              {activeGmbStatus?.oauthConfig?.stableProductionRedirectUri ||
                activeGmbStatus?.oauthConfig?.redirectUri ||
                '/api/auth/google/callback'}
            </span>
          </div>
        </div>
      </section>

      {/* Live Diagnostics Report */}
      {diagnostics && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Google OAuth2 &amp; API Diagnostics ({diagnostics.connectionState})
            </h2>
            <button
              type="button"
              onClick={() => setDiagnostics(null)}
              className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer shrink-0"
            >
              Close
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {diagnostics.liveProbes.map((probe) => (
              <div key={probe.id} className="py-2.5 text-xs flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="font-medium text-slate-900 break-words [overflow-wrap:anywhere]">
                    {probe.label} · <span className="font-mono text-slate-500">{probe.endpoint}</span>
                  </p>
                  <p className="text-slate-600 break-words [overflow-wrap:anywhere]">{probe.detail}</p>
                  {probe.remediation && (
                    <p className="text-amber-800 break-words [overflow-wrap:anywhere]">Fix: {probe.remediation}</p>
                  )}
                </div>
                <span className="font-mono tabular-nums text-[11px] uppercase text-slate-600 shrink-0">
                  {probe.status} {probe.httpStatus ? `(${probe.httpStatus})` : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function LocalSeoKeywordsView({
  workspace,
  onRefresh,
}: {
  workspace: WorkspaceData;
  onRefresh: () => Promise<void>;
}) {
  const [focusTopic, setFocusTopic] = useState('Traditional South Indian Panagam, Heritage Drinks & Snacks');
  const [generating, setGenerating] = useState(false);
  const [adding, setAdding] = useState(false);
  const [kwForm, setKwForm] = useState({
    term: '',
    tamilTerm: '',
    groupName: 'Local Discovery',
    intent: 'transactional',
    opportunityScore: '85',
    recommendation: '',
  });
  const [error, setError] = useState<string | null>(null);

  const handleGenerateAiKeywords = async () => {
    setGenerating(true);
    setError(null);
    try {
      await apiRequest('/api/v1/ai/seo-keywords', {
        method: 'POST',
        body: JSON.stringify({
          restaurantId: workspace.restaurant.id,
          focusTopic,
        }),
      });
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Keyword generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleAddKeyword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kwForm.term.trim()) return;
    setAdding(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${workspace.restaurant.id}/keywords`, {
        method: 'POST',
        body: JSON.stringify({
          term: kwForm.term.trim(),
          tamilTerm: kwForm.tamilTerm.trim(),
          groupName: kwForm.groupName.trim(),
          intent: kwForm.intent,
          opportunityScore: Number(kwForm.opportunityScore) || 80,
          recommendation: kwForm.recommendation.trim(),
        }),
      });
      setKwForm({
        term: '',
        tamilTerm: '',
        groupName: 'Local Discovery',
        intent: 'transactional',
        opportunityScore: '85',
        recommendation: '',
      });
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to add keyword.');
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            Local SEO Keywords (Tamil &amp; English)
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            High-intent search terms for Google Business descriptions, Q&amp;A, and local discovery posts.
          </p>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
          {error}
        </div>
      )}

      {/* AI Generator Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
        <div className="flex-1">
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Generate Bilingual Local SEO Keywords by Topic
          </label>
          <input
            type="text"
            value={focusTopic}
            onChange={(e) => setFocusTopic(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
          />
        </div>
        <button
          type="button"
          disabled={generating}
          onClick={handleGenerateAiKeywords}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{generating ? 'Generating...' : 'Suggest 5 SEO Keywords'}</span>
        </button>
      </div>

      {/* Keywords Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <ResponsiveTableContainer>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">Search Term (English / Tamil)</th>
                <th className="py-2.5 px-4">Group &amp; Intent</th>
                <th className="py-2.5 px-4 text-right">Opportunity</th>
                <th className="py-2.5 px-4">Recommended Placement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {workspace.keywords.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-500">
                    No keywords tracked yet. Click &ldquo;Suggest 5 SEO Keywords&rdquo; or add a term below.
                  </td>
                </tr>
              ) : (
                workspace.keywords.map((kw) => (
                  <tr key={kw.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{kw.term}</p>
                      {kw.tamilTerm && <p className="text-slate-600 mt-0.5">{kw.tamilTerm}</p>}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {kw.groupName} · {kw.intent}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {kw.opportunityScore}/100
                    </td>
                    <td className="py-3 px-4 text-slate-600">{kw.recommendation || 'GBP Posts & Menu'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </ResponsiveTableContainer>
      </div>

      {/* Manual Keyword Entry */}
      <form onSubmit={handleAddKeyword} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
          <Search className="w-4 h-4 text-slate-500" />
          <span>Add Custom Search Keyword</span>
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            required
            placeholder="English keyword *"
            value={kwForm.term}
            onChange={(e) => setKwForm({ ...kwForm, term: e.target.value })}
            className="px-3 py-2 text-xs border border-slate-300 rounded-md"
          />
          <input
            type="text"
            placeholder="Tamil keyword (தமிழ்)"
            value={kwForm.tamilTerm}
            onChange={(e) => setKwForm({ ...kwForm, tamilTerm: e.target.value })}
            className="px-3 py-2 text-xs border border-slate-300 rounded-md"
          />
          <input
            type="number"
            min={1}
            max={100}
            placeholder="Score (1-100)"
            value={kwForm.opportunityScore}
            onChange={(e) => setKwForm({ ...kwForm, opportunityScore: e.target.value })}
            className="px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
          />
          <input
            type="text"
            placeholder="Action note"
            value={kwForm.recommendation}
            onChange={(e) => setKwForm({ ...kwForm, recommendation: e.target.value })}
            className="px-3 py-2 text-xs border border-slate-300 rounded-md"
          />
        </div>
        <button
          type="submit"
          disabled={adding}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{adding ? 'Adding...' : 'Track Keyword'}</span>
        </button>
      </form>
    </div>
  );
}

export function ReviewsReputationView({
  workspace,
  userRole,
  onRefresh,
}: {
  workspace: WorkspaceData;
  userRole: 'owner' | 'manager' | 'operator';
  onRefresh: () => Promise<void>;
}) {
  const [filter, setFilter] = useState<'all' | 'unreplied' | 'complaints'>('all');
  const [draftEdits, setDraftEdits] = useState<Record<number, string>>({});
  const [replyLang, setReplyLang] = useState<string>('Tamil + English');
  const [busyReviewId, setBusyReviewId] = useState<number | null>(null);
  const [newReview, setNewReview] = useState({
    authorName: '',
    rating: '5',
    source: 'Google Business',
    comment: '',
  });
  const [loggingReview, setLoggingReview] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const canApprove = userRole === 'owner' || userRole === 'manager';

  const filteredReviews = workspace.reviews.filter((r) => {
    if (filter === 'unreplied') return r.replyStatus === 'none' || r.replyStatus === 'draft';
    if (filter === 'complaints') return r.complaintFlag || r.rating <= 2;
    return true;
  });

  const handleLogReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newReview.authorName.trim() || !newReview.comment.trim()) return;
    setLoggingReview(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/v1/restaurants/${workspace.restaurant.id}/reviews`, {
        method: 'POST',
        body: JSON.stringify({
          authorName: newReview.authorName.trim(),
          rating: Number(newReview.rating),
          source: newReview.source,
          comment: newReview.comment.trim(),
        }),
      });
      setNewReview({ authorName: '', rating: '5', source: 'Google Business', comment: '' });
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Customer review logged.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to log review.' });
    } finally {
      setLoggingReview(false);
    }
  };

  const handleAiDraft = async (reviewId: number) => {
    setBusyReviewId(reviewId);
    setFeedback(null);
    try {
      const updated = await apiRequest<{ id: number; replyDraft: string }>('/api/v1/ai/review-reply', {
        method: 'POST',
        body: JSON.stringify({
          restaurantId: workspace.restaurant.id,
          reviewId,
          language: replyLang,
        }),
      });
      setDraftEdits((prev) => ({ ...prev, [reviewId]: updated.replyDraft }));
      await onRefresh();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'AI reply draft failed.' });
    } finally {
      setBusyReviewId(null);
    }
  };

  const handleReplyAction = async (
    reviewId: number,
    currentDraft: string,
    action: 'save' | 'approve' | 'publish'
  ) => {
    setBusyReviewId(reviewId);
    setFeedback(null);
    try {
      await apiRequest(`/api/v1/reviews/${reviewId}/reply`, {
        method: 'POST',
        body: JSON.stringify({
          restaurantId: workspace.restaurant.id,
          replyDraft: draftEdits[reviewId] ?? currentDraft,
          action,
        }),
      });
      await onRefresh();
      setFeedback({
        type: 'ok',
        text:
          action === 'approve'
            ? 'Reply approved by owner.'
            : action === 'publish'
              ? 'Approved reply published to Google Business.'
              : 'Draft saved.',
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Reply action failed.' });
    } finally {
      setBusyReviewId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            Reviews &amp; Approval-Gated Replies
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Draft courteous Tamil or English responses and enforce explicit owner approval before public reply dispatch.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={replyLang}
            onChange={(e) => setReplyLang(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
          >
            <option value="Tamil + English">Bilingual (Tamil + English)</option>
            <option value="Tamil">Tamil (தமிழ்)</option>
            <option value="English">English</option>
          </select>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['all', 'unreplied', 'complaints'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1 text-xs font-medium rounded-md capitalize cursor-pointer ${
                  filter === tab ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-md border text-xs ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Reviews List */}
      <div className="space-y-4">
        {filteredReviews.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
            No reviews match the selected filter.
          </div>
        ) : (
          filteredReviews.map((rev) => {
            const textVal = draftEdits[rev.id] ?? rev.replyDraft ?? '';
            return (
              <div key={rev.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">{rev.authorName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums text-amber-700 font-semibold">
                      <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                      {rev.rating}/5
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-500">{rev.source}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-slate-500">{rev.reviewDate}</span>
                  </div>
                  <div className="text-slate-500">
                    Sentiment: <span className="capitalize text-slate-800">{rev.sentiment}</span> · Status:{' '}
                    <span className="font-medium text-slate-900 capitalize">{rev.replyStatus}</span>
                  </div>
                </div>

                <p className="text-sm text-slate-800">{rev.comment}</p>

                <div className="pt-2 space-y-2">
                  <textarea
                    rows={2}
                    value={textVal}
                    onChange={(e) => setDraftEdits({ ...draftEdits, [rev.id]: e.target.value })}
                    placeholder="Write owner reply or click Draft AI Reply..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyReviewId === rev.id}
                      onClick={() => handleAiDraft(rev.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{busyReviewId === rev.id ? 'Working...' : 'Draft AI Reply'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyReviewId === rev.id}
                      onClick={() => handleReplyAction(rev.id, rev.replyDraft, 'save')}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                    >
                      Save Draft
                    </button>
                    {canApprove && (
                      <button
                        type="button"
                        disabled={busyReviewId === rev.id}
                        onClick={() => handleReplyAction(rev.id, rev.replyDraft, 'approve')}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer"
                      >
                        Approve Reply
                      </button>
                    )}
                    {canApprove && rev.replyStatus === 'approved' && (
                      <button
                        type="button"
                        disabled={busyReviewId === rev.id}
                        onClick={() => handleReplyAction(rev.id, rev.replyDraft, 'publish')}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
                      >
                        Publish to Google Business
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Log Incoming Customer Review */}
      <form onSubmit={handleLogReview} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">Log Customer Review</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            required
            placeholder="Reviewer Name *"
            value={newReview.authorName}
            onChange={(e) => setNewReview({ ...newReview, authorName: e.target.value })}
            className="px-3 py-2 text-xs border border-slate-300 rounded-md"
          />
          <select
            value={newReview.rating}
            onChange={(e) => setNewReview({ ...newReview, rating: e.target.value })}
            className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white font-mono"
          >
            <option value="5">5 ★ — Excellent</option>
            <option value="4">4 ★ — Good</option>
            <option value="3">3 ★ — Average</option>
            <option value="2">2 ★ — Below Average</option>
            <option value="1">1 ★ — Complaint</option>
          </select>
          <select
            value={newReview.source}
            onChange={(e) => setNewReview({ ...newReview, source: e.target.value })}
            className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
          >
            <option value="Google Business">Google Business</option>
            <option value="Instagram">Instagram</option>
            <option value="Walk-in Feedback">Walk-in Feedback</option>
          </select>
          <textarea
            rows={2}
            required
            placeholder="Customer comment *"
            value={newReview.comment}
            onChange={(e) => setNewReview({ ...newReview, comment: e.target.value })}
            className="sm:col-span-3 px-3 py-2 text-xs border border-slate-300 rounded-md"
          />
        </div>
        <button
          type="submit"
          disabled={loggingReview}
          className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
        >
          {loggingReview ? 'Saving...' : 'Log Review'}
        </button>
      </form>
    </div>
  );
}

export function CompetitorWatchView({
  workspace,
  userRole,
  onRefresh,
  onNavigate,
}: {
  workspace: WorkspaceData;
  userRole?: string;
  onRefresh: () => Promise<void>;
  onNavigate?: (moduleId: string) => void;
}) {
  return (
    <CompetitorInsightsModule
      workspace={workspace}
      userRole={userRole}
      onRefresh={onRefresh}
      onNavigate={onNavigate}
    />
  );
}
