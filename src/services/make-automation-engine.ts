/**
 * Paanagam Intelligence — Make.com External Automation & Social Post Writer Engine
 *
 * Replaces Metricool dependencies while preserving Firebase as the authoritative data source
 * and Paanagam Intelligence as the central controller.
 *
 * Core Guarantees:
 *   1. Make Free Plan compliance: monitors 1,000 credits/month & max 2 active scenarios,
 *      uses event-driven webhooks to minimize credit burn, and reports paid-plan boundaries
 *      instead of enabling billing.
 *   2. Strict authority boundary: Make may ONLY run authorized social publishing & analytics
 *      workflows. Any attempt to write POS, Website, or SOP records is rejected (403).
 *   3. Human approval gate: unapproved/rejected queue items CANNOT be dispatched to Make.
 *   4. Idempotency & retry safety: unique jobId, deterministic idempotency keys preventing
 *      duplicate live publishing, HMAC-SHA256 + timing-safe webhook/callback verification,
 *      and hard maxRetries = 3 cap.
 *   5. Safe testing: supports dry-run payloads (`dryRun: true`) end-to-end without publishing
 *      real social posts.
 */

import crypto from 'node:crypto';
import net from 'node:net';
import { GoogleGenAI, Type } from '@google/genai';
import { DEFAULT_PBOS_OUTLET_ID } from '../lib/pbos-rbac.ts';
import {
  decryptCredential,
  encryptCredential,
  type EncryptedCredentialRecord,
} from '../lib/crypto.ts';
import {
  PBOS_FIRESTORE_COLLECTIONS as C,
  PbosPersistenceError,
  resolvePbosPersistenceAdapter,
  type PbosPersistenceAdapter,
} from './pbos-firestore-store.ts';
import {
  OFFICIAL_VALAYAPATTY_IDENTITY,
  VALAYAPATTY_CANONICAL_URL,
} from './public-landing-service.ts';
import { socialIntelligenceRepo } from './social-intelligence-repository.ts';

export const MAKE_GEMINI_MODEL = 'gemini-4-hydrogen';

export const MAKE_FREE_PLAN_LIMITS = {
  planName: 'Make Free Plan',
  monthlyCreditsLimit: 1000,
  maxActiveScenarios: 2,
  minPollingIntervalMinutes: 15,
  creditsPerEventPublishEstimate: 6,
  creditsPerAnalyticsSyncEstimate: 4,
} as const;

export type MakeAuthMode = 'hmac_and_bearer' | 'header_token' | 'hmac_sha256';
export type MakeScenarioStatus = 'not_configured' | 'draft' | 'active' | 'paused' | 'error';
export type MakePublishPlatform = 'facebook' | 'instagram' | 'google_business';
export type MakeJobStatus =
  | 'queued'
  | 'dispatched'
  | 'dry_run_passed'
  | 'succeeded'
  | 'failed'
  | 'blocked';

export interface MakeAutomationConfigRecord {
  id: string;
  outletId: string;
  webhookUrl: string;
  analyticsWebhookUrl: string;
  authMode: MakeAuthMode;
  encryptedAuthToken: EncryptedCredentialRecord | null;
  authTokenPreview: string | null;
  callbackSecretHash: string | null;
  callbackSecretPreview: string | null;
  encryptedCallbackSecret: EncryptedCredentialRecord | null;
  scenarioId: string;
  scenarioName: string;
  scenarioStatus: MakeScenarioStatus;
  activeScenariosCount: number;
  analyticsScenarioActive: boolean;
  autoDaily6AmIstEnabled: boolean;
  preferredDailyLanguage: 'bilingual' | 'ta' | 'en' | 'tanglish';
  defaultTargetPlatforms: MakePublishPlatform[];
  creditsMonthKey: string;
  creditsUsedThisMonth: number;
  lastSuccessfulExecutionAt: string | null;
  lastSuccessfulJobId: string | null;
  lastDailyBatchIstDate: string | null;
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
  updatedByUid: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicMakeAutomationConfig {
  id: string;
  outletId: string;
  webhookConfigured: boolean;
  webhookUrlMasked: string | null;
  webhookUrl: string;
  analyticsWebhookUrl: string;
  authMode: MakeAuthMode;
  hasWebhookAuthToken: boolean;
  authTokenPreview: string | null;
  hasCallbackSecret: boolean;
  callbackSecretPreview: string | null;
  scenarioId: string;
  scenarioName: string;
  scenarioStatus: MakeScenarioStatus;
  activeScenariosCount: number;
  analyticsScenarioActive: boolean;
  autoDaily6AmIstEnabled: boolean;
  preferredDailyLanguage: 'bilingual' | 'ta' | 'en' | 'tanglish';
  defaultTargetPlatforms: MakePublishPlatform[];
  freeTier: {
    planName: string;
    creditsMonthKey: string;
    creditsUsedThisMonth: number;
    monthlyCreditsLimit: number;
    creditsRemaining: number;
    usagePct: number;
    activeScenariosCount: number;
    maxActiveScenarios: number;
    minPollingIntervalMinutes: number;
    paidPlanRequiredFeatures: string[];
  };
  lastSuccessfulExecutionAt: string | null;
  lastSuccessfulJobId: string | null;
  lastDailyBatchIstDate: string | null;
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
  updatedAt: string;
}

export interface MakeExecutionJobRecord {
  jobId: string;
  outletId: string;
  idempotencyKey: string;
  jobType: 'connection_test' | 'social_publish' | 'analytics_collect' | 'daily_6am_batch';
  contentQueueItemId: string | null;
  status: MakeJobStatus;
  dryRun: boolean;
  targetPlatforms: MakePublishPlatform[];
  scheduledForIst: string | null;
  httpStatus: number | null;
  postIds: Partial<Record<MakePublishPlatform, string>>;
  creditsEstimated: number;
  creditsReported: number | null;
  retryCount: number;
  maxRetries: number;
  errorMessage: string | null;
  payloadSummary: string;
  actorUid: string;
  callbackReceivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface MakeAnalyticsSnapshotRecord {
  id: string;
  outletId: string;
  contentQueueItemId: string | null;
  jobId: string | null;
  platform: MakePublishPlatform;
  externalPostId: string;
  language: 'ta' | 'en' | 'tanglish' | 'bilingual';
  hookUsed: string | null;
  topicOrTheme: string | null;
  postedHourIst: number | null;
  impressions: number;
  reach: number;
  likes: number;
  comments: number;
  shares: number;
  clicks: number;
  engagementTotal: number;
  engagementRatePct: number | null;
  collectedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ContentPerformanceInsights {
  hasObservedData: boolean;
  totalPostsAnalyzed: number;
  totalObservedReach: number;
  totalObservedEngagements: number;
  topLanguage: 'bilingual' | 'ta' | 'en' | 'tanglish';
  topPlatform: MakePublishPlatform | null;
  bestIstWindows: string[];
  winningHooks: string[];
  topThemes: string[];
  promptGuidanceSummary: string;
}

export interface SocialPostWriterOutput {
  title: string;
  hook: string;
  alternativeHooks: string[];
  captionOrBody: string;
  cta: string;
  hashtags: string[];
  imagePrompt: string;
  videoScript: string;
  analyticsAppliedSummary: string;
}

export interface MakeQueueItemContract {
  id: string;
  outletId: string;
  kind:
    | 'social_post'
    | 'voice_qa'
    | 'geo_faq'
    | 'reply_draft'
    | 'make_scheduled_post'
    | 'retention_offer_draft';
  channel:
    | 'instagram'
    | 'facebook'
    | 'google_business'
    | 'whatsapp'
    | 'website_faq'
    | 'make_router';
  language: 'ta' | 'en' | 'tanglish' | 'bilingual';
  title: string;
  hook?: string | null;
  alternativeHooks?: string[];
  captionOrBody: string;
  cta?: string | null;
  hashtags: string[];
  imagePrompt?: string | null;
  videoScript?: string | null;
  analyticsAppliedSummary?: string | null;
  scheduledForIst?: string | null;
  targetPlatforms?: MakePublishPlatform[];
  makeJobId?: string | null;
  lastDryRunJobId?: string | null;
  lastDryRunAt?: string | null;
  publishedPostIds?: Partial<Record<MakePublishPlatform, string>> | null;
  publishedAt?: string | null;
  dailyBatchIstDate?: string | null;
  approvalStatus: 'pending_human_approval' | 'approved_ready' | 'rejected' | 'published';
  requiresHumanApproval: true;
  approvedByUid: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  generatedByModel: string;
  createdAt: string;
  updatedAt: string;
}

const FORBIDDEN_DOMAIN_KEYWORDS = [
  'pos',
  'bill',
  'bills',
  'pbosbills',
  'inventory',
  'pbosinventory',
  'stock',
  'possettings',
  'website',
  'storefront',
  'orders',
  'pbosorders',
  'sop',
  'pbossops',
  'recipe',
  'pbosrecipes',
  'shift',
  'journal',
  'gst',
  'bank',
];

export function getIstDateParts(date = new Date()): {
  istDate: string;
  istMonthKey: string;
  istHour: number;
  istMinute: number;
  isoTimestamp: string;
} {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const map = new Map(parts.map((p) => [p.type, p.value]));
  const year = map.get('year') || '2026';
  const month = map.get('month') || '01';
  const day = map.get('day') || '01';
  const hourRaw = Number(map.get('hour') || '0');
  const istHour = hourRaw === 24 ? 0 : hourRaw;
  const istMinute = Number(map.get('minute') || '0');
  return {
    istDate: `${year}-${month}-${day}`,
    istMonthKey: `${year}-${month}`,
    istHour,
    istMinute,
    isoTimestamp: date.toISOString(),
  };
}

export function validateMakeWebhookUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl: string;
  reason?: string;
} {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: true, normalizedUrl: '' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalizedUrl: '', reason: 'Invalid Make Webhook URL format. Use full https:// URL.' };
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) {
    return { valid: false, normalizedUrl: '', reason: 'Only https:// (or http:// in test) URLs are allowed.' };
  }

  const host = parsed.hostname.toLowerCase();
  const allowLocalForTest = process.env.PBOS_ALLOW_LOCALHOST_AUDIT_FOR_TESTS === '1';

  if (!allowLocalForTest) {
    if (parsed.protocol !== 'https:') {
      return { valid: false, normalizedUrl: '', reason: 'Production Make webhooks must use https://.' };
    }
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal'
    ) {
      return { valid: false, normalizedUrl: '', reason: `Private or local host '${host}' is blocked.` };
    }
    if (net.isIP(host)) {
      if (
        host === '127.0.0.1' ||
        host === '::1' ||
        host.startsWith('10.') ||
        host.startsWith('192.168.') ||
        host.startsWith('169.254.') ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
        host.startsWith('fc') ||
        host.startsWith('fd')
      ) {
        return { valid: false, normalizedUrl: '', reason: `Private IP '${host}' is blocked for SSRF protection.` };
      }
    }
  }

  return { valid: true, normalizedUrl: parsed.toString() };
}

function maskSecret(secret: string): string {
  const s = String(secret || '').trim();
  if (!s) return '';
  if (s.length <= 6) return '***';
  return `${s.slice(0, 4)}****${s.slice(-4)}`;
}

function maskWebhookUrl(url: string): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts.length === 0) return `${u.origin}/`;
    const tail = parts[parts.length - 1];
    const maskedTail = tail.length > 8 ? `${tail.slice(0, 4)}...${tail.slice(-4)}` : '****';
    const prefix = parts.slice(0, -1).join('/');
    return `${u.origin}/${prefix ? `${prefix}/` : ''}${maskedTail}`;
  } catch {
    return null;
  }
}

