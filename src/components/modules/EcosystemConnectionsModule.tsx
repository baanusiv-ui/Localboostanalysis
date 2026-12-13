import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Gift,
  Globe,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  WifiOff,
  Wrench,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import {
  ConnectionStatusBadge,
  type CanonicalConnectionState,
} from '../ConnectionStatusBadge';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

type TruthfulStatus =
  | 'Verified connected'
  | 'Configured but untested'
  | 'Offline'
  | 'Permission required'
  | 'Configuration required'
  | 'Error';

interface EcosystemAppCardData {
  appKey: 'intelligence' | 'pos' | 'website' | 'sop';
  logicalProjectId: string;
  shortCode: string;
  displayName: string;
  brandColorHex: string;
  brandColorName: string;
  firebaseProjectId: string;
  firebaseProjectIdVerified?: boolean;
  firestoreDatabaseId: string;
  role: string;
  isCentralGateway: boolean;
  status: TruthfulStatus;
  displayStatus?: string;
  dimensions?: {
    configuration: string;
    authentication: string;
    apiPermissions: string;
    endpointAvailability: string;
    databaseAccess: string;
    lastSuccessfulSync: string | null;
    lastAcknowledgedEvent: string | null;
    tokenValidity: string;
    currentError: string | null;
  };
  verifiedLive: boolean;
  serviceAvailable: boolean;
  hideCredentialsForm: boolean;
  deploymentUrl: string | null;
  webhookUrl: string | null;
  keyVersion: number;
  keyFingerprint: string;
  lastHeartbeatAt: string | null;
  lastSuccessfulTransferAt: string | null;
  failedTransferCount: number;
  latencyMs: number | null;
  probeMethod: string;
  errorMessage: string | null;
}

interface RoutingActivityRecord {
  eventId: string;
  idempotencyKey: string;
  eventType: string;
  originApp: string;
  destinationApp: string;
  schemaVersion: string;
  status: string;
  destinationAckId: string | null;
  providerMessageId: string | null;
  latencyMs: number;
  errorCode: string | null;
  sanitizedError: string | null;
  payloadRetained: false;
  processedAt: string;
}

interface ReceiptTrackingRecord {
  receiptRefId: string;
  orderOrInvoiceId: string;
  eventId: string;
  apiSubmitted: boolean;
  apiSubmittedAt: string | null;
  providerMessageId: string | null;
  deliveryStatus: string;
  deliveryUpdatedAt: string | null;
  posNotifiedOfStatus: boolean;
  sanitizedError: string | null;
  invoicePayloadRetained: false;
}

interface RoutingOverviewResponse {
  checkedAt: string;
  statelessGateway: boolean;
  payloadRetainedCount: 0;
  supportedEventTypes: string[];
  apps: EcosystemAppCardData[];
  monitor: {
    totalProcessed: number;
    acknowledgedCount: number;
    duplicateBlockedCount: number;
    failedCount: number;
    payloadRetainedCount: 0;
    recentActivity: RoutingActivityRecord[];
    receipts: ReceiptTrackingRecord[];
  };
}

interface ExternalServiceSummary {
  provider: string;
  label: string;
  state: string;
  canonicalState?: CanonicalConnectionState;
  authStatus?: string;
  operationalHealth?: string;
  accountName: string | null;
  lastSyncedAt: string | null;
  lastVerifiedAt?: string | null;
  healthMessage: string;
  lastError?: string | null;
  hideCredentialForm: boolean;
  serverConfigured: boolean;
}

interface PosReconciliationReport {
  reconciliationId: string;
  executedAt: string;
  dryRun: boolean;
  posConnectionStatus: TruthfulStatus;
  backupArchivePath: string | null;
  backupSha256: string | null;
  totalIntelligenceRecordsBefore: number;
  totalConfirmedDuplicatesPurged: number;
  totalUniqueHistoricalPreserved: number;
  collections: Array<{
    collection: string;
    intelligenceRecordCount: number;
    authoritativePosRecordCount: number | null;
    purgedCount: number;
    preservedUniqueCount: number;
    status: string;
  }>;
  notes: string[];
}

