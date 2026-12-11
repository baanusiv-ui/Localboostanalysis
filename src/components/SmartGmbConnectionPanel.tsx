import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  LogOut,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import {
  apiRequest,
  type GbpSyncStatusSnapshot,
  type GmbConnectionStatusResponse,
} from '../lib/api';
import {
  GOOGLE_CLIENT_ID,
  GROWTH_SUITE_CREDS_UPDATED_EVENT,
  GROWTH_SUITE_STORAGE_KEY,
  bindGoogleLocationToCredentials,
  disconnectGoogleFromCredentials,
  fetchGoogleBusinessLocationsDirect,
  loadGoogleIdentityServices,
  loadGrowthSuiteCredentials,
  requestGoogleBusinessAccessToken,
  saveGrowthSuiteCredentials,
  type GoogleBusinessLocationOption,
  type GrowthSuiteCredentials,
} from '../lib/growthSuiteClient';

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

  const [growthCreds, setGrowthCreds] = useState<GrowthSuiteCredentials>(() =>
    loadGrowthSuiteCredentials()
  );
  const [pendingToken, setPendingToken] = useState<string>('');
  const [pendingLocations, setPendingLocations] = useState<GoogleBusinessLocationOption[]>([]);
  const [selectedLocationName, setSelectedLocationName] = useState<string>('');

  const statusStateRef = useRef<string | null>(initialStatus?.state || null);

  useEffect(() => {
    statusStateRef.current = status?.state || null;
  }, [status?.state]);

  useEffect(() => {
    loadGoogleIdentityServices().catch(() => {});
  }, []);

  useEffect(() => {
    const syncCreds = () => setGrowthCreds(loadGrowthSuiteCredentials());
    const handleCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<GrowthSuiteCredentials>).detail;
      if (detail) {
        setGrowthCreds(detail);
      } else {
        syncCreds();
      }
    };
    const handleStorage = (ev: StorageEvent) => {
      if (ev.key === GROWTH_SUITE_STORAGE_KEY) {
        syncCreds();
      }
    };
    window.addEventListener(GROWTH_SUITE_CREDS_UPDATED_EVENT, handleCustom);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(GROWTH_SUITE_CREDS_UPDATED_EVENT, handleCustom);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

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
        if (res.state === 'CONNECTED') {
          setActionMessage(null);
        }
      } catch (err: any) {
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
    void checkConnectionStatus(false, Boolean(initialStatus?.state === 'CONNECTED'));
  }, [checkConnectionStatus, initialStatus?.state]);

  useEffect(() => {
    if (initialStatus && (!status || (initialStatus.state === 'CONNECTED' && status.state !== 'CONNECTED'))) {
      setStatus(initialStatus);
    }
  }, [initialStatus, status]);

  useEffect(() => {
    if (status?.state !== 'CONNECTED') return;
    const timer = window.setInterval(() => {
      void checkConnectionStatus(false, true);
    }, GMB_KEEPALIVE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [status?.state, checkConnectionStatus]);

  const bindAndPersistLocation = async (
    accessToken: string,
    location: GoogleBusinessLocationOption
  ) => {
    const latest = loadGrowthSuiteCredentials();
    const updated = bindGoogleLocationToCredentials(latest, accessToken, location);
    saveGrowthSuiteCredentials(updated);
    setGrowthCreds(updated);
    setPendingLocations([]);
    setPendingToken('');
    setSelectedLocationName('');
    setActionMessage({
      type: 'ok',
      text: `Connected: ${location.title}.`,
    });

    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/google/oauth/exchange`, {
        method: 'POST',
        headers: {
          'X-Google-Access-Token': accessToken,
        },
        body: JSON.stringify({
          accessToken,
          locationIndex: selectedLocationIndex,
          accountName: location.accountName,
          locationName: location.locationName,
          locationTitle: location.title,
        }),
      });
      await Promise.all([
        checkConnectionStatus(true, true),
        onWorkspaceRefresh ? onWorkspaceRefresh() : Promise.resolve(),
      ]);
    } catch {
      // Non-fatal: client-side 1-click Google Business connection remains active
    }
  };

  useEffect(() => {
    const handleOAuthDone = (payload: any) => {
      if (!payload || payload.type !== 'GOOGLE_OAUTH_CALLBACK') return;
      setConnecting(false);
      if (payload.ok) {
        setActionMessage({
          type: 'ok',
          text: payload.message || 'Google Business Profile authorized with offline token.',
        });
        void (async () => {
          await checkConnectionStatus(true, false);
          if (onWorkspaceRefresh) {
            await onWorkspaceRefresh();
          }
        })();
      } else {
        setActionMessage({
          type: 'err',
          text: payload.message || 'Google Business Profile OAuth authorization did not complete.',
        });
      }
    };

    const onWindowMessage = (ev: MessageEvent) => {
      if (typeof window !== 'undefined' && ev.origin && ev.origin !== window.location.origin) {
        return;
      }
      handleOAuthDone(ev.data);
    };
    window.addEventListener('message', onWindowMessage);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('localboost_google_oauth');
        bc.onmessage = (ev) => handleOAuthDone(ev.data);
      } catch {
        bc = null;
      }
    }

    const onStorageEvent = (ev: StorageEvent) => {
      if (ev.key === 'localboost_google_oauth_event' && ev.newValue) {
        try {
          handleOAuthDone(JSON.parse(ev.newValue));
        } catch {
          // Ignore malformed event
        }
      }
    };
    window.addEventListener('storage', onStorageEvent);

    return () => {
      window.removeEventListener('message', onWindowMessage);
      window.removeEventListener('storage', onStorageEvent);
      if (bc) {
        try {
          bc.close();
        } catch {
          // Ignore
        }
      }
    };
  }, [checkConnectionStatus, onWorkspaceRefresh]);

  const handleBackendOAuthConnect = async () => {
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
          loginHint: status?.accountEmail || undefined,
          locationIndex: selectedLocationIndex,
          origin: typeof window !== 'undefined' ? window.location.origin : undefined,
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
          text: 'Your browser blocked the Google OAuth popup. Allow popups for this site and try again.',
        });
        return;
      }

      const pollTimer = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(pollTimer);
          setConnecting(false);
          void checkConnectionStatus(true, true);
        }
      }, 600);
    } catch (err: any) {
      setConnecting(false);
      setActionMessage({
        type: 'err',
        text: err?.message || 'Unable to start Google Business OAuth authorization.',
      });
    }
  };

  const handleOneClickConnectGoogle = async () => {
    if (!canManage) return;
    setConnecting(true);
    setActionMessage(null);
    try {
      const authOutcome = await requestGoogleBusinessAccessToken(GOOGLE_CLIENT_ID);
      if (!authOutcome.ok) {
        setActionMessage({
          type: 'err',
          text: authOutcome.errorAlert || 'Google Business Profile sign-in failed.',
        });
        return;
      }

      const locOutcome = await fetchGoogleBusinessLocationsDirect(authOutcome.accessToken);
      if (!locOutcome.ok) {
        setActionMessage({
          type: 'err',
          text:
            locOutcome.errorAlert ||
            'Could not detect Google Business Profile locations on this Google account.',
        });
        return;
      }

      if (locOutcome.locations.length === 1) {
        await bindAndPersistLocation(authOutcome.accessToken, locOutcome.locations[0]);
        return;
      }

      setPendingToken(authOutcome.accessToken);
      setPendingLocations(locOutcome.locations);
      setSelectedLocationName(locOutcome.locations[0]?.locationName || '');
      setActionMessage({
        type: 'ok',
        text: `Detected ${locOutcome.locations.length} Google Business locations. Choose your location below.`,
      });
    } catch (err: any) {
      setActionMessage({
        type: 'err',
        text: err?.message || 'Unexpected error connecting Google Business Profile.',
      });
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnectGoogle = async () => {
    const latest = loadGrowthSuiteCredentials();
    const updated = disconnectGoogleFromCredentials(latest);
    saveGrowthSuiteCredentials(updated);
    setGrowthCreds(updated);
    setPendingLocations([]);
    setPendingToken('');
    setSelectedLocationName('');
    setActionMessage({
      type: 'ok',
      text: 'Disconnected Google Business Profile.',
    });

    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/integrations/google_business/disconnect`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await Promise.all([
        checkConnectionStatus(true, true),
        onWorkspaceRefresh ? onWorkspaceRefresh() : Promise.resolve(),
      ]);
    } catch {
      // Ignore non-fatal workspace disconnect sync errors
    }
  };

  if (checking && !status && !growthCreds.googleConnected) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex items-center gap-2.5 text-xs text-slate-600">
        <RefreshCw className="w-4 h-4 animate-spin text-slate-400 shrink-0" />
        <span>Verifying Google Business Profile connection status...</span>
      </div>
    );
  }

  // Show location picker whenever user just signed in and multiple locations exist
  if (pendingLocations.length > 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Choose Your Google Business Location ({pendingLocations.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select the Business Profile location to link for reviews, replies, and local posts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setPendingLocations([]);
              setPendingToken('');
              setSelectedLocationName('');
            }}
            className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            Cancel
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <select
            value={selectedLocationName}
            onChange={(e) => setSelectedLocationName(e.target.value)}
            className="flex-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
          >
            {pendingLocations.map((loc) => (
              <option key={loc.locationName} value={loc.locationName}>
                {loc.title}
                {loc.formattedAddress ? ` — ${loc.formattedAddress}` : ''}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              const chosen = pendingLocations.find(
                (loc) => loc.locationName === selectedLocationName
              );
              if (chosen) void bindAndPersistLocation(pendingToken, chosen);
            }}
            className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Select Location
          </button>
        </div>

        <div className="space-y-2 max-h-56 overflow-y-auto">
          {pendingLocations.map((loc) => (
            <div
              key={loc.locationName}
              className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 flex items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-white border border-slate-200 flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4 text-slate-600" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 truncate">{loc.title}</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {loc.formattedAddress || loc.accountDisplayName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void bindAndPersistLocation(pendingToken, loc)}
                className="px-3 py-1.5 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Select Location
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Healthy connected state (either 1-click client session or backend connected without sync failure)
  const isBackendHealthy = status?.state === 'CONNECTED' && syncState?.sync_status !== 'failed';
  if (growthCreds.googleConnected || isBackendHealthy) {
    if (syncState?.sync_status === 'failed' && !growthCreds.googleConnected) {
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
      growthCreds.googleLocationTitle || status?.locationTitle || 'Google Business Profile';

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
              {growthCreds.googleLocationAddress ||
                (status?.accountName && status?.locationName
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
            <button
              type="button"
              disabled={connecting}
              onClick={() => void handleOneClickConnectGoogle()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>Switch Location</span>
            </button>
            {(growthCreds.googleConnected || status?.state === 'CONNECTED') && (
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
            disabled={connecting}
            onClick={() => void handleOneClickConnectGoogle()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>Quick Location Picker</span>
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
