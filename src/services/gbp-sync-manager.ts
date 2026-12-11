import fs from 'node:fs';
import path from 'node:path';
import { decryptCredential, encryptCredential, type EncryptedCredentialRecord } from '../lib/crypto.ts';
import {
  isCredentialMismatchedWithActiveClient,
  isPermanentAuthRevocationError,
  type GoogleOAuthClientOverride,
} from '../lib/google-oauth.ts';

export const GBP_SYNC_TIMEZONE = 'Asia/Kolkata';
export const GBP_SYNC_INTERVAL_MS = 60 * 60 * 1000; // 1 hour (60 minutes)
export const GBP_RATE_LIMIT_COOLDOWN_MS = 60 * 60 * 1000; // 60 minutes backoff after 3 failed 429 retries
export const GBP_MAX_AUTO_RETRIES = 3; // Maximum 3 automatic retry attempts per failed sync
export const GBP_STALE_LOCK_TTL_MS = 5 * 60 * 1000; // Recover crashed locks older than 5 minutes
export const GBP_SCHEDULER_TICK_MS = 60 * 1000; // Check due profiles every 60 seconds server-side
export const GBP_MIN_REQUEST_SPACING_MS = 1200; // Minimum spacing between requests per Google API service
export const GBP_DEFAULT_BASE_BACKOFF_MS = 2000; // Exponential backoff base (2s, 4s, 8s)
export const GBP_MAX_INLINE_RETRY_DELAY_MS = 30_000; // Cap single inline retry sleep; longer Retry-After defers to next_sync_at

export const GBP_QUOTA_USER_MESSAGE =
  'Google API request limit reached. Your existing performance data is safe. Paanagam Intelligence will automatically retry at the next permitted sync window.';

export type GbpSyncStatus = 'synced' | 'pending' | 'rate_limited' | 'failed';

export type GbpServiceName =
  | 'mybusinessaccountmanagement'
  | 'mybusinessbusinessinformation'
  | 'businessprofileperformance'
  | 'mybusiness';

export interface GoogleApiQuotaTelemetry {
  totalOutboundRequests: number;
  minSpacingMs: number;
  rateLimitCooldownMs: number;
  maxRetries: number;
  inFlightCount: number;
  cachedProfilesCount: number;
  schedulerRunning: boolean;
  activeCooldowns: Array<{
    service: GbpServiceName;
    cooldownUntil: string;
    remainingSeconds: number;
  }>;
  lastRequestAtByService: Record<string, string>;
}

export interface CachedGbpPerformanceSnapshot {
  dataSource?: 'google_performance_api' | 'unavailable' | null;
  syncedAt?: string | null;
  locationResource?: string | null;
  apiError?: string | null;
  dateRangeStart?: string | null;
  dateRangeEnd?: string | null;
  profileViews?: number | null;
  searchViewsTotal?: number | null;
  mapsViewsTotal?: number | null;
  directionRequests?: number | null;
  callClicks?: number | null;
  websiteClicks?: number | null;
  dailyViewsTrend?: Array<{
    date: string;
    searchViews: number;
    mapsViews: number;
    directionRequests?: number;
    callClicks?: number;
    websiteClicks?: number;
  }>;
}

export interface StoredEncryptedGoogleToken {
  encryptedPayload: string;
  iv: string;
  authTag: string;
  expiresAt: string;
  updatedAt: string;
}

export interface GbpSyncStateRecord {
  // Exact 11 required GBP sync tracking fields
  business_profile_id: string;
  account_id: string;
  last_sync_started_at: string | null;
  last_successful_sync_at: string | null;
  next_sync_at: string | null;
  sync_status: GbpSyncStatus;
  retry_count: number;
  last_error: string | null;
  request_lock: boolean;
  created_at: string;
  updated_at: string;

  // Tenant & scheduler coordination metadata (server-side)
  restaurant_id: number;
  owner_uid: string;
  restaurant_name: string;
  location_index: number;
  token_expired: boolean;
  paused_reason: string | null;
  cached_performance: CachedGbpPerformanceSnapshot | null;
  cached_place_name: string | null;
  cached_completeness_score: number | null;
  // Server-only AES-256-GCM encrypted token (NEVER exposed to clients)
  encrypted_credential: StoredEncryptedGoogleToken | null;
}

export interface FirestoreGbpSyncStateDoc {
  restaurantId: number;
  ownerUid: string;
  business_profile_id: string;
  account_id: string;
  last_sync_started_at: string | null;
  last_successful_sync_at: string | null;
  next_sync_at: string | null;
  sync_status: GbpSyncStatus;
  retry_count: number;
  last_error: string | null;
  request_lock: boolean;
  created_at: string;
  updated_at: string;
}

export interface PublicGbpSyncStatus {
  business_profile_id: string;
  account_id: string;
  last_sync_started_at: string | null;
  last_successful_sync_at: string | null;
  next_sync_at: string | null;
  last_successful_sync_ist: string | null;
  next_sync_ist: string | null;
  sync_status: GbpSyncStatus;
  status_label: 'Synced' | 'Pending' | 'Rate Limited' | 'Failed';
  retry_count: number;
  max_retries: number;
  last_error: string | null;
  quota_notice: string | null;
  request_lock: boolean;
  token_expired: boolean;
  paused_reason: string | null;
  timezone: typeof GBP_SYNC_TIMEZONE;
  sync_interval_minutes: number;
  rate_limit_cooldown_minutes: number;
  policy: 'hourly_scheduler_only';
  manual_override_allowed: false;
  scheduler_running: boolean;
  has_cached_performance: boolean;
  cached_performance: CachedGbpPerformanceSnapshot | null;
  created_at: string;
  updated_at: string;
}

export interface GoogleApiFetchResult {
  ok: boolean;
  status: number;
  json: any;
  attemptsUsed: number;
  retryAfterMs: number | null;
  rateLimited: boolean;
  transientServerError: boolean;
  skippedDueToCooldown: boolean;
  cooldownUntil: string | null;
  deduplicated: boolean;
}

export interface GbpSyncExecutionResult {
  success: boolean;
  performanceSynced: boolean;
  rateLimited?: boolean;
  tokenRejected?: boolean;
  retryAfterMs?: number | null;
  attemptsUsed?: number;
  accountId?: string;
  placeName?: string | null;
  completenessScore?: number | null;
  performanceMetrics?: CachedGbpPerformanceSnapshot | null;
  errorMessage?: string | null;
  /** Optional raw result passed back to Express handlers */
  raw?: unknown;
}

export type GbpSyncExecutor = (ctx: {
  record: GbpSyncStateRecord;
  accessToken: string;
  googleEmail: string;
  oauthClientId?: string;
  tokenExpiresAt: Date;
  trigger: 'scheduler' | 'oauth_connect';
  idToken?: string;
}) => Promise<GbpSyncExecutionResult>;

export type GbpTokenRefresher = (ctx: {
  record: GbpSyncStateRecord;
  refreshToken: string;
  googleEmail: string;
  scope: string;
  oauthClientId?: string;
  idToken?: string;
}) => Promise<{
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date;
  scope: string;
  oauthClientId: string;
}>;

export function formatIstTimestamp(isoString: string | null | undefined): string | null {
  if (!isoString) return null;
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return null;
  try {
    const formatted = new Intl.DateTimeFormat('en-IN', {
      timeZone: GBP_SYNC_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(dt);
    return `${formatted} IST`;
  } catch {
    return `${dt.toISOString()} (IST)`;
  }
}

export function getSyncStatusLabel(status: GbpSyncStatus): 'Synced' | 'Pending' | 'Rate Limited' | 'Failed' {
  switch (status) {
    case 'synced':
      return 'Synced';
    case 'rate_limited':
      return 'Rate Limited';
    case 'failed':
      return 'Failed';
    default:
      return 'Pending';
  }
}

export function parseRetryAfterMs(headerValue: string | null | undefined, nowMs: number = Date.now()): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  // Integer seconds format (e.g. "60")
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null;
  }

  // HTTP-date format (e.g. "Wed, 21 Oct 2026 07:28:00 GMT")
  const parsedDateMs = Date.parse(trimmed);
  if (!Number.isNaN(parsedDateMs)) {
    return Math.max(0, parsedDateMs - nowMs);
  }

  return null;
}

export function makeDefaultBusinessProfileId(restaurantId: number): string {
  return `restaurant_${restaurantId}`;
}

