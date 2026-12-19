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
    if (this.queue.has(idempotencyKey)) return false;
    this.queue.set(idempotencyKey, { idempotencyKey, tenantId, payload, synced: false });
    return true;
  }

  listPending(tenantId: string) {
    return Array.from(this.queue.values()).filter((e) => e.tenantId === tenantId && !e.synced);
  }

  markSynced(idempotencyKey: string): void {
    const entry = this.queue.get(idempotencyKey);
    if (entry) entry.synced = true;
  }
}

export async function fetchSmartConnectMetrics(
  config: SmartConnectClientConfig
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

  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(`${config.baseUrl.replace(/\/$/, '')}/api/v1/smart-wifi/pbos/sync-payload`, {
      headers: {
        Authorization: `Bearer ${config.deviceSecret}`,
        'x-pbos-device-id': config.deviceId,
        'x-pbos-tenant-id': config.tenantId,
      },
      signal: controller.signal,
    });
    clearTimeout(t);
    if (!res.ok) return unavailable('disconnected');

    const data = (await res.json()) as {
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
    if (data.outletId && data.outletId !== config.outletId) {
      return unavailable('disconnected');
    }

    // Never substitute current timestamp for missing synchronization evidence
    const lastSyncedAt = typeof data.generatedAt === 'string' ? data.generatedAt : null;
    const maxStaleMs = config.maxStaleMs ?? 300_000;
    const isStale = !lastSyncedAt || Date.now() - new Date(lastSyncedAt).getTime() > maxStaleMs;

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
  }
}
