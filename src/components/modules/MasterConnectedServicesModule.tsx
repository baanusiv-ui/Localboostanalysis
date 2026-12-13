import { useCallback, useEffect, useState } from 'react';
import {
  Cloud,
  Facebook,
  Instagram,
  MapPin,
  MessageCircle,
  Plug,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Unplug,
  type LucideIcon,
} from 'lucide-react';
import { useDialogA11y } from '../../hooks/useDialogA11y';
import { apiRequest } from '../../lib/api';
import { SettingsGroup, SettingsRow } from '../ui/primitives';
import {
  clearGoogleDriveAccessToken,
  connectGoogleDriveOAuth,
  getGoogleDriveAccessToken,
  getGoogleDriveConnectedEmail,
} from '../../lib/firebase';
import {
  ConnectionStatusBadge,
  type CanonicalConnectionState,
} from '../ConnectionStatusBadge';

const PROVIDER_ICONS: Partial<Record<ConnectedServiceItem['provider'], LucideIcon>> = {
  meta_facebook: Facebook,
  meta_instagram: Instagram,
  google_business_profile: MapPin,
  google_search_console: Search,
  whatsapp_cloud_api: MessageCircle,
  google_drive_backup: Cloud,
  gemini_ai: Sparkles,
};
const PROVIDER_ACCENTS: Partial<Record<ConnectedServiceItem['provider'], string>> = {
  meta_facebook: '#1877F2',
  meta_instagram: '#C13584',
  google_business_profile: '#4285F4',
  google_search_console: '#34A853',
  whatsapp_cloud_api: '#25D366',
  google_drive_backup: '#4285F4',
  gemini_ai: '#8B65C6',
};

export interface ConnectedServiceItem {
  provider:
    | 'meta_facebook'
    | 'meta_instagram'
    | 'google_business_profile'
    | 'google_search_console'
    | 'whatsapp_cloud_api'
    | 'google_drive_backup'
    | 'gemini_ai'
    | 'airouter';
  providerGroup?: 'google' | 'meta' | 'whatsapp' | 'ai';
  label: string;
  state: 'CONNECTED' | 'DISCONNECTED' | 'DEGRADED' | 'EXPIRED' | 'SYNCING' | 'ACTION_REQUIRED';
  canonicalState?: CanonicalConnectionState;
  authStatus?: string;
  operationalHealth?: string;
  permissionStatus?: string;
  webhookStatus?: string | null;
  accountName: string | null;
  accountId: string | null;
  lastSyncedAt: string | null;
  lastVerifiedAt?: string | null;
  tokenExpiryHint: string | null;
  healthMessage: string;
  lastError?: string | null;
  hideCredentialForm: boolean;
  canSyncNow: boolean;
  canTestConnection: boolean;
  canDisconnect: boolean;
  serverConfigured: boolean;
}

interface MasterConnectedServicesModuleProps {
  restaurantId: number;
  onOpenLegacyProviderSetup: (provider: 'google' | 'meta' | 'whatsapp') => void;
  providerGroup?: 'all' | 'google' | 'meta' | 'whatsapp' | 'ai';
  compact?: boolean;
}

function getGroupHeader(providerGroup: MasterConnectedServicesModuleProps['providerGroup']) {
  switch (providerGroup) {
    case 'google':
      return {
        title: 'Google Services Connectivity',
        subtitle:
          'Authoritative status for Google Business Profile, Google Search Console, and Google Drive encrypted backups.',
      };
    case 'meta':
      return {
        title: 'Meta Services Connectivity',
        subtitle: 'Authoritative status for Facebook Page and Instagram Business OAuth connections.',
      };
    case 'whatsapp':
      return {
        title: 'WhatsApp Cloud API Connectivity',
        subtitle: 'Authoritative status for WhatsApp Business Account, Phone Number ID, and webhook delivery.',
      };
    case 'ai':
      return {
        title: 'Built-in Gemini AI Engine',
        subtitle: 'Server-side Gemini availability, quota health, and recent request telemetry.',
      };
    default:
      return {
        title: 'Connected Services Registry',
        subtitle:
          'Single authoritative backend connection status across Google, Meta, WhatsApp, and built-in Gemini.',
      };
  }
}

