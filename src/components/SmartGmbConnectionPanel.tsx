import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import {
  apiRequest,
  type GbpSyncStatusSnapshot,
  type GmbConnectionStatusResponse,
} from '../lib/api';
interface SmartGmbConnectionPanelProps {
  restaurantId: number;
  canManage: boolean;
  selectedLocationIndex?: number;
  initialStatus?: GmbConnectionStatusResponse | null;
  syncState?: GbpSyncStatusSnapshot | null;
  onStatusChange?: (status: GmbConnectionStatusResponse) => void;
  onWorkspaceRefresh?: () => Promise<void>;
}

const GMB_KEEPALIVE_INTERVAL_MS = 15 * 60 * 1000;

export function SmartGmbConnectionPanel({
  restaurantId,
  canManage,
  selectedLocationIndex = 0,
  initialStatus = null,
  syncState = null,
  onStatusChange,
  onWorkspaceRefresh,
}: SmartGmbConnectionPanelProps) {
  const [status, setStatus] = useState<GmbConnectionStatusResponse | null>(initialStatus);
  const [checking, setChecking] = useState<boolean>(!initialStatus);
  const [connecting, setConnecting] = useState<boolean>(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (pollRef.current !== null) window.clearInterval(pollRef.current);
    popupRef.current?.close();
  }, [restaurantId]);

  const checkConnectionStatus = useCallback(
    async (force: boolean = false, silent: boolean = false) => {
      if (!silent) {
        setChecking(true);
      }
      try {
        const params = new URLSearchParams();
        if (force) {
          params.set('force', 'true');
        }
        if (typeof window !== 'undefined' && window.location?.origin) {
          params.set('origin', window.location.origin);
        }
        const qs = params.toString();
        const query = qs ? `?${qs}` : '';
        const res = await apiRequest<GmbConnectionStatusResponse>(
          `/api/v1/restaurants/${restaurantId}/google/connection-status${query}`
        );
        setStatus(res);
        onStatusChange?.(res);
        return res;
      } catch (err: any) {
        const fallback: GmbConnectionStatusResponse = {
          state: 'API_ERROR',
          connected: false,
          message: 'Unable to verify Google Business Profile connection status.',
          error: err?.message || 'Backend connection check failed.',
          canRetry: true,
          autoRefreshed: false,
          accountName: null,
          locationName: null,
          locationTitle: null,
          accountEmail: null,
          checkedAt: new Date().toISOString(),
        };
        setStatus(fallback);
        onStatusChange?.(fallback);
        return fallback;
      } finally {
        if (!silent) {
          setChecking(false);
        }
      }
    },
    [restaurantId, onStatusChange]
  );

  useEffect(() => {
    void checkConnectionStatus(false, Boolean(initialStatus?.state === 'CONNECTED'));
  }, [checkConnectionStatus, initialStatus?.state]);


  useEffect(() => {
    if (status?.state !== 'CONNECTED') return;
    const timer = window.setInterval(() => {
      void checkConnectionStatus(false, true);
    }, GMB_KEEPALIVE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [status?.state, checkConnectionStatus]);

  const handleBackendOAuthConnect = async (includeVisibilityReadScopes = false) => {
    if (!canManage || connecting) return;
    const popup = window.open('about:blank', 'localboost_google_oauth', 'width=600,height=720,scrollbars=yes,resizable=yes');
    if (!popup) { setActionMessage({ type: 'err', text: 'Allow Google authorization popups and retry.' }); return; }
    popupRef.current = popup;
    setConnecting(true);
    setActionMessage(null);
    try {
      const res = await apiRequest<{ url: string; redirectUri: string }>(
        `/api/v1/restaurants/${restaurantId}/google/oauth/authorize-url`, {
          method: 'POST',
          body: JSON.stringify({ loginHint: status?.accountEmail || undefined, locationIndex: selectedLocationIndex, origin: window.location.origin, includeVisibilityReadScopes }),
        });
      const authUrl = new URL(res.url);
      if (authUrl.origin !== 'https://accounts.google.com') throw new Error('Invalid Google authorization origin.');
      popup.location.replace(res.url);
      const deadline = Date.now() + 10 * 60_000;
      pollRef.current = window.setInterval(async () => {
        if (!popup.closed && Date.now() < deadline) return;
        if (pollRef.current !== null) window.clearInterval(pollRef.current);
        pollRef.current = null;
        if (!popup.closed) popup.close();
        popupRef.current = null;
        setConnecting(false);
        const verified = await checkConnectionStatus(true);
        setActionMessage(verified.state === 'CONNECTED' && verified.connected
          ? { type: 'ok', text: includeVisibilityReadScopes ? 'Business Profile verified. Open Search Intelligence to verify the separate read permissions and actual metrics.' : 'Google Business Profile connection verified by the backend.' }
          : { type: 'err', text: 'Google Business Profile connection was not verified. Check the status below.' });
        await onWorkspaceRefresh?.();
      }, 600);
    } catch (err: any) {
      popup.close(); popupRef.current = null;
      setConnecting(false);
      setActionMessage({ type: 'err', text: err?.message || 'Unable to start Google Business OAuth authorization.' });
    }
  };

  const handleDisconnectGoogle = async () => {
    if (!canManage) return;
    setActionMessage(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/integrations/google_business/disconnect`, { method: 'POST', body: JSON.stringify({}) });
      const verified = await checkConnectionStatus(true);
      setActionMessage(verified.state === 'DISCONNECTED' || verified.state === 'NOT_CONNECTED'
        ? { type: 'ok', text: 'Google Business Profile disconnected.' }
        : { type: 'err', text: 'Disconnect could not be verified.' });
      await onWorkspaceRefresh?.();
    } catch {
      setActionMessage({ type: 'err', text: 'Google Business Profile disconnect failed.' });
    }
  };

  if (checking && !status) return (
    <div className="p-5 flex items-center gap-2 text-sm"><RefreshCw className="w-4 h-4 animate-spin" />Verifying Google Business Profile connection status...</div>
  );

  // Only dedicated backend status can establish a connection.
  if (status?.state === 'CONNECTED' && status.connected) {
    if (syncState?.sync_status === 'failed') {
      const syncErrMsg =
        syncState.last_error ||
        'Google rejected the latest Business Profile performance sync.';

      return (
        <div
          data-testid="gmb-connected-sync-error"
          className="bg-white border border-rose-200 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
            {canManage && <button type="button" disabled={connecting} onClick={() => void handleBackendOAuthConnect(true)} className="rounded-md border bg-white px-3 py-2 text-xs font-medium text-slate-900 disabled:opacity-60">Authorize Search Console + Analytics (read-only)</button>}
                <h2 className="text-sm font-semibold text-slate-900">
                  Google Business Profile — Sync Attention Needed
                </h2>
                {status?.accountEmail && (
                  <span className="text-xs font-mono text-slate-500 truncate">
                    {status.accountEmail}
                  </span>
                )}
              </div>
              <p className="text-xs font-medium text-rose-800 leading-relaxed break-words [overflow-wrap:anywhere]">
                {syncErrMsg}
              </p>
            </div>
          </div>

          {actionMessage && (
            <div
              className={`p-3 rounded-md border text-xs break-words [overflow-wrap:anywhere] ${
                actionMessage.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {actionMessage.text}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <button
                type="button"
                disabled={connecting}
                onClick={() => void handleBackendOAuthConnect()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${connecting ? 'animate-spin' : ''}`} />
                <span>
                  {connecting ? 'Connecting Google Business...' : 'Reconnect Google Business Profile'}
                </span>
              </button>
            )}
            <button
              type="button"
              disabled={checking}
              onClick={() => void checkConnectionStatus(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'Testing...' : 'Test Connection'}</span>
            </button>
          </div>
        </div>
      );
    }

    const connectedLocationLabel =
      status?.locationTitle || 'Google Business Profile';

    return (
      <div
        data-testid="gmb-connected-minimal"
        className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
      >
        <div className="flex items-center gap-3 min-w-0">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-emerald-950 truncate">
              Connected: {connectedLocationLabel}
            </p>
            <p className="text-xs text-emerald-800 mt-0.5 truncate">
              {(status?.accountName && status?.locationName
                  ? `${status.accountName} · ${status.locationName}`
                  : 'Google Business Profile connected successfully for reviews, replies, and local posts.')}
            </p>
            {actionMessage && (
              <p
                className={`text-[11px] mt-1 ${
                  actionMessage.type === 'ok' ? 'text-emerald-800' : 'text-rose-700'
                }`}
              >
                {actionMessage.text}
              </p>
            )}
          </div>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canManage && <button type="button" disabled={connecting} onClick={() => void handleBackendOAuthConnect(true)} className="rounded-md border bg-white px-3 py-2 text-xs font-medium text-slate-900 disabled:opacity-60">Authorize Search Console + Analytics (read-only)</button>}
            <button
              type="button"
              disabled={checking}
              onClick={() => void checkConnectionStatus(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'Testing...' : 'Test Connection'}</span>
            </button>
            <button
              type="button"
              disabled={connecting}
              onClick={() => void handleBackendOAuthConnect()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${connecting ? 'animate-spin' : ''}`} />
              <span>{connecting ? 'Authorizing...' : 'Reconnect'}</span>
            </button>
            {status?.state === 'CONNECTED' && (
              <button
                type="button"
                onClick={() => void handleDisconnectGoogle()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-white text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Disconnect</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  // Disconnected / Expired / API Error -> clean 1-click Google Sign-In card (zero manual inputs)
  const stateLabel =
    status?.state === 'DISCONNECTED'
      ? 'Disconnected'
      : status?.state === 'TOKEN_EXPIRED'
        ? 'Session Expired'
        : status?.state === 'API_ERROR'
          ? 'Connection Attention'
          : 'Not Connected';

  return (
    <div
      data-testid="gmb-oauth-config-screen"
      className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Google Business Profile
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Sign in with Google to auto-detect your business location for reviews, AI replies, and posts.
          </p>
        </div>
        <span className="text-xs font-medium px-2.5 py-0.5 rounded border text-slate-700 bg-slate-50 border-slate-200 self-start sm:self-center whitespace-nowrap">
          {stateLabel}
        </span>
      </div>

      {status?.error && (
        <div className="p-3 rounded-md bg-amber-50 border border-amber-200 flex items-start gap-2 text-xs text-amber-950">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <p className="break-words [overflow-wrap:anywhere]">{status.error}</p>
        </div>
      )}

      {actionMessage && (
        <div
          className={`p-3 rounded-md border text-xs break-words [overflow-wrap:anywhere] ${
            actionMessage.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {actionMessage.text}
        </div>
      )}

      {canManage && (
        <div className="flex flex-wrap items-center gap-2.5">
            {canManage && <button type="button" disabled={connecting} onClick={() => void handleBackendOAuthConnect(true)} className="rounded-md border bg-white px-3 py-2 text-xs font-medium text-slate-900 disabled:opacity-60">Authorize Search Console + Analytics (read-only)</button>}
          <button
            type="button"
            disabled={connecting}
            onClick={() => void handleBackendOAuthConnect()}
            className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs sm:text-sm font-medium hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>
              {connecting ? 'Connecting Google Business...' : 'Connect Google Business Profile'}
            </span>
          </button>


          <button
            type="button"
            disabled={checking}
            onClick={() => void checkConnectionStatus(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Testing...' : 'Test Connection'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
