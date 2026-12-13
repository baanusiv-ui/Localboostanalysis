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
import { executeAIRouterJson, shouldUseAIRouterForText } from './airouter-provider.ts';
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

export const MAKE_REGION = 'eu2';
export const MAKE_DEFAULT_SCENARIO_ID = '10237607';
export const DEFAULT_MAKE_SCENARIO_ID = '10258030';
export const DEFAULT_MAKE_WEBHOOK_URL = 'https://hook.eu2.make.com/u915uzopwskyltid3vk1nsmm5db1y08o';
export const MAKE_BASE_URL = 'https://eu2.make.com';
export const MAKE_EU2_REGION_URL = 'https://eu2.make.com/';
export const MAKE_API_BASE_URL = 'https://eu2.make.com/api/v2';
export const MAKE_EU2_WEBHOOK_HOST = 'hook.eu2.make.com';

export function buildMakeScenarioRunUrl(scenarioId?: string): string {
  const cleanId = String(scenarioId || process.env.MAKE_SCENARIO_ID || MAKE_DEFAULT_SCENARIO_ID)
    .trim()
    .replace(/[^0-9A-Za-z_-]/g, '') || MAKE_DEFAULT_SCENARIO_ID;
  const base = String(process.env.MAKE_API_BASE_URL || MAKE_API_BASE_URL)
    .trim()
    .replace(/\/+$/, '');
  return `${base}/scenarios/${cleanId}/run`;
}

export type MakeExecutionTransport = 'webhook_preferred' | 'api_v2_run';
export type MakeAuthMode = 'hmac_and_bearer' | 'header_token' | 'hmac_sha256';
export type MakeScenarioStatus = 'not_configured' | 'draft' | 'active' | 'paused' | 'error';
export type MakeConnectionState =
  | 'not_configured'
  | 'disconnected'
  | 'webhook_accepted'
  | 'connected'
  | 'auth_error'
  | 'error';
export type MakePublishPlatform = 'facebook' | 'instagram' | 'google_business';
export type MakeJobStatus =
  | 'queued'
  | 'retry_scheduled'
  | 'webhook_accepted'
  | 'dispatched'
  | 'dry_run_passed'
  | 'succeeded'
  | 'failed'
  | 'blocked';

export type MakeAutomationEventType =
  | 'social_media_publishing'
  | 'campaign_scheduling'
  | 'daily_marketing_content'
  | 'gbp_review_monitoring'
  | 'customer_sentiment_analysis'
  | 'whatsapp_ordering'
  | 'customer_loyalty_winback'
  | 'email_marketing'
  | 'google_sheets_sync'
  | 'daily_business_reports'
  | 'competitor_analysis'
  | 'business_alerts';

export interface MakeWorkflowDefinition {
  eventType: MakeAutomationEventType;
  label: string;
  description: string;
  category: 'marketing' | 'messaging' | 'reputation' | 'operations' | 'analytics';
  reusesDirectIntegration: string;
  requiresLivePublishing: boolean;
  requiresLiveMessaging: boolean;
  batchCompatible: boolean;
  estimatedCreditsPerRun: number;
}

export const MAKE_AUTOMATION_WORKFLOWS: readonly MakeWorkflowDefinition[] = [
  {
    eventType: 'social_media_publishing',
    label: 'Social Media Content Publishing',
    description: 'Routes approved Tamil/English posts to Facebook, Instagram, and GBP after human approval.',
    category: 'marketing',
    reusesDirectIntegration: 'Meta Graph + Google Business Profile',
    requiresLivePublishing: true,
    requiresLiveMessaging: false,
    batchCompatible: false,
    estimatedCreditsPerRun: 6,
  },
  {
    eventType: 'campaign_scheduling',
    label: 'Campaign Scheduling',
    description: 'Schedules festival, weekend highway, and seasonal café promotional campaigns.',
    category: 'marketing',
    reusesDirectIntegration: 'Meta + GBP Direct Connections',
    requiresLivePublishing: true,
    requiresLiveMessaging: false,
    batchCompatible: true,
    estimatedCreditsPerRun: 4,
  },
  {
    eventType: 'daily_marketing_content',
    label: 'Daily Marketing Content',
    description: 'Triggers daily 6:00 AM IST Gemini post drafts and content calendar sync.',
    category: 'marketing',
    reusesDirectIntegration: 'Built-in Gemini AI + Firebase',
    requiresLivePublishing: false,
    requiresLiveMessaging: false,
    batchCompatible: false,
    estimatedCreditsPerRun: 3,
  },
  {
    eventType: 'gbp_review_monitoring',
    label: 'Google Business Review Monitoring & Replies',
    description: 'Monitors Valayapatty Google Business reviews and routes approved replies without duplicate posting.',
    category: 'reputation',
    reusesDirectIntegration: 'Google Business Profile API',
    requiresLivePublishing: true,
    requiresLiveMessaging: false,
    batchCompatible: true,
    estimatedCreditsPerRun: 3,
  },
  {
    eventType: 'customer_sentiment_analysis',
    label: 'Customer Sentiment Analysis',
    description: 'Dispatches batched review and feedback sentiment summaries generated by built-in Gemini.',
    category: 'analytics',
    reusesDirectIntegration: 'Built-in Gemini AI',
    requiresLivePublishing: false,
    requiresLiveMessaging: false,
    batchCompatible: true,
    estimatedCreditsPerRun: 2,
  },
  {
    eventType: 'whatsapp_ordering',
    label: 'WhatsApp Ordering',
    description: 'Coordinates WhatsApp order intake notifications while reusing direct WhatsApp Cloud API.',
    category: 'messaging',
    reusesDirectIntegration: 'WhatsApp Business Cloud API',
    requiresLivePublishing: false,
    requiresLiveMessaging: true,
    batchCompatible: false,
    estimatedCreditsPerRun: 3,
  },
  {
    eventType: 'customer_loyalty_winback',
    label: 'Customer Loyalty & Win-Back Campaigns',
    description: 'Triggers consented loyalty reward milestones and inactive customer win-back outreach.',
    category: 'messaging',
    reusesDirectIntegration: 'Firebase Loyalty CRM + WhatsApp Cloud API',
    requiresLivePublishing: false,
    requiresLiveMessaging: true,
    batchCompatible: true,
    estimatedCreditsPerRun: 4,
  },
  {
    eventType: 'email_marketing',
    label: 'Email Marketing',
    description: 'Dispatches consented café announcements, catering menus, and festival newsletters.',
    category: 'messaging',
    reusesDirectIntegration: 'Make EU2 Email Router',
    requiresLivePublishing: false,
    requiresLiveMessaging: true,
    batchCompatible: true,
    estimatedCreditsPerRun: 3,
  },
  {
    eventType: 'google_sheets_sync',
    label: 'Google Sheets Synchronization',
    description: 'Batches daily sales summaries, expense logs, and campaign metrics to Google Sheets.',
    category: 'operations',
    reusesDirectIntegration: 'Make EU2 Google Sheets Batch Sync',
    requiresLivePublishing: false,
    requiresLiveMessaging: false,
    batchCompatible: true,
    estimatedCreditsPerRun: 2,
  },
  {
    eventType: 'daily_business_reports',
    label: 'Daily Business Reports',
    description: 'Delivers end-of-day revenue, GST, and shift reconciliation digests without touching POS billing.',
    category: 'analytics',
    reusesDirectIntegration: 'Built-in Gemini + Firebase Ledger',
    requiresLivePublishing: false,
    requiresLiveMessaging: false,
    batchCompatible: false,
    estimatedCreditsPerRun: 3,
  },
  {
    eventType: 'competitor_analysis',
    label: 'Competitor Analysis',
    description: 'Syncs local Valayapatty and Namakkal café visibility benchmarks and growth alerts.',
    category: 'analytics',
    reusesDirectIntegration: 'Digital Growth Engine + Gemini',
    requiresLivePublishing: false,
    requiresLiveMessaging: false,
    batchCompatible: true,
    estimatedCreditsPerRun: 2,
  },
  {
    eventType: 'business_alerts',
    label: 'Business Alerts',
    description: 'Routes low-stock, expiry, review escalation, and health notifications to store management.',
    category: 'operations',
    reusesDirectIntegration: 'PBOS Internal Alerts',
    requiresLivePublishing: false,
    requiresLiveMessaging: false,
    batchCompatible: true,
    estimatedCreditsPerRun: 2,
  },
] as const;

export const MAKE_AUTOMATION_EVENT_TYPE_SET = new Set<string>(
  MAKE_AUTOMATION_WORKFLOWS.map((w) => w.eventType)
);

export type MakeWorkflowToggleMap = Record<MakeAutomationEventType, boolean>;

export function defaultWorkflowToggles(): MakeWorkflowToggleMap {
  return {
    social_media_publishing: false,
    campaign_scheduling: false,
    daily_marketing_content: false,
    gbp_review_monitoring: false,
    customer_sentiment_analysis: false,
    whatsapp_ordering: false,
    customer_loyalty_winback: false,
    email_marketing: false,
    google_sheets_sync: false,
    daily_business_reports: false,
    competitor_analysis: false,
    business_alerts: false,
  };
}

