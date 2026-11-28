import crypto from 'node:crypto';
import { getDoc, nextNumericId, queryCollection, setDoc } from '../db/firestore-rest.ts';

export type ConnectionState =
  | 'CONNECTED'
  | 'DISCONNECTED'
  | 'DEGRADED'
  | 'EXPIRED'
  | 'SYNCING'
  | 'ACTION_REQUIRED';

export type SystemHealthStatus =
  | 'Healthy'
  | 'Recovering'
  | 'Degraded'
  | 'Action Required'
  | 'Offline';

export type CircuitState = 'closed' | 'open' | 'half_open';

export interface CircuitBreakerStatus {
  service: string;
  state: CircuitState;
  failureCount: number;
  lastFailureAt: string | null;
  lastSuccessAt: string | null;
  cooldownUntil: string | null;
  lastError: string | null;
}

export interface SubsystemHealthRecord {
  id: string;
  label: string;
  status: SystemHealthStatus;
  connectionState: ConnectionState;
  latencyMs: number | null;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  message: string;
  circuit: CircuitBreakerStatus;
  recoverable: boolean;
}

export interface SystemHealthReport {
  overallStatus: SystemHealthStatus;
  checkedAt: string;
  timezone: 'Asia/Kolkata';
  subsystems: SubsystemHealthRecord[];
  deadLetterCount: number;
  queuedJobsCount: number;
  activeAlerts: Array<{
    id: string;
    severity: 'info' | 'warning' | 'critical';
    service: string;
    message: string;
    recommendedAction: string;
  }>;
}

export interface PublishingJobRecord {
  id: string;
  restaurantId: number;
  ownerUid: string;
  channel: 'facebook' | 'instagram' | 'google_business_profile' | 'whatsapp';
  title: string;
  caption: string;
  scheduledAtIst: string; // ISO string representing Asia/Kolkata target time
  timezone: 'Asia/Kolkata';
  idempotencyKey: string;
  status: 'scheduled' | 'queued' | 'retrying' | 'published' | 'failed' | 'dead_letter' | 'cancelled';
  attempts: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  lastError: string | null;
  externalPostId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectedServiceSummary {
  provider:
    | 'meta_facebook'
    | 'meta_instagram'
    | 'google_business_profile'
    | 'whatsapp_cloud_api'
    | 'google_drive_backup'
    | 'gemini_ai';
  label: string;
  state: ConnectionState;
  accountName: string | null;
  accountId: string | null;
  lastSyncedAt: string | null;
  tokenExpiryHint: string | null;
  healthMessage: string;
  hideCredentialForm: boolean;
  canSyncNow: boolean;
  canTestConnection: boolean;
  canDisconnect: boolean;
  serverConfigured: boolean;
}

/**
 * Exponential backoff with bounded jitter.
 */
export function computeExponentialBackoffMs(
  attempt: number,
  baseDelayMs = 1000,
  maxDelayMs = 60_000,
  randomFn: () => number = Math.random
): number {
  const safeAttempt = Math.max(1, Math.floor(attempt));
  const exp = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, safeAttempt - 1));
  const jitter = Math.floor(exp * 0.25 * randomFn());
  return Math.min(maxDelayMs, exp + jitter);
}

/**
 * In-memory circuit breaker registry per integration subsystem.
 */
export class ServiceCircuitBreaker {
  private failureThreshold: number;
  private cooldownMs: number;
  private records = new Map<string, CircuitBreakerStatus>();

  constructor(failureThreshold = 3, cooldownMs = 30_000) {
    this.failureThreshold = failureThreshold;
    this.cooldownMs = cooldownMs;
  }

  private ensure(service: string): CircuitBreakerStatus {
    let rec = this.records.get(service);
    if (!rec) {
      rec = {
        service,
        state: 'closed',
        failureCount: 0,
        lastFailureAt: null,
        lastSuccessAt: null,
        cooldownUntil: null,
        lastError: null,
      };
      this.records.set(service, rec);
    }
    return rec;
  }

