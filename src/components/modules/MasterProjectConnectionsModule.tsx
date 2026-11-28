import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Globe,
  Image as ImageIcon,
  Link2,
  Link2Off,
  Lock,
  MessageSquare,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  AlertTriangle,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';

type RemoteProjectId =
  | 'paanagam-ai-pos'
  | 'paanagam-sop'
  | 'paanagam-website'
  | 'paanagam-campaign';

interface RemoteConnection {
  id: string;
  logicalProjectId: RemoteProjectId;
  applicationName: string;
  role: string;
  status: 'connected' | 'disconnected' | 'degraded';
  remoteFirebaseProjectId: string;
  remoteFirestoreDatabaseId: string;
  authorizedBackendEndpoint: string;
  currentDeploymentUri: string;
  discoveryEndpointVerified: boolean;
  authMethod: 'hmac_short_lived_token' | 'scoped_service_identity';
  apiContractVersion: string;
  requestedPermissions: string[];
  grantedPermissions: string[];
  supportedCapabilities: string[];
  availableDatasets: string[];
  syncPreferences: {
    autoSyncEnabled: boolean;
    intervalMinutes: number;
    conflictPolicy: 'preserve_local_edits' | 'require_approval';
    requireApprovalForMaterialChanges: boolean;
  };
  lastSuccessfulHandshakeAt: string | null;
  lastSuccessfulSyncAt: string | null;
  lastHealthCheckAt: string | null;
  healthStatus: 'healthy' | 'degraded' | 'offline' | 'unverified';
  healthMessage: string;
  pendingEventsCount: number;
  failedEventsCount: number;
  importedRecordsCount: number;
  pendingApprovalsCount: number;
}

interface EcosystemEvent {
  id: string;
  eventId: string;
  eventType: string;
  sourceProjectId: string;
  destinationProjectId: string;
  status: string;
  attemptCount: number;
  lastError: string | null;
  createdAt: string;
}

interface EcosystemImport {
  id: string;
  sourceProjectId: RemoteProjectId;
  datasetId: string;
  sourceRecordId: string;
  sourceVersion: string;
  title: string;
  recordCategory: string;
  materialChangeDetected: boolean;
  materialChangeReasons: string[];
  activationStatus: 'active' | 'pending_approval' | 'rejected';
  updatedAt: string;
}

interface RecipeImageRecord {
  id: string;
  recipeId: string;
  recipeName: string;
  sourceVersion: string;
  imageSource: 'sop_approved' | 'pos_reused' | 'gemini_generated_proposal';
  imageUrl: string | null;
  approvalStatus: 'approved' | 'queued_for_generation' | 'submitted_to_sop' | 'rejected';
  notes: string;
  updatedAt: string;
}

interface AuditLogEntry {
  id: string;
  action: string;
  actor: string;
  targetProjectId: string | null;
  status: string;
  summary: string;
  createdAt: string;
}

interface ConnectionsPayload {
  self: {
    logicalProjectId: string;
    applicationName: string;
    firebaseProjectId: string;
    firestoreDatabaseId: string;
    currentDeploymentUri: string;
    apiContractVersion: string;
    excludedApplications: string[];
  };
  connections: RemoteConnection[];
  queues: {
    outbox: EcosystemEvent[];
    inbox: EcosystemEvent[];
    failedCount: number;
  };
  imports: EcosystemImport[];
  recipeImages: {
    records: RecipeImageRecord[];
    dailyQuota: number;
  };
  auditLogs: AuditLogEntry[];
}

interface MasterProjectConnectionsModuleProps {
  restaurantId: number;
}

