import {
  nextNumericId,
  patchDoc,
  saveGeneratedMedia,
  setDoc,
} from '../db/firestore-rest.ts';
import {
  AiProviderError,
  OPENROUTER_RTCF_IMAGE_MODEL,
  OPENROUTER_RTCF_TEXT_MODEL,
  OPENROUTER_SUNBURST_MODEL_ID,
  assertOpenRouterRtcfModelAllowed,
  generateRtcfImage,
  generateRtcfStructuredOutput,
  getRtcfTelemetryRecords,
  verifyOpenRouterModelAvailability,
  type OpenRouterModelAvailabilityReport,
  type RtcfPromptEnvelope,
  type SunburstAspectRatio,
  type SunburstOutputFormat,
  type SunburstQuality,
} from './ai-provider.ts';
import {
  isMenuItemAvailable,
  readStudioCollection,
  readStudioDoc,
  validateCampaignAgainstPainPoints,
  writeStudioDoc,
} from './content-studio-intelligence.ts';
import type {
  AssetItem,
  CampaignPerformanceRecord,
  ContentItem,
  CustomerFeedbackRecord,
  CustomerPainPointRecord,
  KeywordItem,
  MenuItem,
  Restaurant,
  ReviewItem,
} from '../lib/api.ts';

// ============================================================================
// Constants & Types
// ============================================================================

export type RtcfChannelGroup = 'google' | 'meta';
export type RtcfPublishChannel = 'Google Business' | 'Instagram' | 'Facebook';
export type RtcfDraftStatus =
  | 'awaiting_approval'
  | 'approved'
  | 'rejected'
  | 'published'
  | 'regenerated';

export type MetaContentCategory =
  | 'daily_campaign'
  | 'food_spotlight'
  | 'menu_combination'
  | 'customer_engagement'
  | 'seasonal_promotion'
  | 'educational_food'
  | 'behind_the_scenes'
  | 'reels_caption_hook'
  | 'tamil_voiceover_script';

export const META_CONTENT_CATEGORIES: Array<{
  id: MetaContentCategory;
  label: string;
  description: string;
  includesReelsScript: boolean;
  includesTamilVoiceover: boolean;
}> = [
  {
    id: 'daily_campaign',
    label: 'Daily Campaign',
    description: 'Fresh daily dining invitation featuring verified available dishes.',
    includesReelsScript: false,
    includesTamilVoiceover: false,
  },
  {
    id: 'food_spotlight',
    label: 'Food Spotlight',
    description: 'Signature dish hero post highlighting aroma, craft, and heritage.',
    includesReelsScript: false,
    includesTamilVoiceover: false,
  },
  {
    id: 'menu_combination',
    label: 'Menu Combination',
    description: 'Curated multi-dish pairing from verified available menu items.',
    includesReelsScript: false,
    includesTamilVoiceover: false,
  },
  {
    id: 'customer_engagement',
    label: 'Customer Engagement',
    description: 'Warm Tamil Nadu community prompt encouraging saves, comments, and family visits.',
    includesReelsScript: false,
    includesTamilVoiceover: false,
  },
  {
    id: 'seasonal_promotion',
    label: 'Seasonal Promotion',
    description: 'Weather, festival, or weekend moment anchored in verified seasonal menu offerings.',
    includesReelsScript: false,
    includesTamilVoiceover: false,
  },
  {
    id: 'educational_food',
    label: 'Educational Food Content',
    description: 'Heritage ingredients, slow-cooking techniques, and traditional culinary story.',
    includesReelsScript: false,
    includesTamilVoiceover: false,
  },
  {
    id: 'behind_the_scenes',
    label: 'Behind-the-Scenes',
    description: 'Kitchen craft, morning prep rituals, and authentic hospitality moments.',
    includesReelsScript: false,
    includesTamilVoiceover: false,
  },
  {
    id: 'reels_caption_hook',
    label: 'Reels Captions & Hooks',
    description: 'Short-form 15–30s Reels hook, scene beats, and punchy Tamil-first caption.',
    includesReelsScript: true,
    includesTamilVoiceover: true,
  },
  {
    id: 'tamil_voiceover_script',
    label: 'Tamil Voiceover Script',
    description: 'Conversational Tamil voiceover narration paired with matching bilingual social copy.',
    includesReelsScript: true,
    includesTamilVoiceover: true,
  },
];

export interface RtcfSettingsRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  textModel: string;
  imageModel: string;
  premiumImageModel: string;
  usePremiumSunburstByDefault: boolean;
  defaultSocialAspectRatio: SunburstAspectRatio;
  imageQuality: SunburstQuality;
  imageOutputFormat: SunburstOutputFormat;
  menuRotationDays: number;
  contentHistoryDays: number;
  similarityThresholdPct: number;
  maxRegenerationAttempts: number;
  gbpLanguages: 'tamil_first_english';
  requireOwnerApproval: true;
  strictNonSubstitution: true;
  requireLiveModelAvailabilityCheck: boolean;
  updatedAt: string;
}

export interface RtcfSimilarityBreakdown {
  caption: number;
  headline: number;
  openingHook: number;
  keywords: number;
  menuCombination: number;
  imageConcept: number;
  campaignTheme: number;
  ctaWording: number;
}

export interface RtcfSimilarityAudit {
  channelGroup: RtcfChannelGroup;
  historyWindowDays: number;
  comparedRecordsCount: number;
  thresholdPct: number;
  maxSimilarityPct: number;
  overallScorePct: number;
  passed: boolean;
  exactDuplicateDetected: boolean;
  exactDuplicateFields: Array<'caption' | 'headline'>;
  matchedRecordId: number | null;
  matchedRecordHeadline: string | null;
  breakdown: RtcfSimilarityBreakdown;
  warnings: string[];
}

export interface RtcfWorkflowStep {
  step: number;
  name: string;
  status: 'completed' | 'warning';
  summary: string;
}

export interface RtcfCampaignBriefRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  channelGroup: RtcfChannelGroup;
  channel: RtcfPublishChannel;
  contentCategory: string;
  brandIdentity: string;
  menuItems: Array<{
    id: number;
    name: string;
    tamilName: string;
    category: string;
    priceDisplay: string;
  }>;
  menuCombinationKey: string;
  campaignTheme: string;
  keyMessageAngle: string;
  visualMood: string;
  ctaDirection: string;
  audienceFocus: string;
  offerDetails: string;
  blockedClaims: string[];
  seoSignals: string[];
  avoidedAngles: string[];
  createdAt: string;
}

export interface RtcfUsageMetrics {
  textModel: string;
  imageModel: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  imageGenerationsCount: number;
  reusedExistingImage: boolean;
  textCostUsd: number | null;
  imageCostUsd: number | null;
  totalCostUsd: number | null;
  generationStatus: 'succeeded' | 'failed' | 'reused_existing_image';
  failureReason: string | null;
  campaignId: number | null;
}

export interface RtcfUsagePeriodSummary {
  periodLabel: string;
  textCalls: number;
  imageGenerations: number;
  reusedImageCount: number;
  failedCalls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface RtcfUsageEventRecord {
  id: number;
  createdAt: string;
  campaignId: number | null;
  channel: string;
  modality: 'text' | 'image';
  model: string;
  tokensUsed: number;
  imageGenerations: number;
  costUsd: number | null;
  status: 'succeeded' | 'failed' | 'reused_existing_image';
  failureReason: string | null;
}

export interface RtcfHistoryRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  channelGroup: RtcfChannelGroup;
  channel: RtcfPublishChannel;
  contentCategory: string;
  status: RtcfDraftStatus;
  campaignId: number | null;
  contentItemId: number | null;
  assetId: number | null;
  briefId: number | null;
  menuItemIds: number[];
  menuCombinationKey: string;
  menuItemNames: string[];
  headline: string;
  openingHook: string;
  tamilCaption: string;
  englishCaption: string;
  reelsScript: string | null;
  tamilVoiceoverScript: string | null;
  cta: string;
  hashtags: string[];
  keywords: string[];
  imageConcept: string;
  imagePrompt: string;
  campaignTheme: string;
  visualStyle: string;
  imageUrl: string | null;
  aspectRatio: SunburstAspectRatio;
  imageQuality: SunburstQuality;
  imageOutputFormat: SunburstOutputFormat;
  textProvider: 'openrouter';
  textModelUsed: string;
  imageProvider: 'openrouter';
  imageModelUsed: string;
  usedPremiumSunburst: boolean;
  rtcfEnvelope: RtcfPromptEnvelope;
  imagePromptRtcfEnvelope: RtcfPromptEnvelope | null;
  sharedBrief: RtcfCampaignBriefRecord | null;
  workflowSteps: RtcfWorkflowStep[];
  similarityAudit: RtcfSimilarityAudit;
  attemptNumber: number;
  maxAttempts: number;
  regeneratedFromId: number | null;
  seoSignals: string[];
  offerDetails: string;
  scheduledAt: string | null;
  usage?: RtcfUsageMetrics;
  version: number;
  approvedVersion: number | null;
  approvedByEmail: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  publishedAt: string | null;
  publishedPostUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RtcfWorkspaceSnapshot {
  settings: RtcfSettingsRecord;
  googleHistory: RtcfHistoryRecord[];
  metaHistory: RtcfHistoryRecord[];
  recentBriefs: RtcfCampaignBriefRecord[];
  menuRotation: {
    rotationDays: number;
    googleLockedMenuItemIds: number[];
    metaLockedMenuItemIds: number[];
    availableMenuCount: number;
    freshGoogleMenuCount: number;
    freshMetaMenuCount: number;
  };
  categories: typeof META_CONTENT_CATEGORIES;
  metrics: {
    googleTotal: number;
    googleAwaitingApproval: number;
    googleApproved: number;
    googlePublished: number;
    googleRejected: number;
    googleRegenerated: number;
    metaTotal: number;
    metaAwaitingApproval: number;
    metaApproved: number;
    metaPublished: number;
    metaRejected: number;
    metaRegenerated: number;
  };
  usageSummary: {
    daily: RtcfUsagePeriodSummary;
    monthly: RtcfUsagePeriodSummary;
    recentEvents: RtcfUsageEventRecord[];
  };
}

// ============================================================================
// Settings & Defaults
// ============================================================================

export function getDefaultRtcfSettings(
  restaurantId: number,
  ownerUid: string
): RtcfSettingsRecord {
  const rawRepeatDays = Number(
    process.env.RTCF_MENU_REPEAT_DAYS || process.env.RTCF_MENU_ROTATION_DAYS || 14
  );
  const menuRotationDays = Math.min(60, Math.max(1, Number.isFinite(rawRepeatDays) && rawRepeatDays > 0 ? Math.round(rawRepeatDays) : 14));

  const rawHistoryDays = Number(process.env.RTCF_CONTENT_HISTORY_DAYS || 30);
  const contentHistoryDays = Math.min(90, Math.max(7, Number.isFinite(rawHistoryDays) && rawHistoryDays > 0 ? Math.round(rawHistoryDays) : 30));

  const rawThreshold = process.env.RTCF_SIMILARITY_THRESHOLD || process.env.RTCF_SIMILARITY_THRESHOLD_PCT || '0.70';
  const parsedThreshold = Number(rawThreshold);
  const thresholdAsPct = Number.isFinite(parsedThreshold) && parsedThreshold > 0
    ? parsedThreshold <= 1
      ? Math.round(parsedThreshold * 100)
      : Math.round(parsedThreshold)
    : 70;
  const similarityThresholdPct = Math.min(95, Math.max(30, thresholdAsPct));

  const envAspect = (process.env.RTCF_IMAGE_ASPECT_RATIO || process.env.RTCF_DEFAULT_SOCIAL_RATIO || '4:5').trim() as SunburstAspectRatio;
  const envQuality = (process.env.RTCF_IMAGE_QUALITY || 'high').trim() as SunburstQuality;
  const envFormat = (process.env.RTCF_IMAGE_OUTPUT_FORMAT || 'png').trim() as SunburstOutputFormat;

  return {
    id: 1,
    restaurantId,
    ownerUid,
    textModel: OPENROUTER_RTCF_TEXT_MODEL,
    imageModel: OPENROUTER_RTCF_IMAGE_MODEL,
    premiumImageModel: OPENROUTER_SUNBURST_MODEL_ID,
    usePremiumSunburstByDefault: false,
    defaultSocialAspectRatio: envAspect || '4:5',
    imageQuality: envQuality || 'high',
    imageOutputFormat: envFormat || 'png',
    menuRotationDays,
    contentHistoryDays,
    similarityThresholdPct,
    maxRegenerationAttempts: 3,
    gbpLanguages: 'tamil_first_english',
    requireOwnerApproval: true,
    strictNonSubstitution: true,
    requireLiveModelAvailabilityCheck: false,
    updatedAt: new Date(0).toISOString(),
  };
}

export async function getRtcfSettings(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
}): Promise<RtcfSettingsRecord> {
  const defaults = getDefaultRtcfSettings(params.restaurantId, params.ownerUid);
  const stored = await readStudioDoc<Partial<RtcfSettingsRecord>>(
    params.restaurantId,
    params.ownerUid,
    'rtcfConfigs',
    1,
    params.idToken
  );
  if (!stored) return defaults;
  return {
    ...defaults,
    ...stored,
    id: 1,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    textModel: (stored.textModel || defaults.textModel).trim(),
    imageModel: (stored.imageModel || defaults.imageModel).trim(),
    premiumImageModel: (stored.premiumImageModel || defaults.premiumImageModel).trim(),
    gbpLanguages: 'tamil_first_english',
    requireOwnerApproval: true,
    strictNonSubstitution: true,
  };
}

export async function updateRtcfSettings(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  textModel?: string;
  imageModel?: string;
  premiumImageModel?: string;
  usePremiumSunburstByDefault?: boolean;
  defaultSocialAspectRatio?: SunburstAspectRatio;
  imageQuality?: SunburstQuality;
  imageOutputFormat?: SunburstOutputFormat;
  menuRotationDays?: number;
  contentHistoryDays?: number;
  similarityThresholdPct?: number;
  maxRegenerationAttempts?: number;
  requireLiveModelAvailabilityCheck?: boolean;
}): Promise<RtcfSettingsRecord> {
  const current = await getRtcfSettings(params);
  const nextTextModel = params.textModel
    ? assertOpenRouterRtcfModelAllowed(params.textModel, 'text')
    : current.textModel;
  const nextImageModel = params.imageModel
    ? assertOpenRouterRtcfModelAllowed(params.imageModel, 'image')
    : current.imageModel;
  const nextPremiumImageModel = params.premiumImageModel
    ? assertOpenRouterRtcfModelAllowed(params.premiumImageModel, 'image')
    : current.premiumImageModel;

  const allowedRatios: SunburstAspectRatio[] = [
    '4:5',
    '1:1',
    '5:4',
    '4:3',
    '3:4',
    '16:9',
    '9:16',
    '3:2',
    '2:3',
    'auto',
  ];
  const nextRatio: SunburstAspectRatio =
    params.defaultSocialAspectRatio && allowedRatios.includes(params.defaultSocialAspectRatio)
      ? params.defaultSocialAspectRatio
      : current.defaultSocialAspectRatio;

  const allowedQualities: SunburstQuality[] = ['low', 'medium', 'high', 'xhigh', 'max'];
  const nextQuality: SunburstQuality =
    params.imageQuality && allowedQualities.includes(params.imageQuality)
      ? params.imageQuality
      : current.imageQuality;

  const allowedFormats: SunburstOutputFormat[] = ['png', 'jpeg', 'webp'];
  const nextFormat: SunburstOutputFormat =
    params.imageOutputFormat && allowedFormats.includes(params.imageOutputFormat)
      ? params.imageOutputFormat
      : current.imageOutputFormat;

  const updated: RtcfSettingsRecord = {
    ...current,
    textModel: nextTextModel,
    imageModel: nextImageModel,
    premiumImageModel: nextPremiumImageModel,
    usePremiumSunburstByDefault:
      typeof params.usePremiumSunburstByDefault === 'boolean'
        ? params.usePremiumSunburstByDefault
        : current.usePremiumSunburstByDefault,
    defaultSocialAspectRatio: nextRatio,
    imageQuality: nextQuality,
    imageOutputFormat: nextFormat,
    menuRotationDays:
      typeof params.menuRotationDays === 'number' && Number.isFinite(params.menuRotationDays)
        ? Math.min(60, Math.max(1, Math.round(params.menuRotationDays)))
        : current.menuRotationDays,
    contentHistoryDays:
      typeof params.contentHistoryDays === 'number' && Number.isFinite(params.contentHistoryDays)
        ? Math.min(90, Math.max(7, Math.round(params.contentHistoryDays)))
        : current.contentHistoryDays,
    similarityThresholdPct:
      typeof params.similarityThresholdPct === 'number' &&
      Number.isFinite(params.similarityThresholdPct)
        ? Math.min(90, Math.max(30, Math.round(params.similarityThresholdPct)))
        : current.similarityThresholdPct,
    maxRegenerationAttempts:
      typeof params.maxRegenerationAttempts === 'number' &&
      Number.isFinite(params.maxRegenerationAttempts)
        ? Math.min(5, Math.max(1, Math.round(params.maxRegenerationAttempts)))
        : current.maxRegenerationAttempts,
    requireLiveModelAvailabilityCheck:
      typeof params.requireLiveModelAvailabilityCheck === 'boolean'
        ? params.requireLiveModelAvailabilityCheck
        : current.requireLiveModelAvailabilityCheck,
    gbpLanguages: 'tamil_first_english',
    requireOwnerApproval: true,
    strictNonSubstitution: true,
    updatedAt: new Date().toISOString(),
  };

  await writeStudioDoc(
    params.restaurantId,
    params.ownerUid,
    'rtcfConfigs',
    1,
    updated,
    params.idToken
  );

  return updated;
}

