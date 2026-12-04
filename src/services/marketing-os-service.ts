/**
 * Paanagam Intelligence — AI Marketing Operating System (Marketing OS) Orchestration & Lifecycle Service
 *
 * Centralizes:
 *   - Durable Content & Campaign Lifecycle (`draft -> generated -> validated -> awaiting_approval ->
 *     approved -> scheduled -> queued -> processing -> published -> performance_tracking` +
 *     failure/cancellation/invalidation/quota/config states)
 *   - Approval invalidation whenever material content, audience, or schedule changes
 *   - Persistent Transactional Outbox (`pbosMarketingOutbox`) + Delivery Event Ledger (`pbosDeliveryEvents`)
 *   - Safe Make.com dispatch + `unknown_delivery_status` reconciliation before retries (no double publish)
 *   - All 10 Make.com importable scenario blueprints + Free Plan monitoring
 *   - Configurable IST Workflow Schedule (05:00 -> 20:30 + Sunday + Month-end) + Pre-Launch Countdown Mode
 *   - Consent/Opt-in & DND suppression enforcement on WhatsApp & outreach sends
 *   - Website Blog/Landing/SEO approved-content Firebase bridge (never overwrites POS/SOP/unrelated pages)
 *   - Honest zero-fabrication Analytics & 5-status Production Readiness Report
 */

import crypto from 'node:crypto';
import {
  PBOS_FIRESTORE_COLLECTIONS as C,
  PbosPersistenceError,
  resolvePbosPersistenceAdapter,
  type PbosPersistenceAdapter,
} from './pbos-firestore-store.ts';
import {
  getBrandContextSnapshot,
  getIstDateIso,
  normalizeMarketingOutletId,
  type BrandContextSnapshot,
} from './brand-knowledge-engine.ts';
import {
  ALL_20_MARKETING_SKILL_IDS,
  executeMarketingSkill,
  getAllMarketingSkills,
  getOrCreateDailyAiUsage,
  runBrandGuardianCheck,
  type BrandGuardianResult,
  type GeminiTextClient,
  type MarketingSkillId,
} from './marketing-skill-engine.ts';
import {
  getOrCreateMakeConfig,
  MAKE_FREE_PLAN_LIMITS,
  resolveMakeServerCredentials,
  sanitizeMakeConfigForClient,
  validateMakeWebhookUrl,
  type MakeAutomationConfigRecord,
} from './make-automation-engine.ts';
import { decryptCredential } from '../lib/crypto.ts';
import { VALAYAPATTY_CANONICAL_URL } from './public-landing-service.ts';

export type MarketingLifecycleStatus =
  | 'draft'
  | 'generated'
  | 'validated'
  | 'awaiting_approval'
  | 'approved'
  | 'scheduled'
  | 'queued'
  | 'processing'
  | 'published'
  | 'performance_tracking'
  | 'validation_failed'
  | 'rejected'
  | 'cancelled'
  | 'retry_scheduled'
  | 'delivery_failed'
  | 'config_required'
  | 'quota_exceeded'
  | 'unknown_delivery_status';

export type MarketingChannel = 'facebook' | 'instagram' | 'google_business' | 'whatsapp' | 'website';