export function hasValidCachedPerformance(perf: CachedGbpPerformanceSnapshot | null | undefined): boolean {
  if (!perf) return false;
  return (
    perf.dataSource === 'google_performance_api' ||
    (Array.isArray(perf.dailyViewsTrend) && perf.dailyViewsTrend.length > 0) ||
    typeof perf.searchViewsTotal === 'number' ||
    typeof perf.mapsViewsTotal === 'number'
  );
}

/**
 * Centralized Google API Request Coordinator:
 * - Deduplicates concurrent identical requests
 * - Enforces per-service minimum spacing (rate limiting)
 * - Tracks per-service quota cooldown circuit breaker
 * - Implements bounded exponential backoff (max 3 retries) respecting Google's Retry-After header
 */
export class GoogleApiRateLimiter {
  private readonly inFlight = new Map<string, Promise<GoogleApiFetchResult>>();
  private readonly lastRequestAtByService = new Map<GbpServiceName, number>();
  private readonly serviceCooldownUntil = new Map<GbpServiceName, number>();
  private readonly fetchImpl: typeof fetch;
  private readonly nowFn: () => number;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly minSpacingMs: number;
  private readonly baseBackoffMs: number;
  private readonly maxInlineRetryDelayMs: number;
  private readonly maxRetries: number;
  private readonly rateLimitCooldownMs: number;

  public totalOutboundRequests = 0;

  constructor(options?: {
    fetchImpl?: typeof fetch;
    nowFn?: () => number;
    sleepFn?: (ms: number) => Promise<void>;
    minSpacingMs?: number;
    baseBackoffMs?: number;
    maxInlineRetryDelayMs?: number;
    maxRetries?: number;
    rateLimitCooldownMs?: number;
  }) {
    this.fetchImpl = options?.fetchImpl ?? fetch;
    this.nowFn = options?.nowFn ?? (() => Date.now());
    this.sleepFn =
      options?.sleepFn ??
      ((ms: number) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms))));
    this.minSpacingMs = options?.minSpacingMs ?? GBP_MIN_REQUEST_SPACING_MS;
    this.baseBackoffMs = options?.baseBackoffMs ?? GBP_DEFAULT_BASE_BACKOFF_MS;
    this.maxInlineRetryDelayMs = options?.maxInlineRetryDelayMs ?? GBP_MAX_INLINE_RETRY_DELAY_MS;
    this.maxRetries = Math.min(GBP_MAX_AUTO_RETRIES, Math.max(0, options?.maxRetries ?? GBP_MAX_AUTO_RETRIES));
    this.rateLimitCooldownMs = options?.rateLimitCooldownMs ?? GBP_RATE_LIMIT_COOLDOWN_MS;
  }

  public getServiceCooldownUntil(service: GbpServiceName): number | null {
    const until = this.serviceCooldownUntil.get(service);
    if (!until) return null;
    if (until <= this.nowFn()) {
      this.serviceCooldownUntil.delete(service);
      return null;
    }
    return until;
  }

  public setServiceCooldown(service: GbpServiceName, durationMs: number = this.rateLimitCooldownMs): number {
    const until = this.nowFn() + Math.max(1000, durationMs);
    this.serviceCooldownUntil.set(service, until);
    return until;
  }

  public clearServiceCooldown(service?: GbpServiceName): void {
    if (service) {
      this.serviceCooldownUntil.delete(service);
    } else {
      this.serviceCooldownUntil.clear();
    }
  }

  public getQuotaTelemetry(options?: {
    cachedProfilesCount?: number;
    schedulerRunning?: boolean;
  }): GoogleApiQuotaTelemetry {
    const now = this.nowFn();
    const activeCooldowns: GoogleApiQuotaTelemetry['activeCooldowns'] = [];
    for (const [service, untilMs] of this.serviceCooldownUntil.entries()) {
      if (untilMs > now) {
        activeCooldowns.push({
          service,
          cooldownUntil: new Date(untilMs).toISOString(),
          remainingSeconds: Math.max(1, Math.ceil((untilMs - now) / 1000)),
        });
      }
    }
    const lastRequestAtByService: Record<string, string> = {};
    for (const [service, ts] of this.lastRequestAtByService.entries()) {
      if (ts > 0) {
        lastRequestAtByService[service] = new Date(ts).toISOString();
      }
    }
    return {
      totalOutboundRequests: this.totalOutboundRequests,
      minSpacingMs: this.minSpacingMs,
      rateLimitCooldownMs: this.rateLimitCooldownMs,
      maxRetries: this.maxRetries,
      inFlightCount: this.inFlight.size,
      cachedProfilesCount: options?.cachedProfilesCount ?? 0,
      schedulerRunning: Boolean(options?.schedulerRunning),
      activeCooldowns,
      lastRequestAtByService,
    };
  }

  public async fetchWithBackoff(params: {
    service: GbpServiceName;
    url: string;
    init?: RequestInit;
    dedupeKey?: string;
    maxRetries?: number;
  }): Promise<GoogleApiFetchResult> {
    const { service, url, init } = params;
    const dedupeId = `${service}:${params.dedupeKey || url}`;

    // Request deduplication: coalesce concurrent identical requests
    const existing = this.inFlight.get(dedupeId);
    if (existing) {
      const res = await existing;
      return { ...res, deduplicated: true };
    }

    const activeCooldown = this.getServiceCooldownUntil(service);
    if (activeCooldown) {
      return {
        ok: false,
        status: 429,
        json: {
          error: {
            code: 429,
            status: 'RESOURCE_EXHAUSTED',
            message: GBP_QUOTA_USER_MESSAGE,
          },
        },
        attemptsUsed: 0,
        retryAfterMs: Math.max(0, activeCooldown - this.nowFn()),
        rateLimited: true,
        transientServerError: false,
        skippedDueToCooldown: true,
        cooldownUntil: new Date(activeCooldown).toISOString(),
        deduplicated: false,
      };
    }

    const maxRetries = Math.min(
      this.maxRetries,
      Math.max(0, params.maxRetries ?? this.maxRetries)
    );

    const promise = (async (): Promise<GoogleApiFetchResult> => {
      let attemptsUsed = 0;
      let lastStatus = 503;
      let lastJson: any = {};
      let lastRetryAfterMs: number | null = null;
      let rateLimited = false;
      let transientServerError = false;

      // Initial attempt (0) + up to maxRetries (3) automatic retry attempts
      for (let retryIdx = 0; retryIdx <= maxRetries; retryIdx += 1) {
        // Enforce minimum spacing between outbound requests to this Google API service
        const lastReqAt = this.lastRequestAtByService.get(service) || 0;
        const elapsed = this.nowFn() - lastReqAt;
        if (lastReqAt > 0 && elapsed < this.minSpacingMs) {
          await this.sleepFn(this.minSpacingMs - elapsed);
        }

        this.lastRequestAtByService.set(service, this.nowFn());
        this.totalOutboundRequests += 1;

        try {
          const response = await this.fetchImpl(url, init);
          lastStatus = response.status;
          lastJson = await response.json().catch(() => ({}));

          if (response.ok) {
            return {
              ok: true,
              status: response.status,
              json: lastJson,
              attemptsUsed,
              retryAfterMs: null,
              rateLimited: false,
              transientServerError: false,
              skippedDueToCooldown: false,
              cooldownUntil: null,
              deduplicated: false,
            };
          }

          const is429 = response.status === 429;
          const is5xx = response.status >= 500 && response.status <= 599;
          const retryAfterHeader = response.headers?.get?.('retry-after') ?? null;
          lastRetryAfterMs = parseRetryAfterMs(retryAfterHeader, this.nowFn());

          if (!is429 && !is5xx) {
            // Non-retryable client error (e.g. 400, 401, 403, 404) — return immediately without retrying
            return {
              ok: false,
              status: response.status,
              json: lastJson,
              attemptsUsed,
              retryAfterMs: lastRetryAfterMs,
              rateLimited: false,
              transientServerError: false,
              skippedDueToCooldown: false,
              cooldownUntil: null,
              deduplicated: false,
            };
          }

          rateLimited = is429;
          transientServerError = is5xx;

          if (retryIdx < maxRetries) {
            attemptsUsed += 1;
            const expBackoffMs = this.baseBackoffMs * Math.pow(2, retryIdx);
            const rawDelayMs =
              lastRetryAfterMs !== null ? Math.max(lastRetryAfterMs, expBackoffMs) : expBackoffMs;

            // If Google explicitly requests a Retry-After longer than our inline cap, stop immediately
            // and let the scheduler back off until the requested window instead of blocking the worker.
            if (lastRetryAfterMs !== null && lastRetryAfterMs > this.maxInlineRetryDelayMs) {
              if (is429) {
                const until = this.setServiceCooldown(
                  service,
                  Math.max(lastRetryAfterMs, this.rateLimitCooldownMs)
                );
                return {
                  ok: false,
                  status: 429,
                  json: lastJson,
                  attemptsUsed,
                  retryAfterMs: lastRetryAfterMs,
                  rateLimited: true,
                  transientServerError: false,
                  skippedDueToCooldown: false,
                  cooldownUntil: new Date(until).toISOString(),
                  deduplicated: false,
                };
              }
            }

            const sleepMs = Math.min(rawDelayMs, this.maxInlineRetryDelayMs);
            await this.sleepFn(sleepMs);
            continue;
          }

          // Exhausted all 3 automatic retries
          if (is429) {
            const cooldownDuration = Math.max(
              this.rateLimitCooldownMs,
              lastRetryAfterMs ?? 0
            );
            const until = this.setServiceCooldown(service, cooldownDuration);
            return {
              ok: false,
              status: 429,
              json: lastJson,
              attemptsUsed,
              retryAfterMs: cooldownDuration,
              rateLimited: true,
              transientServerError: false,
              skippedDueToCooldown: false,
              cooldownUntil: new Date(until).toISOString(),
              deduplicated: false,
            };
          }

          return {
            ok: false,
            status: lastStatus,
            json: lastJson,
            attemptsUsed,
            retryAfterMs: lastRetryAfterMs,
            rateLimited: false,
            transientServerError: true,
            skippedDueToCooldown: false,
            cooldownUntil: null,
            deduplicated: false,
          };
        } catch (networkErr: any) {
          transientServerError = true;
          lastStatus = 503;
          lastJson = {
            error: {
              code: 503,
              status: 'UNAVAILABLE',
              message: networkErr?.message || 'Network error contacting Google Business Profile API.',
            },
          };

          if (retryIdx < maxRetries) {
            attemptsUsed += 1;
            const sleepMs = Math.min(
              this.baseBackoffMs * Math.pow(2, retryIdx),
              this.maxInlineRetryDelayMs
            );
            await this.sleepFn(sleepMs);
            continue;
          }

          return {
            ok: false,
            status: 503,
            json: lastJson,
            attemptsUsed,
            retryAfterMs: null,
            rateLimited: false,
            transientServerError: true,
            skippedDueToCooldown: false,
            cooldownUntil: null,
            deduplicated: false,
          };
        }
      }

      return {
        ok: false,
        status: lastStatus,
        json: lastJson,
        attemptsUsed,
        retryAfterMs: lastRetryAfterMs,
        rateLimited,
        transientServerError,
        skippedDueToCooldown: false,
        cooldownUntil: null,
        deduplicated: false,
      };
    })();

    this.inFlight.set(dedupeId, promise);
    try {
      return await promise;
    } finally {
      this.inFlight.delete(dedupeId);
    }
  }
}

