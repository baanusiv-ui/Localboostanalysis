import React, { useEffect, useState } from 'react';
import { Activity, Camera, Users, Wifi, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api';

interface SmartConnectSummary {
  status: 'connected' | 'stale' | 'disconnected' | 'unavailable';
  outletId: string;
  entriesToday: number | null;
  exitsToday: number | null;
  estimatedLiveOccupancy: number | null;
  peakHour: string | null;
  hourlyFootfall: Array<{ hour: string; entries: number; exits: number }>;
  wifiRegistrations: number | null;
  cameraHealth: {
    decodedFps: number;
    inferenceFps: number;
    activeTracks: number;
    processingError: string | null;
  } | null;
  lastSyncedAt: string | null;
}

export function SmartConnectMetricsWidget() {
  const [data, setData] = useState<SmartConnectSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = async (signal?: AbortSignal) => {
    setLoading(true);
    setError(false);
    try {
      const res = await apiRequest<{ ok: boolean; smartConnect: SmartConnectSummary }>(
        '/api/v1/pbos/smartconnect/summary',
        signal ? { signal } : undefined
      );
      if (!signal?.aborted) setData(res.smartConnect);
    } catch {
      if (!signal?.aborted) { setData(null); setError(true); }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, []);

  return (
    <section className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-[#D49B27]" />
          <h3 className="text-sm font-semibold">SmartConnect Live Footfall &amp; Wi-Fi</h3>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span
            className={`px-2 py-0.5 rounded-full font-medium ${
              data?.status === 'connected'
                ? 'bg-emerald-100 text-emerald-800'
                : data?.status === 'stale'
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-stone-100 text-stone-700'
            }`}
          >
            {loading ? 'Loading...' : data?.status || 'unavailable'}
          </span>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Refresh SmartConnect metrics"
            className="p-1 rounded-lg border border-[#E8DEC8] hover:bg-[#FAF6EE]"
            title="Refresh SmartConnect"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {loading ? (
        <p role="status" className="text-xs text-stone-500">Loading SmartConnect metrics…</p>
      ) : error ? (
        <p role="alert" className="text-xs text-red-700 dark:text-red-300">Unable to reach SmartConnect summary endpoint. Please retry.</p>
      ) : !data || data.status === 'unavailable' ? (
        <p className="text-xs text-stone-500">
          SmartConnect has not synced aggregated metrics for this outlet yet. Connect the local Windows agent under Settings &amp; Connections.
        </p>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
            <div className="p-2.5 rounded-lg bg-[#FAF6EE] dark:bg-[#2B1D16]">
              <span className="text-stone-500 block">Today&apos;s Visits (IN)</span>
              <strong className="text-base">{data.entriesToday ?? '—'}</strong>
            </div>
            <div className="p-2.5 rounded-lg bg-[#FAF6EE] dark:bg-[#2B1D16]">
              <span className="text-stone-500 block">Exits (OUT)</span>
              <strong className="text-base">{data.exitsToday ?? '—'}</strong>
            </div>
            <div className="p-2.5 rounded-lg bg-[#FAF6EE] dark:bg-[#2B1D16]">
              <span className="text-stone-500 block">Live Occupancy</span>
              <strong className="text-base">{data.estimatedLiveOccupancy ?? '—'}</strong>
            </div>
            <div className="p-2.5 rounded-lg bg-[#FAF6EE] dark:bg-[#2B1D16]">
              <span className="text-stone-500 block flex items-center gap-1">
                <Wifi className="w-3 h-3" /> Wi-Fi Contacts
              </span>
              <strong className="text-base">{data.wifiRegistrations ?? '—'}</strong>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500">
            <span className="flex items-center gap-1">
              <Camera className="w-3.5 h-3.5" />
              Camera AI:{' '}
              {data.cameraHealth
                ? `${data.cameraHealth.decodedFps} fps / ${data.cameraHealth.inferenceFps} AI fps (${data.cameraHealth.activeTracks} active tracks)`
                : 'No telemetry'}
            </span>
            <span className="flex items-center gap-1">
              <Activity className="w-3.5 h-3.5" />
              Peak: {data.peakHour || '—'} • Last sync:{' '}
              {data.lastSyncedAt ? new Date(data.lastSyncedAt).toLocaleTimeString() : 'Never'}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