export function MasterConnectedServicesModule({
  restaurantId,
  onOpenLegacyProviderSetup,
  providerGroup = 'all',
  compact = false,
}: MasterConnectedServicesModuleProps) {
  const [services, setServices] = useState<ConnectedServiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState<ConnectedServiceItem | null>(null);
  const disconnectDialogRef = useDialogA11y(confirmDisconnect !== null, () => setConfirmDisconnect(null));

  const loadServices = useCallback(async () => {
    setLoading(true);
    try {
      const driveToken = getGoogleDriveAccessToken();
      const driveEmail = getGoogleDriveConnectedEmail();
      const params = new URLSearchParams();
      if (driveEmail) params.set('driveEmail', driveEmail);
      if (providerGroup && providerGroup !== 'all') params.set('group', providerGroup);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await apiRequest<{ services: ConnectedServiceItem[] }>(
        `/api/v1/restaurants/${restaurantId}/master/connection-registry${qs}`,
        {
          headers: driveToken ? { 'X-Google-Drive-Token': driveToken } : undefined,
        }
      );
      const list = Array.isArray(res.services) ? res.services : [];
      setServices(
        providerGroup && providerGroup !== 'all'
          ? list.filter((s) => !s.providerGroup || s.providerGroup === providerGroup)
          : list
      );
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Unable to inspect connected services.' });
    } finally {
      setLoading(false);
    }
  }, [restaurantId, providerGroup]);

  useEffect(() => {
    void loadServices();
  }, [loadServices]);

  const handleTestConnection = async (svc: ConnectedServiceItem) => {
    setBusyProvider(svc.provider);
    setFeedback(null);
    try {
      if (svc.provider === 'google_business_profile') {
        const originParam =
          typeof window !== 'undefined' && window.location?.origin
            ? `&origin=${encodeURIComponent(window.location.origin)}`
            : '';
        const gmbRes = await apiRequest<{
          connected: boolean;
          state: string;
          message: string;
          error?: string | null;
          accountName?: string | null;
          locationName?: string | null;
          autoRefreshed?: boolean;
        }>(`/api/v1/restaurants/${restaurantId}/google/connection-status?force=true${originParam}`);
        const detail = [
          gmbRes.error || gmbRes.message,
          gmbRes.accountName ? `Account: ${gmbRes.accountName}` : null,
          gmbRes.locationName ? `Location: ${gmbRes.locationName}` : null,
          gmbRes.autoRefreshed ? 'Token auto-refreshed' : null,
        ]
          .filter(Boolean)
          .join(' · ');
        setFeedback({
          type: gmbRes.connected ? 'ok' : 'err',
          text: `${svc.label}: ${detail}`,
        });
        await loadServices();
        return;
      }

      const driveToken = getGoogleDriveAccessToken();
      const res = await apiRequest<{ ok: boolean; state: string; message: string }>(
        `/api/v1/restaurants/${restaurantId}/master/connections/${svc.provider}/test`,
        {
          method: 'POST',
          headers: driveToken ? { 'X-Google-Drive-Token': driveToken } : undefined,
        }
      );
      setFeedback({
        type: res.ok ? 'ok' : 'err',
        text: `${svc.label}: ${res.message}`,
      });
      await loadServices();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Connection test failed.' });
    } finally {
      setBusyProvider(null);
    }
  };

  const handleConnectDrive = async () => {
    setBusyProvider('google_drive_backup');
    setFeedback(null);
    try {
      const res = await connectGoogleDriveOAuth();
      setFeedback({
        type: 'ok',
        text: `Google Drive backup session authorized for ${res.email || 'owner account'} (in-memory only, folder "Paanagam Intelligence Backups").`,
      });
      await loadServices();
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text:
          err?.message ||
          'Google Drive authorization was not completed. Local AES-256-GCM encrypted backup download remains fully available.',
      });
    } finally {
      setBusyProvider(null);
    }
  };

  const handleConfirmedDisconnect = async () => {
    if (!confirmDisconnect) return;
    if (confirmDisconnect.provider === 'google_drive_backup') {
      clearGoogleDriveAccessToken();
      setFeedback({ type: 'ok', text: 'Google Drive backup session token cleared from memory.' });
      setConfirmDisconnect(null);
      await loadServices();
      return;
    }
    const target =
      confirmDisconnect.provider === 'google_business_profile' ||
      confirmDisconnect.provider === 'google_search_console'
        ? 'google'
        : confirmDisconnect.provider === 'whatsapp_cloud_api'
          ? 'whatsapp'
          : 'meta';
    setConfirmDisconnect(null);
    onOpenLegacyProviderSetup(target);
  };

  const header = getGroupHeader(providerGroup);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
            {header.title}
          </h2>
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">{header.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadServices()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] text-[#3B261C] dark:text-[#FFF8E7] text-xs font-medium cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Verify Connections</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs ${
            feedback.type === 'ok'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <SettingsGroup>
        {services.map((svc) => {
          const isBusy = busyProvider === svc.provider;
          const isSearchConsole = svc.provider === 'google_search_console';
          const verified = svc.lastVerifiedAt || svc.lastSyncedAt;
          return (
            <SettingsRow
              key={svc.provider}
              icon={PROVIDER_ICONS[svc.provider] ?? Plug}
              accent={PROVIDER_ACCENTS[svc.provider]}
              title={svc.label}
              subtitle={svc.accountName ? `${svc.accountName}${svc.accountId ? ` · ${svc.accountId}` : ''}` : undefined}
              status={<ConnectionStatusBadge canonicalState={svc.canonicalState} legacyState={svc.state} />}
              verifiedAt={verified ? new Date(verified).toLocaleString() : undefined}
              details={
                <>
                  <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] leading-relaxed break-words">{svc.healthMessage}</p>
                  {!verified && <p className="text-[11px] text-[#6B5142] dark:text-[#C5AE96]">Not yet verified</p>}
                  {svc.lastError && (
                    <p className="text-[11px] rounded border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/30 px-2.5 py-1.5 text-red-800 dark:text-red-300 break-words">
                      {svc.lastError}
                    </p>
                  )}
                  {(svc.authStatus || svc.tokenExpiryHint) && (
                    <p className="text-[11px] text-[#6B5142] dark:text-[#C5AE96]">
                      {svc.authStatus && <>Auth: {svc.authStatus.replace(/_/g, ' ')}</>}
                      {svc.authStatus && svc.tokenExpiryHint && ' · '}
                      {svc.tokenExpiryHint}
                    </p>
                  )}
                </>
              }
              actions={
                compact ? undefined : (
<>
                  {svc.hideCredentialForm ? (
                    <>
                      {svc.canTestConnection && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleTestConnection(svc)}
                          className="px-3 py-1.5 min-h-[44px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer"
                        >
                          {isBusy ? 'Testing...' : 'Verify Now'}
                        </button>
                      )}
                      {svc.canDisconnect && (
                        <button
                          type="button"
                          onClick={() => setConfirmDisconnect(svc)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[44px] rounded-lg text-xs font-medium text-[#C66A32] dark:text-[#D6A437] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer"
                        >
                          <Unplug className="w-3.5 h-3.5" />
                          <span>Disconnect / Replace</span>
                        </button>
                      )}
                      {svc.provider === 'gemini_ai' && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                          <Sparkles className="w-3.5 h-3.5 text-[#D6A437]" />
                          <span>Built-in Gemini managed server-side</span>
                        </span>
                      )}
                    </>
                  ) : svc.provider === 'google_drive_backup' ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleConnectDrive()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-lg bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-medium cursor-pointer"
                    >
                      <Cloud className="w-3.5 h-3.5" />
                      <span>{isBusy ? 'Authorizing...' : 'Connect Google Drive'}</span>
                    </button>
                  ) : isSearchConsole ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleTestConnection(svc)}
                      className="px-3.5 py-2 min-h-[44px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer"
                    >
                      {isBusy ? 'Checking...' : 'Check Search Console Status'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const target =
                          svc.provider === 'google_business_profile'
                            ? 'google'
                            : svc.provider === 'whatsapp_cloud_api'
                              ? 'whatsapp'
                              : 'meta';
                        onOpenLegacyProviderSetup(target);
                      }}
                      className="px-3.5 py-2 min-h-[44px] rounded-lg bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-medium cursor-pointer"
                    >
                      {svc.canonicalState === 'NOT_CONFIGURED' || svc.state === 'DISCONNECTED'
                        ? 'Connect Account'
                        : 'Reconnect / Fix Token'}
                    </button>
                  )}
                </>
                )
              }
            />
          );
        })}
      </SettingsGroup>

      {/* Protected Disconnect Confirmation Dialog */}
      {confirmDisconnect && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          onClick={() => setConfirmDisconnect(null)}
        >
          <div
            ref={disconnectDialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="Confirm disconnect or replace"
            tabIndex={-1}
            className="outline-none w-full max-w-md rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 text-[#C66A32] dark:text-[#D6A437]">
              <ShieldAlert className="w-5 h-5" />
              <h3 className="font-display text-base font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                Confirm Disconnect or Replace
              </h3>
            </div>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] leading-relaxed">
              You are about to modify or disconnect <strong>{confirmDisconnect.label}</strong>. Existing historical records in Paanagam Intelligence will remain intact.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDisconnect(null)}
                className="px-4 py-2 min-h-[44px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmedDisconnect()}
                className="px-4 py-2 min-h-[44px] rounded-lg bg-[#C66A32] text-white text-xs font-medium cursor-pointer"
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