export async function verifyRtcfModels(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  forceRefresh?: boolean;
  textModel?: string;
  imageModel?: string;
  premiumImageModel?: string;
}): Promise<OpenRouterModelAvailabilityReport> {
  const settings = await getRtcfSettings(params);
  return verifyOpenRouterModelAvailability({
    restaurantId: params.restaurantId,
    forceRefresh: params.forceRefresh ?? true,
    models: [
      { modelId: (params.textModel || settings.textModel).trim(), role: 'text' },
      { modelId: (params.imageModel || settings.imageModel).trim(), role: 'image' },
      {
        modelId: (params.premiumImageModel || settings.premiumImageModel).trim(),
        role: 'premium_image',
      },
    ],
  });
}

// ============================================================================
// Anti-Repetition Engine (8-Dimension Similarity + 14d Menu + 30d History)
// ============================================================================

export function normalizeUnicodeText(text: string): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeUnicode(text: string): string[] {
  const norm = normalizeUnicodeText(text);
  if (!norm) return [];
  return norm.split(' ').filter((w) => w.length >= 2);
}

function buildCharTrigrams(text: string): Set<string> {
  const compact = normalizeUnicodeText(text).replace(/\s+/g, ' ');
  const grams = new Set<string>();
  if (!compact) return grams;
  if (compact.length < 3) {
    grams.add(compact);
    return grams;
  }
  for (let i = 0; i <= compact.length - 3; i += 1) {
    grams.add(compact.slice(i, i + 3));
  }
  return grams;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export function computeTextSimilarityPct(a: string, b: string): number {
  const normA = normalizeUnicodeText(a);
  const normB = normalizeUnicodeText(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 100;

  const wordsA = new Set(tokenizeUnicode(normA));
  const wordsB = new Set(tokenizeUnicode(normB));
  const wordJaccard = jaccardSimilarity(wordsA, wordsB);

  const bigramsA = new Set<string>();
  const tokA = tokenizeUnicode(normA);
  for (let i = 0; i < tokA.length - 1; i += 1) bigramsA.add(`${tokA[i]}_${tokA[i + 1]}`);
  const bigramsB = new Set<string>();
  const tokB = tokenizeUnicode(normB);
  for (let i = 0; i < tokB.length - 1; i += 1) bigramsB.add(`${tokB[i]}_${tokB[i + 1]}`);
  const bigramJaccard =
    bigramsA.size > 0 && bigramsB.size > 0 ? jaccardSimilarity(bigramsA, bigramsB) : wordJaccard;

  const trigramJaccard = jaccardSimilarity(buildCharTrigrams(normA), buildCharTrigrams(normB));

  // Weighted lexical + semantic-surface blend (works cleanly on Tamil + English Unicode)
  const score = wordJaccard * 0.55 + bigramJaccard * 0.25 + trigramJaccard * 0.2;
  return Math.min(100, Math.max(0, Math.round(score * 100)));
}

function computeSetSimilarityPct(a: string[], b: string[]): number {
  const setA = new Set(a.map((v) => normalizeUnicodeText(v)).filter(Boolean));
  const setB = new Set(b.map((v) => normalizeUnicodeText(v)).filter(Boolean));
  return Math.round(jaccardSimilarity(setA, setB) * 100);
}

export function buildMenuCombinationKey(menuItemIds: number[]): string {
  return [...menuItemIds]
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b)
    .join('+');
}

export function filterHistoryWithinDays(
  records: RtcfHistoryRecord[],
  days: number,
  nowMs = Date.now()
): RtcfHistoryRecord[] {
  const cutoff = nowMs - Math.max(1, days) * 86_400_000;
  return records.filter((r) => {
    const ts = Date.parse(r.createdAt || '');
    return Number.isFinite(ts) ? ts >= cutoff : true;
  });
}

export function getLockedMenuItemIdsFromHistory(
  records: RtcfHistoryRecord[],
  rotationDays: number,
  nowMs = Date.now()
): Set<number> {
  const recent = filterHistoryWithinDays(records, rotationDays, nowMs);
  const locked = new Set<number>();
  for (const r of recent) {
    // Only count active/approved/published/rejected drafts in menu rotation, not superseded regeneration attempts from the same run
    if (r.status === 'regenerated') continue;
    for (const id of r.menuItemIds || []) {
      if (Number.isFinite(Number(id))) locked.add(Number(id));
    }
  }
  return locked;
}

export function selectFreshMenuCombination(params: {
  menuItems: MenuItem[];
  availabilityOverrides?: Map<number, { isAvailable?: boolean; isSeasonal?: boolean }>;
  channelHistory: RtcfHistoryRecord[];
  rotationDays: number;
  comboSize?: 1 | 2;
  preferredMenuItemIds?: number[];
  nowMs?: number;
}): {
  selectedItems: MenuItem[];
  menuCombinationKey: string;
  usedFallbackBecauseAllLocked: boolean;
  lockedMenuItemIds: number[];
  selectionSummary: string;
} {
  const availableItems = params.menuItems.filter((item) =>
    isMenuItemAvailable(item, params.availabilityOverrides)
  );
  if (availableItems.length === 0) {
    throw new AiProviderError({
      message:
        'No available menu items found. Add or mark at least one verified menu item as available before generating RTCF content.',
      code: 'INVALID_INPUT',
      statusCode: 400,
    });
  }

  const lockedSet = getLockedMenuItemIdsFromHistory(
    params.channelHistory,
    params.rotationDays,
    params.nowMs
  );
  const lockedMenuItemIds = Array.from(lockedSet);
  const targetCount = Math.min(params.comboSize || (availableItems.length >= 2 ? 2 : 1), availableItems.length);

  // Explicit owner selection: verify every requested item is ACTUALLY available
  if (Array.isArray(params.preferredMenuItemIds) && params.preferredMenuItemIds.length > 0) {
    const byId = new Map(availableItems.map((m) => [Number(m.id), m]));
    const picked: MenuItem[] = [];
    for (const rawId of params.preferredMenuItemIds) {
      const found = byId.get(Number(rawId));
      if (!found) {
        throw new AiProviderError({
          message: `Menu item #${rawId} is unavailable or does not exist in the verified menu. RTCF never promotes unavailable or unverified dishes.`,
          code: 'INVALID_INPUT',
          statusCode: 400,
        });
      }
      if (!picked.some((p) => p.id === found.id)) picked.push(found);
    }
    if (picked.length > 0) {
      const anyLocked = picked.some((p) => lockedSet.has(Number(p.id)));
      return {
        selectedItems: picked.slice(0, 3),
        menuCombinationKey: buildMenuCombinationKey(picked.slice(0, 3).map((p) => p.id)),
        usedFallbackBecauseAllLocked: anyLocked,
        lockedMenuItemIds,
        selectionSummary: anyLocked
          ? `Owner-selected verified available dish(es): ${picked.map((p) => p.name).join(' + ')} (note: within ${params.rotationDays}-day rotation window).`
          : `Owner-selected fresh verified dish(es) outside ${params.rotationDays}-day rotation: ${picked.map((p) => p.name).join(' + ')}.`,
      };
    }
  }

  const recentComboKeys = new Set(
    filterHistoryWithinDays(params.channelHistory, params.rotationDays, params.nowMs)
      .filter((r) => r.status !== 'regenerated')
      .map((r) => r.menuCombinationKey)
      .filter(Boolean)
  );

  // Score available items: strongly prefer dishes NOT used in the last 14 days
  const freshItems = availableItems.filter((item) => !lockedSet.has(Number(item.id)));
  const pool = freshItems.length >= targetCount ? freshItems : availableItems;
  const usedFallbackBecauseAllLocked = freshItems.length < targetCount;

  // Deterministic rotation biased toward variety across categories (e.g., main + beverage/side)
  const sortedPool = [...pool].sort((a, b) => {
    const aLocked = lockedSet.has(Number(a.id)) ? 1 : 0;
    const bLocked = lockedSet.has(Number(b.id)) ? 1 : 0;
    if (aLocked !== bLocked) return aLocked - bLocked;
    return Number(a.id) - Number(b.id);
  });

  if (targetCount === 1) {
    const single = sortedPool[0];
    return {
      selectedItems: [single],
      menuCombinationKey: buildMenuCombinationKey([single.id]),
      usedFallbackBecauseAllLocked,
      lockedMenuItemIds,
      selectionSummary: usedFallbackBecauseAllLocked
        ? `Selected verified available dish ${single.name} (all menu items were used within ${params.rotationDays} days).`
        : `Selected fresh dish outside ${params.rotationDays}-day rotation: ${single.name}.`,
    };
  }

  // Pick a fresh 2-item combination preferring distinct categories (e.g., Signature dish + Paanagam/Beverage)
  let bestPair: [MenuItem, MenuItem] | null = null;
  let bestScore = -1;
  for (let i = 0; i < sortedPool.length; i += 1) {
    for (let j = i + 1; j < sortedPool.length; j += 1) {
      const a = sortedPool[i];
      const b = sortedPool[j];
      const key = buildMenuCombinationKey([a.id, b.id]);
      let score = 0;
      if (!recentComboKeys.has(key)) score += 100;
      if (!lockedSet.has(Number(a.id))) score += 40;
      if (!lockedSet.has(Number(b.id))) score += 40;
      if (String(a.category || '').toLowerCase() !== String(b.category || '').toLowerCase()) {
        score += 15;
      }
      if (score > bestScore) {
        bestScore = score;
        bestPair = [a, b];
      }
    }
  }

  const chosen = bestPair ? [bestPair[0], bestPair[1]] : sortedPool.slice(0, targetCount);
  const comboKey = buildMenuCombinationKey(chosen.map((c) => c.id));
  return {
    selectedItems: chosen,
    menuCombinationKey: comboKey,
    usedFallbackBecauseAllLocked,
    lockedMenuItemIds,
    selectionSummary: usedFallbackBecauseAllLocked
      ? `Selected best available verified combination ${chosen.map((c) => c.name).join(' + ')} (some items within ${params.rotationDays}-day rotation).`
      : `Selected fresh menu combination outside ${params.rotationDays}-day rotation: ${chosen.map((c) => c.name).join(' + ')}.`,
  };
}

export function auditRtcfAntiRepetition(params: {
  channelGroup: RtcfChannelGroup;
  history: RtcfHistoryRecord[];
  historyWindowDays: number;
  thresholdPct: number;
  candidate: {
    headline: string;
    openingHook: string;
    tamilCaption: string;
    englishCaption: string;
    keywords: string[];
    menuCombinationKey: string;
    menuItemNames: string[];
    imageConcept: string;
    campaignTheme: string;
    cta: string;
  };
  nowMs?: number;
}): RtcfSimilarityAudit {
  const windowRecords = filterHistoryWithinDays(
    params.history,
    params.historyWindowDays,
    params.nowMs
  );

  const emptyBreakdown: RtcfSimilarityBreakdown = {
    caption: 0,
    headline: 0,
    openingHook: 0,
    keywords: 0,
    menuCombination: 0,
    imageConcept: 0,
    campaignTheme: 0,
    ctaWording: 0,
  };

  if (windowRecords.length === 0) {
    return {
      channelGroup: params.channelGroup,
      historyWindowDays: params.historyWindowDays,
      comparedRecordsCount: 0,
      thresholdPct: params.thresholdPct,
      maxSimilarityPct: 0,
      overallScorePct: 0,
      passed: true,
      exactDuplicateDetected: false,
      exactDuplicateFields: [],
      matchedRecordId: null,
      matchedRecordHeadline: null,
      breakdown: emptyBreakdown,
      warnings: [],
    };
  }

  const candCaption = `${params.candidate.tamilCaption}\n${params.candidate.englishCaption}`;
  const normCandCaption = normalizeUnicodeText(candCaption);
  const normCandTamil = normalizeUnicodeText(params.candidate.tamilCaption);
  const normCandEnglish = normalizeUnicodeText(params.candidate.englishCaption);
  const normCandHeadline = normalizeUnicodeText(params.candidate.headline);

  let worstOverall = 0;
  let worstMaxDim = 0;
  let matchedRecord: RtcfHistoryRecord | null = null;
  let worstBreakdown: RtcfSimilarityBreakdown = { ...emptyBreakdown };
  let exactCaption = false;
  let exactHeadline = false;

  for (const rec of windowRecords) {
    const recCaption = `${rec.tamilCaption || ''}\n${rec.englishCaption || ''}`;
    const normRecCaption = normalizeUnicodeText(recCaption);
    const normRecTamil = normalizeUnicodeText(rec.tamilCaption || '');
    const normRecEnglish = normalizeUnicodeText(rec.englishCaption || '');
    const normRecHeadline = normalizeUnicodeText(rec.headline || '');

    if (
      (normCandCaption && normCandCaption === normRecCaption) ||
      (normCandTamil && normRecTamil && normCandTamil === normRecTamil) ||
      (normCandEnglish && normRecEnglish && normCandEnglish === normRecEnglish)
    ) {
      exactCaption = true;
    }
    if (normCandHeadline && normRecHeadline && normCandHeadline === normRecHeadline) {
      exactHeadline = true;
    }

    const captionSim = Math.max(
      computeTextSimilarityPct(candCaption, recCaption),
      computeTextSimilarityPct(params.candidate.tamilCaption, rec.tamilCaption || ''),
      computeTextSimilarityPct(params.candidate.englishCaption, rec.englishCaption || '')
    );
    const headlineSim = computeTextSimilarityPct(params.candidate.headline, rec.headline || '');
    const hookSim = computeTextSimilarityPct(params.candidate.openingHook, rec.openingHook || '');
    const keywordsSim = computeSetSimilarityPct(params.candidate.keywords, rec.keywords || []);
    const menuComboSim =
      params.candidate.menuCombinationKey && rec.menuCombinationKey
        ? params.candidate.menuCombinationKey === rec.menuCombinationKey
          ? 100
          : computeSetSimilarityPct(params.candidate.menuItemNames, rec.menuItemNames || [])
        : 0;
    const imageConceptSim = computeTextSimilarityPct(
      params.candidate.imageConcept,
      rec.imageConcept || ''
    );
    const campaignThemeSim = computeTextSimilarityPct(
      params.candidate.campaignTheme,
      rec.campaignTheme || ''
    );
    const ctaSim = computeTextSimilarityPct(params.candidate.cta, rec.cta || '');

    // Weighted composite similarity across all 8 dimensions
    const composite = Math.round(
      captionSim * 0.3 +
        headlineSim * 0.16 +
        hookSim * 0.14 +
        keywordsSim * 0.08 +
        menuComboSim * 0.08 +
        imageConceptSim * 0.1 +
        campaignThemeSim * 0.08 +
        ctaSim * 0.06
    );
    const peakPrimary = Math.max(captionSim, headlineSim, hookSim, imageConceptSim, composite);

    if (peakPrimary >= worstMaxDim) {
      worstMaxDim = peakPrimary;
      worstOverall = Math.max(worstOverall, composite);
      matchedRecord = rec;
      worstBreakdown = {
        caption: captionSim,
        headline: headlineSim,
        openingHook: hookSim,
        keywords: keywordsSim,
        menuCombination: menuComboSim,
        imageConcept: imageConceptSim,
        campaignTheme: campaignThemeSim,
        ctaWording: ctaSim,
      };
    }
  }

  const exactDuplicateFields: Array<'caption' | 'headline'> = [];
  if (exactCaption) exactDuplicateFields.push('caption');
  if (exactHeadline) exactDuplicateFields.push('headline');
  const exactDuplicateDetected = exactDuplicateFields.length > 0;

  // Similarity check fails if exact caption/headline duplicate OR caption/headline/hook/composite >= threshold (default 70%)
  const effectiveSimilarityPct = Math.max(
    worstOverall,
    worstBreakdown.caption,
    worstBreakdown.headline,
    worstBreakdown.openingHook
  );

  const passed = !exactDuplicateDetected && effectiveSimilarityPct < params.thresholdPct;
  const warnings: string[] = [];
  if (exactCaption) warnings.push('Exact duplicate caption detected against 30-day history.');
  if (exactHeadline) warnings.push('Exact duplicate headline detected against 30-day history.');
  if (effectiveSimilarityPct >= params.thresholdPct) {
    warnings.push(
      `Similarity score (${effectiveSimilarityPct}%) meets or exceeds ${params.thresholdPct}% limit against record #${matchedRecord?.id}.`
    );
  }

  return {
    channelGroup: params.channelGroup,
    historyWindowDays: params.historyWindowDays,
    comparedRecordsCount: windowRecords.length,
    thresholdPct: params.thresholdPct,
    maxSimilarityPct: effectiveSimilarityPct,
    overallScorePct: worstOverall,
    passed,
    exactDuplicateDetected,
    exactDuplicateFields,
    matchedRecordId: matchedRecord?.id ?? null,
    matchedRecordHeadline: matchedRecord?.headline ?? null,
    breakdown: worstBreakdown,
    warnings,
  };
}

// ============================================================================
// Context & Local SEO Research Helpers (Strictly Verified Data Only)
// ============================================================================

function formatVerifiedMenuContext(items: MenuItem[]): string {
  return items
    .map(
      (m) =>
        `- [ID:${m.id}] ${m.name}${m.tamilName ? ` (${m.tamilName})` : ''} | Category: ${
          m.category || 'Signature'
        } | Verified Price: ${m.price || 'Menu price'} | Available: YES`
    )
    .join('\n');
}

function buildVerifiedBrandIdentity(restaurant: Restaurant): string {
  const cuisines =
    Array.isArray(restaurant.cuisineCategories) && restaurant.cuisineCategories.length > 0
      ? restaurant.cuisineCategories.join(', ')
      : 'South Indian Heritage Kitchen';
  return [
    `Brand Name: ${restaurant.name}`,
    `Cuisine & Heritage: ${cuisines}`,
    `Service Area: ${restaurant.serviceArea || 'Tamil Nadu'}`,
    `Brand Voice: ${
      restaurant.brandVoice ||
      'Authentic Paanagam South Indian hospitality — warm, culturally rooted, honest, freshly crafted'
    }`,
  ].join('\n');
}

function buildLocalSeoOpportunities(params: {
  restaurant: Restaurant;
  selectedMenu: MenuItem[];
  keywords: KeywordItem[];
  reviews: ReviewItem[];
}): { signals: string[]; summaryText: string } {
  const signals: string[] = [];
  const city = (params.restaurant.serviceArea || 'Chennai').trim();

  const sortedKeywords = [...params.keywords].sort(
    (a, b) => Number(b.opportunityScore || 0) - Number(a.opportunityScore || 0)
  );
  for (const kw of sortedKeywords.slice(0, 6)) {
    const primary = String(kw.term || (kw as any).keyword || '').trim();
    if (!primary) continue;
    const tamil = String(kw.tamilTerm || '').trim();
    const label = tamil ? `${primary} / ${tamil}` : primary;
    signals.push(label);
  }
  for (const dish of params.selectedMenu) {
    if (dish.name) signals.push(`${dish.name} in ${city}`);
    if (dish.tamilName) signals.push(`${dish.tamilName} ${city}`);
  }

  const positiveHighlights = params.reviews
    .filter((r) => Number(r.rating || 0) >= 4 && r.comment)
    .slice(0, 3)
    .map((r) => `Verified ${r.rating}★ guest review: "${String(r.comment).slice(0, 140)}"`);

  const dedupedSignals = Array.from(
    new Set(signals.map((s) => String(s || '').trim()).filter(Boolean))
  ).slice(0, 10);

  const summaryText = [
    `Target Local SEO Area: ${city}`,
    `Verified Local Search Opportunities: ${dedupedSignals.join(', ') || `${params.restaurant.name} ${city}`}`,
    positiveHighlights.length > 0
      ? `Recent Verified Guest Sentiment:\n${positiveHighlights.join('\n')}`
      : 'Recent Verified Guest Sentiment: Focus purely on authentic taste, freshness, and verified menu dishes (do not fabricate customer quotes).',
  ].join('\n');

  return { signals: dedupedSignals, summaryText };
}

export interface RtcfSharedContext {
  brandIdentity: string;
  verifiedMenuBlock: string;
  seoSignals: string[];
  seoSummaryText: string;
  customerFeedbackSummary: string;
  crmAudienceSummary: string;
  campaignPerformanceSummary: string;
  combinedContextText: string;
}

export function buildSharedRtcfContext(params: {
  restaurant: Restaurant;
  selectedMenu: MenuItem[];
  keywords: KeywordItem[];
  reviews: ReviewItem[];
  customerFeedbacks?: CustomerFeedbackRecord[];
  customerSegments?: Array<{ name?: string; description?: string; count?: number }>;
  performanceRecords?: CampaignPerformanceRecord[];
}): RtcfSharedContext {
  const brandIdentity = buildVerifiedBrandIdentity(params.restaurant);
  const verifiedMenuBlock = formatVerifiedMenuContext(params.selectedMenu);
  const seo = buildLocalSeoOpportunities({
    restaurant: params.restaurant,
    selectedMenu: params.selectedMenu,
    keywords: params.keywords,
    reviews: params.reviews,
  });

  const feedbackItems = (params.customerFeedbacks || [])
    .filter((f) => f && f.comment)
    .slice(0, 4)
    .map((f) => `- [${f.rating || 5}★] "${String(f.comment).slice(0, 120)}"`);
  const customerFeedbackSummary =
    feedbackItems.length > 0
      ? `Verified Customer Feedback:\n${feedbackItems.join('\n')}`
      : 'Verified Customer Feedback: No separate feedback logs; rely strictly on verified menu and reviews.';

  const segments = (params.customerSegments || [])
    .slice(0, 4)
    .map((s) => `- ${s.name || 'Local Guests'}${s.count ? ` (${s.count} guests)` : ''}${s.description ? `: ${String(s.description).slice(0, 90)}` : ''}`);
  const crmAudienceSummary =
    segments.length > 0
      ? `Verified CRM Audience Segments:\n${segments.join('\n')}`
      : `Verified CRM Audience Segments: Local families and regular diners in ${params.restaurant.serviceArea || 'Tamil Nadu'}.`;

  const topResults = (params.performanceRecords || [])
    .filter((p) => p.metricsAvailable && (Number(p.engagement || 0) > 0 || Number(p.reach || 0) > 0))
    .sort((a, b) => Number(b.engagement || 0) - Number(a.engagement || 0))
    .slice(0, 3)
    .map(
      (p) =>
        `- ${p.channel} (${p.menuItemName}): Reach ${p.reach ?? 0}, Engagement ${p.engagement ?? 0}, Angle: ${p.marketingAngle || 'Standard'}`
    );
  const campaignPerformanceSummary =
    topResults.length > 0
      ? `Verified Previous Campaign Results:\n${topResults.join('\n')}`
      : 'Verified Previous Campaign Results: No historical performance metrics yet; optimize for clarity and authentic Tamil hospitality.';

  const combinedContextText = [
    brandIdentity,
    '',
    'VERIFIED AVAILABLE MENU COMBINATION (DO NOT INVENT OTHER ITEMS OR PRICES):',
    verifiedMenuBlock,
    '',
    'LOCAL SEO OPPORTUNITIES & VERIFIED REVIEWS:',
    seo.summaryText,
    '',
    customerFeedbackSummary,
    crmAudienceSummary,
    campaignPerformanceSummary,
  ].join('\n');

  return {
    brandIdentity,
    verifiedMenuBlock,
    seoSignals: seo.signals,
    seoSummaryText: seo.summaryText,
    customerFeedbackSummary,
    crmAudienceSummary,
    campaignPerformanceSummary,
    combinedContextText,
  };
}

function buildAvoidanceContext(history: RtcfHistoryRecord[], limit = 12): string {
  const recent = [...history]
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, limit);
  if (recent.length === 0) {
    return 'No previous records in the last 30 days. Create an original, high-impact angle.';
  }
  return recent
    .map(
      (r, idx) =>
        `${idx + 1}. [${r.status.toUpperCase()}] Headline: "${r.headline}" | Hook: "${r.openingHook}" | Theme: "${r.campaignTheme}" | Image Concept: "${r.imageConcept}" | CTA: "${r.cta}"`
    )
    .join('\n');
}