function hashSecretSha256(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

function timingSafeEqualsHexOrUtf8(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyMakeWorkflowScope(payload: Record<string, any>): {
  allowed: boolean;
  reason?: string;
} {
  const workflowType = String(
    payload?.workflowType || payload?.workflow || payload?.event || 'social_publish'
  )
    .trim()
    .toLowerCase();
  const allowedWorkflows = new Set([
    'social_publish',
    'content_publish_result',
    'analytics_collect',
    'connection_test',
    'paanagam.make.connection_test',
  ]);
  if (!allowedWorkflows.has(workflowType)) {
    return {
      allowed: false,
      reason: `Unauthorized Make workflow '${workflowType}'. Make may only execute social_publish or analytics_collect workflows.`,
    };
  }

  const targetCandidates = [
    payload?.targetDomain,
    payload?.targetModule,
    payload?.targetCollection,
    payload?.collection,
    ...(Array.isArray(payload?.collections) ? payload.collections : []),
  ]
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());

  for (const target of targetCandidates) {
    if (FORBIDDEN_DOMAIN_KEYWORDS.some((kw) => target === kw || target.includes(kw))) {
      return {
        allowed: false,
        reason: `Security boundary violation: Make cannot overwrite or mutate POS, Website, or SOP data ('${target}').`,
      };
    }
  }

  return { allowed: true };
}

function normalizeOutletId(raw?: string): string {
  return String(raw || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase() || DEFAULT_PBOS_OUTLET_ID;
}

function defaultMakeConfig(outletId: string): MakeAutomationConfigRecord {
  const { istMonthKey, isoTimestamp } = getIstDateParts();
  const envUrl = validateMakeWebhookUrl(process.env.MAKE_WEBHOOK_URL || '').normalizedUrl;
  const envAuthToken = String(process.env.MAKE_WEBHOOK_AUTH_TOKEN || '').trim();
  const envCallbackSecret = String(process.env.MAKE_CALLBACK_SECRET || '').trim();

  return {
    id: outletId,
    outletId,
    webhookUrl: envUrl,
    analyticsWebhookUrl: '',
    authMode: 'hmac_and_bearer',
    encryptedAuthToken: envAuthToken ? encryptCredential({ token: envAuthToken }) : null,
    authTokenPreview: envAuthToken ? maskSecret(envAuthToken) : null,
    callbackSecretHash: envCallbackSecret ? hashSecretSha256(envCallbackSecret) : null,
    callbackSecretPreview: envCallbackSecret ? maskSecret(envCallbackSecret) : null,
    encryptedCallbackSecret: envCallbackSecret
      ? encryptCredential({ secret: envCallbackSecret })
      : null,
    scenarioId: '',
    scenarioName: 'Paanagam Social Publish Router (FB + IG + GBP)',
    scenarioStatus: envUrl ? 'draft' : 'not_configured',
    activeScenariosCount: envUrl ? 1 : 0,
    analyticsScenarioActive: false,
    autoDaily6AmIstEnabled: true,
    preferredDailyLanguage: 'bilingual',
    defaultTargetPlatforms: ['facebook', 'instagram', 'google_business'],
    creditsMonthKey: istMonthKey,
    creditsUsedThisMonth: 0,
    lastSuccessfulExecutionAt: null,
    lastSuccessfulJobId: null,
    lastDailyBatchIstDate: null,
    lastErrorAt: null,
    lastErrorMessage: null,
    updatedByUid: null,
    createdAt: isoTimestamp,
    updatedAt: isoTimestamp,
  };
}

function normalizeMonthCredits(cfg: MakeAutomationConfigRecord): MakeAutomationConfigRecord {
  const { istMonthKey } = getIstDateParts();
  if (cfg.creditsMonthKey !== istMonthKey) {
    return {
      ...cfg,
      creditsMonthKey: istMonthKey,
      creditsUsedThisMonth: 0,
    };
  }
  return cfg;
}

export async function getOrCreateMakeConfig(params: {
  outletId?: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<MakeAutomationConfigRecord> {
  const outletId = normalizeOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const existing = await adapter
    .getDoc<MakeAutomationConfigRecord>(C.makeConfig, outletId)
    .catch(() => null);
  if (existing) {
    return normalizeMonthCredits(existing);
  }
  return defaultMakeConfig(outletId);
}

export function sanitizeMakeConfigForClient(
  cfg: MakeAutomationConfigRecord
): PublicMakeAutomationConfig {
  const normalized = normalizeMonthCredits(cfg);
  const used = Math.max(0, Number(normalized.creditsUsedThisMonth || 0));
  const limit = MAKE_FREE_PLAN_LIMITS.monthlyCreditsLimit;
  const remaining = Math.max(0, limit - used);
  const usagePct = Math.min(100, Math.round((used / limit) * 100));

  const paidPlanRequiredFeatures: string[] = [];
  if (normalized.activeScenariosCount > MAKE_FREE_PLAN_LIMITS.maxActiveScenarios) {
    paidPlanRequiredFeatures.push(
      `Active scenarios (${normalized.activeScenariosCount}) exceed Make Free Plan limit (${MAKE_FREE_PLAN_LIMITS.maxActiveScenarios}). Core/Pro plan required for 3+ concurrent active scenarios.`
    );
  }
  if (used >= limit) {
    paidPlanRequiredFeatures.push(
      `Monthly Make credit budget (${limit} ops/month) reached. Additional executions require next monthly reset or paid Make plan upgrade (billing NOT auto-enabled).`
    );
  }

  return {
    id: normalized.id,
    outletId: normalized.outletId,
    webhookConfigured: Boolean(normalized.webhookUrl),
    webhookUrlMasked: maskWebhookUrl(normalized.webhookUrl),
    webhookUrl: normalized.webhookUrl,
    analyticsWebhookUrl: normalized.analyticsWebhookUrl,
    authMode: normalized.authMode,
    hasWebhookAuthToken: Boolean(normalized.encryptedAuthToken || process.env.MAKE_WEBHOOK_AUTH_TOKEN),
    authTokenPreview: normalized.authTokenPreview,
    hasCallbackSecret: Boolean(normalized.callbackSecretHash || process.env.MAKE_CALLBACK_SECRET),
    callbackSecretPreview: normalized.callbackSecretPreview,
    scenarioId: normalized.scenarioId,
    scenarioName: normalized.scenarioName,
    scenarioStatus: normalized.scenarioStatus,
    activeScenariosCount: normalized.activeScenariosCount,
    analyticsScenarioActive: normalized.analyticsScenarioActive,
    autoDaily6AmIstEnabled: normalized.autoDaily6AmIstEnabled,
    preferredDailyLanguage: normalized.preferredDailyLanguage,
    defaultTargetPlatforms: normalized.defaultTargetPlatforms,
    freeTier: {
      planName: MAKE_FREE_PLAN_LIMITS.planName,
      creditsMonthKey: normalized.creditsMonthKey,
      creditsUsedThisMonth: used,
      monthlyCreditsLimit: limit,
      creditsRemaining: remaining,
      usagePct,
      activeScenariosCount: normalized.activeScenariosCount,
      maxActiveScenarios: MAKE_FREE_PLAN_LIMITS.maxActiveScenarios,
      minPollingIntervalMinutes: MAKE_FREE_PLAN_LIMITS.minPollingIntervalMinutes,
      paidPlanRequiredFeatures,
    },
    lastSuccessfulExecutionAt: normalized.lastSuccessfulExecutionAt,
    lastSuccessfulJobId: normalized.lastSuccessfulJobId,
    lastDailyBatchIstDate: normalized.lastDailyBatchIstDate,
    lastErrorAt: normalized.lastErrorAt,
    lastErrorMessage: normalized.lastErrorMessage,
    updatedAt: normalized.updatedAt,
  };
}

export async function updateMakeAutomationConfig(params: {
  outletId?: string;
  actorUid: string;
  patch: {
    webhookUrl?: string;
    analyticsWebhookUrl?: string;
    authMode?: MakeAuthMode;
    webhookAuthToken?: string;
    rotateCallbackSecret?: boolean;
    scenarioId?: string;
    scenarioName?: string;
    scenarioStatus?: MakeScenarioStatus;
    activeScenariosCount?: number;
    analyticsScenarioActive?: boolean;
    autoDaily6AmIstEnabled?: boolean;
    preferredDailyLanguage?: 'bilingual' | 'ta' | 'en' | 'tanglish';
    defaultTargetPlatforms?: MakePublishPlatform[];
  };
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<{
  config: PublicMakeAutomationConfig;
  issuedCallbackSecretOnce?: string;
  paidPlanWarning?: string;
}> {
  const outletId = normalizeOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const current = await getOrCreateMakeConfig({ outletId, adapter, idToken: params.idToken });

  let nextWebhookUrl = current.webhookUrl;
  if (params.patch.webhookUrl !== undefined) {
    const check = validateMakeWebhookUrl(params.patch.webhookUrl);
    if (!check.valid) {
      throw new PbosPersistenceError('INVALID_MAKE_WEBHOOK_URL', check.reason || 'Invalid webhook URL.', 400);
    }
    nextWebhookUrl = check.normalizedUrl;
  }

  let nextAnalyticsUrl = current.analyticsWebhookUrl;
  if (params.patch.analyticsWebhookUrl !== undefined) {
    const check = validateMakeWebhookUrl(params.patch.analyticsWebhookUrl);
    if (!check.valid) {
      throw new PbosPersistenceError(
        'INVALID_MAKE_ANALYTICS_URL',
        check.reason || 'Invalid analytics webhook URL.',
        400
      );
    }
    nextAnalyticsUrl = check.normalizedUrl;
  }

  let nextEncryptedToken = current.encryptedAuthToken;
  let nextAuthTokenPreview = current.authTokenPreview;
  if (typeof params.patch.webhookAuthToken === 'string' && params.patch.webhookAuthToken.trim()) {
    const trimmed = params.patch.webhookAuthToken.trim();
    nextEncryptedToken = encryptCredential({ token: trimmed });
    nextAuthTokenPreview = maskSecret(trimmed);
  }

  let nextCallbackSecretHash = current.callbackSecretHash;
  let nextCallbackSecretPreview = current.callbackSecretPreview;
  let nextEncryptedCallbackSecret = current.encryptedCallbackSecret;
  let issuedCallbackSecretOnce: string | undefined;

  if (params.patch.rotateCallbackSecret || (!nextCallbackSecretHash && nextWebhookUrl)) {
    const generated = `pmk_${crypto.randomBytes(24).toString('hex')}`;
    nextCallbackSecretHash = hashSecretSha256(generated);
    nextCallbackSecretPreview = maskSecret(generated);
    nextEncryptedCallbackSecret = encryptCredential({ secret: generated });
    issuedCallbackSecretOnce = generated;
  }

  const nextActiveScenariosCount =
    params.patch.activeScenariosCount !== undefined
      ? Math.max(0, Math.min(10, Math.round(Number(params.patch.activeScenariosCount))))
      : params.patch.analyticsScenarioActive !== undefined
        ? (nextWebhookUrl ? 1 : 0) + (params.patch.analyticsScenarioActive ? 1 : 0)
        : current.activeScenariosCount || (nextWebhookUrl ? 1 : 0);

  let paidPlanWarning: string | undefined;
  let effectiveActiveCount = nextActiveScenariosCount;
  if (nextActiveScenariosCount > MAKE_FREE_PLAN_LIMITS.maxActiveScenarios) {
    paidPlanWarning = `Make Free Plan permits at most ${MAKE_FREE_PLAN_LIMITS.maxActiveScenarios} active scenarios. Paid Make Core/Pro plan is required for ${nextActiveScenariosCount} scenarios; billing upgrade is NOT enabled automatically.`;
    effectiveActiveCount = MAKE_FREE_PLAN_LIMITS.maxActiveScenarios;
  }

  const nextPlatforms = Array.isArray(params.patch.defaultTargetPlatforms)
    ? params.patch.defaultTargetPlatforms.filter((p): p is MakePublishPlatform =>
        ['facebook', 'instagram', 'google_business'].includes(p)
      )
    : current.defaultTargetPlatforms;

  const requestedStatus = params.patch.scenarioStatus;
  const nextStatus: MakeScenarioStatus = !nextWebhookUrl
    ? 'not_configured'
    : requestedStatus && ['not_configured', 'draft', 'active', 'paused', 'error'].includes(requestedStatus)
      ? requestedStatus
      : current.scenarioStatus === 'not_configured'
        ? 'draft'
        : current.scenarioStatus;

  const nowIso = new Date().toISOString();
  const next: MakeAutomationConfigRecord = {
    ...current,
    webhookUrl: nextWebhookUrl,
    analyticsWebhookUrl: nextAnalyticsUrl,
    authMode:
      params.patch.authMode &&
      ['hmac_and_bearer', 'header_token', 'hmac_sha256'].includes(params.patch.authMode)
        ? params.patch.authMode
        : current.authMode,
    encryptedAuthToken: nextEncryptedToken,
    authTokenPreview: nextAuthTokenPreview,
    callbackSecretHash: nextCallbackSecretHash,
    callbackSecretPreview: nextCallbackSecretPreview,
    encryptedCallbackSecret: nextEncryptedCallbackSecret,
    scenarioId:
      params.patch.scenarioId !== undefined
        ? String(params.patch.scenarioId).trim().slice(0, 80)
        : current.scenarioId,
    scenarioName:
      params.patch.scenarioName !== undefined
        ? String(params.patch.scenarioName).trim().slice(0, 140) || current.scenarioName
        : current.scenarioName,
    scenarioStatus: nextStatus,
    activeScenariosCount: effectiveActiveCount,
    analyticsScenarioActive:
      params.patch.analyticsScenarioActive !== undefined
        ? Boolean(params.patch.analyticsScenarioActive)
        : current.analyticsScenarioActive,
    autoDaily6AmIstEnabled:
      params.patch.autoDaily6AmIstEnabled !== undefined
        ? Boolean(params.patch.autoDaily6AmIstEnabled)
        : current.autoDaily6AmIstEnabled,
    preferredDailyLanguage:
      params.patch.preferredDailyLanguage &&
      ['bilingual', 'ta', 'en', 'tanglish'].includes(params.patch.preferredDailyLanguage)
        ? params.patch.preferredDailyLanguage
        : current.preferredDailyLanguage,
    defaultTargetPlatforms:
      nextPlatforms.length > 0 ? nextPlatforms : ['facebook', 'instagram', 'google_business'],
    updatedByUid: params.actorUid,
    updatedAt: nowIso,
  };

  await adapter.setDoc(C.makeConfig, outletId, next);
  return {
    config: sanitizeMakeConfigForClient(next),
    ...(issuedCallbackSecretOnce ? { issuedCallbackSecretOnce } : {}),
    ...(paidPlanWarning ? { paidPlanWarning } : {}),
  };
}

function resolveOutboundAuthToken(cfg: MakeAutomationConfigRecord): string {
  if (cfg.encryptedAuthToken) {
    try {
      const dec = decryptCredential<{ token?: string }>(
        cfg.encryptedAuthToken.encryptedPayload,
        cfg.encryptedAuthToken.iv,
        cfg.encryptedAuthToken.authTag
      );
      if (dec?.token) return dec.token;
    } catch {
      // Fallback to env below if key rotated
    }
  }
  return String(process.env.MAKE_WEBHOOK_AUTH_TOKEN || '').trim();
}

function resolveCallbackSecretPlain(cfg: MakeAutomationConfigRecord): string {
  if (cfg.encryptedCallbackSecret) {
    try {
      const dec = decryptCredential<{ secret?: string }>(
        cfg.encryptedCallbackSecret.encryptedPayload,
        cfg.encryptedCallbackSecret.iv,
        cfg.encryptedCallbackSecret.authTag
      );
      if (dec?.secret) return dec.secret;
    } catch {
      // Fallback to env
    }
  }
  return String(process.env.MAKE_CALLBACK_SECRET || '').trim();
}

function buildSignedWebhookHeaders(params: {
  cfg: MakeAutomationConfigRecord;
  jobId: string;
  idempotencyKey: string;
  rawBody: string;
}): Record<string, string> {
  const token = resolveOutboundAuthToken(params.cfg);
  const timestamp = String(Date.now());
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'Paanagam-Intelligence-MakeBridge/1.0',
    'X-Paanagam-Job-Id': params.jobId,
    'X-Paanagam-Idempotency-Key': params.idempotencyKey,
    'X-Paanagam-Timestamp': timestamp,
  };
  if (token) {
    if (params.cfg.authMode === 'hmac_and_bearer' || params.cfg.authMode === 'header_token') {
      headers['Authorization'] = `Bearer ${token}`;
      headers['x-make-apikey'] = token;
    }
    if (params.cfg.authMode === 'hmac_and_bearer' || params.cfg.authMode === 'hmac_sha256') {
      const sig = crypto
        .createHmac('sha256', token)
        .update(`${timestamp}.${params.rawBody}`)
        .digest('hex');
      headers['X-Paanagam-Signature'] = `sha256=${sig}`;
    }
  }
  return headers;
}

/**
 * Dry-run connection test for Make.com Webhook URL.
 * Never publishes real social posts; sets dryRun: true in payload.
 */
export async function testMakeConnection(params: {
  outletId?: string;
  actorUid: string;
  webhookUrlOverride?: string;
  dryRun?: boolean;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: boolean;
  connected: boolean;
  dryRun: boolean;
  httpStatus: number | null;
  job: MakeExecutionJobRecord;
  message: string;
}> {
  const outletId = normalizeOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const cfg = await getOrCreateMakeConfig({ outletId, adapter, idToken: params.idToken });
  const dryRun = params.dryRun !== false;

  const targetUrl =
    params.webhookUrlOverride !== undefined
      ? validateMakeWebhookUrl(params.webhookUrlOverride).normalizedUrl
      : cfg.webhookUrl;

  const nowIso = new Date().toISOString();
  const jobId = `mktest_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const idempotencyKey = `make_test:${outletId}:${jobId}`;

  if (!targetUrl) {
    const job: MakeExecutionJobRecord = {
      jobId,
      outletId,
      idempotencyKey,
      jobType: 'connection_test',
      contentQueueItemId: null,
      status: 'blocked',
      dryRun: true,
      targetPlatforms: cfg.defaultTargetPlatforms,
      scheduledForIst: null,
      httpStatus: null,
      postIds: {},
      creditsEstimated: 0,
      creditsReported: 0,
      retryCount: 0,
      maxRetries: 3,
      errorMessage: 'Make Webhook URL is not configured yet.',
      payloadSummary: 'Dry-run connection check blocked: missing Make Custom Webhook URL.',
      actorUid: params.actorUid,
      callbackReceivedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      completedAt: nowIso,
    };
    await adapter.setDoc(C.makeJobs, jobId, job);
    return {
      ok: false,
      connected: false,
      dryRun: true,
      httpStatus: null,
      job,
      message: 'Make Webhook URL is not configured. Save your Make Custom Webhook URL first.',
    };
  }

  const payload = {
    event: 'paanagam.make.connection_test',
    workflowType: 'connection_test',
    dryRun,
    jobId,
    idempotencyKey,
    outletId,
    timestamp: nowIso,
    businessName: OFFICIAL_VALAYAPATTY_IDENTITY.displayTitle,
    note: 'Dry-run connection handshake from Paanagam Intelligence. Do NOT publish to social channels.',
  };
  const rawBody = JSON.stringify(payload);
  const headers = buildSignedWebhookHeaders({ cfg, jobId, idempotencyKey, rawBody });
  const fetcher = params.fetchImpl || fetch;

  let httpStatus: number | null = null;
  let errorMessage: string | null = null;
  let ok = false;

  try {
    const res = await fetcher(targetUrl, {
      method: 'POST',
      headers,
      body: rawBody,
      signal: AbortSignal.timeout(8000),
    });
    httpStatus = res.status;
    ok = res.ok;
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      errorMessage = `Make webhook returned HTTP ${res.status}${txt ? `: ${txt.slice(0, 180)}` : ''}`;
    }
  } catch (err: any) {
    errorMessage = err?.message || 'Network error reaching Make webhook URL.';
  }

  const completedIso = new Date().toISOString();
  const job: MakeExecutionJobRecord = {
    jobId,
    outletId,
    idempotencyKey,
    jobType: 'connection_test',
    contentQueueItemId: null,
    status: ok ? 'dry_run_passed' : 'failed',
    dryRun: true,
    targetPlatforms: cfg.defaultTargetPlatforms,
    scheduledForIst: null,
    httpStatus,
    postIds: {},
    creditsEstimated: ok ? 1 : 0,
    creditsReported: ok ? 1 : 0,
    retryCount: 0,
    maxRetries: 3,
    errorMessage,
    payloadSummary: `Dry-run handshake to ${maskWebhookUrl(targetUrl)}`,
    actorUid: params.actorUid,
    callbackReceivedAt: null,
    createdAt: nowIso,
    updatedAt: completedIso,
    completedAt: completedIso,
  };

  await adapter.setDoc(C.makeJobs, jobId, job);

  const updatedCfg: MakeAutomationConfigRecord = {
    ...cfg,
    scenarioStatus: ok ? 'active' : 'error',
    creditsUsedThisMonth: cfg.creditsUsedThisMonth + (ok ? 1 : 0),
    lastSuccessfulExecutionAt: ok ? completedIso : cfg.lastSuccessfulExecutionAt,
    lastSuccessfulJobId: ok ? jobId : cfg.lastSuccessfulJobId,
    lastErrorAt: ok ? cfg.lastErrorAt : completedIso,
    lastErrorMessage: ok ? null : errorMessage,
    updatedAt: completedIso,
  };
  await adapter.setDoc(C.makeConfig, outletId, updatedCfg);

  return {
    ok,
    connected: ok,
    dryRun: true,
    httpStatus,
    job,
    message: ok
      ? `Dry-run connection check succeeded (HTTP ${httpStatus}). No social posts were published.`
      : errorMessage || 'Connection test failed.',
  };
}

/**
 * Step 7 & 8 Analytics Aggregation:
 * Combines Make-collected social analytics (`pbosMakeAnalytics`) and existing
 * Meta/GBP synced posts (`socialIntelligenceRepo`) to guide future Gemini generation.
 * Strictly returns hasObservedData=false if zero real analytics exist (never fabricates metrics).
 */
export async function buildContentPerformanceInsights(params: {
  outletId?: string;
  restaurantId?: number;
  ownerUid?: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<ContentPerformanceInsights> {
  const outletId = normalizeOutletId(params.outletId);
  const restaurantId = Number(params.restaurantId || 1);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);

  const analyticsDocs = await adapter
    .queryDocs<MakeAnalyticsSnapshotRecord>(C.makeAnalytics, { field: 'outletId', value: outletId })
    .catch(() => []);
  const makeRecords = analyticsDocs.map((d) => d.data);

  const socialSnap = params.ownerUid
    ? socialIntelligenceRepo.getTenantSnapshot(restaurantId, params.ownerUid)
    : { accounts: [], posts: [], comments: [], sentiments: [], syncLogs: [] };
  const latestMetrics = socialIntelligenceRepo.getLatestMetricsMap(restaurantId);

  const langScores = new Map<'bilingual' | 'ta' | 'en' | 'tanglish', number>();
  const platformScores = new Map<MakePublishPlatform, number>();
  const hourScores = new Map<number, number>();
  const hookList: Array<{ hook: string; engagement: number }> = [];
  const themeList: Array<{ theme: string; engagement: number }> = [];

  let totalReach = 0;
  let totalEngagements = 0;
  let totalPosts = 0;

  for (const r of makeRecords) {
    totalPosts += 1;
    totalReach += Number(r.reach || 0);
    const eng = Number(r.engagementTotal || 0);
    totalEngagements += eng;
    langScores.set(r.language, (langScores.get(r.language) || 0) + Math.max(1, eng));
    platformScores.set(r.platform, (platformScores.get(r.platform) || 0) + Math.max(1, eng));
    if (typeof r.postedHourIst === 'number' && r.postedHourIst >= 0 && r.postedHourIst <= 23) {
      hourScores.set(r.postedHourIst, (hourScores.get(r.postedHourIst) || 0) + Math.max(1, eng));
    }
    if (r.hookUsed) hookList.push({ hook: r.hookUsed, engagement: eng });
    if (r.topicOrTheme) themeList.push({ theme: r.topicOrTheme, engagement: eng });
  }

  for (const post of socialSnap.posts) {
    const m = latestMetrics.get(post.id)?.latest;
    if (!m) continue;
    totalPosts += 1;
    totalReach += Number(m.reach || 0);
    const eng = Number(m.engagement || 0);
    totalEngagements += eng;
    const plat: MakePublishPlatform =
      post.platform === 'instagram'
        ? 'instagram'
        : post.platform === 'facebook'
          ? 'facebook'
          : 'google_business';
    platformScores.set(plat, (platformScores.get(plat) || 0) + Math.max(1, eng));

    const hasTamil = /[\u0B80-\u0BFF]/.test(post.caption || '');
    const hasEn = /[A-Za-z]{3,}/.test(post.caption || '');
    const lang: 'bilingual' | 'ta' | 'en' =
      hasTamil && hasEn ? 'bilingual' : hasTamil ? 'ta' : 'en';
    langScores.set(lang, (langScores.get(lang) || 0) + Math.max(1, eng));

    const firstLine = String(post.caption || '')
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean);
    if (firstLine) {
      hookList.push({ hook: firstLine.slice(0, 120), engagement: eng });
    }
    for (const tag of post.menuTags || []) {
      themeList.push({ theme: tag, engagement: eng });
    }
  }

  if (totalPosts === 0) {
    return {
      hasObservedData: false,
      totalPostsAnalyzed: 0,
      totalObservedReach: 0,
      totalObservedEngagements: 0,
      topLanguage: 'bilingual',
      topPlatform: null,
      bestIstWindows: ['05:30–07:30 IST (Morning Highway Coffee)', '16:00–18:30 IST (Evening Snacks)'],
      winningHooks: [],
      topThemes: ['Filter Coffee ₹20', 'Karupatti Coffee ₹30', 'Paanagam ₹30'],
      promptGuidanceSummary:
        'No prior post analytics synced yet; using verified Valayapatty Trichy Road morning & evening hyperlocal baseline (zero fabricated metrics).',
    };
  }

  const topLanguage =
    Array.from(langScores.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || 'bilingual';
  const topPlatform =
    Array.from(platformScores.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const bestHours = Array.from(hourScores.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([hr]) => `${String(hr).padStart(2, '0')}:00–${String((hr + 2) % 24).padStart(2, '0')}:00 IST`);

  const winningHooks = Array.from(
    new Map(
      hookList
        .sort((a, b) => b.engagement - a.engagement)
        .map((h) => [h.hook, h.hook])
    ).values()
  ).slice(0, 3);

  const topThemes = Array.from(
    new Map(
      themeList
        .sort((a, b) => b.engagement - a.engagement)
        .map((t) => [t.theme, t.theme])
    ).values()
  ).slice(0, 5);

  const bestIstWindows =
    bestHours.length > 0
      ? bestHours
      : ['05:30–07:30 IST', '16:00–18:30 IST'];

  const promptGuidanceSummary = `Observed ${totalPosts} synced post(s), ${totalReach} reach, ${totalEngagements} engagements. Top language: ${topLanguage}${topPlatform ? ` · Top channel: ${topPlatform}` : ''}${topThemes.length ? ` · Resonating topics: ${topThemes.join(', ')}` : ''}.`;

  return {
    hasObservedData: true,
    totalPostsAnalyzed: totalPosts,
    totalObservedReach: totalReach,
    totalObservedEngagements: totalEngagements,
    topLanguage,
    topPlatform,
    bestIstWindows,
    winningHooks,
    topThemes,
    promptGuidanceSummary,
  };
}

/**
 * Integrates the Social Media Post Writer skill via server-side Gemini (`gemini-4-hydrogen`).
 * Produces primary hook, 3 alternative hooks, caption, CTA, hashtags, image prompt, and video script,
 * enriched by observed Make + Meta/GBP analytics feedback.
 */
export async function generateSocialPostWriterPackage(params: {
  outletId?: string;
  restaurantId?: number;
  ownerUid?: string;
  channel: MakeQueueItemContract['channel'];
  language: 'ta' | 'en' | 'tanglish' | 'bilingual';
  topic: string;
  kind?: MakeQueueItemContract['kind'];
  scheduledForIst?: string | null;
  targetPlatforms?: MakePublishPlatform[];
  actorUid: string;
  dailyBatchIstDate?: string | null;
  deferPersistence?: boolean;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
  aiClientOverride?: {
    models: {
      generateContent: (args: any) => Promise<{ text?: string }>;
    };
  };
}): Promise<{
  item: MakeQueueItemContract;
  insightsUsed: ContentPerformanceInsights;
}> {
  const outletId = normalizeOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const insightsUsed = await buildContentPerformanceInsights({
    outletId,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    adapter,
    idToken: params.idToken,
  });

  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey && !params.aiClientOverride) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const ai =
    params.aiClientOverride ||
    new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

  const analyticsContextBlock = insightsUsed.hasObservedData
    ? `Observed Performance Insights (adapt tone, hooks, and CTAs from real past posts):
- ${insightsUsed.promptGuidanceSummary}
- Best IST Windows: ${insightsUsed.bestIstWindows.join(', ')}
- High-performing Hooks: ${insightsUsed.winningHooks.join(' | ') || 'N/A'}
- Top Menu/Content Themes: ${insightsUsed.topThemes.join(', ') || 'Filter Coffee, Karupatti Coffee'}`
    : `Analytics Baseline: No historical post metrics synced yet. Focus on clear local hooks for Salem–Trichy highway commuters and Valayapatty families.`;

  const prompt = `You are the Social Media Post Writer for ${OFFICIAL_VALAYAPATTY_IDENTITY.displayTitle} (பானகம் — காபியும் கதையும்).
Verified Identity (use accurately, NEVER invent facts):
- Address: ${OFFICIAL_VALAYAPATTY_IDENTITY.fullAddress}
- Phone & WhatsApp: ${OFFICIAL_VALAYAPATTY_IDENTITY.phone}
- Website: ${VALAYAPATTY_CANONICAL_URL}
- Opening: 27.12.2026 | Hours: 05:00–20:00 daily
- Signature Menu: Traditional Filter Coffee ₹20, Karupatti Coffee ₹30, Sukku Coffee ₹25, Ginger Honey Tea ₹25, Traditional Paanagam ₹30, Bun Muska, Evening Snacks.

${analyticsContextBlock}

Assignment:
- Channel / Router: "${params.channel}"
- Kind: "${params.kind || 'make_scheduled_post'}"
- Language Style: "${params.language}" ("ta" = natural fluent Tamil script; "en" = crisp warm English; "tanglish" = conversational Romanized Tamil + English; "bilingual" = both natural Tamil script + English)
- Topic / Campaign: "${params.topic}"

Social Media Post Writer Skill Requirements:
1. "hook": A scroll-stopping opening hook tailored to Valayapatty / Namakkal / Trichy Road commuters or local families.
2. "alternativeHooks": Exactly 3 distinct A/B test alternative hooks (same language mode) using curiosity, hyperlocal commute, or traditional craft angles.
3. "captionOrBody": Engaging platform-ready body copy matching the chosen language style. No fake reviews, no fake ratings, no unverified health claims.
4. "cta": Clear action (stop by 3/15 Trichy Road Valayapatty, WhatsApp +91 7871797171, or visit 96degree.co.in/valayapatty-cafe).
5. "hashtags": 5 to 10 relevant local Tamil & English hashtags.
6. "imagePrompt": Detailed photography/creative prompt (warm brass davara aesthetic, natural lighting, authentic South Indian café setting).
7. "videoScript": Concise 15–30 second Reels/Shorts script with scene visual cues and voiceover line.`;

  const response = await ai.models.generateContent({
    model: MAKE_GEMINI_MODEL,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          hook: { type: Type.STRING },
          alternativeHooks: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          captionOrBody: { type: Type.STRING },
          cta: { type: Type.STRING },
          hashtags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          imagePrompt: { type: Type.STRING },
          videoScript: { type: Type.STRING },
        },
        required: [
          'title',
          'hook',
          'alternativeHooks',
          'captionOrBody',
          'cta',
          'hashtags',
          'imagePrompt',
          'videoScript',
        ],
      },
    },
  });

  const parsed = JSON.parse(String(response.text || '{}').trim());
  const nowIso = new Date().toISOString();
  const id = `gc_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  const altHooks = Array.isArray(parsed.alternativeHooks)
    ? parsed.alternativeHooks.map((h: unknown) => String(h).trim()).filter(Boolean).slice(0, 5)
    : [];

  const hashtags = Array.isArray(parsed.hashtags)
    ? parsed.hashtags.map((h: unknown) => String(h).trim()).filter(Boolean).slice(0, 15)
    : ['#PaanagamCafe', '#Valayapatty', '#Namakkal', '#FilterCoffee', '#பானகம்'];

  const item: MakeQueueItemContract = {
    id,
    outletId,
    kind: params.kind || 'make_scheduled_post',
    channel: params.channel,
    language: params.language,
    title: String(parsed.title || params.topic).slice(0, 180),
    hook: parsed.hook ? String(parsed.hook).slice(0, 320) : null,
    alternativeHooks: altHooks,
    captionOrBody: String(parsed.captionOrBody || '').slice(0, 2600),
    cta: parsed.cta ? String(parsed.cta).slice(0, 300) : null,
    hashtags,
    imagePrompt: parsed.imagePrompt ? String(parsed.imagePrompt).slice(0, 900) : null,
    videoScript: parsed.videoScript ? String(parsed.videoScript).slice(0, 1600) : null,
    analyticsAppliedSummary: insightsUsed.promptGuidanceSummary,
    scheduledForIst: params.scheduledForIst ?? null,
    targetPlatforms: params.targetPlatforms || ['facebook', 'instagram', 'google_business'],
    makeJobId: null,
    lastDryRunJobId: null,
    lastDryRunAt: null,
    publishedPostIds: null,
    publishedAt: null,
    dailyBatchIstDate: params.dailyBatchIstDate ?? null,
    approvalStatus: 'pending_human_approval',
    requiresHumanApproval: true,
    approvedByUid: null,
    approvedAt: null,
    rejectionReason: null,
    generatedByModel: MAKE_GEMINI_MODEL,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (!params.deferPersistence) await adapter.setDoc(C.growthContentQueue, id, item);
  return { item, insightsUsed };
}

/**
 * Step 1 + 2: Daily 6:00 AM IST Gemini Social Media Post Writer Scheduler.
 * Guarantees idempotent execution once per IST calendar date via `pbosIdempotency`.
 */
export async function runDaily6AmIstContentCheck(params: {
  outletId?: string;
  restaurantId?: number;
  ownerUid?: string;
  actorUid?: string;
  forceManual?: boolean;
  now?: Date;
  languageOverride?: 'bilingual' | 'ta' | 'en' | 'tanglish';
  topicOverride?: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
  aiClientOverride?: {
    models: {
      generateContent: (args: any) => Promise<{ text?: string }>;
    };
  };
}): Promise<{
  executed: boolean;
  skippedReason?: string;
  istDate: string;
  item?: MakeQueueItemContract;
}> {
  const outletId = normalizeOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const { istDate, istHour } = getIstDateParts(params.now);
  const cfg = await getOrCreateMakeConfig({ outletId, adapter, idToken: params.idToken });

  if (!params.forceManual) {
    if (!cfg.autoDaily6AmIstEnabled) {
      return { executed: false, skippedReason: 'auto_daily_6am_disabled', istDate };
    }
    if (istHour < 6) {
      return { executed: false, skippedReason: 'before_0600_ist', istDate };
    }
  }

  const idemDocId = params.forceManual
    ? `make_daily_manual:${outletId}:${istDate}:${crypto.randomUUID()}`
    : `make_daily_6am:${outletId}:${istDate}`;

  const leaseToken = crypto.randomUUID();
  if (!params.forceManual) {
    const claim = await adapter.runTransaction(async tx => {
      const current = await tx.get<MakeAutomationConfigRecord>(C.makeConfig, outletId);
      const existing = await tx.get(C.idempotency, idemDocId);
      if (!(current ?? cfg).autoDaily6AmIstEnabled) return 'auto_daily_6am_disabled';
      if (!current) tx.create(C.makeConfig, outletId, cfg);
      if (existing && existing.status !== 'running' && existing.status !== 'failed') return 'already_generated_today_ist';
      if (existing?.status === 'running' && Number(existing.leaseUntil) > Date.now()) return 'generation_in_progress';
      tx.set(C.idempotency, idemDocId, { idempotencyKey: idemDocId, outletId, status: 'running', leaseToken, leaseUntil: Date.now() + 15 * 60 * 1000, createdAt: new Date().toISOString() });
      return null;
    });
    if (claim) return { executed: false, skippedReason: claim, istDate };
  }

  const seasonalTopics = [
    'Morning 5 AM Brass Davara Filter Coffee & Karupatti Coffee for Valayapatty & Salem–Trichy Highway Commuters',
    'Traditional Palm-Jaggery Paanagam (பானகம்) & Sukku Coffee Refreshment on Trichy Road, Valayapatty',
    'Evening Family Snacks — Fresh Bun Muska, Filter Coffee & Warm Hospitality in Valayapatty, Namakkal',
  ];
  const dayIndex = Math.abs(Number(istDate.replace(/-/g, '')) || 0) % seasonalTopics.length;
  const topic = (params.topicOverride || seasonalTopics[dayIndex]).trim();
  const language = params.languageOverride || cfg.preferredDailyLanguage || 'bilingual';

  try {
  const result = await generateSocialPostWriterPackage({
    outletId,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    channel: 'make_router',
    kind: 'make_scheduled_post',
    language,
    topic,
    scheduledForIst: `${istDate} 07:00 IST`,
    targetPlatforms: cfg.defaultTargetPlatforms,
    actorUid: params.actorUid || 'system_scheduler_0600_ist',
    dailyBatchIstDate: istDate,
    deferPersistence: true,
    adapter,
    idToken: params.idToken,
    aiClientOverride: params.aiClientOverride,
  });

  const committed = await adapter.runTransaction(async tx => {
    const current = await tx.get<MakeAutomationConfigRecord>(C.makeConfig, outletId);
    const lease = await tx.get(C.idempotency, idemDocId);
    if (!params.forceManual && (lease?.leaseToken !== leaseToken || lease?.status !== 'running')) return false;
    if (!params.forceManual && !current?.autoDaily6AmIstEnabled) {
      tx.set(C.idempotency, idemDocId, { ...lease, status: 'failed', leaseUntil: 0 });
      return false;
    }
    tx.create(C.growthContentQueue, result.item.id, result.item);
    tx.set(C.idempotency, idemDocId, {
      idempotencyKey: idemDocId, outletId, status: 'completed',
      contentQueueItemId: result.item.id, createdAt: new Date().toISOString(),
    });
    if (current) tx.set(C.makeConfig, outletId, { ...current, lastDailyBatchIstDate: istDate, updatedAt: new Date().toISOString() });
    return true;
  });
  if (!committed) return { executed: false, skippedReason: 'lease_lost_or_disabled', istDate };
  return { executed: true, istDate, item: result.item };
  } catch (error) {
    if (!params.forceManual) {
      await adapter.runTransaction(async tx => {
        const lease = await tx.get(C.idempotency, idemDocId);
        if (lease?.leaseToken === leaseToken && lease?.status === 'running') {
          tx.set(C.idempotency, idemDocId, { ...lease, status: 'failed', leaseUntil: 0, failedAt: new Date().toISOString() });
        }
      });
    }
    throw error;
  }
}

/**
 * Step 4: Send approved content to Make.com via event-driven authenticated webhook.
 * Strictly enforces:
 *   - Item must have `approvalStatus === 'approved_ready'`
 *   - Free-tier monthly credit budget not exhausted
 *   - Duplicate live publishing blocked via deterministic `idempotencyKey`
 *   - Dry-run mode (`dryRun: true`) tests Make delivery without live social posting
 */
export async function dispatchApprovedContentToMake(params: {
  outletId?: string;
  itemId: string;
  targetPlatforms?: MakePublishPlatform[];
  scheduledForIst?: string | null;
  dryRun?: boolean;
  actorUid: string;
  callbackBaseUrl?: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: boolean;
  duplicatePrevented: boolean;
  job: MakeExecutionJobRecord;
  item: MakeQueueItemContract;
  message: string;
}> {
  const outletId = normalizeOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const dryRun = Boolean(params.dryRun);

  const item = await adapter.getDoc<MakeQueueItemContract>(C.growthContentQueue, params.itemId);
  if (!item || item.outletId !== outletId) {
    throw new PbosPersistenceError('CONTENT_NOT_FOUND', `Content item '${params.itemId}' not found.`, 404);
  }

  if (item.approvalStatus !== 'approved_ready') {
    throw new PbosPersistenceError(
      'APPROVAL_REQUIRED',
      `Admin approval required before sending to Make.com (current status: '${item.approvalStatus}').`,
      403
    );
  }

  const cfg = await getOrCreateMakeConfig({ outletId, adapter, idToken: params.idToken });
  const targetPlatforms: MakePublishPlatform[] =
    params.targetPlatforms && params.targetPlatforms.length > 0
      ? params.targetPlatforms.filter((p): p is MakePublishPlatform =>
          ['facebook', 'instagram', 'google_business'].includes(p)
        )
      : item.targetPlatforms && item.targetPlatforms.length > 0
        ? item.targetPlatforms
        : cfg.defaultTargetPlatforms;

  const estimatedCredits =
    2 + targetPlatforms.length * 1 + 1; // Webhook + Router/Filter + N platform modules + HTTP callback

  if (!dryRun && cfg.creditsUsedThisMonth + estimatedCredits > MAKE_FREE_PLAN_LIMITS.monthlyCreditsLimit) {
    throw new PbosPersistenceError(
      'MAKE_FREE_TIER_LIMIT_REACHED',
      `Make Free Plan monthly credit limit (${MAKE_FREE_PLAN_LIMITS.monthlyCreditsLimit} ops) would be exceeded (${cfg.creditsUsedThisMonth} used). Paid plan required for extra volume; billing is NOT enabled.`,
      429
    );
  }

  if (!cfg.webhookUrl) {
    throw new PbosPersistenceError(
      'MAKE_WEBHOOK_NOT_CONFIGURED',
      'Make.com Custom Webhook URL is not configured for this outlet.',
      400
    );
  }

  const liveIdemKey = `make_publish_live:${outletId}:${item.id}`;
  if (!dryRun) {
    const existingLive = await adapter.getDoc<{ jobId: string }>(C.idempotency, liveIdemKey).catch(() => null);
    if (existingLive?.jobId) {
      const existingJob = await adapter.getDoc<MakeExecutionJobRecord>(C.makeJobs, existingLive.jobId);
      if (existingJob) {
        return {
          ok: true,
          duplicatePrevented: true,
          job: existingJob,
          item,
          message: `Duplicate live publish prevented: job '${existingJob.jobId}' already dispatched this approved draft.`,
        };
      }
    }
  }

  const nowIso = new Date().toISOString();
  const jobId = `mkpub_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const idempotencyKey = dryRun
    ? `make_publish_dryrun:${outletId}:${item.id}:${Date.now()}`
    : liveIdemKey;

  const scheduledForIst = params.scheduledForIst ?? item.scheduledForIst ?? null;
  const appBase = (
    params.callbackBaseUrl ||
    process.env.PRODUCTION_APP_URL ||
    process.env.PAANAGAM_INTELLIGENCE_URL ||
    process.env.APP_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');

  const outboundPayload = {
    event: 'paanagam.social.publish',
    workflowType: 'social_publish',
    dryRun,
    jobId,
    idempotencyKey,
    outletId,
    contentQueueItemId: item.id,
    scheduledForIst,
    targetPlatforms,
    content: {
      title: item.title,
      language: item.language,
      hook: item.hook || null,
      alternativeHooks: item.alternativeHooks || [],
      caption: item.captionOrBody,
      cta: item.cta || null,
      hashtags: item.hashtags || [],
      fullFormattedText: [
        item.hook,
        item.captionOrBody,
        item.cta,
        (item.hashtags || []).join(' '),
      ]
        .filter(Boolean)
        .join('\n\n'),
      imagePrompt: item.imagePrompt || null,
      videoScript: item.videoScript || null,
    },
    businessIdentity: {
      name: OFFICIAL_VALAYAPATTY_IDENTITY.displayTitle,
      address: OFFICIAL_VALAYAPATTY_IDENTITY.fullAddress,
      phone: OFFICIAL_VALAYAPATTY_IDENTITY.phone,
      websiteUrl: VALAYAPATTY_CANONICAL_URL,
    },
    callbackEndpoints: appBase
      ? {
          executionStatusUrl: `${appBase}/api/v1/make/callbacks/execution`,
          analyticsUrl: `${appBase}/api/v1/make/callbacks/analytics`,
        }
      : {
          executionStatusPath: '/api/v1/make/callbacks/execution',
          analyticsPath: '/api/v1/make/callbacks/analytics',
        },
    dispatchedAt: nowIso,
  };

  const rawBody = JSON.stringify(outboundPayload);
  const headers = buildSignedWebhookHeaders({ cfg, jobId, idempotencyKey, rawBody });
  const fetcher = params.fetchImpl || fetch;

  let httpStatus: number | null = null;
  let errorMessage: string | null = null;
  let dispatchedOk = false;

  try {
    const res = await fetcher(cfg.webhookUrl, {
      method: 'POST',
      headers,
      body: rawBody,
      signal: AbortSignal.timeout(10000),
    });
    httpStatus = res.status;
    dispatchedOk = res.ok;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      errorMessage = `Make webhook returned HTTP ${res.status}${text ? `: ${text.slice(0, 180)}` : ''}`;
    }
  } catch (err: any) {
    errorMessage = err?.message || 'Failed to deliver payload to Make webhook.';
  }

  const finishedIso = new Date().toISOString();
  const job: MakeExecutionJobRecord = {
    jobId,
    outletId,
    idempotencyKey,
    jobType: 'social_publish',
    contentQueueItemId: item.id,
    status: dispatchedOk ? (dryRun ? 'dry_run_passed' : 'dispatched') : 'failed',
    dryRun,
    targetPlatforms,
    scheduledForIst,
    httpStatus,
    postIds: {},
    creditsEstimated: dispatchedOk ? (dryRun ? 2 : estimatedCredits) : 0,
    creditsReported: null,
    retryCount: 0,
    maxRetries: 3,
    errorMessage,
    payloadSummary: `${dryRun ? '[DRY RUN] ' : ''}${item.title} -> ${targetPlatforms.join(', ')}`,
    actorUid: params.actorUid,
    callbackReceivedAt: null,
    createdAt: nowIso,
    updatedAt: finishedIso,
    completedAt: dispatchedOk && dryRun ? finishedIso : null,
  };

  await adapter.setDoc(C.makeJobs, jobId, job);

  if (!dryRun && dispatchedOk) {
    await adapter.setDoc(C.idempotency, liveIdemKey, {
      idempotencyKey: liveIdemKey,
      outletId,
      jobId,
      contentQueueItemId: item.id,
      createdAt: finishedIso,
    });
  }

  const updatedItem: MakeQueueItemContract = {
    ...item,
    targetPlatforms,
    scheduledForIst,
    makeJobId: !dryRun && dispatchedOk ? jobId : item.makeJobId,
    lastDryRunJobId: dryRun && dispatchedOk ? jobId : item.lastDryRunJobId,
    lastDryRunAt: dryRun && dispatchedOk ? finishedIso : item.lastDryRunAt,
    updatedAt: finishedIso,
  };
  await adapter.setDoc(C.growthContentQueue, item.id, updatedItem);

  const nextCredits = cfg.creditsUsedThisMonth + (dispatchedOk ? (dryRun ? 2 : estimatedCredits) : 0);
  await adapter.setDoc(C.makeConfig, outletId, {
    ...cfg,
    scenarioStatus: dispatchedOk ? 'active' : 'error',
    creditsUsedThisMonth: nextCredits,
    lastSuccessfulExecutionAt: dispatchedOk ? finishedIso : cfg.lastSuccessfulExecutionAt,
    lastSuccessfulJobId: dispatchedOk ? jobId : cfg.lastSuccessfulJobId,
    lastErrorAt: dispatchedOk ? cfg.lastErrorAt : finishedIso,
    lastErrorMessage: dispatchedOk ? null : errorMessage,
    updatedAt: finishedIso,
  });

  return {
    ok: dispatchedOk,
    duplicatePrevented: false,
    job,
    item: updatedItem,
    message: dispatchedOk
      ? dryRun
        ? `Dry-run payload accepted by Make (HTTP ${httpStatus}). No social posts were published.`
        : `Approved draft dispatched to Make (${targetPlatforms.join(', ')}). Waiting for Make publishing callback.`
      : errorMessage || 'Dispatch to Make failed.',
  };
}

/**
 * Retry a failed Make job subject to strict maxRetries = 3 cap and free-tier credit limit.
 */
export async function retryMakeJob(params: {
  outletId?: string;
  jobId: string;
  actorUid: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: boolean;
  job: MakeExecutionJobRecord;
  message: string;
}> {
  const outletId = normalizeOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const job = await adapter.getDoc<MakeExecutionJobRecord>(C.makeJobs, params.jobId);
  if (!job || job.outletId !== outletId) {
    throw new PbosPersistenceError('MAKE_JOB_NOT_FOUND', `Make job '${params.jobId}' not found.`, 404);
  }
  if (job.status === 'succeeded' || job.status === 'dry_run_passed') {
    throw new PbosPersistenceError(
      'MAKE_JOB_ALREADY_COMPLETED',
      `Job '${job.jobId}' already completed with status '${job.status}'.`,
      409
    );
  }
  if (job.retryCount >= job.maxRetries) {
    throw new PbosPersistenceError(
      'MAKE_RETRY_LIMIT_REACHED',
      `Retry limit reached (${job.retryCount}/${job.maxRetries}). Create a fresh approved draft or fix the Make webhook issue first.`,
      429
    );
  }

  const cfg = await getOrCreateMakeConfig({ outletId, adapter, idToken: params.idToken });
  if (!cfg.webhookUrl) {
    throw new PbosPersistenceError('MAKE_WEBHOOK_NOT_CONFIGURED', 'Make Webhook URL is not configured.', 400);
  }
  if (!job.dryRun && cfg.creditsUsedThisMonth + job.creditsEstimated > MAKE_FREE_PLAN_LIMITS.monthlyCreditsLimit) {
    throw new PbosPersistenceError(
      'MAKE_FREE_TIER_LIMIT_REACHED',
      'Make Free Plan monthly credit limit reached; cannot retry live job.',
      429
    );
  }

  let contentPayload: Record<string, any> | null = null;
  if (job.contentQueueItemId) {
    const item = await adapter.getDoc<MakeQueueItemContract>(C.growthContentQueue, job.contentQueueItemId);
    if (item && item.approvalStatus !== 'approved_ready') {
      throw new PbosPersistenceError('APPROVAL_REQUIRED', 'Linked draft is no longer approved.', 403);
    }
    if (item) {
      contentPayload = {
        title: item.title,
        language: item.language,
        hook: item.hook,
        alternativeHooks: item.alternativeHooks || [],
        caption: item.captionOrBody,
        cta: item.cta,
        hashtags: item.hashtags,
      };
    }
  }

  const attemptNum = job.retryCount + 1;
  const nowIso = new Date().toISOString();
  const payload = {
    event: job.jobType === 'connection_test' ? 'paanagam.make.connection_test' : 'paanagam.social.publish',
    workflowType: job.jobType,
    dryRun: job.dryRun,
    jobId: job.jobId,
    idempotencyKey: job.idempotencyKey,
    retryAttempt: attemptNum,
    outletId,
    contentQueueItemId: job.contentQueueItemId,
    targetPlatforms: job.targetPlatforms,
    ...(contentPayload ? { content: contentPayload } : {}),
    dispatchedAt: nowIso,
  };
  const rawBody = JSON.stringify(payload);
  const headers = buildSignedWebhookHeaders({
    cfg,
    jobId: job.jobId,
    idempotencyKey: job.idempotencyKey,
    rawBody,
  });
  const fetcher = params.fetchImpl || fetch;

  let httpStatus: number | null = null;
  let errorMessage: string | null = null;
  let ok = false;

  try {
    const res = await fetcher(cfg.webhookUrl, {
      method: 'POST',
      headers,
      body: rawBody,
      signal: AbortSignal.timeout(10000),
    });
    httpStatus = res.status;
    ok = res.ok;
    if (!res.ok) {
      errorMessage = `Make webhook returned HTTP ${res.status}`;
    }
  } catch (err: any) {
    errorMessage = err?.message || 'Retry network request failed.';
  }

  const nextStatus: MakeJobStatus = ok
    ? job.dryRun
      ? 'dry_run_passed'
      : 'dispatched'
    : 'failed';

  const updatedJob: MakeExecutionJobRecord = {
    ...job,
    status: nextStatus,
    retryCount: attemptNum,
    httpStatus,
    errorMessage,
    actorUid: params.actorUid,
    updatedAt: nowIso,
    completedAt: ok && job.dryRun ? nowIso : job.completedAt,
  };
  await adapter.setDoc(C.makeJobs, job.jobId, updatedJob);

  return {
    ok,
    job: updatedJob,
    message: ok
      ? `Retry #${attemptNum} succeeded (HTTP ${httpStatus}).`
      : `Retry #${attemptNum} failed: ${errorMessage}`,
  };
}

/**
 * Verifies inbound Make callback authentication using timing-safe secret/HMAC comparison.
 */
export async function verifyInboundMakeCallbackAuth(params: {
  outletId?: string;
  headers: Record<string, string | string[] | undefined>;
  rawBody: string;
  adapter?: PbosPersistenceAdapter;
}): Promise<{ authorized: boolean; reason?: string }> {
  const outletId = normalizeOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter();
  const cfg = await getOrCreateMakeConfig({ outletId, adapter });

  const expectedPlain = resolveCallbackSecretPlain(cfg);
  const expectedHash = cfg.callbackSecretHash || (expectedPlain ? hashSecretSha256(expectedPlain) : null);

  if (!expectedHash && !expectedPlain) {
    return {
      authorized: false,
      reason: 'Make callback secret is not configured on Paanagam Intelligence.',
    };
  }

  const getHeader = (name: string): string => {
    const val = params.headers[name.toLowerCase()] ?? params.headers[name];
    return Array.isArray(val) ? String(val[0] || '').trim() : String(val || '').trim();
  };

  const authHeader = getHeader('authorization');
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const directSecret = getHeader('x-make-callback-secret') || getHeader('x-paanagam-secret') || bearer;

  if (directSecret && expectedHash) {
    const providedHash = hashSecretSha256(directSecret);
    if (timingSafeEqualsHexOrUtf8(providedHash, expectedHash)) {
      return { authorized: true };
    }
  }

  const sigHeader = getHeader('x-paanagam-signature').replace(/^sha256=/i, '').trim();
  if (sigHeader && expectedPlain) {
    const expectedSig = crypto
      .createHmac('sha256', expectedPlain)
      .update(params.rawBody || '')
      .digest('hex');
    if (timingSafeEqualsHexOrUtf8(sigHeader, expectedSig)) {
      return { authorized: true };
    }
  }

  return { authorized: false, reason: 'Invalid Make callback signature or secret.' };
}

/**
 * Step 6: Handles authenticated Make publishing result callback.
 * Records platform postIds, updates execution status & Make credit consumption,
 * and marks live content queue items as `'published'` (never on dry-run).
 */
export async function handleMakeExecutionCallback(params: {
  outletId?: string;
  payload: Record<string, any>;
  adapter?: PbosPersistenceAdapter;
}): Promise<{
  ok: boolean;
  duplicateCallback: boolean;
  job: MakeExecutionJobRecord;
}> {
  const outletId = normalizeOutletId(params.outletId || params.payload?.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter();

  const scopeCheck = verifyMakeWorkflowScope(params.payload);
  if (!scopeCheck.allowed) {
    throw new PbosPersistenceError('MAKE_SCOPE_VIOLATION', scopeCheck.reason || 'Forbidden Make target.', 403);
  }

  const jobId = String(params.payload?.jobId || '').trim();
  if (!jobId) {
    throw new PbosPersistenceError('MISSING_JOB_ID', 'jobId is required in Make execution callback.', 400);
  }

  const job = await adapter.getDoc<MakeExecutionJobRecord>(C.makeJobs, jobId);
  if (!job || job.outletId !== outletId) {
    throw new PbosPersistenceError('MAKE_JOB_NOT_FOUND', `Make job '${jobId}' not found for outlet '${outletId}'.`, 404);
  }

  const callbackEventId = String(params.payload?.callbackEventId || '').trim();
  if (callbackEventId) {
    const cbKey = `make_cb:${outletId}:${jobId}:${callbackEventId}`;
    const seen = await adapter.getDoc(C.idempotency, cbKey).catch(() => null);
    if (seen) {
      return { ok: true, duplicateCallback: true, job };
    }
    await adapter.setDoc(C.idempotency, cbKey, {
      idempotencyKey: cbKey,
      outletId,
      jobId,
      createdAt: new Date().toISOString(),
    });
  }

  const rawStatus = String(params.payload?.status || 'succeeded').trim().toLowerCase();
  const isDryRun = Boolean(params.payload?.dryRun ?? job.dryRun);
  const nextStatus: MakeJobStatus = isDryRun
    ? rawStatus === 'failed'
      ? 'failed'
      : 'dry_run_passed'
    : rawStatus === 'failed' || rawStatus === 'error'
      ? 'failed'
      : 'succeeded';

  const rawPostIds = params.payload?.postIds && typeof params.payload.postIds === 'object'
    ? params.payload.postIds
    : {};
  const postIds: Partial<Record<MakePublishPlatform, string>> = {};
  for (const plat of ['facebook', 'instagram', 'google_business'] as const) {
    if (rawPostIds[plat]) {
      postIds[plat] = String(rawPostIds[plat]).trim().slice(0, 200);
    }
  }

  const creditsReported =
    typeof params.payload?.creditsUsed === 'number' && params.payload.creditsUsed >= 0
      ? Math.round(params.payload.creditsUsed)
      : null;

  const nowIso = new Date().toISOString();
  const updatedJob: MakeExecutionJobRecord = {
    ...job,
    status: nextStatus,
    postIds: Object.keys(postIds).length > 0 ? postIds : job.postIds,
    creditsReported: creditsReported ?? job.creditsReported,
    errorMessage:
      nextStatus === 'failed'
        ? String(params.payload?.errorMessage || 'Make reported scenario failure').slice(0, 500)
        : null,
    callbackReceivedAt: nowIso,
    updatedAt: nowIso,
    completedAt: nowIso,
  };
  await adapter.setDoc(C.makeJobs, jobId, updatedJob);

  const cfg = await getOrCreateMakeConfig({ outletId, adapter });
  const deltaCredits =
    creditsReported !== null && creditsReported > job.creditsEstimated
      ? creditsReported - job.creditsEstimated
      : 0;
  await adapter.setDoc(C.makeConfig, outletId, {
    ...cfg,
    scenarioStatus: nextStatus === 'failed' ? 'error' : 'active',
    creditsUsedThisMonth: cfg.creditsUsedThisMonth + deltaCredits,
    lastSuccessfulExecutionAt:
      nextStatus === 'succeeded' || nextStatus === 'dry_run_passed'
        ? nowIso
        : cfg.lastSuccessfulExecutionAt,
    lastSuccessfulJobId:
      nextStatus === 'succeeded' || nextStatus === 'dry_run_passed' ? jobId : cfg.lastSuccessfulJobId,
    lastErrorAt: nextStatus === 'failed' ? nowIso : cfg.lastErrorAt,
    lastErrorMessage: nextStatus === 'failed' ? updatedJob.errorMessage : null,
    updatedAt: nowIso,
  });

  if (!isDryRun && nextStatus === 'succeeded' && job.contentQueueItemId) {
    const item = await adapter
      .getDoc<MakeQueueItemContract>(C.growthContentQueue, job.contentQueueItemId)
      .catch(() => null);
    if (item && item.outletId === outletId) {
      await adapter.setDoc(C.growthContentQueue, item.id, {
        ...item,
        approvalStatus: 'published',
        publishedPostIds: updatedJob.postIds,
        publishedAt: nowIso,
        updatedAt: nowIso,
      });
    }
  }

  return { ok: true, duplicateCallback: false, job: updatedJob };
}

/**
 * Step 7: Handles authenticated Make analytics callback.
 * Stores observed post impressions, reach, likes, comments, shares, and clicks
 * in `pbosMakeAnalytics` for future Gemini content optimization.
 */
export async function handleMakeAnalyticsCallback(params: {
  outletId?: string;
  payload: Record<string, any>;
  adapter?: PbosPersistenceAdapter;
}): Promise<{
  ok: boolean;
  recordedCount: number;
  records: MakeAnalyticsSnapshotRecord[];
}> {
  const outletId = normalizeOutletId(params.outletId || params.payload?.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter();

  const scopeCheck = verifyMakeWorkflowScope({
    ...params.payload,
    workflowType: params.payload?.workflowType || 'analytics_collect',
  });
  if (!scopeCheck.allowed) {
    throw new PbosPersistenceError('MAKE_SCOPE_VIOLATION', scopeCheck.reason || 'Forbidden Make target.', 403);
  }

  const rawItems = Array.isArray(params.payload?.metrics)
    ? params.payload.metrics
    : params.payload?.externalPostId || params.payload?.platform
      ? [params.payload]
      : [];

  if (rawItems.length === 0) {
    throw new PbosPersistenceError('EMPTY_ANALYTICS_PAYLOAD', 'metrics array or post metric object is required.', 400);
  }

  const nowIso = new Date().toISOString();
  const saved: MakeAnalyticsSnapshotRecord[] = [];

  for (const entry of rawItems.slice(0, 50)) {
    const platform: MakePublishPlatform = ['facebook', 'instagram', 'google_business'].includes(
      String(entry?.platform || '').toLowerCase()
    )
      ? (String(entry.platform).toLowerCase() as MakePublishPlatform)
      : 'instagram';
    const externalPostId = String(entry?.externalPostId || entry?.postId || '').trim().slice(0, 200);
    if (!externalPostId) continue;

    const impressions = Math.max(0, Math.round(Number(entry?.impressions || 0)));
    const reach = Math.max(0, Math.round(Number(entry?.reach || impressions)));
    const likes = Math.max(0, Math.round(Number(entry?.likes || 0)));
    const comments = Math.max(0, Math.round(Number(entry?.comments || 0)));
    const shares = Math.max(0, Math.round(Number(entry?.shares || 0)));
    const clicks = Math.max(0, Math.round(Number(entry?.clicks || 0)));
    const engagementTotal = likes + comments + shares + clicks;
    const engagementRatePct =
      reach > 0 ? Number(((engagementTotal / reach) * 100).toFixed(2)) : null;

    const rawLang = String(entry?.language || 'bilingual').toLowerCase();
    const language: MakeAnalyticsSnapshotRecord['language'] =
      rawLang === 'ta' || rawLang === 'en' || rawLang === 'tanglish' ? rawLang : 'bilingual';

    const docId = `mka_${outletId}_${platform}_${externalPostId.replace(/[^a-zA-Z0-9_-]/g, '_')}`.slice(
      0,
      120
    );
    const rec: MakeAnalyticsSnapshotRecord = {
      id: docId,
      outletId,
      contentQueueItemId: entry?.contentQueueItemId ? String(entry.contentQueueItemId).trim() : null,
      jobId: entry?.jobId ? String(entry.jobId).trim() : null,
      platform,
      externalPostId,
      language,
      hookUsed: entry?.hookUsed ? String(entry.hookUsed).slice(0, 240) : null,
      topicOrTheme: entry?.topicOrTheme ? String(entry.topicOrTheme).slice(0, 160) : null,
      postedHourIst:
        typeof entry?.postedHourIst === 'number' && entry.postedHourIst >= 0 && entry.postedHourIst <= 23
          ? Math.round(entry.postedHourIst)
          : null,
      impressions,
      reach,
      likes,
      comments,
      shares,
      clicks,
      engagementTotal,
      engagementRatePct,
      collectedAt: String(entry?.collectedAt || nowIso),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await adapter.setDoc(C.makeAnalytics, docId, rec);
    saved.push(rec);
  }

  return { ok: true, recordedCount: saved.length, records: saved };
}

/**
 * Generates importable Make.com Scenario Blueprints (JSON) + Setup Guide + Connection Mappings,
 * strictly designed for the Make Free Plan (<= 2 active scenarios, event-driven webhooks).
 */
export function getImportableMakeBlueprints(params?: {
  appBaseUrl?: string;
  outletId?: string;
}) {
  const outletId = normalizeOutletId(params?.outletId);
  const baseUrl = (
    params?.appBaseUrl ||
    process.env.PRODUCTION_APP_URL ||
    process.env.PAANAGAM_INTELLIGENCE_URL ||
    process.env.APP_URL ||
    'https://YOUR-PAANAGAM-INTELLIGENCE-DOMAIN'
  )
    .trim()
    .replace(/\/+$/, '');

  const publishBlueprint = {
    name: 'Paanagam Intelligence — Event-Driven Social Publisher (FB + IG + GBP)',
    flow: [
      {
        id: 1,
        module: 'gateway:CustomWebHook',
        version: 1,
        parameters: {
          hook: '__REPLACE_WITH_MAKE_CUSTOM_WEBHOOK_ID__',
          maxResults: 1,
        },
        mapper: {},
        metadata: {
          designer: { x: 0, y: 0 },
          expect: [
            { name: 'jobId', type: 'text', required: true },
            { name: 'idempotencyKey', type: 'text', required: true },
            { name: 'outletId', type: 'text', required: true },
            { name: 'dryRun', type: 'boolean', required: true },
            { name: 'targetPlatforms', type: 'array', required: true },
            { name: 'content', type: 'collection', required: true },
          ],
        },
      },
      {
        id: 2,
        module: 'builtin:BasicRouter',
        version: 1,
        mapper: null,
        metadata: { designer: { x: 300, y: 0 } },
        routes: [
          {
            flow: [
              {
                id: 3,
                module: 'http:ActionSendData',
                version: 3,
                filter: {
                  name: 'Dry Run Handshake (Do NOT Publish)',
                  conditions: [[{ a: '{{1.dryRun}}', b: true, o: 'boolean:equal' }]],
                },
                parameters: { handleErrors: true },
                mapper: {
                  url: `${baseUrl}/api/v1/make/callbacks/execution`,
                  method: 'post',
                  headers: [
                    { name: 'Content-Type', value: 'application/json' },
                    { name: 'X-Make-Callback-Secret', value: '{{MAKE_CALLBACK_SECRET}}' },
                  ],
                  bodyType: 'raw',
                  contentType: 'application/json',
                  data: '{"jobId":"{{1.jobId}}","outletId":"{{1.outletId}}","dryRun":true,"status":"dry_run_passed","creditsUsed":2,"postIds":{}}',
                },
                metadata: { designer: { x: 620, y: -180 } },
              },
            ],
          },
          {
            flow: [
              {
                id: 4,
                module: 'facebook-pages:CreatePost',
                version: 1,
                filter: {
                  name: 'Live Facebook Page Publish',
                  conditions: [
                    [{ a: '{{1.dryRun}}', b: false, o: 'boolean:equal' }],
                    [{ a: '{{join(1.targetPlatforms; ",")}}', b: 'facebook', o: 'text:contain' }],
                  ],
                },
                parameters: { __IMTCONN__: '__MAP_FACEBOOK_PAGE_CONNECTION__' },
                mapper: {
                  pageId: '__YOUR_FACEBOOK_PAGE_ID__',
                  message: '{{1.content.fullFormattedText}}',
                  link: VALAYAPATTY_CANONICAL_URL,
                },
                metadata: { designer: { x: 620, y: 0 } },
              },
              {
                id: 5,
                module: 'instagram-business:CreatePhotoPost',
                version: 1,
                filter: {
                  name: 'Live Instagram Business Publish',
                  conditions: [
                    [{ a: '{{1.dryRun}}', b: false, o: 'boolean:equal' }],
                    [{ a: '{{join(1.targetPlatforms; ",")}}', b: 'instagram', o: 'text:contain' }],
                  ],
                },
                parameters: { __IMTCONN__: '__MAP_INSTAGRAM_BUSINESS_CONNECTION__' },
                mapper: {
                  accountId: '__YOUR_INSTAGRAM_BUSINESS_ID__',
                  caption: '{{1.content.fullFormattedText}}',
                },
                metadata: { designer: { x: 620, y: 150 } },
              },
              {
                id: 6,
                module: 'google-my-business:createLocalPost',
                version: 1,
                filter: {
                  name: 'Live Google Business Profile Update',
                  conditions: [
                    [{ a: '{{1.dryRun}}', b: false, o: 'boolean:equal' }],
                    [{ a: '{{join(1.targetPlatforms; ",")}}', b: 'google_business', o: 'text:contain' }],
                  ],
                },
                parameters: { __IMTCONN__: '__MAP_GOOGLE_BUSINESS_PROFILE_CONNECTION__' },
                mapper: {
                  locationName: '__YOUR_GBP_LOCATION_RESOURCE__',
                  summary: '{{1.content.caption}}',
                  callToActionType: 'ORDER',
                  callToActionUrl: VALAYAPATTY_CANONICAL_URL,
                },
                metadata: { designer: { x: 620, y: 300 } },
              },
              {
                id: 7,
                module: 'http:ActionSendData',
                version: 3,
                parameters: { handleErrors: true },
                mapper: {
                  url: `${baseUrl}/api/v1/make/callbacks/execution`,
                  method: 'post',
                  headers: [
                    { name: 'Content-Type', value: 'application/json' },
                    { name: 'X-Make-Callback-Secret', value: '{{MAKE_CALLBACK_SECRET}}' },
                  ],
                  bodyType: 'raw',
                  contentType: 'application/json',
                  data: '{"jobId":"{{1.jobId}}","outletId":"{{1.outletId}}","dryRun":false,"status":"succeeded","creditsUsed":6,"postIds":{"facebook":"{{4.id}}","instagram":"{{5.id}}","google_business":"{{6.name}}"}}',
                },
                metadata: { designer: { x: 960, y: 120 } },
              },
            ],
          },
        ],
      },
    ],
    metadata: {
      instant: true,
      version: 1,
      scenario: {
        roundtrips: 1,
        maxErrors: 3,
        autoCommit: true,
        sequential: true,
        confidential: false,
        dataloss: false,
        dlq: false,
      },
    },
  };

  const analyticsBlueprint = {
    name: 'Paanagam Intelligence — Low-Credit Daily Analytics Collector',
    flow: [
      {
        id: 1,
        module: 'gateway:CustomWebHook',
        version: 1,
        parameters: {
          hook: '__REPLACE_WITH_ANALYTICS_WEBHOOK_OR_DAILY_2300_IST_TRIGGER__',
          maxResults: 1,
        },
        mapper: {},
        metadata: { designer: { x: 0, y: 0 } },
      },
      {
        id: 2,
        module: 'facebook-pages:GetPostInsights',
        version: 1,
        parameters: { __IMTCONN__: '__MAP_FACEBOOK_PAGE_CONNECTION__' },
        mapper: { postId: '{{1.facebookPostId}}' },
        metadata: { designer: { x: 300, y: -80 } },
      },
      {
        id: 3,
        module: 'instagram-business:GetMediaInsights',
        version: 1,
        parameters: { __IMTCONN__: '__MAP_INSTAGRAM_BUSINESS_CONNECTION__' },
        mapper: { mediaId: '{{1.instagramMediaId}}' },
        metadata: { designer: { x: 300, y: 80 } },
      },
      {
        id: 4,
        module: 'http:ActionSendData',
        version: 3,
        parameters: { handleErrors: true },
        mapper: {
          url: `${baseUrl}/api/v1/make/callbacks/analytics`,
          method: 'post',
          headers: [
            { name: 'Content-Type', value: 'application/json' },
            { name: 'X-Make-Callback-Secret', value: '{{MAKE_CALLBACK_SECRET}}' },
          ],
          bodyType: 'raw',
          contentType: 'application/json',
          data: '{"outletId":"' + outletId + '","workflowType":"analytics_collect","metrics":[{"platform":"facebook","externalPostId":"{{1.facebookPostId}}","impressions":"{{2.impressions}}","reach":"{{2.reach}}","likes":"{{2.likes}}","comments":"{{2.comments}}","shares":"{{2.shares}}","clicks":"{{2.clicks}}"},{"platform":"instagram","externalPostId":"{{1.instagramMediaId}}","impressions":"{{3.impressions}}","reach":"{{3.reach}}","likes":"{{3.like_count}}","comments":"{{3.comments_count}}"}]}',
        },
        metadata: { designer: { x: 640, y: 0 } },
      },
    ],
    metadata: {
      instant: true,
      version: 1,
      scenario: {
        roundtrips: 1,
        maxErrors: 3,
        autoCommit: true,
        sequential: false,
      },
    },
  };

  return {
    freePlanDesignNotes: {
      maxActiveScenarios: MAKE_FREE_PLAN_LIMITS.maxActiveScenarios,
      monthlyCreditsLimit: MAKE_FREE_PLAN_LIMITS.monthlyCreditsLimit,
      estimatedDailyCreditBurn: '~6–10 ops/day (~180–300 ops/month for 1 daily post + analytics callback), staying well under 1,000 ops/month.',
      paidFeaturesAvoided: [
        'No high-frequency polling schedules (uses Instant Custom Webhooks)',
        'No Make Data Stores (Firebase Firestore remains the single authoritative store)',
        'No 3+ active scenarios (consolidated into 2 scenarios: Publisher Router + Analytics Collector)',
      ],
    },
    setupInstructions: [
      '1. Log into Make.com Free Plan and create a new Scenario -> More (...) -> Import Blueprint -> upload paanagam-social-publish-router.blueprint.json.',
      '2. Click Module 1 (Custom Webhook) -> Add webhook -> copy the generated https://hook.*.make.com/... URL into Paanagam Make Automation Settings.',
      '3. Generate/Copy the Paanagam Callback Secret from Make Automation Settings and set it in the HTTP Callback modules (header: X-Make-Callback-Secret).',
      '4. Map authorized connections in Modules 4, 5, and 6: Facebook Pages, Instagram for Business, and Google Business Profile.',
      '5. Run "Test Connection (Dry Run)" in Paanagam Intelligence first to verify Module 1 + Module 3 dry-run callback without posting publicly.',
      '6. Optionally import paanagam-analytics-collector.blueprint.json as Scenario 2 (max 2 active scenarios on Make Free Plan).',
    ],
    connectionMappings: [
      {
        module: 'Facebook Pages (Create a Post)',
        connectionType: 'Meta OAuth — Paanagam Café Official Page',
        requiredScopes: ['pages_manage_posts', 'pages_read_engagement'],
      },
      {
        module: 'Instagram for Business (Create Photo/Reel Post)',
        connectionType: 'Instagram Business Account linked to Facebook Page',
        requiredScopes: ['instagram_basic', 'instagram_content_publish', 'instagram_manage_insights'],
      },
      {
        module: 'Google Business Profile (Create Local Post)',
        connectionType: 'Google OAuth — Valayapatty Location',
        requiredScopes: ['https://www.googleapis.com/auth/business.manage'],
      },
      {
        module: 'HTTP Callback (Make a request)',
        connectionType: 'Header Authentication (X-Make-Callback-Secret)',
        targetEndpoint: `${baseUrl}/api/v1/make/callbacks/execution`,
      },
    ],
    blueprints: {
      socialPublishRouter: publishBlueprint,
      analyticsCollector: analyticsBlueprint,
    },
  };
}

/**
 * Complete Make Automation Workspace Snapshot for UI & Telemetry
 */
export async function getMakeAutomationWorkspace(params: {
  outletId?: string;
  restaurantId?: number;
  ownerUid?: string;
  appBaseUrl?: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}) {
  const outletId = normalizeOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);

  const [cfg, jobDocs, queueDocs, analyticsDocs, insights] = await Promise.all([
    getOrCreateMakeConfig({ outletId, adapter, idToken: params.idToken }),
    adapter
      .queryDocs<MakeExecutionJobRecord>(C.makeJobs, { field: 'outletId', value: outletId })
      .catch(() => []),
    adapter
      .queryDocs<MakeQueueItemContract>(C.growthContentQueue, { field: 'outletId', value: outletId })
      .catch(() => []),
    adapter
      .queryDocs<MakeAnalyticsSnapshotRecord>(C.makeAnalytics, { field: 'outletId', value: outletId })
      .catch(() => []),
    buildContentPerformanceInsights({
      outletId,
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      adapter,
      idToken: params.idToken,
    }),
  ]);

  const jobs = jobDocs
    .map((d) => d.data)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const errorLogs = jobs.filter((j) => j.status === 'failed' || j.status === 'blocked');
  const queueItems = queueDocs
    .map((d) => d.data)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const analyticsRecords = analyticsDocs
    .map((d) => d.data)
    .sort((a, b) => Date.parse(b.collectedAt) - Date.parse(a.collectedAt));

  const { istDate, istHour } = getIstDateParts();
  const dailyKey = `make_daily_6am:${outletId}:${istDate}`;
  const dailyRecord = await adapter.getDoc(C.idempotency, dailyKey);
  const schedulerStatus = !cfg.autoDaily6AmIstEnabled ? 'disabled'
    : dailyRecord?.status === 'running' ? (Number(dailyRecord.leaseUntil) > Date.now() ? 'running' : 'recovery_pending')
    : dailyRecord?.status === 'failed' ? 'retry_pending'
    : dailyRecord ? 'completed'
    : istHour < 6 ? 'scheduled' : 'pending';
  const scheduler = {
    enabled: cfg.autoDaily6AmIstEnabled,
    status: schedulerStatus,
    istDate,
    lastSuccessfulIstDate: cfg.lastDailyBatchIstDate,
    failedAt: dailyRecord?.failedAt ?? null,
    leaseExpiresAt: schedulerStatus === 'running' ? new Date(Number(dailyRecord?.leaseUntil)).toISOString() : null,
    schedule: '06:00 Asia/Kolkata',
    retryIntervalMinutes: 10,
    requiresHumanApproval: true,
  };
  const publicConfig = sanitizeMakeConfigForClient(cfg);
  const blueprintsBundle = getImportableMakeBlueprints({
    appBaseUrl: params.appBaseUrl,
    outletId,
  });

  const scenarioReadiness = {
    webhookConfigured: publicConfig.webhookConfigured,
    callbackAuthConfigured: publicConfig.hasCallbackSecret,
    lastDryRunPassed: jobs.some((j) => j.dryRun && j.status === 'dry_run_passed'),
    approvedPostsReadyCount: queueItems.filter((q) => q.approvalStatus === 'approved_ready').length,
    pendingApprovalCount: queueItems.filter((q) => q.approvalStatus === 'pending_human_approval').length,
    publishedCount: queueItems.filter((q) => q.approvalStatus === 'published').length,
    overallReady:
      publicConfig.webhookConfigured &&
      publicConfig.hasCallbackSecret &&
      publicConfig.scenarioStatus === 'active',
  };

  return {
    ok: true,
    outletId,
    config: publicConfig,
    scenarioReadiness,
    scheduler,
    executionHistory: jobs.slice(0, 60),
    errorLogs: errorLogs.slice(0, 30),
    analyticsRecords: analyticsRecords.slice(0, 40),
    performanceInsights: insights,
    approvedQueue: queueItems.filter((q) => q.approvalStatus === 'approved_ready').slice(0, 20),
    pendingQueue: queueItems.filter((q) => q.approvalStatus === 'pending_human_approval').slice(0, 20),
    blueprintsBundle,
  };
}

class MakeDaily6AmScheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  start() {
    if (this.timer) return;
    const runTick = async () => {
      if (this.running) return;
      this.running = true;
      try {
        const adapter = resolvePbosPersistenceAdapter();
        const configs = await adapter.queryDocs<MakeAutomationConfigRecord>(C.makeConfig);
        const outlets = new Set<string>([DEFAULT_PBOS_OUTLET_ID]);
        for (const { data } of configs) {
          if (data.autoDaily6AmIstEnabled && typeof data.outletId === 'string' && data.outletId.trim()) {
            outlets.add(normalizeOutletId(data.outletId));
          }
        }
        for (const outletId of outlets) {
          if (!this.timer) break;
          try {
            await runDaily6AmIstContentCheck({
              outletId,
              ...(outletId === DEFAULT_PBOS_OUTLET_ID ? { restaurantId: 1 } : {}),
              adapter,
            });
          } catch {
            console.error('[make-scheduler] Outlet content check failed; retry on next tick.');
          }
        }
      } catch {
        // Avoid logging credentials or provider response bodies.
        console.error('[make-scheduler] Daily content check failed; retry on next tick.');
      } finally {
        this.running = false;
      }
    };
    this.timer = setInterval(() => {
      void runTick();
    }, 10 * 60 * 1000);
    this.timer.unref?.();
    void runTick();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

export const makeDaily6AmScheduler = new MakeDaily6AmScheduler();
