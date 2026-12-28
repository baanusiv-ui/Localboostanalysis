export interface SmartConnectAggregatedMetrics {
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

export interface SmartConnectClientConfig {
  baseUrl?: string;
  outletId: string;
  tenantId: string;
  deviceId?: string;
  deviceSecret?: string;
  maxStaleMs?: number;
}

export class SmartConnectOfflineSyncQueue {
  private queue = new Map<string, { idempotencyKey: string; tenantId: string; payload: SmartConnectAggregatedMetrics; synced: boolean }>();

  enqueue(idempotencyKey: string, tenantId: string, payload: SmartConnectAggregatedMetrics): boolean {
    if (!tenantId || !payload.outletId || !idempotencyKey) return false;
    const key = JSON.stringify([tenantId, payload.outletId, idempotencyKey]);
    if (this.queue.has(key)) return false;
    this.queue.set(key, { idempotencyKey, tenantId, payload: structuredClone(payload), synced: false });
    return true;
  }

  listPending(tenantId: string, outletId: string) {
    return Array.from(this.queue.values()).filter((e) => e.tenantId === tenantId && e.payload.outletId === outletId && !e.synced).map(e=>structuredClone(e));
  }

  markSynced(idempotencyKey: string, tenantId: string, outletId: string): void {
    const entry = this.queue.get(JSON.stringify([tenantId, outletId, idempotencyKey]));
    if (entry) entry.synced = true;
  }
}

// A missing, malformed or implausibly future publication time is never fresh.
export const normalizeSyncTime = (value: unknown, now = Date.now()): string | null => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && timestamp <= now + 60_000
    ? new Date(timestamp).toISOString() : null;
};
export const isSyncStale = (value: unknown, maxStaleMs = 300_000, now = Date.now()): boolean => {
  const timestamp = normalizeSyncTime(value, now);
  return timestamp === null || now - Date.parse(timestamp) > maxStaleMs;
};

const snapshotStore = new Map<string, SmartConnectAggregatedMetrics>();
const seenSyncKeys = new Set<string>();

export function ingestSmartConnectSync(
  orgId: number | string,
  outletId: string,
  payload: Partial<SmartConnectAggregatedMetrics> & { idempotencyKey?: string; generatedAt?: string },
  idempotencyKey?: string
): { accepted: boolean; duplicate: boolean; snapshot: SmartConnectAggregatedMetrics } {
  const key = idempotencyKey || payload.idempotencyKey;
  const scopedId = JSON.stringify([String(orgId), outletId]);

  if (payload.outletId && payload.outletId !== outletId) {
    throw new Error('Forbidden: cross-tenant/outlet payload rejected');
  }

  if (key && seenSyncKeys.has(JSON.stringify([scopedId,key]))) {
    const existing = snapshotStore.get(scopedId);
    if (existing) {
      return { accepted: true, duplicate: true, snapshot: structuredClone(existing) };
    }
  }

  const lastSyncedAt = normalizeSyncTime(payload.generatedAt ?? payload.lastSyncedAt);
  const snapshot: SmartConnectAggregatedMetrics = {
    status: isSyncStale(lastSyncedAt) ? 'stale' : 'connected',
    outletId,
    entriesToday: typeof payload.entriesToday === 'number' ? payload.entriesToday : null,
    exitsToday: typeof payload.exitsToday === 'number' ? payload.exitsToday : null,
    estimatedLiveOccupancy:
      typeof payload.estimatedLiveOccupancy === 'number' ? payload.estimatedLiveOccupancy : null,
    peakHour: payload.peakHour ?? null,
    hourlyFootfall: Array.isArray(payload.hourlyFootfall) ? payload.hourlyFootfall : [],
    wifiRegistrations: typeof payload.wifiRegistrations === 'number' ? payload.wifiRegistrations : null,
    cameraHealth: payload.cameraHealth ?? null,
    lastSyncedAt,
  };

  snapshotStore.set(scopedId, structuredClone(snapshot));
  if (key) seenSyncKeys.add(JSON.stringify([scopedId,key]));
  return { accepted: true, duplicate: false, snapshot };
}

export function getLatestSmartConnectSnapshot(
  orgId: number | string,
  outletId: string,
  maxStaleMs = 300_000
): SmartConnectAggregatedMetrics {
  const snapshot = snapshotStore.get(JSON.stringify([String(orgId), outletId]));
  if (!snapshot) {
    return {
      status: 'unavailable',
      outletId,
      entriesToday: null,
      exitsToday: null,
      estimatedLiveOccupancy: null,
      peakHour: null,
      hourlyFootfall: [],
      wifiRegistrations: null,
      cameraHealth: null,
      lastSyncedAt: null,
    };
  }
  const isStale = isSyncStale(snapshot.lastSyncedAt, maxStaleMs);
  return {
    ...structuredClone(snapshot),
    status: isStale ? 'stale' : 'connected',
  };
}