function historyCollectionName(channelGroup: RtcfChannelGroup): string {
  return channelGroup === 'google' ? 'rtcfGoogleHistory' : 'rtcfMetaHistory';
}

function assertNoUnverifiedOffersOrDishes(params: {
  texts: string[];
  offerDetails: string;
  painPoints: CustomerPainPointRecord[];
}) {
  const check = validateCampaignAgainstPainPoints({
    textFields: params.texts,
    painPoints: params.painPoints,
    offerDetails: params.offerDetails,
  });
  if (!check.passed) {
    throw new AiProviderError({
      message: `RTCF content truthfulness check blocked draft: ${check.violations.join(' ')}`,
      code: 'INVALID_RESPONSE',
      statusCode: 422,
      provider: 'openrouter',
    });
  }
}

async function persistApprovalGatedContentAndAsset(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  channel: RtcfPublishChannel;
  menuItemNames: string[];
  offerDetails: string;
  audienceFocus?: string;
  headline: string;
  tamilCaption: string;
  englishCaption: string;
  hashtags: string[];
  cta: string;
  imagePrompt: string;
  imageConcept: string;
  imageDataUrl: string;
  imageModel: string;
  aspectRatio: SunburstAspectRatio;
  quality: SunburstQuality;
  outputFormat: SunburstOutputFormat;
  estimatedCostUsd: number | null;
  generationTimeMs: number;
  referenceImageCount?: number;
  existingCampaignId?: number | null;
  existingAssetId?: number | null;
  existingMediaUrl?: string | null;
}): Promise<{ campaignId: number; contentItemId: number; assetId: number; mediaUrl: string }> {
  const now = new Date().toISOString();
  const reuseAsset = Boolean(params.existingAssetId && params.existingMediaUrl);
  const mediaUrl = reuseAsset
    ? params.existingMediaUrl!
    : params.imageDataUrl.startsWith('data:image/')
      ? saveGeneratedMedia(params.imageDataUrl)
      : params.imageDataUrl;

  const campaignId = params.existingCampaignId || nextNumericId();
  const contentItemId = nextNumericId();
  const assetId = reuseAsset ? params.existingAssetId! : nextNumericId();
  const cleanHashtags = params.hashtags.slice(0, 15).map((h) => String(h).trim()).filter(Boolean);

  const combinedCaption = [
    params.tamilCaption.trim(),
    '',
    params.englishCaption.trim(),
    params.cta ? `\n${params.cta.trim()}` : '',
    cleanHashtags.length > 0 ? `\n${cleanHashtags.join(' ')}` : '',
  ]
    .filter((line, idx) => line !== '' || idx === 1)
    .join('\n')
    .trim();

  // Unified Campaign Document so generated image & caption share one Campaign ID in the approval queue
  if (!params.existingCampaignId) {
    const campaignDoc = {
      id: campaignId,
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      title: params.headline.slice(0, 190),
      objective: `RTCF ${params.channel} bilingual campaign (approval-gated)`.slice(0, 480),
      menuItem: params.menuItemNames.join(' + ').slice(0, 190),
      offerDetails: (params.offerDetails || 'No external discount — verified menu highlight').slice(0, 480),
      targetAudience: (params.audienceFocus || 'Local South Indian food lovers').slice(0, 290),
      language: 'bilingual',
      tone: 'Authentic Tamil Hospitality',
      platform: params.channel.slice(0, 55),
      campaignDate: now.slice(0, 10),
      status: 'planned' as const,
      createdAt: now,
    };
    await writeStudioDoc(
      params.restaurantId,
      params.ownerUid,
      'campaigns',
      campaignId,
      campaignDoc,
      params.idToken
    );
    if (params.idToken && params.idToken !== 'test-token') {
      await setDoc(
        `restaurants/${params.restaurantId}/campaigns/${campaignId}`,
        campaignDoc,
        params.idToken
      ).catch(() => null);
    }
  }

  // Strictly Firestore-rule-compliant ContentItem document (`isValidContentItem`)
  const contentDoc = {
    id: contentItemId,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    campaignId,
    title: params.headline.slice(0, 220),
    platform: params.channel.slice(0, 55),
    language: 'bilingual',
    caption: combinedCaption.slice(0, 4800),
    hashtags: cleanHashtags,
    cta: params.cta.slice(0, 480),
    imageConcept: params.imageConcept.slice(0, 1900),
    imagePrompt: params.imagePrompt.slice(0, 3900),
    selectedAssetId: assetId,
    version: 1,
    approvalStatus: 'pending_approval' as const,
    approvedVersion: null,
    approvedByUid: null,
    approvedByEmail: null,
    approvedAt: null,
    rejectionReason: null,
    destinationAccount: params.channel,
    publishIdempotencyKey: null,
    publishedPostUrl: null,
    publishResult: null,
    publishedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  await writeStudioDoc(
    params.restaurantId,
    params.ownerUid,
    'contentItems',
    contentItemId,
    contentDoc,
    params.idToken
  );

  if (!reuseAsset) {
    const isSunburst = params.imageModel.toLowerCase().includes('sunburst');
    // Strictly Firestore-rule-compliant Asset document (`isValidAsset`)
    const assetDoc = {
      id: assetId,
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      campaignId,
      contentItemId,
      type: 'image' as const,
      promptUsed: params.imagePrompt.slice(0, 3900),
      provider: `openrouter:${params.imageModel}`.slice(0, 95),
      dataUrl: mediaUrl,
      acceptanceStatus: 'pending' as const,
      modelFamily: isSunburst ? 'gpt_image_2_6_sunburst' : 'gpt_image_2_6_flare',
      modelDisplayName: isSunburst
        ? 'GPT Image 2.6 Sunburst (OpenRouter)'
        : `GPT Image 2.6 Flare (${params.imageModel})`.slice(0, 98),
      modelId: params.imageModel.slice(0, 118),
      selectionMode: 'manual',
      selectionReason: `RTCF ${params.channel} visual (${params.aspectRatio}, ${params.quality}, ${params.outputFormat})`.slice(0, 480),
      aspectRatio: params.aspectRatio,
      quality: params.quality,
      outputFormat: params.outputFormat,
      referenceImageCount: Math.max(0, Math.round(params.referenceImageCount || 0)),
      estimatedCostUsd: params.estimatedCostUsd,
      generationTimeMs: Math.max(0, Math.round(params.generationTimeMs)),
      generationStatus: 'completed',
      errorMessage: null,
      createdAt: now,
    };

    await writeStudioDoc(
      params.restaurantId,
      params.ownerUid,
      'assets',
      assetId,
      assetDoc,
      params.idToken
    );

    if (params.idToken && params.idToken !== 'test-token') {
      await setDoc(
        `restaurants/${params.restaurantId}/assets/${assetId}`,
        assetDoc,
        params.idToken
      ).catch(() => null);
    }
  }

  if (params.idToken && params.idToken !== 'test-token') {
    await setDoc(
      `restaurants/${params.restaurantId}/contentItems/${contentItemId}`,
      contentDoc,
      params.idToken
    ).catch(() => null);
  }

  return { campaignId, contentItemId, assetId, mediaUrl };
}

// ============================================================================
// C. GOOGLE BUSINESS PROFILE SEO — 9-STEP DAILY WORKFLOW
// ============================================================================

export async function runRtcfGoogleSeoDailyWorkflow(params: {
  restaurant: Restaurant;
  ownerUid: string;
  idToken?: string;
  menuItems: MenuItem[];
  availabilityOverrides?: Map<number, { isAvailable?: boolean; isSeasonal?: boolean }>;
  keywords: KeywordItem[];
  reviews: ReviewItem[];
  customerFeedbacks?: CustomerFeedbackRecord[];
  customerSegments?: Array<{ name?: string; description?: string; count?: number }>;
  performanceRecords?: CampaignPerformanceRecord[];
  painPoints?: CustomerPainPointRecord[];
  preferredMenuItemIds?: number[];
  offerDetails?: string;
  aspectRatio?: SunburstAspectRatio;
  usePremiumSunburst?: boolean;
  customFocusNote?: string;
  referenceImages?: string[];
  scheduledAt?: string | null;
  regeneratedFromId?: number | null;
  reuseSucceededAsset?: {
    campaignId: number | null;
    assetId: number;
    mediaUrl: string;
    imageModel: string;
    aspectRatio: SunburstAspectRatio;
    quality: SunburstQuality;
    outputFormat: SunburstOutputFormat;
  } | null;
}): Promise<{
  record: RtcfHistoryRecord;
  regeneratedAttempts: RtcfHistoryRecord[];
  steps: RtcfWorkflowStep[];
}> {
  const settings = await getRtcfSettings({
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
  });

  const existingGoogleHistory = await readStudioCollection<RtcfHistoryRecord>(
    params.restaurant.id,
    params.ownerUid,
    'rtcfGoogleHistory',
    params.idToken
  );

  const steps: RtcfWorkflowStep[] = [];

  // Step 1: Retrieve actual menu and availability
  const availableItems = params.menuItems.filter((item) =>
    isMenuItemAvailable(item, params.availabilityOverrides)
  );
  steps.push({
    step: 1,
    name: 'Retrieve actual menu & availability',
    status: 'completed',
    summary: `Verified ${availableItems.length} available dishes out of ${params.menuItems.length} total menu items.`,
  });

  // Step 2 & 3: Check last 14 days of Google menu history & select a fresh menu combination
  const menuSelection = selectFreshMenuCombination({
    menuItems: params.menuItems,
    availabilityOverrides: params.availabilityOverrides,
    channelHistory: existingGoogleHistory,
    rotationDays: settings.menuRotationDays,
    comboSize: availableItems.length >= 2 ? 2 : 1,
    preferredMenuItemIds: params.preferredMenuItemIds,
  });
  steps.push({
    step: 2,
    name: `Check last ${settings.menuRotationDays} days of Google menu history`,
    status: 'completed',
    summary: `${menuSelection.lockedMenuItemIds.length} dish(es) currently inside the ${settings.menuRotationDays}-day repeat prevention window.`,
  });
  steps.push({
    step: 3,
    name: 'Select fresh menu combination',
    status: menuSelection.usedFallbackBecauseAllLocked ? 'warning' : 'completed',
    summary: menuSelection.selectionSummary,
  });

  // Step 4: Research local SEO opportunities via unified Shared RTCF Context Builder
  const sharedContext = buildSharedRtcfContext({
    restaurant: params.restaurant,
    selectedMenu: menuSelection.selectedItems,
    keywords: params.keywords,
    reviews: params.reviews,
    customerFeedbacks: params.customerFeedbacks,
    customerSegments: params.customerSegments,
    performanceRecords: params.performanceRecords,
  });
  const seoResearch = {
    signals: sharedContext.seoSignals,
    summaryText: sharedContext.seoSummaryText,
  };
  steps.push({
    step: 4,
    name: 'Research local SEO opportunities',
    status: 'completed',
    summary: `Grounded ${seoResearch.signals.length} verified local search signals for ${
      params.restaurant.serviceArea || 'local area'
    }.`,
  });

  const offerDetails = String(params.offerDetails || '').trim();
  const painPoints = params.painPoints || [];
  const blockedClaims = painPoints
    .filter((p) => !p.resolved)
    .flatMap((p) => p.blockedClaims || [])
    .slice(0, 10);
  const aspectRatio: SunburstAspectRatio =
    params.aspectRatio || settings.defaultSocialAspectRatio || '4:5';
  const usePremiumSunburst = Boolean(
    params.usePremiumSunburst ?? settings.usePremiumSunburstByDefault
  );
  const imageModelToUse = usePremiumSunburst ? settings.premiumImageModel : settings.imageModel;

  const workingHistory = [...existingGoogleHistory];
  const regeneratedAttempts: RtcfHistoryRecord[] = [];
  const extraAvoidNotes: string[] = [];

  let finalCaptionData: {
    headline: string;
    openingHook: string;
    tamilCaption: string;
    englishCaption: string;
    cta: string;
    hashtags: string[];
    seoKeywords: string[];
    campaignTheme: string;
    imageConcept: string;
    imagePrompt: string;
    visualStyle: string;
  } | null = null;
  let finalEnvelope: RtcfPromptEnvelope | null = null;
  let finalAudit: RtcfSimilarityAudit | null = null;
  let finalTextModel = settings.textModel;
  let finalAttempt = 1;
  let accPromptTokens = 0;
  let accCompletionTokens = 0;
  let accTotalTokens = 0;
  let accTextCostUsd = 0;
  let hasTextCost = false;

  const maxAttempts = Math.max(1, settings.maxRegenerationAttempts || 3);

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    finalAttempt = attempt;
    const avoidanceList = [
      buildAvoidanceContext(workingHistory, 12),
      ...extraAvoidNotes,
    ]
      .filter(Boolean)
      .join('\n');

    const rtcfEnvelope: RtcfPromptEnvelope = {
      role:
        'You are the Paanagam Intelligence Specialist Google Business Profile Local SEO Copywriter & Tamil Nadu Culinary Brand Storyteller. You craft authentic, high-conversion daily GBP posts strictly grounded in verified restaurant menu items, verified local search keywords, and real guest sentiment.',
      task: `Create a fresh, non-repetitive daily Google Business Profile SEO post (attempt ${attempt}/${maxAttempts}) featuring ONLY the selected available menu combination: ${menuSelection.selectedItems
        .map((m) => `${m.name} (${m.price || 'verified menu price'})`)
        .join(' + ')}. Provide natural Tamil copy FIRST and clear English copy SECOND, plus a distinct photorealistic food image concept and prompt.`,
      context: [
        sharedContext.combinedContextText,
        '',
        `APPROVED OFFER DETAILS: ${offerDetails || 'NONE — strictly zero invented discounts or freebies'}`,
        `BLOCKED CLAIMS (NEVER USE): ${blockedClaims.join(', ') || 'None'}`,
        params.customFocusNote ? `OWNER FOCUS NOTE: ${params.customFocusNote}` : '',
        '',
        `30-DAY GOOGLE BUSINESS PROFILE HISTORY TO AVOID (MUST BE < ${settings.similarityThresholdPct}% SIMILAR & NEVER REUSE HEADLINES OR CAPTIONS):`,
        avoidanceList,
      ]
        .filter(Boolean)
        .join('\n'),
      format: [
        'Return STRICT valid JSON only (no markdown fences) with exact keys:',
        '- "headline": string (unique, concise local SEO headline, max 140 chars)',
        '- "openingHook": string (fresh opening hook line in Tamil or bilingual, max 180 chars)',
        '- "tamilCaption": string (REQUIRED FIRST — natural, warm Tamil script GBP caption naming exact dishes & local area)',
        '- "englishCaption": string (REQUIRED SECOND — crisp English GBP caption matching verified dishes & prices)',
        '- "cta": string (clear local dining / order / visit call-to-action)',
        '- "hashtags": string[] (4 to 8 local Tamil Nadu food hashtags)',
        '- "seoKeywords": string[] (4 to 8 local search keywords integrated naturally)',
        '- "campaignTheme": string (short distinct theme label)',
        '- "visualStyle": string (authentic food photography lighting & mood)',
        '- "imageConcept": string (distinct visual concept different from 30-day history)',
        `- "imagePrompt": string (photorealistic South Indian editorial food photography prompt for ${aspectRatio} PNG, zero text overlays, authentic plating)`,
        'VALIDATION RULES: Tamil caption MUST be authentic Tamil script and presented first; English second. Never invent menu items, prices, reviews, or offers.',
      ].join('\n'),
    };

    const aiRes = await generateRtcfStructuredOutput({
      restaurantId: params.restaurant.id,
      ownerUid: params.ownerUid,
      idToken: params.idToken,
      moduleId: 'visibility_seo',
      agentName: 'RTCF Google Business Profile SEO Specialist',
      promptId: 'rtcf_gbp_seo_caption',
      promptVersion: 'v1.0.0',
      model: settings.textModel,
      requireLiveAvailabilityCheck: settings.requireLiveModelAvailabilityCheck,
      rtcf: rtcfEnvelope,
      temperature: attempt > 1 ? Math.min(0.9, 0.65 + (attempt - 1) * 0.12) : 0.65,
      validate: (raw: any) => {
        const headline = String(raw?.headline || '').trim();
        const tamilCaption = String(raw?.tamilCaption || '').trim();
        const englishCaption = String(raw?.englishCaption || '').trim();
        if (!headline || !tamilCaption || !englishCaption) {
          throw new Error(
            'RTCF GBP SEO agent response must include headline, tamilCaption (first), and englishCaption (second).'
          );
        }
        const openingHook =
          String(raw?.openingHook || '').trim() ||
          tamilCaption.split(/[.!?\n]/)[0]?.trim() ||
          headline;
        const cta =
          String(raw?.cta || '').trim() ||
          `Visit ${params.restaurant.name} today to enjoy fresh ${menuSelection.selectedItems[0].name}.`;
        const hashtags = Array.isArray(raw?.hashtags)
          ? raw.hashtags
              .map((h: any) => String(h || '').trim())
              .filter(Boolean)
              .map((h: string) => (h.startsWith('#') ? h : `#${h.replace(/\s+/g, '')}`))
              .slice(0, 12)
          : [];
        const seoKeywords = Array.isArray(raw?.seoKeywords)
          ? raw.seoKeywords.map((k: any) => String(k || '').trim()).filter(Boolean).slice(0, 10)
          : seoResearch.signals.slice(0, 6);
        const campaignTheme =
          String(raw?.campaignTheme || '').trim() || `Daily Local SEO — ${menuSelection.selectedItems[0].name}`;
        const visualStyle =
          String(raw?.visualStyle || '').trim() || 'Warm sunlit South Indian heritage table';
        const imageConcept =
          String(raw?.imageConcept || '').trim() ||
          `Freshly plated ${menuSelection.selectedItems.map((m) => m.name).join(' and ')} at ${params.restaurant.name}`;
        const imagePrompt =
          String(raw?.imagePrompt || '').trim() ||
          `Editorial photorealistic South Indian food photography of ${menuSelection.selectedItems
            .map((m) => m.name)
            .join(' and ')} served on traditional tableware at ${
            params.restaurant.name
          }, natural warm morning light, shallow depth of field, authentic texture, zero text overlays, no watermarks`;

        assertNoUnverifiedOffersOrDishes({
          texts: [headline, openingHook, tamilCaption, englishCaption, cta],
          offerDetails,
          painPoints,
        });

        return {
          headline: headline.slice(0, 180),
          openingHook: openingHook.slice(0, 220),
          tamilCaption: tamilCaption.slice(0, 2000),
          englishCaption: englishCaption.slice(0, 2000),
          cta: cta.slice(0, 240),
          hashtags,
          seoKeywords,
          campaignTheme: campaignTheme.slice(0, 160),
          visualStyle: visualStyle.slice(0, 200),
          imageConcept: imageConcept.slice(0, 400),
          imagePrompt: imagePrompt.slice(0, 1800),
        };
      },
    });

    finalTextModel = aiRes.model || settings.textModel;
    finalEnvelope = aiRes.rtcfEnvelope;
    finalCaptionData = aiRes.response;
    const stepPromptTok = Number(aiRes.tokenUsage?.inputTokens || 0);
    const stepCompletionTok = Number(aiRes.tokenUsage?.outputTokens || 0);
    const stepTotalTok = Number(aiRes.tokenUsage?.totalTokens || stepPromptTok + stepCompletionTok);
    accPromptTokens += stepPromptTok;
    accCompletionTokens += stepCompletionTok;
    accTotalTokens += stepTotalTok;
    if (typeof aiRes.estimatedCostUsd === 'number') {
      accTextCostUsd += aiRes.estimatedCostUsd;
      hasTextCost = true;
    }

    const audit = auditRtcfAntiRepetition({
      channelGroup: 'google',
      history: workingHistory,
      historyWindowDays: settings.contentHistoryDays,
      thresholdPct: settings.similarityThresholdPct,
      candidate: {
        headline: aiRes.response.headline,
        openingHook: aiRes.response.openingHook,
        tamilCaption: aiRes.response.tamilCaption,
        englishCaption: aiRes.response.englishCaption,
        keywords: aiRes.response.seoKeywords,
        menuCombinationKey: menuSelection.menuCombinationKey,
        menuItemNames: menuSelection.selectedItems.map((m) => m.name),
        imageConcept: aiRes.response.imageConcept,
        campaignTheme: aiRes.response.campaignTheme,
        cta: aiRes.response.cta,
      },
    });
    finalAudit = audit;

    if (audit.passed) {
      break;
    }

    // Record the rejected/superseded regeneration attempt in immutable history (NEVER delete!)
    const attemptNow = new Date().toISOString();
    const attemptId = nextNumericId();
    const supersededRecord: RtcfHistoryRecord = {
      id: attemptId,
      restaurantId: params.restaurant.id,
      ownerUid: params.ownerUid,
      channelGroup: 'google',
      channel: 'Google Business',
      contentCategory: 'gbp_daily_seo',
      status: 'regenerated',
      campaignId: params.reuseSucceededAsset?.campaignId ?? null,
      contentItemId: null,
      assetId: null,
      briefId: null,
      menuItemIds: menuSelection.selectedItems.map((m) => m.id),
      menuCombinationKey: menuSelection.menuCombinationKey,
      menuItemNames: menuSelection.selectedItems.map((m) => m.name),
      headline: aiRes.response.headline,
      openingHook: aiRes.response.openingHook,
      tamilCaption: aiRes.response.tamilCaption,
      englishCaption: aiRes.response.englishCaption,
      reelsScript: null,
      tamilVoiceoverScript: null,
      cta: aiRes.response.cta,
      hashtags: aiRes.response.hashtags,
      keywords: aiRes.response.seoKeywords,
      imageConcept: aiRes.response.imageConcept,
      imagePrompt: aiRes.response.imagePrompt,
      campaignTheme: aiRes.response.campaignTheme,
      visualStyle: aiRes.response.visualStyle,
      imageUrl: null,
      aspectRatio,
      imageQuality: settings.imageQuality,
      imageOutputFormat: settings.imageOutputFormat,
      textProvider: 'openrouter',
      textModelUsed: finalTextModel,
      imageProvider: 'openrouter',
      imageModelUsed: imageModelToUse,
      usedPremiumSunburst: usePremiumSunburst,
      rtcfEnvelope: aiRes.rtcfEnvelope,
      imagePromptRtcfEnvelope: null,
      sharedBrief: null,
      workflowSteps: [...steps],
      similarityAudit: audit,
      attemptNumber: attempt,
      maxAttempts,
      regeneratedFromId: params.regeneratedFromId ?? null,
      seoSignals: seoResearch.signals,
      offerDetails,
      scheduledAt: params.scheduledAt ?? null,
      usage: {
        textModel: finalTextModel,
        imageModel: imageModelToUse,
        promptTokens: stepPromptTok,
        completionTokens: stepCompletionTok,
        totalTokens: stepTotalTok,
        imageGenerationsCount: 0,
        reusedExistingImage: false,
        textCostUsd: aiRes.estimatedCostUsd ?? null,
        imageCostUsd: null,
        totalCostUsd: aiRes.estimatedCostUsd ?? null,
        generationStatus: 'succeeded',
        failureReason: `Superseded by anti-repetition (${audit.maxSimilarityPct}% >= ${audit.thresholdPct}%)`,
        campaignId: params.reuseSucceededAsset?.campaignId ?? null,
      },
      version: 1,
      approvedVersion: null,
      approvedByEmail: null,
      approvedAt: null,
      rejectionReason: `Auto-regenerated: similarity ${audit.maxSimilarityPct}% >= ${audit.thresholdPct}% limit.`,
      publishedAt: null,
      publishedPostUrl: null,
      createdAt: attemptNow,
      updatedAt: attemptNow,
    };

    await writeStudioDoc(
      params.restaurant.id,
      params.ownerUid,
      'rtcfGoogleHistory',
      attemptId,
      supersededRecord,
      params.idToken
    );
    workingHistory.push(supersededRecord);
    regeneratedAttempts.push(supersededRecord);
    extraAvoidNotes.push(
      `REGENERATION REQUIREMENT (Attempt ${attempt + 1}): Previous draft was too similar (${audit.maxSimilarityPct}% >= ${audit.thresholdPct}%). Completely replace headline "${aiRes.response.headline}", opening hook "${aiRes.response.openingHook}", and image concept "${aiRes.response.imageConcept}".`
    );
  }

  if (!finalCaptionData || !finalEnvelope || !finalAudit) {
    throw new AiProviderError({
      message: 'RTCF GBP SEO caption generation failed to produce output.',
      code: 'INVALID_RESPONSE',
      provider: 'openrouter',
    });
  }

  if (!finalAudit.passed) {
    throw new AiProviderError({
      message: `Anti-repetition engine blocked GBP draft after ${maxAttempts} attempt(s): similarity ${finalAudit.maxSimilarityPct}% remained at or above ${finalAudit.thresholdPct}% (exact duplicate: ${finalAudit.exactDuplicateDetected}). All attempts were preserved in Google history.`,
      code: 'INVALID_RESPONSE',
      statusCode: 422,
      provider: 'openrouter',
      details: {
        similarityAudit: finalAudit,
        preservedAttemptIds: regeneratedAttempts.map((r) => r.id),
      },
    });
  }

  steps.push({
    step: 5,
    name: 'Generate RTCF caption using OpenRouter GPT',
    status: 'completed',
    summary: `Generated Tamil-first + English GBP caption via ${finalTextModel} in ${finalAttempt} attempt(s).`,
  });

  // Step 6: Generate matching food image OR reuse existing succeeded image (avoid duplicate image billing on retry)
  let imgDurationMs = 0;
  let reusedExistingImage = false;
  let imgRes: {
    dataUrl: string;
    model: string;
    aspectRatio: SunburstAspectRatio;
    quality: SunburstQuality;
    outputFormat: SunburstOutputFormat;
    estimatedCostUsd: number | null;
  };

  if (params.reuseSucceededAsset?.assetId && params.reuseSucceededAsset?.mediaUrl) {
    reusedExistingImage = true;
    imgRes = {
      dataUrl: params.reuseSucceededAsset.mediaUrl,
      model: params.reuseSucceededAsset.imageModel,
      aspectRatio: params.reuseSucceededAsset.aspectRatio,
      quality: params.reuseSucceededAsset.quality,
      outputFormat: params.reuseSucceededAsset.outputFormat,
      estimatedCostUsd: 0,
    };
    steps.push({
      step: 6,
      name: 'Verify & reuse already-succeeded food image',
      status: 'completed',
      summary: `Reused Asset #${params.reuseSucceededAsset.assetId} (${imgRes.model}) without duplicate image API charges.`,
    });
  } else {
    const imgStart = Date.now();
    const generatedImg = await generateRtcfImage({
      restaurantId: params.restaurant.id,
      ownerUid: params.ownerUid,
      idToken: params.idToken,
      prompt: finalCaptionData.imagePrompt,
      negativePrompt:
        'text overlays, watermarks, logos, distorted hands, artificial neon filters, plastic food',
      model: imageModelToUse,
      usePremiumSunburst,
      quality: settings.imageQuality,
      aspectRatio,
      outputFormat: settings.imageOutputFormat,
      referenceImages: params.referenceImages,
      requireLiveAvailabilityCheck: settings.requireLiveModelAvailabilityCheck,
    });
    imgDurationMs = Date.now() - imgStart;
    imgRes = {
      dataUrl: generatedImg.dataUrl,
      model: generatedImg.model,
      aspectRatio: generatedImg.aspectRatio,
      quality: generatedImg.quality,
      outputFormat: generatedImg.outputFormat,
      estimatedCostUsd: generatedImg.estimatedCostUsd,
    };
    steps.push({
      step: 6,
      name: 'Generate matching food image via OpenRouter GPT Image',
      status: 'completed',
      summary: `Generated ${imgRes.aspectRatio} ${imgRes.outputFormat.toUpperCase()} (${imgRes.quality}) via ${imgRes.model}.`,
    });
  }

  steps.push({
    step: 7,
    name: `Check semantic similarity against ${settings.contentHistoryDays}-day Google history`,
    status: 'completed',
    summary: `Passed anti-repetition audit (${finalAudit.maxSimilarityPct}% max similarity < ${finalAudit.thresholdPct}% limit; ${finalAudit.comparedRecordsCount} historical records checked).`,
  });

  // Step 8: Create approval-gated draft linked to unified campaign (campaigns + contentItems + assets + rtcfGoogleHistory)
  const persisted = await persistApprovalGatedContentAndAsset({
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    channel: 'Google Business',
    menuItemNames: menuSelection.selectedItems.map((m) => m.name),
    offerDetails,
    audienceFocus: `Local diners in ${params.restaurant.serviceArea || 'Tamil Nadu'}`,
    headline: finalCaptionData.headline,
    tamilCaption: finalCaptionData.tamilCaption,
    englishCaption: finalCaptionData.englishCaption,
    hashtags: finalCaptionData.hashtags,
    cta: finalCaptionData.cta,
    imagePrompt: finalCaptionData.imagePrompt,
    imageConcept: finalCaptionData.imageConcept,
    imageDataUrl: imgRes.dataUrl,
    imageModel: imgRes.model,
    aspectRatio: imgRes.aspectRatio,
    quality: imgRes.quality,
    outputFormat: imgRes.outputFormat,
    estimatedCostUsd: imgRes.estimatedCostUsd,
    generationTimeMs: imgDurationMs,
    referenceImageCount: params.referenceImages?.length || 0,
    existingCampaignId: params.reuseSucceededAsset?.campaignId ?? null,
    existingAssetId: reusedExistingImage ? params.reuseSucceededAsset?.assetId ?? null : null,
    existingMediaUrl: reusedExistingImage ? params.reuseSucceededAsset?.mediaUrl ?? null : null,
  });

  steps.push({
    step: 8,
    name: 'Create approval draft',
    status: 'completed',
    summary: `Saved Campaign #${persisted.campaignId}, Content Item #${persisted.contentItemId}, and Asset #${persisted.assetId} awaiting explicit owner approval.`,
  });

  steps.push({
    step: 9,
    name: 'Publish only after explicit owner approval',
    status: 'completed',
    summary: 'Publishing locked until Owner/Manager explicitly approves this exact draft version.',
  });

  const imageCostUsd = reusedExistingImage ? 0 : imgRes.estimatedCostUsd;
  const textCostUsd = hasTextCost ? Number(accTextCostUsd.toFixed(6)) : null;
  const totalCostUsd =
    textCostUsd !== null || imageCostUsd !== null
      ? Number(((textCostUsd || 0) + (imageCostUsd || 0)).toFixed(6))
      : null;

  const now = new Date().toISOString();
  const recordId = nextNumericId();
  const finalRecord: RtcfHistoryRecord = {
    id: recordId,
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    channelGroup: 'google',
    channel: 'Google Business',
    contentCategory: 'gbp_daily_seo',
    status: 'awaiting_approval',
    campaignId: persisted.campaignId,
    contentItemId: persisted.contentItemId,
    assetId: persisted.assetId,
    briefId: null,
    menuItemIds: menuSelection.selectedItems.map((m) => m.id),
    menuCombinationKey: menuSelection.menuCombinationKey,
    menuItemNames: menuSelection.selectedItems.map((m) => m.name),
    headline: finalCaptionData.headline,
    openingHook: finalCaptionData.openingHook,
    tamilCaption: finalCaptionData.tamilCaption,
    englishCaption: finalCaptionData.englishCaption,
    reelsScript: null,
    tamilVoiceoverScript: null,
    cta: finalCaptionData.cta,
    hashtags: finalCaptionData.hashtags,
    keywords: finalCaptionData.seoKeywords,
    imageConcept: finalCaptionData.imageConcept,
    imagePrompt: finalCaptionData.imagePrompt,
    campaignTheme: finalCaptionData.campaignTheme,
    visualStyle: finalCaptionData.visualStyle,
    imageUrl: persisted.mediaUrl,
    aspectRatio: imgRes.aspectRatio,
    imageQuality: imgRes.quality,
    imageOutputFormat: imgRes.outputFormat,
    textProvider: 'openrouter',
    textModelUsed: finalTextModel,
    imageProvider: 'openrouter',
    imageModelUsed: imgRes.model,
    usedPremiumSunburst: usePremiumSunburst,
    rtcfEnvelope: finalEnvelope,
    imagePromptRtcfEnvelope: null,
    sharedBrief: null,
    workflowSteps: steps,
    similarityAudit: finalAudit,
    attemptNumber: finalAttempt,
    maxAttempts,
    regeneratedFromId: params.regeneratedFromId ?? null,
    seoSignals: seoResearch.signals,
    offerDetails,
    scheduledAt: params.scheduledAt ?? null,
    usage: {
      textModel: finalTextModel,
      imageModel: imgRes.model,
      promptTokens: accPromptTokens,
      completionTokens: accCompletionTokens,
      totalTokens: accTotalTokens,
      imageGenerationsCount: reusedExistingImage ? 0 : 1,
      reusedExistingImage,
      textCostUsd,
      imageCostUsd,
      totalCostUsd,
      generationStatus: reusedExistingImage ? 'reused_existing_image' : 'succeeded',
      failureReason: null,
      campaignId: persisted.campaignId,
    },
    version: 1,
    approvedVersion: null,
    approvedByEmail: null,
    approvedAt: null,
    rejectionReason: null,
    publishedAt: null,
    publishedPostUrl: null,
    createdAt: now,
    updatedAt: now,
  };

  await writeStudioDoc(
    params.restaurant.id,
    params.ownerUid,
    'rtcfGoogleHistory',
    recordId,
    finalRecord,
    params.idToken
  );

  return { record: finalRecord, regeneratedAttempts, steps };
}