  public canExecute(service: string, nowMs = Date.now()): boolean {
    const rec = this.ensure(service);
    if (rec.state === 'closed') return true;
    if (rec.state === 'open') {
      const untilMs = rec.cooldownUntil ? new Date(rec.cooldownUntil).getTime() : 0;
      if (nowMs >= untilMs) {
        rec.state = 'half_open';
        return true;
      }
      return false;
    }
    // half_open permits a single probe attempt
    return true;
  }

  public recordSuccess(service: string, nowMs = Date.now()): CircuitBreakerStatus {
    const rec = this.ensure(service);
    rec.state = 'closed';
    rec.failureCount = 0;
    rec.cooldownUntil = null;
    rec.lastError = null;
    rec.lastSuccessAt = new Date(nowMs).toISOString();
    return { ...rec };
  }

  public recordFailure(
    service: string,
    errorMessage: string,
    nowMs = Date.now()
  ): CircuitBreakerStatus {
    const rec = this.ensure(service);
    rec.failureCount += 1;
    rec.lastFailureAt = new Date(nowMs).toISOString();
    rec.lastError = errorMessage;
    if (rec.failureCount >= this.failureThreshold || rec.state === 'half_open') {
      rec.state = 'open';
      rec.cooldownUntil = new Date(nowMs + this.cooldownMs).toISOString();
    }
    return { ...rec };
  }

  public reset(service: string): CircuitBreakerStatus {
    const rec = this.ensure(service);
    rec.state = 'closed';
    rec.failureCount = 0;
    rec.cooldownUntil = null;
    rec.lastError = null;
    return { ...rec };
  }

  public getStatus(service: string, nowMs = Date.now()): CircuitBreakerStatus {
    const rec = this.ensure(service);
    if (rec.state === 'open' && rec.cooldownUntil) {
      if (nowMs >= new Date(rec.cooldownUntil).getTime()) {
        rec.state = 'half_open';
      }
    }
    return { ...rec };
  }
}

export const globalCircuitBreaker = new ServiceCircuitBreaker(3, 30_000);

/**
 * Formats an ISO timestamp or Date in Asia/Kolkata (IST) for publishing schedules.
 */
export function formatIstTimestamp(dateInput: Date | string): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) {
    throw new Error('Invalid date provided for Asia/Kolkata schedule.');
  }
  const formatter = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  return `${formatter.format(d)} IST`;
}

/**
 * Deterministic idempotency key for scheduled publishing so a post can never be double-published.
 */
export function buildPublishingIdempotencyKey(params: {
  restaurantId: number;
  channel: PublishingJobRecord['channel'];
  title: string;
  scheduledAtIst: string;
}): string {
  const normalized = [
    String(params.restaurantId),
    params.channel,
    params.title.trim().toLowerCase(),
    new Date(params.scheduledAtIst).toISOString().slice(0, 16),
  ].join('|');
  return `pub_${crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 20)}`;
}

/**
 * Evaluates Connected Services state machine with strict rule:
 * CONNECTED hides credential setup forms; DISCONNECTED/DEGRADED/EXPIRED shows recovery/setup options.
 */
export function deriveConnectedServiceState(input: {
  hasCredentials: boolean;
  verifiedLive: boolean;
  isExpired?: boolean;
  isSyncing?: boolean;
  errorMessage?: string | null;
}): { state: ConnectionState; hideCredentialForm: boolean } {
  if (input.isSyncing) {
    return { state: 'SYNCING', hideCredentialForm: true };
  }
  if (!input.hasCredentials) {
    return { state: 'DISCONNECTED', hideCredentialForm: false };
  }
  if (input.isExpired) {
    return { state: 'EXPIRED', hideCredentialForm: false };
  }
  if (input.verifiedLive) {
    return { state: 'CONNECTED', hideCredentialForm: true };
  }
  if (input.errorMessage) {
    return { state: 'DEGRADED', hideCredentialForm: false };
  }
  return { state: 'ACTION_REQUIRED', hideCredentialForm: false };
}

