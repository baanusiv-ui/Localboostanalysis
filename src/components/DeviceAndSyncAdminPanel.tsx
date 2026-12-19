import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Laptop,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Trash2,
  Wifi,
} from 'lucide-react';
import {
  apiRequest,
  type RegisteredDeviceRecord,
  type StandalonePlatform,
  type SyncConflictRecord,
  type SyncStatusSummaryResponse,
} from '../lib/api';
import { ResponsiveTableContainer } from './ResponsiveTableContainer';
import { PrinterConfigurationPanel } from './pos/PrinterConfigurationPanel';
import { SmartConnectMetricsWidget } from './SmartConnectMetricsWidget';

export function DeviceAndSyncAdminPanel({
  restaurantId,
  outletId = 'valayapatty-main',
  userRole,
  onUpdated,
}: {
  restaurantId: number;
  outletId?: string;
  userRole: 'owner' | 'manager' | 'operator';
  onUpdated?: () => Promise<void>;
}) {
  const [summary, setSummary] = useState<SyncStatusSummaryResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [newPlatform, setNewPlatform] = useState<StandalonePlatform>('android');
  const [newDeviceName, setNewDeviceName] = useState<string>('');
  const [latestIssuedToken, setLatestIssuedToken] = useState<{
    deviceId: string;
    token: string;
    platform: StandalonePlatform;
  } | null>(null);

  const canManage = userRole === 'owner' || userRole === 'manager';

  const loadStatus = async () => {
    setLoading(true);
    try {
      const data = await apiRequest<SyncStatusSummaryResponse>(
        `/api/v1/restaurants/${restaurantId}/sync/status`
      );
      setSummary(data);
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Failed to load standalone device & sync status.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, [restaurantId]);

  const handleRegisterDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const defaultName =
        newPlatform === 'android'
          ? 'Chennai Branch Android Tablet (Room + SQLCipher)'
          : 'Back-Office Windows 11 PC (SQLite + DPAPI)';
      const res = await apiRequest<{
        device: RegisteredDeviceRecord;
        deviceToken: string;
      }>(`/api/v1/restaurants/${restaurantId}/devices/register`, {
        method: 'POST',
        body: JSON.stringify({
          platform: newPlatform,
          deviceName: newDeviceName.trim() || defaultName,
          osVersion: newPlatform === 'android' ? 'Android 14 (API 34)' : 'Windows 11 Pro 23H2',
          appVersion: '2.4.0-standalone',
        }),
      });
      setLatestIssuedToken({
        deviceId: res.device.deviceId,
        token: res.deviceToken,
        platform: res.device.platform,
      });
      setNewDeviceName('');
      await loadStatus();
      if (onUpdated) await onUpdated();
      setFeedback({
        type: 'ok',
        text: `Registered ${res.device.platform.toUpperCase()} device '${res.device.deviceName}' (${res.device.deviceId}).`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Device registration failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/devices/${deviceId}/revoke`, {
        method: 'POST',
        body: JSON.stringify({
          reason: 'Revoked from Governance & Device Management Console',
        }),
      });
      await loadStatus();
      if (onUpdated) await onUpdated();
      setFeedback({
        type: 'ok',
        text: `Device '${deviceId}' revoked. All future background sync requests from this device are blocked (403 DEVICE_REVOKED).`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Failed to revoke device.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleResolveConflict = async (
    conflict: SyncConflictRecord,
    resolution: 'ACCEPT_SERVER' | 'APPLY_CLIENT_OVERRIDE'
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/sync/conflicts/${conflict.id}/resolve`,
        {
          method: 'POST',
          body: JSON.stringify({
            resolution,
            notes: `Resolved via ${resolution} in Device & Sync Console`,
          }),
        }
      );
      await loadStatus();
      if (onUpdated) await onUpdated();
      setFeedback({
        type: 'ok',
        text: `Conflict #${conflict.id} on ${conflict.entityType}#${conflict.entityId} resolved (${resolution}).`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Failed to resolve conflict.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PrinterConfigurationPanel outletId={outletId} canManage={canManage} />

      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Wifi className="w-4 h-4 text-blue-700" />
            <h2 className="text-sm font-semibold text-slate-900">
              Standalone Android &amp; Windows PC Synchronisation &amp; Device Registry
            </h2>
          </div>
          <p className="text-xs text-slate-600 mt-1">
            Manages offline-first Android (Room + SQLCipher) and Windows PC (Microsoft.Data.Sqlite + DPAPI) standalone workstations, monotonic sync cursors, and server-authoritative conflict resolution.
          </p>
        </div>

        <button
          type="button"
          onClick={loadStatus}
          disabled={loading || busy}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Sync Telemetry</span>
        </button>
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

      {latestIssuedToken && (
        <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-md space-y-1.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-blue-950">
              Standalone Device Registration Token Issued ({latestIssuedToken.platform.toUpperCase()})
            </span>
            <button
              type="button"
              onClick={() => setLatestIssuedToken(null)}
              className="text-[11px] text-blue-700 hover:underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <p className="text-blue-900">
            Device ID: <span className="font-mono font-semibold">{latestIssuedToken.deviceId}</span>
          </p>
          <p className="text-blue-900 break-all">
            Device Token (bound to RBAC &amp; stored in Android Keystore / Windows DPAPI):{' '}
            <span className="font-mono font-semibold bg-white px-1.5 py-0.5 rounded border border-blue-200">
              {latestIssuedToken.token}
            </span>
          </p>
        </div>
      )}

      {/* KPI Strip */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <p className="text-[11px] text-slate-500">Central Sync Cursor</p>
            <p className="text-lg font-mono font-semibold text-slate-900 mt-0.5">
              seq #{summary.currentSeq}
            </p>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <p className="text-[11px] text-slate-500">Active Standalone Devices</p>
            <p className="text-lg font-mono font-semibold text-emerald-700 mt-0.5">
              {summary.activeDevicesCount}
            </p>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <p className="text-[11px] text-slate-500">Synced Business Records</p>
            <p className="text-lg font-mono font-semibold text-slate-900 mt-0.5">
              {summary.totalEntitiesTracked}
            </p>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <p className="text-[11px] text-slate-500">Changelog Deltas</p>
            <p className="text-lg font-mono font-semibold text-slate-900 mt-0.5">
              {summary.totalChangelogEntries}
            </p>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <p className="text-[11px] text-slate-500">Unresolved Conflicts</p>
            <p
              className={`text-lg font-mono font-semibold mt-0.5 ${
                summary.unresolvedConflictsCount > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {summary.unresolvedConflictsCount}
            </p>
          </div>
        </div>
      )}

      {/* Register Standalone Device Form */}
      <form
        onSubmit={handleRegisterDevice}
        className="p-3.5 bg-slate-50 border border-slate-200 rounded-md flex flex-col sm:flex-row sm:items-end gap-3"
      >
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            Standalone Platform
          </label>
          <select
            value={newPlatform}
            onChange={(e) => setNewPlatform(e.target.value as StandalonePlatform)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
          >
            <option value="android">Android APK/AAB (Room + SQLCipher)</option>
            <option value="windows">Windows PC EXE/MSIX (SQLite + DPAPI)</option>
          </select>
        </div>

        <div className="flex-1">
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            Workstation / Device Label
          </label>
          <input
            type="text"
            placeholder={
              newPlatform === 'android'
                ? 'e.g., Floor Manager Android Tablet'
                : 'e.g., Back-Office Windows 11 Desktop'
            }
            value={newDeviceName}
            onChange={(e) => setNewDeviceName(e.target.value)}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
          />
        </div>

        <button
          type="submit"
          disabled={busy}
          className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
        >
          Provision Standalone Device
        </button>
      </form>

      {/* Registered Devices Table */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-slate-800">
          Registered Standalone Devices ({summary?.devices.length || 0})
        </h3>
        {!summary || summary.devices.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">
            No standalone Android or Windows PC devices registered yet. Provision a device above or sign in from the native app.
          </p>
        ) : (
          <ResponsiveTableContainer className="border border-slate-200 rounded-md">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="py-2 px-3">Device &amp; Platform</th>
                  <th className="py-2 px-3">Local Storage Engine</th>
                  <th className="py-2 px-3">RBAC &amp; Token</th>
                  <th className="py-2 px-3">Last Sync Cursor</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.devices.map((dev) => (
                  <tr key={dev.deviceId} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2">
                        {dev.platform === 'android' ? (
                          <Smartphone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        ) : (
                          <Laptop className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                        )}
                        <div>
                          <p className="font-semibold text-slate-900">{dev.deviceName}</p>
                          <p className="text-[11px] text-slate-500 font-mono">
                            {dev.deviceId} · {dev.osVersion}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700">
                      {dev.localDbEngine === 'room_sqlcipher'
                        ? 'Room + SQLCipher (AES-256)'
                        : 'Microsoft.Data.Sqlite + DPAPI'}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="capitalize font-medium text-slate-800">{dev.role}</span>
                      <p className="text-[11px] font-mono text-slate-500">
                        {dev.deviceTokenPreview}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700">
                      <p>seq #{dev.lastSyncSeq}</p>
                      <p className="text-[11px] text-slate-500">
                        {dev.lastSyncAt ? new Date(dev.lastSyncAt).toLocaleString() : 'Never'}
                      </p>
                    </td>
                    <td className="py-2.5 px-3">
                      {dev.status === 'active' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Active</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-red-800 bg-red-50 border border-red-200 rounded">
                          <ShieldAlert className="w-3 h-3" />
                          <span>Revoked</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {canManage && dev.status === 'active' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRevokeDevice(dev.deviceId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Revoke</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTableContainer>
        )}
      </div>

      {/* Conflict Resolution Inspector */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
          <span>
            Server-Authoritative Sync Conflict Log ({summary?.conflicts.length || 0})
          </span>
        </h3>
        {!summary || summary.conflicts.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">
            Zero sync conflicts detected. Concurrent offline edits with disjoint fields merge automatically; overlapping field collisions preserve the canonical server record and log here for owner inspection.
          </p>
        ) : (
          <div className="space-y-2.5">
            {summary.conflicts.map((conf) => (
              <div
                key={conf.id}
                className="p-3.5 border border-amber-200 bg-amber-50/50 rounded-md space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-slate-900">
                      Conflict #{conf.id}: {conf.entityType} #{conf.entityId}
                    </span>
                    <span className="ml-2 font-mono text-[11px] text-slate-600">
                      Device: {conf.deviceId} ({conf.platform}) · Client base v{conf.baseVersion} vs Server v{conf.serverVersion}
                    </span>
                  </div>
                  <span className="px-2 py-0.5 text-[11px] font-mono font-medium rounded border bg-white text-slate-800 border-slate-200">
                    {conf.status}
                  </span>
                </div>

                <p className="text-[11px] text-slate-700">
                  Conflicting fields:{' '}
                  <span className="font-mono font-semibold">
                    {conf.conflictingFields.join(', ') || 'payload'}
                  </span>
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono">
                  <div className="p-2 bg-white border border-slate-200 rounded">
                    <p className="font-sans font-semibold text-slate-700 mb-1">
                      Preserved Server Record (v{conf.serverVersion})
                    </p>
                    <pre className="overflow-x-auto whitespace-pre-wrap text-slate-600">
                      {JSON.stringify(conf.serverPayload, null, 2)}
                    </pre>
                  </div>
                  <div className="p-2 bg-white border border-slate-200 rounded">
                    <p className="font-sans font-semibold text-slate-700 mb-1">
                      Offline Client Attempt (base v{conf.baseVersion})
                    </p>
                    <pre className="overflow-x-auto whitespace-pre-wrap text-slate-600">
                      {JSON.stringify(conf.clientPayload, null, 2)}
                    </pre>
                  </div>
                </div>

                {canManage && conf.status === 'unresolved' && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleResolveConflict(conf, 'ACCEPT_SERVER')}
                      className="px-3 py-1 text-xs font-medium text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded cursor-pointer"
                    >
                      Keep Server Record
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleResolveConflict(conf, 'APPLY_CLIENT_OVERRIDE')}
                      className="px-3 py-1 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer"
                    >
                      Apply Client Override &amp; Broadcast Delta
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      <SmartConnectMetricsWidget />
    </div>
    </div>
  );
}