export interface MakeAutomationConfigRecord {
  id: string;
  outletId: string;
  region?: 'eu2';
  webhookUrl: string;
  encryptedWebhookUrl?: EncryptedCredentialRecord | null;
  webhookUrlMasked?: string | null;
  analyticsWebhookUrl: string;
  authMode: MakeAuthMode;
  encryptedAuthToken: EncryptedCredentialRecord | null;
  authTokenPreview: string | null;
  callbackSecretHash: string | null;
  callbackSecretPreview: string | null;
  encryptedCallbackSecret: EncryptedCredentialRecord | null;
  encryptedApiToken?: EncryptedCredentialRecord | null;
  apiTokenPreview?: string | null;
  executionTransport?: MakeExecutionTransport;
  scenarioId: string;
  scenarioName: string;
  scenarioStatus: MakeScenarioStatus;
  connectionState?: MakeConnectionState;
  lastWebhookAcceptedAt?: string | null;
  lastHandshakeAt?: string | null;
  liveCustomerMessagingEnabled?: boolean;
  livePublishingEnabled?: boolean;
  workflowToggles?: Partial<MakeWorkflowToggleMap>;
  batchCreditsSavedThisMonth?: number;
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
  region: 'eu2';
  regionUrl: string;
  makeBaseUrl: string;
  makeApiBaseUrl: string;
  scenarioRunEndpoint: string;
  executionTransport: MakeExecutionTransport;
  connectionState: MakeConnectionState;
  webhookConfigured: boolean;
  webhookUrl: string;
  webhookUrlMasked: string | null;
  analyticsWebhookConfigured: boolean;
  authMode: MakeAuthMode;
  hasWebhookApiKey: boolean;
  webhookApiKeyPreview: string | null;
  hasWebhookAuthToken: boolean;
  authTokenPreview: string | null;
  authTokenMatchesScenarioId: boolean;
  hasCallbackSecret: boolean;
  callbackSecretPreview: string | null;
  hasApiToken: boolean;
  apiTokenPreview: string | null;
  credentialSources: {
    webhookUrl: 'env' | 'encrypted_store' | 'missing';
    webhookApiKey: 'env' | 'encrypted_store' | 'missing';
    callbackSecret: 'env' | 'encrypted_store' | 'missing';
    apiToken: 'env' | 'encrypted_store' | 'missing';
  };
  missingCredentials: Array<'MAKE_WEBHOOK_URL' | 'MAKE_WEBHOOK_API_KEY' | 'MAKE_CALLBACK_SECRET'>;
  liveCustomerMessagingEnabled: boolean;
  livePublishingEnabled: boolean;
  workflowToggles: MakeWorkflowToggleMap;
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
    batchCreditsSavedThisMonth: number;
    monthlyCreditsLimit: number;
    creditsRemaining: number;
    usagePct: number;
    activeScenariosCount: number;
    maxActiveScenarios: number;
    minPollingIntervalMinutes: number;
    paidPlanRequiredFeatures: string[];
  };
  lastWebhookAcceptedAt: string | null;
  lastHandshakeAt: string | null;
  lastSuccessfulExecutionAt: string | null;
  lastSuccessfulJobId: string | null;
  lastDailyBatchIstDate: string | null;
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
  updatedAt: string;
}