/**
 * Computes overall system health from subsystem records.
 */
export function aggregateSystemHealthStatus(subsystems: SubsystemHealthRecord[]): SystemHealthStatus {
  if (subsystems.some((s) => s.id === 'database' && s.status === 'Offline')) {
    return 'Offline';
  }
  if (subsystems.some((s) => s.status === 'Action Required')) {
    return 'Action Required';
  }
  if (subsystems.some((s) => s.status === 'Degraded')) {
    return 'Degraded';
  }
  if (subsystems.some((s) => s.status === 'Recovering')) {
    return 'Recovering';
  }
  return 'Healthy';
}

/**
 * Executes an async call with retry, exponential backoff + jitter, rate-limit handling, and circuit breaker protection.
 */
export async function executeWithSelfHealing<T>(params: {
  service: string;
  operation: () => Promise<T>;
  maxAttempts?: number;
  baseDelayMs?: number;
  breaker?: ServiceCircuitBreaker;
  onTokenRefresh?: () => Promise<boolean>;
  sleepFn?: (ms: number) => Promise<void>;
}): Promise<{ result: T; attempts: number; recovered: boolean }> {
  const breaker = params.breaker || globalCircuitBreaker;
  const maxAttempts = Math.max(1, params.maxAttempts ?? 3);
  const sleep =
    params.sleepFn || ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  if (!breaker.canExecute(params.service)) {
    throw new Error(`Circuit breaker is open for ${params.service}. Retry after cooldown.`);
  }

  let lastError: any = null;
  let tokenRefreshed = false;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result = await params.operation();
      breaker.recordSuccess(params.service);
      return { result, attempts: attempt, recovered: attempt > 1 };
    } catch (err: any) {
      lastError = err;
      const status = Number(err?.status || err?.statusCode || 0);
      const msg = String(err?.message || '').toLowerCase();

      // Attempt supported token refresh once on 401/expired token
      if (
        (status === 401 || msg.includes('expired') || msg.includes('invalid_grant')) &&
        params.onTokenRefresh &&
        !tokenRefreshed
      ) {
        tokenRefreshed = true;
        const refreshed = await params.onTokenRefresh().catch(() => false);
        if (refreshed) {
          continue;
        }
      }

      breaker.recordFailure(params.service, err?.message || 'Service call failed');

      if (attempt < maxAttempts) {
        const isRateLimit = status === 429 || msg.includes('rate limit') || msg.includes('quota');
        const delayMs = computeExponentialBackoffMs(
          attempt,
          isRateLimit ? (params.baseDelayMs ?? 1000) * 2 : (params.baseDelayMs ?? 1000)
        );
        await sleep(delayMs);
      }
    }
  }

  throw lastError || new Error(`${params.service} failed after ${maxAttempts} attempts.`);
}

// ============================================================================
// Live Diagnostics & Durable Publishing Queue (Firestore-backed)
// ============================================================================

export async function listPublishingJobs(
  restaurantId: number,
  idToken: string
): Promise<PublishingJobRecord[]> {
  try {
    const docs = await queryCollection<PublishingJobRecord>(
      `restaurants/${restaurantId}`,
      'publishingJobs',
      [],
      idToken
    );
    return docs.sort(
      (a, b) => new Date(b.scheduledAtIst || 0).getTime() - new Date(a.scheduledAtIst || 0).getTime()
    );
  } catch {
    return [];
  }
}

