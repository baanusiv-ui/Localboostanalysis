export interface SmartConnectAggregatedMetrics {
  status: 'connected' | 'stale' | 'disconnected' | 'unavailable';
  outletId: string;
  entriesToday: number | null;
  estimatedLiveOccupancy: number | null;
  wifiRegistrations: number | null;
  lastSyncedAt: string | null;
}

export async function fetchSmartConnectMetrics(
  baseUrl: string | undefined,
  outletId: string
): Promise<SmartConnectAggregatedMetrics> {
  if (!baseUrl) {
    return {
      status: 'unavailable',
      outletId,
      entriesToday: null,
      estimatedLiveOccupancy: null,
      wifiRegistrations: null,
      lastSyncedAt: null,
    };
  }

  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/api/v1/smart-wifi/pbos/sync-payload`, {
      signal: controller.signal,
    });
    clearTimeout(t);
    if (!res.ok) {
      return {
        status: 'disconnected',
        outletId,
        entriesToday: null,
        estimatedLiveOccupancy: null,
        wifiRegistrations: null,
        lastSyncedAt: null,
      };
    }
    const data = (await res.json()) as {
      footfall?: { entriesToday?: number; estimatedLiveOccupancy?: number };
      wifi?: { totalCustomers?: number };
      generatedAt?: string;
    };
    return {
      status: 'connected',
      outletId,
      entriesToday: data.footfall?.entriesToday ?? null,
      estimatedLiveOccupancy: data.footfall?.estimatedLiveOccupancy ?? null,
      wifiRegistrations: data.wifi?.totalCustomers ?? null,
      lastSyncedAt: data.generatedAt ?? new Date().toISOString(),
    };
  } catch {
    return {
      status: 'disconnected',
      outletId,
      entriesToday: null,
      estimatedLiveOccupancy: null,
      wifiRegistrations: null,
      lastSyncedAt: null,
    };
  }
}