// ============================================================================
// D. META CONTENT GENERATION (INSTAGRAM & FACEBOOK — SHARED BRIEF + 2 INDEPENDENT GPT CALLS)
// ============================================================================

export async function runRtcfMetaContentEngine(params: {
  restaurant: Restaurant;
  ownerUid: string;
  idToken?: string;
  platform: 'Instagram' | 'Facebook';
  contentCategory: MetaContentCategory;
  menuItems: MenuItem[];
  availabilityOverrides?: Map<number, { isAvailable?: boolean; isSeasonal?: boolean }>;
  keywords?: KeywordItem[];
  reviews?: ReviewItem[];
  customerFeedbacks?: CustomerFeedbackRecord[];
  customerSegments?: Array<{ name?: string; description?: string; count?: number }>;
  performanceRecords?: CampaignPerformanceRecord[];
  painPoints?: CustomerPainPointRecord[];
  preferredMenuItemIds?: number[];
  offerDetails?: string;
  aspectRatio?: SunburstAspectRatio;
  usePremiumSunburst?: boolean;
  customFocusNote?: string;
  referenceImages?: string[];
  scheduledAt?: string | null;
  regeneratedFromId?: number | null;
  reuseSucceededAsset?: {
    campaignId: number | null;
    assetId: number;
    mediaUrl: string;
    imageModel: string;
    aspectRatio: SunburstAspectRatio;
    quality: SunburstQuality;
    outputFormat: SunburstOutputFormat;
    imageConcept?: string;
    imagePrompt?: string;
    visualStyle?: string;
  } | null;
}): Promise<{
  record: RtcfHistoryRecord;
  sharedBrief: RtcfCampaignBriefRecord;
  regeneratedAttempts: RtcfHistoryRecord[];
  steps: RtcfWorkflowStep[];
}> {
  const settings = await getRtcfSettings({
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
  });

  const existingMetaHistory = await readStudioCollection<RtcfHistoryRecord>(
    params.restaurant.id,
    params.ownerUid,
    'rtcfMetaHistory',
    params.idToken
  );

  const categoryDef =
    META_CONTENT_CATEGORIES.find((c) => c.id === params.contentCategory) ||
    META_CONTENT_CATEGORIES[0];

  const availableItems = params.menuItems.filter((item) =>
    isMenuItemAvailable(item, params.availabilityOverrides)
  );

  const comboSize: 1 | 2 =
    params.contentCategory === 'menu_combination' && availableItems.length >= 2
      ? 2
      : params.preferredMenuItemIds && params.preferredMenuItemIds.length > 1
        ? 2
        : 1;

  const menuSelection = selectFreshMenuCombination({
    menuItems: params.menuItems,
    availabilityOverrides: params.availabilityOverrides,
    channelHistory: existingMetaHistory,
    rotationDays: settings.menuRotationDays,
    comboSize,
    preferredMenuItemIds: params.preferredMenuItemIds,
  });

  const sharedContext = buildSharedRtcfContext({
    restaurant: params.restaurant,
    selectedMenu: menuSelection.selectedItems,
    keywords: params.keywords || [],
    reviews: params.reviews || [],
    customerFeedbacks: params.customerFeedbacks,
    customerSegments: params.customerSegments,
    performanceRecords: params.performanceRecords,
  });
  const seoResearch = {
    signals: sharedContext.seoSignals,
    summaryText: sharedContext.combinedContextText,
  };

  const offerDetails = String(params.offerDetails || '').trim();
  const painPoints = params.painPoints || [];
  const blockedClaims = painPoints
    .filter((p) => !p.resolved)
    .flatMap((p) => p.blockedClaims || [])
    .slice(0, 10);

  const aspectRatio: SunburstAspectRatio =
    params.aspectRatio || settings.defaultSocialAspectRatio || '4:5';
  const usePremiumSunburst = Boolean(
    params.usePremiumSunburst ?? settings.usePremiumSunburstByDefault
  );
  const imageModelToUse = usePremiumSunburst ? settings.premiumImageModel : settings.imageModel;

  const brandIdentity = sharedContext.brandIdentity;
  const avoidedAngles = existingMetaHistory
    .slice(-10)
    .map((h) => `${h.headline} (${h.campaignTheme})`)
    .filter(Boolean);

  // Build & persist the Shared Campaign Brief uniting independent Caption & Image Prompt GPT calls
  const briefId = nextNumericId();
  const briefCreatedAt = new Date().toISOString();
  const sharedBrief: RtcfCampaignBriefRecord = {
    id: briefId,
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    channelGroup: 'meta',
    channel: params.platform,
    contentCategory: categoryDef.id,
    brandIdentity,
    menuItems: menuSelection.selectedItems.map((m) => ({
      id: m.id,
      name: m.name,
      tamilName: m.tamilName || m.name,
      category: m.category || 'Signature',
      priceDisplay: m.price || 'Menu price',
    })),
    menuCombinationKey: menuSelection.menuCombinationKey,
    campaignTheme: `${categoryDef.label}: ${menuSelection.selectedItems.map((m) => m.name).join(' + ')}`,
    keyMessageAngle:
      params.customFocusNote?.trim() ||
      `${categoryDef.description} Highlight authentic Paanagam heritage, fresh preparation, and verified pricing.`,
    visualMood:
      'Authentic Paanagam South Indian editorial food photography, warm natural sunlight, brass/banana-leaf heritage craft, crisp culinary texture, zero text overlay',
    ctaDirection:
      params.platform === 'Instagram'
        ? 'Invite guests to save, share with family, and dine in or order fresh today.'
        : 'Invite local families and neighbourhood diners to visit today or message us.',
    audienceFocus: `Local diners in ${
      params.restaurant.serviceArea || 'Tamil Nadu'
    } seeking authentic South Indian hospitality`,
    offerDetails,
    blockedClaims,
    seoSignals: seoResearch.signals,
    avoidedAngles,
    createdAt: briefCreatedAt,
  };

  await writeStudioDoc(
    params.restaurant.id,
    params.ownerUid,
    'rtcfCampaignBriefs',
    briefId,
    sharedBrief,
    params.idToken
  );

  const steps: RtcfWorkflowStep[] = [
    {
      step: 1,
      name: 'Build shared Meta campaign brief',
      status: 'completed',
      summary: `Created Shared Brief #${briefId} for ${params.platform} (${categoryDef.label}) with verified menu: ${menuSelection.selectedItems
        .map((m) => m.name)
        .join(' + ')}.`,
    },
  ];

  const workingHistory = [...existingMetaHistory];
  const regeneratedAttempts: RtcfHistoryRecord[] = [];
  const extraAvoidNotes: string[] = [];
  const maxAttempts = Math.max(1, settings.maxRegenerationAttempts || 3);

  let finalCaptionRes: {
    headline: string;
    openingHook: string;
    tamilCaption: string;
    englishCaption: string;
    reelsScript: string | null;
    tamilVoiceoverScript: string | null;
    cta: string;
    hashtags: string[];
    keywords: string[];
    campaignTheme: string;
  } | null = null;
  let finalImagePromptRes: {
    imageConcept: string;
    visualStyle: string;
    imagePrompt: string;
  } | null = null;
  let finalCaptionEnvelope: RtcfPromptEnvelope | null = null;
  let finalImageEnvelope: RtcfPromptEnvelope | null = null;
  let finalAudit: RtcfSimilarityAudit | null = null;
  let finalTextModel = settings.textModel;
  let finalAttempt = 1;
  let accPromptTokens = 0;
  let accCompletionTokens = 0;
  let accTotalTokens = 0;
  let accTextCostUsd = 0;
  let hasTextCost = false;

  const sharedBriefSummary = JSON.stringify(
    {
      briefId: sharedBrief.id,
      platform: sharedBrief.channel,
      category: categoryDef.label,
      brandIdentity: sharedBrief.brandIdentity,
      verifiedMenuItems: sharedBrief.menuItems,
      keyMessageAngle: sharedBrief.keyMessageAngle,
      visualMood: sharedBrief.visualMood,
      ctaDirection: sharedBrief.ctaDirection,
      audienceFocus: sharedBrief.audienceFocus,
      approvedOfferDetails: sharedBrief.offerDetails || 'NONE — zero discounts',
      blockedClaims: sharedBrief.blockedClaims,
    },
    null,
    2
  );

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    finalAttempt = attempt;
    const avoidanceList = [buildAvoidanceContext(workingHistory, 12), ...extraAvoidNotes]
      .filter(Boolean)
      .join('\n');

    // INDEPENDENT GPT CALL 1: Caption & (if Reels/Voiceover) Tamil Voiceover Agent
    const isReelsOrVoiceover =
      categoryDef.includesReelsScript || categoryDef.includesTamilVoiceover;
    const captionEnvelope: RtcfPromptEnvelope = {
      role: isReelsOrVoiceover
        ? `You are the Paanagam Intelligence Specialist ${params.platform} Reels Director & Tamil Voiceover Scriptwriter for authentic South Indian hospitality brands.`
        : `You are the Paanagam Intelligence Specialist ${params.platform} Culinary Content Copywriter preserving Paanagam brand identity and Tamil-first storytelling.`,
      task: `Using ONLY the Shared Campaign Brief below, independently write the ${params.platform} ${categoryDef.label} text package (attempt ${attempt}/${maxAttempts}). Do NOT write an image prompt — a separate art-director agent creates the visual prompt independently from the same brief.`,
      context: [
        'SHARED CAMPAIGN BRIEF:',
        sharedBriefSummary,
        '',
        'VERIFIED LOCAL CONTEXT & REVIEWS:',
        seoResearch.summaryText,
        '',
        `30-DAY META CONTENT HISTORY TO AVOID (< ${settings.similarityThresholdPct}% SIMILARITY, ZERO IDENTICAL HEADLINES OR CAPTIONS):`,
        avoidanceList,
      ].join('\n'),
      format: [
        'Return STRICT valid JSON only with keys:',
        '- "headline": string (distinct, scroll-stopping headline, max 150 chars)',
        '- "openingHook": string (punchy first-line hook, max 180 chars)',
        '- "tamilCaption": string (REQUIRED FIRST — natural Tamil script social copy preserving Paanagam heritage)',
        '- "englishCaption": string (REQUIRED SECOND — authentic English social copy)',
        ...(isReelsOrVoiceover
          ? [
              '- "reelsScript": string (REQUIRED — 15–30s Reels scene beats with visual & pacing cues)',
              '- "tamilVoiceoverScript": string (REQUIRED — conversational Tamil script spoken narration with timing cues)',
            ]
          : [
              '- "reelsScript": string | null (optional short reel hook if helpful, else null)',
              '- "tamilVoiceoverScript": string | null (optional Tamil voiceover line, else null)',
            ]),
        '- "cta": string (platform-native call to action)',
        '- "hashtags": string[] (6 to 12 targeted local Tamil Nadu & food hashtags)',
        '- "keywords": string[] (4 to 8 topical keywords)',
        '- "campaignTheme": string (fresh distinct theme tag)',
        'RULES: Never invent menu items, prices, reviews, or offers. Do NOT include imagePrompt.',
      ].join('\n'),
    };

    const captionAiRes = await generateRtcfStructuredOutput({
      restaurantId: params.restaurant.id,
      ownerUid: params.ownerUid,
      idToken: params.idToken,
      moduleId: 'content_studio',
      agentName: isReelsOrVoiceover
        ? 'RTCF Meta Reels & Tamil Voiceover Agent'
        : 'RTCF Meta Bilingual Caption Agent',
      promptId: isReelsOrVoiceover ? 'rtcf_meta_reels_tamil_voiceover' : 'rtcf_meta_caption_agent',
      promptVersion: 'v1.0.0',
      model: settings.textModel,
      requireLiveAvailabilityCheck: settings.requireLiveModelAvailabilityCheck,
      rtcf: captionEnvelope,
      temperature: attempt > 1 ? Math.min(0.92, 0.7 + (attempt - 1) * 0.1) : 0.7,
      validate: (raw: any) => {
        const headline = String(raw?.headline || '').trim();
        const tamilCaption = String(raw?.tamilCaption || '').trim();
        const englishCaption = String(raw?.englishCaption || '').trim();
        if (!headline || !tamilCaption || !englishCaption) {
          throw new Error(
            'RTCF Meta Caption agent must return headline, tamilCaption (first), and englishCaption (second).'
          );
        }
        const reelsScript = raw?.reelsScript ? String(raw.reelsScript).trim().slice(0, 2200) : null;
        const tamilVoiceoverScript = raw?.tamilVoiceoverScript
          ? String(raw.tamilVoiceoverScript).trim().slice(0, 2200)
          : null;
        if (categoryDef.id === 'tamil_voiceover_script' && !tamilVoiceoverScript) {
          throw new Error('RTCF Tamil Voiceover category requires tamilVoiceoverScript.');
        }
        if (categoryDef.id === 'reels_caption_hook' && !reelsScript) {
          throw new Error('RTCF Reels Captions & Hooks category requires reelsScript.');
        }

        const openingHook =
          String(raw?.openingHook || '').trim() ||
          tamilCaption.split(/[.!?\n]/)[0]?.trim() ||
          headline;
        const cta = String(raw?.cta || '').trim() || sharedBrief.ctaDirection;
        const hashtags = Array.isArray(raw?.hashtags)
          ? raw.hashtags
              .map((h: any) => String(h || '').trim())
              .filter(Boolean)
              .map((h: string) => (h.startsWith('#') ? h : `#${h.replace(/\s+/g, '')}`))
              .slice(0, 15)
          : [];
        const keywords = Array.isArray(raw?.keywords)
          ? raw.keywords.map((k: any) => String(k || '').trim()).filter(Boolean).slice(0, 10)
          : seoResearch.signals.slice(0, 6);
        const campaignTheme = String(raw?.campaignTheme || '').trim() || sharedBrief.campaignTheme;

        assertNoUnverifiedOffersOrDishes({
          texts: [
            headline,
            openingHook,
            tamilCaption,
            englishCaption,
            cta,
            reelsScript || '',
            tamilVoiceoverScript || '',
          ],
          offerDetails,
          painPoints,
        });

        return {
          headline: headline.slice(0, 180),
          openingHook: openingHook.slice(0, 220),
          tamilCaption: tamilCaption.slice(0, 2200),
          englishCaption: englishCaption.slice(0, 2200),
          reelsScript,
          tamilVoiceoverScript,
          cta: cta.slice(0, 240),
          hashtags,
          keywords,
          campaignTheme: campaignTheme.slice(0, 160),
        };
      },
    });

    // INDEPENDENT GPT CALL 2: Dedicated Image Prompt Art Director using the SAME Shared Campaign Brief
    const imagePromptEnvelope: RtcfPromptEnvelope = {
      role: 'You are the Paanagam Intelligence Authentic South Indian Food Photography Art Director. You preserve Paanagam brand identity, real culinary texture, and traditional South Indian plating with zero text overlays.',
      task: `Independently design a fresh visual concept and high-detail ${aspectRatio} PNG food photography prompt for ${params.platform} (${categoryDef.label}) from the Shared Campaign Brief below (attempt ${attempt}/${maxAttempts}).`,
      context: [
        'SHARED CAMPAIGN BRIEF:',
        sharedBriefSummary,
        '',
        `TARGET IMAGE OUTPUT: ${aspectRatio} aspect ratio, ${settings.imageQuality} quality, ${settings.imageOutputFormat.toUpperCase()} format via ${imageModelToUse}.`,
        '',
        'PREVIOUS 30-DAY META IMAGE CONCEPTS TO AVOID REPEATING:',
        workingHistory
          .slice(-10)
          .map((h, i) => `${i + 1}. "${h.imageConcept}" (${h.visualStyle})`)
          .join('\n') || 'None yet.',
        ...extraAvoidNotes,
      ]
        .filter(Boolean)
        .join('\n'),
      format: [
        'Return STRICT valid JSON only with keys:',
        '- "imageConcept": string (fresh visual scene concept distinct from 30-day history, max 300 chars)',
        '- "visualStyle": string (lighting, lens, plating, colour palette, max 200 chars)',
        '- "imagePrompt": string (detailed photorealistic food photography prompt featuring ONLY the verified dishes from the brief, preserving Paanagam heritage aesthetics, zero text, zero watermarks, zero fabricated props)',
      ].join('\n'),
    };

    const imagePromptAiRes = await generateRtcfStructuredOutput({
      restaurantId: params.restaurant.id,
      ownerUid: params.ownerUid,
      idToken: params.idToken,
      moduleId: 'content_studio',
      agentName: 'RTCF Authentic Food Photography Art Director',
      promptId: 'rtcf_image_prompt_agent',
      promptVersion: 'v1.0.0',
      model: settings.textModel,
      requireLiveAvailabilityCheck: settings.requireLiveModelAvailabilityCheck,
      rtcf: imagePromptEnvelope,
      temperature: attempt > 1 ? Math.min(0.92, 0.72 + (attempt - 1) * 0.1) : 0.72,
      validate: (raw: any) => {
        const imageConcept = String(raw?.imageConcept || '').trim();
        const imagePrompt = String(raw?.imagePrompt || '').trim();
        if (!imageConcept || !imagePrompt) {
          throw new Error(
            'RTCF Image Prompt agent must return imageConcept and imagePrompt independently.'
          );
        }
        return {
          imageConcept: imageConcept.slice(0, 400),
          visualStyle:
            String(raw?.visualStyle || '').trim().slice(0, 200) || sharedBrief.visualMood.slice(0, 200),
          imagePrompt: imagePrompt.slice(0, 1800),
        };
      },
    });

    finalTextModel = captionAiRes.model || settings.textModel;
    finalCaptionEnvelope = captionAiRes.rtcfEnvelope;
    finalImageEnvelope = imagePromptAiRes.rtcfEnvelope;
    finalCaptionRes = captionAiRes.response;
    finalImagePromptRes = imagePromptAiRes.response;

    const stepPromptTok =
      Number(captionAiRes.tokenUsage?.inputTokens || 0) +
      Number(imagePromptAiRes.tokenUsage?.inputTokens || 0);
    const stepCompletionTok =
      Number(captionAiRes.tokenUsage?.outputTokens || 0) +
      Number(imagePromptAiRes.tokenUsage?.outputTokens || 0);
    const stepTotalTok =
      Number(captionAiRes.tokenUsage?.totalTokens || 0) +
        Number(imagePromptAiRes.tokenUsage?.totalTokens || 0) ||
      stepPromptTok + stepCompletionTok;
    accPromptTokens += stepPromptTok;
    accCompletionTokens += stepCompletionTok;
    accTotalTokens += stepTotalTok;
    const stepTextCost =
      (typeof captionAiRes.estimatedCostUsd === 'number'
        ? captionAiRes.estimatedCostUsd
        : 0) +
      (typeof imagePromptAiRes.estimatedCostUsd === 'number'
        ? imagePromptAiRes.estimatedCostUsd
        : 0);
    if (
      typeof captionAiRes.estimatedCostUsd === 'number' ||
      typeof imagePromptAiRes.estimatedCostUsd === 'number'
    ) {
      accTextCostUsd += stepTextCost;
      hasTextCost = true;
    }

    const audit = auditRtcfAntiRepetition({
      channelGroup: 'meta',
      history: workingHistory,
      historyWindowDays: settings.contentHistoryDays,
      thresholdPct: settings.similarityThresholdPct,
      candidate: {
        headline: captionAiRes.response.headline,
        openingHook: captionAiRes.response.openingHook,
        tamilCaption: captionAiRes.response.tamilCaption,
        englishCaption: captionAiRes.response.englishCaption,
        keywords: captionAiRes.response.keywords,
        menuCombinationKey: menuSelection.menuCombinationKey,
        menuItemNames: menuSelection.selectedItems.map((m) => m.name),
        imageConcept: imagePromptAiRes.response.imageConcept,
        campaignTheme: captionAiRes.response.campaignTheme,
        cta: captionAiRes.response.cta,
      },
    });
    finalAudit = audit;

    if (audit.passed) {
      break;
    }

    // Preserve superseded regeneration attempt in immutable Meta history (NEVER delete!)
    const attemptNow = new Date().toISOString();
    const attemptId = nextNumericId();
    const supersededRecord: RtcfHistoryRecord = {
      id: attemptId,
      restaurantId: params.restaurant.id,
      ownerUid: params.ownerUid,
      channelGroup: 'meta',
      channel: params.platform,
      contentCategory: categoryDef.id,
      status: 'regenerated',
      campaignId: params.reuseSucceededAsset?.campaignId ?? null,
      contentItemId: null,
      assetId: null,
      briefId,
      menuItemIds: menuSelection.selectedItems.map((m) => m.id),
      menuCombinationKey: menuSelection.menuCombinationKey,
      menuItemNames: menuSelection.selectedItems.map((m) => m.name),
      headline: captionAiRes.response.headline,
      openingHook: captionAiRes.response.openingHook,
      tamilCaption: captionAiRes.response.tamilCaption,
      englishCaption: captionAiRes.response.englishCaption,
      reelsScript: captionAiRes.response.reelsScript,
      tamilVoiceoverScript: captionAiRes.response.tamilVoiceoverScript,
      cta: captionAiRes.response.cta,
      hashtags: captionAiRes.response.hashtags,
      keywords: captionAiRes.response.keywords,
      imageConcept: imagePromptAiRes.response.imageConcept,
      imagePrompt: imagePromptAiRes.response.imagePrompt,
      campaignTheme: captionAiRes.response.campaignTheme,
      visualStyle: imagePromptAiRes.response.visualStyle,
      imageUrl: null,
      aspectRatio,
      imageQuality: settings.imageQuality,
      imageOutputFormat: settings.imageOutputFormat,
      textProvider: 'openrouter',
      textModelUsed: finalTextModel,
      imageProvider: 'openrouter',
      imageModelUsed: imageModelToUse,
      usedPremiumSunburst: usePremiumSunburst,
      rtcfEnvelope: captionAiRes.rtcfEnvelope,
      imagePromptRtcfEnvelope: imagePromptAiRes.rtcfEnvelope,
      sharedBrief,
      workflowSteps: [...steps],
      similarityAudit: audit,
      attemptNumber: attempt,
      maxAttempts,
      regeneratedFromId: params.regeneratedFromId ?? null,
      seoSignals: seoResearch.signals,
      offerDetails,
      scheduledAt: params.scheduledAt ?? null,
      usage: {
        textModel: finalTextModel,
        imageModel: imageModelToUse,
        promptTokens: stepPromptTok,
        completionTokens: stepCompletionTok,
        totalTokens: stepTotalTok,
        imageGenerationsCount: 0,
        reusedExistingImage: false,
        textCostUsd: hasTextCost ? Number(stepTextCost.toFixed(6)) : null,
        imageCostUsd: null,
        totalCostUsd: hasTextCost ? Number(stepTextCost.toFixed(6)) : null,
        generationStatus: 'succeeded',
        failureReason: `Superseded by anti-repetition (${audit.maxSimilarityPct}% >= ${audit.thresholdPct}%)`,
        campaignId: params.reuseSucceededAsset?.campaignId ?? null,
      },
      version: 1,
      approvedVersion: null,
      approvedByEmail: null,
      approvedAt: null,
      rejectionReason: `Auto-regenerated: similarity ${audit.maxSimilarityPct}% >= ${audit.thresholdPct}% limit.`,
      publishedAt: null,
      publishedPostUrl: null,
      createdAt: attemptNow,
      updatedAt: attemptNow,
    };

    await writeStudioDoc(
      params.restaurant.id,
      params.ownerUid,
      'rtcfMetaHistory',
      attemptId,
      supersededRecord,
      params.idToken
    );
    workingHistory.push(supersededRecord);
    regeneratedAttempts.push(supersededRecord);
    extraAvoidNotes.push(
      `REGENERATION REQUIREMENT (Attempt ${attempt + 1}): Previous Meta draft hit ${audit.maxSimilarityPct}% similarity (>= ${audit.thresholdPct}%). Generate a completely fresh headline, hook, caption, and image concept.`
    );
  }

  if (
    !finalCaptionRes ||
    !finalImagePromptRes ||
    !finalCaptionEnvelope ||
    !finalImageEnvelope ||
    !finalAudit
  ) {
    throw new AiProviderError({
      message: 'RTCF Meta content engine failed to produce caption and image prompt.',
      code: 'INVALID_RESPONSE',
      provider: 'openrouter',
    });
  }

  if (!finalAudit.passed) {
    throw new AiProviderError({
      message: `Anti-repetition engine blocked Meta draft after ${maxAttempts} attempt(s): similarity ${finalAudit.maxSimilarityPct}% remained at or above ${finalAudit.thresholdPct}% (exact duplicate: ${finalAudit.exactDuplicateDetected}). All attempts were preserved in Meta history.`,
      code: 'INVALID_RESPONSE',
      statusCode: 422,
      provider: 'openrouter',
      details: {
        similarityAudit: finalAudit,
        preservedAttemptIds: regeneratedAttempts.map((r) => r.id),
      },
    });
  }

  steps.push({
    step: 2,
    name: 'Independent GPT Caption Agent (RTCF)',
    status: 'completed',
    summary: `Generated ${params.platform} ${categoryDef.label} Tamil-first caption via ${finalTextModel} in ${finalAttempt} attempt(s).`,
  });
  steps.push({
    step: 3,
    name: 'Independent GPT Image Prompt Agent (RTCF)',
    status: 'completed',
    summary: `Independently authored authentic food photography prompt from Shared Brief #${briefId}.`,
  });

  // Generate matching image via OpenRouter GPT Image OR reuse existing succeeded image on retry
  let imgDurationMs = 0;
  let reusedExistingImage = false;
  let imgRes: {
    dataUrl: string;
    model: string;
    aspectRatio: SunburstAspectRatio;
    quality: SunburstQuality;
    outputFormat: SunburstOutputFormat;
    estimatedCostUsd: number | null;
  };

  if (params.reuseSucceededAsset?.assetId && params.reuseSucceededAsset?.mediaUrl) {
    reusedExistingImage = true;
    imgRes = {
      dataUrl: params.reuseSucceededAsset.mediaUrl,
      model: params.reuseSucceededAsset.imageModel,
      aspectRatio: params.reuseSucceededAsset.aspectRatio,
      quality: params.reuseSucceededAsset.quality,
      outputFormat: params.reuseSucceededAsset.outputFormat,
      estimatedCostUsd: 0,
    };
    steps.push({
      step: 4,
      name: 'Verify & reuse already-succeeded social visual',
      status: 'completed',
      summary: `Reused Asset #${params.reuseSucceededAsset.assetId} (${imgRes.model}) without duplicate image API charges.`,
    });
  } else {
    const imgStart = Date.now();
    const generatedImg = await generateRtcfImage({
      restaurantId: params.restaurant.id,
      ownerUid: params.ownerUid,
      idToken: params.idToken,
      prompt: finalImagePromptRes.imagePrompt,
      negativePrompt:
        'text overlays, watermarks, fake discounts, logos, distorted utensils, artificial stock look',
      model: imageModelToUse,
      usePremiumSunburst,
      quality: settings.imageQuality,
      aspectRatio,
      outputFormat: settings.imageOutputFormat,
      referenceImages: params.referenceImages,
      requireLiveAvailabilityCheck: settings.requireLiveModelAvailabilityCheck,
    });
    imgDurationMs = Date.now() - imgStart;
    imgRes = {
      dataUrl: generatedImg.dataUrl,
      model: generatedImg.model,
      aspectRatio: generatedImg.aspectRatio,
      quality: generatedImg.quality,
      outputFormat: generatedImg.outputFormat,
      estimatedCostUsd: generatedImg.estimatedCostUsd,
    };
    steps.push({
      step: 4,
      name: 'Generate social visual via OpenRouter GPT Image',
      status: 'completed',
      summary: `Rendered ${imgRes.aspectRatio} ${imgRes.outputFormat.toUpperCase()} (${imgRes.quality}) via ${imgRes.model}.`,
    });
  }

  steps.push({
    step: 5,
    name: `Check semantic similarity against ${settings.contentHistoryDays}-day Meta history`,
    status: 'completed',
    summary: `Passed anti-repetition audit (${finalAudit.maxSimilarityPct}% max similarity < ${finalAudit.thresholdPct}% limit).`,
  });

  const persisted = await persistApprovalGatedContentAndAsset({
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    channel: params.platform,
    menuItemNames: menuSelection.selectedItems.map((m) => m.name),
    offerDetails,
    audienceFocus: sharedBrief.audienceFocus,
    headline: finalCaptionRes.headline,
    tamilCaption: finalCaptionRes.tamilCaption,
    englishCaption: finalCaptionRes.englishCaption,
    hashtags: finalCaptionRes.hashtags,
    cta: finalCaptionRes.cta,
    imagePrompt: finalImagePromptRes.imagePrompt,
    imageConcept: finalImagePromptRes.imageConcept,
    imageDataUrl: imgRes.dataUrl,
    imageModel: imgRes.model,
    aspectRatio: imgRes.aspectRatio,
    quality: imgRes.quality,
    outputFormat: imgRes.outputFormat,
    estimatedCostUsd: imgRes.estimatedCostUsd,
    generationTimeMs: imgDurationMs,
    referenceImageCount: params.referenceImages?.length || 0,
    existingCampaignId: params.reuseSucceededAsset?.campaignId ?? null,
    existingAssetId: reusedExistingImage ? params.reuseSucceededAsset?.assetId ?? null : null,
    existingMediaUrl: reusedExistingImage ? params.reuseSucceededAsset?.mediaUrl ?? null : null,
  });

  steps.push({
    step: 6,
    name: 'Create approval-gated Meta draft',
    status: 'completed',
    summary: `Saved Campaign #${persisted.campaignId}, Content Item #${persisted.contentItemId}, and Asset #${persisted.assetId} awaiting explicit owner approval.`,
  });

  const imageCostUsd = reusedExistingImage ? 0 : imgRes.estimatedCostUsd;
  const textCostUsd = hasTextCost ? Number(accTextCostUsd.toFixed(6)) : null;
  const totalCostUsd =
    textCostUsd !== null || imageCostUsd !== null
      ? Number(((textCostUsd || 0) + (imageCostUsd || 0)).toFixed(6))
      : null;

  const now = new Date().toISOString();
  const recordId = nextNumericId();
  const finalRecord: RtcfHistoryRecord = {
    id: recordId,
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    channelGroup: 'meta',
    channel: params.platform,
    contentCategory: categoryDef.id,
    status: 'awaiting_approval',
    campaignId: persisted.campaignId,
    contentItemId: persisted.contentItemId,
    assetId: persisted.assetId,
    briefId,
    menuItemIds: menuSelection.selectedItems.map((m) => m.id),
    menuCombinationKey: menuSelection.menuCombinationKey,
    menuItemNames: menuSelection.selectedItems.map((m) => m.name),
    headline: finalCaptionRes.headline,
    openingHook: finalCaptionRes.openingHook,
    tamilCaption: finalCaptionRes.tamilCaption,
    englishCaption: finalCaptionRes.englishCaption,
    reelsScript: finalCaptionRes.reelsScript,
    tamilVoiceoverScript: finalCaptionRes.tamilVoiceoverScript,
    cta: finalCaptionRes.cta,
    hashtags: finalCaptionRes.hashtags,
    keywords: finalCaptionRes.keywords,
    imageConcept: finalImagePromptRes.imageConcept,
    imagePrompt: finalImagePromptRes.imagePrompt,
    campaignTheme: finalCaptionRes.campaignTheme,
    visualStyle: finalImagePromptRes.visualStyle,
    imageUrl: persisted.mediaUrl,
    aspectRatio: imgRes.aspectRatio,
    imageQuality: imgRes.quality,
    imageOutputFormat: imgRes.outputFormat,
    textProvider: 'openrouter',
    textModelUsed: finalTextModel,
    imageProvider: 'openrouter',
    imageModelUsed: imgRes.model,
    usedPremiumSunburst: usePremiumSunburst,
    rtcfEnvelope: finalCaptionEnvelope,
    imagePromptRtcfEnvelope: finalImageEnvelope,
    sharedBrief,
    workflowSteps: steps,
    similarityAudit: finalAudit,
    attemptNumber: finalAttempt,
    maxAttempts,
    regeneratedFromId: params.regeneratedFromId ?? null,
    seoSignals: seoResearch.signals,
    offerDetails,
    scheduledAt: params.scheduledAt ?? null,
    usage: {
      textModel: finalTextModel,
      imageModel: imgRes.model,
      promptTokens: accPromptTokens,
      completionTokens: accCompletionTokens,
      totalTokens: accTotalTokens,
      imageGenerationsCount: reusedExistingImage ? 0 : 1,
      reusedExistingImage,
      textCostUsd,
      imageCostUsd,
      totalCostUsd,
      generationStatus: reusedExistingImage ? 'reused_existing_image' : 'succeeded',
      failureReason: null,
      campaignId: persisted.campaignId,
    },
    version: 1,
    approvedVersion: null,
    approvedByEmail: null,
    approvedAt: null,
    rejectionReason: null,
    publishedAt: null,
    publishedPostUrl: null,
    createdAt: now,
    updatedAt: now,
  };

  await writeStudioDoc(
    params.restaurant.id,
    params.ownerUid,
    'rtcfMetaHistory',
    recordId,
    finalRecord,
    params.idToken
  );

  return { record: finalRecord, sharedBrief, regeneratedAttempts, steps };
}