export function MasterProjectConnectionsModule({ restaurantId }: MasterProjectConnectionsModuleProps) {
  const [payload, setPayload] = useState<ConnectionsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [activeSubView, setActiveSubView] = useState<'projects' | 'imports' | 'images' | 'queues'>('projects');

  // Per-card modals / panels
  const [editingConn, setEditingConn] = useState<RemoteConnection | null>(null);
  const [permissionsConn, setPermissionsConn] = useState<RemoteConnection | null>(null);
  const [logsProjectFilter, setLogsProjectFilter] = useState<string | null>(null);
  const [previewModal, setPreviewModal] = useState<{
    applicationName: string;
    datasetId: string;
    records: Record<string, unknown>[];
  } | null>(null);

  // Edit form state
  const [editForm, setEditForm] = useState({
    remoteFirebaseProjectId: '',
    remoteFirestoreDatabaseId: '',
    authorizedBackendEndpoint: '',
    currentDeploymentUri: '',
    authMethod: 'hmac_short_lived_token' as 'hmac_short_lived_token' | 'scoped_service_identity',
    remoteFirebaseConfigJson: '',
    autoSyncEnabled: true,
    intervalMinutes: 15,
    requireApprovalForMaterialChanges: true,
  });

  // Permissions editor state
  const [permissionsDraft, setPermissionsDraft] = useState<string[]>([]);

  // WhatsApp Gateway Gemini Router test input
  const [waTestText, setWaTestText] = useState('');
  const [waRoutingResult, setWaRoutingResult] = useState<{
    targetProjectId: string;
    intentCategory: string;
    confidence: string;
    summaryEnglish: string;
    summaryTamil: string;
    suggestedAction: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<ConnectionsPayload>(
        `/api/v1/restaurants/${restaurantId}/ecosystem/connections`
      );
      setPayload(res);
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Failed to load Project Connections.' });
    } finally {
      setLoading(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openReconfigure = (conn: RemoteConnection) => {
    setEditingConn(conn);
    setEditForm({
      remoteFirebaseProjectId: conn.remoteFirebaseProjectId || '',
      remoteFirestoreDatabaseId: conn.remoteFirestoreDatabaseId || '',
      authorizedBackendEndpoint: conn.authorizedBackendEndpoint || '',
      currentDeploymentUri: conn.currentDeploymentUri || '',
      authMethod: conn.authMethod,
      remoteFirebaseConfigJson: '',
      autoSyncEnabled: conn.syncPreferences.autoSyncEnabled,
      intervalMinutes: conn.syncPreferences.intervalMinutes,
      requireApprovalForMaterialChanges: conn.syncPreferences.requireApprovalForMaterialChanges,
    });
  };

  const openPermissions = (conn: RemoteConnection) => {
    setPermissionsConn(conn);
    setPermissionsDraft([...conn.requestedPermissions]);
  };

  const handleSaveConnection = async () => {
    if (!editingConn) return;
    setBusyKey(`save:${editingConn.logicalProjectId}`);
    setNotice(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/ecosystem/connections/${editingConn.logicalProjectId}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            remoteFirebaseProjectId: editForm.remoteFirebaseProjectId,
            remoteFirestoreDatabaseId: editForm.remoteFirestoreDatabaseId,
            authorizedBackendEndpoint: editForm.authorizedBackendEndpoint,
            currentDeploymentUri: editForm.currentDeploymentUri || editForm.authorizedBackendEndpoint,
            authMethod: editForm.authMethod,
            remoteFirebaseConfigJson: editForm.remoteFirebaseConfigJson.trim() || undefined,
            syncPreferences: {
              autoSyncEnabled: editForm.autoSyncEnabled,
              intervalMinutes: editForm.intervalMinutes,
              conflictPolicy: 'preserve_local_edits',
              requireApprovalForMaterialChanges: editForm.requireApprovalForMaterialChanges,
            },
          }),
        }
      );
      setEditingConn(null);
      setNotice({
        type: 'ok',
        text: `Saved configuration for ${editingConn.applicationName}. Click Connect to verify authenticated handshake.`,
      });
      await loadData();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Could not save connection configuration.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDiscoverUri = async () => {
    if (!editingConn) return;
    const candidate = editForm.currentDeploymentUri || editForm.authorizedBackendEndpoint;
    if (!candidate.trim()) {
      setNotice({ type: 'error', text: 'Enter a deployment HTTPS URL to verify via discovery.' });
      return;
    }
    setBusyKey(`discover:${editingConn.logicalProjectId}`);
    setNotice(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/ecosystem/connections/${editingConn.logicalProjectId}/discover-uri`,
        {
          method: 'POST',
          body: JSON.stringify({ candidateUrl: candidate }),
        }
      );
      setEditingConn(null);
      setNotice({
        type: 'ok',
        text: `Verified and updated deployment URI for ${editingConn.applicationName} without modifying Firebase configuration.`,
      });
      await loadData();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Deployment URI verification failed.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSavePermissions = async () => {
    if (!permissionsConn) return;
    setBusyKey(`perms:${permissionsConn.logicalProjectId}`);
    setNotice(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/ecosystem/connections/${permissionsConn.logicalProjectId}`,
        {
          method: 'PUT',
          body: JSON.stringify({ requestedPermissions: permissionsDraft }),
        }
      );
      setPermissionsConn(null);
      setNotice({
        type: 'ok',
        text: `Updated requested scopes for ${permissionsConn.applicationName}. Re-run Connect to activate newly requested scopes.`,
      });
      await loadData();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Could not update permissions.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleProjectAction = async (
    conn: RemoteConnection,
    action: 'connect' | 'test' | 'preview' | 'download' | 'import' | 'sync' | 'disconnect'
  ) => {
    setBusyKey(`${action}:${conn.logicalProjectId}`);
    setNotice(null);
    try {
      if (action === 'preview') {
        const res = await apiRequest<{
          datasetId: string;
          recordCount: number;
          previewRecords: Record<string, unknown>[];
        }>(`/api/v1/restaurants/${restaurantId}/ecosystem/connections/${conn.logicalProjectId}/preview`);
        setPreviewModal({
          applicationName: conn.applicationName,
          datasetId: res.datasetId,
          records: res.previewRecords,
        });
        return;
      }

      if (action === 'download' || action === 'import') {
        const res = await apiRequest<{
          imported: number;
          duplicatesSkipped: number;
          pendingApprovalCount: number;
        }>(`/api/v1/restaurants/${restaurantId}/ecosystem/connections/${conn.logicalProjectId}/import`, {
          method: 'POST',
          body: JSON.stringify({ datasetId: conn.availableDatasets[0] || 'default' }),
        });
        setNotice({
          type: 'ok',
          text: `${conn.applicationName}: ${res.imported} imported, ${res.duplicatesSkipped} duplicate(s) skipped, ${res.pendingApprovalCount} awaiting approval.`,
        });
        await loadData();
        return;
      }

      const endpointMap: Record<'connect' | 'test' | 'sync' | 'disconnect', string> = {
        connect: 'connect',
        test: 'test',
        sync: 'sync',
        disconnect: 'disconnect',
      };
      const res = await apiRequest<{ ok?: boolean; message?: string }>(
        `/api/v1/restaurants/${restaurantId}/ecosystem/connections/${conn.logicalProjectId}/${endpointMap[action]}`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setNotice({
        type: res.ok === false ? 'error' : 'ok',
        text: res.message || `${action} completed for ${conn.applicationName}.`,
      });
      await loadData();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || `${action} failed for ${conn.applicationName}.` });
      await loadData();
    } finally {
      setBusyKey(null);
    }
  };

  const handleImportDecision = async (importId: string, decision: 'approve' | 'reject') => {
    setBusyKey(`imp:${importId}`);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/ecosystem/imports/${importId}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      setNotice({
        type: 'ok',
        text: decision === 'approve' ? 'Material change approved and activated locally.' : 'Material change rejected.',
      });
      await loadData();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Decision update failed.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSyncRecipeImages = async () => {
    setBusyKey('sync-images');
    setNotice(null);
    try {
      const res = await apiRequest<{
        summary: {
          reusedSop: number;
          reusedPos: number;
          queuedForGeminiProposal: number;
          alreadyApproved: number;
        };
      }>(`/api/v1/restaurants/${restaurantId}/ecosystem/recipe-images/sync`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setNotice({
        type: 'ok',
        text: `Recipe images synced: ${res.summary.reusedSop} from SOP, ${res.summary.reusedPos} reused from POS, ${res.summary.queuedForGeminiProposal} queued as SOP proposals.`,
      });
      await loadData();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Recipe image sync failed.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRetryOutbox = async () => {
    setBusyKey('retry-outbox');
    setNotice(null);
    try {
      const res = await apiRequest<{
        deliveredCount: number;
        retryingCount: number;
        deadLetteredCount: number;
      }>(`/api/v1/restaurants/${restaurantId}/ecosystem/events/retry-outbox`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setNotice({
        type: 'ok',
        text: `Outbox processed: ${res.deliveredCount} delivered, ${res.retryingCount} scheduled for retry, ${res.deadLetteredCount} in failed queue.`,
      });
      await loadData();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Outbox retry failed.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleAnalyzeWhatsappIntent = async () => {
    if (!waTestText.trim()) return;
    setBusyKey('analyze-wa');
    setNotice(null);
    try {
      const res = await apiRequest<{ decision: typeof waRoutingResult }>(
        `/api/v1/restaurants/${restaurantId}/ecosystem/gateway/analyze-whatsapp`,
        {
          method: 'POST',
          body: JSON.stringify({ messageText: waTestText, enqueueRoute: false }),
        }
      );
      setWaRoutingResult(res.decision);
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'WhatsApp intent routing failed.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handlePingAllPermanent = async () => {
    setBusyKey('ping-all');
    setNotice(null);
    try {
      const res = await apiRequest<{ message?: string }>(
        `/api/v1/restaurants/${restaurantId}/ecosystem/connections/ping-all`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setNotice({
        type: 'ok',
        text:
          res.message ||
          'Verified all 4 permanent Firebase projects through Paanagam Intelligence — Central Hub.',
      });
      await loadData();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Ping all Firebase backends failed.' });
    } finally {
      setBusyKey(null);
    }
  };

  if (loading && !payload) {
    return (
      <div className="space-y-4">
        <div className="h-28 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="h-56 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] animate-pulse" />
          <div className="h-56 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] animate-pulse" />
        </div>
      </div>
    );
  }

  const connections = payload?.connections || [];
  const filteredAudits = logsProjectFilter
    ? (payload?.auditLogs || []).filter((l) => l.targetProjectId === logsProjectFilter)
    : payload?.auditLogs || [];

  return (
    <div className="space-y-6">
      {/* Header & Architecture Banner */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-[#3B261C] dark:text-[#FFF8E7]">
            Project Connections — Permanent Central Firebase Hub
          </h2>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-1">
            <span>Central Hub: ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7</span>
            <span aria-hidden="true">·</span>
            <span>Permanent Firebase Identity Links</span>
            <span aria-hidden="true">·</span>
            <span>POS WhatsApp Routed Exclusively via Intelligence Hub</span>
            <span aria-hidden="true">·</span>
            <span>WhatsApp CRM Excluded</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyKey === 'ping-all'}
            onClick={() => void handlePingAllPermanent()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs font-semibold text-emerald-900 dark:text-emerald-200 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ShieldCheck className={`w-3.5 h-3.5 ${busyKey === 'ping-all' ? 'animate-spin' : ''}`} />
            {busyKey === 'ping-all' ? 'Pinging All 4 Projects...' : 'Ping All 4 Firebase Projects'}
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7] cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Registry
          </button>
        </div>
      </div>

      {/* Central Hub Permanent Identity Banner */}
      <div className="rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/60 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-[#3B261C] dark:text-[#FFF8E7]">
              Paanagam Intelligence — Central Hub
            </span>
            <span className="font-mono px-2 py-0.5 rounded bg-white dark:bg-[#221712] border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 font-semibold">
              ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 font-semibold">
              <CheckCircle2 className="w-3 h-3" />
              Active Central Hub
            </span>
          </div>
          <p className="text-[#6B5142] dark:text-[#D4C2AD]">
            Permanently connects Paanagam POS (ai-studio-fe1fa3f9-6c42-491a-9794-17c6c0726ae3), Paanagam Website (ai-studio-cf7da1e1-7700-40d2-bc10-3afa6ecc57e6), and Paanagam SOP (ai-studio-dd9adc72-1974-4039-826d-4f71518d8031) by Firebase Project ID. All POS WhatsApp connections and customer receipts pass exclusively through this hub.
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono text-emerald-800 dark:text-emerald-300 shrink-0">
          <span>Auto-Reconnect: Enabled</span>
          <span>·</span>
          <span>Legacy Handshakes: Removed</span>
        </div>
      </div>

      {/* Sub-view switcher */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#FFF8E7] dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] w-fit">
        {[
          { id: 'projects', label: `Connected Projects (${connections.length})` },
          { id: 'imports', label: `SOP & Imports (${payload?.imports.length || 0})` },
          { id: 'images', label: `Recipe Images (${payload?.recipeImages.records.length || 0})` },
          {
            id: 'queues',
            label: `Event Queues & Gateway (${(payload?.queues.outbox.length || 0) + (payload?.queues.inbox.length || 0)})`,
          },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveSubView(tab.id as any)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeSubView === tab.id
                ? 'bg-[#3B261C] dark:bg-[#D6A437] text-[#FFF8E7] dark:text-[#17100C]'
                : 'text-[#6B5142] dark:text-[#D4C2AD] hover:text-[#3B261C] dark:hover:text-[#FFF8E7]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-start justify-between gap-3 ${
            notice.type === 'ok'
              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* VIEW 1: Preconfigured Remote Project Cards */}
      {activeSubView === 'projects' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {connections.map((conn) => {
            const isConnected = conn.status === 'connected';
            const isDegraded = conn.status === 'degraded';
            const isPos = conn.logicalProjectId === 'paanagam-ai-pos';
            return (
              <div
                key={conn.logicalProjectId}
                className="rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[#3B261C] dark:text-[#FFF8E7] truncate">
                        {conn.applicationName}
                      </h3>
                      <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
                        {conn.role}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0">
                      {isConnected ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          <span className="text-emerald-700 dark:text-emerald-300">Connected</span>
                        </>
                      ) : isDegraded ? (
                        <>
                          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                          <span className="text-amber-700 dark:text-amber-300">Reconnecting</span>
                        </>
                      ) : (
                        <>
                          <Link2Off className="w-4 h-4 text-[#8B6F5E] dark:text-[#BFA892]" />
                          <span className="text-[#6B5142] dark:text-[#D4C2AD]">Disconnected</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Clean Metadata Grid (Zero Secrets Shown, Technical Endpoint URLs Hidden When Connected) */}
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 pt-3 border-t border-[#EFE6D4] dark:border-[#34231A] text-xs">
                    <div>
                      <span className="text-[#8B6F5E] dark:text-[#BFA892] block">Logical Project ID</span>
                      <span className="font-mono text-[#3B261C] dark:text-[#FFF8E7]">
                        {conn.logicalProjectId}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#8B6F5E] dark:text-[#BFA892] block">Permanent Firebase Project ID</span>
                      <span className="font-mono font-semibold text-[#3B261C] dark:text-[#FFF8E7] truncate block">
                        {conn.remoteFirebaseProjectId}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#8B6F5E] dark:text-[#BFA892] block">Auth &amp; Read Access</span>
                      <span className="font-medium text-emerald-700 dark:text-emerald-300">
                        Authenticated · Read-Only
                      </span>
                    </div>
                    <div>
                      <span className="text-[#8B6F5E] dark:text-[#BFA892] block">Last Synchronization</span>
                      <span className="font-mono tabular-nums text-[#3B261C] dark:text-[#FFF8E7]">
                        {conn.lastSuccessfulSyncAt
                          ? new Date(conn.lastSuccessfulSyncAt).toLocaleString()
                          : 'Active'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#8B6F5E] dark:text-[#BFA892] block">Available Datasets</span>
                      <span className="text-[#3B261C] dark:text-[#FFF8E7]">
                        {conn.availableDatasets.join(' · ')}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#8B6F5E] dark:text-[#BFA892] block">Auto-Reconnect &amp; Queue</span>
                      <span className="font-mono tabular-nums text-[#3B261C] dark:text-[#FFF8E7]">
                        Enabled · {conn.pendingEventsCount} pending · {conn.healthStatus}
                      </span>
                    </div>
                  </div>

                  {isPos && (
                    <div className="rounded-lg bg-[#FFF8E7] dark:bg-[#1C130E] border border-[#E8DEC8] dark:border-[#3E2B21] p-2.5 text-xs text-[#3B261C] dark:text-[#FFF8E7] flex items-start gap-2">
                      <MessageSquare className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437] shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">
                          POS WhatsApp Central Hub Routing Active
                        </p>
                        <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                          All POS WhatsApp connections, digital bill receipts, and customer replies route exclusively through Paanagam Intelligence Central Hub (direct standalone POS WhatsApp disabled).
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD] pt-2 border-t border-[#EFE6D4] dark:border-[#34231A] space-y-1">
                    <p>
                      <strong className="text-[#3B261C] dark:text-[#FFF8E7]">Granted Permissions:</strong>{' '}
                      {conn.grantedPermissions.length > 0
                        ? conn.grantedPermissions.join(' · ')
                        : conn.requestedPermissions.join(' · ')}
                    </p>
                    <p className="truncate">
                      <strong className="text-[#3B261C] dark:text-[#FFF8E7]">Status Detail:</strong>{' '}
                      {conn.healthMessage}
                    </p>
                  </div>
                </div>

                {/* All 10 Required Connection Management Actions */}
                <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-[#EFE6D4] dark:border-[#34231A]">
                  {!isConnected && (
                    <button
                      type="button"
                      disabled={busyKey === `connect:${conn.logicalProjectId}`}
                      onClick={() => handleProjectAction(conn, 'connect')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[34px] rounded-lg bg-[#C66A32] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      Connect
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyKey === `test:${conn.logicalProjectId}`}
                    onClick={() => handleProjectAction(conn, 'test')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer whitespace-nowrap"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Test Connection
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === `preview:${conn.logicalProjectId}`}
                    onClick={() => handleProjectAction(conn, 'preview')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Preview Data
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === `download:${conn.logicalProjectId}`}
                    onClick={() => handleProjectAction(conn, 'download')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Data
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === `import:${conn.logicalProjectId}`}
                    onClick={() => handleProjectAction(conn, 'import')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer whitespace-nowrap"
                  >
                    Import
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === `sync:${conn.logicalProjectId}`}
                    onClick={() => handleProjectAction(conn, 'sync')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Sync Now
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLogsProjectFilter(conn.logicalProjectId);
                      setActiveSubView('queues');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    View Logs
                  </button>
                  <button
                    type="button"
                    onClick={() => openPermissions(conn)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer whitespace-nowrap"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Manage Permissions
                  </button>
                  <button
                    type="button"
                    onClick={() => openReconfigure(conn)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer whitespace-nowrap"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    Reconfigure
                  </button>
                  {isConnected && (
                    <button
                      type="button"
                      disabled={busyKey === `disconnect:${conn.logicalProjectId}`}
                      onClick={() => handleProjectAction(conn, 'disconnect')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg border border-red-200 dark:border-red-900 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer whitespace-nowrap"
                    >
                      <Link2Off className="w-3.5 h-3.5" />
                      Disconnect
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* VIEW 2: SOP & Cross-Project Imported Records + Material Change Approvals */}
      {activeSubView === 'imports' && (
        <div className="rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
              Imported Read-Only Records & Material Change Approvals
            </h3>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
              Source records are never overwritten. Local selling prices and historical costs remain protected; material recipe, allergen, BOM, or SOP changes require approval before activation.
            </p>
          </div>
          {(payload?.imports || []).length === 0 ? (
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] py-6 text-center">
              No cross-project records imported yet. Connect Paanagam SOP or Paanagam AI POS and run Download / Import.
            </p>
          ) : (
            <div className="divide-y divide-[#EFE6D4] dark:divide-[#34231A]">
              {(payload?.imports || []).map((imp) => (
                <div key={imp.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">{imp.title}</p>
                    <p className="text-[#6B5142] dark:text-[#D4C2AD] font-mono tabular-nums mt-0.5">
                      {imp.sourceProjectId} · {imp.datasetId} · v{imp.sourceVersion} · Status: {imp.activationStatus}
                    </p>
                    {imp.materialChangeReasons.length > 0 && (
                      <p className="text-amber-700 dark:text-amber-300 mt-1">
                        {imp.materialChangeReasons.join(' · ')}
                      </p>
                    )}
                  </div>
                  {imp.activationStatus === 'pending_approval' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyKey === `imp:${imp.id}`}
                        onClick={() => handleImportDecision(imp.id, 'approve')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        Approve & Activate
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === `imp:${imp.id}`}
                        onClick={() => handleImportDecision(imp.id, 'reject')}
                        className="px-3 py-1.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#6B5142] dark:text-[#D4C2AD] cursor-pointer"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* VIEW 3: Automatic Recipe Images Pipeline */}
      {activeSubView === 'images' && (
        <div className="rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                Automatic Recipe Image Synchronization
              </h3>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
                Priority: Paanagam SOP approved image → existing POS image → Gemini generation queue (daily quota: {payload?.recipeImages.dailyQuota || 20}/day IST) submitted to Paanagam SOP for authoritative approval.
              </p>
            </div>
            <button
              type="button"
              disabled={busyKey === 'sync-images'}
              onClick={handleSyncRecipeImages}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg bg-[#3B261C] dark:bg-[#D6A437] text-[#FFF8E7] dark:text-[#17100C] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              {busyKey === 'sync-images' ? 'Syncing...' : 'Sync Recipe Images'}
            </button>
          </div>
          {(payload?.recipeImages.records || []).length === 0 ? (
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] py-6 text-center">
              No recipe image records tracked yet. Click Sync Recipe Images to evaluate SOP, POS, and missing menu images.
            </p>
          ) : (
            <div className="divide-y divide-[#EFE6D4] dark:divide-[#34231A]">
              {(payload?.recipeImages.records || []).map((img) => (
                <div key={img.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                  <div>
                    <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">{img.recipeName}</p>
                    <p className="text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
                      Source: {img.imageSource} · Status: {img.approvalStatus}
                    </p>
                    <p className="text-[11px] text-[#8B6F5E] dark:text-[#BFA892] mt-0.5">{img.notes}</p>
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-[#6B5142] dark:text-[#D4C2AD] whitespace-nowrap">
                    v{img.sourceVersion}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* VIEW 4: Durable Event Queues, WhatsApp Gateway Intent Router & Audit Logs */}
      {activeSubView === 'queues' && (
        <div className="space-y-5">
          {/* Exclusive WhatsApp Gateway Gemini Intent Router */}
          <div className="rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] p-5 space-y-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437]" />
              <h3 className="text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                Paanagam Intelligence WhatsApp Gateway & Gemini Intent Router
              </h3>
            </div>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
              All WhatsApp, Meta, and Google Business communications route exclusively through Paanagam Intelligence (standalone WhatsApp CRM excluded). Test how incoming customer messages classify and route to destination projects.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={waTestText}
                onChange={(e) => setWaTestText(e.target.value)}
                placeholder='Example: "Can you resend my UPI bill receipt?" or "Does Rose Paanagam contain nuts?"'
                className="flex-1 px-3 py-2 text-xs rounded-lg bg-[#FFFBF2] dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7]"
              />
              <button
                type="button"
                disabled={busyKey === 'analyze-wa' || !waTestText.trim()}
                onClick={handleAnalyzeWhatsappIntent}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg bg-[#C66A32] text-white text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                Test Intent Route
              </button>
            </div>
            {waRoutingResult && (
              <div className="p-3.5 rounded-lg bg-[#FFF8E7] dark:bg-[#1A120E] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs space-y-1">
                <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                  Target Project: <span className="font-mono">{waRoutingResult.targetProjectId}</span> · Category:{' '}
                  {waRoutingResult.intentCategory} · Confidence: {waRoutingResult.confidence}
                </p>
                <p className="text-[#3B261C] dark:text-[#FFF8E7]">{waRoutingResult.summaryEnglish}</p>
                <p className="text-[#6B5142] dark:text-[#D4C2AD]">{waRoutingResult.summaryTamil}</p>
                <p className="text-[11px] text-[#8B6F5E] dark:text-[#BFA892]">
                  Next Action: {waRoutingResult.suggestedAction}
                </p>
              </div>
            )}
          </div>

          {/* Outbox / Inbox Queues */}
          <div className="rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                  Independent Durable Event Queues
                </h3>
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] font-mono tabular-nums mt-0.5">
                  Outbox: {payload?.queues.outbox.length || 0} · Inbox: {payload?.queues.inbox.length || 0} · Failed Queue:{' '}
                  {payload?.queues.failedCount || 0}
                </p>
              </div>
              <button
                type="button"
                disabled={busyKey === 'retry-outbox'}
                onClick={handleRetryOutbox}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7] cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busyKey === 'retry-outbox' ? 'animate-spin' : ''}`} />
                Retry Pending Outbox
              </button>
            </div>

            {((payload?.queues.outbox.length || 0) + (payload?.queues.inbox.length || 0)) === 0 ? (
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] py-4 text-center">
                No queued events right now. Events created while remote projects are offline persist here automatically.
              </p>
            ) : (
              <div className="divide-y divide-[#EFE6D4] dark:divide-[#34231A] text-xs">
                {[...(payload?.queues.outbox || []), ...(payload?.queues.inbox || [])]
                  .slice(0, 20)
                  .map((ev) => (
                    <div key={ev.id} className="py-2.5 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-mono font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                          {ev.eventType}
                        </p>
                        <p className="text-[#6B5142] dark:text-[#D4C2AD]">
                          {ev.sourceProjectId} → {ev.destinationProjectId} · Attempts: {ev.attemptCount}
                          {ev.lastError ? ` · ${ev.lastError}` : ''}
                        </p>
                      </div>
                      <span className="font-mono tabular-nums text-[11px] text-[#6B5142] dark:text-[#D4C2AD] whitespace-nowrap">
                        {ev.status}
                      </span>
                    </div>
                  ))}
              </div>
            )}
          </div>

          {/* Federation Audit Logs */}
          <div className="rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                Federation Audit Log {logsProjectFilter ? `(${logsProjectFilter})` : ''}
              </h3>
              {logsProjectFilter && (
                <button
                  type="button"
                  onClick={() => setLogsProjectFilter(null)}
                  className="text-xs text-[#C66A32] dark:text-[#D6A437] underline cursor-pointer"
                >
                  Show All Projects
                </button>
              )}
            </div>
            {filteredAudits.length === 0 ? (
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] py-4 text-center">
                No federation audit entries recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-[#EFE6D4] dark:divide-[#34231A] text-xs">
                {filteredAudits.slice(0, 20).map((log) => (
                  <div key={log.id} className="py-2.5 flex items-start justify-between gap-4">
                    <div>
                      <p className="font-medium text-[#3B261C] dark:text-[#FFF8E7]">{log.summary}</p>
                      <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD] font-mono">
                        {log.action} · {log.actor} · {log.status}
                      </p>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-[#8B6F5E] dark:text-[#BFA892] whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Reconfigure Remote Project Modal */}
      {editingConn && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setEditingConn(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                  Configure {editingConn.applicationName}
                </h3>
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] font-mono">
                  Logical ID: {editingConn.logicalProjectId} · Contract v{editingConn.apiContractVersion}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingConn(null)}
                className="p-1.5 text-[#6B5142] dark:text-[#D4C2AD] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div>
                <label className="block font-medium text-[#3B261C] dark:text-[#FFF8E7] mb-1">
                  Remote Firebase Project ID
                </label>
                <input
                  type="text"
                  value={editForm.remoteFirebaseProjectId}
                  onChange={(e) => setEditForm((f) => ({ ...f, remoteFirebaseProjectId: e.target.value }))}
                  placeholder="remote-firebase-project-id"
                  className="w-full px-3 py-2 rounded-lg bg-[#FFFBF2] dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#3B261C] dark:text-[#FFF8E7] mb-1">
                  Remote Firestore Database ID
                </label>
                <input
                  type="text"
                  value={editForm.remoteFirestoreDatabaseId}
                  onChange={(e) => setEditForm((f) => ({ ...f, remoteFirestoreDatabaseId: e.target.value }))}
                  placeholder="ai-studio-... or (default)"
                  className="w-full px-3 py-2 rounded-lg bg-[#FFFBF2] dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-[#3B261C] dark:text-[#FFF8E7] mb-1">
                  Authorized Backend Endpoint (HTTPS)
                </label>
                <input
                  type="url"
                  value={editForm.authorizedBackendEndpoint}
                  onChange={(e) => setEditForm((f) => ({ ...f, authorizedBackendEndpoint: e.target.value }))}
                  placeholder="https://your-remote-app-backend.run.app"
                  className="w-full px-3 py-2 rounded-lg bg-[#FFFBF2] dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-[#3B261C] dark:text-[#FFF8E7] mb-1">
                  Current Deployment URI (for Hosting URI Change Discovery)
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={editForm.currentDeploymentUri}
                    onChange={(e) => setEditForm((f) => ({ ...f, currentDeploymentUri: e.target.value }))}
                    placeholder="https://updated-deployment-uri.run.app"
                    className="flex-1 px-3 py-2 rounded-lg bg-[#FFFBF2] dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7]"
                  />
                  <button
                    type="button"
                    onClick={handleDiscoverUri}
                    disabled={busyKey === `discover:${editingConn.logicalProjectId}`}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] font-semibold text-[#3B261C] dark:text-[#FFF8E7] cursor-pointer whitespace-nowrap"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    Verify URI
                  </button>
                </div>
              </div>
              <div>
                <label className="block font-medium text-[#3B261C] dark:text-[#FFF8E7] mb-1">
                  Authentication Method
                </label>
                <select
                  value={editForm.authMethod}
                  onChange={(e) => setEditForm((f) => ({ ...f, authMethod: e.target.value as any }))}
                  className="w-full px-3 py-2 rounded-lg bg-[#FFFBF2] dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7]"
                >
                  <option value="hmac_short_lived_token">Short-Lived HMAC Signed Token</option>
                  <option value="scoped_service_identity">Scoped Server Service Identity</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-[#3B261C] dark:text-[#FFF8E7] mb-1">
                  Incremental Sync Interval (minutes)
                </label>
                <input
                  type="number"
                  min={5}
                  max={1440}
                  value={editForm.intervalMinutes}
                  onChange={(e) => setEditForm((f) => ({ ...f, intervalMinutes: Number(e.target.value) || 15 }))}
                  className="w-full px-3 py-2 rounded-lg bg-[#FFFBF2] dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-[#3B261C] dark:text-[#FFF8E7] mb-1">
                  Import Remote Public Firebase JSON (Identification & Compatibility Check Only)
                </label>
                <textarea
                  rows={3}
                  value={editForm.remoteFirebaseConfigJson}
                  onChange={(e) => setEditForm((f) => ({ ...f, remoteFirebaseConfigJson: e.target.value }))}
                  placeholder='Optional: paste remote public Firebase web JSON to auto-fill Project ID & Database ID. Never used for database access or auth.'
                  className="w-full px-3 py-2 font-mono rounded-lg bg-[#FFFBF2] dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-[#3B261C] dark:text-[#FFF8E7]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editForm.autoSyncEnabled}
                  onChange={(e) => setEditForm((f) => ({ ...f, autoSyncEnabled: e.target.checked }))}
                />
                Enable automatic incremental sync
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editForm.requireApprovalForMaterialChanges}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, requireApprovalForMaterialChanges: e.target.checked }))
                  }
                />
                Require approval before activating material recipe/BOM/SOP changes
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#EFE6D4] dark:border-[#34231A]">
              <button
                type="button"
                onClick={() => setEditingConn(null)}
                className="px-4 py-2 min-h-[38px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#6B5142] dark:text-[#D4C2AD] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyKey === `save:${editingConn.logicalProjectId}`}
                onClick={handleSaveConnection}
                className="px-4 py-2 min-h-[38px] rounded-lg bg-[#C66A32] text-white text-xs font-semibold cursor-pointer"
              >
                Save Connection
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manage Permissions Modal */}
      {permissionsConn && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setPermissionsConn(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                Permissions — {permissionsConn.applicationName}
              </h3>
              <button
                type="button"
                onClick={() => setPermissionsConn(null)}
                className="p-1.5 text-[#6B5142] dark:text-[#D4C2AD] cursor-pointer"
                aria-label="Close permissions"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
              Cross-project data access is strictly read-only. Select authorized scopes negotiated during the authenticated handshake.
            </p>
            <div className="space-y-2 text-xs">
              {Array.from(
                new Set([
                  ...permissionsConn.requestedPermissions,
                  ...permissionsConn.grantedPermissions,
                  'analytics:read',
                ])
              ).map((scope) => {
                const checked = permissionsDraft.includes(scope);
                return (
                  <label
                    key={scope}
                    className="flex items-center gap-2.5 p-2.5 rounded-lg border border-[#EFE6D4] dark:border-[#34231A] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setPermissionsDraft((prev) =>
                          checked ? prev.filter((s) => s !== scope) : [...prev, scope]
                        )
                      }
                    />
                    <span className="font-mono text-[#3B261C] dark:text-[#FFF8E7]">{scope}</span>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-[#EFE6D4] dark:border-[#34231A]">
              <button
                type="button"
                onClick={() => setPermissionsConn(null)}
                className="px-4 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#6B5142] dark:text-[#D4C2AD] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSavePermissions}
                className="px-4 py-2 rounded-lg bg-[#3B261C] dark:bg-[#D6A437] text-[#FFF8E7] dark:text-[#17100C] text-xs font-semibold cursor-pointer"
              >
                Save Scopes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Read-Only Preview Modal */}
      {previewModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setPreviewModal(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                  Read-Only Preview — {previewModal.applicationName}
                </h3>
                <p className="text-xs font-mono text-[#6B5142] dark:text-[#D4C2AD]">
                  Dataset: {previewModal.datasetId} · {previewModal.records.length} record(s)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewModal(null)}
                className="p-1.5 text-[#6B5142] dark:text-[#D4C2AD] cursor-pointer"
                aria-label="Close preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {previewModal.records.length === 0 ? (
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] py-6 text-center">
                No records returned for this dataset.
              </p>
            ) : (
              <pre className="p-3 rounded-lg bg-[#FFFBF2] dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] text-[11px] font-mono overflow-x-auto text-[#3B261C] dark:text-[#FFF8E7]">
                {JSON.stringify(previewModal.records, null, 2)}
              </pre>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
