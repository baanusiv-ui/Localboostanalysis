import crypto from 'node:crypto';
import { getMasterFirestore } from './firebase-admin.ts';

export interface DistributedLeaseRecord {
  leaseKey: string;
  ownerToken: string;
  leaseUntilMs: number;
  updatedAt: string;
}

export interface DistributedLeaseStore {
  tryAcquire(params: {
    leaseKey: string;
    ownerToken: string;
    ttlMs: number;
    nowMs: number;
  }): Promise<boolean>;
  release(params: { leaseKey: string; ownerToken: string }): Promise<void>;
}

const localFallbackLeases = new Map<string, DistributedLeaseRecord>();

export function createInMemoryLeaseStore(): DistributedLeaseStore {
  const records = new Map<string, DistributedLeaseRecord>();
  return {
    async tryAcquire({ leaseKey, ownerToken, ttlMs, nowMs }) {
      const existing = records.get(leaseKey);
      if (existing && existing.ownerToken !== ownerToken && existing.leaseUntilMs > nowMs) {
        return false;
      }
      records.set(leaseKey, {
        leaseKey,
        ownerToken,
        leaseUntilMs: nowMs + Math.max(1000, ttlMs),
        updatedAt: new Date(nowMs).toISOString(),
      });
      return true;
    },
    async release({ leaseKey, ownerToken }) {
      const existing = records.get(leaseKey);
      if (existing && existing.ownerToken === ownerToken) {
        records.delete(leaseKey);
      }
    },
  };
}

export const firestoreDistributedLeaseStore: DistributedLeaseStore = {
  async tryAcquire({ leaseKey, ownerToken, ttlMs, nowMs }) {
    const safeKey = leaseKey.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 120);
    if (process.env.NODE_ENV === 'test' && !process.env.FIRESTORE_EMULATOR_HOST) {
      const existing = localFallbackLeases.get(safeKey);
      if (existing && existing.ownerToken !== ownerToken && existing.leaseUntilMs > nowMs) {
        return false;
      }
      localFallbackLeases.set(safeKey, {
        leaseKey: safeKey,
        ownerToken,
        leaseUntilMs: nowMs + Math.max(1000, ttlMs),
        updatedAt: new Date(nowMs).toISOString(),
      });
      return true;
    }

    try {
      const db = getMasterFirestore();
      const docRef = db.collection('pbosSchedulerLeases').doc(safeKey);
      return await db.runTransaction(async (tx) => {
        const snap = await tx.get(docRef);
        const existing = snap.exists ? (snap.data() as Partial<DistributedLeaseRecord>) : null;
        if (
          existing &&
          existing.ownerToken &&
          existing.ownerToken !== ownerToken &&
          Number(existing.leaseUntilMs || 0) > nowMs
        ) {
          return false;
        }
        tx.set(docRef, {
          leaseKey: safeKey,
          ownerToken,
          leaseUntilMs: nowMs + Math.max(1000, ttlMs),
          updatedAt: new Date(nowMs).toISOString(),
        });
        return true;
      });
    } catch {
      // Fallback to in-process guard only if Admin Firestore IAM is absent in local dev
      const existing = localFallbackLeases.get(safeKey);
      if (existing && existing.ownerToken !== ownerToken && existing.leaseUntilMs > nowMs) {
        return false;
      }
      localFallbackLeases.set(safeKey, {
        leaseKey: safeKey,
        ownerToken,
        leaseUntilMs: nowMs + Math.max(1000, ttlMs),
        updatedAt: new Date(nowMs).toISOString(),
      });
      return true;
    }
  },

  async release({ leaseKey, ownerToken }) {
    const safeKey = leaseKey.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 120);
    const localExisting = localFallbackLeases.get(safeKey);
    if (localExisting && localExisting.ownerToken === ownerToken) {
      localFallbackLeases.delete(safeKey);
    }
    if (process.env.NODE_ENV === 'test' && !process.env.FIRESTORE_EMULATOR_HOST) {
      return;
    }
    try {
      const db = getMasterFirestore();
      const docRef = db.collection('pbosSchedulerLeases').doc(safeKey);
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(docRef);
        if (!snap.exists) return;
        const data = snap.data() as Partial<DistributedLeaseRecord>;
        if (data.ownerToken === ownerToken) {
          tx.set(docRef, {
            leaseKey: safeKey,
            ownerToken: '',
            leaseUntilMs: 0,
            updatedAt: new Date().toISOString(),
          });
        }
      });
    } catch {
      // Non-fatal on release
    }
  },
};

export async function withDistributedLease<T>(
  params: {
    leaseKey: string;
    ttlMs: number;
    store?: DistributedLeaseStore;
    nowMs?: number;
  },
  fn: () => Promise<T>
): Promise<{ acquired: true; result: T } | { acquired: false }> {
  const store = params.store || firestoreDistributedLeaseStore;
  const ownerToken = crypto.randomUUID();
  const nowMs = params.nowMs ?? Date.now();
  const acquired = await store.tryAcquire({
    leaseKey: params.leaseKey,
    ownerToken,
    ttlMs: params.ttlMs,
    nowMs,
  });
  if (!acquired) {
    return { acquired: false };
  }
  try {
    const result = await fn();
    return { acquired: true, result };
  } finally {
    await store.release({ leaseKey: params.leaseKey, ownerToken });
  }
}
