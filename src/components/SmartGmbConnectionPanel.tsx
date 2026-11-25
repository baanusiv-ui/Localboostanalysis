import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Globe,
  RefreshCw,
  Save,
} from 'lucide-react';
import {
  apiRequest,
  type GbpSyncStatusSnapshot,
  type GmbConnectionStatusResponse,
} from '../lib/api';
import {
  clearLegacyGoogleOAuthClientCache,
  DEFAULT_GMB_ACCOUNT_EMAIL,
  parseGoogleOAuthError,
} from '../lib/firebase';

interface SmartGmbConnectionPanelProps {
  restaurantId: number;
  canManage: boolean;
  selectedLocationIndex?: number;
  initialStatus?: GmbConnectionStatusResponse | null;
  syncState?: GbpSyncStatusSnapshot | null;
  onStatusChange?: (status: GmbConnectionStatusResponse) => void;
  onWorkspaceRefresh?: () => Promise<void>;
}

const GMB_KEEPALIVE_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes silent background keep-alive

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
  const [clientIdInput, setClientIdInput] = useState<string>(
    initialStatus?.oauthConfig?.clientId || ''
  );
  const [clientSecretInput, setClientSecretInput] = useState<string>('');
  const [savingConfig, setSavingConfig] = useState<boolean>(false);
  const [connecting, setConnecting] = useState<boolean>(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showConfigOnApiError, setShowConfigOnApiError] = useState<boolean>(false);

  const connectingRef = useRef<boolean>(false);
  const lastHandledCallbackTsRef = useRef<number>(0);
  const statusStateRef = useRef<string | null>(initialStatus?.state || null);

  useEffect(() => {
    connectingRef.current = connecting;
  }, [connecting]);

  useEffect(() => {
    statusStateRef.current = status?.state || null;
  }, [status?.state]);

  const checkConnectionStatus = useCallback(
    async (force: boolean = false, silent: boolean = false) => {
      if (!silent) {
        setChecking(true);
      }
      try {
        const query = force ? '?force=true' : '';
        const res = await apiRequest<GmbConnectionStatusResponse>(
          `/api/v1/restaurants/${restaurantId}/google/connection-status${query}`
        );
        setStatus(res);
        onStatusChange?.(res);
        if (res.oauthConfig?.clientId) {
          setClientIdInput((prev) => prev || res.oauthConfig?.clientId || '');
        }
        if (res.state === 'CONNECTED') {
          setShowConfigOnApiError(false);
          setClientSecretInput('');
          setActionMessage(null);
        }
      } catch (err: any) {
        // On silent background keep-alive network blip while already connected, avoid disrupting the UI
        if (silent && statusStateRef.current === 'CONNECTED') {
          return;
        }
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
      } finally {
        if (!silent) {
          setChecking(false);
        }
      }
    },
    [restaurantId, onStatusChange]
  );

  useEffect(() => {
    clearLegacyGoogleOAuthClientCache();
    void checkConnectionStatus(false, Boolean(initialStatus?.state === 'CONNECTED'));
  }, [checkConnectionStatus, initialStatus?.state]);

  useEffect(() => {
    if (initialStatus && (!status || (initialStatus.state === 'CONNECTED' && status.state !== 'CONNECTED'))) {
      setStatus(initialStatus);
      if (initialStatus.oauthConfig?.clientId) {
        setClientIdInput((prev) => prev || initialStatus.oauthConfig?.clientId || '');
      }
    }
  }, [initialStatus, status]);

  // Silent periodic keep-alive while mounted so access token is proactively refreshed before expiry
  useEffect(() => {
    if (status?.state !== 'CONNECTED') return;
    const timer = window.setInterval(() => {
      void checkConnectionStatus(false, true);
    }, GMB_KEEPALIVE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [status?.state, checkConnectionStatus]);

  const handleOAuthCallbackPayload = useCallback(
    async (data: any) => {
      if (!data || data.type !== 'GOOGLE_OAUTH_CALLBACK') return;
      const now = Date.now();
      // Deduplicate simultaneous delivery across postMessage + BroadcastChannel + localStorage
      if (now - lastHandledCallbackTsRef.current < 1200) {
        return;
      }
      lastHandledCallbackTsRef.current = now;
      setConnecting(false);
      if (!data.ok) {
        setActionMessage({
          type: 'err',
          text: String(data.message || 'Google OAuth authorization failed.'),
        });
      } else {
        setActionMessage(null);
      }
      await Promise.all([
        checkConnectionStatus(true, false),
        onWorkspaceRefresh ? onWorkspaceRefresh() : Promise.resolve(),
      ]);
    },
    [checkConnectionStatus, onWorkspaceRefresh]
  );

  useEffect(() => {
    const handleOAuthMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      if (
        origin &&
        origin !== window.location.origin &&
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost')
      ) {
        return;
      }
      void handleOAuthCallbackPayload(event.data);
    };

    const handleStorageEvent = (event: StorageEvent) => {
      if (event.key !== 'localboost_google_oauth_event' || !event.newValue) return;
      try {
        const parsed = JSON.parse(event.newValue);
        void handleOAuthCallbackPayload(parsed);
      } catch {
        // Ignore malformed storage payload
      }
    };

    // On mobile Chrome / COOP-restricted tabs, returning focus to this tab after OAuth completes
    // immediately verifies the live backend status without requiring a manual refresh.
    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      if (connectingRef.current) {
        setConnecting(false);
        void Promise.all([
          checkConnectionStatus(true, false),
          onWorkspaceRefresh ? onWorkspaceRefresh() : Promise.resolve(),
        ]);
      }
    };

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('localboost_google_oauth');
        bc.onmessage = (event) => {
          void handleOAuthCallbackPayload(event.data);
        };
      }
    } catch {
      bc = null;
    }

    window.addEventListener('message', handleOAuthMessage);
    window.addEventListener('storage', handleStorageEvent);
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    return () => {
      window.removeEventListener('message', handleOAuthMessage);
      window.removeEventListener('storage', handleStorageEvent);
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
      if (bc) {
        try {
          bc.close();
        } catch {
          // Ignore close errors
        }
      }
    };
  }, [handleOAuthCallbackPayload, checkConnectionStatus, onWorkspaceRefresh]);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleSaveConfiguration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setSavingConfig(true);
    setActionMessage(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/google/oauth/config`, {
        method: 'POST',
        body: JSON.stringify({
          clientId: clientIdInput.trim(),
          ...(clientSecretInput.trim() ? { clientSecret: clientSecretInput.trim() } : {}),
        }),
      });
      setClientSecretInput('');
      setActionMessage({
        type: 'ok',
        text: 'Google OAuth configuration saved securely on the backend.',
      });
      await checkConnectionStatus(true);
    } catch (err: any) {
      setActionMessage({
        type: 'err',
        text: err?.message || 'Failed to save Google OAuth configuration.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleConnectGoogle = async () => {
    if (!canManage) return;
    setConnecting(true);
    setActionMessage(null);
    try {
      const res = await apiRequest<{
        url: string;
        redirectUri: string;
        scopes: string[];
        loginHint: string | null;
      }>(`/api/v1/restaurants/${restaurantId}/google/oauth/authorize-url`, {
        method: 'POST',
        body: JSON.stringify({
          loginHint: status?.accountEmail || DEFAULT_GMB_ACCOUNT_EMAIL,
          locationIndex: selectedLocationIndex,
        }),
      });

      const popup = window.open(
        res.url,
        'localboost_google_oauth',
        'width=600,height=720,scrollbars=yes,resizable=yes'
      );
      if (!popup) {
        setConnecting(false);
        setActionMessage({
          type: 'err',
          text: 'Your browser blocked the Google OAuth popup window. Allow popups for this site and try again.',
        });
        return;
      }

      const pollTimer = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(pollTimer);
          if (connectingRef.current) {
            setConnecting(false);
            // Auto-verify connection status as soon as the OAuth window closes (handles COOP/mobile Chrome seamlessly)
            void Promise.all([
              checkConnectionStatus(true, false),
              onWorkspaceRefresh ? onWorkspaceRefresh() : Promise.resolve(),
            ]);
          }
        }
      }, 600);
    } catch (err: any) {
      setConnecting(false);
      const parsed = parseGoogleOAuthError(err);
      setActionMessage({ type: 'err', text: parsed.message });
    }
  };

  // Initial loading state (never falsely shows green)
  if (checking && !status) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex items-center gap-2.5 text-xs text-slate-600">
        <RefreshCw className="w-4 h-4 animate-spin text-slate-400 shrink-0" />
        <span>Verifying Google Business Profile connection status...</span>
      </div>
    );
  }

  // STATE: CONNECTED -> Hide OAuth config when healthy, EXCEPT when scheduled sync is actively failing (never falsely show green during a permission/API sync error)
  if (status?.state === 'CONNECTED' && !showConfigOnApiError) {
    if (syncState?.sync_status === 'failed') {
      const syncErrMsg =
        syncState.last_error ||
        'Google rejected the latest Business Profile performance sync.';
      const isPermissionError = /permission|403|forbidden/i.test(syncErrMsg);

      return (
        <div
          data-testid="gmb-connected-sync-error"
          className="bg-white border border-rose-200 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Google OAuth Active — Performance Sync Permission Error
                </h2>
                {status.accountEmail && (
                  <span className="text-xs font-mono text-slate-500 truncate">
                    {status.accountEmail}
                  </span>
                )}
              </div>
              <p className="text-xs font-medium text-rose-800 leading-relaxed break-words [overflow-wrap:anywhere]">
                {syncErrMsg}
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                {isPermissionError
                  ? 'Google sign-in succeeded, but Google denied permission for Business Profile data. Confirm the signed-in Google account is an Owner or Manager of this listing and that Business Information & Performance APIs are enabled on your Google Cloud project, then reconnect below.'
                  : 'Google sign-in is active, but the last hourly sync failed. Cached metrics from your last successful sync remain safe.'}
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
                onClick={() => void handleConnectGoogle()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{connecting ? 'Reconnecting...' : 'Reconnect Google Account'}</span>
              </button>
            )}
            <button
              type="button"
              disabled={checking}
              onClick={() => void checkConnectionStatus(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'Checking...' : 'Recheck Status'}</span>
            </button>
            {canManage && (
              <button
                type="button"
                onClick={() => setShowConfigOnApiError(true)}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap"
              >
                OAuth Configuration
              </button>
            )}
          </div>
        </div>
      );
    }

    return (
      <div
        data-testid="gmb-connected-minimal"
        className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-6 text-center space-y-2"
      >
        <div
          className="text-3xl leading-none select-none"
          role="img"
          aria-label="Google Business Profile connected"
        >
          💚
        </div>
        <p className="text-sm font-medium text-emerald-900">
          Google Business Profile connected successfully.
        </p>
      </div>
    );
  }

  // STATE: API_ERROR -> Error message + Retry Connection (NEVER falsely display 💚)
  if (status?.state === 'API_ERROR' && !showConfigOnApiError) {
    return (
      <div
        data-testid="gmb-api-error"
        className="bg-white border border-rose-200 rounded-lg p-5 space-y-4"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="text-sm font-semibold text-slate-900">
              Google Business Profile Connection Error
            </h2>
            <p className="text-xs text-rose-800 leading-relaxed break-words [overflow-wrap:anywhere]">
              {status.error || status.message}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={checking}
            onClick={() => void checkConnectionStatus(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-md cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Retrying...' : 'Retry Connection'}</span>
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowConfigOnApiError(true)}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
            >
              Open OAuth Configuration
            </button>
          )}
        </div>
      </div>
    );
  }

  // STATES: NOT_CONNECTED | DISCONNECTED | TOKEN_EXPIRED (or API_ERROR with config expanded)
  const oauthConfig = status?.oauthConfig;
  const stateLabel =
    status?.state === 'DISCONNECTED'
      ? 'Disconnected'
      : status?.state === 'TOKEN_EXPIRED'
        ? 'Session Expired'
        : status?.state === 'API_ERROR'
          ? 'API Error'
          : 'Not Connected';

  const isConfigured = Boolean(oauthConfig?.configured);

  return (
    <div
      data-testid="gmb-oauth-config-screen"
      className="bg-white border border-slate-200 rounded-lg p-5 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe className="w-4 h-4 text-slate-600 shrink-0" />
          <h2 className="text-sm font-semibold text-slate-900">
            Google Business Profile OAuth Configuration
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`text-xs font-medium px-2.5 py-0.5 rounded border ${
              status?.state === 'API_ERROR' || status?.state === 'TOKEN_EXPIRED'
                ? 'text-amber-800 bg-amber-50 border-amber-200'
                : 'text-slate-700 bg-slate-50 border-slate-200'
            }`}
          >
            {stateLabel}
          </span>
          <button
            type="button"
            disabled={checking}
            onClick={() => void checkConnectionStatus(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${checking ? 'animate-spin' : ''}`} />
            <span>{status?.canRetry ? 'Retry Connection' : 'Check Status'}</span>
          </button>
        </div>
      </div>

      {/* Show warning alert ONLY for real errors (revoked/expired/mismatch/API error), never for normal ready-to-connect states */}
      {status?.error ? (
        <div className="p-3 rounded-md bg-amber-50 border border-amber-200 flex items-start gap-2 text-xs text-amber-950">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <p className="break-words [overflow-wrap:anywhere]">{status.error}</p>
        </div>
      ) : (
        <p className="text-xs text-slate-600 leading-relaxed">
          {isConfigured
            ? 'Google OAuth credentials are saved on the backend. Click Connect Google Business Profile below to authorize your account.'
            : 'Enter your Google OAuth Client ID and Client Secret below, save the configuration, then connect your Google Business Profile.'}
        </p>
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

      {/* OAuth Credentials Form (Stored Encrypted on Backend Only; Secret Never Returned) */}
      <form onSubmit={handleSaveConfiguration} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              Google OAuth Client ID
            </label>
            <input
              type="text"
              value={clientIdInput}
              onChange={(e) => setClientIdInput(e.target.value)}
              disabled={!canManage || savingConfig}
              placeholder="xxxxxxxxxxxx-xxxxxxxxxxxxxxxx.apps.googleusercontent.com"
              autoComplete="off"
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md bg-white text-slate-900 disabled:bg-slate-50"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              Google OAuth Client Secret
            </label>
            <input
              type="password"
              value={clientSecretInput}
              onChange={(e) => setClientSecretInput(e.target.value)}
              disabled={!canManage || savingConfig}
              placeholder={
                oauthConfig?.hasClientSecret
                  ? 'Stored securely on backend (leave blank to keep)'
                  : 'GOCSPX-...'
              }
              autoComplete="new-password"
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md bg-white text-slate-900 disabled:bg-slate-50"
            />
          </div>
        </div>

        {/* Detected Authorised JavaScript Origins & Authorised Redirect URIs */}
        {oauthConfig && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-slate-700">
                Authorised JavaScript origins
              </p>
              <div className="space-y-1.5">
                {oauthConfig.authorizedJavaScriptOrigins.map((origin) => {
                  const copyId = `origin-${origin}`;
                  return (
                    <div
                      key={origin}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded text-[11px] font-mono text-slate-800"
                    >
                      <span className="break-all min-w-0">{origin}</span>
                      <button
                        type="button"
                        onClick={() => void handleCopy(copyId, origin)}
                        className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
                        title="Copy origin"
                      >
                        {copiedKey === copyId ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-slate-700">
                Authorised redirect URIs
              </p>
              <div className="space-y-1.5">
                {oauthConfig.authorizedRedirectUris.map((uri) => {
                  const copyId = `uri-${uri}`;
                  return (
                    <div
                      key={uri}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded text-[11px] font-mono text-slate-800"
                    >
                      <span className="break-all min-w-0">{uri}</span>
                      <button
                        type="button"
                        onClick={() => void handleCopy(copyId, uri)}
                        className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
                        title="Copy redirect URI"
                      >
                        {copiedKey === copyId ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {canManage && (
          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="submit"
              disabled={savingConfig || !clientIdInput.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 border border-slate-300 rounded-md cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingConfig ? 'Saving...' : 'Save Configuration'}</span>
            </button>

            <button
              type="button"
              disabled={connecting || !isConfigured}
              onClick={() => void handleConnectGoogle()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>
                {connecting ? 'Connecting...' : 'Connect Google Business Profile'}
              </span>
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