// ============================================================================
// Approval, Edit, Regenerate Caption (Reusing Image), Regenerate/Edit Image & Usage Summary
// ============================================================================

export async function editRtcfDraft(params: {
  restaurantId: number;
  ownerUid: string;
  actorRole: string;
  idToken?: string;
  channelGroup: RtcfChannelGroup;
  historyId: number;
  patch: {
    headline?: string;
    openingHook?: string;
    tamilCaption?: string;
    englishCaption?: string;
    cta?: string;
    hashtags?: string[];
    keywords?: string[];
    reelsScript?: string | null;
    tamilVoiceoverScript?: string | null;
    scheduledAt?: string | null;
  };
  painPoints?: CustomerPainPointRecord[];
}): Promise<RtcfHistoryRecord> {
  if (!['owner', 'manager'].includes(String(params.actorRole || '').toLowerCase())) {
    const err: any = new Error('Owner or Manager role is required to edit RTCF drafts.');
    err.status = 403;
    throw err;
  }

  const col = historyCollectionName(params.channelGroup);
  const existing = await readStudioDoc<RtcfHistoryRecord>(
    params.restaurantId,
    params.ownerUid,
    col,
    params.historyId,
    params.idToken
  );
  if (!existing) {
    const err: any = new Error(`RTCF ${params.channelGroup} draft #${params.historyId} not found.`);
    err.status = 404;
    throw err;
  }
  if (existing.status === 'published') {
    const err: any = new Error('Published RTCF drafts are immutable and cannot be edited.');
    err.status = 409;
    throw err;
  }

  const nextHeadline =
    typeof params.patch.headline === 'string' && params.patch.headline.trim()
      ? params.patch.headline.trim().slice(0, 180)
      : existing.headline;
  const nextOpeningHook =
    typeof params.patch.openingHook === 'string' && params.patch.openingHook.trim()
      ? params.patch.openingHook.trim().slice(0, 220)
      : existing.openingHook;
  const nextTamil =
    typeof params.patch.tamilCaption === 'string' && params.patch.tamilCaption.trim()
      ? params.patch.tamilCaption.trim().slice(0, 2200)
      : existing.tamilCaption;
  const nextEnglish =
    typeof params.patch.englishCaption === 'string' && params.patch.englishCaption.trim()
      ? params.patch.englishCaption.trim().slice(0, 2200)
      : existing.englishCaption;
  const nextCta =
    typeof params.patch.cta === 'string' && params.patch.cta.trim()
      ? params.patch.cta.trim().slice(0, 240)
      : existing.cta;
  const nextHashtags = Array.isArray(params.patch.hashtags)
    ? params.patch.hashtags
        .map((h) => String(h || '').trim())
        .filter(Boolean)
        .map((h) => (h.startsWith('#') ? h : `#${h.replace(/\s+/g, '')}`))
        .slice(0, 15)
    : existing.hashtags;
  const nextKeywords = Array.isArray(params.patch.keywords)
    ? params.patch.keywords.map((k) => String(k || '').trim()).filter(Boolean).slice(0, 12)
    : existing.keywords;
  const nextReels =
    params.patch.reelsScript !== undefined
      ? params.patch.reelsScript
        ? String(params.patch.reelsScript).trim().slice(0, 2200)
        : null
      : existing.reelsScript;
  const nextVoiceover =
    params.patch.tamilVoiceoverScript !== undefined
      ? params.patch.tamilVoiceoverScript
        ? String(params.patch.tamilVoiceoverScript).trim().slice(0, 2200)
        : null
      : existing.tamilVoiceoverScript;
  const nextScheduledAt =
    params.patch.scheduledAt !== undefined ? params.patch.scheduledAt || null : existing.scheduledAt ?? null;

  assertNoUnverifiedOffersOrDishes({
    texts: [nextHeadline, nextOpeningHook, nextTamil, nextEnglish, nextCta, nextReels || '', nextVoiceover || ''],
    offerDetails: existing.offerDetails || '',
    painPoints: params.painPoints || [],
  });

  const now = new Date().toISOString();
  const nextVersion = (existing.version || 1) + 1;
  // Any edit invalidates prior approval and requires fresh explicit owner approval
  const updated: RtcfHistoryRecord = {
    ...existing,
    headline: nextHeadline,
    openingHook: nextOpeningHook,
    tamilCaption: nextTamil,
    englishCaption: nextEnglish,
    cta: nextCta,
    hashtags: nextHashtags,
    keywords: nextKeywords,
    reelsScript: nextReels,
    tamilVoiceoverScript: nextVoiceover,
    scheduledAt: nextScheduledAt,
    version: nextVersion,
    status: 'awaiting_approval',
    approvedVersion: null,
    approvedByEmail: null,
    approvedAt: null,
    rejectionReason: null,
    updatedAt: now,
  };

  await writeStudioDoc(params.restaurantId, params.ownerUid, col, updated.id, updated, params.idToken);

  if (existing.contentItemId) {
    const combinedCaption = [
      nextTamil,
      '',
      nextEnglish,
      nextCta ? `\n${nextCta}` : '',
      nextHashtags.length > 0 ? `\n${nextHashtags.join(' ')}` : '',
    ]
      .filter((line, idx) => line !== '' || idx === 1)
      .join('\n')
      .trim();

    const contentItem = await readStudioDoc<Record<string, any>>(
      params.restaurantId,
      params.ownerUid,
      'contentItems',
      existing.contentItemId,
      params.idToken
    );
    if (contentItem) {
      const nextContent = {
        ...contentItem,
        title: nextHeadline.slice(0, 220),
        caption: combinedCaption.slice(0, 4800),
        hashtags: nextHashtags,
        cta: nextCta.slice(0, 480),
        version: nextVersion,
        approvalStatus: 'pending_approval',
        approvedVersion: null,
        approvedByUid: null,
        approvedByEmail: null,
        approvedAt: null,
        rejectionReason: null,
        updatedAt: now,
      };
      await writeStudioDoc(
        params.restaurantId,
        params.ownerUid,
        'contentItems',
        existing.contentItemId,
        nextContent,
        params.idToken
      );
      if (params.idToken && params.idToken !== 'test-token') {
        await patchDoc(
          `restaurants/${params.restaurantId}/contentItems/${existing.contentItemId}`,
          {
            title: nextContent.title,
            caption: nextContent.caption,
            hashtags: nextContent.hashtags,
            cta: nextContent.cta,
            version: nextVersion,
            approvalStatus: 'pending_approval',
            approvedVersion: null,
            approvedByUid: null,
            approvedByEmail: null,
            approvedAt: null,
            rejectionReason: null,
            updatedAt: now,
          },
          params.idToken
        ).catch(() => null);
      }
    }
  }

  return updated;
}