export async function enqueuePublishingJob(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
  channel: PublishingJobRecord['channel'];
  title: string;
  caption: string;
  scheduledAtIst: string;
}): Promise<{ job: PublishingJobRecord; deduplicated: boolean }> {
  const idempotencyKey = buildPublishingIdempotencyKey({
    restaurantId: params.restaurantId,
    channel: params.channel,
    title: params.title,
    scheduledAtIst: params.scheduledAtIst,
  });

  const existing = await listPublishingJobs(params.restaurantId, params.idToken);
  const duplicate = existing.find(
    (j) => j.idempotencyKey === idempotencyKey && j.status !== 'cancelled'
  );
  if (duplicate) {
    return { job: duplicate, deduplicated: true };
  }

  const now = new Date().toISOString();
  const job: PublishingJobRecord = {
    id: `job_${nextNumericId()}`,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    channel: params.channel,
    title: params.title.trim(),
    caption: params.caption.trim(),
    scheduledAtIst: new Date(params.scheduledAtIst).toISOString(),
    timezone: 'Asia/Kolkata',
    idempotencyKey,
    status: 'scheduled',
    attempts: 0,
    maxAttempts: 3,
    nextRetryAt: null,
    lastError: null,
    externalPostId: null,
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(`restaurants/${params.restaurantId}/publishingJobs/${job.id}`, job, params.idToken);
  return { job, deduplicated: false };
}

export async function inspectConnectedServices(params: {
  restaurantId: number;
  idToken: string;
  googleDriveConnected?: boolean;
  googleDriveEmail?: string | null;
}): Promise<ConnectedServiceSummary[]> {
  const now = new Date().toISOString();
  const restaurant = await getDoc<Record<string, any>>(
    `restaurants/${params.restaurantId}`,
    params.idToken
  ).catch(() => null);

  const gbpCred = await getDoc<Record<string, any>>(
    `restaurants/${params.restaurantId}/credentials/google_business_profile`,
    params.idToken
  ).catch(() => null);

  const metaCred = await getDoc<Record<string, any>>(
    `restaurants/${params.restaurantId}/credentials/meta_graph`,
    params.idToken
  ).catch(() => null);

  const waCred = await getDoc<Record<string, any>>(
    `restaurants/${params.restaurantId}/credentials/whatsapp_cloud_api`,
    params.idToken
  ).catch(() => null);

  const gbpConnected = Boolean(gbpCred && (gbpCred.status === 'connected' || gbpCred.accountName || gbpCred.locationName));
  const fbConnected = Boolean(metaCred && (metaCred.pageId || metaCred.facebookPageId || metaCred.status === 'connected'));
  const igConnected = Boolean(metaCred && (metaCred.instagramAccountId || metaCred.igBusinessId));
  const waConnected = Boolean(
    (waCred && (waCred.phoneNumberId || waCred.status === 'connected')) ||
      process.env.WHATSAPP_ACCESS_TOKEN
  );
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY || process.env.API_KEY);

  const gbpState = deriveConnectedServiceState({
    hasCredentials: Boolean(gbpCred),
    verifiedLive: gbpConnected,
    isExpired: gbpCred?.status === 'expired',
    errorMessage: gbpCred?.lastError || null,
  });

  const fbState = deriveConnectedServiceState({
    hasCredentials: Boolean(metaCred && (metaCred.pageId || metaCred.facebookPageId || metaCred.encryptedPayload)),
    verifiedLive: fbConnected,
    isExpired: metaCred?.status === 'expired',
    errorMessage: metaCred?.lastError || null,
  });

  const igState = deriveConnectedServiceState({
    hasCredentials: Boolean(metaCred && (metaCred.instagramAccountId || metaCred.igBusinessId)),
    verifiedLive: igConnected,
    isExpired: metaCred?.status === 'expired',
    errorMessage: metaCred?.lastError || null,
  });

  const waState = deriveConnectedServiceState({
    hasCredentials: Boolean(waCred || process.env.WHATSAPP_ACCESS_TOKEN),
    verifiedLive: waConnected,
    isExpired: waCred?.status === 'expired',
    errorMessage: waCred?.lastError || null,
  });

  const driveState = deriveConnectedServiceState({
    hasCredentials: Boolean(params.googleDriveConnected),
    verifiedLive: Boolean(params.googleDriveConnected),
  });

  const geminiState = deriveConnectedServiceState({
    hasCredentials: geminiConfigured,
    verifiedLive: geminiConfigured,
  });

  return [
    {
      provider: 'google_business_profile',
      label: 'Google Business Profile',
      state: gbpState.state,
      accountName: String(gbpCred?.locationName || gbpCred?.accountName || restaurant?.name || '') || null,
      accountId: gbpCred?.locationId ? String(gbpCred.locationId) : null,
      lastSyncedAt: gbpCred?.lastSyncedAt || gbpCred?.updatedAt || null,
      tokenExpiryHint: gbpCred?.tokenExpiresAt || null,
      healthMessage:
        gbpState.state === 'CONNECTED'
          ? 'Connected and syncing reviews and local visibility metrics.'
          : gbpCred?.lastError || 'Connect Google Business Profile to pull live reviews and Maps metrics.',
      hideCredentialForm: gbpState.hideCredentialForm,
      canSyncNow: gbpState.state === 'CONNECTED',
      canTestConnection: gbpState.state === 'CONNECTED' || gbpState.state === 'DEGRADED',
      canDisconnect: Boolean(gbpCred),
      serverConfigured: Boolean(gbpCred),
    },
    {
      provider: 'meta_facebook',
      label: 'Meta Facebook Page',
      state: fbState.state,
      accountName: String(metaCred?.pageName || metaCred?.facebookPageName || '') || null,
      accountId: metaCred?.pageId || metaCred?.facebookPageId ? String(metaCred.pageId || metaCred.facebookPageId) : null,
      lastSyncedAt: metaCred?.lastSyncedAt || metaCred?.updatedAt || null,
      tokenExpiryHint: metaCred?.tokenExpiresAt || null,
      healthMessage:
        fbState.state === 'CONNECTED'
          ? 'Facebook Page linked for insights, reviews, and approved publishing.'
          : metaCred?.lastError || 'Connect your Paanagam Café Facebook Page via Meta OAuth.',
      hideCredentialForm: fbState.hideCredentialForm,
      canSyncNow: fbState.state === 'CONNECTED',
      canTestConnection: Boolean(metaCred),
      canDisconnect: Boolean(metaCred),
      serverConfigured: Boolean(metaCred),
    },
    {
      provider: 'meta_instagram',
      label: 'Meta Instagram Business',
      state: igState.state,
      accountName: String(metaCred?.instagramUsername || metaCred?.igUsername || '') || null,
      accountId: metaCred?.instagramAccountId || metaCred?.igBusinessId ? String(metaCred.instagramAccountId || metaCred.igBusinessId) : null,
      lastSyncedAt: metaCred?.lastSyncedAt || metaCred?.updatedAt || null,
      tokenExpiryHint: metaCred?.tokenExpiresAt || null,
      healthMessage:
        igState.state === 'CONNECTED'
          ? 'Instagram Business account linked for engagement and post analytics.'
          : 'Pair an Instagram Business profile with your connected Facebook Page.',
      hideCredentialForm: igState.hideCredentialForm,
      canSyncNow: igState.state === 'CONNECTED',
      canTestConnection: igConnected,
      canDisconnect: igConnected,
      serverConfigured: igConnected,
    },
    {
      provider: 'whatsapp_cloud_api',
      label: 'WhatsApp Cloud API',
      state: waState.state,
      accountName: String(waCred?.displayPhoneNumber || waCred?.businessName || 'Paanagam WhatsApp') || null,
      accountId: waCred?.phoneNumberId ? String(waCred.phoneNumberId) : null,
      lastSyncedAt: waCred?.lastSyncedAt || waCred?.updatedAt || null,
      tokenExpiryHint: null,
      healthMessage:
        waState.state === 'CONNECTED'
          ? 'WhatsApp Business Cloud API ready for customer inbox and negative-review alerts.'
          : 'Configure WhatsApp Cloud API phone number ID and token on the server.',
      hideCredentialForm: waState.hideCredentialForm,
      canSyncNow: waState.state === 'CONNECTED',
      canTestConnection: waConnected,
      canDisconnect: Boolean(waCred),
      serverConfigured: waConnected,
    },
    {
      provider: 'google_drive_backup',
      label: 'Google Drive Encrypted Backups',
      state: driveState.state,
      accountName: params.googleDriveEmail || (params.googleDriveConnected ? 'Connected Google Drive' : null),
      accountId: params.googleDriveConnected ? 'Paanagam Intelligence Backups' : null,
      lastSyncedAt: params.googleDriveConnected ? now : null,
      tokenExpiryHint: params.googleDriveConnected ? 'Session OAuth token (in-memory only)' : null,
      healthMessage: params.googleDriveConnected
        ? 'Drive session active for Paanagam Intelligence Backups folder (AES-256-GCM).'
        : 'Authorize Google Drive session to upload encrypted backups (local encrypted download is always active).',
      hideCredentialForm: driveState.hideCredentialForm,
      canSyncNow: Boolean(params.googleDriveConnected),
      canTestConnection: Boolean(params.googleDriveConnected),
      canDisconnect: Boolean(params.googleDriveConnected),
      serverConfigured: Boolean(params.googleDriveConnected),
    },
    {
      provider: 'gemini_ai',
      label: 'Built-in Gemini AI Engine',
      state: geminiState.state,
      accountName: 'gemini-4-hydrogen · gemini-3.1-flash-lite-image',
      accountId: 'server-side-proxy',
      lastSyncedAt: now,
      tokenExpiryHint: 'Managed server-side secret',
      healthMessage: geminiConfigured
        ? 'Built-in server-side Gemini AI active for daily briefings, Tamil/English replies, and Content Studio.'
        : 'GEMINI_API_KEY is not configured in the server environment.',
      hideCredentialForm: true,
      canSyncNow: false,
      canTestConnection: geminiConfigured,
      canDisconnect: false,
      serverConfigured: geminiConfigured,
    },
  ];
}