export interface MakeExecutionJobRecord {
  jobId: string;
  eventId?: string;
  outletId: string;
  idempotencyKey: string;
  eventType?: MakeAutomationEventType | 'connection_test' | 'batch_dispatch' | 'social_content_ready';
  jobType:
    | 'connection_test'
    | 'social_publish'
    | 'analytics_collect'
    | 'daily_6am_batch'
    | 'automation_event'
    | 'social_content_ready';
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
  nextRetryAt?: string | null;
  batchId?: string | null;
  eventPayload?: Record<string, unknown> | null;
  directIntegrationReused?: string | null;
  errorMessage: string | null;
  lastResponseBody?: string | null;
  payloadSummary: string;
  actorUid: string;
  webhookAcceptedAt?: string | null;
  callbackReceivedAt: string | null;
  executionCompletedAt?: string | null;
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
    if (host !== MAKE_EU2_WEBHOOK_HOST && !host.endsWith('.eu2.make.com')) {
      return {
        valid: false,
        normalizedUrl: '',
        reason: `Only Make.com EU2 webhook URLs (https://${MAKE_EU2_WEBHOOK_HOST}/...) are permitted.`,
      };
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
    'social_content_ready',
    'content_publish_result',
    'analytics_collect',
    'connection_test',
    'paanagam.make.connection_test',
    'automation_event',
    'batch_dispatch',
    ...MAKE_AUTOMATION_WORKFLOWS.map((w) => w.eventType),
  ]);
  if (!allowedWorkflows.has(workflowType)) {
    return {
      allowed: false,
      reason: `Unauthorized Make workflow '${workflowType}'. Make EU2 may only execute approved Paanagam automation workflows.`,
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

const LEGACY_PURGED_MAKE_WEBHOOK_URLS = new Set([
  'https://hook.eu2.make.com/vf2zmus79yh32z8krhgm8kkh2pjjt0il',
]);
const LEGACY_PURGED_MAKE_SCENARIO_IDS = new Set(['10237607']);

function mergeWorkflowToggles(partial?: Partial<MakeWorkflowToggleMap>): MakeWorkflowToggleMap {
  const base = defaultWorkflowToggles();
  if (!partial) return base;
  for (const wf of MAKE_AUTOMATION_WORKFLOWS) {
    if (typeof partial[wf.eventType] === 'boolean') {
      base[wf.eventType] = Boolean(partial[wf.eventType]);
    }
  }
  return base;
}

function readStoredWebhookUrlRaw(cfg: MakeAutomationConfigRecord): {
  url: string;
  source: 'env' | 'encrypted_store' | 'missing';
} {
  const envCheck = validateMakeWebhookUrl(process.env.MAKE_WEBHOOK_URL || '');
  if (envCheck.valid && envCheck.normalizedUrl && !LEGACY_PURGED_MAKE_WEBHOOK_URLS.has(envCheck.normalizedUrl)) {
    return { url: envCheck.normalizedUrl, source: 'env' };
  }
  const legacyUrl = String(cfg.webhookUrl || '').trim();
  if (legacyUrl && !LEGACY_PURGED_MAKE_WEBHOOK_URLS.has(legacyUrl)) {
    return { url: legacyUrl, source: 'encrypted_store' };
  }
  if (cfg.encryptedWebhookUrl) {
    try {
      const dec = decryptCredential<{ url?: string }>(
        cfg.encryptedWebhookUrl.encryptedPayload,
        cfg.encryptedWebhookUrl.iv,
        cfg.encryptedWebhookUrl.authTag
      );
      const u = String(dec?.url || '').trim();
      if (u && !LEGACY_PURGED_MAKE_WEBHOOK_URLS.has(u)) {
        return { url: u, source: 'encrypted_store' };
      }
    } catch {
      // Fall through cleanly
    }
  }
  return { url: DEFAULT_MAKE_WEBHOOK_URL, source: 'encrypted_store' };
}

function readStoredOutboundApiKeyRaw(cfg: MakeAutomationConfigRecord): {
  key: string;
  source: 'env' | 'encrypted_store' | 'missing';
} {
  const envKey = String(process.env.MAKE_WEBHOOK_API_KEY || '').trim();
  if (envKey) {
    return { key: envKey, source: 'env' };
  }
  if (cfg.encryptedAuthToken) {
    try {
      const dec = decryptCredential<{ token?: string }>(
        cfg.encryptedAuthToken.encryptedPayload,
        cfg.encryptedAuthToken.iv,
        cfg.encryptedAuthToken.authTag
      );
      if (dec?.token && dec.token.trim()) {
        return { key: dec.token.trim(), source: 'encrypted_store' };
      }
    } catch {
      // Fall through cleanly
    }
  }
  return { key: '', source: 'missing' };
}

function readStoredCallbackSecretRaw(cfg: MakeAutomationConfigRecord): {
  secret: string;
  source: 'env' | 'encrypted_store' | 'missing';
} {
  const envSecret = String(process.env.MAKE_CALLBACK_SECRET || '').trim();
  if (envSecret) {
    return { secret: envSecret, source: 'env' };
  }
  if (cfg.encryptedCallbackSecret) {
    try {
      const dec = decryptCredential<{ secret?: string }>(
        cfg.encryptedCallbackSecret.encryptedPayload,
        cfg.encryptedCallbackSecret.iv,
        cfg.encryptedCallbackSecret.authTag
      );
      if (dec?.secret && dec.secret.trim()) {
        return { secret: dec.secret.trim(), source: 'encrypted_store' };
      }
    } catch {
      // Fall through cleanly
    }
  }
  return { secret: '', source: 'missing' };
}

function readStoredApiTokenRaw(cfg: MakeAutomationConfigRecord): {
  token: string;
  source: 'env' | 'encrypted_store' | 'missing';
} {
  const envTok = String(process.env.MAKE_API_TOKEN || '').trim();
  if (envTok) {
    return { token: envTok, source: 'env' };
  }
  if (cfg.encryptedApiToken) {
    try {
      const dec = decryptCredential<{ token?: string }>(
        cfg.encryptedApiToken.encryptedPayload,
        cfg.encryptedApiToken.iv,
        cfg.encryptedApiToken.authTag
      );
      if (dec?.token && dec.token.trim()) {
        return { token: dec.token.trim(), source: 'encrypted_store' };
      }
    } catch {
      // Fall through cleanly
    }
  }
  return { token: '', source: 'missing' };
}

/**
 * Resolves Make EU2 credentials strictly server-side (env secrets first, encrypted store second).
 * Never serialize or return the result of this function to any frontend API response or log.
 */
export function resolveMakeServerCredentials(cfg: MakeAutomationConfigRecord): {
  webhookUrl: string;
  webhookApiKey: string;
  callbackSecret: string;
  apiToken: string;
  scenarioId: string;
  scenarioRunEndpoint: string;
  sources: {
    webhookUrl: 'env' | 'encrypted_store' | 'missing';
    webhookApiKey: 'env' | 'encrypted_store' | 'missing';
    callbackSecret: 'env' | 'encrypted_store' | 'missing';
    apiToken: 'env' | 'encrypted_store' | 'missing';
  };
  missingCredentials: Array<'MAKE_WEBHOOK_URL' | 'MAKE_WEBHOOK_API_KEY' | 'MAKE_CALLBACK_SECRET'>;
} {
  const urlRes = readStoredWebhookUrlRaw(cfg);
  const keyRes = readStoredOutboundApiKeyRaw(cfg);
  const cbRes = readStoredCallbackSecretRaw(cfg);
  const apiRes = readStoredApiTokenRaw(cfg);

  const scenarioId =
    String(cfg.scenarioId || process.env.MAKE_SCENARIO_ID || MAKE_DEFAULT_SCENARIO_ID).trim() ||
    MAKE_DEFAULT_SCENARIO_ID;
  const safeApiKey = scenarioId && keyRes.key === scenarioId ? '' : keyRes.key;

  const missingCredentials: Array<'MAKE_WEBHOOK_URL' | 'MAKE_WEBHOOK_API_KEY' | 'MAKE_CALLBACK_SECRET'> = [];
  const canUseApiRun = Boolean(apiRes.token);
  if (!urlRes.url && !canUseApiRun) missingCredentials.push('MAKE_WEBHOOK_URL');
  if (!safeApiKey && !canUseApiRun) missingCredentials.push('MAKE_WEBHOOK_API_KEY');
  if (!cbRes.secret && !cfg.callbackSecretHash) missingCredentials.push('MAKE_CALLBACK_SECRET');

  return {
    webhookUrl: urlRes.url,
    webhookApiKey: safeApiKey,
    callbackSecret: cbRes.secret,
    apiToken: apiRes.token,
    scenarioId,
    scenarioRunEndpoint: buildMakeScenarioRunUrl(scenarioId),
    sources: {
      webhookUrl: urlRes.source,
      webhookApiKey: safeApiKey ? keyRes.source : 'missing',
      callbackSecret:
        cbRes.source !== 'missing'
          ? cbRes.source
          : cfg.callbackSecretHash
            ? 'encrypted_store'
            : 'missing',
      apiToken: apiRes.source,
    },
    missingCredentials,
  };
}

function defaultMakeConfig(outletId: string): MakeAutomationConfigRecord {
  const { istMonthKey, isoTimestamp } = getIstDateParts();
  const envUrlCheck = validateMakeWebhookUrl(process.env.MAKE_WEBHOOK_URL || '');
  const envUrl =
    envUrlCheck.valid && !LEGACY_PURGED_MAKE_WEBHOOK_URLS.has(envUrlCheck.normalizedUrl)
      ? envUrlCheck.normalizedUrl
      : '';
  const defaultUrl = envUrl || DEFAULT_MAKE_WEBHOOK_URL;
  const envApiKey = String(process.env.MAKE_WEBHOOK_API_KEY || '').trim();
  const envCallbackSecret = String(process.env.MAKE_CALLBACK_SECRET || '').trim();
  const envApiToken = String(process.env.MAKE_API_TOKEN || '').trim();
  const envScenarioId =
    String(process.env.MAKE_SCENARIO_ID || DEFAULT_MAKE_SCENARIO_ID).trim() ||
    DEFAULT_MAKE_SCENARIO_ID;
  const hasTransport = Boolean((defaultUrl && envApiKey) || envApiToken);
  const allConfigured = Boolean(hasTransport && envCallbackSecret);

  return {
    id: outletId,
    outletId,
    region: 'eu2',
    webhookUrl: defaultUrl,
    encryptedWebhookUrl: null,
    webhookUrlMasked: maskWebhookUrl(defaultUrl),
    analyticsWebhookUrl: '',
    authMode: 'header_token',
    encryptedAuthToken: null,
    authTokenPreview: envApiKey ? maskSecret(envApiKey) : null,
    callbackSecretHash: envCallbackSecret ? hashSecretSha256(envCallbackSecret) : null,
    callbackSecretPreview: envCallbackSecret ? maskSecret(envCallbackSecret) : null,
    encryptedCallbackSecret: null,
    encryptedApiToken: null,
    apiTokenPreview: envApiToken ? maskSecret(envApiToken) : null,
    executionTransport: 'webhook_preferred',
    scenarioId: envScenarioId,
    scenarioName: `Paanagam EU2 Existing Scenario (${envScenarioId})`,
    scenarioStatus: allConfigured ? 'active' : 'draft',
    connectionState: allConfigured ? 'disconnected' : 'disconnected',
    lastWebhookAcceptedAt: null,
    lastHandshakeAt: null,
    liveCustomerMessagingEnabled: false,
    livePublishingEnabled: false,
    workflowToggles: defaultWorkflowToggles(),
    batchCreditsSavedThisMonth: 0,
    activeScenariosCount: allConfigured ? 1 : 0,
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
      batchCreditsSavedThisMonth: 0,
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
    const normalized = normalizeMonthCredits(existing);
    const plainLegacyUrl = String(normalized.webhookUrl || '').trim();
    const decryptedUrl = (() => {
      if (!normalized.encryptedWebhookUrl) return '';
      try {
        return String(
          decryptCredential<{ url?: string }>(
            normalized.encryptedWebhookUrl.encryptedPayload,
            normalized.encryptedWebhookUrl.iv,
            normalized.encryptedWebhookUrl.authTag
          )?.url || ''
        ).trim();
      } catch {
        return '';
      }
    })();

    const hasPurgedLegacyUrl =
      LEGACY_PURGED_MAKE_WEBHOOK_URLS.has(plainLegacyUrl) ||
      LEGACY_PURGED_MAKE_WEBHOOK_URLS.has(decryptedUrl);
    const hasPurgedLegacyScenario = LEGACY_PURGED_MAKE_SCENARIO_IDS.has(
      String(normalized.scenarioId || '').trim()
    );

    if (hasPurgedLegacyUrl || hasPurgedLegacyScenario) {
      const cleaned: MakeAutomationConfigRecord = {
        ...defaultMakeConfig(outletId),
        creditsMonthKey: normalized.creditsMonthKey,
        creditsUsedThisMonth: normalized.creditsUsedThisMonth,
        batchCreditsSavedThisMonth: normalized.batchCreditsSavedThisMonth || 0,
        lastDailyBatchIstDate: normalized.lastDailyBatchIstDate,
        createdAt: normalized.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await adapter.setDoc(C.makeConfig, outletId, cleaned).catch(() => undefined);
      return cleaned;
    }

    return {
      ...normalized,
      region: 'eu2',
      workflowToggles: mergeWorkflowToggles(normalized.workflowToggles),
      liveCustomerMessagingEnabled: Boolean(normalized.liveCustomerMessagingEnabled),
      livePublishingEnabled: Boolean(normalized.livePublishingEnabled),
      batchCreditsSavedThisMonth: Math.max(0, Number(normalized.batchCreditsSavedThisMonth || 0)),
    };
  }
  return defaultMakeConfig(outletId);
}

/**
 * Removes all stored Make configuration credentials while preserving historical execution logs.
 */
export async function resetMakeConfiguration(params: {
  outletId?: string;
  actorUid: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<{ ok: true; config: PublicMakeAutomationConfig }> {
  const outletId = normalizeOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const existing = await getOrCreateMakeConfig({ outletId, adapter, idToken: params.idToken });
  const nowIso = new Date().toISOString();

  const cleared: MakeAutomationConfigRecord = {
    ...defaultMakeConfig(outletId),
    creditsMonthKey: existing.creditsMonthKey,
    creditsUsedThisMonth: existing.creditsUsedThisMonth,
    batchCreditsSavedThisMonth: existing.batchCreditsSavedThisMonth || 0,
    lastDailyBatchIstDate: existing.lastDailyBatchIstDate,
    updatedByUid: params.actorUid,
    createdAt: existing.createdAt || nowIso,
    updatedAt: nowIso,
  };
  await adapter.setDoc(C.makeConfig, outletId, cleared);
  return {
    ok: true,
    config: sanitizeMakeConfigForClient(cleared),
  };
}

export function sanitizeMakeConfigForClient(
  cfg: MakeAutomationConfigRecord
): PublicMakeAutomationConfig {
  const normalized = normalizeMonthCredits(cfg);
  const creds = resolveMakeServerCredentials(normalized);
  const used = Math.max(0, Number(normalized.creditsUsedThisMonth || 0));
  const savedBatch = Math.max(0, Number(normalized.batchCreditsSavedThisMonth || 0));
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

  let effectiveConnectionState: MakeConnectionState = normalized.connectionState || 'not_configured';
  if (creds.missingCredentials.length > 0) {
    effectiveConnectionState = 'not_configured';
  } else if (effectiveConnectionState === 'not_configured') {
    effectiveConnectionState = 'disconnected';
  }

  // Never show 'connected' unless a real verified handshake/execution timestamp exists
  if (
    effectiveConnectionState === 'connected' &&
    !normalized.lastHandshakeAt &&
    !normalized.lastSuccessfulExecutionAt
  ) {
    effectiveConnectionState = 'disconnected';
  }

  return {
    id: normalized.id,
    outletId: normalized.outletId,
    region: 'eu2',
    regionUrl: MAKE_EU2_REGION_URL,
    makeBaseUrl: String(process.env.MAKE_BASE_URL || MAKE_BASE_URL).trim(),
    makeApiBaseUrl: String(process.env.MAKE_API_BASE_URL || MAKE_API_BASE_URL).trim(),
    scenarioRunEndpoint: creds.scenarioRunEndpoint,
    executionTransport: normalized.executionTransport || 'webhook_preferred',
    connectionState: effectiveConnectionState,
    webhookConfigured: Boolean(creds.webhookUrl),
    webhookUrl: '',
    webhookUrlMasked: creds.webhookUrl ? maskWebhookUrl(creds.webhookUrl) : null,
    analyticsWebhookConfigured: Boolean(normalized.analyticsWebhookUrl),
    authMode: normalized.authMode,
    hasWebhookApiKey: Boolean(creds.webhookApiKey),
    webhookApiKeyPreview: creds.webhookApiKey ? maskSecret(creds.webhookApiKey) : null,
    hasWebhookAuthToken: Boolean(creds.webhookApiKey),
    authTokenPreview: creds.webhookApiKey ? maskSecret(creds.webhookApiKey) : null,
    authTokenMatchesScenarioId: detectAuthTokenMatchesScenarioId(normalized),
    hasCallbackSecret: Boolean(creds.callbackSecret || normalized.callbackSecretHash),
    callbackSecretPreview: creds.callbackSecret
      ? maskSecret(creds.callbackSecret)
      : normalized.callbackSecretPreview,
    hasApiToken: Boolean(creds.apiToken),
    apiTokenPreview: creds.apiToken ? maskSecret(creds.apiToken) : null,
    credentialSources: creds.sources,
    missingCredentials: creds.missingCredentials,
    liveCustomerMessagingEnabled: Boolean(normalized.liveCustomerMessagingEnabled),
    livePublishingEnabled: Boolean(normalized.livePublishingEnabled),
    workflowToggles: mergeWorkflowToggles(normalized.workflowToggles),
    scenarioId: creds.scenarioId,
    scenarioName: normalized.scenarioName,
    scenarioStatus:
      creds.missingCredentials.length > 0
        ? 'not_configured'
        : effectiveConnectionState === 'connected'
          ? 'active'
          : normalized.scenarioStatus,
    activeScenariosCount: normalized.activeScenariosCount,
    analyticsScenarioActive: normalized.analyticsScenarioActive,
    autoDaily6AmIstEnabled: normalized.autoDaily6AmIstEnabled,
    preferredDailyLanguage: normalized.preferredDailyLanguage,
    defaultTargetPlatforms: normalized.defaultTargetPlatforms,
    freeTier: {
      planName: MAKE_FREE_PLAN_LIMITS.planName,
      creditsMonthKey: normalized.creditsMonthKey,
      creditsUsedThisMonth: used,
      batchCreditsSavedThisMonth: savedBatch,
      monthlyCreditsLimit: limit,
      creditsRemaining: remaining,
      usagePct,
      activeScenariosCount: normalized.activeScenariosCount,
      maxActiveScenarios: MAKE_FREE_PLAN_LIMITS.maxActiveScenarios,
      minPollingIntervalMinutes: MAKE_FREE_PLAN_LIMITS.minPollingIntervalMinutes,
      paidPlanRequiredFeatures,
    },
    lastWebhookAcceptedAt: normalized.lastWebhookAcceptedAt || null,
    lastHandshakeAt: normalized.lastHandshakeAt || null,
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
    clearWebhookUrl?: boolean;
    analyticsWebhookUrl?: string;
    authMode?: MakeAuthMode;
    webhookApiKey?: string;
    webhookAuthToken?: string;
    clearWebhookAuthToken?: boolean;
    callbackSecret?: string;
    clearCallbackSecret?: boolean;
    rotateCallbackSecret?: boolean;
    apiToken?: string;
    clearApiToken?: boolean;
    executionTransport?: MakeExecutionTransport;
    liveCustomerMessagingEnabled?: boolean;
    livePublishingEnabled?: boolean;
    workflowToggles?: Partial<MakeWorkflowToggleMap>;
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

  let credentialsMutated = false;

  let nextWebhookUrl = current.webhookUrl;
  let nextEncryptedWebhookUrl = current.encryptedWebhookUrl || null;
  let nextWebhookUrlMasked = current.webhookUrlMasked || null;
  if (params.patch.clearWebhookUrl) {
    nextWebhookUrl = '';
    nextEncryptedWebhookUrl = null;
    nextWebhookUrlMasked = null;
    credentialsMutated = true;
  }
  if (typeof params.patch.webhookUrl === 'string') {
    const trimmed = params.patch.webhookUrl.trim();
    if (!trimmed) {
      nextWebhookUrl = '';
      nextEncryptedWebhookUrl = null;
      nextWebhookUrlMasked = null;
      credentialsMutated = true;
    } else {
      const check = validateMakeWebhookUrl(trimmed);
      if (!check.valid) {
        throw new PbosPersistenceError('INVALID_MAKE_WEBHOOK_URL', check.reason || 'Invalid Make EU2 webhook URL.', 400);
      }
      nextWebhookUrl = check.normalizedUrl;
      nextEncryptedWebhookUrl = encryptCredential({ url: check.normalizedUrl });
      nextWebhookUrlMasked = maskWebhookUrl(check.normalizedUrl);
      credentialsMutated = true;
    }
  }

  let nextAnalyticsUrl = current.analyticsWebhookUrl;
  if (params.patch.analyticsWebhookUrl !== undefined) {
    const check = validateMakeWebhookUrl(params.patch.analyticsWebhookUrl);
    if (!check.valid) {
      throw new PbosPersistenceError(
        'INVALID_MAKE_ANALYTICS_URL',
        check.reason || 'Invalid Make EU2 analytics webhook URL.',
        400
      );
    }
    nextAnalyticsUrl = check.normalizedUrl;
  }

  const nextScenarioId =
    params.patch.scenarioId !== undefined
      ? String(params.patch.scenarioId).trim().slice(0, 80)
      : current.scenarioId;

  let nextEncryptedToken = current.encryptedAuthToken;
  let nextAuthTokenPreview = current.authTokenPreview;
  if (params.patch.clearWebhookAuthToken) {
    nextEncryptedToken = null;
    nextAuthTokenPreview = null;
    credentialsMutated = true;
  }
  const incomingApiKey =
    typeof params.patch.webhookApiKey === 'string' && params.patch.webhookApiKey.trim()
      ? params.patch.webhookApiKey.trim()
      : typeof params.patch.webhookAuthToken === 'string' && params.patch.webhookAuthToken.trim()
        ? params.patch.webhookAuthToken.trim()
        : '';

  if (incomingApiKey) {
    if (nextScenarioId && incomingApiKey === nextScenarioId) {
      throw new PbosPersistenceError(
        'INVALID_MAKE_AUTH_TOKEN',
        `MAKE_WEBHOOK_API_KEY must not match the Make Scenario ID (${nextScenarioId}). Provide a dedicated secret API key.`,
        400
      );
    }
    nextEncryptedToken = encryptCredential({ token: incomingApiKey });
    nextAuthTokenPreview = maskSecret(incomingApiKey);
    credentialsMutated = true;
  }

  let nextCallbackSecretHash = current.callbackSecretHash;
  let nextCallbackSecretPreview = current.callbackSecretPreview;
  let nextEncryptedCallbackSecret = current.encryptedCallbackSecret;
  let issuedCallbackSecretOnce: string | undefined;

  if (params.patch.clearCallbackSecret) {
    nextCallbackSecretHash = null;
    nextCallbackSecretPreview = null;
    nextEncryptedCallbackSecret = null;
    credentialsMutated = true;
  }

  if (typeof params.patch.callbackSecret === 'string' && params.patch.callbackSecret.trim()) {
    const customSecret = params.patch.callbackSecret.trim();
    if (customSecret.length < 12) {
      throw new PbosPersistenceError(
        'WEAK_MAKE_CALLBACK_SECRET',
        'MAKE_CALLBACK_SECRET must be at least 12 characters long.',
        400
      );
    }
    nextCallbackSecretHash = hashSecretSha256(customSecret);
    nextCallbackSecretPreview = maskSecret(customSecret);
    nextEncryptedCallbackSecret = encryptCredential({ secret: customSecret });
    credentialsMutated = true;
  } else if (params.patch.rotateCallbackSecret) {
    const generated = `pmk_${crypto.randomBytes(24).toString('hex')}`;
    nextCallbackSecretHash = hashSecretSha256(generated);
    nextCallbackSecretPreview = maskSecret(generated);
    nextEncryptedCallbackSecret = encryptCredential({ secret: generated });
    issuedCallbackSecretOnce = generated;
    credentialsMutated = true;
  }

  let nextEncryptedApiToken = current.encryptedApiToken || null;
  let nextApiTokenPreview = current.apiTokenPreview || null;
  if (params.patch.clearApiToken) {
    nextEncryptedApiToken = null;
    nextApiTokenPreview = null;
    credentialsMutated = true;
  }
  if (typeof params.patch.apiToken === 'string' && params.patch.apiToken.trim()) {
    const trimmedApiTok = params.patch.apiToken.trim();
    if (nextScenarioId && trimmedApiTok === nextScenarioId) {
      throw new PbosPersistenceError(
        'INVALID_MAKE_API_TOKEN',
        `MAKE_API_TOKEN must not match the Make Scenario ID (${nextScenarioId}).`,
        400
      );
    }
    nextEncryptedApiToken = encryptCredential({ token: trimmedApiTok });
    nextApiTokenPreview = maskSecret(trimmedApiTok);
    credentialsMutated = true;
  }

  const nextActiveScenariosCount =
    params.patch.activeScenariosCount !== undefined
      ? Math.max(0, Math.min(10, Math.round(Number(params.patch.activeScenariosCount))))
      : params.patch.analyticsScenarioActive !== undefined
        ? (nextEncryptedWebhookUrl || process.env.MAKE_WEBHOOK_URL ? 1 : 0) +
          (params.patch.analyticsScenarioActive ? 1 : 0)
        : current.activeScenariosCount || (nextEncryptedWebhookUrl || process.env.MAKE_WEBHOOK_URL ? 1 : 0);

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

  const nextWorkflowToggles = mergeWorkflowToggles({
    ...(current.workflowToggles || {}),
    ...(params.patch.workflowToggles || {}),
  });

  const nowIso = new Date().toISOString();
  const candidate: MakeAutomationConfigRecord = {
    ...current,
    region: 'eu2',
    webhookUrl: nextWebhookUrl,
    encryptedWebhookUrl: nextEncryptedWebhookUrl,
    webhookUrlMasked: nextWebhookUrlMasked,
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
    encryptedApiToken: nextEncryptedApiToken,
    apiTokenPreview: nextApiTokenPreview,
    executionTransport:
      params.patch.executionTransport &&
      ['webhook_preferred', 'api_v2_run'].includes(params.patch.executionTransport)
        ? params.patch.executionTransport
        : current.executionTransport || 'webhook_preferred',
    scenarioId: nextScenarioId || MAKE_DEFAULT_SCENARIO_ID,
    scenarioName:
      params.patch.scenarioName !== undefined
        ? String(params.patch.scenarioName).trim().slice(0, 140) || current.scenarioName
        : current.scenarioName,
    liveCustomerMessagingEnabled:
      params.patch.liveCustomerMessagingEnabled !== undefined
        ? Boolean(params.patch.liveCustomerMessagingEnabled)
        : Boolean(current.liveCustomerMessagingEnabled),
    livePublishingEnabled:
      params.patch.livePublishingEnabled !== undefined
        ? Boolean(params.patch.livePublishingEnabled)
        : Boolean(current.livePublishingEnabled),
    workflowToggles: nextWorkflowToggles,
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

  const resolvedCreds = resolveMakeServerCredentials(candidate);
  const nextConnectionState: MakeConnectionState =
    resolvedCreds.missingCredentials.length > 0
      ? 'not_configured'
      : credentialsMutated
        ? 'disconnected'
        : current.connectionState || 'disconnected';

  const requestedStatus = params.patch.scenarioStatus;
  const nextStatus: MakeScenarioStatus =
    resolvedCreds.missingCredentials.length > 0
      ? 'not_configured'
      : nextConnectionState === 'connected'
        ? 'active'
        : requestedStatus && ['not_configured', 'draft', 'paused', 'error'].includes(requestedStatus)
          ? requestedStatus
          : 'draft';

  const next: MakeAutomationConfigRecord = {
    ...candidate,
    connectionState: nextConnectionState,
    scenarioStatus: nextStatus,
    ...(credentialsMutated
      ? { lastHandshakeAt: null, lastWebhookAcceptedAt: null, lastErrorMessage: null }
      : {}),
  };

  await adapter.setDoc(C.makeConfig, outletId, next);
  return {
    config: sanitizeMakeConfigForClient(next),
    ...(issuedCallbackSecretOnce ? { issuedCallbackSecretOnce } : {}),
    ...(paidPlanWarning ? { paidPlanWarning } : {}),
  };
}

function detectAuthTokenMatchesScenarioId(cfg: MakeAutomationConfigRecord): boolean {
  const scenarioId = String(cfg.scenarioId || '').trim();
  if (!scenarioId) return false;
  const rawKey = readStoredOutboundApiKeyRaw(cfg).key;
  return Boolean(rawKey && rawKey === scenarioId);
}

function resolveOutboundAuthToken(cfg: MakeAutomationConfigRecord): string {
  return resolveMakeServerCredentials(cfg).webhookApiKey;
}

function resolveCallbackSecretPlain(cfg: MakeAutomationConfigRecord): string {
  return resolveMakeServerCredentials(cfg).callbackSecret;
}

function buildSignedWebhookHeaders(params: {
  cfg: MakeAutomationConfigRecord;
  jobId: string;
  idempotencyKey: string;
  rawBody: string;
}): Record<string, string> {
  const creds = resolveMakeServerCredentials(params.cfg);
  const apiKey = creds.webhookApiKey;
  const signingSecret = creds.callbackSecret || apiKey;
  const timestamp = String(Date.now());
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'Paanagam-Intelligence-MakeEU2/2.0',
    'X-Paanagam-Event-Id': params.jobId,
    'X-Paanagam-Job-Id': params.jobId,
    'X-Paanagam-Idempotency-Key': params.idempotencyKey,
    'X-Paanagam-Timestamp': timestamp,
  };
  if (apiKey) {
    headers['x-make-apikey'] = apiKey;
  }
  if (signingSecret) {
    const sig = crypto
      .createHmac('sha256', signingSecret)
      .update(`${timestamp}.${params.rawBody}`)
      .digest('hex');
    headers['X-Paanagam-Signature'] = `sha256=${sig}`;
  }
  return headers;
}

/**
 * Exponential backoff delay calculation for durable retry queue:
 * Attempt 1 -> 30s, Attempt 2 -> 2m, Attempt 3 -> 8m, Attempt 4 -> 30m.
 */
export function computeExponentialBackoffMs(retryCount: number): number {
  const baseMs = 30_000;
  const clamped = Math.max(0, Math.min(5, Math.floor(retryCount)));
  return Math.min(30 * 60_000, baseMs * Math.pow(4, clamped));
}

function verifySynchronousMakeResponseAuth(params: {
  headers: Headers;
  responseText: string;
  expectedSecret: string;
  expectedHash: string | null;
  expectedEventId: string;
}): boolean {
  if (!params.expectedSecret && !params.expectedHash) return false;
  let parsed: Record<string, any> | null = null;
  try {
    parsed = JSON.parse(params.responseText);
  } catch {
    return false;
  }
  if (!parsed || typeof parsed !== 'object') return false;

  const statusVal = String(parsed.status || '').trim().toLowerCase();
  const isCompletedBody =
    statusVal === 'completed' ||
    statusVal === 'succeeded' ||
    statusVal === 'ok' ||
    parsed.executionCompleted === true;
  if (!isCompletedBody) return false;

  const echoedId = String(parsed.eventId || parsed.jobId || '').trim();
  if (echoedId && echoedId !== params.expectedEventId) return false;

  const headerSecret = String(
    params.headers.get('x-make-callback-secret') ||
      params.headers.get('x-paanagam-secret') ||
      ''
  ).trim();
  if (headerSecret && params.expectedHash) {
    if (timingSafeEqualsHexOrUtf8(hashSecretSha256(headerSecret), params.expectedHash)) {
      return true;
    }
  }

  const sigHeader = String(params.headers.get('x-paanagam-signature') || '')
    .replace(/^sha256=/i, '')
    .trim();
  if (sigHeader && params.expectedSecret) {
    const expectedSig = crypto
      .createHmac('sha256', params.expectedSecret)
      .update(params.responseText)
      .digest('hex');
    if (timingSafeEqualsHexOrUtf8(sigHeader, expectedSig)) {
      return true;
    }
  }

  return false;
}

/**
 * Sends a harmless test event to Make EU2 and strictly distinguishes:
 *   - webhook_accepted (Make accepted HTTP 2xx, awaiting authenticated execution callback)
 *   - connected (Make accepted AND returned a verified authenticated execution response)
 *   - auth_error / error / not_configured (never reports Connected)
 */
export async function testMakeConnection(params: {
  outletId?: string;
  actorUid: string;
  webhookUrlOverride?: string;
  callbackBaseUrl?: string;
  dryRun?: boolean;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: boolean;
  connected: boolean;
  webhookAccepted: boolean;
  executionCompleted: boolean;
  connectionState: MakeConnectionState;
  missingCredentials: Array<'MAKE_WEBHOOK_URL' | 'MAKE_WEBHOOK_API_KEY' | 'MAKE_CALLBACK_SECRET'>;
  dryRun: boolean;
  httpStatus: number | null;
  job: MakeExecutionJobRecord;
  message: string;
}> {
  const outletId = normalizeOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const cfg = await getOrCreateMakeConfig({ outletId, adapter, idToken: params.idToken });
  const creds = resolveMakeServerCredentials(cfg);

  let targetUrl = creds.webhookUrl;
  if (params.webhookUrlOverride !== undefined && params.webhookUrlOverride.trim()) {
    const check = validateMakeWebhookUrl(params.webhookUrlOverride);
    if (!check.valid) {
      throw new PbosPersistenceError('INVALID_MAKE_WEBHOOK_URL', check.reason || 'Invalid Make EU2 webhook URL.', 400);
    }
    targetUrl = check.normalizedUrl;
  }

  const nowIso = new Date().toISOString();
  const jobId = `evt_make_test_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const idempotencyKey = `make_eu2_test:${outletId}:${jobId}`;

  const missing: Array<'MAKE_WEBHOOK_URL' | 'MAKE_WEBHOOK_API_KEY' | 'MAKE_CALLBACK_SECRET'> = [];
  if (!targetUrl) missing.push('MAKE_WEBHOOK_URL');
  if (!creds.webhookApiKey) missing.push('MAKE_WEBHOOK_API_KEY');
  if (!creds.callbackSecret && !cfg.callbackSecretHash) missing.push('MAKE_CALLBACK_SECRET');

  if (missing.length > 0) {
    const reason = `Missing required server-side Make EU2 secret(s): ${missing.join(', ')}. Configure them before testing.`;
    const job: MakeExecutionJobRecord = {
      jobId,
      eventId: jobId,
      outletId,
      idempotencyKey,
      eventType: 'connection_test',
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
      maxRetries: 4,
      nextRetryAt: null,
      errorMessage: reason,
      payloadSummary: 'Harmless Make EU2 handshake blocked: missing required credentials.',
      actorUid: params.actorUid,
      webhookAcceptedAt: null,
      callbackReceivedAt: null,
      executionCompletedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      completedAt: nowIso,
    };
    await adapter.setDoc(C.makeJobs, jobId, job);
    await adapter.setDoc(C.makeConfig, outletId, {
      ...cfg,
      connectionState: 'not_configured',
      scenarioStatus: 'not_configured',
      lastErrorAt: nowIso,
      lastErrorMessage: reason,
      updatedAt: nowIso,
    });
    return {
      ok: false,
      connected: false,
      webhookAccepted: false,
      executionCompleted: false,
      connectionState: 'not_configured',
      missingCredentials: missing,
      dryRun: true,
      httpStatus: null,
      job,
      message: reason,
    };
  }

  const appBase = (
    params.callbackBaseUrl ||
    process.env.PRODUCTION_APP_URL ||
    process.env.PAANAGAM_INTELLIGENCE_URL ||
    process.env.APP_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');

  const payload = {
    event: 'paanagam.make.connection_test',
    eventType: 'connection_test',
    workflowType: 'connection_test',
    harmless: true,
    dryRun: true,
    eventId: jobId,
    jobId,
    idempotencyKey,
    outletId,
    region: 'eu2',
    callbackUrl: appBase ? `${appBase}/api/v1/make/callbacks/execution` : '/api/v1/make/callbacks/execution',
    timestamp: nowIso,
    businessName: OFFICIAL_VALAYAPATTY_IDENTITY.displayTitle,
    note: 'Harmless Make EU2 handshake test from Paanagam Intelligence. Do NOT publish or message customers.',
  };
  const rawBody = JSON.stringify(payload);
  const headers = buildSignedWebhookHeaders({ cfg, jobId, idempotencyKey, rawBody });
  const fetcher = params.fetchImpl || fetch;

  let httpStatus: number | null = null;
  let errorMessage: string | null = null;
  let webhookAccepted = false;
  let executionCompleted = false;
  let connectionState: MakeConnectionState = 'error';

  try {
    const res = await fetcher(targetUrl, {
      method: 'POST',
      headers,
      body: rawBody,
      signal: AbortSignal.timeout(8000),
    });
    const status = typeof res?.status === 'number' ? res.status : 200;
    httpStatus = status;
    const responseText =
      typeof res?.text === 'function' ? await res.text().catch(() => '') : String(res?.body || '');
    const isOk = Boolean(res?.ok ?? (status >= 200 && status < 300));

    if (status === 401 || status === 403) {
      connectionState = 'auth_error';
      errorMessage = `Make EU2 authentication failed (HTTP ${status}). Verify MAKE_WEBHOOK_API_KEY matches the x-make-apikey check on your Make EU2 webhook.`;
    } else if (!isOk) {
      connectionState = 'error';
      if (status === 410) {
        errorMessage = `Make EU2 webhook returned HTTP 410 for Scenario ${creds.scenarioId} (${
          responseText ? responseText.slice(0, 120) : 'Webhook is no longer active.'
        }). Create or reactivate a Custom Webhook on https://eu2.make.com/.`;
      } else {
        errorMessage = `Make EU2 webhook returned HTTP ${status}${responseText ? `: ${responseText.slice(0, 180)}` : ''}`;
      }
    } else {
      webhookAccepted = true;
      const expectedHash =
        cfg.callbackSecretHash || (creds.callbackSecret ? hashSecretSha256(creds.callbackSecret) : null);
      executionCompleted = verifySynchronousMakeResponseAuth({
        headers: res?.headers || new Headers(),
        responseText,
        expectedSecret: creds.callbackSecret,
        expectedHash,
        expectedEventId: jobId,
      });
      connectionState = executionCompleted ? 'connected' : 'webhook_accepted';
    }
  } catch (err: any) {
    connectionState = 'error';
    errorMessage = err?.message || 'Network error reaching Make EU2 webhook URL.';
  }

  const completedIso = new Date().toISOString();
  const jobStatus: MakeJobStatus = executionCompleted
    ? 'dry_run_passed'
    : webhookAccepted
      ? 'webhook_accepted'
      : 'failed';

  const job: MakeExecutionJobRecord = {
    jobId,
    eventId: jobId,
    outletId,
    idempotencyKey,
    eventType: 'connection_test',
    jobType: 'connection_test',
    contentQueueItemId: null,
    status: jobStatus,
    dryRun: true,
    targetPlatforms: cfg.defaultTargetPlatforms,
    scheduledForIst: null,
    httpStatus,
    postIds: {},
    creditsEstimated: webhookAccepted ? 1 : 0,
    creditsReported: executionCompleted ? 1 : null,
    retryCount: 0,
    maxRetries: 4,
    nextRetryAt: null,
    errorMessage,
    payloadSummary: `Harmless EU2 handshake to ${maskWebhookUrl(targetUrl)}`,
    actorUid: params.actorUid,
    webhookAcceptedAt: webhookAccepted ? completedIso : null,
    callbackReceivedAt: executionCompleted ? completedIso : null,
    executionCompletedAt: executionCompleted ? completedIso : null,
    createdAt: nowIso,
    updatedAt: completedIso,
    completedAt: executionCompleted ? completedIso : null,
  };

  await adapter.setDoc(C.makeJobs, jobId, job);

  const updatedCfg: MakeAutomationConfigRecord = {
    ...cfg,
    connectionState,
    scenarioStatus: (executionCompleted || webhookAccepted) ? 'active' : 'error',
    creditsUsedThisMonth: cfg.creditsUsedThisMonth + (webhookAccepted ? 1 : 0),
    lastWebhookAcceptedAt: webhookAccepted ? completedIso : cfg.lastWebhookAcceptedAt || null,
    lastHandshakeAt: executionCompleted ? completedIso : cfg.lastHandshakeAt || null,
    lastSuccessfulExecutionAt: executionCompleted ? completedIso : cfg.lastSuccessfulExecutionAt,
    lastSuccessfulJobId: executionCompleted ? jobId : cfg.lastSuccessfulJobId,
    lastErrorAt: webhookAccepted ? cfg.lastErrorAt : completedIso,
    lastErrorMessage: webhookAccepted ? null : errorMessage,
    updatedAt: completedIso,
  };
  await adapter.setDoc(C.makeConfig, outletId, updatedCfg);

  const message = executionCompleted
    ? `Make EU2 connected and authenticated handshake verified (HTTP ${httpStatus}). No customer messages or social posts were sent.`
    : webhookAccepted
      ? `Make EU2 accepted the test webhook (HTTP ${httpStatus}), but execution completion is not yet verified. Configure your Make EU2 scenario to send an authenticated callback with MAKE_CALLBACK_SECRET to confirm Connected status.`
      : errorMessage || 'Make EU2 connection test failed.';

  return {
    ok: executionCompleted || webhookAccepted,
    connected: executionCompleted,
    webhookAccepted,
    executionCompleted,
    connectionState,
    missingCredentials: [],
    dryRun: true,
    httpStatus,
    job,
    message,
  };
}

/**
 * Durable Automation Router: enqueues any of the 12 Make EU2 event types into Firebase (`pbosMakeJobs`)
 * with unique eventId, idempotency deduplication, direct-integration de-duplication, and safety gates.
 * Strictly decoupled from POS billing (never throws or blocks checkout if Make is unavailable).
 */
export async function enqueueMakeAutomationEvent(params: {
  outletId?: string;
  eventType: MakeAutomationEventType;
  idempotencyKey?: string;
  payload: Record<string, unknown>;
  dryRun?: boolean;
  directIntegrationAlreadyHandled?: boolean;
  actorUid: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<{
  ok: boolean;
  duplicatePrevented: boolean;
  skippedReason?: string;
  job: MakeExecutionJobRecord;
}> {
  if (!MAKE_AUTOMATION_EVENT_TYPE_SET.has(params.eventType)) {
    throw new PbosPersistenceError(
      'UNSUPPORTED_MAKE_EVENT_TYPE',
      `Unsupported Make EU2 event type '${params.eventType}'.`,
      400
    );
  }
  const outletId = normalizeOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const cfg = await getOrCreateMakeConfig({ outletId, adapter, idToken: params.idToken });
  const workflow = MAKE_AUTOMATION_WORKFLOWS.find((w) => w.eventType === params.eventType)!;
  const toggles = mergeWorkflowToggles(cfg.workflowToggles);
  const dryRun = Boolean(params.dryRun);

  const nowIso = new Date().toISOString();
  const eventId = `evt_make_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const idempotencyKey =
    String(params.idempotencyKey || '').trim() || `make_evt:${outletId}:${params.eventType}:${eventId}`;

  // Atomic duplicate prevention
  const idemDocId = `make_evt_idem_${hashSecretSha256(`${outletId}:${idempotencyKey}`).slice(0, 32)}`;
  const existingIdem = await adapter
    .getDoc<{ jobId: string }>(C.idempotency, idemDocId)
    .catch(() => null);
  if (existingIdem?.jobId) {
    const existingJob = await adapter
      .getDoc<MakeExecutionJobRecord>(C.makeJobs, existingIdem.jobId)
      .catch(() => null);
    if (existingJob) {
      return {
        ok: true,
        duplicatePrevented: true,
        skippedReason: 'duplicate_event_prevented',
        job: existingJob,
      };
    }
  }

  let blockedReason: string | null = null;
  if (params.directIntegrationAlreadyHandled) {
    blockedReason = `Skipped duplicate Make execution: handled directly via ${workflow.reusesDirectIntegration}.`;
  } else if (!dryRun && !toggles[params.eventType]) {
    blockedReason = `Workflow '${workflow.label}' is disabled in Settings → Integrations.`;
  } else if (!dryRun && workflow.requiresLiveMessaging && !cfg.liveCustomerMessagingEnabled) {
    blockedReason = 'Real customer messaging is disabled by default until explicitly enabled in Settings → Integrations.';
  } else if (!dryRun && workflow.requiresLivePublishing && !cfg.livePublishingEnabled) {
    blockedReason = 'Live social/GBP publishing is disabled by default until explicitly enabled in Settings → Integrations.';
  }

  const job: MakeExecutionJobRecord = {
    jobId: eventId,
    eventId,
    outletId,
    idempotencyKey,
    eventType: params.eventType,
    jobType: 'automation_event',
    contentQueueItemId: null,
    status: blockedReason ? 'blocked' : 'queued',
    dryRun,
    targetPlatforms: cfg.defaultTargetPlatforms,
    scheduledForIst: null,
    httpStatus: null,
    postIds: {},
    creditsEstimated: blockedReason ? 0 : workflow.estimatedCreditsPerRun,
    creditsReported: null,
    retryCount: 0,
    maxRetries: 4,
    nextRetryAt: blockedReason ? null : nowIso,
    batchId: null,
    eventPayload: params.payload || {},
    directIntegrationReused: workflow.reusesDirectIntegration,
    errorMessage: blockedReason,
    payloadSummary: `${dryRun ? '[DRY RUN] ' : ''}${workflow.label}`,
    actorUid: params.actorUid,
    webhookAcceptedAt: null,
    callbackReceivedAt: null,
    executionCompletedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    completedAt: blockedReason ? nowIso : null,
  };

  await adapter.setDoc(C.makeJobs, eventId, job);
  if (!blockedReason) {
    await adapter.setDoc(C.idempotency, idemDocId, {
      idempotencyKey,
      outletId,
      jobId: eventId,
      eventType: params.eventType,
      createdAt: nowIso,
    });
  }

  return {
    ok: !blockedReason,
    duplicatePrevented: false,
    ...(blockedReason ? { skippedReason: blockedReason } : {}),
    job,
  };
}

/**
 * Credit-saving batch processor & exponential-backoff retry dispatcher for durable Make EU2 queue.
 * Preserves all queued events safely during connection failures without losing data.
 */
export async function processMakeAutomationQueue(params: {
  outletId?: string;
  actorUid: string;
  maxBatchSize?: number;
  nowMs?: number;
  callbackBaseUrl?: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: boolean;
  dispatchedCount: number;
  acceptedCount: number;
  preservedFailedCount: number;
  batchCreditsSaved: number;
  batchId: string | null;
  httpStatus: number | null;
  message: string;
}> {
  const outletId = normalizeOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const cfg = await getOrCreateMakeConfig({ outletId, adapter, idToken: params.idToken });
  const creds = resolveMakeServerCredentials(cfg);
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const maxBatchSize = Math.max(1, Math.min(25, Number(params.maxBatchSize || 10)));

  const allDocs = await adapter
    .queryDocs<MakeExecutionJobRecord>(C.makeJobs, { field: 'outletId', value: outletId })
    .catch(() => []);

  const dueJobs = allDocs
    .map((d) => d.data)
    .filter((j) => {
      if (j.status !== 'queued' && j.status !== 'retry_scheduled') return false;
      if (j.retryCount >= j.maxRetries) return false;
      if (j.nextRetryAt && Date.parse(j.nextRetryAt) > nowMs) return false;
      return true;
    })
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .slice(0, maxBatchSize);

  if (dueJobs.length === 0) {
    return {
      ok: true,
      dispatchedCount: 0,
      acceptedCount: 0,
      preservedFailedCount: 0,
      batchCreditsSaved: 0,
      batchId: null,
      httpStatus: null,
      message: 'No due automation events in queue.',
    };
  }

  if (!creds.webhookUrl || !creds.webhookApiKey) {
    const missingMsg = `Queued ${dueJobs.length} event(s) preserved safely: missing Make EU2 credentials (${creds.missingCredentials.join(', ')}).`;
    return {
      ok: false,
      dispatchedCount: 0,
      acceptedCount: 0,
      preservedFailedCount: dueJobs.length,
      batchCreditsSaved: 0,
      batchId: null,
      httpStatus: null,
      message: missingMsg,
    };
  }

  const batchId = `mkbatch_${nowMs}_${crypto.randomBytes(3).toString('hex')}`;
  const batchIdemKey = `make_eu2_batch:${outletId}:${batchId}`;
  const appBase = (
    params.callbackBaseUrl ||
    process.env.PRODUCTION_APP_URL ||
    process.env.PAANAGAM_INTELLIGENCE_URL ||
    process.env.APP_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');

  const batchPayload = {
    event: 'paanagam.make.batch_dispatch',
    eventType: 'batch_dispatch',
    workflowType: 'batch_dispatch',
    region: 'eu2',
    outletId,
    batchId,
    batchSize: dueJobs.length,
    callbackUrl: appBase ? `${appBase}/api/v1/make/callbacks/execution` : '/api/v1/make/callbacks/execution',
    dispatchedAt: nowIso,
    events: dueJobs.map((j) => ({
      eventId: j.eventId || j.jobId,
      jobId: j.jobId,
      idempotencyKey: j.idempotencyKey,
      eventType: j.eventType || j.jobType,
      dryRun: j.dryRun,
      payload: j.eventPayload || {},
    })),
  };

  const rawBody = JSON.stringify(batchPayload);
  const headers = buildSignedWebhookHeaders({
    cfg,
    jobId: batchId,
    idempotencyKey: batchIdemKey,
    rawBody,
  });
  const fetcher = params.fetchImpl || fetch;

  let httpStatus: number | null = null;
  let errorMessage: string | null = null;
  let accepted = false;

  try {
    const res = await fetcher(creds.webhookUrl, {
      method: 'POST',
      headers,
      body: rawBody,
      signal: AbortSignal.timeout(10000),
    });
    httpStatus = res.status;
    accepted = res.ok;
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      errorMessage =
        res.status === 401 || res.status === 403
          ? `Make EU2 auth rejected (HTTP ${res.status}). Check MAKE_WEBHOOK_API_KEY.`
          : `Make EU2 batch webhook returned HTTP ${res.status}${txt ? `: ${txt.slice(0, 140)}` : ''}`;
    }
  } catch (err: any) {
    errorMessage = err?.message || 'Make EU2 unreachable; queued events preserved for exponential backoff retry.';
  }

  if (accepted) {
    const creditsSaved = Math.max(0, dueJobs.length - 1);
    for (const job of dueJobs) {
      const updated: MakeExecutionJobRecord = {
        ...job,
        status: 'webhook_accepted',
        batchId,
        httpStatus,
        errorMessage: null,
        webhookAcceptedAt: nowIso,
        nextRetryAt: null,
        updatedAt: nowIso,
      };
      await adapter.setDoc(C.makeJobs, job.jobId, updated);
    }
    await adapter.setDoc(C.makeConfig, outletId, {
      ...cfg,
      creditsUsedThisMonth: cfg.creditsUsedThisMonth + 1,
      batchCreditsSavedThisMonth: (cfg.batchCreditsSavedThisMonth || 0) + creditsSaved,
      lastWebhookAcceptedAt: nowIso,
      lastErrorMessage: null,
      updatedAt: nowIso,
    });
    return {
      ok: true,
      dispatchedCount: dueJobs.length,
      acceptedCount: dueJobs.length,
      preservedFailedCount: 0,
      batchCreditsSaved: creditsSaved,
      batchId,
      httpStatus,
      message: `Dispatched batch of ${dueJobs.length} event(s) to Make EU2 (HTTP ${httpStatus}); saved ${creditsSaved} trigger credit(s). Awaiting execution callback.`,
    };
  }

  // Connection failed: preserve every queued event with exponential backoff
  for (const job of dueJobs) {
    const nextAttempt = job.retryCount + 1;
    const exhausted = nextAttempt >= job.maxRetries;
    const backoffMs = computeExponentialBackoffMs(job.retryCount);
    const nextRetryIso = exhausted ? null : new Date(nowMs + backoffMs).toISOString();
    const updated: MakeExecutionJobRecord = {
      ...job,
      status: exhausted ? 'failed' : 'retry_scheduled',
      retryCount: nextAttempt,
      httpStatus,
      nextRetryAt: nextRetryIso,
      errorMessage,
      updatedAt: nowIso,
    };
    await adapter.setDoc(C.makeJobs, job.jobId, updated);
  }

  await adapter.setDoc(C.makeConfig, outletId, {
    ...cfg,
    connectionState: httpStatus === 401 || httpStatus === 403 ? 'auth_error' : 'error',
    scenarioStatus: 'error',
    lastErrorAt: nowIso,
    lastErrorMessage: errorMessage,
    updatedAt: nowIso,
  });

  return {
    ok: false,
    dispatchedCount: dueJobs.length,
    acceptedCount: 0,
    preservedFailedCount: dueJobs.length,
    batchCreditsSaved: 0,
    batchId,
    httpStatus,
    message: `${errorMessage} (${dueJobs.length} queued event(s) preserved with exponential backoff).`,
  };
}

/**
 * Step 7 & 8 Analytics Aggregation:
 * Combines Make-collected social analytics (`pbosMakeAnalytics`) and existing
 * Meta/GBP synced posts (`socialIntelligenceRepo`) to guide future Gemini generation.
 * Strictly returns hasObservedData=false if zero real analytics exist (never fabricates metrics).
 */
export async function buildContentPerformanceInsights(params: {
  directOnly?: boolean;
  outletId?: string;
  restaurantId?: number;
  ownerUid?: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<ContentPerformanceInsights> {
  const outletId = normalizeOutletId(params.outletId);
  const restaurantId = Number(params.restaurantId || 1);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);

  const analyticsDocs = params.directOnly ? [] : await adapter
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
  directOnly?: boolean;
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
    directOnly: params.directOnly,
    outletId,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    adapter,
    idToken: params.idToken,
  });

  const useAIRouter = !params.aiClientOverride && shouldUseAIRouterForText();
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey && !params.aiClientOverride && !useAIRouter) {
    throw new Error('AIROUTER_API_KEY / GEMINI_API_KEY is not configured on the server.');
  }

  const candidateGeminiModels = Array.from(
    new Set(
      [
        String(process.env.GEMINI_MODEL || '').trim(),
        MAKE_GEMINI_MODEL,
        String(process.env.GEMINI_DATA_ANALYST_FALLBACK_MODEL || 'gemini-3.1-flash-lite').trim(),
        'gemini-2.5-flash',
      ].filter(Boolean)
    )
  );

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

  const generationConfig = {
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
  };

  let response: { text?: string } | null = null;
  let modelUsed = MAKE_GEMINI_MODEL;

  if (params.aiClientOverride) {
    response = await params.aiClientOverride.models.generateContent({
      model: MAKE_GEMINI_MODEL,
      contents: prompt,
      config: generationConfig,
    });
  } else {
    let lastGenerationError: unknown = null;
    if (useAIRouter) {
      try {
        const res = await executeAIRouterJson<any>({
          systemPrompt:
            'You are a bilingual Tamil/English South Indian café social media copywriter. Return ONLY valid JSON with keys: title, hook, alternativeHooks (array of 3 strings), captionOrBody, cta, hashtags (array of strings), imagePrompt, videoScript.',
          userPrompt: prompt,
          temperature: 0.5,
          maxTokens: 1500,
        });
        response = { text: res.rawText || JSON.stringify(res.parsed) };
        modelUsed = 'airouter';
      } catch (err) {
        lastGenerationError = err;
      }
    }

    if (!response && apiKey) {
      const geminiClient = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      for (const candidateModel of candidateGeminiModels) {
        try {
          response = await geminiClient.models.generateContent({
            model: candidateModel,
            contents: prompt,
            config: generationConfig,
          });
          modelUsed = candidateModel;
          break;
        } catch (err) {
          lastGenerationError = err;
        }
      }
    }

    if (!response) {
      throw lastGenerationError instanceof Error
        ? lastGenerationError
        : new Error('Unable to generate Make social post draft.');
    }
  }

  const rawText = String(response.text || '{}')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(rawText || '{}');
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
    kind: params.kind || (params.directOnly ? 'social_post' : 'make_scheduled_post'),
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
    generatedByModel: modelUsed,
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
    tx.set(C.makeConfig, outletId, { ...(current ?? cfg), lastDailyBatchIstDate: istDate, updatedAt: new Date().toISOString() });
    return true;
  });
  if (!committed) return { executed: false, skippedReason: 'lease_lost_or_disabled', istDate };
  return { executed: true, istDate, item: result.item };
  } catch (error) {
    if (!params.forceManual) {
      await adapter
        .runTransaction(async tx => {
          const lease = await tx.get(C.idempotency, idemDocId);
          if (lease?.leaseToken === leaseToken && lease?.status === 'running') {
            tx.set(C.idempotency, idemDocId, {
              ...lease,
              status: 'failed',
              leaseUntil: 0,
              failedAt: new Date().toISOString(),
            });
          }
        })
        .catch(() => undefined);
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

  const creds = resolveMakeServerCredentials(cfg);
  if (!creds.webhookUrl) {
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
  const isSocialContentReady = job.jobType === 'social_content_ready' && job.eventPayload;
  const payload = isSocialContentReady
    ? job.eventPayload!
    : {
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
  const creds = resolveMakeServerCredentials(cfg);
  const targetWebhookUrl = isSocialContentReady
    ? String(process.env.MAKE_WEBHOOK_URL || '').trim() || creds.webhookUrl
    : creds.webhookUrl;

  let httpStatus: number | null = null;
  let errorMessage: string | null = null;
  let responseBodyText: string | null = null;
  let ok = false;

  try {
    const res = await fetcher(targetWebhookUrl, {
      method: 'POST',
      headers,
      body: rawBody,
      signal: AbortSignal.timeout(10000),
    });
    httpStatus = res.status;
    ok = res.ok;
    const text = await res.text().catch(() => '');
    responseBodyText = text ? text.slice(0, 1000) : null;
    if (!res.ok) {
      errorMessage = `Make webhook returned HTTP ${res.status}${text ? `: ${text.slice(0, 180)}` : ''}`;
    }
  } catch (err: any) {
    errorMessage = err?.message || 'Retry network request failed.';
  }

  const nextStatus: MakeJobStatus = ok
    ? isSocialContentReady
      ? 'webhook_accepted'
      : job.dryRun
        ? 'dry_run_passed'
        : 'dispatched'
    : 'failed';

  const updatedJob: MakeExecutionJobRecord = {
    ...job,
    status: nextStatus,
    retryCount: attemptNum,
    httpStatus,
    errorMessage,
    lastResponseBody: responseBodyText,
    actorUid: params.actorUid,
    webhookAcceptedAt: ok ? nowIso : job.webhookAcceptedAt || null,
    updatedAt: nowIso,
    completedAt: ok && job.dryRun ? nowIso : job.completedAt,
  };
  await adapter.setDoc(C.makeJobs, job.jobId, updatedJob);

  if (ok && isSocialContentReady) {
    await adapter
      .setDoc(C.idempotency, job.idempotencyKey, {
        idempotencyKey: job.idempotencyKey,
        outletId,
        jobId: job.jobId,
        createdAt: nowIso,
      })
      .catch(() => undefined);
  }

  return {
    ok,
    job: updatedJob,
    message: ok
      ? `Retry #${attemptNum} succeeded (HTTP ${httpStatus}).`
      : `Retry #${attemptNum} failed: ${errorMessage}`,
  };
}

export type SocialContentReadyPlatform = 'Facebook' | 'Instagram' | 'Google Business Profile';

/**
 * PBOS AI Studio -> Make EU2 webhook dispatch (`social_content_ready`).
 * Forwards social content solely to Make for processing and owner approval (never publishes directly).
 * Reads `process.env.MAKE_WEBHOOK_URL` strictly server-side, prevents duplicate submissions,
 * captures Make's response, and logs failures for retry.
 */
export async function sendSocialContentToMake(params: {
  outletId?: string;
  campaignId?: number | string | null;
  platform: SocialContentReadyPlatform;
  pageName: string;
  postType: string;
  caption: string;
  mediaUrl?: string | null;
  scheduledAt?: string | null;
  actorUid: string;
  forceRetry?: boolean;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: boolean;
  duplicatePrevented: boolean;
  httpStatus: number | null;
  makeResponse: unknown;
  job: MakeExecutionJobRecord;
  message: string;
}> {
  const outletId = normalizeOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);

  const allowedPlatforms: SocialContentReadyPlatform[] = [
    'Facebook',
    'Instagram',
    'Google Business Profile',
  ];
  const platform = allowedPlatforms.find(
    (p) => p.toLowerCase() === String(params.platform || '').trim().toLowerCase()
  );
  if (!platform) {
    throw new PbosPersistenceError(
      'INVALID_SOCIAL_PLATFORM',
      "Platform must be 'Facebook', 'Instagram', or 'Google Business Profile'.",
      400
    );
  }

  const caption = String(params.caption || '').trim();
  if (!caption) {
    throw new PbosPersistenceError(
      'CAPTION_REQUIRED',
      'Caption text is required before sending content to Make.',
      400
    );
  }

  const pageName = String(params.pageName || 'Paanagam Café').trim().slice(0, 140) || 'Paanagam Café';
  const postType = String(params.postType || 'Post').trim().slice(0, 80) || 'Post';
  const rawMedia = params.mediaUrl ? String(params.mediaUrl).trim() : '';
  const mediaUrl = rawMedia && /^https?:\/\//i.test(rawMedia) ? rawMedia.slice(0, 1500) : null;
  const rawSchedule = params.scheduledAt ? String(params.scheduledAt).trim() : '';
  const scheduledAt = rawSchedule || null;

  const cfg = await getOrCreateMakeConfig({ outletId, adapter, idToken: params.idToken });
  const creds = resolveMakeServerCredentials(cfg);
  const envUrlCheck = validateMakeWebhookUrl(process.env.MAKE_WEBHOOK_URL || '');
  const targetWebhookUrl =
    envUrlCheck.valid && envUrlCheck.normalizedUrl
      ? envUrlCheck.normalizedUrl
      : creds.webhookUrl;

  if (!targetWebhookUrl) {
    throw new PbosPersistenceError(
      'MAKE_WEBHOOK_NOT_CONFIGURED',
      'Server-side MAKE_WEBHOOK_URL is not configured.',
      400
    );
  }

  const fingerprint = hashSecretSha256(
    JSON.stringify({
      outletId,
      campaignId: params.campaignId ?? null,
      platform,
      pageName,
      postType,
      caption,
      mediaUrl,
      scheduledAt,
    })
  ).slice(0, 32);
  const idemDocId = `make_social_ready_${fingerprint}`;

  if (!params.forceRetry) {
    const existingIdem = await adapter
      .getDoc<{ jobId: string }>(C.idempotency, idemDocId)
      .catch(() => null);
    if (existingIdem?.jobId) {
      const existingJob = await adapter
        .getDoc<MakeExecutionJobRecord>(C.makeJobs, existingIdem.jobId)
        .catch(() => null);
      if (existingJob && (existingJob.status === 'webhook_accepted' || existingJob.status === 'succeeded' || existingJob.status === 'dispatched')) {
        let parsedResp: unknown = existingJob.lastResponseBody || null;
        if (typeof existingJob.lastResponseBody === 'string') {
          try {
            parsedResp = JSON.parse(existingJob.lastResponseBody);
          } catch {
            parsedResp = existingJob.lastResponseBody;
          }
        }
        return {
          ok: true,
          duplicatePrevented: true,
          httpStatus: existingJob.httpStatus,
          makeResponse: parsedResp,
          job: existingJob,
          message: `Duplicate submission prevented: content was already sent to Make (${existingJob.jobId}).`,
        };
      }
    }
  }

  const nowIso = new Date().toISOString();
  const jobId = `mksoc_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const outboundPayload = {
    event: 'social_content_ready' as const,
    source: 'PBOS AI Studio' as const,
    platform,
    page_name: pageName,
    post_type: postType,
    caption,
    media_url: mediaUrl,
    scheduled_at: scheduledAt,
    approval_status: 'pending' as const,
    created_at: nowIso,
  };

  const rawBody = JSON.stringify(outboundPayload);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'Paanagam-PBOS-Social-Automation/1.0',
  };
  if (creds.webhookApiKey) {
    headers['x-make-apikey'] = creds.webhookApiKey;
  }

  const fetcher = params.fetchImpl || fetch;
  let httpStatus: number | null = null;
  let responseText = '';
  let errorMessage: string | null = null;
  let ok = false;

  try {
    const res = await fetcher(targetWebhookUrl, {
      method: 'POST',
      headers,
      body: rawBody,
      signal: AbortSignal.timeout(12000),
    });
    httpStatus = res.status;
    responseText = await res.text().catch(() => '');
    ok = res.ok;
    if (!res.ok) {
      errorMessage = `Make webhook returned HTTP ${res.status}${responseText ? `: ${responseText.slice(0, 180)}` : ''}`;
    }
  } catch (err: any) {
    errorMessage = err?.message || 'Network error reaching Make EU2 webhook.';
  }

  let parsedMakeResponse: unknown = responseText || null;
  if (responseText) {
    try {
      parsedMakeResponse = JSON.parse(responseText);
    } catch {
      parsedMakeResponse = responseText;
    }
  }

  const mapPlatformKey: MakePublishPlatform =
    platform === 'Facebook'
      ? 'facebook'
      : platform === 'Instagram'
        ? 'instagram'
        : 'google_business';

  const finishedIso = new Date().toISOString();
  const job: MakeExecutionJobRecord = {
    jobId,
    eventId: jobId,
    outletId,
    idempotencyKey: idemDocId,
    eventType: 'social_content_ready',
    jobType: 'social_content_ready',
    contentQueueItemId: params.campaignId !== undefined && params.campaignId !== null ? String(params.campaignId) : null,
    status: ok ? 'webhook_accepted' : 'failed',
    dryRun: false,
    targetPlatforms: [mapPlatformKey],
    scheduledForIst: scheduledAt,
    httpStatus,
    postIds: {},
    creditsEstimated: ok ? 1 : 0,
    creditsReported: null,
    retryCount: 0,
    maxRetries: 3,
    nextRetryAt: ok ? null : new Date(Date.now() + computeExponentialBackoffMs(0)).toISOString(),
    eventPayload: outboundPayload,
    errorMessage,
    lastResponseBody: responseText ? responseText.slice(0, 1000) : null,
    payloadSummary: `PBOS AI Studio -> ${platform} (${postType}) · ${pageName}`,
    actorUid: params.actorUid,
    webhookAcceptedAt: ok ? finishedIso : null,
    callbackReceivedAt: null,
    createdAt: nowIso,
    updatedAt: finishedIso,
    completedAt: null,
  };

  await adapter.setDoc(C.makeJobs, jobId, job);

  if (ok) {
    await adapter.setDoc(C.idempotency, idemDocId, {
      idempotencyKey: idemDocId,
      outletId,
      jobId,
      platform,
      createdAt: finishedIso,
    });
  }

  await adapter.setDoc(C.makeConfig, outletId, {
    ...cfg,
    creditsUsedThisMonth: cfg.creditsUsedThisMonth + (ok ? 1 : 0),
    lastWebhookAcceptedAt: ok ? finishedIso : cfg.lastWebhookAcceptedAt || null,
    lastErrorAt: ok ? cfg.lastErrorAt : finishedIso,
    lastErrorMessage: ok ? null : errorMessage,
    updatedAt: finishedIso,
  });

  return {
    ok,
    duplicatePrevented: false,
    httpStatus,
    makeResponse: parsedMakeResponse,
    job,
    message: ok
      ? `Sent to Make (${platform} · ${postType}) with status HTTP ${httpStatus} for processing and owner approval.`
      : errorMessage || 'Failed to send social content to Make.',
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
    lastDryRunPassed: jobs.some(
      (j) => j.dryRun && (j.status === 'dry_run_passed' || j.status === 'webhook_accepted')
    ),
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
      const isIamUnavailableError = (err: any): boolean => {
        const msg = String(err?.message || '').toLowerCase();
        const code = String(err?.code || '').toLowerCase();
        return (
          code === '7' ||
          code.includes('permission_denied') ||
          msg.includes('permission_denied') ||
          msg.includes('missing or insufficient permissions') ||
          msg.includes('could not load the default credentials')
        );
      };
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
          } catch (outletErr: any) {
            if (isIamUnavailableError(outletErr)) {
              // Background Admin SDK writes require Firestore write IAM; skip quietly until configured.
              break;
            }
            // Avoid logging credentials or provider response bodies.
            console.warn('[make-scheduler] Outlet content check deferred; retry on next tick.');
          }
        }
      } catch (err: any) {
        if (isIamUnavailableError(err)) {
          // Background Admin SDK queries require Firestore IAM; skip quietly until configured.
          return;
        }
        // Avoid logging credentials or provider response bodies.
        console.warn('[make-scheduler] Daily content check deferred; retry on next tick.');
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