export async function regenerateRtcfCaption(params: {
  restaurant: Restaurant;
  ownerUid: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  idToken?: string;
  channelGroup: RtcfChannelGroup;
  historyId: number;
  menuItems: MenuItem[];
  availabilityOverrides?: Map<number, { isAvailable?: boolean; isSeasonal?: boolean }>;
  keywords: KeywordItem[];
  reviews: ReviewItem[];
  customerFeedbacks?: CustomerFeedbackRecord[];
  customerSegments?: Array<{ name?: string; description?: string; count?: number }>;
  performanceRecords?: CampaignPerformanceRecord[];
  painPoints?: CustomerPainPointRecord[];
  customFocusNote?: string;
}): Promise<{
  record: RtcfHistoryRecord;
  reusedExistingImage: boolean;
  steps: RtcfWorkflowStep[];
}> {
  const col = historyCollectionName(params.channelGroup);
  const existing = await readStudioDoc<RtcfHistoryRecord>(
    params.restaurant.id,
    params.ownerUid,
    col,
    params.historyId,
    params.idToken
  );
  if (!existing) {
    const err: any = new Error(`RTCF ${params.channelGroup} draft #${params.historyId} not found.`);
    err.status = 404;
    throw err;
  }

  // Preserve previous record in history without deleting it
  if (existing.status === 'awaiting_approval') {
    await writeStudioDoc(
      params.restaurant.id,
      params.ownerUid,
      col,
      existing.id,
      {
        ...existing,
        status: 'regenerated',
        rejectionReason: 'Superseded by owner Caption Regeneration (image preserved).',
        updatedAt: new Date().toISOString(),
      },
      params.idToken
    );
  }

  // Check whether previous image generation succeeded — DO NOT regenerate image if it already succeeded
  const reuseSucceededAsset =
    existing.assetId && existing.imageUrl
      ? {
          campaignId: existing.campaignId ?? null,
          assetId: existing.assetId,
          mediaUrl: existing.imageUrl,
          imageModel: existing.imageModelUsed,
          aspectRatio: existing.aspectRatio,
          quality: existing.imageQuality,
          outputFormat: existing.imageOutputFormat,
          imageConcept: existing.imageConcept,
          imagePrompt: existing.imagePrompt,
          visualStyle: existing.visualStyle,
        }
      : null;

  if (params.channelGroup === 'google') {
    const out = await runRtcfGoogleSeoDailyWorkflow({
      restaurant: params.restaurant,
      ownerUid: params.ownerUid,
      idToken: params.idToken,
      menuItems: params.menuItems,
      availabilityOverrides: params.availabilityOverrides,
      keywords: params.keywords,
      reviews: params.reviews,
      customerFeedbacks: params.customerFeedbacks,
      customerSegments: params.customerSegments,
      performanceRecords: params.performanceRecords,
      painPoints: params.painPoints,
      preferredMenuItemIds: existing.menuItemIds,
      offerDetails: existing.offerDetails,
      aspectRatio: existing.aspectRatio,
      usePremiumSunburst: existing.usedPremiumSunburst,
      customFocusNote: params.customFocusNote,
      scheduledAt: existing.scheduledAt ?? null,
      regeneratedFromId: existing.id,
      reuseSucceededAsset,
    });
    return {
      record: out.record,
      reusedExistingImage: Boolean(reuseSucceededAsset),
      steps: out.steps,
    };
  }

  const out = await runRtcfMetaContentEngine({
    restaurant: params.restaurant,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    platform: existing.channel === 'Facebook' ? 'Facebook' : 'Instagram',
    contentCategory: (existing.contentCategory || 'daily_campaign') as MetaContentCategory,
    menuItems: params.menuItems,
    availabilityOverrides: params.availabilityOverrides,
    keywords: params.keywords,
    reviews: params.reviews,
    customerFeedbacks: params.customerFeedbacks,
    customerSegments: params.customerSegments,
    performanceRecords: params.performanceRecords,
    painPoints: params.painPoints,
    preferredMenuItemIds: existing.menuItemIds,
    offerDetails: existing.offerDetails,
    aspectRatio: existing.aspectRatio,
    usePremiumSunburst: existing.usedPremiumSunburst,
    customFocusNote: params.customFocusNote,
    scheduledAt: existing.scheduledAt ?? null,
    regeneratedFromId: existing.id,
    reuseSucceededAsset,
  });
  return {
    record: out.record,
    reusedExistingImage: Boolean(reuseSucceededAsset),
    steps: out.steps,
  };
}