interface PersonalizedLoyaltyResponse {
  ok: boolean;
  analytics: {
    preservedAccountsCount: number;
    preservedTotalPointsBalance: number;
    preservedTransactionsCount: number;
    activeVipCount: number;
    inactiveWinBackCandidatesCount: number;
    totalRewardsIssued: number;
    totalRewardsRedeemed: number;
    redemptionConversionRatePct: number;
    insights: Array<{
      customerId: number;
      fullName: string;
      tier: string;
      pointsBalance: number;
      visitCount: number;
      visitStreakWeeks: number;
      daysSinceLastVisit: number | null;
      isInactive: boolean;
      isVipQualified: boolean;
      favouriteProducts: Array<{ name: string; totalQty: number }>;
      whatsappOptIn: boolean;
      doNotContact: boolean;
    }>;
    recommendations: Array<{
      recommendationId: string;
      customerId: number;
      customerName: string;
      rewardCategory: string;
      titleEn: string;
      titleTa: string;
      descriptionEn: string;
      discountValueInr: number;
      pointsRequired: number;
      validUntilIso: string;
      eligible: boolean;
      consentCleared: boolean;
      withinBudgetCap: boolean;
      ineligibilityReasons: string[];
      recommendedBy: string;
    }>;
  };
}

export type EcosystemViewMode =
  | 'connections_all'
  | 'pos'
  | 'website'
  | 'sop'
  | 'routing_monitor'
  | 'receipts'
  | 'failures'
  | 'active_workflows'
  | 'personalized_loyalty'
  | 'win_back';

interface EcosystemConnectionsModuleProps {
  restaurantId: number;
  mode: EcosystemViewMode;
  compact?: boolean;
  onNavigate?: (section: string, subTab?: string) => void;
}

function getStatusVisual(status: TruthfulStatus): {
  textColor: string;
  dotColor: string;
  borderColor: string;
  icon: typeof CheckCircle2;
} {
  switch (status) {
    case 'Verified connected':
      return {
        textColor: 'text-[#15803D] dark:text-[#4ADE80]',
        dotColor: 'bg-[#15803D]',
        borderColor: 'border-[#15803D]/30',
        icon: CheckCircle2,
      };
    case 'Configured but untested':
    case 'Permission required':
      return {
        textColor: 'text-[#B45309] dark:text-[#FBBF24]',
        dotColor: 'bg-[#B45309]',
        borderColor: 'border-[#B45309]/30',
        icon: ShieldAlert,
      };
    case 'Offline':
    case 'Error':
      return {
        textColor: 'text-[#B91C1C] dark:text-[#F87171]',
        dotColor: 'bg-[#B91C1C]',
        borderColor: 'border-[#B91C1C]/30',
        icon: WifiOff,
      };
    case 'Configuration required':
    default:
      return {
        textColor: 'text-[#475569] dark:text-[#94A3B8]',
        dotColor: 'bg-[#475569]',
        borderColor: 'border-[#475569]/30',
        icon: Wrench,
      };
  }
}

function mapExternalServiceToTruthfulStatus(state: string, serverConfigured: boolean): TruthfulStatus {
  const s = String(state || '').toUpperCase();
  if (s === 'CONNECTED') return 'Verified connected';
  if (s === 'EXPIRED' || s === 'ACTION_REQUIRED') return 'Permission required';
  if (s === 'DEGRADED') return 'Error';
  if (s === 'DISCONNECTED' && !serverConfigured) return 'Configuration required';
  if (s === 'DISCONNECTED') return 'Offline';
  return 'Configured but untested';
}