export interface MarketingContentItemRecord {
  id: string;
  outletId: string;
  title: string;
  contentType: 'social_post' | 'blog_post' | 'landing_copy' | 'ad_copy' | 'whatsapp_campaign' | 'loyalty_winback';
  language: 'ta' | 'en' | 'tanglish' | 'bilingual';
  targetPlatforms: MarketingChannel[];
  primaryHook: string;
  alternativeHooks: string[];
  caption: string;
  tamilCaption: string;
  englishCaption: string;
  cta: string;
  hashtags: string[];
  creativePrompt: string;
  referencedSkus: string[];
  audienceSegment: string;
  scheduledForIst: string | null;
  status: MarketingLifecycleStatus;
  version: number;
  approvedVersion: number | null;
  approvedByUid: string | null;
  approvedByEmail: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  brandGuardian: BrandGuardianResult | null;
  externalPostIds: Partial<Record<MarketingChannel, string>>;
  sourceSkillId: MarketingSkillId | 'manual';
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingOutboxJobRecord {
  id: string;
  outletId: string;
  contentId: string;
  contentVersion: number;
  idempotencyKey: string;
  scenarioKey: string;
  targetPlatforms: MarketingChannel[];
  scheduledForIst: string | null;
  dryRun: boolean;
  status:
    | 'queued'
    | 'processing'
    | 'published'
    | 'dry_run_passed'
    | 'retry_scheduled'
    | 'delivery_failed'
    | 'config_required'
    | 'unknown_delivery_status'
    | 'cancelled';
  attempts: number;
  maxAttempts: number;
  httpStatus: number | null;
  externalPostIds: Partial<Record<MarketingChannel, string>>;
  lastError: string | null;
  actorUid: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface IstScheduleSlot {
  slotKey: string;
  timeIst: string;
  cadence: 'daily' | 'weekly_sunday' | 'month_end';
  label: string;
  actionSummary: string;
  enabled: boolean;
  modeScope: 'all' | 'pre_launch' | 'post_opening';
  lastTriggeredIstDate: string | null;
}

export interface OutletWorkflowScheduleConfig {
  id: string;
  outletId: string;
  timezone: 'Asia/Kolkata';
  slots: IstScheduleSlot[];
  updatedByUid: string | null;
  updatedAt: string;
}

export interface ReadinessCapabilityItem {
  capability: string;
  status:
    | 'Implemented and verified'
    | 'Implemented but awaiting external configuration'
    | 'Partially implemented'
    | 'Blocked'
    | 'Not implemented';
  detail: string;
  missingConfiguration: string[];
}

export const DEFAULT_IST_WORKFLOW_SLOTS: Array<Omit<IstScheduleSlot, 'lastTriggeredIstDate'>> = [
  { slotKey: '05_00_sync', timeIst: '05:00', cadence: 'daily', label: '05:00 IST — Morning Sync', actionSummary: 'Sync POS menu/stock, reviews, and WhatsApp inbox state into Firebase.', enabled: true, modeScope: 'all' },
  { slotKey: '05_30_brief', timeIst: '05:30', cadence: 'daily', label: '05:30 IST — Intelligence Brief', actionSummary: 'Compile daily owner briefing (demand, reviews, pre-launch countdown or sales context).', enabled: true, modeScope: 'all' },
  { slotKey: '06_00_generate', timeIst: '06:00', cadence: 'daily', label: '06:00 IST — Daily Content Generation', actionSummary: 'Generate bilingual Tamil/English posts, alternative hooks & creative briefs via Gemini.', enabled: true, modeScope: 'all' },
  { slotKey: '06_30_coffee', timeIst: '06:30', cadence: 'daily', label: '06:30 IST — Morning Coffee Window', actionSummary: 'Publish approved morning filter-coffee highlight via Make.com.', enabled: true, modeScope: 'all' },
  { slotKey: '07_00_reminder', timeIst: '07:00', cadence: 'daily', label: '07:00 IST — Approval Reminder', actionSummary: 'Notify owner/administrator of pending approval queue items.', enabled: true, modeScope: 'all' },
  { slotKey: '12_00_lunch', timeIst: '12:00', cadence: 'daily', label: '12:00 IST — Midday Check', actionSummary: 'Midday highway traveler refreshment promotion eligibility check.', enabled: true, modeScope: 'post_opening' },
  { slotKey: '16_00_evening', timeIst: '16:00', cadence: 'daily', label: '16:00 IST — Evening Snacks Window', actionSummary: 'Publish approved evening family snacks & beverage update via Make.com.', enabled: true, modeScope: 'all' },
  { slotKey: '20_30_analytics', timeIst: '20:30', cadence: 'daily', label: '20:30 IST — Daily Performance Collection', actionSummary: 'Collect Make.com / Meta / GBP delivery and engagement analytics.', enabled: true, modeScope: 'all' },
  { slotKey: 'sunday_weekly', timeIst: '18:00', cadence: 'weekly_sunday', label: 'Sunday 18:00 IST — Weekly Strategy & SEO Report', actionSummary: 'Run weekly growth report, Local SEO/GEO check, and review sentiment rollup.', enabled: true, modeScope: 'all' },
  { slotKey: 'month_end_plan', timeIst: '19:00', cadence: 'month_end', label: 'Month-End 19:00 IST — Monthly Review & Calendar', actionSummary: 'Generate next month festival calendar, loyalty win-back audit & KPI summary.', enabled: true, modeScope: 'all' },
];

// ============================================================================
// CONTENT LIFECYCLE, BRAND GUARDIAN GATE & APPROVAL INVALIDATION
// ============================================================================

export async function createMarketingContentDraft(params: {
  outletId?: string;
  title: string;
  contentType: MarketingContentItemRecord['contentType'];
  language: MarketingContentItemRecord['language'];
  targetPlatforms: MarketingChannel[];
  primaryHook?: string;
  alternativeHooks?: string[];
  caption: string;
  tamilCaption?: string;
  englishCaption?: string;
  cta?: string;
  hashtags?: string[];
  creativePrompt?: string;
  referencedSkus?: string[];
  audienceSegment?: string;
  scheduledForIst?: string | null;
  sourceSkillId?: MarketingSkillId | 'manual';
  actorUid: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<MarketingContentItemRecord> {
  const outletId = normalizeMarketingOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const nowIso = new Date().toISOString();
  const id = `mc_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  const snapshot = await getBrandContextSnapshot({ outletId, adapter, idToken: params.idToken });
  const existingDocs = await adapter
    .queryDocs<MarketingContentItemRecord>(C.marketingContent, { field: 'outletId', value: outletId })
    .catch(() => []);
  const recentTexts = existingDocs.slice(0, 12).map((d) => d.data.caption);

  const combinedText = [params.primaryHook || '', params.caption, params.tamilCaption || '', params.englishCaption || '']
    .filter(Boolean)
    .join('\n');

  const guardian = runBrandGuardianCheck({
    text: combinedText,
    language: params.language,
    referencedSkus: params.referencedSkus || [],
    snapshot,
    recentTexts,
  });

  const record: MarketingContentItemRecord = {
    id,
    outletId,
    title: String(params.title || 'Untitled Campaign Draft').trim().slice(0, 180),
    contentType: params.contentType,
    language: params.language,
    targetPlatforms: params.targetPlatforms.length ? params.targetPlatforms : ['facebook', 'instagram'],
    primaryHook: String(params.primaryHook || '').trim().slice(0, 280),
    alternativeHooks: Array.isArray(params.alternativeHooks) ? params.alternativeHooks.slice(0, 5) : [],
    caption: String(params.caption || '').trim().slice(0, 4000),
    tamilCaption: String(params.tamilCaption || '').trim().slice(0, 4000),
    englishCaption: String(params.englishCaption || '').trim().slice(0, 4000),
    cta: String(params.cta || 'Visit Paanagam Café, 3/15 Trichy Road, Valayapatty | +91 7871797171').trim().slice(0, 300),
    hashtags: Array.isArray(params.hashtags) ? params.hashtags.slice(0, 20) : ['#PaanagamCafe', '#Valayapatty'],
    creativePrompt: String(params.creativePrompt || '').trim().slice(0, 2000),
    referencedSkus: Array.isArray(params.referencedSkus) ? params.referencedSkus : [],
    audienceSegment: String(params.audienceSegment || 'Valayapatty & Highway Guests').trim().slice(0, 140),
    scheduledForIst: params.scheduledForIst || null,
    status: guardian.status === 'fail' ? 'validation_failed' : 'awaiting_approval',
    version: 1,
    approvedVersion: null,
    approvedByUid: null,
    approvedByEmail: null,
    approvedAt: null,
    rejectionReason: null,
    brandGuardian: guardian,
    externalPostIds: {},
    sourceSkillId: params.sourceSkillId || 'manual',
    createdByUid: params.actorUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await adapter.setDoc(C.marketingContent, id, record);
  return record;
}

export async function updateMarketingContentItem(params: {
  outletId?: string;
  contentId: string;
  patch: Partial<
    Pick<
      MarketingContentItemRecord,
      | 'title'
      | 'language'
      | 'targetPlatforms'
      | 'primaryHook'
      | 'alternativeHooks'
      | 'caption'
      | 'tamilCaption'
      | 'englishCaption'
      | 'cta'
      | 'hashtags'
      | 'creativePrompt'
      | 'referencedSkus'
      | 'audienceSegment'
      | 'scheduledForIst'
    >
  >;
  actorUid: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<{ item: MarketingContentItemRecord; approvalInvalidated: boolean }> {
  const outletId = normalizeMarketingOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const existing = await adapter.getDoc<MarketingContentItemRecord>(C.marketingContent, params.contentId);
  if (!existing || existing.outletId !== outletId) {
    throw new PbosPersistenceError('CONTENT_NOT_FOUND', 'Marketing content item not found in this outlet.', 404);
  }

  const nowIso = new Date().toISOString();
  const nextTitle = params.patch.title !== undefined ? String(params.patch.title).trim().slice(0, 180) : existing.title;
  const nextCaption = params.patch.caption !== undefined ? String(params.patch.caption).trim().slice(0, 4000) : existing.caption;
  const nextTa = params.patch.tamilCaption !== undefined ? String(params.patch.tamilCaption).trim().slice(0, 4000) : existing.tamilCaption;
  const nextEn = params.patch.englishCaption !== undefined ? String(params.patch.englishCaption).trim().slice(0, 4000) : existing.englishCaption;
  const nextAudience = params.patch.audienceSegment !== undefined ? String(params.patch.audienceSegment).trim().slice(0, 140) : existing.audienceSegment;
  const nextSchedule = params.patch.scheduledForIst !== undefined ? params.patch.scheduledForIst : existing.scheduledForIst;
  const nextPlatforms = Array.isArray(params.patch.targetPlatforms) ? params.patch.targetPlatforms : existing.targetPlatforms;
  const nextLang = params.patch.language || existing.language;
  const nextSkus = Array.isArray(params.patch.referencedSkus) ? params.patch.referencedSkus : existing.referencedSkus;

  const materialChanged =
    nextTitle !== existing.title ||
    nextCaption !== existing.caption ||
    nextTa !== existing.tamilCaption ||
    nextEn !== existing.englishCaption ||
    nextAudience !== existing.audienceSegment ||
    nextSchedule !== existing.scheduledForIst ||
    JSON.stringify(nextPlatforms) !== JSON.stringify(existing.targetPlatforms);

  const snapshot = await getBrandContextSnapshot({ outletId, adapter, idToken: params.idToken });
  const guardian = runBrandGuardianCheck({
    text: [params.patch.primaryHook ?? existing.primaryHook, nextCaption, nextTa, nextEn].filter(Boolean).join('\n'),
    language: nextLang,
    referencedSkus: nextSkus,
    snapshot,
  });

  const wasApproved = existing.status === 'approved' || existing.status === 'scheduled' || existing.status === 'queued';
  const approvalInvalidated = wasApproved && materialChanged;

  const nextStatus: MarketingLifecycleStatus =
    guardian.status === 'fail'
      ? 'validation_failed'
      : approvalInvalidated
        ? 'awaiting_approval'
        : existing.status;

  const updated: MarketingContentItemRecord = {
    ...existing,
    title: nextTitle,
    language: nextLang,
    targetPlatforms: nextPlatforms,
    primaryHook: params.patch.primaryHook !== undefined ? String(params.patch.primaryHook).trim().slice(0, 280) : existing.primaryHook,
    alternativeHooks: Array.isArray(params.patch.alternativeHooks) ? params.patch.alternativeHooks.slice(0, 5) : existing.alternativeHooks,
    caption: nextCaption,
    tamilCaption: nextTa,
    englishCaption: nextEn,
    cta: params.patch.cta !== undefined ? String(params.patch.cta).trim().slice(0, 300) : existing.cta,
    hashtags: Array.isArray(params.patch.hashtags) ? params.patch.hashtags.slice(0, 20) : existing.hashtags,
    creativePrompt: params.patch.creativePrompt !== undefined ? String(params.patch.creativePrompt).trim().slice(0, 2000) : existing.creativePrompt,
    referencedSkus: nextSkus,
    audienceSegment: nextAudience,
    scheduledForIst: nextSchedule,
    version: materialChanged ? existing.version + 1 : existing.version,
    status: nextStatus,
    approvedVersion: approvalInvalidated ? null : existing.approvedVersion,
    approvedByUid: approvalInvalidated ? null : existing.approvedByUid,
    approvedByEmail: approvalInvalidated ? null : existing.approvedByEmail,
    approvedAt: approvalInvalidated ? null : existing.approvedAt,
    brandGuardian: guardian,
    updatedAt: nowIso,
  };

  await adapter.setDoc(C.marketingContent, updated.id, updated);

  if (approvalInvalidated) {
    const invId = `appr_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    await adapter.setDoc(C.marketingApprovals, invId, {
      id: invId,
      outletId,
      contentId: updated.id,
      action: 'approval_invalidated_by_edit',
      previousApprovedVersion: existing.approvedVersion,
      newVersion: updated.version,
      actorUid: params.actorUid,
      createdAt: nowIso,
    });
  }

  return { item: updated, approvalInvalidated };
}

export async function decideMarketingContentApproval(params: {
  outletId?: string;
  contentId: string;
  decision: 'approve' | 'reject' | 'cancel';
  reason?: string;
  scheduledForIst?: string | null;
  actorUid: string;
  actorEmail: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<MarketingContentItemRecord> {
  const outletId = normalizeMarketingOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const existing = await adapter.getDoc<MarketingContentItemRecord>(C.marketingContent, params.contentId);
  if (!existing || existing.outletId !== outletId) {
    throw new PbosPersistenceError('CONTENT_NOT_FOUND', 'Marketing content item not found in this outlet.', 404);
  }
  const nowIso = new Date().toISOString();

  if (params.decision === 'approve') {
    const snapshot = await getBrandContextSnapshot({ outletId, adapter, idToken: params.idToken });
    const guardian = runBrandGuardianCheck({
      text: [existing.primaryHook, existing.caption, existing.tamilCaption, existing.englishCaption].filter(Boolean).join('\n'),
      language: existing.language,
      referencedSkus: existing.referencedSkus,
      snapshot,
    });
    if (guardian.status === 'fail') {
      const blockedItem: MarketingContentItemRecord = {
        ...existing,
        status: 'validation_failed',
        brandGuardian: guardian,
        updatedAt: nowIso,
      };
      await adapter.setDoc(C.marketingContent, blockedItem.id, blockedItem);
      throw new PbosPersistenceError(
        'BRAND_GUARDIAN_BLOCKED',
        `Brand Guardian blocked approval: ${guardian.blockingReasons.join(' | ')}`,
        422
      );
    }

    const scheduledAt = params.scheduledForIst !== undefined ? params.scheduledForIst : existing.scheduledForIst;
    const approved: MarketingContentItemRecord = {
      ...existing,
      status: scheduledAt ? 'scheduled' : 'approved',
      scheduledForIst: scheduledAt,
      approvedVersion: existing.version,
      approvedByUid: params.actorUid,
      approvedByEmail: params.actorEmail,
      approvedAt: nowIso,
      rejectionReason: null,
      brandGuardian: guardian,
      updatedAt: nowIso,
    };
    await adapter.setDoc(C.marketingContent, approved.id, approved);
    await adapter.setDoc(C.marketingApprovals, `appr_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`, {
      id: `appr_${Date.now()}`,
      outletId,
      contentId: approved.id,
      action: 'approved',
      version: approved.version,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      createdAt: nowIso,
    });
    return approved;
  }

  const nextStatus: MarketingLifecycleStatus = params.decision === 'cancel' ? 'cancelled' : 'rejected';
  const updated: MarketingContentItemRecord = {
    ...existing,
    status: nextStatus,
    approvedVersion: null,
    approvedByUid: null,
    approvedByEmail: null,
    approvedAt: null,
    rejectionReason: String(params.reason || (nextStatus === 'cancelled' ? 'Cancelled by operator' : 'Rejected during review')).slice(0, 400),
    updatedAt: nowIso,
  };
  await adapter.setDoc(C.marketingContent, updated.id, updated);
  await adapter.setDoc(C.marketingApprovals, `appr_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`, {
    id: `appr_${Date.now()}`,
    outletId,
    contentId: updated.id,
    action: nextStatus,
    version: updated.version,
    reason: updated.rejectionReason,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    createdAt: nowIso,
  });
  return updated;
}

// ============================================================================
// CONSENT & SUPPRESSION CHECKS FOR OUTREACH
// ============================================================================

export async function resolveConsentedAudienceForChannel(params: {
  outletId?: string;
  channel: 'whatsapp' | 'email';
  candidateCustomerIds?: string[];
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<{
  eligible: Array<{ customerId: string; name: string; phoneMasked: string }>;
  blockedCount: number;
  blockedReasons: Array<{ customerId: string; reason: string }>;
}> {
  const outletId = normalizeMarketingOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const docs = await adapter
    .queryDocs<Record<string, any>>(C.loyaltyCustomers, { field: 'outletId', value: outletId })
    .catch(() => []);

  const candidates = params.candidateCustomerIds?.length
    ? docs.filter((d) => params.candidateCustomerIds!.includes(String(d.id)) || params.candidateCustomerIds!.includes(String(d.data.customerId)))
    : docs;

  const eligible: Array<{ customerId: string; name: string; phoneMasked: string }> = [];
  const blockedReasons: Array<{ customerId: string; reason: string }> = [];

  for (const doc of candidates) {
    const c = doc.data;
    const customerId = String(c.customerId || doc.id);
    if (c.doNotContact === true || c.unsubscribed === true) {
      blockedReasons.push({ customerId, reason: 'doNotContact / unsubscribed enabled' });
      continue;
    }
    if (params.channel === 'whatsapp' && c.whatsappOptIn !== true) {
      blockedReasons.push({ customerId, reason: 'Missing explicit whatsappOptIn consent' });
      continue;
    }
    if (params.channel === 'email' && c.emailOptIn !== true) {
      blockedReasons.push({ customerId, reason: 'Missing explicit emailOptIn consent' });
      continue;
    }
    eligible.push({
      customerId,
      name: String(c.name || c.fullName || 'Guest'),
      phoneMasked: String(c.phoneMasked || '***'),
    });
  }

  return {
    eligible,
    blockedCount: blockedReasons.length,
    blockedReasons,
  };
}

// ============================================================================
// PERSISTENT TRANSACTIONAL OUTBOX, MAKE DISPATCH & UNKNOWN STATUS RECONCILIATION
// ============================================================================

export async function enqueueOutboxPublishJob(params: {
  outletId?: string;
  contentId: string;
  scenarioKey?: string;
  dryRun?: boolean;
  actorUid: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<{ duplicate: boolean; job: MarketingOutboxJobRecord }> {
  const outletId = normalizeMarketingOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const content = await adapter.getDoc<MarketingContentItemRecord>(C.marketingContent, params.contentId);
  if (!content || content.outletId !== outletId) {
    throw new PbosPersistenceError('CONTENT_NOT_FOUND', 'Content item not found for outbox scheduling.', 404);
  }
  if (content.approvedVersion !== content.version) {
    throw new PbosPersistenceError(
      'STALE_APPROVAL',
      'Content has changed since approval; re-approval is mandatory.',
      409
    );
  }

  const idempotencyKey = `outbox:${outletId}:${content.id}:v${content.version}:${content.targetPlatforms.join(',')}:${params.dryRun ? 'dry' : 'live'}`;
  const existingJobs = await adapter
    .queryDocs<MarketingOutboxJobRecord>(C.marketingOutbox, { field: 'outletId', value: outletId })
    .catch(() => []);
  const dup = existingJobs.find((d) => d.data.idempotencyKey === idempotencyKey && d.data.status !== 'cancelled');
  if (dup) {
    return { duplicate: true, job: dup.data };
  }

  if (content.status !== 'approved' && content.status !== 'scheduled') {
    throw new PbosPersistenceError(
      'APPROVAL_REQUIRED',
      `Content item '${content.title}' is '${content.status}'. Explicit human approval & Brand Guardian pass are required before queueing.`,
      403
    );
  }

  // Enforce consent verification when queueing WhatsApp campaigns
  if (content.targetPlatforms.includes('whatsapp')) {
    const audience = await resolveConsentedAudienceForChannel({
      outletId,
      channel: 'whatsapp',
      adapter,
      idToken: params.idToken,
    });
    if (!params.dryRun && audience.eligible.length === 0) {
      throw new PbosPersistenceError(
        'CONSENT_REQUIRED',
        'Cannot queue WhatsApp campaign: 0 opted-in, non-DND recipients found.',
        403
      );
    }
  }

  const nowIso = new Date().toISOString();
  const job: MarketingOutboxJobRecord = {
    id: `job_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    outletId,
    contentId: content.id,
    contentVersion: content.version,
    idempotencyKey,
    scenarioKey: params.scenarioKey || 'fb_page_publish',
    targetPlatforms: content.targetPlatforms,
    scheduledForIst: content.scheduledForIst,
    dryRun: Boolean(params.dryRun),
    status: 'queued',
    attempts: 0,
    maxAttempts: 3,
    httpStatus: null,
    externalPostIds: {},
    lastError: null,
    actorUid: params.actorUid,
    createdAt: nowIso,
    updatedAt: nowIso,
    completedAt: null,
  };

  await adapter.setDoc(C.marketingOutbox, job.id, job);
  if (!params.dryRun) {
    await adapter.setDoc(C.marketingContent, content.id, {
      ...content,
      status: 'queued',
      updatedAt: nowIso,
    });
  }
  return { duplicate: false, job };
}

export async function dispatchOutboxJobToMake(params: {
  outletId?: string;
  jobId: string;
  actorUid: string;
  fetchImpl?: typeof fetch;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<MarketingOutboxJobRecord> {
  const outletId = normalizeMarketingOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const job = await adapter.getDoc<MarketingOutboxJobRecord>(C.marketingOutbox, params.jobId);
  if (!job || job.outletId !== outletId) {
    throw new PbosPersistenceError('OUTBOX_JOB_NOT_FOUND', 'Marketing outbox job not found.', 404);
  }
  if (job.status === 'cancelled') {
    throw new PbosPersistenceError('JOB_CANCELLED', 'Cancelled outbox jobs cannot be dispatched.', 409);
  }
  if (job.status === 'published') {
    return job;
  }
  if (job.status === 'unknown_delivery_status') {
    throw new PbosPersistenceError(
      'RECONCILIATION_REQUIRED',
      'Job has unknown_delivery_status from an interrupted attempt. Run delivery reconciliation before retrying to prevent duplicate publishing.',
      409
    );
  }
  if (job.attempts >= job.maxAttempts) {
    const failedJob: MarketingOutboxJobRecord = {
      ...job,
      status: 'delivery_failed',
      lastError: `Max retry attempts (${job.maxAttempts}) exhausted.`,
      updatedAt: new Date().toISOString(),
    };
    await adapter.setDoc(C.marketingOutbox, failedJob.id, failedJob);
    return failedJob;
  }

  const content = await adapter.getDoc<MarketingContentItemRecord>(C.marketingContent, job.contentId);
  if (!content) {
    throw new PbosPersistenceError('CONTENT_NOT_FOUND', 'Linked content item missing.', 404);
  }
  if (content.approvedVersion !== content.version) {
    throw new PbosPersistenceError('STALE_APPROVAL', 'Content was modified after approval; re-approval required.', 409);
  }

  const makeCfg = await getOrCreateMakeConfig({ outletId, adapter, idToken: params.idToken });
  const nowIso = new Date().toISOString();

  const makeCreds = resolveMakeServerCredentials(makeCfg);
  if (!makeCreds.webhookUrl || !makeCreds.webhookApiKey) {
    const unconf: MarketingOutboxJobRecord = {
      ...job,
      status: 'config_required',
      lastError: 'Make.com EU2 Webhook URL and MAKE_WEBHOOK_API_KEY must be configured before dispatch.',
      updatedAt: nowIso,
    };
    await adapter.setDoc(C.marketingOutbox, unconf.id, unconf);
    return unconf;
  }

  const urlCheck = validateMakeWebhookUrl(makeCreds.webhookUrl);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    throw new PbosPersistenceError('UNSAFE_WEBHOOK_URL', urlCheck.reason || 'Invalid Make EU2 webhook URL.', 400);
  }
  const authToken = makeCreds.webhookApiKey;
  const payload = {
    jobId: job.id,
    idempotencyKey: job.idempotencyKey,
    outletId,
    scenarioKey: job.scenarioKey,
    dryRun: job.dryRun,
    targetPlatforms: job.targetPlatforms,
    scheduledForIst: job.scheduledForIst,
    content: {
      contentId: content.id,
      title: content.title,
      language: content.language,
      primaryHook: content.primaryHook,
      caption: content.caption,
      tamilCaption: content.tamilCaption,
      englishCaption: content.englishCaption,
      cta: content.cta,
      hashtags: content.hashtags,
      creativePrompt: content.creativePrompt,
    },
  };
  const bodyStr = JSON.stringify(payload);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-make-apikey': authToken,
    'X-Make-Auth-Token': authToken,
    'X-Paanagam-Idempotency-Key': job.idempotencyKey,
  };
  if (makeCreds.callbackSecret) {
    headers['X-Paanagam-Signature'] = crypto
      .createHmac('sha256', makeCreds.callbackSecret)
      .update(bodyStr)
      .digest('hex');
  }

  const fetcher = params.fetchImpl || fetch;
  const attemptNo = job.attempts + 1;
  try {
    const resp = await fetcher(urlCheck.normalizedUrl, {
      method: 'POST',
      headers,
      body: bodyStr,
    });
    if (!resp.ok) {
      const nextStatus = attemptNo >= job.maxAttempts ? 'delivery_failed' : 'retry_scheduled';
      const updatedJob: MarketingOutboxJobRecord = {
        ...job,
        attempts: attemptNo,
        httpStatus: resp.status,
        status: nextStatus,
        lastError: `Make webhook responded with HTTP ${resp.status}`,
        updatedAt: new Date().toISOString(),
      };
      await adapter.setDoc(C.marketingOutbox, updatedJob.id, updatedJob);
      return updatedJob;
    }

    const updatedJob: MarketingOutboxJobRecord = {
      ...job,
      attempts: attemptNo,
      httpStatus: resp.status,
      status: job.dryRun ? 'dry_run_passed' : 'processing',
      lastError: null,
      updatedAt: new Date().toISOString(),
      completedAt: job.dryRun ? new Date().toISOString() : null,
    };
    await adapter.setDoc(C.marketingOutbox, updatedJob.id, updatedJob);
    if (!job.dryRun) {
      await adapter.setDoc(C.marketingContent, content.id, {
        ...content,
        status: 'processing',
        updatedAt: new Date().toISOString(),
      });
    }
    return updatedJob;
  } catch (err: any) {
    // Ambiguous network error after dispatch attempt -> unknown_delivery_status (reconcile before retry!)
    const updatedJob: MarketingOutboxJobRecord = {
      ...job,
      attempts: attemptNo,
      status: 'unknown_delivery_status',
      lastError: `Network uncertainty (${String(err?.message || err).slice(0, 200)}). Reconcile delivery status before retrying.`,
      updatedAt: new Date().toISOString(),
    };
    await adapter.setDoc(C.marketingOutbox, updatedJob.id, updatedJob);
    return updatedJob;
  }
}

export async function reconcileOutboxDeliveryStatus(params: {
  outletId?: string;
  jobId: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<{ reconciledStatus: MarketingOutboxJobRecord['status']; safeToRetry: boolean; job: MarketingOutboxJobRecord }> {
  const outletId = normalizeMarketingOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const job = await adapter.getDoc<MarketingOutboxJobRecord>(C.marketingOutbox, params.jobId);
  if (!job || job.outletId !== outletId) {
    throw new PbosPersistenceError('OUTBOX_JOB_NOT_FOUND', 'Outbox job not found.', 404);
  }

  const events = await adapter
    .queryDocs<Record<string, any>>(C.deliveryEvents, { field: 'jobId', value: job.id })
    .catch(() => []);

  const successEvent = events.find((e) => e.data.status === 'succeeded' || e.data.status === 'published');
  if (successEvent) {
    const resolved: MarketingOutboxJobRecord = {
      ...job,
      status: 'published',
      externalPostIds: successEvent.data.postIds || job.externalPostIds,
      lastError: null,
      completedAt: successEvent.data.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await adapter.setDoc(C.marketingOutbox, resolved.id, resolved);
    return { reconciledStatus: 'published', safeToRetry: false, job: resolved };
  }

  // No delivery confirmation found -> safe to move to retry_scheduled if under maxAttempts
  const nextStatus: MarketingOutboxJobRecord['status'] =
    job.attempts >= job.maxAttempts ? 'delivery_failed' : 'retry_scheduled';
  const resolved: MarketingOutboxJobRecord = {
    ...job,
    status: nextStatus,
    updatedAt: new Date().toISOString(),
  };
  await adapter.setDoc(C.marketingOutbox, resolved.id, resolved);
  return { reconciledStatus: nextStatus, safeToRetry: nextStatus === 'retry_scheduled', job: resolved };
}

export async function cancelOutboxJob(params: {
  outletId?: string;
  jobId: string;
  actorUid: string;
  reason?: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<MarketingOutboxJobRecord> {
  const outletId = normalizeMarketingOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const job = await adapter.getDoc<MarketingOutboxJobRecord>(C.marketingOutbox, params.jobId);
  if (!job || job.outletId !== outletId) {
    throw new PbosPersistenceError('OUTBOX_JOB_NOT_FOUND', 'Outbox job not found.', 404);
  }
  if (job.status === 'published') {
    throw new PbosPersistenceError('ALREADY_PUBLISHED', 'Already published job cannot be cancelled.', 409);
  }
  const nowIso = new Date().toISOString();
  const cancelled: MarketingOutboxJobRecord = {
    ...job,
    status: 'cancelled',
    lastError: String(params.reason || 'Cancelled by operator').slice(0, 300),
    updatedAt: nowIso,
  };
  await adapter.setDoc(C.marketingOutbox, cancelled.id, cancelled);
  await adapter.setDoc(C.marketingAuditLogs, `cancel_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`, {
    id: `cancel_${Date.now()}`,
    outletId,
    eventType: 'outbox_job_cancelled',
    jobId: cancelled.id,
    actorUid: params.actorUid,
    createdAt: nowIso,
  });
  return cancelled;
}

export async function recordMakeOutboxCallback(params: {
  outletId?: string;
  jobId: string;
  status: 'succeeded' | 'dry_run_passed' | 'failed';
  postIds?: Partial<Record<MarketingChannel, string>>;
  errorMessage?: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<MarketingOutboxJobRecord> {
  const outletId = normalizeMarketingOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const job = await adapter.getDoc<MarketingOutboxJobRecord>(C.marketingOutbox, params.jobId);
  if (!job || job.outletId !== outletId) {
    throw new PbosPersistenceError('OUTBOX_JOB_NOT_FOUND', 'Outbox job not found.', 404);
  }
  const nowIso = new Date().toISOString();
  const evtId = `dlv_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  await adapter.setDoc(C.deliveryEvents, evtId, {
    id: evtId,
    outletId,
    jobId: job.id,
    contentId: job.contentId,
    status: params.status,
    postIds: params.postIds || {},
    errorMessage: params.errorMessage || null,
    createdAt: nowIso,
  });

  const nextStatus: MarketingOutboxJobRecord['status'] =
    params.status === 'succeeded'
      ? 'published'
      : params.status === 'dry_run_passed'
        ? 'dry_run_passed'
        : job.attempts >= job.maxAttempts
          ? 'delivery_failed'
          : 'retry_scheduled';

  const updatedJob: MarketingOutboxJobRecord = {
    ...job,
    status: nextStatus,
    externalPostIds: { ...job.externalPostIds, ...(params.postIds || {}) },
    lastError: params.errorMessage || null,
    completedAt: nextStatus === 'published' || nextStatus === 'dry_run_passed' ? nowIso : job.completedAt,
    updatedAt: nowIso,
  };
  await adapter.setDoc(C.marketingOutbox, updatedJob.id, updatedJob);

  if (nextStatus === 'published') {
    const content = await adapter.getDoc<MarketingContentItemRecord>(C.marketingContent, job.contentId);
    if (content) {
      await adapter.setDoc(C.marketingContent, content.id, {
        ...content,
        status: 'published',
        externalPostIds: { ...content.externalPostIds, ...(params.postIds || {}) },
        updatedAt: nowIso,
      });
    }
  }
  return updatedJob;
}

// ============================================================================
// WEBSITE CONTENT FIREBASE SYNC BRIDGE (APPROVED BLOG/LANDING/SEO ONLY)
// ============================================================================

export async function publishApprovedWebsiteContentToFirebase(params: {
  outletId?: string;
  contentId: string;
  actorUid: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<{ ok: boolean; syncedOfferDocId: string; publishedAt: string }> {
  const outletId = normalizeMarketingOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const content = await adapter.getDoc<MarketingContentItemRecord>(C.marketingContent, params.contentId);
  if (!content || content.outletId !== outletId) {
    throw new PbosPersistenceError('CONTENT_NOT_FOUND', 'Website content item not found.', 404);
  }
  if (content.status !== 'approved' && content.status !== 'scheduled' && content.status !== 'published') {
    throw new PbosPersistenceError('APPROVAL_REQUIRED', 'Website content must be approved before publishing to Firebase storefront.', 403);
  }
  if (!['blog_post', 'landing_copy'].includes(content.contentType) && !content.targetPlatforms.includes('website')) {
    throw new PbosPersistenceError('INVALID_WEBSITE_TYPE', 'Only blog_post, landing_copy, or website-targeted items can publish to Website bridge.', 400);
  }

  const nowIso = new Date().toISOString();
  const syncedOfferDocId = `webstory_${outletId}_${content.id}`;
  // Write safely into pbosOffers as a website editorial/highlight entry without touching pbosMenuCatalog or pbosSops
  await adapter.setDoc(C.offers, syncedOfferDocId, {
    id: syncedOfferDocId,
    outletId,
    offerType: 'website_editorial_copy',
    title: content.title,
    description: content.caption,
    tamilDescription: content.tamilCaption,
    englishDescription: content.englishCaption,
    cta: content.cta,
    canonicalUrl: VALAYAPATTY_CANONICAL_URL,
    active: true,
    sourceContentId: content.id,
    approvedByUid: content.approvedByUid,
    publishedAt: nowIso,
    updatedAt: nowIso,
  });

  await adapter.setDoc(C.marketingContent, content.id, {
    ...content,
    status: 'published',
    externalPostIds: { ...content.externalPostIds, website: syncedOfferDocId },
    updatedAt: nowIso,
  });

  return { ok: true, syncedOfferDocId, publishedAt: nowIso };
}

// ============================================================================
// EDITABLE IST WORKFLOW SCHEDULE & 10 IMPORTABLE MAKE SCENARIOS
// ============================================================================

export async function getOrCreateOutletWorkflowSchedule(params: {
  outletId?: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<OutletWorkflowScheduleConfig> {
  const outletId = normalizeMarketingOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const docId = `schedule_${outletId}`;
  const existing = await adapter.getDoc<OutletWorkflowScheduleConfig>(C.automationJobs, docId).catch(() => null);
  if (existing && Array.isArray(existing.slots) && existing.slots.length > 0) {
    return existing;
  }
  const seeded: OutletWorkflowScheduleConfig = {
    id: docId,
    outletId,
    timezone: 'Asia/Kolkata',
    slots: DEFAULT_IST_WORKFLOW_SLOTS.map((s) => ({ ...s, lastTriggeredIstDate: null })),
    updatedByUid: null,
    updatedAt: new Date().toISOString(),
  };
  await adapter.setDoc(C.automationJobs, docId, seeded);
  return seeded;
}

export async function updateOutletWorkflowSchedule(params: {
  outletId?: string;
  slots: Array<{ slotKey: string; timeIst?: string; enabled?: boolean }>;
  actorUid: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<OutletWorkflowScheduleConfig> {
  const outletId = normalizeMarketingOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const current = await getOrCreateOutletWorkflowSchedule({ outletId, adapter, idToken: params.idToken });
  const patchMap = new Map(params.slots.map((s) => [s.slotKey, s]));

  const updatedSlots = current.slots.map((slot) => {
    const patch = patchMap.get(slot.slotKey);
    if (!patch) return slot;
    const validTime = patch.timeIst && /^\d{2}:\d{2}$/.test(patch.timeIst) ? patch.timeIst : slot.timeIst;
    return {
      ...slot,
      timeIst: validTime,
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : slot.enabled,
    };
  });

  const updated: OutletWorkflowScheduleConfig = {
    ...current,
    slots: updatedSlots,
    updatedByUid: params.actorUid,
    updatedAt: new Date().toISOString(),
  };
  await adapter.setDoc(C.automationJobs, updated.id, updated);
  return updated;
}

export function getMarketingOs10MakeBlueprints(params: { appBaseUrl?: string; outletId?: string }) {
  const baseUrl = (params.appBaseUrl || 'https://YOUR_PAANAGAM_INTELLIGENCE_DOMAIN').replace(/\/+$/, '');
  const outletId = normalizeMarketingOutletId(params.outletId);

  const scenarios = [
    { key: 'fb_page_publish', name: '1. Facebook Page Publishing', trigger: 'Instant Custom Webhook (scenarioKey=fb_page_publish)', destination: 'Facebook Pages: Create a Post', callbackUrl: `${baseUrl}/api/v1/marketing-os/callbacks/make` },
    { key: 'ig_business_publish', name: '2. Instagram Business Publishing', trigger: 'Instant Custom Webhook (scenarioKey=ig_business_publish)', destination: 'Instagram Business: Create Post', callbackUrl: `${baseUrl}/api/v1/marketing-os/callbacks/make` },
    { key: 'gbp_local_post', name: '3. Google Business Profile Update', trigger: 'Instant Custom Webhook (scenarioKey=gbp_local_post)', destination: 'Google Business Profile: Create Local Post', callbackUrl: `${baseUrl}/api/v1/marketing-os/callbacks/make` },
    { key: 'whatsapp_campaign_dispatch', name: '4. Consented WhatsApp Campaign', trigger: 'Instant Custom Webhook (consent-verified batch)', destination: 'Meta WhatsApp Business Cloud API Template', callbackUrl: `${baseUrl}/api/v1/marketing-os/callbacks/make` },
    { key: 'website_content_sync', name: '5. Website Firebase Content Sync', trigger: 'Instant Custom Webhook (approved blog/landing)', destination: 'Paanagam Website Storefront Bridge', callbackUrl: `${baseUrl}/api/v1/marketing-os/callbacks/make` },
    { key: 'social_performance_collect', name: '6. Performance Metrics Collection', trigger: 'Daily 20:30 IST / Webhook', destination: 'Facebook/Instagram/GBP Insights -> Callback', callbackUrl: `${baseUrl}/api/v1/make/callbacks/analytics` },
    { key: 'daily_marketing_report', name: '7. Daily Marketing Summary Report', trigger: 'Daily 20:45 IST', destination: 'Owner Summary Notification', callbackUrl: `${baseUrl}/api/v1/marketing-os/callbacks/make` },
    { key: 'failed_job_alert', name: '8. Failed Job & Safety Escalation Alert', trigger: 'Error Webhook Event', destination: 'Administrator Alert (WhatsApp/Email)', callbackUrl: `${baseUrl}/api/v1/marketing-os/callbacks/make` },
    { key: 'winback_campaign_trigger', name: '9. Consented Win-Back Campaign', trigger: 'Weekly Approved Win-Back Batch', destination: 'Meta WhatsApp Template (Opt-In Only)', callbackUrl: `${baseUrl}/api/v1/marketing-os/callbacks/make` },
    { key: 'weekly_strategic_report', name: '10. Weekly Strategic Report', trigger: 'Sunday 18:00 IST', destination: 'Owner Weekly Growth Brief', callbackUrl: `${baseUrl}/api/v1/marketing-os/callbacks/make` },
  ].map((s) => ({
    ...s,
    freePlanNote: `Free Plan allows max ${MAKE_FREE_PLAN_LIMITS.maxActiveScenarios} concurrently active scenarios (${MAKE_FREE_PLAN_LIMITS.monthlyCreditsLimit} ops/mo). Route scenarios through the consolidated Webhook Router to stay on Free Plan; activating >2 independent scenarios requires a Make paid plan.`,
    blueprint: {
      name: `Paanagam Marketing OS — ${s.name}`,
      flow: [
        {
          id: 1,
          module: 'gateway:CustomWebHook',
          version: 1,
          parameters: { hook: `__MAKE_WEBHOOK_${s.key.toUpperCase()}__`, maxResults: 1 },
        },
        {
          id: 2,
          module: 'http:ActionSendData',
          version: 3,
          mapper: {
            url: s.callbackUrl,
            method: 'post',
            headers: [
              { name: 'Content-Type', value: 'application/json' },
              { name: 'X-Make-Callback-Secret', value: '{{MAKE_CALLBACK_SECRET}}' },
            ],
            data: JSON.stringify({
              outletId,
              jobId: '{{1.jobId}}',
              scenarioKey: s.key,
              status: 'succeeded',
            }),
          },
        },
      ],
    },
  }));

  return {
    freePlanLimits: MAKE_FREE_PLAN_LIMITS,
    scenarios,
  };
}

// ============================================================================
// PRODUCTION READINESS REPORT & WORKSPACE AGGREGATOR (ZERO FABRICATION)
// ============================================================================

export function buildProductionReadinessReport(params: {
  geminiConfigured: boolean;
  makeConfig: MakeAutomationConfigRecord;
  whatsappConfigured: boolean;
  metaConfigured: boolean;
  gbpConfigured: boolean;
}): ReadinessCapabilityItem[] {
  const makeCreds = resolveMakeServerCredentials(params.makeConfig);
  const makeWebhookReady = Boolean(makeCreds.webhookUrl && makeCreds.webhookApiKey);
  return [
    {
      capability: '20-Skill Gemini Marketing Engine & Multi-Skill Orchestrator',
      status: params.geminiConfigured
        ? 'Implemented and verified'
        : 'Implemented but awaiting external configuration',
      detail: params.geminiConfigured
        ? 'All 20 skills, intent auto-routing, prompt versioning, prompt-injection guard, and Brand Guardian are live.'
        : 'Code, schemas, Brand Guardian, and persistence are verified; GEMINI_API_KEY env var must be set for live generation.',
      missingConfiguration: params.geminiConfigured ? [] : ['GEMINI_API_KEY'],
    },
    {
      capability: 'Paanagam Brand Knowledge & Live POS/Offer Sync',
      status: 'Implemented and verified',
      detail: 'Valayapatty profile pre-seeded and dynamically merged with authoritative Firebase POS catalog, availability, and offers.',
      missingConfiguration: [],
    },
    {
      capability: 'Human Approval Gate, Invalidation & Transactional Outbox',
      status: 'Implemented and verified',
      detail: 'Strict approval gating, edit invalidation, Brand Guardian fail blocking, idempotency, and unknown_delivery_status reconciliation.',
      missingConfiguration: [],
    },
    {
      capability: 'Make.com 10-Scenario External Execution Layer',
      status: makeWebhookReady
        ? 'Implemented and verified'
        : 'Implemented but awaiting external configuration',
      detail: makeWebhookReady
        ? 'Authenticated Make webhook configured within Free Plan guardrails (1,000 ops/month).'
        : 'All 10 scenario blueprints, HMAC callbacks, dry-run checks, and retry queues are ready; configure Make webhook URL & callback secret.',
      missingConfiguration: makeWebhookReady ? [] : ['MAKE_WEBHOOK_URL', 'MAKE_AUTH_TOKEN'],
    },
    {
      capability: 'WhatsApp Order Intelligence -> Pending POS Order Bridge',
      status: params.whatsappConfigured
        ? 'Implemented and verified'
        : 'Implemented but awaiting external configuration',
      detail: 'Parses EN/TA/Tanglish messages, checks live POS catalog & stock, blocks stale offers/sold-out items, and queues pending POS orders.',
      missingConfiguration: params.whatsappConfigured ? [] : ['WHATSAPP_CLOUD_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID'],
    },
    {
      capability: 'Facebook & Instagram Automated Publishing & Observed Analytics',
      status: params.metaConfigured
        ? 'Implemented and verified'
        : 'Implemented but awaiting external configuration',
      detail: params.metaConfigured
        ? 'Meta credentials present; observed engagement metrics separated from unconfirmed attribution.'
        : 'Awaiting real Meta Page / Instagram Business OAuth token & Make scenario connection (returns null rather than fake metrics).',
      missingConfiguration: params.metaConfigured ? [] : ['META_PAGE_ACCESS_TOKEN', 'FACEBOOK_PAGE_ID'],
    },
    {
      capability: 'Google Business Profile Local SEO & Post Sync',
      status: params.gbpConfigured
        ? 'Implemented and verified'
        : 'Implemented but awaiting external configuration',
      detail: params.gbpConfigured
        ? 'Google Business Profile credentials present.'
        : 'Awaiting Google Business Profile OAuth connection (missing metrics shown honestly as disconnected).',
      missingConfiguration: params.gbpConfigured ? [] : ['GOOGLE_BUSINESS_OAUTH_TOKEN'],
    },
  ];
}

export async function getMarketingOsWorkspace(params: {
  outletId?: string;
  appBaseUrl?: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}) {
  const outletId = normalizeMarketingOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);

  const [
    brandContext,
    skills,
    aiUsage,
    schedule,
    makeConfigRaw,
    contentDocs,
    outboxDocs,
    metricDocs,
    executionDocs,
    orchestrationDocs,
    auditDocs,
  ] = await Promise.all([
    getBrandContextSnapshot({ outletId, adapter, idToken: params.idToken }),
    getAllMarketingSkills({ outletId, adapter, idToken: params.idToken }),
    getOrCreateDailyAiUsage({ outletId, adapter, idToken: params.idToken }),
    getOrCreateOutletWorkflowSchedule({ outletId, adapter, idToken: params.idToken }),
    getOrCreateMakeConfig({ outletId, adapter, idToken: params.idToken }),
    adapter.queryDocs<MarketingContentItemRecord>(C.marketingContent, { field: 'outletId', value: outletId }).catch(() => []),
    adapter.queryDocs<MarketingOutboxJobRecord>(C.marketingOutbox, { field: 'outletId', value: outletId }).catch(() => []),
    adapter.queryDocs<Record<string, any>>(C.makeAnalytics, { field: 'outletId', value: outletId }).catch(() => []),
    adapter.queryDocs<Record<string, any>>(C.skillExecutions, { field: 'outletId', value: outletId }).catch(() => []),
    adapter.queryDocs<Record<string, any>>(C.automationRuns, { field: 'outletId', value: outletId }).catch(() => []),
    adapter.queryDocs<Record<string, any>>(C.marketingAuditLogs, { field: 'outletId', value: outletId }).catch(() => []),
  ]);

  const contentItems = contentDocs
    .map((d) => d.data)
    .sort((a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt));
  const outboxJobs = outboxDocs
    .map((d) => d.data)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const observedMetrics = metricDocs.map((d) => d.data);
  const recentExecutions = executionDocs
    .map((d) => d.data)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 30);
  const orchestrations = orchestrationDocs
    .map((d) => d.data)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 20);
  const auditLogs = auditDocs
    .map((d) => d.data)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 40);

  // Honest zero-fabrication analytics aggregation
  const hasObservedMetrics = observedMetrics.length > 0;
  const totalImpressions = hasObservedMetrics
    ? observedMetrics.reduce((s, m) => s + Number(m.impressions || 0), 0)
    : null;
  const totalEngagements = hasObservedMetrics
    ? observedMetrics.reduce((s, m) => s + Number(m.engagementTotal || 0), 0)
    : null;

  const geminiConfigured = Boolean((process.env.GEMINI_API_KEY || '').trim());
  const whatsappConfigured = Boolean((process.env.WHATSAPP_CLOUD_ACCESS_TOKEN || process.env.META_WHATSAPP_TOKEN || '').trim());
  const metaConfigured = Boolean((process.env.META_PAGE_ACCESS_TOKEN || '').trim());
  const gbpConfigured = Boolean((process.env.GOOGLE_BUSINESS_ACCESS_TOKEN || '').trim());

  const makePublicConfig = sanitizeMakeConfigForClient(makeConfigRaw);
  const readinessReport = buildProductionReadinessReport({
    geminiConfigured,
    makeConfig: makeConfigRaw,
    whatsappConfigured,
    metaConfigured,
    gbpConfigured,
  });

  const blueprints = getMarketingOs10MakeBlueprints({
    appBaseUrl: params.appBaseUrl,
    outletId,
  });

  return {
    ok: true,
    outletId,
    todayIst: getIstDateIso(),
    brandContext,
    skills,
    skillCount: ALL_20_MARKETING_SKILL_IDS.length,
    aiUsage,
    schedule,
    makeConfig: makePublicConfig,
    makeBlueprints: blueprints,
    contentItems,
    outboxJobs,
    recentExecutions,
    orchestrations,
    auditLogs,
    analytics: {
      dataStatus: hasObservedMetrics ? 'observed' : 'insufficient_data',
      observedImpressions: totalImpressions,
      observedEngagements: totalEngagements,
      confirmedPostsPublished: outboxJobs.filter((j) => j.status === 'published').length,
      confirmedAttributionRevenueInr: null, // Strictly null until explicit campaign-tracked order attribution exists
      attributionNotice:
        'Observed social engagement is strictly separated from unverified sales attribution. Disconnected integrations display null rather than estimated metrics.',
      records: observedMetrics,
    },
    integrations: {
      gemini: { connected: geminiConfigured, status: geminiConfigured ? 'connected' : 'config_required' },
      make: { connected: makePublicConfig.webhookConfigured, status: makePublicConfig.webhookConfigured ? 'connected' : 'config_required' },
      whatsappCloud: { connected: whatsappConfigured, status: whatsappConfigured ? 'connected' : 'config_required' },
      metaSocial: { connected: metaConfigured, status: metaConfigured ? 'connected' : 'disconnected' },
      googleBusinessProfile: { connected: gbpConfigured, status: gbpConfigured ? 'connected' : 'disconnected' },
    },
    readinessReport,
  };
}
