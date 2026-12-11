import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuthRequest } from './auth.ts';
import { getMasterFirestore } from '../lib/firebase-admin.ts';

interface BucketEntry {
  timestamps: number[];
}

export interface RateLimitConsumeResult {
  allowed: boolean;
  count: number;
  retryAfterSec: number;
}

export interface DistributedRateLimitStore {
  consume(params: {
    key: string;
    windowMs: number;
    maxRequests: number;
    nowMs: number;
  }): Promise<RateLimitConsumeResult>;
}

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix?: string;
  distributed?: boolean;
  store?: DistributedRateLimitStore;
}

export function createInMemoryRateLimitStore(): DistributedRateLimitStore {
  const buckets = new Map<string, BucketEntry>();
  return {
    async consume({ key, windowMs, maxRequests, nowMs }) {
      const cutoff = nowMs - windowMs;
      const entry = buckets.get(key) || { timestamps: [] };
      entry.timestamps = entry.timestamps.filter((ts) => ts > cutoff);
      if (entry.timestamps.length >= maxRequests) {
        const oldest = entry.timestamps[0] || nowMs;
        const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
        buckets.set(key, entry);
        return { allowed: false, count: entry.timestamps.length, retryAfterSec };
      }
      entry.timestamps.push(nowMs);
      buckets.set(key, entry);
      return { allowed: true, count: entry.timestamps.length, retryAfterSec: 0 };
    },
  };
}

export function createFirestoreRateLimitStore(): DistributedRateLimitStore {
  const fallbackStore = createInMemoryRateLimitStore();
  return {
    async consume({ key, windowMs, maxRequests, nowMs }) {
      if (process.env.NODE_ENV === 'test' && !process.env.FIRESTORE_EMULATOR_HOST) {
        return fallbackStore.consume({ key, windowMs, maxRequests, nowMs });
      }
      const windowBucket = Math.floor(nowMs / windowMs);
      const windowEndMs = (windowBucket + 1) * windowMs;
      const retryAfterSec = Math.max(1, Math.ceil((windowEndMs - nowMs) / 1000));
      const docId = crypto
        .createHash('sha256')
        .update(`${key}:${windowBucket}`)
        .digest('hex')
        .slice(0, 48);

      try {
        const db = getMasterFirestore();
        const ref = db.collection('pbosRateLimits').doc(docId);
        return await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          const currentCount = snap.exists ? Number(snap.data()?.count || 0) : 0;
          if (currentCount >= maxRequests) {
            return { allowed: false, count: currentCount, retryAfterSec };
          }
          const nextCount = currentCount + 1;
          tx.set(ref, {
            key,
            windowBucket,
            count: nextCount,
            expiresAtMs: windowEndMs + 60_000,
            updatedAt: new Date(nowMs).toISOString(),
          });
          return { allowed: true, count: nextCount, retryAfterSec: 0 };
        });
      } catch {
        // Resilient fallback if Firestore is temporarily unreachable
        return fallbackStore.consume({ key, windowMs, maxRequests, nowMs });
      }
    },
  };
}

const sharedFirestoreRateLimitStore = createFirestoreRateLimitStore();

/**
 * Distributed-ready sliding/fixed-window rate limiter for Express routes.
 * Keys by authenticated UID when available, otherwise falls back to client IP.
 */
export function createRateLimiter(options: RateLimiterOptions) {
  const windowMs = Math.max(1000, options.windowMs);
  const maxRequests = Math.max(1, options.maxRequests);
  const prefix = options.keyPrefix || 'global';
  const localStore = createInMemoryRateLimitStore();
  const activeStore =
    options.store ||
    (options.distributed === false ? localStore : sharedFirestoreRateLimitStore);

  return async function rateLimitMiddleware(req: Request, res: Response, next: NextFunction) {
    const authReq = req as AuthRequest;
    const identity =
      authReq.user?.uid ||
      (req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',')[0].trim() : '') ||
      req.ip ||
      'anonymous';
    const key = `${prefix}:${identity}`;
    const nowMs = Date.now();

    try {
      const outcome = await activeStore.consume({ key, windowMs, maxRequests, nowMs });
      if (!outcome.allowed) {
        res.setHeader('Retry-After', String(outcome.retryAfterSec));
        res.setHeader('X-RateLimit-Limit', String(maxRequests));
        res.setHeader('X-RateLimit-Remaining', '0');
        return res.status(429).json({
          error: `Too many requests. Please wait ${outcome.retryAfterSec}s before retrying.`,
          code: 'RATE_LIMIT_EXCEEDED',
          retryAfterSec: outcome.retryAfterSec,
        });
      }
      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - outcome.count)));
      return next();
    } catch {
      return next();
    }
  };
}

export const authRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 40,
  keyPrefix: 'auth',
});

export const adminGovernanceRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 25,
  keyPrefix: 'admin-governance',
});

export const publicStorefrontRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 120,
  keyPrefix: 'public-storefront',
});

export const webhookRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 180,
  keyPrefix: 'webhook',
});