interface PersistedSchedulerStateFile {
  version: 1;
  savedAt: string;
  records: Record<string, GbpSyncStateRecord>;
}

/**
 * Atomic file-backed persistent state store for the server-side 1-hour GBP sync scheduler.
 * Uses synchronous in-process CAS checks + atomic write-and-rename to guarantee:
 * - Zero concurrent duplicate syncs across users/tabs
 * - Full persistence across server restarts
 * - Automatic stale-lock recovery after unexpected crashes
 */
export class GbpSyncStateStore {
  private readonly stateFilePath: string;
  private readonly staleLockTtlMs: number;
  private readonly records = new Map<string, GbpSyncStateRecord>();

  constructor(options?: { stateFilePath?: string; staleLockTtlMs?: number }) {
    this.stateFilePath =
      options?.stateFilePath ??
      path.resolve(process.cwd(), '.data', 'gbp-sync-state.json');
    this.staleLockTtlMs = options?.staleLockTtlMs ?? GBP_STALE_LOCK_TTL_MS;
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.stateFilePath)) return;
      const raw = fs.readFileSync(this.stateFilePath, 'utf8');
      if (!raw.trim()) return;
      const parsed = JSON.parse(raw) as PersistedSchedulerStateFile;
      if (parsed && parsed.records && typeof parsed.records === 'object') {
        this.records.clear();
        for (const [key, rec] of Object.entries(parsed.records)) {
          if (rec && typeof rec.business_profile_id === 'string') {
            this.records.set(key, rec);
          }
        }
      }
    } catch (err) {
      console.warn('[GBP Sync Store] Failed to read persisted state file; starting fresh:', err);
    }
  }

  private saveToDisk(): void {
    try {
      const dir = path.dirname(this.stateFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      }
      const payload: PersistedSchedulerStateFile = {
        version: 1,
        savedAt: new Date().toISOString(),
        records: Object.fromEntries(this.records.entries()),
      };
      const tmpPath = `${this.stateFilePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmpPath, this.stateFilePath);
    } catch (err) {
      console.warn('[GBP Sync Store] Failed to persist scheduler state to disk:', err);
    }
  }

  public recoverOnStartup(nowMs: number = Date.now()): number {
    let recoveredLocks = 0;
    const nowIso = new Date(nowMs).toISOString();
    for (const [key, rec] of this.records.entries()) {
      if (rec.request_lock) {
        // Any request_lock still set after a fresh server boot belonged to the previous process
        // and must be cleared atomically without touching last_successful_sync_at or next_sync_at.
        this.records.set(key, {
          ...rec,
          request_lock: false,
          updated_at: nowIso,
        });
        recoveredLocks += 1;
      }
    }
    if (recoveredLocks > 0) {
      this.saveToDisk();
    }
    return recoveredLocks;
  }

  public get(businessProfileId: string): GbpSyncStateRecord | null {
    const rec = this.records.get(businessProfileId);
    return rec ? { ...rec } : null;
  }

  public getByRestaurantId(restaurantId: number): GbpSyncStateRecord | null {
    const defaultId = makeDefaultBusinessProfileId(restaurantId);
    const direct = this.records.get(defaultId);
    if (direct) return { ...direct };
    for (const rec of this.records.values()) {
      if (rec.restaurant_id === restaurantId) return { ...rec };
    }
    return null;
  }

  public listAll(): GbpSyncStateRecord[] {
    return Array.from(this.records.values()).map((r) => ({ ...r }));
  }

  public upsert(record: GbpSyncStateRecord): GbpSyncStateRecord {
    const copy = { ...record };
    this.records.set(copy.business_profile_id, copy);
    this.saveToDisk();
    return { ...copy };
  }

  /**
   * Atomic Compare-And-Swap lock acquisition.
   * Returns true ONLY if lock was cleanly acquired; false if already held by an active sync.
   */
  public tryAcquireLock(businessProfileId: string, nowMs: number = Date.now()): boolean {
    const current = this.records.get(businessProfileId);
    if (!current) return false;

    if (current.request_lock) {
      const startedAtMs = current.last_sync_started_at
        ? Date.parse(current.last_sync_started_at)
        : 0;
      const isStale = !startedAtMs || nowMs - startedAtMs >= this.staleLockTtlMs;
      if (!isStale) {
        return false;
      }
    }

    const nowIso = new Date(nowMs).toISOString();
    this.records.set(businessProfileId, {
      ...current,
      request_lock: true,
      last_sync_started_at: nowIso,
      updated_at: nowIso,
    });
    this.saveToDisk();
    return true;
  }

  public releaseLockAndUpdate(
    businessProfileId: string,
    patch: Partial<GbpSyncStateRecord>,
    nowMs: number = Date.now()
  ): GbpSyncStateRecord | null {
    const current = this.records.get(businessProfileId);
    if (!current) return null;

    const nowIso = new Date(nowMs).toISOString();
    const updated: GbpSyncStateRecord = {
      ...current,
      ...patch,
      request_lock: false,
      updated_at: nowIso,
    };
    this.records.set(businessProfileId, updated);
    this.saveToDisk();
    return { ...updated };
  }
}

export class GbpSyncManager {
  public readonly store: GbpSyncStateStore;
  public readonly rateLimiter: GoogleApiRateLimiter;

  private readonly nowFn: () => number;
  private readonly syncIntervalMs: number;
  private readonly rateLimitCooldownMs: number;
  private readonly tickIntervalMs: number;
  private executor: GbpSyncExecutor | null = null;
  private tokenRefresher: GbpTokenRefresher | null = null;
  private clientConfigResolver:
    | ((restaurantId: number, idToken?: string) => Promise<GoogleOAuthClientOverride | null>)
    | null = null;
  private onStateChanged: ((record: GbpSyncStateRecord, idToken?: string) => Promise<void>) | null = null;
  private schedulerTimer: ReturnType<typeof setInterval> | null = null;
  private readonly activeSyncPromises = new Map<string, Promise<GbpSyncExecutionResult>>();

  constructor(options?: {
    stateFilePath?: string;
    staleLockTtlMs?: number;
    syncIntervalMs?: number;
    rateLimitCooldownMs?: number;
    tickIntervalMs?: number;
    nowFn?: () => number;
    sleepFn?: (ms: number) => Promise<void>;
    fetchImpl?: typeof fetch;
    minSpacingMs?: number;
    baseBackoffMs?: number;
    maxInlineRetryDelayMs?: number;
    maxRetries?: number;
    executor?: GbpSyncExecutor;
    tokenRefresher?: GbpTokenRefresher;
    clientConfigResolver?: (
      restaurantId: number,
      idToken?: string
    ) => Promise<GoogleOAuthClientOverride | null>;
    onStateChanged?: (record: GbpSyncStateRecord, idToken?: string) => Promise<void>;
  }) {
    this.nowFn = options?.nowFn ?? (() => Date.now());
    this.syncIntervalMs = options?.syncIntervalMs ?? GBP_SYNC_INTERVAL_MS;
    this.rateLimitCooldownMs = options?.rateLimitCooldownMs ?? GBP_RATE_LIMIT_COOLDOWN_MS;
    this.tickIntervalMs = options?.tickIntervalMs ?? GBP_SCHEDULER_TICK_MS;
    this.executor = options?.executor ?? null;
    this.tokenRefresher = options?.tokenRefresher ?? null;
    this.clientConfigResolver = options?.clientConfigResolver ?? null;
    this.onStateChanged = options?.onStateChanged ?? null;

    this.store = new GbpSyncStateStore({
      stateFilePath: options?.stateFilePath,
      staleLockTtlMs: options?.staleLockTtlMs ?? GBP_STALE_LOCK_TTL_MS,
    });
    this.store.recoverOnStartup(this.nowFn());

    this.rateLimiter = new GoogleApiRateLimiter({
      fetchImpl: options?.fetchImpl,
      nowFn: this.nowFn,
      sleepFn: options?.sleepFn,
      minSpacingMs: options?.minSpacingMs,
      baseBackoffMs: options?.baseBackoffMs,
      maxInlineRetryDelayMs: options?.maxInlineRetryDelayMs,
      maxRetries: options?.maxRetries,
      rateLimitCooldownMs: this.rateLimitCooldownMs,
    });
  }

  public setExecutor(executor: GbpSyncExecutor): void {
    this.executor = executor;
  }

  public setTokenRefresher(refresher: GbpTokenRefresher): void {
    this.tokenRefresher = refresher;
  }

  public setClientConfigResolver(
    resolver: (restaurantId: number, idToken?: string) => Promise<GoogleOAuthClientOverride | null>
  ): void {
    this.clientConfigResolver = resolver;
  }

  public setOnStateChanged(
    cb: (record: GbpSyncStateRecord, idToken?: string) => Promise<void>
  ): void {
    this.onStateChanged = cb;
  }

  /**
   * Hydrates an already-verified Firestore encrypted credential into the scheduler store
   * so background token keep-alive continues seamlessly across server restarts without
   * triggering an extra Google API sync.
   */
  public hydrateCredentialForKeepAlive(params: {
    restaurantId: number;
    ownerUid: string;
    restaurantName: string;
    encryptedCredential: StoredEncryptedGoogleToken;
    accountId?: string | null;
  }): void {
    const base = this.ensureProfileRecord({
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      restaurantName: params.restaurantName,
      accountId: params.accountId || undefined,
    });
    const existingUpdated = base.encrypted_credential?.updatedAt
      ? Date.parse(base.encrypted_credential.updatedAt)
      : 0;
    const incomingUpdated = params.encryptedCredential.updatedAt
      ? Date.parse(params.encryptedCredential.updatedAt)
      : 0;

    if (!base.encrypted_credential || incomingUpdated >= existingUpdated) {
      this.store.upsert({
        ...base,
        account_id: params.accountId || base.account_id,
        encrypted_credential: params.encryptedCredential,
        token_expired: false,
        paused_reason: null,
        updated_at: new Date(this.nowFn()).toISOString(),
      });
    }
  }

  public clearOAuthSession(restaurantId: number): PublicGbpSyncStatus | null {
    const existing = this.store.getByRestaurantId(restaurantId);
    if (!existing) return null;
    const nowIso = new Date(this.nowFn()).toISOString();
    const updated = this.store.upsert({
      ...existing,
      encrypted_credential: null,
      token_expired: true,
      paused_reason: 'oauth_credentials_reset',
      sync_status: 'pending',
      retry_count: 0,
      last_error: null,
      request_lock: false,
      updated_at: nowIso,
    });
    return this.toPublicSyncStatus(updated);
  }

  public isRunning(): boolean {
    return this.schedulerTimer !== null;
  }

  public getQuotaAndCacheTelemetry(): GoogleApiQuotaTelemetry {
    return this.rateLimiter.getQuotaTelemetry({
      cachedProfilesCount: this.store.listAll().filter((r) => hasValidCachedPerformance(r.cached_performance)).length,
      schedulerRunning: this.isRunning(),
    });
  }

  public updateLocationSelection(params: {
    restaurantId: number;
    ownerUid: string;
    restaurantName: string;
    locationIndex: number;
    accountId?: string | null;
    placeName?: string | null;
  }): PublicGbpSyncStatus {
    const base =
      this.store.getByRestaurantId(params.restaurantId) ||
      this.ensureProfileRecord({
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        restaurantName: params.restaurantName,
        accountId: params.accountId || undefined,
        locationIndex: params.locationIndex,
      });
    const nowIso = new Date(this.nowFn()).toISOString();
    const updated = this.store.upsert({
      ...base,
      location_index: Math.max(0, Math.floor(params.locationIndex)),
      account_id: params.accountId || base.account_id,
      cached_place_name: params.placeName || base.cached_place_name,
      updated_at: nowIso,
    });
    return this.toPublicSyncStatus(updated);
  }

  public start(): void {
    if (this.schedulerTimer) return;
    const recovered = this.store.recoverOnStartup(this.nowFn());
    if (recovered > 0) {
      console.log(`[GBP Hourly Scheduler] Recovered ${recovered} stale lock(s) on boot.`);
    }
    this.schedulerTimer = setInterval(() => {
      void this.runScheduledTick().catch((err) => {
        console.error('[GBP Hourly Scheduler] Tick failed:', err);
      });
    }, this.tickIntervalMs);
    if (typeof this.schedulerTimer.unref === 'function') {
      this.schedulerTimer.unref();
    }
    console.log(
      `[GBP Hourly Scheduler] Started server-side 1-hour sync scheduler (TZ: ${GBP_SYNC_TIMEZONE}, tick: ${Math.round(this.tickIntervalMs / 1000)}s, interval: ${Math.round(this.syncIntervalMs / 60000)}m).`
    );
  }

  public stop(): void {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  public ensureProfileRecord(params: {
    restaurantId: number;
    ownerUid: string;
    restaurantName: string;
    businessProfileId?: string;
    accountId?: string;
    locationIndex?: number;
    cachedPerformance?: CachedGbpPerformanceSnapshot | null;
    cachedPlaceName?: string | null;
    cachedCompletenessScore?: number | null;
    lastSuccessfulSyncAt?: string | null;
    nextSyncAt?: string | null;
    syncStatus?: GbpSyncStatus;
    retryCount?: number;
    lastError?: string | null;
    tokenExpired?: boolean;
    createdAt?: string | null;
  }): GbpSyncStateRecord {
    const profileId = params.businessProfileId || makeDefaultBusinessProfileId(params.restaurantId);
    const existing = this.store.get(profileId) || this.store.getByRestaurantId(params.restaurantId);
    const nowIso = new Date(this.nowFn()).toISOString();

    if (existing) {
      const preservedPerf = hasValidCachedPerformance(existing.cached_performance)
        ? existing.cached_performance
        : hasValidCachedPerformance(params.cachedPerformance)
          ? params.cachedPerformance!
          : existing.cached_performance ?? params.cachedPerformance ?? null;

      const updated: GbpSyncStateRecord = {
        ...existing,
        restaurant_id: params.restaurantId,
        owner_uid: params.ownerUid || existing.owner_uid,
        restaurant_name: params.restaurantName || existing.restaurant_name,
        account_id: params.accountId || existing.account_id,
        location_index:
          typeof params.locationIndex === 'number' ? params.locationIndex : existing.location_index,
        cached_performance: preservedPerf,
        cached_place_name: existing.cached_place_name || params.cachedPlaceName || null,
        cached_completeness_score:
          existing.cached_completeness_score ?? params.cachedCompletenessScore ?? null,
        last_successful_sync_at:
          existing.last_successful_sync_at || params.lastSuccessfulSyncAt || null,
        next_sync_at: existing.next_sync_at || params.nextSyncAt || null,
        created_at: existing.created_at || params.createdAt || nowIso,
        updated_at: nowIso,
      };
      return this.store.upsert(updated);
    }

    const defaultNextSync =
      params.nextSyncAt ??
      (params.lastSuccessfulSyncAt
        ? new Date(Date.parse(params.lastSuccessfulSyncAt) + this.syncIntervalMs).toISOString()
        : new Date(this.nowFn() + this.syncIntervalMs).toISOString());

    const initialStatus: GbpSyncStatus =
      params.syncStatus ??
      (hasValidCachedPerformance(params.cachedPerformance) && params.lastSuccessfulSyncAt
        ? 'synced'
        : 'pending');

    const created: GbpSyncStateRecord = {
      business_profile_id: profileId,
      account_id: params.accountId || '',
      last_sync_started_at: null,
      last_successful_sync_at: params.lastSuccessfulSyncAt || null,
      next_sync_at: defaultNextSync,
      sync_status: initialStatus,
      retry_count: params.retryCount ?? 0,
      last_error: params.lastError ?? null,
      request_lock: false,
      created_at:
        typeof params.createdAt === 'string' && params.createdAt.trim()
          ? params.createdAt.trim().slice(0, 64)
          : nowIso,
      updated_at: nowIso,
      restaurant_id: params.restaurantId,
      owner_uid: params.ownerUid,
      restaurant_name: params.restaurantName,
      location_index: params.locationIndex ?? 0,
      token_expired: Boolean(params.tokenExpired),
      paused_reason: params.tokenExpired ? 'oauth_token_expired' : null,
      cached_performance: params.cachedPerformance ?? null,
      cached_place_name: params.cachedPlaceName ?? null,
      cached_completeness_score: params.cachedCompletenessScore ?? null,
      encrypted_credential: null,
    };

    return this.store.upsert(created);
  }

  /**
   * Read-only lookup for dashboard views — NEVER triggers any Google API request.
   */
  public getCachedStatusForRestaurant(params: {
    restaurantId: number;
    ownerUid: string;
    restaurantName: string;
    cachedPerformance?: CachedGbpPerformanceSnapshot | null;
    cachedPlaceName?: string | null;
    cachedCompletenessScore?: number | null;
    lastSyncAt?: string | null;
    firestoreSyncDoc?: Partial<FirestoreGbpSyncStateDoc> | null;
    integrationStatus?: string | null;
    tokenExpiresAt?: string | null;
  }): PublicGbpSyncStatus {
    const existing = this.store.getByRestaurantId(params.restaurantId);

    const tokenExpiredFromIntegration =
      params.integrationStatus === 'expired' ||
      (Boolean(params.tokenExpiresAt) && Date.parse(params.tokenExpiresAt!) <= this.nowFn());

    const record = existing
      ? this.ensureProfileRecord({
          restaurantId: params.restaurantId,
          ownerUid: params.ownerUid,
          restaurantName: params.restaurantName,
          businessProfileId: existing.business_profile_id,
          cachedPerformance: params.cachedPerformance,
          cachedPlaceName: params.cachedPlaceName,
          cachedCompletenessScore: params.cachedCompletenessScore,
        })
      : this.ensureProfileRecord({
          restaurantId: params.restaurantId,
          ownerUid: params.ownerUid,
          restaurantName: params.restaurantName,
          businessProfileId: params.firestoreSyncDoc?.business_profile_id || makeDefaultBusinessProfileId(params.restaurantId),
          accountId: params.firestoreSyncDoc?.account_id || '',
          cachedPerformance: params.cachedPerformance,
          cachedPlaceName: params.cachedPlaceName,
          cachedCompletenessScore: params.cachedCompletenessScore,
          lastSuccessfulSyncAt:
            params.firestoreSyncDoc?.last_successful_sync_at ||
            (hasValidCachedPerformance(params.cachedPerformance) ? params.lastSyncAt || null : null),
          nextSyncAt: params.firestoreSyncDoc?.next_sync_at || null,
          syncStatus: params.firestoreSyncDoc?.sync_status,
          retryCount: params.firestoreSyncDoc?.retry_count,
          lastError: params.firestoreSyncDoc?.last_error ?? null,
          tokenExpired: tokenExpiredFromIntegration,
          createdAt: params.firestoreSyncDoc?.created_at ?? null,
        });

    // Check encrypted credential expiry without touching Google APIs
    if (record.encrypted_credential?.expiresAt) {
      const expMs = Date.parse(record.encrypted_credential.expiresAt);
      if (!Number.isNaN(expMs) && expMs <= this.nowFn() && !record.token_expired) {
        let canAutoRefresh = false;
        if (this.tokenRefresher) {
          try {
            const dec = decryptCredential<{ refreshToken?: string }>(
              record.encrypted_credential.encryptedPayload,
              record.encrypted_credential.iv,
              record.encrypted_credential.authTag
            );
            canAutoRefresh = Boolean(dec?.refreshToken);
          } catch {
            canAutoRefresh = false;
          }
        }
        if (!canAutoRefresh) {
          const paused = this.store.upsert({
            ...record,
            token_expired: true,
            paused_reason: 'oauth_token_expired',
            sync_status: record.sync_status === 'rate_limited' ? 'rate_limited' : 'pending',
            updated_at: new Date(this.nowFn()).toISOString(),
          });
          return this.toPublicSyncStatus(paused);
        }
      }
    }

    return this.toPublicSyncStatus(record);
  }

  public toFirestoreDoc(record: GbpSyncStateRecord): FirestoreGbpSyncStateDoc {
    return {
      restaurantId: record.restaurant_id,
      ownerUid: record.owner_uid,
      business_profile_id: (record.business_profile_id || makeDefaultBusinessProfileId(record.restaurant_id)).slice(0, 200),
      account_id: String(record.account_id || '').slice(0, 200),
      last_sync_started_at: record.last_sync_started_at ? String(record.last_sync_started_at).slice(0, 64) : null,
      last_successful_sync_at: record.last_successful_sync_at ? String(record.last_successful_sync_at).slice(0, 64) : null,
      next_sync_at: record.next_sync_at ? String(record.next_sync_at).slice(0, 64) : null,
      sync_status: record.sync_status,
      retry_count: Math.min(GBP_MAX_AUTO_RETRIES, Math.max(0, Math.floor(record.retry_count || 0))),
      last_error: record.last_error ? String(record.last_error).slice(0, 990) : null,
      request_lock: Boolean(record.request_lock),
      created_at: String(record.created_at || new Date(this.nowFn()).toISOString()).slice(0, 64),
      updated_at: String(record.updated_at || new Date(this.nowFn()).toISOString()).slice(0, 64),
    };
  }

  public toPublicSyncStatus(record: GbpSyncStateRecord): PublicGbpSyncStatus {
    const hasCached = hasValidCachedPerformance(record.cached_performance);
    return {
      business_profile_id: record.business_profile_id,
      account_id: record.account_id,
      last_sync_started_at: record.last_sync_started_at,
      last_successful_sync_at: record.last_successful_sync_at,
      next_sync_at: record.next_sync_at,
      last_successful_sync_ist: formatIstTimestamp(record.last_successful_sync_at),
      next_sync_ist: formatIstTimestamp(record.next_sync_at),
      sync_status: record.sync_status,
      status_label: getSyncStatusLabel(record.sync_status),
      retry_count: record.retry_count,
      max_retries: GBP_MAX_AUTO_RETRIES,
      last_error: record.last_error,
      quota_notice: record.sync_status === 'rate_limited' ? GBP_QUOTA_USER_MESSAGE : null,
      request_lock: record.request_lock,
      token_expired: record.token_expired,
      paused_reason: record.paused_reason,
      timezone: GBP_SYNC_TIMEZONE,
      sync_interval_minutes: Math.round(this.syncIntervalMs / 60000),
      rate_limit_cooldown_minutes: Math.round(this.rateLimitCooldownMs / 60000),
      policy: 'hourly_scheduler_only',
      manual_override_allowed: false,
      scheduler_running: this.isRunning(),
      has_cached_performance: hasCached,
      cached_performance: record.cached_performance,
      created_at: record.created_at,
      updated_at: record.updated_at,
    };
  }

  public isWithinSyncWindow(record: GbpSyncStateRecord, nowMs: number = this.nowFn()): boolean {
    if (record.last_successful_sync_at) {
      const lastOkMs = Date.parse(record.last_successful_sync_at);
      if (!Number.isNaN(lastOkMs) && nowMs - lastOkMs < this.syncIntervalMs) {
        return true;
      }
    }
    if (record.next_sync_at) {
      const nextMs = Date.parse(record.next_sync_at);
      if (!Number.isNaN(nextMs) && nextMs > nowMs) {
        return true;
      }
    }
    return false;
  }

  /**
   * Enforces Confirmed Policy #1: Hourly scheduler only with no manual override.
   * Manual sync requests can NEVER bypass the 1-hour schedule, cooldown window, or concurrency lock.
   */
  public requestManualSync(params: {
    restaurantId: number;
    ownerUid: string;
    restaurantName: string;
  }): {
    allowed: false;
    status: number;
    code: 'HOURLY_SCHEDULER_ONLY' | 'RATE_LIMITED' | 'SYNC_IN_PROGRESS' | 'TOKEN_EXPIRED';
    error: string;
    syncState: PublicGbpSyncStatus;
  } {
    const existing =
      this.store.getByRestaurantId(params.restaurantId) ||
      this.ensureProfileRecord({
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        restaurantName: params.restaurantName,
      });

    const pub = this.toPublicSyncStatus(existing);
    const nextLabel = pub.next_sync_ist ? ` Next automatic sync: ${pub.next_sync_ist}.` : '';

    if (existing.request_lock) {
      return {
        allowed: false,
        status: 429,
        code: 'SYNC_IN_PROGRESS',
        error: `A Google Business Profile sync is already running for this profile. Duplicate requests are blocked.${nextLabel}`,
        syncState: pub,
      };
    }

    if (existing.sync_status === 'rate_limited') {
      return {
        allowed: false,
        status: 429,
        code: 'RATE_LIMITED',
        error: `${GBP_QUOTA_USER_MESSAGE}${nextLabel}`,
        syncState: pub,
      };
    }

    if (existing.token_expired) {
      return {
        allowed: false,
        status: 401,
        code: 'TOKEN_EXPIRED',
        error:
          'Your Google Business OAuth2 session has expired. Your cached data is safe—reconnect Google Business Profile to auto-resume hourly sync.',
        syncState: pub,
      };
    }

    return {
      allowed: false,
      status: 429,
      code: 'HOURLY_SCHEDULER_ONLY',
      error: `Google Business Profile sync is managed exclusively by the 1-hour server scheduler with no manual override to protect Google API quota.${nextLabel}`,
      syncState: pub,
    };
  }

  /**
   * Called after OAuth2 token validation/exchange:
   * - Saves AES-256-GCM encrypted token server-side
   * - Clears token_expired flag (auto-resuming the 1-hour scheduler)
   * - Runs at most 1 controlled initial sync ONLY if not rate-limited / inside 60-minute window / locked
   */
  public async onOAuthAuthorized(params: {
    restaurantId: number;
    ownerUid: string;
    restaurantName: string;
    googleAccessToken: string;
    googleRefreshToken?: string | null;
    googleEmail: string;
    oauthClientId?: string;
    grantedScope: string;
    expiresAt: Date;
    locationIndex: number;
    idToken?: string;
  }): Promise<{
    ranLiveSync: boolean;
    deferredReason: string | null;
    executionResult: GbpSyncExecutionResult | null;
    syncState: PublicGbpSyncStatus;
    record: GbpSyncStateRecord;
  }> {
    const encrypted: EncryptedCredentialRecord = encryptCredential({
      accessToken: params.googleAccessToken,
      ...(params.googleRefreshToken ? { refreshToken: params.googleRefreshToken } : {}),
      email: params.googleEmail,
      scope: params.grantedScope,
      oauthClientId: params.oauthClientId || '',
    });

    const nowMs = this.nowFn();
    const nowIso = new Date(nowMs).toISOString();

    const baseRecord = this.ensureProfileRecord({
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      restaurantName: params.restaurantName,
      locationIndex: params.locationIndex,
    });

    const wasPausedForToken = baseRecord.token_expired;
    const isRateLimitedCooldownActive =
      baseRecord.sync_status === 'rate_limited' &&
      Boolean(baseRecord.next_sync_at) &&
      Date.parse(baseRecord.next_sync_at!) > nowMs;

    const isFreshWithinHour =
      Boolean(baseRecord.last_successful_sync_at) &&
      nowMs - Date.parse(baseRecord.last_successful_sync_at!) < this.syncIntervalMs;

    const updatedRecord = this.store.upsert({
      ...baseRecord,
      location_index: params.locationIndex,
      token_expired: false,
      paused_reason: null,
      // Auto-resume schedule if it was paused awaiting re-authorization
      next_sync_at:
        wasPausedForToken && !isRateLimitedCooldownActive && !isFreshWithinHour
          ? nowIso
          : baseRecord.next_sync_at,
      encrypted_credential: {
        encryptedPayload: encrypted.encryptedPayload,
        iv: encrypted.iv,
        authTag: encrypted.authTag,
        expiresAt: params.expiresAt.toISOString(),
        updatedAt: nowIso,
      },
      updated_at: nowIso,
    });

    if (this.onStateChanged) {
      await this.onStateChanged(updatedRecord, params.idToken).catch(() => {});
    }

    if (isRateLimitedCooldownActive) {
      return {
        ranLiveSync: false,
        deferredReason: GBP_QUOTA_USER_MESSAGE,
        executionResult: null,
        syncState: this.toPublicSyncStatus(updatedRecord),
        record: updatedRecord,
      };
    }

    if (isFreshWithinHour) {
      return {
        ranLiveSync: false,
        deferredReason: `Credentials refreshed and hourly scheduler resumed. Cached data is still within the 60-minute sync window; next automatic sync at ${formatIstTimestamp(updatedRecord.next_sync_at)}.`,
        executionResult: null,
        syncState: this.toPublicSyncStatus(updatedRecord),
        record: updatedRecord,
      };
    }

    const execRes = await this.executeSyncForProfile(updatedRecord.business_profile_id, {
      trigger: 'oauth_connect',
      idToken: params.idToken,
    });

    const latest = this.store.get(updatedRecord.business_profile_id) || updatedRecord;
    return {
      ranLiveSync: true,
      deferredReason: null,
      executionResult: execRes,
      syncState: this.toPublicSyncStatus(latest),
      record: latest,
    };
  }

  /**
   * Executes one scheduled sync pass across all due profiles.
   * Safe against concurrent calls and respects 1-hour windows, rate-limit cooldowns, and expired tokens.
   */
  public async runScheduledTick(): Promise<{
    checked: number;
    executed: number;
    skipped: number;
    pausedExpiredToken: number;
  }> {
    const nowMs = this.nowFn();
    const profiles = this.store.listAll();
    const { withDistributedLease } = await import('../lib/distributed-lease.ts');
    const leaseOutcome = await withDistributedLease(
      {
        leaseKey: 'scheduler_gbp_hourly_tick',
        ttlMs: 120_000,
        nowMs,
      },
      async () => {
        let executed = 0;
        let skipped = 0;
        let pausedExpiredToken = 0;

        for (const record of profiles) {
          if (record.request_lock) {
            skipped += 1;
            continue;
          }

          if (!record.encrypted_credential) {
            skipped += 1;
            continue;
          }

          const PROACTIVE_KEEPALIVE_BUFFER_MS = 15 * 60 * 1000;
          const tokenExpMs = Date.parse(record.encrypted_credential.expiresAt);
          let activeRecord = record;

          // Proactive perpetual token keep-alive: refresh 15 minutes before expiry (or if expired)
          // whenever an offline refresh_token and tokenRefresher are available.
          if (
            this.tokenRefresher &&
            (activeRecord.token_expired ||
              Number.isNaN(tokenExpMs) ||
              tokenExpMs <= nowMs + PROACTIVE_KEEPALIVE_BUFFER_MS)
          ) {
            let decryptedCred: {
              accessToken?: string;
              refreshToken?: string;
              email?: string;
              scope?: string;
              oauthClientId?: string;
            } | null = null;
            const existingCred = activeRecord.encrypted_credential;
            try {
              decryptedCred = existingCred
                ? decryptCredential(
                    existingCred.encryptedPayload,
                    existingCred.iv,
                    existingCred.authTag
                  )
                : null;
            } catch {
              decryptedCred = null;
            }

            if (decryptedCred?.refreshToken) {
              try {
                const refreshed = await this.tokenRefresher({
                  record: activeRecord,
                  refreshToken: decryptedCred.refreshToken,
                  googleEmail: decryptedCred.email || '',
                  scope: decryptedCred.scope || '',
                  oauthClientId: decryptedCred.oauthClientId,
                });
                const retainedRefreshToken = refreshed.refreshToken || decryptedCred.refreshToken;
                const reEncrypted = encryptCredential({
                  accessToken: refreshed.accessToken,
                  refreshToken: retainedRefreshToken,
                  email: decryptedCred.email || '',
                  scope: refreshed.scope || decryptedCred.scope || '',
                  oauthClientId: refreshed.oauthClientId,
                });
                const nowIso = new Date(nowMs).toISOString();
                activeRecord = this.store.upsert({
                  ...activeRecord,
                  encrypted_credential: {
                    encryptedPayload: reEncrypted.encryptedPayload,
                    iv: reEncrypted.iv,
                    authTag: reEncrypted.authTag,
                    expiresAt: refreshed.expiresAt.toISOString(),
                    updatedAt: nowIso,
                  },
                  token_expired: false,
                  paused_reason: null,
                  updated_at: nowIso,
                });
                if (this.onStateChanged) {
                  await this.onStateChanged(activeRecord).catch(() => {});
                }
              } catch (refreshErr: any) {
                const errMsg = String(refreshErr?.message || 'Automatic Google token refresh failed.');
                if (isPermanentAuthRevocationError(errMsg)) {
                  const paused = this.store.upsert({
                    ...activeRecord,
                    token_expired: true,
                    paused_reason: 'oauth_token_expired',
                    last_error: errMsg.slice(0, 950),
                    sync_status: activeRecord.sync_status === 'rate_limited' ? 'rate_limited' : 'pending',
                    updated_at: new Date(nowMs).toISOString(),
                  });
                  if (this.onStateChanged) {
                    await this.onStateChanged(paused).catch(() => {});
                  }
                  pausedExpiredToken += 1;
                  continue;
                }
                // Transient network/5xx failure: preserve session and retry next tick without disconnecting
                if (Number.isNaN(tokenExpMs) || tokenExpMs <= nowMs) {
                  skipped += 1;
                  continue;
                }
              }
            }
          }

          // If no refresh token is available (or token was permanently revoked), pause cleanly
          const updatedExpMs = activeRecord.encrypted_credential
            ? Date.parse(activeRecord.encrypted_credential.expiresAt)
            : NaN;
          if (activeRecord.token_expired || Number.isNaN(updatedExpMs) || updatedExpMs <= nowMs) {
            if (!activeRecord.token_expired) {
              const paused = this.store.upsert({
                ...activeRecord,
                token_expired: true,
                paused_reason: 'oauth_token_expired',
                sync_status: activeRecord.sync_status === 'rate_limited' ? 'rate_limited' : 'pending',
                updated_at: new Date(nowMs).toISOString(),
              });
              if (this.onStateChanged) {
                await this.onStateChanged(paused).catch(() => {});
              }
            }
            pausedExpiredToken += 1;
            continue;
          }

          // Respect 60-minute sync interval and any active 60-minute rate-limit cooldown
          if (this.isWithinSyncWindow(activeRecord, nowMs)) {
            skipped += 1;
            continue;
          }

          await this.executeSyncForProfile(activeRecord.business_profile_id, {
            trigger: 'scheduler',
          });
          executed += 1;
        }

        return {
          checked: profiles.length,
          executed,
          skipped,
          pausedExpiredToken,
        };
      }
    );

    if (!leaseOutcome.acquired) {
      return {
        checked: profiles.length,
        executed: 0,
        skipped: profiles.length,
        pausedExpiredToken: 0,
      };
    }
    return leaseOutcome.result;
  }

  /**
   * Runs a single atomically-locked sync for a profile.
   * Multiple concurrent callers for the same businessProfileId are deduplicated onto the single in-flight promise.
   */
  public async executeSyncForProfile(
    businessProfileId: string,
    options: {
      trigger: 'scheduler' | 'oauth_connect';
      idToken?: string;
    }
  ): Promise<GbpSyncExecutionResult> {
    // Coalesce concurrent requests for the same profile (zero duplicate API calls)
    const inflight = this.activeSyncPromises.get(businessProfileId);
    if (inflight) {
      return inflight;
    }

    const nowMs = this.nowFn();
    const record = this.store.get(businessProfileId);
    if (!record) {
      return {
        success: false,
        performanceSynced: false,
        errorMessage: 'GBP sync tracking profile not found.',
      };
    }

    // Atomic CAS lock acquisition — prevents simultaneous sync jobs
    const acquired = this.store.tryAcquireLock(businessProfileId, nowMs);
    if (!acquired) {
      return {
        success: false,
        performanceSynced: false,
        errorMessage: 'Sync already in progress for this Google Business Profile.',
      };
    }

    const runPromise = (async (): Promise<GbpSyncExecutionResult> => {
      try {
        const lockedRec = this.store.get(businessProfileId) || record;

        if (!this.executor) {
          this.store.releaseLockAndUpdate(
            businessProfileId,
            {
              sync_status: 'failed',
              last_error: 'GBP sync executor is not registered on the server.',
              next_sync_at: new Date(this.nowFn() + this.syncIntervalMs).toISOString(),
            },
            this.nowFn()
          );
          return {
            success: false,
            performanceSynced: false,
            errorMessage: 'GBP sync executor is not registered on the server.',
          };
        }

        if (!lockedRec.encrypted_credential) {
          const paused = this.store.releaseLockAndUpdate(
            businessProfileId,
            {
              sync_status: 'pending',
              token_expired: true,
              paused_reason: 'oauth_required',
              next_sync_at: new Date(this.nowFn() + this.syncIntervalMs).toISOString(),
            },
            this.nowFn()
          );
          if (paused && this.onStateChanged) {
            await this.onStateChanged(paused, options.idToken).catch(() => {});
          }
          return {
            success: false,
            performanceSynced: false,
            tokenRejected: true,
            errorMessage: 'Google Business Profile OAuth2 authorization required.',
          };
        }

        const decrypted = decryptCredential<{
          accessToken?: string;
          refreshToken?: string;
          email?: string;
          scope?: string;
          oauthClientId?: string;
        }>(
          lockedRec.encrypted_credential.encryptedPayload,
          lockedRec.encrypted_credential.iv,
          lockedRec.encrypted_credential.authTag
        );

        if (!decrypted?.accessToken) {
          const paused = this.store.releaseLockAndUpdate(
            businessProfileId,
            {
              sync_status: 'pending',
              token_expired: true,
              paused_reason: 'oauth_token_expired',
              next_sync_at: new Date(this.nowFn() + this.syncIntervalMs).toISOString(),
            },
            this.nowFn()
          );
          if (paused && this.onStateChanged) {
            await this.onStateChanged(paused, options.idToken).catch(() => {});
          }
          return {
            success: false,
            performanceSynced: false,
            tokenRejected: true,
            errorMessage: 'Stored Google OAuth2 credential is invalid.',
          };
        }

        // Invalidate credentials ONLY if minted by a different Google OAuth Client ID than the active workspace/env client
        const resolvedClientOverride = this.clientConfigResolver
          ? await this.clientConfigResolver(lockedRec.restaurant_id, options.idToken).catch(() => null)
          : null;
        if (isCredentialMismatchedWithActiveClient(decrypted.oauthClientId, resolvedClientOverride)) {
          const paused = this.store.releaseLockAndUpdate(
            businessProfileId,
            {
              encrypted_credential: null,
              sync_status: 'pending',
              token_expired: true,
              paused_reason: 'oauth_credentials_reset',
              last_error:
                'Google OAuth credentials were replaced. Re-authorize Google Business Profile with the active backend OAuth client to resume hourly sync.',
              next_sync_at: new Date(this.nowFn() + this.syncIntervalMs).toISOString(),
            },
            this.nowFn()
          );
          if (paused && this.onStateChanged) {
            await this.onStateChanged(paused, options.idToken).catch(() => {});
          }
          return {
            success: false,
            performanceSynced: false,
            tokenRejected: true,
            errorMessage: 'Stored Google OAuth credential belongs to a previous Client ID and was invalidated.',
          };
        }

        let activeAccessToken = decrypted.accessToken;
        let activeOAuthClientId = decrypted.oauthClientId;
        let expMs = Date.parse(lockedRec.encrypted_credential.expiresAt);
        const REFRESH_BUFFER_MS = 10 * 60 * 1000;

        if (Number.isNaN(expMs) || expMs <= this.nowFn() + REFRESH_BUFFER_MS) {
          if (decrypted.refreshToken && this.tokenRefresher) {
            try {
              const refreshed = await this.tokenRefresher({
                record: lockedRec,
                refreshToken: decrypted.refreshToken,
                googleEmail: decrypted.email || '',
                scope: decrypted.scope || '',
                oauthClientId: decrypted.oauthClientId,
                idToken: options.idToken,
              });
              activeAccessToken = refreshed.accessToken;
              activeOAuthClientId = refreshed.oauthClientId;
              expMs = refreshed.expiresAt.getTime();
              const retainedRefreshToken = refreshed.refreshToken || decrypted.refreshToken;
              const reEncrypted = encryptCredential({
                accessToken: refreshed.accessToken,
                ...(retainedRefreshToken ? { refreshToken: retainedRefreshToken } : {}),
                email: decrypted.email || '',
                scope: refreshed.scope || decrypted.scope || '',
                oauthClientId: refreshed.oauthClientId,
              });
              this.store.upsert({
                ...lockedRec,
                encrypted_credential: {
                  encryptedPayload: reEncrypted.encryptedPayload,
                  iv: reEncrypted.iv,
                  authTag: reEncrypted.authTag,
                  expiresAt: refreshed.expiresAt.toISOString(),
                  updatedAt: new Date(this.nowFn()).toISOString(),
                },
                token_expired: false,
                paused_reason: null,
                updated_at: new Date(this.nowFn()).toISOString(),
              });
            } catch (refreshErr: any) {
              const paused = this.store.releaseLockAndUpdate(
                businessProfileId,
                {
                  sync_status: 'pending',
                  token_expired: true,
                  paused_reason: 'oauth_token_expired',
                  last_error:
                    refreshErr?.message ||
                    'Google OAuth2 refresh token failed. Re-authorize Google Business Profile to resume hourly sync.',
                  next_sync_at: new Date(this.nowFn() + this.syncIntervalMs).toISOString(),
                },
                this.nowFn()
              );
              if (paused && this.onStateChanged) {
                await this.onStateChanged(paused, options.idToken).catch(() => {});
              }
              return {
                success: false,
                performanceSynced: false,
                tokenRejected: true,
                errorMessage: refreshErr?.message || 'Google OAuth2 token refresh failed.',
              };
            }
          } else if (Number.isNaN(expMs) || expMs <= this.nowFn()) {
            const paused = this.store.releaseLockAndUpdate(
              businessProfileId,
              {
                sync_status: 'pending',
                token_expired: true,
                paused_reason: 'oauth_token_expired',
                last_error: 'Google OAuth2 session expired. Reconnect on your next visit to auto-resume hourly sync.',
                next_sync_at: new Date(this.nowFn() + this.syncIntervalMs).toISOString(),
              },
              this.nowFn()
            );
            if (paused && this.onStateChanged) {
              await this.onStateChanged(paused, options.idToken).catch(() => {});
            }
            return {
              success: false,
              performanceSynced: false,
              tokenRejected: true,
              errorMessage: 'Google OAuth2 session expired.',
            };
          }
        }

        const execResult = await this.executor({
          record: lockedRec,
          accessToken: activeAccessToken,
          googleEmail: decrypted.email || '',
          oauthClientId: activeOAuthClientId,
          tokenExpiresAt: new Date(expMs),
          trigger: options.trigger,
          idToken: options.idToken,
        });

        const finishMs = this.nowFn();
        const finishIso = new Date(finishMs).toISOString();

        // Handle rejected / expired OAuth token (Confirmed Choice #3: pause & auto-resume on next authorized visit)
        if (execResult.tokenRejected) {
          const paused = this.store.releaseLockAndUpdate(
            businessProfileId,
            {
              sync_status: 'pending',
              token_expired: true,
              paused_reason: 'oauth_token_expired',
              retry_count: 0,
              last_error:
                execResult.errorMessage ||
                'Google OAuth2 session expired. Existing performance data is safe; reconnect to auto-resume hourly sync.',
              next_sync_at: new Date(finishMs + this.syncIntervalMs).toISOString(),
            },
            finishMs
          );
          if (paused && this.onStateChanged) {
            await this.onStateChanged(paused, options.idToken).catch(() => {});
          }
          return execResult;
        }

        // Handle HTTP 429 rate-limit exhaustion (Confirmed Choice #2: back off 60 minutes after 3 failed retries)
        if (execResult.rateLimited) {
          const backoffDurationMs = Math.max(
            this.rateLimitCooldownMs,
            execResult.retryAfterMs ?? 0
          );
          const nextWindowIso = new Date(finishMs + backoffDurationMs).toISOString();
          const finalRetries = Math.min(
            GBP_MAX_AUTO_RETRIES,
            Math.max(1, execResult.attemptsUsed ?? GBP_MAX_AUTO_RETRIES)
          );
          // Strictly preserve previously cached performance metrics!
          const updated = this.store.releaseLockAndUpdate(
            businessProfileId,
            {
              account_id: execResult.accountId || lockedRec.account_id,
              sync_status: 'rate_limited',
              retry_count: finalRetries,
              last_error: GBP_QUOTA_USER_MESSAGE,
              next_sync_at: nextWindowIso,
            },
            finishMs
          );
          if (updated && this.onStateChanged) {
            await this.onStateChanged(updated, options.idToken).catch(() => {});
          }
          return execResult;
        }

        // Handle successful sync (live performance data fetched & cached)
        if (execResult.success && execResult.performanceSynced) {
          const nextWindowIso = new Date(finishMs + this.syncIntervalMs).toISOString();
          const updated = this.store.releaseLockAndUpdate(
            businessProfileId,
            {
              account_id: execResult.accountId || lockedRec.account_id,
              last_successful_sync_at: finishIso,
              next_sync_at: nextWindowIso,
              sync_status: 'synced',
              retry_count: 0,
              last_error: null,
              token_expired: false,
              paused_reason: null,
              cached_performance: execResult.performanceMetrics ?? lockedRec.cached_performance,
              cached_place_name: execResult.placeName ?? lockedRec.cached_place_name,
              cached_completeness_score:
                execResult.completenessScore ?? lockedRec.cached_completeness_score,
            },
            finishMs
          );
          if (updated && this.onStateChanged) {
            await this.onStateChanged(updated, options.idToken).catch(() => {});
          }
          return execResult;
        }

        // Non-quota failure: preserve cached performance data & schedule next hourly attempt
        const nextWindowIso = new Date(finishMs + this.syncIntervalMs).toISOString();
        const failed = this.store.releaseLockAndUpdate(
          businessProfileId,
          {
            account_id: execResult.accountId || lockedRec.account_id,
            sync_status: 'failed',
            retry_count: Math.min(GBP_MAX_AUTO_RETRIES, execResult.attemptsUsed ?? 0),
            last_error: execResult.errorMessage || 'Google Business Profile synchronization failed.',
            next_sync_at: nextWindowIso,
          },
          finishMs
        );
        if (failed && this.onStateChanged) {
          await this.onStateChanged(failed, options.idToken).catch(() => {});
        }
        return execResult;
      } catch (err: any) {
        const finishMs = this.nowFn();
        const failed = this.store.releaseLockAndUpdate(
          businessProfileId,
          {
            sync_status: 'failed',
            last_error: err?.message || 'Unexpected GBP sync scheduler error.',
            next_sync_at: new Date(finishMs + this.syncIntervalMs).toISOString(),
          },
          finishMs
        );
        if (failed && this.onStateChanged) {
          await this.onStateChanged(failed, options.idToken).catch(() => {});
        }
        return {
          success: false,
          performanceSynced: false,
          errorMessage: err?.message || 'Unexpected GBP sync scheduler error.',
        };
      } finally {
        this.activeSyncPromises.delete(businessProfileId);
      }
    })();

    this.activeSyncPromises.set(businessProfileId, runPromise);
    return runPromise;
  }
}

export const gbpSyncManager = new GbpSyncManager();