export async function regenerateRtcfImage(params: {
  restaurantId: number;
  ownerUid: string;
  actorRole: string;
  idToken?: string;
  channelGroup: RtcfChannelGroup;
  historyId: number;
  customImagePrompt?: string;
  usePremiumSunburst?: boolean;
  aspectRatio?: SunburstAspectRatio;
  useCurrentImageAsReference?: boolean;
  referenceImages?: string[];
}): Promise<{ record: RtcfHistoryRecord; assetId: number; mediaUrl: string }> {
  if (!['owner', 'manager'].includes(String(params.actorRole || '').toLowerCase())) {
    const err: any = new Error('Owner or Manager role is required to regenerate RTCF images.');
    err.status = 403;
    throw err;
  }

  const settings = await getRtcfSettings(params);
  const col = historyCollectionName(params.channelGroup);
  const existing = await readStudioDoc<RtcfHistoryRecord>(
    params.restaurantId,
    params.ownerUid,
    col,
    params.historyId,
    params.idToken
  );
  if (!existing) {
    const err: any = new Error(`RTCF ${params.channelGroup} draft #${params.historyId} not found.`);
    err.status = 404;
    throw err;
  }
  if (existing.status === 'published') {
    const err: any = new Error('Published RTCF drafts cannot have their image replaced.');
    err.status = 409;
    throw err;
  }

  const usePremiumSunburst = Boolean(params.usePremiumSunburst ?? existing.usedPremiumSunburst);
  const imageModel = usePremiumSunburst ? settings.premiumImageModel : settings.imageModel;
  const aspectRatio: SunburstAspectRatio =
    params.aspectRatio || existing.aspectRatio || settings.defaultSocialAspectRatio || '4:5';
  const prompt = (params.customImagePrompt || existing.imagePrompt || '').trim();
  const refs: string[] = Array.isArray(params.referenceImages)
    ? params.referenceImages.map((s) => String(s || '').trim()).filter(Boolean)
    : [];
  if (params.useCurrentImageAsReference && existing.imageUrl) {
    refs.unshift(existing.imageUrl);
  }

  const imgStart = Date.now();
  const imgRes = await generateRtcfImage({
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    prompt,
    negativePrompt:
      'text overlays, watermarks, fake discounts, logos, distorted hands, artificial neon filters',
    model: imageModel,
    usePremiumSunburst,
    quality: settings.imageQuality,
    aspectRatio,
    outputFormat: settings.imageOutputFormat,
    referenceImages: refs.length > 0 ? refs : undefined,
    requireLiveAvailabilityCheck: settings.requireLiveModelAvailabilityCheck,
  });
  const imgDurationMs = Date.now() - imgStart;

  const now = new Date().toISOString();
  const mediaUrl = imgRes.dataUrl.startsWith('data:image/')
    ? saveGeneratedMedia(imgRes.dataUrl)
    : imgRes.dataUrl;
  const newAssetId = nextNumericId();
  const isSunburst = imgRes.model.toLowerCase().includes('sunburst');

  const assetDoc = {
    id: newAssetId,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    campaignId: existing.campaignId ?? null,
    contentItemId: existing.contentItemId ?? null,
    type: 'image' as const,
    promptUsed: prompt.slice(0, 3900),
    provider: `openrouter:${imgRes.model}`.slice(0, 95),
    dataUrl: mediaUrl,
    acceptanceStatus: 'pending' as const,
    modelFamily: isSunburst ? 'gpt_image_2_6_sunburst' : 'gpt_image_2_6_flare',
    modelDisplayName: isSunburst
      ? 'GPT Image 2.6 Sunburst (OpenRouter)'
      : `GPT Image 2.6 Flare (${imgRes.model})`.slice(0, 98),
    modelId: imgRes.model.slice(0, 118),
    selectionMode: refs.length > 0 ? 'reference_edit' : 'regenerate',
    selectionReason: `RTCF ${existing.channel} ${refs.length > 0 ? 'reference-edited' : 'regenerated'} visual (${imgRes.aspectRatio}, ${imgRes.quality}, ${imgRes.outputFormat})`.slice(0, 480),
    aspectRatio: imgRes.aspectRatio,
    quality: imgRes.quality,
    outputFormat: imgRes.outputFormat,
    referenceImageCount: refs.length,
    estimatedCostUsd: imgRes.estimatedCostUsd,
    generationTimeMs: Math.max(0, Math.round(imgDurationMs)),
    generationStatus: 'completed',
    errorMessage: null,
    createdAt: now,
  };

  await writeStudioDoc(params.restaurantId, params.ownerUid, 'assets', newAssetId, assetDoc, params.idToken);
  if (params.idToken && params.idToken !== 'test-token') {
    await setDoc(`restaurants/${params.restaurantId}/assets/${newAssetId}`, assetDoc, params.idToken).catch(
      () => null
    );
  }

  const nextVersion = (existing.version || 1) + 1;
  const prevUsage = existing.usage;
  const prevImgCount = prevUsage?.imageGenerationsCount || 1;
  const prevImgCost = prevUsage?.imageCostUsd || 0;
  const nextImgCost =
    imgRes.estimatedCostUsd !== null || prevUsage?.imageCostUsd !== null
      ? Number((prevImgCost + (imgRes.estimatedCostUsd || 0)).toFixed(6))
      : null;
  const nextTotalCost =
    (prevUsage?.textCostUsd ?? null) !== null || nextImgCost !== null
      ? Number(((prevUsage?.textCostUsd || 0) + (nextImgCost || 0)).toFixed(6))
      : null;

  const updated: RtcfHistoryRecord = {
    ...existing,
    assetId: newAssetId,
    imageUrl: mediaUrl,
    imagePrompt: prompt,
    imageModelUsed: imgRes.model,
    usedPremiumSunburst: isSunburst,
    aspectRatio: imgRes.aspectRatio,
    imageQuality: imgRes.quality,
    imageOutputFormat: imgRes.outputFormat,
    usage: {
      textModel: prevUsage?.textModel || existing.textModelUsed,
      imageModel: imgRes.model,
      promptTokens: prevUsage?.promptTokens || 0,
      completionTokens: prevUsage?.completionTokens || 0,
      totalTokens: prevUsage?.totalTokens || 0,
      imageGenerationsCount: prevImgCount + 1,
      reusedExistingImage: false,
      textCostUsd: prevUsage?.textCostUsd ?? null,
      imageCostUsd: nextImgCost,
      totalCostUsd: nextTotalCost,
      generationStatus: 'succeeded',
      failureReason: null,
      campaignId: existing.campaignId ?? null,
    },
    version: nextVersion,
    status: 'awaiting_approval',
    approvedVersion: null,
    approvedByEmail: null,
    approvedAt: null,
    rejectionReason: null,
    updatedAt: now,
  };

  await writeStudioDoc(params.restaurantId, params.ownerUid, col, updated.id, updated, params.idToken);

  // Sync updated asset to linked ContentItem on the SAME campaign (invalidates prior approval)
  if (existing.contentItemId) {
    const contentItem = await readStudioDoc<Record<string, any>>(
      params.restaurantId,
      params.ownerUid,
      'contentItems',
      existing.contentItemId,
      params.idToken
    );
    if (contentItem) {
      const nextContent = {
        ...contentItem,
        selectedAssetId: newAssetId,
        imagePrompt: prompt.slice(0, 3900),
        version: nextVersion,
        approvalStatus: 'pending_approval',
        approvedVersion: null,
        approvedByUid: null,
        approvedByEmail: null,
        approvedAt: null,
        updatedAt: now,
      };
      await writeStudioDoc(
        params.restaurantId,
        params.ownerUid,
        'contentItems',
        existing.contentItemId,
        nextContent,
        params.idToken
      );
      if (params.idToken && params.idToken !== 'test-token') {
        await patchDoc(
          `restaurants/${params.restaurantId}/contentItems/${existing.contentItemId}`,
          {
            selectedAssetId: newAssetId,
            imagePrompt: prompt.slice(0, 3900),
            version: nextVersion,
            approvalStatus: 'pending_approval',
            approvedVersion: null,
            approvedByUid: null,
            approvedByEmail: null,
            approvedAt: null,
            updatedAt: now,
          },
          params.idToken
        ).catch(() => null);
      }
    }
  }

  return { record: updated, assetId: newAssetId, mediaUrl };
}

