import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Facebook,
  Instagram,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Unlink,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest, type Integration, type WorkspaceData } from '../../lib/api';
import type {
  MetaAccountMetricsReport,
  MetaMetricsWindowDays,
} from '../../services/meta-account-metrics';

const DEFAULT_META_ID = '29188659877407279';
const DEV_META_REDIRECT_URI =
  'https://ais-dev-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app/auth/meta/callback';
const SHARED_META_REDIRECT_URI =
  'https://ais-pre-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app/auth/meta/callback';

export type MetaChannelHealthState =
  | 'oauth_connected'
  | 'token_expiring'
  | 'token_expired'
  | 'id_linked_pending_oauth'
  | 'disconnected'
  | 'error';

export interface MetaChannelHealthSummary {
  state: MetaChannelHealthState;
  label: string;
  detail: string;
  requiresReauth: boolean;
  daysUntilExpiry: number | null;
}

export interface DiscoveredMetaPage {
  id: string;
  name: string;
  category: string | null;
  instagramBusinessAccount: {
    id: string;
    username: string | null;
    name: string | null;
  } | null;
}

interface MetaDiagnosticsProbe {
  id: string;
  label: string;
  endpoint: string;
  status: 'pass' | 'warning' | 'fail' | 'skipped';
  httpStatus: number | null;
  detail: string;
}

interface MetaDiagnosticsReport {
  checkedAt: string;
  configuredMetaId: string;
  hasAppSecret: boolean;
  redirectUri: string;
  facebookStatus: string;
  facebookIdentity: string;
  instagramStatus: string;
  instagramIdentity: string;
  whatsappStatus: string;
  whatsappIdentity: string;
  vault: {
    present: boolean;
    integrity: 'verified' | 'missing' | 'corrupted';
    storageMode: string;
    expiresAt: string | null;
    updatedAt: string | null;
  };
  liveProbes: MetaDiagnosticsProbe[];
}

export function deriveMetaChannelHealth(
  integration: Integration | undefined | null,
  nowMs: number = Date.now()
): MetaChannelHealthSummary {
  if (!integration || integration.status === 'disconnected') {
    return {
      state: 'disconnected',
      label: 'Disconnected',
      detail: 'No active Meta Page or OAuth session linked.',
      requiresReauth: true,
      daysUntilExpiry: null,
    };
  }

  if (integration.status === 'error') {
    return {
      state: 'error',
      label: 'Connection Error',
      detail: 'Meta Graph API rejected the previous request. Re-authenticate to issue a fresh token.',
      requiresReauth: true,
      daysUntilExpiry: null,
    };
  }

  const hasVaultedOAuth = integration.metadata?.storageMode === 'server_encrypted_aes256_gcm';
  let daysUntilExpiry: number | null = null;

  if (integration.tokenExpiresAt) {
    const expiryMs = Date.parse(integration.tokenExpiresAt);
    if (Number.isFinite(expiryMs)) {
      daysUntilExpiry = Math.ceil((expiryMs - nowMs) / (1000 * 60 * 60 * 24));
      if (expiryMs <= nowMs) {
        return {
          state: 'token_expired',
          label: 'Token Expired',
          detail: 'OAuth token has expired. Re-authenticate via Meta OAuth to restore publishing and insights.',
          requiresReauth: true,
          daysUntilExpiry: 0,
        };
      }
      if (daysUntilExpiry <= 7) {
        return {
          state: 'token_expiring',
          label: `Expiring in ${daysUntilExpiry}d`,
          detail: 'OAuth token expires soon. Re-authenticate now to avoid publishing interruptions.',
          requiresReauth: true,
          daysUntilExpiry,
        };
      }
    }
  }

  if (integration.status === 'expired') {
    return {
      state: 'token_expired',
      label: 'Token Expired',
      detail: 'OAuth session expired. Re-authenticate with Meta OAuth to reconnect.',
      requiresReauth: true,
      daysUntilExpiry: 0,
    };
  }

  if (!hasVaultedOAuth) {
    return {
      state: 'id_linked_pending_oauth',
      label: 'ID Linked · OAuth Needed',
      detail: 'Meta identity is saved, but no encrypted Graph OAuth token is vaulted yet.',
      requiresReauth: true,
      daysUntilExpiry: null,
    };
  }

  return {
    state: 'oauth_connected',
    label: 'Connected · OAuth Verified',
    detail: 'Encrypted AES-256-GCM Graph token active for publishing and engagement sync.',
    requiresReauth: false,
    daysUntilExpiry,
  };
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return 'Never';
  return new Date(parsed).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatMetricNumber(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Unavailable';
  return value.toLocaleString('en-IN');
}

function formatSignedNumber(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Unavailable';
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value.toLocaleString('en-IN')}`;
}

function formatDeltaPct(value: number | null | undefined, suffix: string): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'No prior baseline';
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(1)}% ${suffix}`;
}

