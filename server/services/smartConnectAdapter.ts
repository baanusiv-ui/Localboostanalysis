export interface SmartConnectAggregatedMetrics {
  status: 'connected' | 'stale' | 'disconnected' | 'unavailable';
  outletId: string;
  entriesToday: number | null;
  estimatedLiveOccupancy: number | null;
  wifiRegistrations: number | null;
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

export async function fetchSmartConnectMetrics(
  config: SmartConnectClientConfig
): Promise<SmartConnectAggregatedMetrics> {
  if (!config.baseUrl || !config.deviceId || !config.deviceSecret) {
    return {
      status: 'unavailable',
      outletId: config.outletId,
      entriesToday: null,
      estimatedLiveOccupancy: null,
      wifiRegistrations: null,
      lastSyncedAt: null,
    };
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
    if (!res.ok) {
      return {
        status: 'disconnected',
        outletId: config.outletId,
        entriesToday: null,
        estimatedLiveOccupancy: null,
        wifiRegistrations: null,
        lastSyncedAt: null,
      };
    }

    const data = (await res.json()) as {
      outletId?: string;
      footfall?: { entriesToday?: number; estimatedLiveOccupancy?: number };
      wifi?: { totalCustomers?: number };
      generatedAt?: string;
    };

    // Enforce tenant/outlet isolation
    if (data.outletId && data.outletId !== config.outletId) {
      return {
        status: 'disconnected',
        outletId: config.outletId,
        entriesToday: null,
        estimatedLiveOccupancy: null,
        wifiRegistrations: null,
        lastSyncedAt: null,
      };
    }

    // Never substitute current timestamp for missing synchronization evidence
    const lastSyncedAt = typeof data.generatedAt === 'string' ? data.generatedAt : null;
    const maxStaleMs = config.maxStaleMs ?? 300_000;
    const isStale =
      !lastSyncedAt || Date.now() - new Date(lastSyncedAt).getTime() > maxStaleMs;

    return {
      status: isStale ? 'stale' : 'connected',
      outletId: config.outletId,
      entriesToday: typeof data.footfall?.entriesToday === 'number' ? data.footfall.entriesToday : null,
      estimatedLiveOccupancy:
        typeof data.footfall?.estimatedLiveOccupancy === 'number'
          ? data.footfall.estimatedLiveOccupancy
          : null,
      wifiRegistrations:
        typeof data.wifi?.totalCustomers === 'number' ? data.wifi.totalCustomers : null,
      lastSyncedAt,
    };
  } catch {
    return {
      status: 'disconnected',
      outletId: config.outletId,
      entriesToday: null,
      estimatedLiveOccupancy: null,
      wifiRegistrations: null,
      lastSyncedAt: null,
    };
  }
}