export async function transitionRtcfDraftDecision(params: {
  restaurantId: number;
  ownerUid: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  idToken?: string;
  channelGroup: RtcfChannelGroup;
  historyId: number;
  action: 'approve' | 'reject' | 'mark_published';
  rejectionReason?: string;
  publishedPostUrl?: string | null;
}): Promise<RtcfHistoryRecord> {
  if (!['owner', 'manager'].includes(String(params.actorRole || '').toLowerCase())) {
    const err: any = new Error('Owner or Manager approval role is required for RTCF draft decisions.');
    err.status = 403;
    throw err;
  }

  const col = historyCollectionName(params.channelGroup);
  const existing = await readStudioDoc<RtcfHistoryRecord>(
    params.restaurantId,
    params.ownerUid,
    col,
    params.historyId,
    params.idToken
  );
  if (!existing) {
    const err: any = new Error(`RTCF ${params.channelGroup} draft #${params.historyId} not found.`);
    err.status = 404;
    throw err;
  }

  const now = new Date().toISOString();
  let updated: RtcfHistoryRecord = { ...existing, updatedAt: now };

  if (params.action === 'approve') {
    if (existing.status === 'regenerated') {
      const err: any = new Error('Cannot approve a superseded regenerated draft.');
      err.status = 400;
      throw err;
    }
    updated = {
      ...updated,
      status: 'approved',
      approvedVersion: existing.version,
      approvedByEmail: params.actorEmail,
      approvedAt: now,
      rejectionReason: null,
    };
  } else if (params.action === 'reject') {
    updated = {
      ...updated,
      status: 'rejected',
      approvedVersion: null,
      rejectionReason:
        String(params.rejectionReason || '').trim().slice(0, 400) ||
        'Rejected by owner during RTCF review.',
    };
  } else if (params.action === 'mark_published') {
    if (existing.status !== 'approved' || existing.approvedVersion !== existing.version) {
      const err: any = new Error(
        'Cannot publish an RTCF draft without explicit owner approval for the current version.'
      );
      err.status = 409;
      throw err;
    }
    updated = {
      ...updated,
      status: 'published',
      publishedAt: now,
      publishedPostUrl: params.publishedPostUrl || existing.publishedPostUrl || null,
    };
  }

  await writeStudioDoc(
    params.restaurantId,
    params.ownerUid,
    col,
    updated.id,
    updated,
    params.idToken
  );

  // Sync approval state to shared contentItems & approvalEvents (strictly Firestore-rule-compliant!)
  if (existing.contentItemId) {
    const contentItem = await readStudioDoc<Record<string, any>>(
      params.restaurantId,
      params.ownerUid,
      'contentItems',
      existing.contentItemId,
      params.idToken
    );
    const nextApprovalStatus =
      params.action === 'mark_published'
        ? 'published'
        : params.action === 'approve'
          ? 'approved'
          : 'rejected';

    if (contentItem) {
      const nextContent = {
        ...contentItem,
        ownerUid: params.ownerUid,
        approvalStatus: nextApprovalStatus,
        approvedVersion:
          params.action === 'approve' || params.action === 'mark_published'
            ? contentItem.version || existing.version
            : null,
        approvedByUid:
          params.action === 'approve' || params.action === 'mark_published'
            ? params.actorUid
            : null,
        approvedByEmail:
          params.action === 'approve' || params.action === 'mark_published'
            ? params.actorEmail
            : null,
        approvedAt:
          params.action === 'approve' || params.action === 'mark_published' ? now : null,
        rejectionReason: params.action === 'reject' ? updated.rejectionReason : null,
        publishedAt: params.action === 'mark_published' ? now : contentItem.publishedAt ?? null,
        publishedPostUrl:
          params.action === 'mark_published'
            ? updated.publishedPostUrl
            : contentItem.publishedPostUrl ?? null,
        updatedAt: now,
      };
      await writeStudioDoc(
        params.restaurantId,
        params.ownerUid,
        'contentItems',
        existing.contentItemId,
        nextContent,
        params.idToken
      );
      if (params.idToken && params.idToken !== 'test-token') {
        await patchDoc(
          `restaurants/${params.restaurantId}/contentItems/${existing.contentItemId}`,
          {
            approvalStatus: nextContent.approvalStatus,
            approvedVersion: nextContent.approvedVersion,
            approvedByUid: nextContent.approvedByUid,
            approvedByEmail: nextContent.approvedByEmail,
            approvedAt: nextContent.approvedAt,
            rejectionReason: nextContent.rejectionReason,
            publishedAt: nextContent.publishedAt,
            publishedPostUrl: nextContent.publishedPostUrl,
            updatedAt: now,
          },
          params.idToken
        ).catch(() => null);
      }
    }

    // Record immutable Firestore-rule-compliant approval audit event (`isValidApprovalEvent`)
    const eventId = nextNumericId();
    const auditEvent = {
      id: eventId,
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      contentItemId: existing.contentItemId,
      contentVersion: existing.version,
      action: `rtcf_${params.action}`,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail.slice(0, 250),
      details: (
        params.action === 'reject'
          ? updated.rejectionReason || 'Rejected'
          : `RTCF ${params.channelGroup} draft #${existing.id} (${existing.channel}) transitioned from ${existing.status} to ${updated.status}`
      ).slice(0, 950),
      createdAt: now,
    };
    await writeStudioDoc(
      params.restaurantId,
      params.ownerUid,
      'approvalEvents',
      eventId,
      auditEvent,
      params.idToken
    );
    if (params.idToken && params.idToken !== 'test-token') {
      await setDoc(
        `restaurants/${params.restaurantId}/approvalEvents/${eventId}`,
        auditEvent,
        params.idToken
      ).catch(() => null);
    }
  }

  return updated;
}

function buildUsagePeriodSummary(
  periodLabel: string,
  records: RtcfHistoryRecord[],
  telemetryErrors: ReturnType<typeof getRtcfTelemetryRecords>,
  sinceMs: number
): RtcfUsagePeriodSummary {
  const inPeriod = records.filter((r) => {
    const ts = Date.parse(r.createdAt || '');
    return Number.isFinite(ts) && ts >= sinceMs;
  });
  const errorsInPeriod = telemetryErrors.filter((e) => {
    const ts = Date.parse(e.createdAt || '');
    return e.status === 'error' && Number.isFinite(ts) && ts >= sinceMs;
  });

  let textCalls = 0;
  let imageGenerations = 0;
  let reusedImageCount = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let estimatedCostUsd = 0;

  for (const r of inPeriod) {
    textCalls += r.channelGroup === 'meta' ? 2 : 1;
    const u = r.usage;
    if (u) {
      promptTokens += u.promptTokens || 0;
      completionTokens += u.completionTokens || 0;
      totalTokens += u.totalTokens || 0;
      imageGenerations += u.imageGenerationsCount || 0;
      if (u.reusedExistingImage) reusedImageCount += 1;
      if (typeof u.totalCostUsd === 'number') estimatedCostUsd += u.totalCostUsd;
    } else if (r.imageUrl) {
      imageGenerations += 1;
    }
  }

  return {
    periodLabel,
    textCalls,
    imageGenerations,
    reusedImageCount,
    failedCalls: errorsInPeriod.length,
    promptTokens,
    completionTokens,
    totalTokens,
    estimatedCostUsd: Number(estimatedCostUsd.toFixed(6)),
  };
}

export async function assembleRtcfWorkspace(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  menuItems: MenuItem[];
  availabilityOverrides?: Map<number, { isAvailable?: boolean; isSeasonal?: boolean }>;
}): Promise<RtcfWorkspaceSnapshot> {
  const [settings, googleRaw, metaRaw, briefsRaw] = await Promise.all([
    getRtcfSettings(params),
    readStudioCollection<RtcfHistoryRecord>(
      params.restaurantId,
      params.ownerUid,
      'rtcfGoogleHistory',
      params.idToken
    ),
    readStudioCollection<RtcfHistoryRecord>(
      params.restaurantId,
      params.ownerUid,
      'rtcfMetaHistory',
      params.idToken
    ),
    readStudioCollection<RtcfCampaignBriefRecord>(
      params.restaurantId,
      params.ownerUid,
      'rtcfCampaignBriefs',
      params.idToken
    ),
  ]);

  const googleHistory = [...googleRaw].sort((a, b) =>
    String(b.createdAt).localeCompare(String(a.createdAt))
  );
  const metaHistory = [...metaRaw].sort((a, b) =>
    String(b.createdAt).localeCompare(String(a.createdAt))
  );
  const recentBriefs = [...briefsRaw]
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, 20);

  const availableItems = params.menuItems.filter((item) =>
    isMenuItemAvailable(item, params.availabilityOverrides)
  );
  const googleLockedSet = getLockedMenuItemIdsFromHistory(
    googleHistory,
    settings.menuRotationDays
  );
  const metaLockedSet = getLockedMenuItemIdsFromHistory(
    metaHistory,
    settings.menuRotationDays
  );

  // Daily & Monthly Cost & Usage Summary
  const allHistory = [...googleHistory, ...metaHistory];
  const telemetryRecords = getRtcfTelemetryRecords(params.restaurantId);
  const now = new Date();
  const startOfDayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const startOfMonthMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);

  const daily = buildUsagePeriodSummary(
    `Today (${now.toISOString().slice(0, 10)})`,
    allHistory,
    telemetryRecords,
    startOfDayMs
  );
  const monthly = buildUsagePeriodSummary(
    `Month (${now.toISOString().slice(0, 7)})`,
    allHistory,
    telemetryRecords,
    startOfMonthMs
  );

  const historyEvents: RtcfUsageEventRecord[] = allHistory.slice(0, 20).map((r) => ({
    id: r.id,
    createdAt: r.createdAt,
    campaignId: r.campaignId ?? null,
    channel: r.channel,
    modality: r.usage?.imageGenerationsCount ? 'image' : 'text',
    model: `${r.textModelUsed} + ${r.imageModelUsed}`,
    tokensUsed: r.usage?.totalTokens || 0,
    imageGenerations: r.usage?.imageGenerationsCount ?? (r.imageUrl ? 1 : 0),
    costUsd: r.usage?.totalCostUsd ?? null,
    status: r.usage?.generationStatus || 'succeeded',
    failureReason: r.usage?.failureReason ?? null,
  }));

  const errorEvents: RtcfUsageEventRecord[] = telemetryRecords
    .filter((t) => t.status === 'error')
    .slice(0, 10)
    .map((t) => ({
      id: t.id,
      createdAt: t.createdAt,
      campaignId: null,
      channel: t.moduleId,
      modality: t.modality === 'image' ? 'image' : 'text',
      model: t.model,
      tokensUsed: t.tokensUsed,
      imageGenerations: 0,
      costUsd: t.estimatedCostUsd,
      status: 'failed',
      failureReason: t.errorMessage,
    }));

  const recentEvents = [...historyEvents, ...errorEvents]
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, 25);

  return {
    settings,
    googleHistory,
    metaHistory,
    recentBriefs,
    menuRotation: {
      rotationDays: settings.menuRotationDays,
      googleLockedMenuItemIds: Array.from(googleLockedSet),
      metaLockedMenuItemIds: Array.from(metaLockedSet),
      availableMenuCount: availableItems.length,
      freshGoogleMenuCount: availableItems.filter((m) => !googleLockedSet.has(Number(m.id))).length,
      freshMetaMenuCount: availableItems.filter((m) => !metaLockedSet.has(Number(m.id))).length,
    },
    categories: META_CONTENT_CATEGORIES,
    metrics: {
      googleTotal: googleHistory.length,
      googleAwaitingApproval: googleHistory.filter((r) => r.status === 'awaiting_approval').length,
      googleApproved: googleHistory.filter((r) => r.status === 'approved').length,
      googlePublished: googleHistory.filter((r) => r.status === 'published').length,
      googleRejected: googleHistory.filter((r) => r.status === 'rejected').length,
      googleRegenerated: googleHistory.filter((r) => r.status === 'regenerated').length,
      metaTotal: metaHistory.length,
      metaAwaitingApproval: metaHistory.filter((r) => r.status === 'awaiting_approval').length,
      metaApproved: metaHistory.filter((r) => r.status === 'approved').length,
      metaPublished: metaHistory.filter((r) => r.status === 'published').length,
      metaRejected: metaHistory.filter((r) => r.status === 'rejected').length,
      metaRegenerated: metaHistory.filter((r) => r.status === 'regenerated').length,
    },
    usageSummary: {
      daily,
      monthly,
      recentEvents,
    },
  };
}