function formatTs(iso: string | null | undefined): string {
  if (!iso) return 'Not yet recorded';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function EcosystemConnectionsModule({
  restaurantId,
  mode,
  compact = false,
  onNavigate,
}: EcosystemConnectionsModuleProps) {
  const [overview, setOverview] = useState<RoutingOverviewResponse | null>(null);
  const [externalServices, setExternalServices] = useState<ExternalServiceSummary[]>([]);
  const [loyaltyData, setLoyaltyData] = useState<PersonalizedLoyaltyResponse['analytics'] | null>(null);
  const [reconReport, setReconReport] = useState<PosReconciliationReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [probingKey, setProbingKey] = useState<string | null>(null);
  const [runningRecon, setRunningRecon] = useState(false);
  const [syncingRewardId, setSyncingRewardId] = useState<string | null>(null);
  const [expandedDiagnostics, setExpandedDiagnostics] = useState<Record<string, boolean>>({});
  const [editingEndpoint, setEditingEndpoint] = useState<Record<string, boolean>>({});
  const [endpointDrafts, setEndpointDrafts] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (mode === 'personalized_loyalty' || mode === 'win_back') {
        const loy = await apiRequest<PersonalizedLoyaltyResponse>(
          `/api/v1/restaurants/${restaurantId}/routing/loyalty/personalized`
        );
        setLoyaltyData(loy.analytics);
        return;
      }
      const [ov, servicesRes] = await Promise.all([
        apiRequest<RoutingOverviewResponse>(`/api/v1/restaurants/${restaurantId}/routing/overview`),
        mode === 'connections_all'
          ? apiRequest<{ services: ExternalServiceSummary[] }>(
              `/api/v1/restaurants/${restaurantId}/master/connection-registry`
            ).catch(() => ({ services: [] }))
          : Promise.resolve({ services: [] }),
      ]);
      setOverview(ov);
      setExternalServices(servicesRes.services || []);
      const drafts: Record<string, string> = {};
      for (const app of ov.apps) {
        drafts[app.appKey] = app.deploymentUrl || '';
      }
      setEndpointDrafts(drafts);

    } catch (err: any) {
      setFeedback({ kind: 'err', text: err?.message || 'Unable to load ecosystem diagnostics.' });
    } finally {
      setLoading(false);
    }
  }, [restaurantId, mode]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleProbe = async (appKey: string) => {
    setProbingKey(appKey);
    setFeedback(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/routing/apps/${appKey}/probe`, {
        method: 'POST',
      });
      await loadData();
      setFeedback({
        kind: 'ok',
        text:
          appKey === 'all'
            ? 'Live connectivity probe completed across all 4 Firebase apps.'
            : `Live connectivity probe completed for ${appKey.toUpperCase()}.`,
      });
    } catch (err: any) {
      setFeedback({ kind: 'err', text: err?.message || 'Connection test failed.' });
    } finally {
      setProbingKey(null);
    }
  };

  const handleSaveEndpoint = async (appKey: string) => {
    const url = (endpointDrafts[appKey] || '').trim();
    if (!url) {
      setFeedback({ kind: 'err', text: 'Enter a valid HTTPS deployment URL.' });
      return;
    }
    setProbingKey(appKey);
    setFeedback(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/routing/apps/${appKey}/endpoint`, {
        method: 'PUT',
        body: JSON.stringify({ deploymentUrl: url }),
      });
      setEditingEndpoint((prev) => ({ ...prev, [appKey]: false }));
      await loadData();
      setFeedback({ kind: 'ok', text: `Registered dynamic endpoint URL for ${appKey.toUpperCase()} and verified status.` });
    } catch (err: any) {
      setFeedback({ kind: 'err', text: err?.message || 'Failed to save endpoint URL.' });
    } finally {
      setProbingKey(null);
    }
  };

  const handlePosReconciliation = async (dryRun: boolean) => {
    setRunningRecon(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ ok: boolean; report: PosReconciliationReport }>(
        `/api/v1/restaurants/${restaurantId}/routing/pos-reconciliation`,
        {
          method: 'POST',
          body: JSON.stringify({ dryRun }),
        }
      );
      setReconReport(res.report);
      setFeedback({
        kind: 'ok',
        text: dryRun
          ? `Dry-run completed: ${res.report.totalIntelligenceRecordsBefore} duplicate-table docs scanned.`
          : `Reconciliation complete: ${res.report.totalConfirmedDuplicatesPurged} confirmed duplicates purged, ${res.report.totalUniqueHistoricalPreserved} unique historical records preserved.`,
      });
    } catch (err: any) {
      setFeedback({ kind: 'err', text: err?.message || 'POS duplicate reconciliation failed.' });
    } finally {
      setRunningRecon(false);
    }
  };

  const handleSyncReward = async (rec: NonNullable<PersonalizedLoyaltyResponse['analytics']>['recommendations'][number]) => {
    setSyncingRewardId(rec.recommendationId);
    setFeedback(null);
    try {
      const code = `PGL-${rec.customerId}-${Date.now().toString(36).toUpperCase().slice(-5)}`;
      const res = await apiRequest<{ ok: boolean; posSynced: boolean; websiteSynced: boolean; blockedReason: string | null }>(
        `/api/v1/restaurants/${restaurantId}/routing/loyalty/sync-reward`,
        {
          method: 'POST',
          body: JSON.stringify({
            rewardCode: code,
            customerId: rec.customerId,
            recommendation: rec,
          }),
        }
      );
      setFeedback({
        kind: res.ok ? 'ok' : 'err',
        text: res.blockedReason
          ? `Blocked: ${res.blockedReason}`
          : `Reward ${code} dispatched — POS: ${res.posSynced ? 'Synced' : 'Pending endpoint'}, Website: ${res.websiteSynced ? 'Synced' : 'Pending endpoint'}.`,
      });
    } catch (err: any) {
      setFeedback({ kind: 'err', text: err?.message || 'Reward sync failed.' });
    } finally {
      setSyncingRewardId(null);
    }
  };

  if (loading && (mode === 'personalized_loyalty' || mode === 'win_back' ? !loyaltyData : !overview)) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-44 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#221712] animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  const apps = overview?.apps || [];
  const filteredApps =
    mode === 'pos' || mode === 'website' || mode === 'sop'
      ? apps.filter((a) => a.appKey === mode)
      : apps.filter((a) => a.appKey !== 'sop');

  const renderAppCard = (app: EcosystemAppCardData) => {
    const isExpanded = Boolean(expandedDiagnostics[app.appKey]);
    const showEndpointForm =
      editingEndpoint[app.appKey] === true ||
      (!app.hideCredentialsForm && !app.isCentralGateway && !app.deploymentUrl);

    return (
      <div
        key={app.appKey}
        className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] border-l-4 bg-[#FFFBF2] dark:bg-[#221712] p-4 flex flex-col justify-between gap-3"
        style={{ borderLeftColor: app.brandColorHex }}
      >
        <div>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-3 h-3 rounded-sm shrink-0"
                style={{ backgroundColor: app.brandColorHex }}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[#3E2723] dark:text-[#FFF8E7] truncate">
                  {app.displayName}
                </h3>
                <p className="text-xs text-[#6B5449] dark:text-[#C5B3A4] font-mono truncate">
                  {app.firebaseProjectId}
                  {app.firebaseProjectIdVerified === false ? ' (project unverified)' : ''} · {app.firestoreDatabaseId}
                </p>
              </div>
            </div>
            <div className="shrink-0">
              <ConnectionStatusBadge
                displayStatus={app.displayStatus}
                legacyState={app.status === 'Verified connected' ? 'CONNECTED' : 'DISCONNECTED'}
              />
            </div>
          </div>

          <p className="mt-2 text-xs text-[#5C4539] dark:text-[#D5C3B3] leading-relaxed">
            {app.role}
          </p>

          <div className="mt-3 pt-2.5 border-t border-[#EFE5D0] dark:border-[#34241C] grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
            <div>
              <span className="text-[#7A6458] dark:text-[#A99585]">Last heartbeat: </span>
              <span className="font-mono text-[#3E2723] dark:text-[#FFF8E7]">
                {formatTs(app.lastHeartbeatAt)}
              </span>
            </div>
            <div>
              <span className="text-[#7A6458] dark:text-[#A99585]">{app.appKey === 'pos' ? 'Last verified sales sync: ' : 'Last transfer: '}</span>
              <span className="font-mono text-[#3E2723] dark:text-[#FFF8E7]">
                {formatTs(app.appKey === 'pos' ? app.dimensions?.lastSuccessfulSync : app.lastSuccessfulTransferAt)}
              </span>
            </div>
            <div>
              <span className="text-[#7A6458] dark:text-[#A99585]">Availability: </span>
              <span className="font-medium text-[#3E2723] dark:text-[#FFF8E7]">
                {app.appKey === 'pos'
                  ? app.verifiedLive ? 'Handshake verified' : 'Handshake unverified'
                  : app.serviceAvailable ? 'Available' : 'Unavailable / Unverified'}
              </span>
            </div>
            <div>
              <span className="text-[#7A6458] dark:text-[#A99585]">Failed transfers: </span>
              <span className="font-mono tabular-nums font-semibold text-[#3E2723] dark:text-[#FFF8E7]">
                {app.failedTransferCount}
              </span>
            </div>
          </div>

          {app.errorMessage && (
            <div className="mt-2.5 rounded border border-[#B91C1C]/25 bg-[#FEF2F2] dark:bg-[#2E1616] px-2.5 py-2 text-xs text-[#991B1B] dark:text-[#FCA5A5]">
              {app.errorMessage}
            </div>
          )}
        </div>

        {!compact && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EFE5D0] dark:border-[#34241C]">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleProbe(app.appKey)}
                  disabled={probingKey === app.appKey}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D97706] dark:text-white hover:opacity-90 disabled:opacity-50 transition-opacity"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${probingKey === app.appKey ? 'animate-spin' : ''}`} />
                  Test Connection
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setExpandedDiagnostics((prev) => ({ ...prev, [app.appKey]: !prev[app.appKey] }))
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-[#D8CBB3] dark:border-[#4A3529] text-[#3E2723] dark:text-[#FFF8E7] hover:bg-[#F5EBD4] dark:hover:bg-[#2D1F18]"
                >
                  Diagnostics
                  {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>
              {!app.isCentralGateway && (
                <button
                  type="button"
                  onClick={() =>
                    setEditingEndpoint((prev) => ({ ...prev, [app.appKey]: !showEndpointForm }))
                  }
                  className="text-xs font-medium text-[#6B5449] dark:text-[#C5B3A4] hover:underline"
                >
                  {showEndpointForm ? 'Hide URL config' : 'Configure URL'}
                </button>
              )}
            </div>

            {showEndpointForm && !app.isCentralGateway && (
              <div className="pt-2 border-t border-[#EFE5D0] dark:border-[#34241C] flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={endpointDrafts[app.appKey] || ''}
                  onChange={(e) =>
                    setEndpointDrafts((prev) => ({ ...prev, [app.appKey]: e.target.value }))
                  }
                  placeholder={`https://${app.appKey}.paanagam.app`}
                  className="flex-1 rounded-md border border-[#D8CBB3] dark:border-[#4A3529] bg-white dark:bg-[#17100C] px-2.5 py-1.5 text-xs font-mono text-[#3E2723] dark:text-[#FFF8E7]"
                />
                <button
                  type="button"
                  onClick={() => handleSaveEndpoint(app.appKey)}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold bg-[#D97706] text-white hover:opacity-90"
                >
                  Save & Verify
                </button>
              </div>
            )}

            {isExpanded && (
              <div className="pt-2 border-t border-[#EFE5D0] dark:border-[#34241C] text-xs font-mono text-[#5C4539] dark:text-[#C5B3A4] space-y-1">
                <div>
                  Project ID: {app.firebaseProjectId}{' '}
                  {app.firebaseProjectIdVerified === false ? '(awaiting authenticated discovery)' : '(verified)'}
                </div>
                <div>Database ID: {app.firestoreDatabaseId}</div>
                <div>Signing Key v{app.keyVersion} · Fingerprint: {app.keyFingerprint}</div>
                <div>Probe Method: {app.probeMethod} · Latency: {app.latencyMs !== null ? `${app.latencyMs}ms` : 'n/a'}</div>
                <div>Registered URL: {app.deploymentUrl || 'Not registered yet'}</div>
                {app.dimensions && (
                  <div className="pt-1.5 mt-1.5 border-t border-[#EFE5D0] dark:border-[#34241C] grid grid-cols-2 gap-1 text-[11px]">
                    <div>Config: {app.dimensions.configuration}</div>
                    <div>Auth: {app.dimensions.authentication}</div>
                    <div>API Perms: {app.dimensions.apiPermissions}</div>
                    <div>Endpoint: {app.dimensions.endpointAvailability}</div>
                    <div>DB Access: {app.dimensions.databaseAccess}</div>
                    <div>Token: {app.dimensions.tokenValidity}</div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          className={`rounded-md border px-3.5 py-2.5 text-xs font-medium ${
            feedback.kind === 'ok'
              ? 'border-[#15803D]/30 bg-[#F0FDF4] text-[#166534] dark:bg-[#132A1C] dark:text-[#86EFAC]'
              : 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#991B1B] dark:bg-[#2E1616] dark:text-[#FCA5A5]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Compact Connection Cards for 4 Permanent Firebase Apps */}
      {(mode === 'connections_all' || mode === 'pos' || mode === 'website' || mode === 'sop') && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                {mode === 'connections_all'
                  ? 'Permanent Firebase Registry & Live Connection Status'
                  : `${filteredApps[0]?.displayName || mode.toUpperCase()} Connection`}
              </h2>
              <p className="text-xs text-[#6B5449] dark:text-[#C5B3A4]">
                Stateless automatic gateway · 0 business payloads stored in Intelligence · Truthful live probes only
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleProbe(mode === 'connections_all' ? 'all' : mode)}
              disabled={probingKey !== null}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#D97706] text-white hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${probingKey ? 'animate-spin' : ''}`} />
              {mode === 'connections_all' ? 'Test All Connections' : 'Run Live Probe'}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredApps.map(renderAppCard)}
          </div>
        </section>
      )}

      {/* External Service Compact Cards (WhatsApp, Facebook, Instagram, GBP, Search Console, Gemini, Drive) */}
      {mode === 'connections_all' && externalServices.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                External Gateways &amp; Services
              </h3>
              <p className="text-xs text-[#6B5449] dark:text-[#C5B3A4]">
                Authoritative connection status synced across all modules. Credential forms stay hidden once verified.
              </p>
            </div>
            {compact && onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('connectivity', 'ecosystem')}
                className="text-xs font-semibold text-[#D97706] hover:underline cursor-pointer"
              >
                Manage in Connectivity →
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {externalServices.map((svc) => {
              return (
                <div
                  key={svc.provider}
                  className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#221712] p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#3E2723] dark:text-[#FFF8E7] truncate">
                      {svc.label}
                    </span>
                    <ConnectionStatusBadge
                      canonicalState={svc.canonicalState}
                      legacyState={svc.state}
                    />
                  </div>
                  <div className="text-[11px] text-[#6B5449] dark:text-[#C5B3A4] truncate">
                    {svc.accountName || 'No account linked'} · Verified: {formatTs(svc.lastVerifiedAt || svc.lastSyncedAt)}
                  </div>
                  <div className="text-[11px] text-[#5C4539] dark:text-[#D5C3B3]">
                    {svc.healthMessage}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Duplicate POS Reconciliation & Auto-Purge Panel */}
      {mode === 'pos' && (
        <section className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#221712] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7] flex items-center gap-2">
                <Database className="w-4 h-4 text-[#3478C9]" />
                Duplicate POS Storage Reconciliation & Auto-Purge
              </h3>
              <p className="text-xs text-[#6B5449] dark:text-[#C5B3A4]">
                Exports an AES-256-GCM backup archive first, reconciles counts &amp; INR totals against POS (`cryptic-form-279508`), preserves unique historical records, and purges only confirmed duplicate copies.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handlePosReconciliation(true)}
                disabled={runningRecon}
                className="px-3 py-1.5 rounded-md text-xs font-semibold border border-[#3478C9] text-[#3478C9] hover:bg-[#3478C9]/10 disabled:opacity-50"
              >
                Dry-Run Reconcile
              </button>
              <button
                type="button"
                onClick={() => handlePosReconciliation(false)}
                disabled={runningRecon}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#3478C9] text-white hover:opacity-90 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Backup &amp; Auto-Purge Confirmed Duplicates
              </button>
            </div>
          </div>

          {reconReport && (
            <div className="space-y-2 pt-2 border-t border-[#EFE5D0] dark:border-[#34241C] text-xs">
              <div className="font-mono text-[#3E2723] dark:text-[#FFF8E7]">
                POS Status: {reconReport.posConnectionStatus} · Scanned: {reconReport.totalIntelligenceRecordsBefore} · Purged: {reconReport.totalConfirmedDuplicatesPurged} · Preserved Unique: {reconReport.totalUniqueHistoricalPreserved}
              </div>
              {reconReport.notes.map((n, i) => (
                <div key={i} className="text-[#5C4539] dark:text-[#C5B3A4]">{n}</div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Stateless Routing Monitor / Active Workflows / Failures */}
      {(mode === 'routing_monitor' || mode === 'failures' || mode === 'active_workflows') && overview && (
        <section className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#221712] p-3.5">
              <div className="text-xs text-[#6B5449] dark:text-[#C5B3A4]">Processed Events</div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[#3E2723] dark:text-[#FFF8E7]">
                {overview.monitor.totalProcessed}
              </div>
            </div>
            <div className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#221712] p-3.5">
              <div className="text-xs text-[#6B5449] dark:text-[#C5B3A4]">Acknowledged</div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                {overview.monitor.acknowledgedCount}
              </div>
            </div>
            <div className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#221712] p-3.5">
              <div className="text-xs text-[#6B5449] dark:text-[#C5B3A4]">Duplicates Blocked</div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[#B45309] dark:text-[#FBBF24]">
                {overview.monitor.duplicateBlockedCount}
              </div>
            </div>
            <div className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#221712] p-3.5">
              <div className="text-xs text-[#6B5449] dark:text-[#C5B3A4]">Payloads Retained</div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[#3E2723] dark:text-[#FFF8E7]">
                0 <span className="text-xs font-normal text-[#15803D] dark:text-[#4ADE80]">Stateless</span>
              </div>
            </div>
          </div>

          {mode === 'active_workflows' && (
            <div className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#221712] p-4 space-y-2">
              <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7] flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#D97706]" />
                Retained Intelligence &amp; Growth Events ({overview.supportedEventTypes.length} Supported Event Types)
              </h3>
              <p className="text-xs text-[#6B5449] dark:text-[#C5B3A4]">
                Signed analytics and customer events only. Marketing publishing uses its separate authorization and approval workflow. POS handles orders, payments and receipts independently.
              </p>
              <div className="flex flex-wrap gap-x-3 gap-y-1.5 pt-1 text-xs font-mono text-[#3E2723] dark:text-[#FFF8E7]">
                {overview.supportedEventTypes.map((ev) => (
                  <span key={ev} className="after:content-['·'] after:ml-3 last:after:content-none">
                    {ev}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#221712] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#EFE5D0] dark:border-[#34241C] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                {mode === 'failures' ? 'Failed & Uncertain Delivery Metadata' : 'Live Event Routing Activity (Metadata Only)'}
              </h3>
              <button
                type="button"
                onClick={loadData}
                className="text-xs font-medium text-[#D97706] hover:underline"
              >
                Refresh
              </button>
            </div>
            <ResponsiveTableContainer>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#EFE5D0] dark:border-[#34241C] text-[#6B5449] dark:text-[#C5B3A4]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Event Type</th>
                    <th className="px-4 py-2.5 font-semibold">Route</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold">Latency</th>
                    <th className="px-4 py-2.5 font-semibold">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE5D0] dark:divide-[#34241C]">
                  {(mode === 'failures'
                    ? overview.monitor.recentActivity.filter((r) => r.status.includes('failed') || r.status.includes('uncertain'))
                    : overview.monitor.recentActivity
                  ).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-[#6B5449] dark:text-[#C5B3A4]">
                        {mode === 'failures'
                          ? 'No failed deliveries recorded.'
                          : 'No live retained events yet. Signed analytics and customer events from POS or Website appear here automatically.'}
                      </td>
                    </tr>
                  ) : (
                    (mode === 'failures'
                      ? overview.monitor.recentActivity.filter((r) => r.status.includes('failed') || r.status.includes('uncertain'))
                      : overview.monitor.recentActivity
                    ).map((ev) => (
                      <tr key={ev.eventId} className="text-[#3E2723] dark:text-[#FFF8E7]">
                        <td className="px-4 py-2.5 font-mono font-medium">{ev.eventType}</td>
                        <td className="px-4 py-2.5 font-mono">
                          {ev.originApp.toUpperCase()} → {ev.destinationApp.toUpperCase()}
                        </td>
                        <td className="px-4 py-2.5 font-medium">
                          {ev.status}
                          {ev.sanitizedError ? ` · ${ev.sanitizedError}` : ''}
                        </td>
                        <td className="px-4 py-2.5 font-mono tabular-nums">{ev.latencyMs}ms</td>
                        <td className="px-4 py-2.5 font-mono">{formatTs(ev.processedAt)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          </div>
        </section>
      )}

      {/* WhatsApp Automatic Receipts Tracker (Separate API Submitted vs Delivery Status) */}
      {mode === 'receipts' && overview && (
        <section className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#221712] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#EFE5D0] dark:border-[#34241C] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7] flex items-center gap-2">
                <Send className="w-4 h-4 text-[#26966C]" />
                Automatic WhatsApp Payment Receipts (Zero Invoice Retention)
              </h3>
              <p className="text-xs text-[#6B5449] dark:text-[#C5B3A4]">
                Tracks API Submitted separately from Meta Webhook Delivery Status (sent / delivered / read / failed) and notifies POS automatically.
              </p>
            </div>
            <button
              type="button"
              onClick={loadData}
              className="text-xs font-semibold text-[#D97706] hover:underline"
            >
              Refresh Status
            </button>
          </div>
          <ResponsiveTableContainer>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#EFE5D0] dark:border-[#34241C] text-[#6B5449] dark:text-[#C5B3A4]">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Invoice / Order</th>
                  <th className="px-4 py-2.5 font-semibold">API Submitted</th>
                  <th className="px-4 py-2.5 font-semibold">Delivery Status</th>
                  <th className="px-4 py-2.5 font-semibold">Provider Message ID</th>
                  <th className="px-4 py-2.5 font-semibold">POS Notified</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE5D0] dark:divide-[#34241C]">
                {overview.monitor.receipts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-[#6B5449] dark:text-[#C5B3A4]">
                      No WhatsApp receipts dispatched yet. Receipts fire immediately when POS confirms a succeeded payment.
                    </td>
                  </tr>
                ) : (
                  overview.monitor.receipts.map((r) => (
                    <tr key={r.receiptRefId} className="text-[#3E2723] dark:text-[#FFF8E7]">
                      <td className="px-4 py-2.5 font-mono font-semibold">{r.orderOrInvoiceId}</td>
                      <td className="px-4 py-2.5">
                        {r.apiSubmitted ? (
                          <span className="text-[#15803D] dark:text-[#4ADE80] font-semibold">
                            Submitted · {formatTs(r.apiSubmittedAt)}
                          </span>
                        ) : (
                          <span className="text-[#B91C1C] dark:text-[#F87171] font-semibold">
                            Not submitted
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-medium capitalize">{r.deliveryStatus}</td>
                      <td className="px-4 py-2.5 font-mono">{r.providerMessageId || '—'}</td>
                      <td className="px-4 py-2.5">{r.posNotifiedOfStatus ? 'Yes' : 'Pending'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </ResponsiveTableContainer>
        </section>
      )}

      {/* Personalized Loyalty & Smart Win-Back Panel */}
      {(mode === 'personalized_loyalty' || mode === 'win_back') && (
        <section className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#221712] p-3.5">
              <div className="text-xs text-[#6B5449] dark:text-[#C5B3A4]">Preserved Loyalty Accounts</div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[#3E2723] dark:text-[#FFF8E7]">
                {loyaltyData?.preservedAccountsCount ?? '—'}
              </div>
            </div>
            <div className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#221712] p-3.5">
              <div className="text-xs text-[#6B5449] dark:text-[#C5B3A4]">Preserved Points Balance</div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[#D97706]">
                {loyaltyData?.preservedTotalPointsBalance ?? '—'}
              </div>
            </div>
            <div className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#221712] p-3.5">
              <div className="text-xs text-[#6B5449] dark:text-[#C5B3A4]">Active VIP Customers</div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[#26966C]">
                {loyaltyData?.activeVipCount ?? '—'}
              </div>
            </div>
            <div className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#221712] p-3.5">
              <div className="text-xs text-[#6B5449] dark:text-[#C5B3A4]">Win-Back Candidates</div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[#8B65C6]">
                {loyaltyData?.inactiveWinBackCandidatesCount ?? '—'}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#221712] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7] flex items-center gap-2">
                {mode === 'win_back' ? (
                  <Sparkles className="w-4 h-4 text-[#8B65C6]" />
                ) : (
                  <Gift className="w-4 h-4 text-[#D97706]" />
                )}
                {mode === 'win_back'
                  ? 'Consent-Checked Smart Win-Back Offers'
                  : 'Personalized Rewards (Deterministic Eligibility + Budget & Consent Guardrails)'}
              </h3>
              <span className="text-xs font-mono text-[#6B5449] dark:text-[#C5B3A4]">
                Conversion: {loyaltyData?.redemptionConversionRatePct == null ? '—' : `${loyaltyData.redemptionConversionRatePct}%`}
              </span>
            </div>

            {(() => {
              if (!loyaltyData) return <p className="text-xs py-4">Loyalty data unavailable. Refresh to retrieve actual records.</p>;
              const list = (loyaltyData.recommendations || []).filter((r) =>
                mode === 'win_back' ? r.rewardCategory === 'smart_winback' : r.rewardCategory !== 'smart_winback'
              );
              if (list.length === 0) {
                return (
                  <p className="text-xs text-[#6B5449] dark:text-[#C5B3A4] py-4">
                    {mode === 'win_back'
                      ? 'No inactive win-back candidates detected yet. Live customer visits and on-demand POS purchase history populate this view automatically.'
                      : 'No personalized reward offers generated yet. Enroll customers in Loyalty to compute favourite products, visit streaks, and VIP perks.'}
                  </p>
                );
              }
              return (
                <div className="divide-y divide-[#EFE5D0] dark:divide-[#34241C]">
                  {list.map((rec) => (
                    <div key={rec.recommendationId} className="py-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-xs font-semibold text-[#3E2723] dark:text-[#FFF8E7]">
                          {rec.customerName} · {rec.titleEn}
                        </div>
                        <div className="text-xs text-[#5C4539] dark:text-[#D5C3B3]">{rec.titleTa}</div>
                        <div className="text-[11px] font-mono text-[#6B5449] dark:text-[#C5B3A4]">
                          Value: ₹{rec.discountValueInr} · Consent: {rec.consentCleared ? 'Verified opt-in' : 'Blocked'} · Budget: {rec.withinBudgetCap ? 'Within cap' : 'Exceeded'}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!rec.eligible || syncingRewardId === rec.recommendationId}
                        onClick={() => handleSyncReward(rec)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#26966C] text-white hover:opacity-90 disabled:opacity-40"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        {syncingRewardId === rec.recommendationId ? 'Syncing...' : 'Sync to POS & Website'}
                      </button>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        </section>
      )}
    </div>
  );
}