export function MetaConnectionsView({
  workspace,
  userRole = 'owner',
  onRefresh,
  onNavigate,
}: {
  workspace: WorkspaceData;
  userRole?: 'owner' | 'manager' | 'operator';
  onRefresh: () => Promise<void>;
  onNavigate: (moduleId: string) => void;
}) {
  const canManage = userRole === 'owner' || userRole === 'manager';
  const restaurantId = workspace.restaurant.id;

  const fbInt = workspace.integrations.find((i) => i.provider === 'facebook');
  const igInt = workspace.integrations.find((i) => i.provider === 'instagram');

  const fbHealth = deriveMetaChannelHealth(fbInt);
  const igHealth = deriveMetaChannelHealth(igInt);

  const redirectUri =
    typeof window !== 'undefined'
      ? `${window.location.origin}/auth/meta/callback`
      : DEV_META_REDIRECT_URI;

  const [metaId, setMetaId] = useState<string>(
    String(fbInt?.metadata?.metaId || igInt?.metadata?.metaId || DEFAULT_META_ID)
  );
  const [facebookPageName, setFacebookPageName] = useState<string>(
    String(fbInt?.metadata?.facebookPageName || workspace.restaurant.name || '')
  );
  const [instagramHandle, setInstagramHandle] = useState<string>(
    String(igInt?.metadata?.instagramHandle || '')
  );
  const [directToken, setDirectToken] = useState<string>('');

  const [authorizing, setAuthorizing] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [exchangingToken, setExchangingToken] = useState(false);
  const [disconnectingProvider, setDisconnectingProvider] = useState<'facebook' | 'instagram' | null>(null);

  const [loadingPages, setLoadingPages] = useState(false);
  const [linkingPageId, setLinkingPageId] = useState<string | null>(null);
  const [pages, setPages] = useState<DiscoveredMetaPage[]>([]);
  const [hasVaultToken, setHasVaultToken] = useState<boolean>(false);
  const [linkedPageId, setLinkedPageId] = useState<string | null>(
    fbInt?.metadata?.facebookPageId ? String(fbInt.metadata.facebookPageId) : null
  );
  const [pagesNotice, setPagesNotice] = useState<string | null>(null);
  const [pagesError, setPagesError] = useState<string | null>(null);

  const [runningDiag, setRunningDiag] = useState(false);
  const [diagnostics, setDiagnostics] = useState<MetaDiagnosticsReport | null>(null);

  const [metricsWindow, setMetricsWindow] = useState<MetaMetricsWindowDays>(28);
  const [activeMetricSeries, setActiveMetricSeries] = useState<'reach' | 'engagement' | 'followerGrowth'>('reach');
  const [loadingMetrics, setLoadingMetrics] = useState(false);
  const [metricsReport, setMetricsReport] = useState<MetaAccountMetricsReport | null>(null);
  const [metricsError, setMetricsError] = useState<string | null>(null);

  const [showAdvancedConfig, setShowAdvancedConfig] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  const processedCallbackTsRef = useRef<number | null>(null);

  useEffect(() => {
    setMetaId(String(fbInt?.metadata?.metaId || igInt?.metadata?.metaId || DEFAULT_META_ID));
    setFacebookPageName(String(fbInt?.metadata?.facebookPageName || workspace.restaurant.name || ''));
    setInstagramHandle(String(igInt?.metadata?.instagramHandle || ''));
    setLinkedPageId(fbInt?.metadata?.facebookPageId ? String(fbInt.metadata.facebookPageId) : null);
  }, [
    fbInt?.metadata?.metaId,
    fbInt?.metadata?.facebookPageName,
    fbInt?.metadata?.facebookPageId,
    igInt?.metadata?.metaId,
    igInt?.metadata?.instagramHandle,
    workspace.restaurant.name,
  ]);

  const loadDiscoveredPages = useCallback(async () => {
    setLoadingPages(true);
    setPagesError(null);
    try {
      const res = await apiRequest<{
        hasVaultToken: boolean;
        pages: DiscoveredMetaPage[];
        linkedFacebookPageId: string | null;
        linkedInstagramBusinessId: string | null;
        notice: string | null;
      }>(`/api/v1/restaurants/${restaurantId}/meta/pages`);
      setHasVaultToken(Boolean(res.hasVaultToken));
      setPages(Array.isArray(res.pages) ? res.pages : []);
      setLinkedPageId(res.linkedFacebookPageId || null);
      setPagesNotice(res.notice || null);
    } catch (err: any) {
      setPages([]);
      setPagesError(err?.message || 'Unable to fetch authorized Meta Pages.');
    } finally {
      setLoadingPages(false);
    }
  }, [restaurantId]);

  const runDiagnostics = useCallback(async () => {
    setRunningDiag(true);
    try {
      const query = new URLSearchParams({ redirectUri });
      const report = await apiRequest<MetaDiagnosticsReport>(
        `/api/v1/restaurants/${restaurantId}/meta/diagnostics?${query.toString()}`
      );
      if (report && typeof report === 'object') {
        setDiagnostics({
          ...report,
          vault: report.vault ?? {
            hasToken: false,
            integrity: 'missing',
            expiresAt: null,
            hasRefreshableToken: false,
          },
          liveProbes: Array.isArray(report.liveProbes) ? report.liveProbes : [],
        });
      }
    } catch (err: any) {
      setNotice({
        type: 'err',
        text: err?.message || 'Could not run Meta Graph v21.0 diagnostics.',
      });
    } finally {
      setRunningDiag(false);
    }
  }, [redirectUri, restaurantId]);

  const loadAccountMetrics = useCallback(
    async (days: MetaMetricsWindowDays = metricsWindow) => {
      setLoadingMetrics(true);
      setMetricsError(null);
      try {
        const res = await apiRequest<MetaAccountMetricsReport>(
          `/api/v1/restaurants/${restaurantId}/meta/account-metrics?days=${days}`
        );
        setMetricsReport(res);
      } catch (err: any) {
        setMetricsError(err?.message || 'Could not load Meta Graph account metrics.');
      } finally {
        setLoadingMetrics(false);
      }
    },
    [metricsWindow, restaurantId]
  );

  useEffect(() => {
    void loadDiscoveredPages();
    void runDiagnostics();
  }, [loadDiscoveredPages, runDiagnostics]);

  useEffect(() => {
    void loadAccountMetrics(metricsWindow);
  }, [loadAccountMetrics, metricsWindow]);

  // Cross-origin popup callback listener (postMessage + BroadcastChannel + localStorage bridge)
  useEffect(() => {
    const processCallbackPayload = async (data: any) => {
      if (!data || data.type !== 'META_OAUTH_CALLBACK') return;
      const eventTs = Number(data.ts || Date.now());
      if (processedCallbackTsRef.current === eventTs) return;
      processedCallbackTsRef.current = eventTs;

      if (data.error) {
        setAuthorizing(false);
        setNotice({
          type: 'err',
          text: `Meta OAuth was declined or failed: ${data.errorDescription || data.error}`,
        });
        return;
      }

      try {
        setAuthorizing(true);
        const exchangeRes = await apiRequest<{
          connected: boolean;
          metaId: string;
          discoveredPagesCount?: number;
          facebookIdentity: string;
          instagramIdentity: string;
        }>(`/api/v1/restaurants/${restaurantId}/meta/oauth/exchange`, {
          method: 'POST',
          body: JSON.stringify({
            metaId: metaId.trim() || DEFAULT_META_ID,
            code: data.code || undefined,
            accessToken: data.accessToken || undefined,
            expiresIn: data.expiresIn || undefined,
            redirectUri,
          }),
        });
        await onRefresh();
        await Promise.all([loadDiscoveredPages(), runDiagnostics(), loadAccountMetrics(metricsWindow)]);
        setNotice({
          type: 'ok',
          text: `Meta OAuth connected (${exchangeRes.facebookIdentity} · ${exchangeRes.instagramIdentity}). Select any authorized Page below to re-link.`,
        });
      } catch (err: any) {
        setNotice({
          type: 'err',
          text: err?.message || 'Meta OAuth credential exchange failed.',
        });
      } finally {
        setAuthorizing(false);
      }
    };

    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      if (!origin.endsWith('.run.app') && !origin.includes('localhost')) return;
      void processCallbackPayload(event.data);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === 'localboost_meta_oauth_result' && event.newValue) {
        try {
          const parsed = JSON.parse(event.newValue);
          localStorage.removeItem('localboost_meta_oauth_result');
          void processCallbackPayload(parsed);
        } catch {
          // Ignore malformed storage payload
        }
      }
    };

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('localboost_meta_oauth');
        bc.onmessage = (ev) => {
          void processCallbackPayload(ev.data);
        };
      }
    } catch {
      bc = null;
    }

    window.addEventListener('message', handleMessage);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('storage', handleStorage);
      if (bc) bc.close();
    };
  }, [loadAccountMetrics, loadDiscoveredPages, metaId, metricsWindow, onRefresh, redirectUri, restaurantId, runDiagnostics]);

  const handleStartOAuth = async (forceRerequest: boolean) => {
    if (!canManage) return;
    setAuthorizing(true);
    setNotice(null);
    try {
      const query = new URLSearchParams({
        metaId: metaId.trim() || DEFAULT_META_ID,
        redirectUri,
      });
      if (forceRerequest) {
        query.set('reauth', '1');
      }
      const { url } = await apiRequest<{ url: string }>(
        `/api/v1/restaurants/${restaurantId}/meta/oauth/url?${query.toString()}`
      );
      const authPopup = window.open(url, 'meta_oauth_popup', 'width=640,height=720');
      if (!authPopup) {
        setAuthorizing(false);
        setShowAdvancedConfig(true);
        setNotice({
          type: 'warn',
          text: 'Your browser blocked the Meta OAuth popup. Allow popups for this site or paste a Meta Graph Access Token in the Advanced panel below.',
        });
      }
    } catch (err: any) {
      setAuthorizing(false);
      setNotice({
        type: 'err',
        text: err?.message || 'Could not start Meta OAuth flow.',
      });
    }
  };

  const handleSelectPage = async (page: DiscoveredMetaPage) => {
    if (!canManage) return;
    setLinkingPageId(page.id);
    setNotice(null);
    try {
      const res = await apiRequest<{
        linked: boolean;
        facebookPageId: string;
        facebookIdentity: string;
        instagramBusinessId: string | null;
        instagramIdentity: string;
      }>(`/api/v1/restaurants/${restaurantId}/meta/pages/select`, {
        method: 'POST',
        body: JSON.stringify({ pageId: page.id }),
      });
      setLinkedPageId(res.facebookPageId);
      await onRefresh();
      await Promise.all([runDiagnostics(), loadAccountMetrics(metricsWindow)]);
      setNotice({
        type: 'ok',
        text: `Linked ${res.facebookIdentity}${
          res.instagramBusinessId ? ` and Instagram ${res.instagramIdentity}` : ' (no Instagram Business account attached to this Page)'
        }.`,
      });
    } catch (err: any) {
      setNotice({
        type: 'err',
        text: err?.message || 'Failed to link the selected Facebook Page.',
      });
    } finally {
      setLinkingPageId(null);
    }
  };

  const handleDisconnectChannel = async (provider: 'facebook' | 'instagram') => {
    if (!canManage) return;
    setDisconnectingProvider(provider);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/integrations/${provider}/disconnect`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await onRefresh();
      await Promise.all([loadDiscoveredPages(), runDiagnostics(), loadAccountMetrics(metricsWindow)]);
      setNotice({
        type: 'ok',
        text: `Disconnected ${provider === 'facebook' ? 'Facebook Page' : 'Instagram Business'} and cleared vaulted Meta OAuth credentials.`,
      });
    } catch (err: any) {
      setNotice({
        type: 'err',
        text: err?.message || `Failed to disconnect ${provider}.`,
      });
    } finally {
      setDisconnectingProvider(null);
    }
  };

  const handleSaveManualIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setSavingConfig(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ configured: boolean; metaId: string }>(
        `/api/v1/restaurants/${restaurantId}/meta/configure`,
        {
          method: 'POST',
          body: JSON.stringify({
            metaId: metaId.trim() || DEFAULT_META_ID,
            facebookPageName: facebookPageName.trim(),
            instagramHandle: instagramHandle.trim(),
          }),
        }
      );
      await onRefresh();
      await runDiagnostics();
      setNotice({
        type: 'ok',
        text: `Saved Meta App ID ${res.metaId} and channel display identities. Click "Re-authenticate with Meta" to issue a live Graph token.`,
      });
    } catch (err: any) {
      setNotice({
        type: 'err',
        text: err?.message || 'Failed to save Meta configuration.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleDirectTokenExchange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    const tokenValue = directToken.trim();
    if (!tokenValue) {
      setNotice({
        type: 'warn',
        text: 'Paste a Meta Graph User, Page, or System User Access Token first.',
      });
      return;
    }
    setExchangingToken(true);
    setNotice(null);
    try {
      const res = await apiRequest<{
        connected: boolean;
        metaId: string;
        discoveredPagesCount: number;
        facebookIdentity: string;
        instagramIdentity: string;
      }>(`/api/v1/restaurants/${restaurantId}/meta/oauth/exchange`, {
        method: 'POST',
        body: JSON.stringify({
          metaId: metaId.trim() || DEFAULT_META_ID,
          redirectUri,
          accessToken: tokenValue,
        }),
      });
      setDirectToken('');
      await onRefresh();
      await Promise.all([loadDiscoveredPages(), runDiagnostics(), loadAccountMetrics(metricsWindow)]);
      setNotice({
        type: 'ok',
        text: `Verified token and vaulted credentials (${res.discoveredPagesCount} Page(s) discovered · ${res.facebookIdentity}).`,
      });
    } catch (err: any) {
      setNotice({
        type: 'err',
        text: err?.message || 'Meta Graph API rejected the access token.',
      });
    } finally {
      setExchangingToken(false);
    }
  };

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      setNotice({ type: 'warn', text: `Copy manually: ${value}` });
    }
  };

  const renderHealthIndicator = (health: MetaChannelHealthSummary) => {
    if (health.state === 'oauth_connected') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{health.label}</span>
        </span>
      );
    }
    if (health.state === 'id_linked_pending_oauth' || health.state === 'token_expiring') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{health.label}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        <span>{health.label}</span>
      </span>
    );
  };

  const channels: Array<{
    provider: 'facebook' | 'instagram';
    title: string;
    icon: typeof Facebook;
    integration: Integration | undefined;
    health: MetaChannelHealthSummary;
    primaryIdLabel: string;
    primaryIdValue: string;
  }> = [
    {
      provider: 'facebook',
      title: 'Facebook Page',
      icon: Facebook,
      integration: fbInt,
      health: fbHealth,
      primaryIdLabel: 'Page ID',
      primaryIdValue: fbInt?.metadata?.facebookPageId
        ? String(fbInt.metadata.facebookPageId)
        : 'Not discovered',
    },
    {
      provider: 'instagram',
      title: 'Instagram Business',
      icon: Instagram,
      integration: igInt,
      health: igHealth,
      primaryIdLabel: 'IG Business ID',
      primaryIdValue: igInt?.metadata?.instagramBusinessId
        ? String(igInt.metadata.instagramBusinessId)
        : 'Not discovered',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">
            Meta Account &amp; Page Connections
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            {workspace.restaurant.name} · Facebook Pages · Instagram Business · Meta Graph API v21.0 OAuth2
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={runningDiag || loadingPages || loadingMetrics}
            onClick={() => {
              void Promise.all([
                onRefresh(),
                loadDiscoveredPages(),
                runDiagnostics(),
                loadAccountMetrics(metricsWindow),
              ]);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${runningDiag || loadingPages || loadingMetrics ? 'animate-spin' : ''}`} />
            <span>Check Status</span>
          </button>
          <button
            type="button"
            disabled={!canManage || authorizing}
            onClick={() => void handleStartOAuth(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            {authorizing ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Waiting for Meta OAuth...</span>
              </>
            ) : (
              <>
                <Link2 className="w-3.5 h-3.5" />
                <span>Re-authenticate with Meta</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Role restriction notice for operators */}
      {!canManage && (
        <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50 text-xs text-slate-700">
          You have view-only access as an Operator. Ask a Workspace Owner or Manager to re-authenticate Meta OAuth or switch linked Facebook Pages.
        </div>
      )}

      {/* Action feedback notice */}
      {notice && (
        <div
          className={`p-3.5 rounded-md border text-xs flex items-start justify-between gap-3 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : notice.type === 'warn'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notification"
            className="text-current opacity-60 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Linked Facebook & Instagram Status Grid (Single-elevation flat panels) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {channels.map(({ provider, title, icon: Icon, integration, health, primaryIdLabel, primaryIdValue }) => {
          const permissions = integration?.permissions || [];
          const isDisconnecting = disconnectingProvider === provider;
          return (
            <div
              key={provider}
              className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200 flex flex-col justify-between"
            >
              <div className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-5 h-5 text-slate-700 shrink-0" />
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
                      <p className="text-xs text-slate-600 truncate mt-0.5">
                        {integration?.accountIdentity || 'Not connected'}
                      </p>
                    </div>
                  </div>
                  {renderHealthIndicator(health)}
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">{health.detail}</p>

                <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs pt-1">
                  <div>
                    <dt className="text-[11px] text-slate-500">{primaryIdLabel}</dt>
                    <dd className="font-mono tabular-nums text-slate-900 mt-0.5 truncate">
                      {primaryIdValue}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500">Meta App ID</dt>
                    <dd className="font-mono tabular-nums text-slate-900 mt-0.5 truncate">
                      {String(integration?.metadata?.metaId || metaId || DEFAULT_META_ID)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500">Last Synced</dt>
                    <dd className="font-mono tabular-nums text-slate-700 mt-0.5">
                      {formatDateTime(integration?.lastSyncAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500">Token Expiry</dt>
                    <dd className="font-mono tabular-nums text-slate-700 mt-0.5">
                      {integration?.tokenExpiresAt
                        ? formatDateTime(integration.tokenExpiresAt)
                        : 'No OAuth token'}
                    </dd>
                  </div>
                </dl>

                <div className="pt-2 border-t border-slate-100">
                  <p className="text-[11px] text-slate-500 mb-1">Granted Permissions</p>
                  <p className="text-[11px] font-mono text-slate-700 leading-relaxed break-words">
                    {permissions.length > 0 ? permissions.join(' · ') : 'None granted yet'}
                  </p>
                </div>
              </div>

              <div className="px-5 py-3 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 rounded-b-lg">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!canManage || authorizing}
                    onClick={() => void handleStartOAuth(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{health.requiresReauth ? 'Authorize OAuth' : 'Re-authenticate'}</span>
                  </button>
                  {integration?.status === 'connected' && (
                    <button
                      type="button"
                      disabled={!canManage || isDisconnecting}
                      onClick={() => void handleDisconnectChannel(provider)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-200 bg-white text-red-700 hover:bg-red-50 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                    >
                      {isDisconnecting ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Unlink className="w-3 h-3" />
                      )}
                      <span>Disconnect</span>
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('social_intelligence')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
                >
                  <span>Social Intelligence</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Linked Account Reach, Engagement & Follower Growth (Meta Graph API v21.0) */}
      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-slate-700 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900">
                Linked Account Reach, Engagement &amp; Follower Growth
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {metricsReport
                ? `${metricsReport.windowDays}-day window (${metricsReport.startDate} to ${metricsReport.endDate}) · Meta Graph API v21.0 · Synced ${formatDateTime(metricsReport.fetchedAt)}`
                : 'Live Facebook Page and Instagram Business insights fetched directly from Meta Graph API v21.0.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {([7, 14, 28] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setMetricsWindow(days)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    metricsWindow === days
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {days}d
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={loadingMetrics}
              onClick={() => void loadAccountMetrics(metricsWindow)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingMetrics ? 'animate-spin' : ''}`} />
              <span>Refresh Metrics</span>
            </button>
          </div>
        </div>

        {loadingMetrics && !metricsReport ? (
          <div className="p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[1, 2, 3].map((slot) => (
                <div key={slot} className="h-24 rounded-md bg-slate-100 animate-pulse" />
              ))}
            </div>
            <div className="h-56 rounded-md bg-slate-100 animate-pulse" />
          </div>
        ) : metricsError ? (
          <div className="p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-red-50/40">
            <div className="text-xs text-red-800">
              <p className="font-medium">Unable to load Meta Graph metrics</p>
              <p className="mt-0.5 text-red-700">{metricsError}</p>
            </div>
            <button
              type="button"
              disabled={loadingMetrics}
              onClick={() => void loadAccountMetrics(metricsWindow)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-red-200 bg-white text-red-800 hover:bg-red-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : !metricsReport || metricsReport.status === 'oauth_required' ? (
          <div className="p-8 text-center">
            <p className="text-sm font-medium text-slate-800">
              Meta OAuth Required for Live Reach, Engagement &amp; Follower Growth
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-xl mx-auto">
              {metricsReport?.notice ||
                'Connect your Facebook Page and Instagram Business account via Meta OAuth2 to fetch verified account reach, engagement, and follower growth directly from Meta Graph API v21.0.'}
            </p>
            {metricsReport && metricsReport.missingPermissions.length > 0 && (
              <p className="text-[11px] font-mono text-slate-500 mt-2">
                Required scopes: {metricsReport.missingPermissions.join(' · ')}
              </p>
            )}
            <button
              type="button"
              disabled={!canManage || authorizing}
              onClick={() => void handleStartOAuth(true)}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Authorize Insights with Meta</span>
            </button>
          </div>
        ) : metricsReport.status === 'permission_required' || metricsReport.status === 'error' ? (
          <div className="p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-amber-50/40">
            <div className="space-y-1 text-xs">
              <p className="font-semibold text-amber-900">
                Meta Graph Insights Permission or Linked Account Required
              </p>
              <p className="text-amber-800">
                {metricsReport.notice ||
                  'Meta Graph API did not return insights for the currently linked Page or Instagram Business account.'}
              </p>
              {metricsReport.missingPermissions.length > 0 && (
                <p className="text-[11px] font-mono text-amber-900/80">
                  Missing scopes: {metricsReport.missingPermissions.join(' · ')}
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={!canManage || authorizing}
              onClick={() => void handleStartOAuth(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Re-authenticate Scopes</span>
            </button>
          </div>
        ) : (
          <>
            {/* Combined KPI Strip (Hairline-divided flat columns) */}
            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200">
              <div className="p-5 space-y-1.5">
                <p className="text-xs font-medium text-slate-500">
                  Total Reach ({metricsReport.windowDays}d)
                </p>
                <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                  {formatMetricNumber(metricsReport.totals.reach)}
                </p>
                <p
                  className={`text-xs font-mono tabular-nums ${
                    metricsReport.totals.reachDeltaPct === null
                      ? 'text-slate-500'
                      : metricsReport.totals.reachDeltaPct >= 0
                        ? 'text-emerald-700'
                        : 'text-red-700'
                  }`}
                >
                  {formatDeltaPct(metricsReport.totals.reachDeltaPct, 'vs prior period')}
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  FB {formatMetricNumber(metricsReport.facebook.reach)} · IG{' '}
                  {formatMetricNumber(metricsReport.instagram.reach)}
                </p>
              </div>

              <div className="p-5 space-y-1.5">
                <p className="text-xs font-medium text-slate-500">
                  Total Engagement ({metricsReport.windowDays}d)
                </p>
                <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                  {formatMetricNumber(metricsReport.totals.engagement)}
                </p>
                <p
                  className={`text-xs font-mono tabular-nums ${
                    metricsReport.totals.engagementDeltaPct === null
                      ? 'text-slate-500'
                      : metricsReport.totals.engagementDeltaPct >= 0
                        ? 'text-emerald-700'
                        : 'text-red-700'
                  }`}
                >
                  {formatDeltaPct(metricsReport.totals.engagementDeltaPct, 'vs prior period')}
                  {metricsReport.totals.engagementRatePct !== null
                    ? ` · ${metricsReport.totals.engagementRatePct.toFixed(1)}% rate`
                    : ''}
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  FB {formatMetricNumber(metricsReport.facebook.engagement)} · IG{' '}
                  {formatMetricNumber(metricsReport.instagram.engagement)}
                </p>
              </div>

              <div className="p-5 space-y-1.5">
                <p className="text-xs font-medium text-slate-500">
                  Net Follower Growth ({metricsReport.windowDays}d)
                </p>
                <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                  {formatSignedNumber(metricsReport.totals.netFollowerGrowth)}
                </p>
                <p
                  className={`text-xs font-mono tabular-nums ${
                    metricsReport.totals.followerGrowthPct === null
                      ? 'text-slate-500'
                      : metricsReport.totals.followerGrowthPct >= 0
                        ? 'text-emerald-700'
                        : 'text-red-700'
                  }`}
                >
                  {metricsReport.totals.followerGrowthPct !== null
                    ? `${metricsReport.totals.followerGrowthPct >= 0 ? '+' : ''}${metricsReport.totals.followerGrowthPct.toFixed(2)}% audience growth`
                    : 'Follower delta requires ≥100 followers on IG / Page insights'}
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  Total Followers {formatMetricNumber(metricsReport.totals.followers)} (FB{' '}
                  {formatMetricNumber(metricsReport.facebook.followers)} · IG{' '}
                  {formatMetricNumber(metricsReport.instagram.followers)})
                </p>
              </div>
            </div>

            {/* Daily Trend Chart */}
            <div className="p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md self-start">
                  {(
                    [
                      ['reach', 'Daily Reach'],
                      ['engagement', 'Daily Engagement'],
                      ['followerGrowth', 'Daily Follower Growth'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setActiveMetricSeries(key)}
                      className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        activeMetricSeries === key
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-4 text-[11px] text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-0.5 bg-blue-700 inline-block" aria-hidden="true" />
                    <span>Facebook Page</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-0.5 bg-slate-900 inline-block" aria-hidden="true" />
                    <span>Instagram Business</span>
                  </span>
                </div>
              </div>

              {metricsReport.dailySeries.length === 0 ? (
                <p className="text-xs text-slate-500 py-10 text-center">
                  No daily insight data points were returned by Meta Graph API for this {metricsReport.windowDays}-day window.
                </p>
              ) : activeMetricSeries === 'followerGrowth' ? (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={metricsReport.dailySeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(d) => String(d).slice(5)} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip />
                      <Bar dataKey="fbFollowerGrowth" name="Facebook Net Followers" fill="#1d4ed8" radius={[2, 2, 0, 0]} />
                      <Bar dataKey="igFollowerGrowth" name="Instagram New Followers" fill="#0f172a" radius={[2, 2, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={metricsReport.dailySeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(d) => String(d).slice(5)} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip />
                      <Area
                        type="monotone"
                        dataKey={activeMetricSeries === 'reach' ? 'fbReach' : 'fbEngagement'}
                        name={activeMetricSeries === 'reach' ? 'Facebook Reach' : 'Facebook Engagement'}
                        stroke="#1d4ed8"
                        fill="#dbeafe"
                        fillOpacity={0.55}
                        strokeWidth={2}
                      />
                      <Area
                        type="monotone"
                        dataKey={activeMetricSeries === 'reach' ? 'igReach' : 'igEngagement'}
                        name={activeMetricSeries === 'reach' ? 'Instagram Reach' : 'Instagram Engagement'}
                        stroke="#0f172a"
                        fill="#e2e8f0"
                        fillOpacity={0.45}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Per-Account Breakdown Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-5">Linked Account</th>
                    <th className="py-2.5 px-4 text-right">Followers</th>
                    <th className="py-2.5 px-4 text-right">Follower Growth ({metricsReport.windowDays}d)</th>
                    <th className="py-2.5 px-4 text-right">Reach</th>
                    <th className="py-2.5 px-4 text-right">Engagement</th>
                    <th className="py-2.5 px-4 text-right">Eng. Rate</th>
                    <th className="py-2.5 px-5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {[
                    { key: 'facebook', channel: 'Facebook Page', summary: metricsReport.facebook },
                    { key: 'instagram', channel: 'Instagram Business', summary: metricsReport.instagram },
                  ].map(({ key, channel, summary }) => (
                    <tr key={key} className="hover:bg-slate-50/60">
                      <td className="py-3 px-5">
                        <p className="font-medium text-slate-900">{channel}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {summary.accountName || 'Not linked'}
                          {summary.accountId ? ` · ID ${summary.accountId}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                        {formatMetricNumber(summary.followers)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <span
                          className={
                            summary.netFollowerGrowth === null
                              ? 'text-slate-400'
                              : summary.netFollowerGrowth >= 0
                                ? 'text-emerald-700 font-medium'
                                : 'text-red-700 font-medium'
                          }
                        >
                          {formatSignedNumber(summary.netFollowerGrowth)}
                        </span>
                        {summary.followerGrowthPct !== null && (
                          <span className="block text-[10px] text-slate-500">
                            {summary.followerGrowthPct >= 0 ? '+' : ''}
                            {summary.followerGrowthPct.toFixed(2)}%
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                        <span>{formatMetricNumber(summary.reach)}</span>
                        {summary.reachDeltaPct !== null && (
                          <span
                            className={`block text-[10px] ${
                              summary.reachDeltaPct >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {summary.reachDeltaPct >= 0 ? '+' : ''}
                            {summary.reachDeltaPct.toFixed(1)}%
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                        <span>{formatMetricNumber(summary.engagement)}</span>
                        {summary.engagementDeltaPct !== null && (
                          <span
                            className={`block text-[10px] ${
                              summary.engagementDeltaPct >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {summary.engagementDeltaPct >= 0 ? '+' : ''}
                            {summary.engagementDeltaPct.toFixed(1)}%
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {summary.engagementRatePct !== null ? `${summary.engagementRatePct.toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-3 px-5 text-right">
                        {summary.connected ? (
                          <span className="text-xs font-medium text-emerald-700 whitespace-nowrap">Live</span>
                        ) : (
                          <span className="text-xs text-amber-700 whitespace-nowrap">
                            {summary.accountId ? 'Needs Insights Scope' : 'Not Linked'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {(metricsReport.notice || metricsReport.missingPermissions.length > 0) && (
              <div className="px-5 py-3.5 bg-amber-50/40 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
                <div className="text-amber-900 space-y-0.5">
                  {metricsReport.notice && <p>{metricsReport.notice}</p>}
                  {metricsReport.missingPermissions.length > 0 && (
                    <p className="text-[11px] font-mono text-amber-800">
                      Missing scopes: {metricsReport.missingPermissions.join(' · ')}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={!canManage || authorizing}
                  onClick={() => void handleStartOAuth(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-amber-300 bg-white text-amber-900 hover:bg-amber-50 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Grant Insights Scopes</span>
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Authorized Facebook Pages & Instagram Re-Link Table */}
      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Authorized Facebook Pages &amp; Linked Instagram Accounts
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Switch or re-link the active Facebook Page and its paired Instagram Business profile for {workspace.restaurant.name}.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loadingPages}
              onClick={() => void loadDiscoveredPages()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingPages ? 'animate-spin' : ''}`} />
              <span>Reload Pages</span>
            </button>
            <button
              type="button"
              disabled={!canManage || authorizing}
              onClick={() => void handleStartOAuth(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Re-select Pages in Meta</span>
            </button>
          </div>
        </div>

        {loadingPages ? (
          <div className="p-6 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Querying Meta Graph v21.0 for authorized Pages...</span>
          </div>
        ) : pagesError ? (
          <div className="p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-red-50/40">
            <div className="text-xs text-red-800">
              <p className="font-medium">Could not list Meta Pages</p>
              <p className="mt-0.5 text-red-700">{pagesError}</p>
            </div>
            <button
              type="button"
              disabled={!canManage || authorizing}
              onClick={() => void handleStartOAuth(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Re-authenticate OAuth</span>
            </button>
          </div>
        ) : !hasVaultToken || pages.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm font-medium text-slate-800">
              {hasVaultToken ? 'No Facebook Pages Authorized Yet' : 'OAuth Authorization Required to List Pages'}
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-lg mx-auto">
              {pagesNotice ||
                'Connect via Meta OAuth2 so LocalBoost can securely discover your Facebook Pages and paired Instagram Business accounts for publishing and sentiment sync.'}
            </p>
            <button
              type="button"
              disabled={!canManage || authorizing}
              onClick={() => void handleStartOAuth(true)}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Authorize &amp; Discover Pages</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-5">Facebook Page</th>
                  <th className="py-2.5 px-4">Page ID</th>
                  <th className="py-2.5 px-4">Linked Instagram Business</th>
                  <th className="py-2.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {pages.map((page) => {
                  const isLinked = linkedPageId === page.id;
                  const isBusy = linkingPageId === page.id;
                  return (
                    <tr key={page.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-5">
                        <p className="font-medium text-slate-900">{page.name}</p>
                        {page.category && (
                          <p className="text-[11px] text-slate-500 mt-0.5">{page.category}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                        {page.id}
                      </td>
                      <td className="py-3 px-4">
                        {page.instagramBusinessAccount ? (
                          <div>
                            <p className="font-medium text-slate-800">
                              {page.instagramBusinessAccount.username
                                ? `@${page.instagramBusinessAccount.username}`
                                : page.instagramBusinessAccount.name || 'Instagram Business'}
                            </p>
                            <p className="text-[11px] font-mono tabular-nums text-slate-500">
                              IG {page.instagramBusinessAccount.id}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">No Instagram Business linked</span>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right">
                        {isLinked ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 whitespace-nowrap">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Linked Active Page</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={!canManage || Boolean(linkingPageId)}
                            onClick={() => void handleSelectPage(page)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                          >
                            {isBusy ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>Linking...</span>
                              </>
                            ) : (
                              <span>Link This Page</span>
                            )}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Live Meta Graph Diagnostics */}
      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Meta Graph API v21.0 Vault &amp; Health Diagnostics
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {diagnostics
                ? `Last checked ${formatDateTime(diagnostics.checkedAt)} · Vault integrity: ${diagnostics.vault?.integrity ?? 'unknown'} · App Secret: ${diagnostics.hasAppSecret ? 'Configured' : 'Token flow fallback'}`
                : 'Verifies AES-256-GCM token storage and live Meta Graph identity access.'}
            </p>
          </div>
          <button
            type="button"
            disabled={runningDiag}
            onClick={() => void runDiagnostics()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${runningDiag ? 'animate-spin' : ''}`} />
            <span>Run Diagnostics</span>
          </button>
        </div>

        {diagnostics && Array.isArray(diagnostics.liveProbes) && diagnostics.liveProbes.length > 0 ? (
          <div className="divide-y divide-slate-100">
            {diagnostics.liveProbes.map((probe) => (
              <div
                key={probe.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {probe.status === 'pass' ? (
                      <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : probe.status === 'warning' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                    )}
                    <span className="font-medium text-slate-900">{probe.label}</span>
                    {probe.httpStatus !== null && (
                      <span className="font-mono tabular-nums text-[11px] text-slate-500">
                        HTTP {probe.httpStatus}
                      </span>
                    )}
                  </div>
                  <p className="text-slate-600 mt-1 pl-6">{probe.detail}</p>
                </div>
                <span className="font-mono text-[11px] text-slate-400 pl-6 sm:pl-0 shrink-0">
                  {probe.endpoint}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-5 text-xs text-slate-500">
            {runningDiag ? 'Running Meta Graph probes...' : 'Run diagnostics to inspect live token and endpoint status.'}
          </div>
        )}
      </div>

      {/* Advanced Configuration: Redirect URIs, Manual Meta ID & Direct Graph Token */}
      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-5 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              OAuth Callback URIs, Meta App ID &amp; Direct Token Setup
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Copy exact Meta OAuth Redirect URIs for your Facebook Developer App, update Meta ID, or paste a Graph token if popups are blocked.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAdvancedConfig((prev) => !prev)}
            className="px-3 py-1.5 text-xs font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            {showAdvancedConfig ? 'Hide Setup' : 'Configure Setup'}
          </button>
        </div>

        {showAdvancedConfig && (
          <div className="p-5 space-y-6">
            {/* OAuth Redirect URIs */}
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-800">
                Valid OAuth Redirect URIs (add to Meta App Dashboard → Facebook Login → Settings)
              </p>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {[
                  { key: 'dev', label: 'Development Callback URL', url: DEV_META_REDIRECT_URI },
                  { key: 'shared', label: 'Shared / Deployed Callback URL', url: SHARED_META_REDIRECT_URI },
                ].map((item) => (
                  <div
                    key={item.key}
                    className="border border-slate-200 rounded-md p-3 flex items-center justify-between gap-2 bg-slate-50/50"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-slate-600">{item.label}</p>
                      <p className="text-[11px] font-mono text-slate-900 truncate mt-0.5">{item.url}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopy(item.key, item.url)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {copiedKey === item.key ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Meta ID & Display Identities Form */}
            <form
              onSubmit={handleSaveManualIdentity}
              className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end pt-4 border-t border-slate-100"
            >
              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Meta App / Business ID
                </label>
                <input
                  type="text"
                  value={metaId}
                  onChange={(e) => setMetaId(e.target.value)}
                  disabled={!canManage}
                  placeholder={DEFAULT_META_ID}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md text-slate-900 disabled:bg-slate-50"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Facebook Page Name
                </label>
                <input
                  type="text"
                  value={facebookPageName}
                  onChange={(e) => setFacebookPageName(e.target.value)}
                  disabled={!canManage}
                  placeholder={workspace.restaurant.name}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md text-slate-900 disabled:bg-slate-50"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Instagram Handle
                </label>
                <input
                  type="text"
                  value={instagramHandle}
                  onChange={(e) => setInstagramHandle(e.target.value)}
                  disabled={!canManage}
                  placeholder="@paanagam.cafe"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md text-slate-900 disabled:bg-slate-50"
                />
              </div>
              <div className="md:col-span-3">
                <button
                  type="submit"
                  disabled={!canManage || savingConfig}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-900 bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                >
                  {savingConfig ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  <span>Save Meta Identity</span>
                </button>
              </div>
            </form>

            {/* Direct Graph Access Token Vault Form */}
            <form
              onSubmit={handleDirectTokenExchange}
              className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end pt-4 border-t border-slate-100"
            >
              <div className="md:col-span-9">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Direct Meta Graph Access Token (optional fallback if OAuth popup is blocked)
                </label>
                <input
                  type="password"
                  value={directToken}
                  onChange={(e) => setDirectToken(e.target.value)}
                  disabled={!canManage}
                  placeholder="Paste User, Page, or System User Access Token (encrypted in AES-256-GCM on server)"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md text-slate-900 disabled:bg-slate-50"
                />
              </div>
              <div className="md:col-span-3">
                <button
                  type="submit"
                  disabled={!canManage || exchangingToken}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-45 cursor-pointer whitespace-nowrap"
                >
                  {exchangingToken ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="w-3.5 h-3.5" />
                  )}
                  <span>Verify &amp; Vault Token</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

export default MetaConnectionsView;