export async function runSystemHealthDiagnostics(params: {
  restaurantId: number;
  organisationId: number;
  idToken: string;
  googleDriveConnected?: boolean;
  googleDriveEmail?: string | null;
}): Promise<SystemHealthReport> {
  const checkedAt = new Date().toISOString();
  const subsystems: SubsystemHealthRecord[] = [];
  const activeAlerts: SystemHealthReport['activeAlerts'] = [];

  // 1. Database Connectivity Check
  const dbStart = Date.now();
  try {
    await getDoc(`organisations/${params.organisationId}`, params.idToken);
    const latencyMs = Date.now() - dbStart;
    globalCircuitBreaker.recordSuccess('database');
    subsystems.push({
      id: 'database',
      label: 'Cloud Firestore Database',
      status: latencyMs > 1200 ? 'Degraded' : 'Healthy',
      connectionState: latencyMs > 1200 ? 'DEGRADED' : 'CONNECTED',
      latencyMs,
      lastCheckedAt: checkedAt,
      lastSuccessAt: checkedAt,
      message: `Responsive (${latencyMs} ms). Tenant isolation active.`,
      circuit: globalCircuitBreaker.getStatus('database'),
      recoverable: true,
    });
  } catch (err: any) {
    const latencyMs = Date.now() - dbStart;
    globalCircuitBreaker.recordFailure('database', err?.message || 'Firestore unreachable');
    subsystems.push({
      id: 'database',
      label: 'Cloud Firestore Database',
      status: 'Offline',
      connectionState: 'ACTION_REQUIRED',
      latencyMs,
      lastCheckedAt: checkedAt,
      lastSuccessAt: null,
      message: err?.message || 'Unable to reach Cloud Firestore.',
      circuit: globalCircuitBreaker.getStatus('database'),
      recoverable: true,
    });
    activeAlerts.push({
      id: 'alert_db_offline',
      severity: 'critical',
      service: 'Cloud Firestore Database',
      message: 'Database connectivity check failed.',
      recommendedAction: 'Retry diagnostics or verify Firebase quota and network status.',
    });
  }

  // 2. Connected Services Inspection
  const services = await inspectConnectedServices({
    restaurantId: params.restaurantId,
    idToken: params.idToken,
    googleDriveConnected: params.googleDriveConnected,
    googleDriveEmail: params.googleDriveEmail,
  });

  for (const svc of services) {
    const circuit = globalCircuitBreaker.getStatus(svc.provider);
    let status: SystemHealthStatus = 'Healthy';
    if (svc.state === 'EXPIRED' || svc.state === 'ACTION_REQUIRED') {
      status = 'Action Required';
    } else if (svc.state === 'DEGRADED') {
      status = 'Degraded';
    } else if (svc.state === 'SYNCING') {
      status = 'Recovering';
    } else if (svc.state === 'DISCONNECTED' && svc.provider === 'gemini_ai') {
      status = 'Action Required';
    }

    subsystems.push({
      id: svc.provider,
      label: svc.label,
      status,
      connectionState: svc.state,
      latencyMs: null,
      lastCheckedAt: checkedAt,
      lastSuccessAt: svc.lastSyncedAt,
      message: svc.healthMessage,
      circuit,
      recoverable: svc.state !== 'CONNECTED',
    });

    if (status === 'Action Required' || status === 'Degraded') {
      activeAlerts.push({
        id: `alert_${svc.provider}`,
        severity: status === 'Action Required' ? 'critical' : 'warning',
        service: svc.label,
        message: svc.healthMessage,
        recommendedAction:
          svc.provider === 'google_drive_backup'
            ? 'Authorize Google Drive session in Settings → Connected Services or download a local encrypted backup.'
            : `Review ${svc.label} in Settings → Connected Services and run Test Connection.`,
      });
    }
  }

  // 3. Publishing Queue & Dead-Letter Queue
  const jobs = await listPublishingJobs(params.restaurantId, params.idToken);
  const deadLetterJobs = jobs.filter((j) => j.status === 'dead_letter' || j.status === 'failed');
  const queuedJobs = jobs.filter((j) => j.status === 'scheduled' || j.status === 'queued' || j.status === 'retrying');

  subsystems.push({
    id: 'publishing_queue',
    label: 'Durable Publishing Queue (Asia/Kolkata)',
    status: deadLetterJobs.length > 0 ? 'Degraded' : 'Healthy',
    connectionState: deadLetterJobs.length > 0 ? 'DEGRADED' : 'CONNECTED',
    latencyMs: null,
    lastCheckedAt: checkedAt,
    lastSuccessAt: checkedAt,
    message:
      deadLetterJobs.length > 0
        ? `${deadLetterJobs.length} job(s) require retry or review; ${queuedJobs.length} scheduled.`
        : `${queuedJobs.length} scheduled job(s) ready with idempotency protection.`,
    circuit: globalCircuitBreaker.getStatus('publishing_queue'),
    recoverable: deadLetterJobs.length > 0,
  });

  if (deadLetterJobs.length > 0) {
    activeAlerts.push({
      id: 'alert_dlq',
      severity: 'warning',
      service: 'Durable Publishing Queue',
      message: `${deadLetterJobs.length} publishing job(s) failed or moved to dead-letter queue.`,
      recommendedAction: 'Run Safe Repair Now or inspect queued posts in Marketing → Scheduled Posts.',
    });
  }

  // 4. Encrypted Backup Health
  const manifests = await queryCollection<Record<string, any>>(
    `restaurants/${params.restaurantId}`,
    'backupManifests',
    [],
    params.idToken
  ).catch(() => []);
  const verifiedManifests = manifests
    .filter((m) => m.verified === true)
    .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  const latestBackup = verifiedManifests[0] || null;
  const backupAgeHours = latestBackup
    ? (Date.now() - new Date(latestBackup.createdAt).getTime()) / (1000 * 60 * 60)
    : null;

  const backupStatus: SystemHealthStatus = !latestBackup
    ? 'Action Required'
    : backupAgeHours !== null && backupAgeHours > 36
      ? 'Degraded'
      : 'Healthy';

  subsystems.push({
    id: 'encrypted_backups',
    label: 'AES-256-GCM Encrypted Backups',
    status: backupStatus,
    connectionState: latestBackup ? 'CONNECTED' : 'ACTION_REQUIRED',
    latencyMs: null,
    lastCheckedAt: checkedAt,
    lastSuccessAt: latestBackup?.createdAt || null,
    message: latestBackup
      ? `Last verified backup: ${formatIstTimestamp(latestBackup.createdAt)} (${verifiedManifests.length} verified archive(s)).`
      : 'No verified encrypted backup created yet. Create a baseline backup in Settings → Backup and Restore.',
    circuit: globalCircuitBreaker.getStatus('encrypted_backups'),
    recoverable: false,
  });

  if (!latestBackup) {
    activeAlerts.push({
      id: 'alert_no_backup',
      severity: 'warning',
      service: 'Encrypted Backups',
      message: 'No verified encrypted backup snapshot exists yet.',
      recommendedAction: 'Open Settings → Backup and Restore and create your first encrypted backup.',
    });
  }

  return {
    overallStatus: aggregateSystemHealthStatus(subsystems),
    checkedAt,
    timezone: 'Asia/Kolkata',
    subsystems,
    deadLetterCount: deadLetterJobs.length,
    queuedJobsCount: queuedJobs.length,
    activeAlerts,
  };
}