export async function fetchSmartConnectMetrics(
  config: SmartConnectClientConfig, request: typeof fetch = fetch
): Promise<SmartConnectAggregatedMetrics> {
  const unavailable = (status: SmartConnectAggregatedMetrics['status']): SmartConnectAggregatedMetrics => ({
    status,
    outletId: config.outletId,
    entriesToday: null,
    exitsToday: null,
    estimatedLiveOccupancy: null,
    peakHour: null,
    hourlyFootfall: [],
    wifiRegistrations: null,
    cameraHealth: null,
    lastSyncedAt: null,
  });

  if (!config.baseUrl || !config.deviceId || !config.deviceSecret) {
    return unavailable('unavailable');
  }

  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 3000);
  try {
    const endpoint = new URL(config.baseUrl);
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) return unavailable('disconnected');
    const res = await request(`${config.baseUrl.replace(/\/$/, '')}/api/v1/smart-wifi/pbos/sync-payload`, {
      headers: {
        Authorization: `Bearer ${config.deviceSecret}`,
        'x-pbos-device-id': config.deviceId,
        'x-pbos-tenant-id': config.tenantId,
      },
      signal: controller.signal, redirect:'error', credentials:'omit',cache:'no-store',
    });
    if (!res.ok) return unavailable('disconnected');

    if(!res.body)return unavailable('disconnected');
    const reader=res.body.getReader();
    let bytes=0,raw='';
    const decoder=new TextDecoder('utf-8',{fatal:true});
    for(;;){
      const chunk=await reader.read();
      if(chunk.done)break;
      bytes+=chunk.value.length;
      if(bytes>65536){await reader.cancel();return unavailable('disconnected');}
      raw+=decoder.decode(chunk.value,{stream:true});
    }
    const data = JSON.parse(raw+decoder.decode()) as {
      tenantId?: string;
      deviceId?: string;
      outletId?: string;
      footfall?: {
        entriesToday?: number;
        exitsToday?: number;
        estimatedLiveOccupancy?: number;
        peakHour?: string | null;
        hourlyFootfall?: Array<{ hour: string; entries: number; exits: number }>;
        diagnostics?: {
          decodedFps: number;
          inferenceFps: number;
          activeTracks: number;
          processingError: string | null;
        };
      };
      wifi?: { totalCustomers?: number };
      generatedAt?: string;
    };

    // Enforce tenant/outlet isolation
    if (data.outletId !== config.outletId ||
        (data.tenantId!==undefined && data.tenantId!==config.tenantId) ||
        (data.deviceId!==undefined && data.deviceId!==config.deviceId)) {
      return unavailable('disconnected');
    }

    // Never substitute current timestamp for missing synchronization evidence
    const lastSyncedAt = normalizeSyncTime(data.generatedAt);
    const maxStaleMs = config.maxStaleMs ?? 300_000;
    const isStale = isSyncStale(lastSyncedAt, maxStaleMs);

    return {
      status: isStale ? 'stale' : 'connected',
      outletId: config.outletId,
      entriesToday: typeof data.footfall?.entriesToday === 'number' ? data.footfall.entriesToday : null,
      exitsToday: typeof data.footfall?.exitsToday === 'number' ? data.footfall.exitsToday : null,
      estimatedLiveOccupancy:
        typeof data.footfall?.estimatedLiveOccupancy === 'number'
          ? data.footfall.estimatedLiveOccupancy
          : null,
      peakHour: data.footfall?.peakHour ?? null,
      hourlyFootfall: Array.isArray(data.footfall?.hourlyFootfall) ? data.footfall.hourlyFootfall : [],
      wifiRegistrations:
        typeof data.wifi?.totalCustomers === 'number' ? data.wifi.totalCustomers : null,
      cameraHealth: data.footfall?.diagnostics
        ? {
            decodedFps: data.footfall.diagnostics.decodedFps,
            inferenceFps: data.footfall.diagnostics.inferenceFps,
            activeTracks: data.footfall.diagnostics.activeTracks,
            processingError: data.footfall.diagnostics.processingError,
          }
        : null,
      lastSyncedAt,
    };
  } catch {
    return unavailable('disconnected');
  } finally {
    clearTimeout(t);
  }
}
