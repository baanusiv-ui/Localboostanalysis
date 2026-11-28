const ASSET_CACHE_NAME = 'paanagam-falooda-assets-v1';
const RECIPE_CACHE_KEY = 'paanagam_falooda_approved_recipes_v1';
const OFFLINE_QUEUE_KEY = 'paanagam_falooda_offline_queue_v1';
const DEVICE_ID_KEY = 'paanagam_falooda_device_id_v1';

export interface OfflineFaloodaOrderPayload {
  idempotencyKey: string;
  restaurantId: number;
  outletId: string;
  serviceMode: 'dine_in' | 'takeaway';
  paymentMethod: 'cash' | 'upi' | 'card';
  customerName: string;
  customerPhone: string;
  cashierName: string;
  offlineCreatedAt: string;
  deviceId: string;
  estimatedTotal: number;
  items: Array<{
    sku: string;
    name: string;
    quantity: number;
    addonCodes: string[];
    includeOptionalSugar: boolean;
  }>;
}

export function getOrCreateFaloodaDeviceId(): string {
  if (typeof window === 'undefined') return 'server';
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const next = `POS-${Math.random().toString(36).slice(2, 8).toUpperCase()}-${Date.now().toString(36)}`;
    window.localStorage.setItem(DEVICE_ID_KEY, next);
    return next;
  } catch {
    return 'POS-LOCAL';
  }
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `FAL-${crypto.randomUUID()}`;
  }
  return `FAL-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Pre-cache all 12 Falooda WebP product images & reference poster in Browser Cache API for offline POS use */
export async function cacheFaloodaImagesOffline(imagePaths: string[]): Promise<number> {
  if (typeof window === 'undefined' || !('caches' in window)) return 0;
  try {
    const cache = await window.caches.open(ASSET_CACHE_NAME);
    let cachedCount = 0;
    await Promise.all(
      imagePaths.map(async (url) => {
        try {
          const cleanUrl = url.split('?')[0];
          const existing = await cache.match(cleanUrl);
          if (!existing) {
            const resp = await fetch(url, { cache: 'reload' });
            if (resp.ok) {
              await cache.put(cleanUrl, resp.clone());
              cachedCount += 1;
            }
          } else {
            cachedCount += 1;
          }
        } catch {
          // Ignore individual offline fetch failure
        }
      })
    );
    return cachedCount;
  } catch {
    return 0;
  }
}

/** Save approved recipes & catalog snapshot locally for offline kitchen SOP & billing continuity */
export function saveApprovedFaloodaSnapshot(restaurantId: number, snapshot: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${RECIPE_CACHE_KEY}_${restaurantId}`,
      JSON.stringify({ cachedAt: new Date().toISOString(), snapshot })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadApprovedFaloodaSnapshot<T>(restaurantId: number): {
  cachedAt: string;
  snapshot: T;
} | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${RECIPE_CACHE_KEY}_${restaurantId}`);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function readOfflineFaloodaQueue(restaurantId: number): OfflineFaloodaOrderPayload[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((o: any) => Number(o?.restaurantId) === restaurantId);
  } catch {
    return [];
  }
}

export function enqueueOfflineFaloodaOrder(order: OfflineFaloodaOrderPayload): OfflineFaloodaOrderPayload[] {
  if (typeof window === 'undefined') return [order];
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
    const all: OfflineFaloodaOrderPayload[] = raw ? JSON.parse(raw) : [];
    if (!all.some((x) => x.idempotencyKey === order.idempotencyKey)) {
      all.push(order);
    }
    window.localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(all));
    return all.filter((o) => o.restaurantId === order.restaurantId);
  } catch {
    return [order];
  }
}

export function removeSyncedOfflineFaloodaOrders(idempotencyKeys: string[]): void {
  if (typeof window === 'undefined' || idempotencyKeys.length === 0) return;
  try {
    const removeSet = new Set(idempotencyKeys);
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
    const all: OfflineFaloodaOrderPayload[] = raw ? JSON.parse(raw) : [];
    const remaining = all.filter((o) => !removeSet.has(o.idempotencyKey));
    window.localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
  } catch {
    // Ignore storage error
  }
}