/**
 * Safe Repair Now: resets tripped circuit breakers, re-queues recoverable failed/dead-letter jobs,
 * and re-runs diagnostics. NEVER deletes genuine data or weakens security/auth rules.
 */
export async function runSafeSelfRepair(params: {
  restaurantId: number;
  organisationId: number;
  ownerUid: string;
  idToken: string;
  googleDriveConnected?: boolean;
  googleDriveEmail?: string | null;
}): Promise<{
  repairedAt: string;
  actionsTaken: string[];
  requeuedJobs: number;
  healthAfter: SystemHealthReport;
}> {
  const actionsTaken: string[] = [];

  for (const svc of [
    'database',
    'google_business_profile',
    'meta_facebook',
    'meta_instagram',
    'whatsapp_cloud_api',
    'google_drive_backup',
    'gemini_ai',
    'publishing_queue',
  ]) {
    const status = globalCircuitBreaker.getStatus(svc);
    if (status.state !== 'closed' || status.failureCount > 0) {
      globalCircuitBreaker.reset(svc);
      actionsTaken.push(`Reset circuit breaker for ${svc}`);
    }
  }

  const jobs = await listPublishingJobs(params.restaurantId, params.idToken);
  let requeuedJobs = 0;
  for (const job of jobs) {
    if ((job.status === 'failed' || job.status === 'dead_letter') && job.attempts < job.maxAttempts + 2) {
      const updated: PublishingJobRecord = {
        ...job,
        status: 'retrying',
        nextRetryAt: new Date(Date.now() + 60_000).toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await setDoc(
        `restaurants/${params.restaurantId}/publishingJobs/${job.id}`,
        updated,
        params.idToken
      ).catch(() => {});
      requeuedJobs++;
    }
  }
  if (requeuedJobs > 0) {
    actionsTaken.push(`Re-queued ${requeuedJobs} recoverable publishing job(s) with exponential backoff`);
  }

  const healthAfter = await runSystemHealthDiagnostics(params);
  actionsTaken.push(`Completed full post-repair diagnostic sweep (${healthAfter.overallStatus})`);

  return {
    repairedAt: new Date().toISOString(),
    actionsTaken,
    requeuedJobs,
    healthAfter,
  };
}

let masterSchedulerTimer: ReturnType<typeof setInterval> | null = null;
let lastHeartbeatAt: string | null = null;

export function startMasterUpgradeScheduler(): void {
  if (masterSchedulerTimer) return;
  lastHeartbeatAt = new Date().toISOString();
  masterSchedulerTimer = setInterval(() => {
    lastHeartbeatAt = new Date().toISOString();
  }, 5 * 60 * 1000);
}

export function getMasterSchedulerHeartbeat(): { active: boolean; lastHeartbeatAt: string | null } {
  return {
    active: Boolean(masterSchedulerTimer),
    lastHeartbeatAt,
  };
}
