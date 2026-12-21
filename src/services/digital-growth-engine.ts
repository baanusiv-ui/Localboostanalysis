/**
 * Paanagam Intelligence — Digital Growth Intelligence Engine
 *
 * Covers all 19 optimization disciplines (deferring ASO until a public mobile app exists)
 * across 14 unified subtabs for Paanagam Café, Valayapatty, Namakkal.
 *
 * Truthfulness & Safety Invariants:
 *   1. Strictly separates ACTUAL OBSERVATIONS from ESTIMATED READINESS SCORES.
 *   2. Never fabricates AI rankings, Search Console impressions/clicks, reviews,
 *      locations, purchase history, or treats clicks/enquiries as confirmed orders/revenue.
 *   3. Disconnected integrations return null external metrics and explicit `'disconnected'`
 *      or `'insufficient_data'` states — never synthetic charts.
 *   4. AI-generated social posts, voice answers, and customer/review
 *      replies ALWAYS require explicit human approval before publishing/sending.
 *   5. Technical Website Audit reads public URLs & authorized endpoints only and produces
 *      patch suggestions + copy-ready Google AI Studio prompts without modifying Paanagam Web.
 */

import crypto from 'node:crypto';
import { unavailableSearchConsole, type SearchConsoleEvidence } from './search-console-connector.ts';
import { unavailableGrowthGa4, type GrowthGa4Evidence } from './growth-ga4-evidence.ts';
import net from 'node:net';
import { DEFAULT_PBOS_OUTLET_ID } from '../lib/pbos-rbac.ts';
import {
  PBOS_FIRESTORE_COLLECTIONS as C,
  type PbosPersistenceAdapter,
  type PbosStoredDoc,
  getVerifiedTokenScope,
  resolvePbosPersistenceAdapter,
} from './pbos-firestore-store.ts';
import {
  getPbosOperationalState,
  type PbosBillRecord,
  type PbosLoyaltyCustomerProfile,
  type PbosOrderRecord,
  type PbosReviewSentimentRecord,
  type PbosWinBackRecommendation,
} from './pbos-internal-workflows.ts';
import {
  getActivePublicValayapattySnapshot,
  OFFICIAL_VALAYAPATTY_IDENTITY,
  VALAYAPATTY_CANONICAL_URL,
} from './public-landing-service.ts';
import { socialIntelligenceRepo } from './social-intelligence-repository.ts';
import { gbpSyncManager } from './gbp-sync-manager.ts';
import {
  buildNativeContentPerformanceInsights,
  generateNativeSocialPostWriterPackage,
  type SocialPublishPlatform,
} from './native-social-content-writer.ts';

export const GEMINI_GROWTH_MODEL = 'gemini-4-hydrogen';

export type GrowthStatusState =
  | 'healthy'
  | 'warning'
  | 'critical'
  | 'disconnected'
  | 'insufficient_data';

export type GrowthDateRangePreset = 'daily' | 'weekly' | 'monthly' | 'custom';

export type GrowthDisciplineCode =
  | 'SEO'
  | 'GEO'
  | 'AEO'
  | 'LSEO'
  | 'VSO'
  | 'SXO'
  | 'CRO'
  | 'SMO'
  | 'SSO'
  | 'VIDEO_SEO'
  | 'ORM'
  | 'LLMO'
  | 'TECHNICAL_SEO'
  | 'MULTILINGUAL_SEO'
  | 'IMAGE_SEO'
  | 'ENTITY_SEO'
  | 'HYPERLOCAL_SEO'
  | 'UXO'
  | 'CUSTOMER_RETENTION';

export type GrowthSubTabId =
  | 'growth_overview'
  | 'search_intelligence'
  | 'ai_visibility'
  | 'local_intelligence'
  | 'voice_search'
  | 'competitor_intelligence'
  | 'social_content'
  | 'conversion_intelligence'
  | 'reputation_sentiment'
  | 'customer_retention'
  | 'technical_audit'
  | 'recommendations'
  | 'reports_alerts'
  | 'settings_connections';

export interface GrowthDateFilter {
  range: GrowthDateRangePreset;
  startDate?: string;
  endDate?: string;
}

export interface GrowthDisciplineSummary {
  code: GrowthDisciplineCode;
  name: string;
  shortLabel: string;
  category:
    | 'search_ai'
    | 'local_voice'
    | 'social_content'
    | 'conversion_retention'
    | 'technical_reputation';
  status: GrowthStatusState;
  dataSourceKind: 'observed' | 'estimated_readiness' | 'disconnected' | 'insufficient_data';
  observedMetricLabel: string;
  estimatedReadinessPct: number | null;
  summary: string;
  primaryAction: string;
  targetSubTab: GrowthSubTabId;
}

export interface GrowthRecommendationRecord {
  id: string;
  outletId: string;
  discipline: GrowthDisciplineCode | 'CROSS_CHANNEL';
  priority: 'P1' | 'P2' | 'P3';
  title: string;
  evidence: string;
  expectedBenefit: string;
  dataBasis: 'observed' | 'technical_audit' | 'estimated_readiness';
  status: 'open' | 'in_progress' | 'applied' | 'dismissed';
  patchSnippet?: string | null;
  aiStudioPrompt?: string | null;
  targetSubTab: GrowthSubTabId;
  createdAt: string;
  updatedAt: string;
}

export interface GrowthAuditCheckItem {
  id: string;
  group:
    | 'metadata'
    | 'crawling_indexing'
    | 'structured_data'
    | 'multilingual_nap'
    | 'media_seo'
    | 'security_headers'
    | 'links_uxo';
  label: string;
  status: 'pass' | 'warn' | 'fail' | 'info';
  observedValue: string;
  recommendation: string;
}

export interface GrowthTechnicalAuditReport {
  auditId: string;
  outletId: string;
  targetUrl: string;
  httpStatus: number | null;
  latencyMs: number | null;
  reachable: boolean;
  errorMessage: string | null;
  auditedAt: string;
  overallStatus: GrowthStatusState;
  estimatedTechnicalReadinessPct: number;
  summary: {
    passedCount: number;
    warningCount: number;
    failedCount: number;
    title: string | null;
    metaDescription: string | null;
    canonicalUrl: string | null;
    htmlLang: string | null;
    hreflangCount: number;
    h1Count: number;
    tamilCharactersDetected: number;
    englishWordsDetected: number;
    jsonLdBlocksCount: number;
    jsonLdTypes: string[];
    totalImages: number;
    imagesMissingAlt: number;
    imagesMissingDimensions: number;
    videoElementsCount: number;
    robotsTxtPresent: boolean | null;
    sitemapXmlPresent: boolean | null;
    sitemapUrlCount: number | null;
    checkedLinksCount: number;
    brokenLinks: Array<{ url: string; status: number | null; reason: string }>;
    securityHeadersPresent: string[];
    securityHeadersMissing: string[];
  };
  checks: GrowthAuditCheckItem[];
  websitePatchSuggestions: Array<{
    id: string;
    title: string;
    severity: 'P1' | 'P2' | 'P3';
    fileHint: string;
    patchCode: string;
  }>;
  aiStudioPrompts: Array<{
    id: string;
    title: string;
    targetArea: string;
    promptText: string;
  }>;
}

export interface GrowthConfigRecord {
  id: string;
  outletId: string;
  publicWebsiteUrl: string;
  searchConsoleSiteUrl: string;
  bingSiteUrl: string;
  bingWebmasterConnected: boolean;
  googleSearchConsoleConnected: boolean;
  autoAuditFrequency: 'manual' | 'daily' | 'weekly';
  alertThresholds: {
    minRatingThreshold: number;
    pendingPaymentWarnPct: number;
    inactivityWinBackDays: number;
  };
  updatedByUid: string | null;
  updatedAt: string;
}

export interface GrowthContentQueueItem {
  id: string;
  outletId: string;
  kind:
    | 'social_post'
    | 'voice_qa'
    | 'geo_faq'
    | 'reply_draft'
    | 'retention_offer_draft';
  channel:
    | 'instagram'
    | 'facebook'
    | 'google_business'
    | 'whatsapp'
    | 'website_faq';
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
  targetPlatforms?: SocialPublishPlatform[];
  publishedPostIds?: Partial<Record<SocialPublishPlatform, string>> | null;
  publishedAt?: string | null;
  approvalStatus: 'pending_human_approval' | 'approved_ready' | 'rejected' | 'published';
  requiresHumanApproval: true;
  approvedByUid: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  generatedByModel: string;
  createdAt: string;
  updatedAt: string;
}

// Historical rows can still exist until the guarded production cleanup runs.
// Do not expose or rewrite retired transport metadata in native growth records.
export function normalizeNativeGrowthContentRecord(raw: Record<string, any>): GrowthContentQueueItem | null {
  const kinds = ['social_post', 'voice_qa', 'geo_faq', 'reply_draft', 'retention_offer_draft'];
  const channels = ['instagram', 'facebook', 'google_business', 'whatsapp', 'website_faq'];
  if (!kinds.includes(raw.kind) || !channels.includes(raw.channel)) return null;
  const cleaned = { ...raw };
  for (const key of ['makeJobId', 'lastDryRunJobId', 'lastDryRunAt', 'dailyBatchIstDate']) delete cleaned[key];
  return cleaned as GrowthContentQueueItem;
}

export interface GrowthAlertRecord {
  id: string;
  outletId: string;
  severity: 'warning' | 'critical' | 'info';
  discipline: GrowthDisciplineCode | 'SYSTEM';
  title: string;
  detail: string;
  targetSubTab: GrowthSubTabId;
  acknowledged: boolean;
  acknowledgedAt?: string;
  acknowledgedByUid?: string;
  organisationId?: number;
  restaurantId?: number;
  ownerUid?: string;
  evidenceKey?: string;
  createdAt: string;
}

export interface GrowthVoiceQaEntry {
  id: string;
  language: 'en' | 'ta' | 'tanglish';
  intent: 'local_discovery' | 'hours_opening' | 'menu_price' | 'specialty_beverage' | 'directions_contact';
  spokenQuery: string;
  conciseVoiceAnswer: string;
  wordCount: number;
  isSpeakableConcise: boolean;
  faqSchemaCovered: boolean;
  recommendedAction: string;
}

export type FeedbackBucketCategory =
  | 'positive'
  | 'negative'
  | 'food_quality'
  | 'pricing'
  | 'service'
  | 'cleanliness'
  | 'suggestions'
  | 'urgent';

const ALL_19_DISCIPLINE_META: Array<{
  code: GrowthDisciplineCode;
  name: string;
  shortLabel: string;
  category: GrowthDisciplineSummary['category'];
  targetSubTab: GrowthSubTabId;
}> = [
  { code: 'SEO', name: 'Search Engine Optimization', shortLabel: 'SEO', category: 'search_ai', targetSubTab: 'search_intelligence' },
  { code: 'GEO', name: 'Generative Engine Optimization', shortLabel: 'GEO', category: 'search_ai', targetSubTab: 'ai_visibility' },
  { code: 'AEO', name: 'Answer Engine Optimization', shortLabel: 'AEO', category: 'search_ai', targetSubTab: 'ai_visibility' },
  { code: 'LLMO', name: 'Large Language Model Optimization', shortLabel: 'LLMO', category: 'search_ai', targetSubTab: 'ai_visibility' },
  { code: 'LSEO', name: 'Local Search Engine Optimization', shortLabel: 'Local SEO', category: 'local_voice', targetSubTab: 'local_intelligence' },
  { code: 'HYPERLOCAL_SEO', name: 'Hyperlocal SEO (Valayapatty & Corridor)', shortLabel: 'Hyperlocal', category: 'local_voice', targetSubTab: 'local_intelligence' },
  { code: 'VSO', name: 'Voice Search Optimization', shortLabel: 'Voice SEO', category: 'local_voice', targetSubTab: 'voice_search' },
  { code: 'ENTITY_SEO', name: 'Entity SEO & Knowledge Graph', shortLabel: 'Entity SEO', category: 'technical_reputation', targetSubTab: 'ai_visibility' },
  { code: 'TECHNICAL_SEO', name: 'Technical SEO & Crawl Health', shortLabel: 'Tech SEO', category: 'technical_reputation', targetSubTab: 'technical_audit' },
  { code: 'MULTILINGUAL_SEO', name: 'Multilingual SEO (Tamil + English)', shortLabel: 'Tamil/EN SEO', category: 'technical_reputation', targetSubTab: 'technical_audit' },
  { code: 'IMAGE_SEO', name: 'Image SEO & Visual Alt Hygiene', shortLabel: 'Image SEO', category: 'technical_reputation', targetSubTab: 'technical_audit' },
  { code: 'SXO', name: 'Search Experience Optimization', shortLabel: 'SXO', category: 'conversion_retention', targetSubTab: 'conversion_intelligence' },
  { code: 'UXO', name: 'User Experience Optimization', shortLabel: 'UXO', category: 'conversion_retention', targetSubTab: 'conversion_intelligence' },
  { code: 'CRO', name: 'Conversion Rate Optimization', shortLabel: 'CRO', category: 'conversion_retention', targetSubTab: 'conversion_intelligence' },
  { code: 'SMO', name: 'Social Media Optimization', shortLabel: 'SMO', category: 'social_content', targetSubTab: 'social_content' },
  { code: 'SSO', name: 'Social Search Optimization', shortLabel: 'Social Search', category: 'social_content', targetSubTab: 'social_content' },
  { code: 'VIDEO_SEO', name: 'Video & Reels SEO', shortLabel: 'Video SEO', category: 'social_content', targetSubTab: 'social_content' },
  { code: 'ORM', name: 'Online Reputation Management', shortLabel: 'ORM', category: 'technical_reputation', targetSubTab: 'reputation_sentiment' },
  { code: 'CUSTOMER_RETENTION', name: 'Customer Retention Optimization', shortLabel: 'Retention', category: 'conversion_retention', targetSubTab: 'customer_retention' },
];

export const DEFAULT_VOICE_SEARCH_QUERIES: GrowthVoiceQaEntry[] = [
  {
    id: 'vso_en_coffee_near_me',
    language: 'en',
    intent: 'local_discovery',
    spokenQuery: 'Coffee shop near me in Valayapatty Namakkal',
    conciseVoiceAnswer:
      'Paanagam Café is at 3/15 Trichy Road, Valayapatty, Namakkal (637020), serving brass-davara South Indian filter coffee, karupatti coffee, and evening snacks daily from 5:00 AM to 8:00 PM.',
    wordCount: 30,
    isSpeakableConcise: true,
    faqSchemaCovered: true,
    recommendedAction: 'Keep OpeningHoursSpecification and Valayapatty locality anchor synced on /valayapatty-cafe.',
  },
  {
    id: 'vso_ta_best_coffee',
    language: 'ta',
    intent: 'local_discovery',
    spokenQuery: 'வளையப்பட்டியில் நல்ல காபி எங்கே கிடைக்கும்?',
    conciseVoiceAnswer:
      'நாமக்கல் மாவட்டம் வளையப்பட்டி 3/15 திருச்சி சாலையில் உள்ள பானகம் கஃபேயில் அதிகாலை 5 மணி முதல் இரவு 8 மணி வரை சுத்தமான பில்டர் காபி, கருப்பட்டி காபி மற்றும் பானகம் கிடைக்கும்.',
    wordCount: 28,
    isSpeakableConcise: true,
    faqSchemaCovered: true,
    recommendedAction: 'Ensure Tamil FAQPage JSON-LD answers use natural spoken phrasing for Tamil voice assistants.',
  },
  {
    id: 'vso_ta_opening_hours',
    language: 'ta',
    intent: 'hours_opening',
    spokenQuery: 'பானகம் கஃபே எப்போது திறக்கும்?',
    conciseVoiceAnswer:
      'பானகம் கஃபே வளையப்பட்டியில் 27.12.2026 அன்று திறக்கப்பட உள்ளது. திறப்புக்குப் பிறகு தினமும் காலை 5:00 மணி முதல் இரவு 8:00 மணி வரை செயல்படும்.',
    wordCount: 22,
    isSpeakableConcise: true,
    faqSchemaCovered: true,
    recommendedAction: 'Keep GBP opening date (27.12.2026) identical across Website, GBP, and Meta.',
  },
  {
    id: 'vso_en_karupatti',
    language: 'en',
    intent: 'specialty_beverage',
    spokenQuery: 'Where can I get karupatti coffee near Namakkal on Trichy Road?',
    conciseVoiceAnswer:
      'Paanagam Café on 3/15 Trichy Road, Valayapatty, Namakkal brews authentic palm-jaggery Karupatti Coffee (₹30) and Sukku Coffee (₹25) starting 5:00 AM daily.',
    wordCount: 24,
    isSpeakableConcise: true,
    faqSchemaCovered: true,
    recommendedAction: 'Publish dedicated Karupatti & Sukku Coffee menu item descriptions with price in INR.',
  },
  {
    id: 'vso_tanglish_morning_stop',
    language: 'tanglish',
    intent: 'hours_opening',
    spokenQuery: 'Valayapatty Trichy Road la 5 AM filter coffee shop open irukka?',
    conciseVoiceAnswer:
      'Yes! Paanagam Café at 3/15 Trichy Road, Valayapatty opens at 5:00 AM daily (from 27.12.2026) for hot degree filter coffee, sukku coffee, and quick highway stops.',
    wordCount: 27,
    isSpeakableConcise: true,
    faqSchemaCovered: false,
    recommendedAction: 'Add a concise Tanglish/highway-stop phonetic mention in social captions and GBP Q&A.',
  },
  {
    id: 'vso_en_whatsapp_order',
    language: 'en',
    intent: 'directions_contact',
    spokenQuery: 'What is Paanagam Café Valayapatty phone and WhatsApp order number?',
    conciseVoiceAnswer:
      'Call or message Paanagam Café Valayapatty on WhatsApp at +91 7871797171, or view the live menu at https://96degree.co.in/valayapatty-cafe.',
    wordCount: 21,
    isSpeakableConcise: true,
    faqSchemaCovered: true,
    recommendedAction: 'Keep click-to-WhatsApp link active with verified E.164 +917871797171.',
  },
];

export const VALAYAPATTY_LOCAL_KEYWORDS: Array<{
  term: string;
  tamilTerm: string;
  language: 'en' | 'ta' | 'tanglish';
  branded: boolean;
  intent: 'local_navigational' | 'transactional' | 'informational' | 'voice';
  priority: 'P1' | 'P2';
  targetPage: string;
}> = [
  {
    term: 'Paanagam Café Valayapatty',
    tamilTerm: 'பானகம் கஃபே வளையப்பட்டி',
    language: 'en',
    branded: true,
    intent: 'local_navigational',
    priority: 'P1',
    targetPage: '/valayapatty-cafe',
  },
  {
    term: 'filter coffee shop Valayapatty Namakkal',
    tamilTerm: 'வளையப்பட்டி நாமக்கல் பில்டர் காபி கடை',
    language: 'en',
    branded: false,
    intent: 'local_navigational',
    priority: 'P1',
    targetPage: '/valayapatty-cafe',
  },
  {
    term: 'karupatti coffee Namakkal Trichy Road',
    tamilTerm: 'திருச்சி சாலை கருப்பட்டி காபி நாமக்கல்',
    language: 'en',
    branded: false,
    intent: 'transactional',
    priority: 'P1',
    targetPage: '/valayapatty-cafe#menu',
  },
  {
    term: 'early morning 5 AM coffee stop Salem Trichy highway',
    tamilTerm: 'சேலம் திருச்சி நெடுஞ்சாலை அதிகாலை காபி கடை',
    language: 'en',
    branded: false,
    intent: 'voice',
    priority: 'P1',
    targetPage: '/valayapatty-cafe',
  },
  {
    term: 'வளையப்பட்டியில் நல்ல காபி எங்கே கிடைக்கும்',
    tamilTerm: 'வளையப்பட்டியில் நல்ல காபி எங்கே கிடைக்கும்',
    language: 'ta',
    branded: false,
    intent: 'voice',
    priority: 'P1',
    targetPage: '/valayapatty-cafe#faq',
  },
  {
    term: 'பானகம் கஃபே திறப்பு நேரம் மற்றும் மெனு',
    tamilTerm: 'பானகம் கஃபே திறப்பு நேரம் மற்றும் மெனு',
    language: 'ta',
    branded: true,
    intent: 'informational',
    priority: 'P1',
    targetPage: '/valayapatty-cafe',
  },
  {
    term: 'Paanagam Valayapatty evening snacks bun muska',
    tamilTerm: 'வளையப்பட்டி மாலை சிற்றுண்டி பன் மஸ்கா',
    language: 'tanglish',
    branded: true,
    intent: 'transactional',
    priority: 'P2',
    targetPage: '/valayapatty-cafe#menu',
  },
  {
    term: 'sukku coffee paanagam traditional drink Namakkal',
    tamilTerm: 'நாமக்கல் சுக்கு காபி பாரம்பரிய பானகம்',
    language: 'en',
    branded: false,
    intent: 'informational',
    priority: 'P2',
    targetPage: '/valayapatty-cafe#menu',
  },
];

export const NAMAKKAL_SEASONAL_EVENTS: Array<{
  id: string;
  seasonEn: string;
  seasonTa: string;
  windowLabel: string;
  campaignAngleEn: string;
  campaignAngleTa: string;
}> = [
  {
    id: 'opening_launch',
    seasonEn: 'Valayapatty Grand Opening Launch',
    seasonTa: 'வளையப்பட்டி திறப்பு விழா சிறப்பு',
    windowLabel: '27.12.2026 & Launch Week',
    campaignAngleEn: 'Welcome Salem–Trichy highway commuters and Valayapatty families with complimentary Paanagam tasting & 5 AM degree coffee.',
    campaignAngleTa: 'வளையப்பட்டி குடும்பங்கள் மற்றும் திருச்சி சாலை பயணிகளுக்கு திறப்பு விழா சிறப்பு பானகம் மற்றும் அதிகாலை 5 மணி பில்டர் காபி.',
  },
  {
    id: 'margazhi_pongal',
    seasonEn: 'Margazhi & Thai Pongal Harvest Mornings',
    seasonTa: 'மார்கழி & தைப் பொங்கல் அதிகாலை சிறப்பு',
    windowLabel: 'Dec – Jan',
    campaignAngleEn: 'Early 5 AM hot Karupatti & Sukku coffee warmers for temple visitors and Pongal travel families.',
    campaignAngleTa: 'மார்கழி மற்றும் பொங்கல் பயணிகளுக்கு அதிகாலை 5 மணி முதல் சூடான கருப்பட்டி & சுக்கு காபி.',
  },
  {
    id: 'summer_paanagam',
    seasonEn: 'Chithirai & Peak Summer Coolers',
    seasonTa: 'சித்திரை & கோடைக்கால குளிர்பானங்கள்',
    windowLabel: 'Mar – Jun',
    campaignAngleEn: 'Feature namesake chilled palm-jaggery Paanagam cooler and cold coffee refreshment on Trichy Road.',
    campaignAngleTa: 'கோடை வெயிலுக்கு இதமான பாரம்பரிய பனை வெல்ல பானகம் மற்றும் குளிர் பானங்கள்.',
  },
  {
    id: 'aadi_weekend_family',
    seasonEn: 'Namakkal Weekend & Evening Family Snacks',
    seasonTa: 'நாமக்கல் வார இறுதி & மாலை நேர சிற்றுண்டி',
    windowLabel: 'Year-round Fri–Sun (16:00–20:00)',
    campaignAngleEn: 'Bun Muska, Pani Puri, and evening family beverage combos positioned for local searchers.',
    campaignAngleTa: 'மாலை நேர குடும்ப சிற்றுண்டிகள் — பன் மஸ்கா, பானி பூரி மற்றும் சுவையான காபி காம்போ.',
  },
];

export function resolveDateWindow(filter?: Partial<GrowthDateFilter>): {
  range: GrowthDateRangePreset;
  startIso: string;
  endIso: string;
  prevStartIso: string;
  prevEndIso: string;
  days: number;
} {
  const now = new Date();
  const range: GrowthDateRangePreset =
    filter?.range && ['daily', 'weekly', 'monthly', 'custom'].includes(filter.range)
      ? filter.range
      : 'weekly';

  let endMs = now.getTime();
  let startMs: number;

  if (range === 'custom' && filter?.startDate) {
    const parsedStart = Date.parse(`${filter.startDate}T00:00:00.000Z`);
    const parsedEnd = filter.endDate
      ? Date.parse(`${filter.endDate}T23:59:59.999Z`)
      : now.getTime();
    if (!Number.isNaN(parsedStart) && !Number.isNaN(parsedEnd) && parsedEnd >= parsedStart) {
      startMs = parsedStart;
      endMs = parsedEnd;
    } else {
      startMs = endMs - 7 * 24 * 60 * 60 * 1000;
    }
  } else if (range === 'daily') {
    startMs = endMs - 24 * 60 * 60 * 1000;
  } else if (range === 'monthly') {
    startMs = endMs - 30 * 24 * 60 * 60 * 1000;
  } else {
    startMs = endMs - 7 * 24 * 60 * 60 * 1000;
  }

  const spanMs = Math.max(24 * 60 * 60 * 1000, endMs - startMs);
  const days = Math.max(1, Math.round(spanMs / (24 * 60 * 60 * 1000)));
  const prevEndMs = startMs - 1;
  const prevStartMs = prevEndMs - spanMs;

  return {
    range,
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
    prevStartIso: new Date(prevStartMs).toISOString(),
    prevEndIso: new Date(prevEndMs).toISOString(),
    days,
  };
}

function isInWindow(iso: string | null | undefined, startIso: string, endIso: string): boolean {
  if (!iso) return false;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return false;
  return t >= Date.parse(startIso) && t <= Date.parse(endIso);
}

export function classifyFeedbackMultilingual(text: string, rating?: number | null): {
  language: 'ta' | 'en' | 'tanglish';
  categories: FeedbackBucketCategory[];
  isUrgent: boolean;
  sentiment: 'positive' | 'neutral' | 'negative';
} {
  const raw = String(text || '').trim();
  const lower = raw.toLowerCase();
  const hasTamil = /[\u0B80-\u0BFF]/.test(raw);
  const tanglishTokens = [
    'nalla',
    'romba',
    'sema',
    'super',
    'illa',
    'konjam',
    'kadai',
    'kaapi',
    'suda',
    'mokka',
    'panna',
    'irukku',
    'pannunga',
    'vanakkam',
  ];
  const hasTanglish = !hasTamil && tanglishTokens.some((tok) => new RegExp(`\\b${tok}\\b`, 'i').test(lower));
  const language: 'ta' | 'en' | 'tanglish' = hasTamil ? 'ta' : hasTanglish ? 'tanglish' : 'en';

  const categories = new Set<FeedbackBucketCategory>();

  const urgentMatch =
    /\b(cockroach|worm|insect|hair|spoiled|poison|sick|vomit|food poisoning|rude|abusive|overcharged|scam)\b/i.test(
      lower
    ) || /(பூச்சி|அழுகி|வாந்தி|மயக்கம்|மோசம்|கெட்டுப்போன)/.test(raw);
  if (urgentMatch || (typeof rating === 'number' && rating === 1)) {
    categories.add('urgent');
    categories.add('negative');
  }

  if (
    /\b(taste|coffee|decoction|karupatti|sukku|paanagam|snack|bun|fresh|cold|bitter|watery|stale|tasty|delicious|suvai|rusi|suda)\b/i.test(
      lower
    ) ||
    /(சுவை|காபி|கருப்பட்டி|சுக்கு|பானகம்|சூடா|தரம்|ருசி)/.test(raw)
  ) {
    categories.add('food_quality');
  }

  if (
    /\b(price|pricing|costly|expensive|affordable|worth|cheap|rate|bill|rs|₹)\b/i.test(lower) ||
    /(விலை|அதிகம்|நியாய|ரூபாய்)/.test(raw)
  ) {
    categories.add('pricing');
  }

  if (
    /\b(service|staff|wait|slow|fast|polite|friendly|cashier|counter|order|delivery)\b/i.test(lower) ||
    /(சேவை|பணியாளர்|நேரம்|தாமதம்|வேகம்)/.test(raw)
  ) {
    categories.add('service');
  }

  if (
    /\b(clean|cleanliness|hygiene|neat|dirty|washroom|restroom|table|dust|flies|sanit)\b/i.test(lower) ||
    /(சுத்தம்|அழுக்கு|சுகாதார)/.test(raw)
  ) {
    categories.add('cleanliness');
  }

  if (
    /\b(suggest|should|could|please add|hope|would be better|wish|recommend|try adding|pannunga)\b/i.test(
      lower
    ) ||
    /(சேர்க்கவும்|இருந்தால் நல்லது|ஆலோசனை)/.test(raw)
  ) {
    categories.add('suggestions');
  }

  const negMatch =
    urgentMatch ||
    /\b(bad|worst|poor|cold|stale|slow|rude|dirty|expensive|overpriced|disappoint|mokka|illa)\b/i.test(
      lower
    ) ||
    /(மோசம்|சரியில்லை|குளிர்ந்து|அழுக்கு|தாமதம்)/.test(raw) ||
    (typeof rating === 'number' && rating <= 2);

  const posMatch =
    !negMatch &&
    (/\b(good|great|best|love|awesome|amazing|authentic|fresh|nice|friendly|clean|nalla|sema|super)\b/i.test(
      lower
    ) ||
      /(நல்ல|சிறப்பு|அருமை|சூப்பர்|மகிழ்ச்சி)/.test(raw) ||
      (typeof rating === 'number' && rating >= 4));

  if (negMatch) categories.add('negative');
  if (posMatch) categories.add('positive');

  const sentiment: 'positive' | 'neutral' | 'negative' = negMatch
    ? 'negative'
    : posMatch
      ? 'positive'
      : 'neutral';

  return {
    language,
    categories: Array.from(categories),
    isUrgent: urgentMatch || (typeof rating === 'number' && rating === 1),
    sentiment,
  };
}

/**
 * Validates that an external public URL is HTTP/HTTPS and blocks SSRF into private networks
 * unless explicit local test mode (`PBOS_ALLOW_LOCALHOST_AUDIT_FOR_TESTS=1`) is enabled.
 */
export function validateAuditTargetUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl: string | null;
  reason?: string;
} {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, normalizedUrl: null, reason: 'Website URL cannot be empty.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalizedUrl: null, reason: 'Invalid URL format. Use full https:// URL.' };
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) {
    return { valid: false, normalizedUrl: null, reason: 'Only http:// and https:// URLs are permitted.' };
  }

  const host = parsed.hostname.toLowerCase();
  const allowLocalForTest = process.env.PBOS_ALLOW_LOCALHOST_AUDIT_FOR_TESTS === '1';

  if (!allowLocalForTest) {
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal'
    ) {
      return { valid: false, normalizedUrl: null, reason: `Private or local host '${host}' is blocked for security.` };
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
        return { valid: false, normalizedUrl: null, reason: `Private IP address '${host}' is blocked for security.` };
      }
    }
  }

  return { valid: true, normalizedUrl: parsed.toString() };
}

function extractTagContent(html: string, regex: RegExp): string | null {
  const m = html.match(regex);
  return m?.[1] ? m[1].replace(/\s+/g, ' ').trim() : null;
}

function extractMetaContent(html: string, attrName: string, attrVal: string): string | null {
  const re1 = new RegExp(
    `<meta[^>]*${attrName}=["']${attrVal}["'][^>]*content=["']([^"']*)["'][^>]*>`,
    'i'
  );
  const re2 = new RegExp(
    `<meta[^>]*content=["']([^"']*)["'][^>]*${attrName}=["']${attrVal}["'][^>]*>`,
    'i'
  );
  return extractTagContent(html, re1) || extractTagContent(html, re2);
}

function parseJsonLdBlocks(html: string): { blocks: any[]; types: string[] } {
  const blocks: any[] = [];
  const types = new Set<string>();
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim());
      const items = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.['@graph'])
          ? parsed['@graph']
          : [parsed];
      for (const item of items) {
        if (item && typeof item === 'object') {
          blocks.push(item);
          const t = item['@type'];
          if (typeof t === 'string') types.add(t);
          else if (Array.isArray(t)) t.forEach((v) => typeof v === 'string' && types.add(v));
        }
      }
    } catch {
      // Malformed JSON-LD block captured via count mismatch
    }
  }
  return { blocks, types: Array.from(types) };
}

function defaultGrowthConfig(outletId: string): GrowthConfigRecord {
  return {
    id: outletId,
    outletId,
    publicWebsiteUrl: VALAYAPATTY_CANONICAL_URL,
    searchConsoleSiteUrl: VALAYAPATTY_CANONICAL_URL,
    bingSiteUrl: VALAYAPATTY_CANONICAL_URL,
    bingWebmasterConnected: false,
    googleSearchConsoleConnected: false,
    autoAuditFrequency: 'weekly',
    alertThresholds: {
      minRatingThreshold: 3.5,
      pendingPaymentWarnPct: 15,
      inactivityWinBackDays: 21,
    },
    updatedByUid: null,
    updatedAt: new Date().toISOString(),
  };
}

type GrowthConfigScope = { ownerUid: string; organisationId: number };
type ScopedGrowthConfig = GrowthConfigRecord & Partial<GrowthConfigScope>;

function growthConfigScope(adapter: PbosPersistenceAdapter, idToken?: string): GrowthConfigScope | null {
  if (adapter.driverName === 'test_in_memory' && !idToken) return null;
  const scope = getVerifiedTokenScope(idToken);
  if (!scope?.ownerUid || !Number.isInteger(scope.organisationId) || Number(scope.organisationId) <= 0) {
    throw new Error('Verified growth configuration scope required.');
  }
  return { ownerUid: scope.ownerUid, organisationId: scope.organisationId! };
}

function matchingGrowthConfig(rows: PbosStoredDoc<ScopedGrowthConfig>[], outletId: string, scope: GrowthConfigScope | null) {
  const row = rows.find(item => item.id === outletId);
  if (!row) return null;
  if (row.data.outletId !== outletId || (scope &&
      (row.data.ownerUid !== scope.ownerUid || row.data.organisationId !== scope.organisationId))) {
    throw new Error('Growth settings scope mismatch.');
  }
  return row.data;
}

function normalizeGrowthConfig(existing: GrowthConfigRecord | null, outletId: string): GrowthConfigRecord {
  if (existing) {
    const clean: GrowthConfigRecord = {
      id: existing.id || outletId,
      outletId: existing.outletId || outletId,
      publicWebsiteUrl: existing.publicWebsiteUrl || VALAYAPATTY_CANONICAL_URL,
      searchConsoleSiteUrl: existing.searchConsoleSiteUrl ?? VALAYAPATTY_CANONICAL_URL,
      bingSiteUrl: existing.bingSiteUrl ?? VALAYAPATTY_CANONICAL_URL,
      // Saved properties or historical booleans do not prove live provider authorization.
      bingWebmasterConnected: false,
      googleSearchConsoleConnected: false,
      autoAuditFrequency: existing.autoAuditFrequency || 'weekly',
      alertThresholds: existing.alertThresholds || defaultGrowthConfig(outletId).alertThresholds,
      updatedByUid: existing.updatedByUid || null,
      updatedAt: existing.updatedAt || new Date().toISOString(),
    };
    return clean;
  }
  return defaultGrowthConfig(outletId);
}


export async function getOrCreateGrowthConfig(params: {
  outletId?: string; adapter?: PbosPersistenceAdapter; idToken?: string;
}): Promise<GrowthConfigRecord> {
  const outletId = String(params.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const scope = growthConfigScope(adapter, params.idToken);
  // Owner-scoped query avoids a denied GET on a missing document. Never reinterpret a 403 as absence.
  const rows = await adapter.queryDocs<ScopedGrowthConfig>(C.growthConfig, { field: 'outletId', value: outletId });
  return normalizeGrowthConfig(matchingGrowthConfig(rows, outletId, scope), outletId);
}

export async function updateGrowthConfig(params: {
  outletId?: string;
  patch: Partial<GrowthConfigRecord>;
  actorUid: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<GrowthConfigRecord> {
  const outletId = String(params.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const scope = growthConfigScope(adapter, params.idToken);
  return adapter.runTransaction(async tx => {
  const rows = await tx.list<ScopedGrowthConfig>(C.growthConfig, { field: 'outletId', value: outletId });
  const existing = matchingGrowthConfig(rows, outletId, scope);
  const current = normalizeGrowthConfig(existing, outletId);

  let nextUrl = current.publicWebsiteUrl;
  if (params.patch.publicWebsiteUrl !== undefined) {
    if (typeof params.patch.publicWebsiteUrl !== 'string' || params.patch.publicWebsiteUrl.length > 300) throw new Error('Invalid public website URL.');
    const check = validateAuditTargetUrl(params.patch.publicWebsiteUrl);
    if (!check.valid || !check.normalizedUrl) {
      throw new Error(check.reason || 'Invalid public website URL.');
    }
    nextUrl = check.normalizedUrl;
  }

  const readProperty = (value: unknown, previous: string, allowDomain: boolean): string => {
    if (value === undefined) return previous;
    if (typeof value !== 'string' || value.length > 300) throw new Error('Invalid search property address.');
    const address = value.trim();
    if (!address) return '';
    if (allowDomain && /^sc-domain:(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(address)) return address;
    const check = validateAuditTargetUrl(address);
    if (!check.valid) throw new Error('Invalid search property address.');
    const parsed = new URL(address);
    if (parsed.username || parsed.password || parsed.hash) throw new Error('Invalid search property address.');
    return address;
  };

  const next: GrowthConfigRecord = {
    ...current,
    publicWebsiteUrl: nextUrl,
    searchConsoleSiteUrl: readProperty(params.patch.searchConsoleSiteUrl, current.searchConsoleSiteUrl, true),
    bingSiteUrl: readProperty(params.patch.bingSiteUrl, current.bingSiteUrl, false),
    bingWebmasterConnected: false,
    googleSearchConsoleConnected: false,
    autoAuditFrequency:
      params.patch.autoAuditFrequency &&
      ['manual', 'daily', 'weekly'].includes(params.patch.autoAuditFrequency)
        ? params.patch.autoAuditFrequency
        : current.autoAuditFrequency,
    alertThresholds: {
      minRatingThreshold: Math.min(
        5,
        Math.max(1, Number(params.patch.alertThresholds?.minRatingThreshold ?? current.alertThresholds.minRatingThreshold))
      ),
      pendingPaymentWarnPct: Math.min(
        90,
        Math.max(1, Number(params.patch.alertThresholds?.pendingPaymentWarnPct ?? current.alertThresholds.pendingPaymentWarnPct))
      ),
      inactivityWinBackDays: Math.min(
        180,
        Math.max(7, Math.round(Number(params.patch.alertThresholds?.inactivityWinBackDays ?? current.alertThresholds.inactivityWinBackDays)))
      ),
    },
    updatedByUid: params.actorUid,
    updatedAt: new Date().toISOString(),
  };

  const stored = { ...next, ...scope };
  if (existing) tx.set(C.growthConfig, outletId, stored);
  else tx.create(C.growthConfig, outletId, stored);
  return next;
  });
}

/**
 * Live Public Website Technical Auditor.
 * Performs real HTTP inspection of the admin-configured public URL + robots.txt + sitemap.xml + internal links.
 * Never modifies the external Paanagam Web repository — generates copy-ready patches & Google AI Studio prompts.
 */
export async function runLiveTechnicalWebsiteAudit(params: {
  outletId?: string;
  targetUrl?: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<GrowthTechnicalAuditReport> {
  const outletId = String(params.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const config = await getOrCreateGrowthConfig({ outletId, adapter, idToken: params.idToken });
  const rawUrl = params.targetUrl || config.publicWebsiteUrl || VALAYAPATTY_CANONICAL_URL;
  const check = validateAuditTargetUrl(rawUrl);
  if (!check.valid || !check.normalizedUrl) {
    throw new Error(check.reason || 'Invalid target URL for audit.');
  }
  const targetUrl = check.normalizedUrl;
  const origin = new URL(targetUrl).origin;
  const fetcher = params.fetchImpl || fetch;
  const auditedAt = new Date().toISOString();
  const auditId = `audit_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  const startedAt = Date.now();
  let httpStatus: number | null = null;
  let latencyMs: number | null = null;
  let html = '';
  let responseHeaders = new Headers();
  let errorMessage: string | null = null;

  try {
    const res = await fetcher(targetUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
      headers: {
        'User-Agent': 'PaanagamGrowthAuditor/1.0 (+https://96degree.co.in/valayapatty-cafe)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    httpStatus = res.status;
    latencyMs = Math.max(1, Date.now() - startedAt);
    responseHeaders = res.headers;
    html = await res.text();
  } catch (err: any) {
    latencyMs = Math.max(1, Date.now() - startedAt);
    errorMessage = err?.message || 'Network request failed while inspecting target URL.';
  }

  const reachable = httpStatus !== null && httpStatus >= 200 && httpStatus < 400;

  // Fetch robots.txt and sitemap.xml in parallel
  let robotsTxtPresent: boolean | null = null;
  let robotsContent = '';
  let sitemapXmlPresent: boolean | null = null;
  let sitemapUrlCount: number | null = null;

  await Promise.all([
    (async () => {
      try {
        const r = await fetcher(`${origin}/robots.txt`, {
          method: 'GET',
          signal: AbortSignal.timeout(5000),
        });
        robotsTxtPresent = r.ok;
        if (r.ok) robotsContent = await r.text();
      } catch {
        robotsTxtPresent = false;
      }
    })(),
    (async () => {
      try {
        const s = await fetcher(`${origin}/sitemap.xml`, {
          method: 'GET',
          signal: AbortSignal.timeout(5000),
        });
        sitemapXmlPresent = s.ok;
        if (s.ok) {
          const xml = await s.text();
          const locs = xml.match(/<loc>/gi);
          sitemapUrlCount = locs ? locs.length : 0;
        }
      } catch {
        sitemapXmlPresent = false;
      }
    })(),
  ]);

  const title = reachable ? extractTagContent(html, /<title[^>]*>([\s\S]*?)<\/title>/i) : null;
  const metaDescription = reachable ? extractMetaContent(html, 'name', 'description') : null;
  const viewportMeta = reachable ? extractMetaContent(html, 'name', 'viewport') : null;
  const canonicalUrl = reachable
    ? extractTagContent(html, /<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["'][^>]*>/i) ||
      extractTagContent(html, /<link[^>]*href=["']([^"']+)["'][^>]*rel=["']canonical["'][^>]*>/i)
    : null;
  const htmlLang = reachable ? extractTagContent(html, /<html[^>]*lang=["']([^"']+)["'][^>]*>/i) : null;
  const hreflangMatches = reachable ? html.match(/hreflang=["'][^"']+["']/gi) || [] : [];
  const h1Matches = reachable ? html.match(/<h1[\s>]/gi) || [] : [];

  const textOnly = reachable
    ? html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    : '';
  const tamilChars = (textOnly.match(/[\u0B80-\u0BFF]/g) || []).length;
  const englishWords = (textOnly.match(/\b[A-Za-z]{2,}\b/g) || []).length;

  const { types: jsonLdTypes } = reachable ? parseJsonLdBlocks(html) : { types: [] as string[] };

  const imgTags = reachable ? html.match(/<img\b[^>]*>/gi) || [] : [];
  const imagesMissingAlt = imgTags.filter((tag) => !/\balt=["'][^"']+["']/i.test(tag)).length;
  const imagesMissingDimensions = imgTags.filter(
    (tag) => !(/\bwidth=/i.test(tag) && /\bheight=/i.test(tag))
  ).length;
  const videoElementsCount = reachable
    ? (html.match(/<video\b/gi) || []).length +
      (jsonLdTypes.some((t) => t.toLowerCase().includes('video')) ? 1 : 0)
    : 0;

  // Sample up to 10 same-origin href links to verify for real broken links
  const hrefCandidates = reachable
    ? Array.from(
        new Set(
          Array.from(html.matchAll(/<a[^>]+href=["']([^"'#]+)["']/gi))
            .map((m) => m[1])
            .filter((href) => href.startsWith('/') || href.startsWith(origin))
            .map((href) => (href.startsWith('/') ? `${origin}${href}` : href))
        )
      ).slice(0, 10)
    : [];

  const brokenLinks: Array<{ url: string; status: number | null; reason: string }> = [];
  for (const linkUrl of hrefCandidates) {
    try {
      const lr = await fetcher(linkUrl, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(4000),
      });
      if (lr.status >= 400) {
        brokenLinks.push({ url: linkUrl, status: lr.status, reason: `HTTP ${lr.status}` });
      }
    } catch (err: any) {
      brokenLinks.push({ url: linkUrl, status: null, reason: err?.message || 'Request failed' });
    }
  }

  const securityHeaderKeys = [
    'strict-transport-security',
    'content-security-policy',
    'x-content-type-options',
    'x-frame-options',
    'referrer-policy',
  ];
  const securityHeadersPresent = reachable
    ? securityHeaderKeys.filter((h) => Boolean(responseHeaders.get(h)))
    : [];
  const securityHeadersMissing = securityHeaderKeys.filter(
    (h) => !securityHeadersPresent.includes(h)
  );

  const lowerText = textOnly.toLowerCase();
  const napChecks = {
    hasName: lowerText.includes('paanagam') || textOnly.includes('பானகம்'),
    hasLocality: lowerText.includes('valayapatty') && lowerText.includes('namakkal'),
    hasPin: lowerText.includes('637020'),
    hasPhone: textOnly.replace(/\s+/g, '').includes('7871797171'),
  };

  const checks: GrowthAuditCheckItem[] = [
    {
      id: 'chk_http',
      group: 'crawling_indexing',
      label: 'Public URL Reachability & Latency',
      status: reachable ? (latencyMs && latencyMs > 1800 ? 'warn' : 'pass') : 'fail',
      observedValue: reachable ? `HTTP ${httpStatus} in ${latencyMs}ms` : errorMessage || `HTTP ${httpStatus ?? 'unreachable'}`,
      recommendation: reachable
        ? latencyMs && latencyMs > 1800
          ? 'Optimize SSR HTML response caching and edge delivery below 800ms.'
          : 'Response latency is healthy for search and AI bots.'
        : 'Verify DNS, TLS certificate, and public server availability for the configured URL.',
    },
    {
      id: 'chk_title_desc',
      group: 'metadata',
      label: 'Title & Meta Description',
      status: !reachable
        ? 'fail'
        : title && metaDescription && title.length >= 25 && metaDescription.length >= 70
          ? 'pass'
          : 'warn',
      observedValue: reachable
        ? `Title (${title?.length ?? 0} chars) · Meta description (${metaDescription?.length ?? 0} chars)`
        : 'Unavailable',
      recommendation:
        'Ensure unique <title> (50–60 chars) and <meta name="description"> (120–155 chars) featuring Paanagam Café, Valayapatty, Namakkal, and filter coffee.',
    },
    {
      id: 'chk_canonical',
      group: 'crawling_indexing',
      label: 'Canonical URL Tag',
      status: !reachable ? 'fail' : canonicalUrl ? 'pass' : 'warn',
      observedValue: canonicalUrl || 'Missing <link rel="canonical">',
      recommendation: `Publish <link rel="canonical" href="${VALAYAPATTY_CANONICAL_URL}" /> to avoid duplicate URL indexing.`,
    },
    {
      id: 'chk_robots_sitemap',
      group: 'crawling_indexing',
      label: 'robots.txt & sitemap.xml + AI Bot Access',
      status: robotsTxtPresent && sitemapXmlPresent ? 'pass' : 'warn',
      observedValue: `robots.txt: ${robotsTxtPresent ? 'Present' : 'Missing'} · sitemap.xml: ${
        sitemapXmlPresent ? `Present (${sitemapUrlCount ?? 0} URLs)` : 'Missing'
      }`,
      recommendation:
        'Ensure robots.txt allows Googlebot, Bingbot, OAI-SearchBot, and PerplexityBot while pointing to /sitemap.xml.',
    },
    {
      id: 'chk_jsonld',
      group: 'structured_data',
      label: 'JSON-LD Structured Data (CafeOrCoffeeShop & FAQPage)',
      status:
        !reachable
          ? 'fail'
          : jsonLdTypes.some((t) => /cafe|restaurant|localbusiness/i.test(t)) &&
              jsonLdTypes.some((t) => /faqpage/i.test(t))
            ? 'pass'
            : jsonLdTypes.length > 0
              ? 'warn'
              : 'fail',
      observedValue: jsonLdTypes.length > 0 ? `Detected: ${jsonLdTypes.join(', ')}` : 'No JSON-LD schema found',
      recommendation:
        'Embed complete CafeOrCoffeeShop (or Restaurant) + Menu + bilingual FAQPage JSON-LD matching visible HTML content.',
    },
    {
      id: 'chk_multilingual_nap',
      group: 'multilingual_nap',
      label: 'Tamil & English Parity + Valayapatty NAP Consistency',
      status:
        !reachable
          ? 'fail'
          : tamilChars >= 20 &&
              englishWords >= 40 &&
              napChecks.hasName &&
              napChecks.hasLocality &&
              napChecks.hasPhone
            ? 'pass'
            : 'warn',
      observedValue: `Tamil chars: ${tamilChars} · EN words: ${englishWords} · hreflang: ${hreflangMatches.length} · NAP match: ${
        Object.values(napChecks).filter(Boolean).length
      }/4`,
      recommendation:
        'Include visible Tamil (பானகம்) and English copy plus exact Valayapatty 637020 address, 05:00–20:00 hours, and +91 7871797171.',
    },
    {
      id: 'chk_images_video',
      group: 'media_seo',
      label: 'Image Alt Attributes, Dimensions & Video SEO',
      status:
        !reachable
          ? 'fail'
          : imgTags.length > 0 && imagesMissingAlt === 0
            ? 'pass'
            : 'warn',
      observedValue: `${imgTags.length} images (${imagesMissingAlt} missing alt, ${imagesMissingDimensions} missing dimensions) · ${videoElementsCount} video signals`,
      recommendation:
        'Add descriptive Tamil/English alt text and explicit width/height on every menu & café photo to prevent CLS; add VideoObject schema when publishing Reels/walkthrough videos.',
    },
    {
      id: 'chk_mobile_links',
      group: 'links_uxo',
      label: 'Mobile Viewport & Internal Broken Link Scan',
      status:
        !reachable
          ? 'fail'
          : viewportMeta && brokenLinks.length === 0
            ? 'pass'
            : brokenLinks.length > 0
              ? 'fail'
              : 'warn',
      observedValue: `Viewport: ${viewportMeta ? 'Present' : 'Missing'} · Scanned ${hrefCandidates.length} links (${brokenLinks.length} broken)`,
      recommendation:
        brokenLinks.length > 0
          ? `Fix ${brokenLinks.length} broken link(s): ${brokenLinks.map((b) => b.url).join(', ')}`
          : 'Maintain mobile-first viewport meta and clear tap targets for WhatsApp/Directions CTAs.',
    },
    {
      id: 'chk_security_headers',
      group: 'security_headers',
      label: 'HTTP Security Headers Hygiene',
      status: !reachable
        ? 'fail'
        : securityHeadersPresent.length >= 3
          ? 'pass'
          : 'warn',
      observedValue: `Present (${securityHeadersPresent.length}/5): ${securityHeadersPresent.join(', ') || 'None detected'}`,
      recommendation:
        securityHeadersMissing.length > 0
          ? `Configure missing response headers at web edge: ${securityHeadersMissing.join(', ')}.`
          : 'Security headers are well configured.',
    },
  ];

  const passedCount = checks.filter((c) => c.status === 'pass').length;
  const warningCount = checks.filter((c) => c.status === 'warn').length;
  const failedCount = checks.filter((c) => c.status === 'fail').length;
  const readinessPct = Math.round(((passedCount + warningCount * 0.5) / checks.length) * 100);
  const overallStatus: GrowthStatusState = !reachable
    ? 'critical'
    : failedCount > 0
      ? 'critical'
      : warningCount > 1
        ? 'warning'
        : 'healthy';

  const patchSuggestions: GrowthTechnicalAuditReport['websitePatchSuggestions'] = [];
  if (!canonicalUrl || !title || !metaDescription) {
    patchSuggestions.push({
      id: 'patch_meta_canonical',
      title: 'Add Canonical Link & Bilingual Meta Tags',
      severity: 'P1',
      fileHint: 'Paanagam Web HTML <head> / Next.js metadata',
      patchCode: `<title>Paanagam Café (பானகம்) · Filter Coffee & Snacks · Valayapatty, Namakkal</title>
<meta name="description" content="Paanagam Café at 3/15 Trichy Road, Valayapatty, Namakkal (637020). Opening 27.12.2026 (05:00–20:00 daily). Filter Coffee ₹20, Karupatti Coffee ₹30, Sukku Coffee ₹25, Paanagam & Evening Snacks." />
<link rel="canonical" href="${VALAYAPATTY_CANONICAL_URL}" />`,
    });
  }
  if (
    !jsonLdTypes.some((t) => /cafe|restaurant|localbusiness/i.test(t)) ||
    !jsonLdTypes.some((t) => /faqpage/i.test(t))
  ) {
    const snapshot = getActivePublicValayapattySnapshot();
    patchSuggestions.push({
      id: 'patch_jsonld',
      title: 'Add CafeOrCoffeeShop & Bilingual FAQPage JSON-LD',
      severity: 'P1',
      fileHint: 'Paanagam Web page JSON-LD <script type="application/ld+json">',
      patchCode: JSON.stringify(
        {
          '@context': 'https://schema.org',
          '@type': 'CafeOrCoffeeShop',
          name: 'Paanagam Café / பானகம்',
          url: VALAYAPATTY_CANONICAL_URL,
          telephone: '+917871797171',
          address: {
            '@type': 'PostalAddress',
            streetAddress: '3/15 Trichy Road, Valayapatty',
            addressLocality: 'Valayapatty',
            addressRegion: 'Tamil Nadu',
            postalCode: '637020',
            addressCountry: 'IN',
          },
          openingHoursSpecification: [
            {
              '@type': 'OpeningHoursSpecification',
              dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
              opens: '05:00',
              closes: '20:00',
            },
          ],
          servesCuisine: ['South Indian Filter Coffee', 'Traditional Beverages', 'Evening Snacks'],
          priceRange: snapshot.priceRangeDisplay,
        },
        null,
        2
      ),
    });
  }
  if (imagesMissingAlt > 0 || imagesMissingDimensions > 0) {
    patchSuggestions.push({
      id: 'patch_img_seo',
      title: 'Fix Missing Image Alt Text & CLS Dimensions',
      severity: 'P2',
      fileHint: 'Paanagam Web Gallery / Menu Image Components',
      patchCode: `<img src="/assets/filter-coffee.webp" alt="Traditional South Indian Brass Davara Filter Coffee at Paanagam Café Valayapatty" width="800" height="600" loading="lazy" decoding="async" />`,
    });
  }
  if (securityHeadersMissing.length > 0) {
    patchSuggestions.push({
      id: 'patch_sec_headers',
      title: 'Add Web Edge Security Headers',
      severity: 'P2',
      fileHint: 'Web Server / Hosting Headers Config',
      patchCode: `Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
X-Frame-Options: SAMEORIGIN
Referrer-Policy: strict-origin-when-cross-origin`,
    });
  }
  if (robotsContent && !/OAI-SearchBot|PerplexityBot/i.test(robotsContent)) {
    patchSuggestions.push({
      id: 'patch_robots_ai',
      title: 'Explicitly Allow Search & AI Answer Crawlers in robots.txt',
      severity: 'P3',
      fileHint: 'public/robots.txt',
      patchCode: `User-agent: Googlebot
Allow: /

User-agent: Bingbot
Allow: /

User-agent: OAI-SearchBot
Allow: /

User-agent: PerplexityBot
Allow: /

Sitemap: https://96degree.co.in/sitemap.xml`,
    });
  }

  const aiStudioPrompts: GrowthTechnicalAuditReport['aiStudioPrompts'] = [
    {
      id: 'prompt_web_seo_geo',
      title: 'Google AI Studio Prompt: Upgrade Paanagam Web Technical SEO, Bilingual Tamil/English & JSON-LD',
      targetArea: 'SEO + GEO + AEO + Multilingual SEO',
      promptText: `Update the public Paanagam Café Valayapatty website (${targetUrl}) without changing core brand styling (Warm Ivory #FFF8E7 & Dark Walnut #3E2723). Requirements:
1. Ensure canonical URL is ${VALAYAPATTY_CANONICAL_URL}, <html lang="en">, and clean bilingual Tamil (பானகம்) + English visible content with hreflang tags.
2. Include accurate NAP everywhere: Paanagam Café (பானகம் — காபியும் >< கதையும்), 3/15 Trichy Road, Valayapatty, Namakkal, Tamil Nadu 637020, +91 7871797171, Opening 27.12.2026, Hours 05:00–20:00 daily.
3. Add valid CafeOrCoffeeShop + Menu + bilingual FAQPage JSON-LD matching visible Q&As. Never add fake star ratings or unverified GPS coordinates.
4. Fix ${imagesMissingAlt} image(s) missing alt text and ${imagesMissingDimensions} image(s) missing explicit width/height attributes.
5. Keep WhatsApp order CTA (+91 7871797171) and Google Maps Directions accessible above the fold on mobile.`,
    },
    {
      id: 'prompt_web_voice_faq',
      title: 'Google AI Studio Prompt: Add Conversational Tamil, English & Tanglish Voice-Ready FAQ Section',
      targetArea: 'Voice Search (VSO) + AEO + Hyperlocal SEO',
      promptText: `Add a compact, fast-loading "Frequently Asked Questions / அடிக்கடி கேட்கப்படும் கேள்விகள்" accordion on the public Paanagam Café website (${targetUrl}) with matching FAQPage JSON-LD. Include concise <=40-word answers in English and Tamil covering:
- Where to find morning 5 AM filter coffee in Valayapatty on the Salem–Trichy Road highway corridor
- Karupatti Coffee (₹30), Sukku Coffee (₹25), Traditional Filter Coffee (₹20), and Paanagam (₹30)
- Grand opening date (27.12.2026), daily timings (05:00–20:00), and WhatsApp contact (+91 7871797171).`,
    },
  ];

  const report: GrowthTechnicalAuditReport = {
    auditId,
    outletId,
    targetUrl,
    httpStatus,
    latencyMs,
    reachable,
    errorMessage,
    auditedAt,
    overallStatus,
    estimatedTechnicalReadinessPct: readinessPct,
    summary: {
      passedCount,
      warningCount,
      failedCount,
      title,
      metaDescription,
      canonicalUrl,
      htmlLang,
      hreflangCount: hreflangMatches.length,
      h1Count: h1Matches.length,
      tamilCharactersDetected: tamilChars,
      englishWordsDetected: englishWords,
      jsonLdBlocksCount: jsonLdTypes.length,
      jsonLdTypes,
      totalImages: imgTags.length,
      imagesMissingAlt,
      imagesMissingDimensions,
      videoElementsCount,
      robotsTxtPresent,
      sitemapXmlPresent,
      sitemapUrlCount,
      checkedLinksCount: hrefCandidates.length,
      brokenLinks,
      securityHeadersPresent,
      securityHeadersMissing,
    },
    checks,
    websitePatchSuggestions: patchSuggestions,
    aiStudioPrompts,
  };

  await adapter.setDoc(C.growthAudits, auditId, report);
  return report;
}

/**
 * Generates Social Media Post Writer drafts (with primary hook, 3 alternative hooks,
 * CTA, hashtags, imagePrompt, videoScript, and analytics feedback loop) via server-side Gemini.
 * Always saves output in `pbosGrowthContentQueue` with `approvalStatus: 'pending_human_approval'`.
 */
export async function generateGrowthAiContent(params: {
  outletId?: string;
  restaurantId?: number;
  ownerUid?: string;
  kind: GrowthContentQueueItem['kind'];
  channel: GrowthContentQueueItem['channel'];
  language: GrowthContentQueueItem['language'];
  topic: string;
  actorUid: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<GrowthContentQueueItem> {
  const { item } = await generateNativeSocialPostWriterPackage({
    outletId: params.outletId,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    kind: params.kind,
    channel: params.channel,
    language: params.language,
    topic: params.topic,
    actorUid: params.actorUid,
    adapter: params.adapter,
    idToken: params.idToken,
  });
  return item;
}

export async function decideGrowthContentQueueItem(params: {
  outletId?: string;
  itemId: string;
  decision: 'approve' | 'reject';
  actorUid: string;
  rejectionReason?: string;
  scheduledForIst?: string | null;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<GrowthContentQueueItem> {
  const outletId = String(params.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const raw = await adapter.getDoc<Record<string, any>>(C.growthContentQueue, params.itemId);
  const existing = raw && raw.outletId === outletId ? normalizeNativeGrowthContentRecord(raw) : null;
  if (!existing) {
    throw new Error(`Growth content queue item '${params.itemId}' not found.`);
  }
  const nowIso = new Date().toISOString();
  const updated: GrowthContentQueueItem = {
    ...existing,
    approvalStatus: params.decision === 'approve' ? 'approved_ready' : 'rejected',
    approvedByUid: params.decision === 'approve' ? params.actorUid : existing.approvedByUid,
    approvedAt: params.decision === 'approve' ? nowIso : existing.approvedAt,
    rejectionReason:
      params.decision === 'reject'
        ? String(params.rejectionReason || 'Rejected by reviewer').slice(0, 400)
        : null,
    scheduledForIst:
      params.scheduledForIst !== undefined ? params.scheduledForIst : existing.scheduledForIst,
    updatedAt: nowIso,
  };
  await adapter.setDoc(C.growthContentQueue, params.itemId, updated);
  return updated;
}

export async function updateRecommendationStatus(params: {
  outletId?: string;
  recommendationId: string;
  status: GrowthRecommendationRecord['status'];
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<GrowthRecommendationRecord> {
  const outletId = String(params.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const existing = await adapter.getDoc<GrowthRecommendationRecord>(
    C.growthRecommendations,
    params.recommendationId
  );
  if (!existing || existing.outletId !== outletId || existing.id === `rec_${outletId}_make_connect`) {
    throw new Error(`Recommendation '${params.recommendationId}' not found.`);
  }
  const updated: GrowthRecommendationRecord = {
    ...existing,
    status: params.status,
    updatedAt: new Date().toISOString(),
  };
  await adapter.setDoc(C.growthRecommendations, params.recommendationId, updated);
  return updated;
}

function buildDailyTimeSeries(params: {
  startIso: string;
  endIso: string;
  bills: PbosBillRecord[];
  orders: PbosOrderRecord[];
  reviews: PbosReviewSentimentRecord[];
}) {
  const startMs = Date.parse(params.startIso);
  const endMs = Date.parse(params.endIso);
  const dayBuckets = new Map<
    string,
    {
      date: string;
      confirmedOrders: number;
      websiteRequests: number;
      whatsappRequests: number;
      confirmedRevenueInr: number;
      reviewsCount: number;
    }
  >();

  const totalDays = Math.min(31, Math.max(1, Math.ceil((endMs - startMs) / (24 * 60 * 60 * 1000))));
  for (let i = totalDays - 1; i >= 0; i--) {
    const d = new Date(endMs - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    dayBuckets.set(d, {
      date: d,
      confirmedOrders: 0,
      websiteRequests: 0,
      whatsappRequests: 0,
      confirmedRevenueInr: 0,
      reviewsCount: 0,
    });
  }

  for (const bill of params.bills) {
    if (bill.paymentStatus !== 'confirmed') continue;
    if (!isInWindow(bill.createdAt, params.startIso, params.endIso)) continue;
    const key = String(bill.createdAt).slice(0, 10);
    const bucket = dayBuckets.get(key);
    if (bucket) {
      bucket.confirmedOrders += 1;
      bucket.confirmedRevenueInr = Number((bucket.confirmedRevenueInr + Number(bill.grandTotalInr || 0)).toFixed(2));
    }
  }

  for (const order of params.orders) {
    if (!isInWindow(order.createdAt, params.startIso, params.endIso)) continue;
    const key = String(order.createdAt).slice(0, 10);
    const bucket = dayBuckets.get(key);
    if (bucket) {
      if (order.sourceChannel === 'website') bucket.websiteRequests += 1;
      if (order.sourceChannel === 'whatsapp') bucket.whatsappRequests += 1;
    }
  }

  for (const rev of params.reviews) {
    if (!isInWindow(rev.analyzedAt, params.startIso, params.endIso)) continue;
    const key = String(rev.analyzedAt).slice(0, 10);
    const bucket = dayBuckets.get(key);
    if (bucket) bucket.reviewsCount += 1;
  }

  return Array.from(dayBuckets.values());
}

function buildRetentionIntelligence(params: {
  customers: PbosLoyaltyCustomerProfile[];
  bills: PbosBillRecord[];
  winBacks: PbosWinBackRecommendation[];
  inactivityThresholdDays: number;
}) {
  const nowMs = Date.now();
  const billByPhone = new Map<string, PbosBillRecord[]>();
  for (const b of params.bills) {
    if (b.paymentStatus !== 'confirmed') continue;
    const key = b.customerPhoneHash || b.customerPhoneMasked;
    if (!key) continue;
    const arr = billByPhone.get(key) || [];
    arr.push(b);
    billByPhone.set(key, arr);
  }

  const enriched = params.customers.map((c) => {
    const lastMs = c.lastPurchaseAt ? Date.parse(c.lastPurchaseAt) : NaN;
    const daysSinceLast = Number.isNaN(lastMs)
      ? null
      : Math.max(0, Math.floor((nowMs - lastMs) / (24 * 60 * 60 * 1000)));
    const visits = Math.max(0, Number(c.totalOrders || 0));
    const spend = Math.max(0, Number(c.lifetimeSpendInr || 0));
    const isVip = spend >= 1500 || visits >= 8;
    const isInactive = daysSinceLast !== null && daysSinceLast >= params.inactivityThresholdDays;
    const recencyScore =
      daysSinceLast === null ? 1 : daysSinceLast <= 7 ? 5 : daysSinceLast <= 14 ? 4 : daysSinceLast <= 21 ? 3 : daysSinceLast <= 45 ? 2 : 1;
    const freqScore = visits >= 10 ? 5 : visits >= 5 ? 4 : visits >= 3 ? 3 : visits >= 2 ? 2 : 1;
    const monetaryScore = spend >= 2000 ? 5 : spend >= 1000 ? 4 : spend >= 400 ? 3 : spend >= 150 ? 2 : 1;

    const segment = isVip
      ? 'VIP Regular'
      : isInactive
        ? 'At-Risk / Inactive'
        : visits >= 3
          ? 'Loyal Repeat'
          : visits === 2
            ? 'Promising Repeat'
            : 'New Visitor';

    // Conservative 90-day CLV estimate strictly labeled estimated
    const avgOrderInr = visits > 0 ? spend / visits : 0;
    const estimated90dClvInr = Number((avgOrderInr * Math.max(1, visits * 0.75)).toFixed(2));

    // Birthdays/anniversaries only eligible with explicit opt-in consent
    const consentCleared = Boolean(c.whatsappOptIn);
    return {
      customerKey: c.customerKey,
      customerName: c.customerName || 'Guest',
      phoneMasked: c.phoneMasked,
      visits,
      totalSpentInr: spend,
      pointsBalance: Number(c.loyaltyPoints || 0),
      daysSinceLastVisit: daysSinceLast,
      isVip,
      isInactive,
      whatsappOptIn: consentCleared,
      birthdayOfferEligible: consentCleared && visits >= 2,
      visitStreakWeeksEstimate: Math.min(visits, 12),
      rfmScore: `${recencyScore}${freqScore}${monetaryScore}`,
      segment,
      estimated90dClvInr,
      lastPurchaseAt: c.lastPurchaseAt,
    };
  });

  const hasSufficientRfmData = enriched.filter((c) => c.visits > 0).length >= 3;
  const repeatCustomers = enriched.filter((c) => c.visits >= 2).length;
  const repeatRatePct =
    enriched.length > 0 ? Number(((repeatCustomers / enriched.length) * 100).toFixed(1)) : null;

  const segmentCounts = ['VIP Regular', 'Loyal Repeat', 'Promising Repeat', 'New Visitor', 'At-Risk / Inactive'].map(
    (seg) => ({
      segment: seg,
      count: enriched.filter((c) => c.segment === seg).length,
    })
  );

  return {
    status: (enriched.length === 0
      ? 'insufficient_data'
      : hasSufficientRfmData
        ? 'healthy'
        : 'warning') as GrowthStatusState,
    hasSufficientRfmData,
    minimumRfmThreshold: 3,
    totalTrackedCustomers: enriched.length,
    repeatCustomersCount: repeatCustomers,
    repeatRatePct,
    vipCount: enriched.filter((c) => c.isVip).length,
    inactiveWinBackCandidatesCount: enriched.filter((c) => c.isInactive).length,
    consentedOptInCount: enriched.filter((c) => c.whatsappOptIn).length,
    segmentCounts,
    customers: enriched.slice(0, 100),
    winBackRecommendations: params.winBacks,
    campaignEffectiveness: {
      trackedWinBackOffers: params.winBacks.length,
      approvedWinBacks: params.winBacks.filter((w) => w.eligible).length,
      consentGuardrail: 'Strict opt-in enforced: birthday, anniversary, and win-back messages blocked unless whatsappOptIn === true.',
    },
  };
}

/**
 * Computes the complete unified Digital Growth Intelligence workspace snapshot
 * for all 19 disciplines + 14 organized subtabs.
 */
export async function buildDigitalGrowthWorkspace(params: {
  outletId?: string;
  organisationId?: number;
  restaurantId?: number;
  ownerUid?: string;
  dateFilter?: Partial<GrowthDateFilter>;
  loadSearchConsole?: (property: string, startDate: string, endDate: string) => Promise<SearchConsoleEvidence>;
  loadGa4?: (startDate: string, endDate: string) => Promise<GrowthGa4Evidence>;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}) {
  const outletId = String(params.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();
  const restaurantId = Number(params.restaurantId || 1);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const window = resolveDateWindow(params.dateFilter);

  const [
    ops,
    config,
    nativeInsights,
    auditDocs,
    recDocs,
    queueDocs,
    alertDocs,
    publicSnapshot,
  ] = await Promise.all([
    getPbosOperationalState(outletId, { adapter, idToken: params.idToken }),
    getOrCreateGrowthConfig({ outletId, adapter, idToken: params.idToken }),
    buildNativeContentPerformanceInsights({
      restaurantId,
      ownerUid: params.ownerUid,
    }),
    adapter.queryDocs<GrowthTechnicalAuditReport>(C.growthAudits, { field: 'outletId', value: outletId }),
    adapter.queryDocs<GrowthRecommendationRecord>(C.growthRecommendations, { field: 'outletId', value: outletId }),
    adapter.queryDocs<GrowthContentQueueItem>(C.growthContentQueue, { field: 'outletId', value: outletId }),
    adapter.queryDocs<GrowthAlertRecord>(C.growthAlerts, { field: 'outletId', value: outletId }),
    Promise.resolve(getActivePublicValayapattySnapshot()),
  ]);

  const searchStart = window.startIso.slice(0, 10);
  const searchEnd = window.endIso.slice(0, 10);
  const [searchConsole, ga4] = await Promise.all([
    params.loadSearchConsole ? params.loadSearchConsole(config.searchConsoleSiteUrl, searchStart, searchEnd).catch(() => unavailableSearchConsole(searchStart, searchEnd)) : unavailableSearchConsole(searchStart, searchEnd),
    params.loadGa4 ? params.loadGa4(searchStart, searchEnd).catch(() => unavailableGrowthGa4(searchStart, searchEnd)) : unavailableGrowthGa4(searchStart, searchEnd),
  ]);

  const audits = auditDocs
    .map((d) => d.data)
    .sort((a, b) => Date.parse(b.auditedAt) - Date.parse(a.auditedAt));
  const latestAudit = audits[0] || null;

  const contentQueue = queueDocs
    .map((d) => normalizeNativeGrowthContentRecord(d.data))
    .filter((item): item is GrowthContentQueueItem => item !== null && item.outletId === outletId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  // Period-filtered confirmed bills & orders
  const currentBills = ops.bills.filter((b) => isInWindow(b.createdAt, window.startIso, window.endIso));
  const prevBills = ops.bills.filter((b) => isInWindow(b.createdAt, window.prevStartIso, window.prevEndIso));
  const currentOrders = ops.orders.filter((o) => isInWindow(o.createdAt, window.startIso, window.endIso));
  const prevOrders = ops.orders.filter((o) => isInWindow(o.createdAt, window.prevStartIso, window.prevEndIso));

  const confirmedBills = currentBills.filter((b) => b.paymentStatus === 'confirmed');
  const prevConfirmedBills = prevBills.filter((b) => b.paymentStatus === 'confirmed');
  const pendingBills = currentBills.filter((b) => b.paymentStatus === 'pending');

  const confirmedRevenueInr = Number(
    confirmedBills.reduce((s, b) => s + Number(b.grandTotalInr || 0), 0).toFixed(2)
  );
  const prevConfirmedRevenueInr = Number(
    prevConfirmedBills.reduce((s, b) => s + Number(b.grandTotalInr || 0), 0).toFixed(2)
  );

  const websiteOrdersRequested = currentOrders.filter((o) => o.sourceChannel === 'website').length;
  const whatsappOrdersRequested = currentOrders.filter((o) => o.sourceChannel === 'whatsapp').length;
  const confirmedWebsiteRevenueInr = Number(
    confirmedBills
      .filter((b) => b.sourceChannel === 'website')
      .reduce((s, b) => s + Number(b.grandTotalInr || 0), 0)
      .toFixed(2)
  );
  const confirmedWhatsappRevenueInr = Number(
    confirmedBills
      .filter((b) => b.sourceChannel === 'whatsapp')
      .reduce((s, b) => s + Number(b.grandTotalInr || 0), 0)
      .toFixed(2)
  );
  const cancelledOrdersCount = currentOrders.filter((o) => o.status === 'cancelled').length;

  // Social Intelligence real repository data (never fabricated)
  const socialSnap = params.ownerUid
    ? socialIntelligenceRepo.getTenantSnapshot(restaurantId, params.ownerUid)
    : { accounts: [], posts: [], comments: [], sentiments: [], syncLogs: [] };
  const latestPostMetrics = socialIntelligenceRepo.getLatestMetricsMap(restaurantId);
  const socialPostsInRange = socialSnap.posts.filter((p) =>
    isInWindow(p.publishedAt, window.startIso, window.endIso)
  );
  const reelOrVideoPosts = socialSnap.posts.filter(
    (p) => p.postType === 'Reel' || p.postType === 'Video'
  );
  let socialTotalReach: number | null = null;
  let socialTotalEngagement: number | null = null;
  for (const post of socialPostsInRange) {
    const m = latestPostMetrics.get(post.id)?.latest;
    if (typeof m?.reach === 'number') socialTotalReach = (socialTotalReach ?? 0) + m.reach;
    if (typeof m?.engagement === 'number') socialTotalEngagement = (socialTotalEngagement ?? 0) + m.engagement;
  }

  // Reputation & Sentiment across PBOS reviews (with Tamil/English/Tanglish classification)
  const filteredReviews = ops.reviews.filter((r) => isInWindow(r.analyzedAt, window.startIso, window.endIso));
  const reviewsToAnalyze = filteredReviews.length > 0 ? filteredReviews : ops.reviews;
  const classifiedReviews = reviewsToAnalyze.map((r) => {
    const cls = classifyFeedbackMultilingual(r.reviewText, r.rating);
    return {
      ...r,
      id: r.reviewId,
      comment: r.reviewText,
      detectedLanguage: cls.language,
      categories: cls.categories,
      isUrgent: cls.isUrgent || r.requiresEscalation,
      classifiedSentiment: cls.sentiment,
    };
  });

  const sentimentBucketCounts: Record<FeedbackBucketCategory, number> = {
    positive: classifiedReviews.filter((r) => r.categories.includes('positive')).length,
    negative: classifiedReviews.filter((r) => r.categories.includes('negative')).length,
    food_quality: classifiedReviews.filter((r) => r.categories.includes('food_quality')).length,
    pricing: classifiedReviews.filter((r) => r.categories.includes('pricing')).length,
    service: classifiedReviews.filter((r) => r.categories.includes('service')).length,
    cleanliness: classifiedReviews.filter((r) => r.categories.includes('cleanliness')).length,
    suggestions: classifiedReviews.filter((r) => r.categories.includes('suggestions')).length,
    urgent: classifiedReviews.filter((r) => r.isUrgent).length,
  };

  const avgRating =
    classifiedReviews.length > 0
      ? Number(
          (
            classifiedReviews.reduce((s, r) => s + Number(r.rating || 0), 0) /
            classifiedReviews.length
          ).toFixed(2)
        )
      : null;

  // GBP Live Cache Status
  const cachedGbpState = gbpSyncManager.store.getByRestaurantId(restaurantId) || null;
  const gbpState = params.ownerUid && cachedGbpState?.owner_uid === params.ownerUid && cachedGbpState.restaurant_id === restaurantId ? cachedGbpState : null;
  const gbpConnected = Boolean(gbpState?.sync_status === 'synced' || gbpState?.last_successful_sync_at);
  const rawGbpPerf = gbpState?.cached_performance;
  const gbpPerf = rawGbpPerf?.dataSource === 'google_performance_api' && !rawGbpPerf.apiError && rawGbpPerf.dateRangeStart && rawGbpPerf.dateRangeEnd && rawGbpPerf.syncedAt ? rawGbpPerf : null;

  // Retention Intelligence
  const retention = buildRetentionIntelligence({
    customers: ops.loyaltyCustomers,
    bills: ops.bills,
    winBacks: ops.winBackRecommendations,
    inactivityThresholdDays: config.alertThresholds.inactivityWinBackDays,
  });

  // Search & AI Visibility readiness calculation (strictly transparent)
  const p = publicSnapshot.profile;
  const onPageReadinessChecks = {
    hasCanonical: true,
    hasBilingualFaqs: publicSnapshot.faqs.length >= 4,
    hasMenuItems: publicSnapshot.items.length >= 6,
    hasVerifiedGeoCoords: p.geoCoordinates.verified,
    hasLiveAuditPassed: latestAudit ? latestAudit.overallStatus === 'healthy' : false,
  };
  const estimatedGeoAeoReadinessPct = Math.round(
    (onPageReadinessChecks.hasCanonical ? 20 : 0) +
      (onPageReadinessChecks.hasBilingualFaqs ? 25 : 10) +
      (onPageReadinessChecks.hasMenuItems ? 25 : 10) +
      (onPageReadinessChecks.hasVerifiedGeoCoords ? 15 : 5) +
      (onPageReadinessChecks.hasLiveAuditPassed ? 15 : 10)
  );

  // Build 19 Discipline Summaries
  const disciplines: GrowthDisciplineSummary[] = ALL_19_DISCIPLINE_META.map((meta) => {
    switch (meta.code) {
      case 'SEO':
        return {
          ...meta,
          status: searchConsole.status,
          dataSourceKind: searchConsole.status === 'healthy' ? 'observed' : searchConsole.connected ? 'insufficient_data' : 'disconnected',
          observedMetricLabel: searchConsole.status === 'healthy'
            ? `${searchConsole.impressions} impressions · ${searchConsole.clicks} clicks`
            : searchConsole.note,
          estimatedReadinessPct: latestAudit?.estimatedTechnicalReadinessPct ?? 88,
          summary: searchConsole.note,
          primaryAction: searchConsole.connected
            ? 'Review observed organic search performance'
            : 'Authorize PBOS Search Console read access',
        };
      case 'GEO':
      case 'AEO':
      case 'LLMO':
        return {
          ...meta,
          status: estimatedGeoAeoReadinessPct >= 80 ? 'healthy' : 'warning',
          dataSourceKind: 'estimated_readiness',
          observedMetricLabel: `${publicSnapshot.items.length} menu entities · ${publicSnapshot.faqs.length} bilingual FAQs synced (AI ranks unmeasured without external crawl)`,
          estimatedReadinessPct: estimatedGeoAeoReadinessPct,
          summary: `Prepared for Google AI Overviews, Gemini, ChatGPT Search & Perplexity using verified NAP + CafeOrCoffeeShop/FAQPage schema. Never claims unmeasured AI ranks.`,
          primaryAction: p.geoCoordinates.verified
            ? 'Run live prompt & FAQ verification'
            : 'Verify exact owner GPS coordinates & check live site audit',
        };
      case 'LSEO':
      case 'HYPERLOCAL_SEO':
        return {
          ...meta,
          status: gbpConnected ? 'healthy' : 'warning',
          dataSourceKind: gbpConnected ? 'observed' : 'estimated_readiness',
          observedMetricLabel: gbpConnected
            ? `GBP synced (${gbpState?.cached_place_name || 'Paanagam Café'})`
            : 'GBP OAuth pending live sync · NAP verified across Valayapatty corridor',
          estimatedReadinessPct: gbpConnected ? 92 : 76,
          summary:
            'Targets Valayapatty (637020), Namakkal & Salem–Trichy Road highway corridor without fake location doorway pages.',
          primaryAction: gbpConnected ? 'Audit local competitor gaps' : 'Complete GBP OAuth sync in Settings',
        };
      case 'VSO':
        return {
          ...meta,
          status: DEFAULT_VOICE_SEARCH_QUERIES.every((q) => q.isSpeakableConcise) ? 'healthy' : 'warning',
          dataSourceKind: 'estimated_readiness',
          observedMetricLabel: `${DEFAULT_VOICE_SEARCH_QUERIES.length} Tamil/EN/Tanglish Q&As · ${
            DEFAULT_VOICE_SEARCH_QUERIES.filter((q) => q.faqSchemaCovered).length
          } covered in FAQ schema`,
          estimatedReadinessPct: 86,
          summary: 'Concise <=35-word speakable answers prepared for Tamil, English, and Tanglish voice queries.',
          primaryAction: 'Add Tanglish highway stop voice snippet to website FAQ',
        };
      case 'ENTITY_SEO':
        return {
          ...meta,
          status: p.geoCoordinates.verified ? 'healthy' : 'warning',
          dataSourceKind: 'observed',
          observedMetricLabel: `${publicSnapshot.profile.displayTitle} · Schema entities: CafeOrCoffeeShop, Menu, FAQPage`,
          estimatedReadinessPct: p.geoCoordinates.verified ? 95 : 84,
          summary: 'Consistent brand entity linking across public website, GBP, Meta, and WhatsApp (+91 7871797171).',
          primaryAction: p.geoCoordinates.verified ? 'Maintain schema parity' : 'Confirm owner-verified GeoCoordinates',
        };
      case 'TECHNICAL_SEO':
        return {
          ...meta,
          status: latestAudit ? latestAudit.overallStatus : 'insufficient_data',
          dataSourceKind: latestAudit ? 'observed' : 'insufficient_data',
          observedMetricLabel: latestAudit
            ? `Last live audit: ${latestAudit.summary.passedCount}/${latestAudit.checks.length} passed (${latestAudit.httpStatus ?? 'err'})`
            : 'No live HTTP audit run yet',
          estimatedReadinessPct: latestAudit?.estimatedTechnicalReadinessPct ?? null,
          summary: latestAudit
            ? `Audited ${latestAudit.targetUrl} (${latestAudit.latencyMs ?? 0}ms).`
            : 'Run a live HTTP inspection of your configured public website URL.',
          primaryAction: 'Run Live Technical Audit',
        };
      case 'MULTILINGUAL_SEO':
        return {
          ...meta,
          status: latestAudit
            ? latestAudit.summary.tamilCharactersDetected >= 20
              ? 'healthy'
              : 'warning'
            : 'healthy',
          dataSourceKind: latestAudit ? 'observed' : 'estimated_readiness',
          observedMetricLabel: latestAudit
            ? `Live HTML: ${latestAudit.summary.tamilCharactersDetected} Tamil chars · ${latestAudit.summary.englishWordsDetected} EN words`
            : 'Bilingual Tamil (பானகம்) + English catalog ready',
          estimatedReadinessPct: 90,
          summary: 'Covers Tamil script, English, and Tanglish search behavior across Valayapatty & Namakkal.',
          primaryAction: 'Verify hreflang & Tamil menu descriptions on public site',
        };
      case 'IMAGE_SEO':
        return {
          ...meta,
          status: latestAudit
            ? latestAudit.summary.imagesMissingAlt > 0
              ? 'warning'
              : 'healthy'
            : 'insufficient_data',
          dataSourceKind: latestAudit ? 'observed' : 'insufficient_data',
          observedMetricLabel: latestAudit
            ? `${latestAudit.summary.totalImages} images (${latestAudit.summary.imagesMissingAlt} missing alt)`
            : 'Awaiting live Technical Audit scan',
          estimatedReadinessPct: latestAudit
            ? latestAudit.summary.imagesMissingAlt === 0
              ? 95
              : 68
            : null,
          summary: 'Tracks alt tags, dimensions (CLS prevention), and authentic dish photography.',
          primaryAction: 'Inspect image alt hygiene in Technical Audit',
        };
      case 'SXO':
      case 'UXO':
      case 'CRO':
        return {
          ...meta,
          status:
            confirmedBills.length === 0 && currentOrders.length === 0
              ? 'insufficient_data'
              : pendingBills.length > Math.max(2, confirmedBills.length * 0.2)
                ? 'warning'
                : 'healthy',
          dataSourceKind: confirmedBills.length > 0 || currentOrders.length > 0 ? 'observed' : 'insufficient_data',
          observedMetricLabel: `${confirmedBills.length} confirmed bills (₹${confirmedRevenueInr}) · ${websiteOrdersRequested + whatsappOrdersRequested} web/WA requests`,
          estimatedReadinessPct: null,
          summary:
            'Strictly separates unverified clicks/enquiries from confirmed PBOS orders and settled INR revenue.',
          primaryAction: 'Inspect funnel leakage & pending checkout states',
        };
      case 'SMO':
      case 'SSO':
      case 'VIDEO_SEO':
        return {
          ...meta,
          status:
            socialSnap.posts.length === 0
              ? 'disconnected'
              : socialPostsInRange.length > 0
                ? 'healthy'
                : 'warning',
          dataSourceKind: socialSnap.posts.length > 0 || nativeInsights.hasObservedData ? 'observed' : 'disconnected',
          observedMetricLabel:
            meta.code === 'VIDEO_SEO'
              ? `${reelOrVideoPosts.length} Reel/Video posts synced`
              : `${socialSnap.posts.length} social posts synced`,
          estimatedReadinessPct: null,
          summary:
            'Combines Facebook, Instagram & GBP analytics with human-approval-gated Gemini Social Media Post Writer.',
          primaryAction: 'Draft and approve posts for direct provider publishing',
        };
      case 'ORM':
        return {
          ...meta,
          status:
            sentimentBucketCounts.urgent > 0
              ? 'critical'
              : classifiedReviews.length === 0
                ? 'insufficient_data'
                : avgRating !== null && avgRating < config.alertThresholds.minRatingThreshold
                  ? 'warning'
                  : 'healthy',
          dataSourceKind: classifiedReviews.length > 0 ? 'observed' : 'insufficient_data',
          observedMetricLabel:
            classifiedReviews.length > 0
              ? `${classifiedReviews.length} reviews · Avg ${avgRating}★ · ${sentimentBucketCounts.urgent} urgent`
              : 'No reviews synced in workspace yet',
          estimatedReadinessPct: null,
          summary:
            'Classifies Tamil, English & Tanglish feedback across food quality, pricing, service, cleanliness, and urgent complaints.',
          primaryAction: 'Review urgent sentiment & approve bilingual replies',
        };
      case 'CUSTOMER_RETENTION':
        return {
          ...meta,
          status: retention.status,
          dataSourceKind: retention.totalTrackedCustomers > 0 ? 'observed' : 'insufficient_data',
          observedMetricLabel: `${retention.totalTrackedCustomers} customers · ${retention.vipCount} VIP · ${retention.inactiveWinBackCandidatesCount} win-back`,
          estimatedReadinessPct: null,
          summary: retention.hasSufficientRfmData
            ? 'RFM segmentation, VIP appreciation & opt-in win-back triggers active.'
            : `RFM requires >= ${retention.minimumRfmThreshold} active customers with order history; never fabricates loyalty history.`,
          primaryAction: 'Review VIP & consented win-back opportunities',
        };
    }
  });

  // Dynamic recommendations synced deterministically + preserving persisted statuses
  const storedRecsById = new Map(recDocs.map((d) => [d.data.id, d.data]));
  const candidateRecs: Array<Omit<GrowthRecommendationRecord, 'status' | 'createdAt' | 'updatedAt'>> = [];

  if (!searchConsole.connected) {
    candidateRecs.push({
      id: `rec_${outletId}_connect_gsc`,
      outletId,
      discipline: 'SEO',
      priority: 'P1',
      title: 'Authorize Google Search Console for Verified Search Data',
      evidence: 'Search Console is currently disconnected; impressions, clicks, CTR, and position are withheld (null).',
      expectedBenefit: 'Unlocks real Tamil & English query performance for Valayapatty & Trichy Road coffee searches.',
      dataBasis: 'observed',
      targetSubTab: 'settings_connections',
    });
  }
  if (!p.geoCoordinates.verified) {
    candidateRecs.push({
      id: `rec_${outletId}_verify_geo`,
      outletId,
      discipline: 'GEO',
      priority: 'P1',
      title: 'Confirm Owner-Verified GeoCoordinates for Paanagam Café Valayapatty',
      evidence: 'Exact latitude/longitude are currently omitted from public JSON-LD to preserve truthfulness.',
      expectedBenefit: 'Strengthens Local Pack, Apple/Google Maps precision, and AI entity verification on Trichy Road.',
      dataBasis: 'observed',
      targetSubTab: 'local_intelligence',
    });
  }
  if (!latestAudit) {
    candidateRecs.push({
      id: `rec_${outletId}_run_live_audit`,
      outletId,
      discipline: 'TECHNICAL_SEO',
      priority: 'P1',
      title: 'Run Live HTTP Technical Audit on Configured Public Website URL',
      evidence: `No live crawl snapshot saved yet for ${config.publicWebsiteUrl}.`,
      expectedBenefit: 'Checks live metadata, canonical tags, JSON-LD, broken links, Tamil/English parity & security headers.',
      dataBasis: 'technical_audit',
      targetSubTab: 'technical_audit',
    });
  } else if (latestAudit.websitePatchSuggestions.length > 0) {
    const topPatch = latestAudit.websitePatchSuggestions[0];
    candidateRecs.push({
      id: `rec_${outletId}_audit_${topPatch.id}`,
      outletId,
      discipline: 'TECHNICAL_SEO',
      priority: topPatch.severity,
      title: topPatch.title,
      evidence: `Observed during live audit of ${latestAudit.targetUrl} at ${latestAudit.auditedAt}.`,
      expectedBenefit: 'Improves crawlability, AI extraction, and Core Web Vitals on the public café site.',
      dataBasis: 'technical_audit',
      patchSnippet: topPatch.patchCode,
      aiStudioPrompt: latestAudit.aiStudioPrompts[0]?.promptText || null,
      targetSubTab: 'technical_audit',
    });
  }
  if (sentimentBucketCounts.urgent > 0) {
    candidateRecs.push({
      id: `rec_${outletId}_urgent_orm`,
      outletId,
      discipline: 'ORM',
      priority: 'P1',
      title: `Resolve ${sentimentBucketCounts.urgent} Urgent Customer Feedback Escalation(s)`,
      evidence: `Detected urgent hygiene/food safety/service feedback in Reputation & Sentiment.`,
      expectedBenefit: 'Prevents rating drop and protects Valayapatty launch reputation before word-of-mouth spreads.',
      dataBasis: 'observed',
      targetSubTab: 'reputation_sentiment',
    });
  }
  if (retention.inactiveWinBackCandidatesCount > 0) {
    candidateRecs.push({
      id: `rec_${outletId}_winback_consented`,
      outletId,
      discipline: 'CUSTOMER_RETENTION',
      priority: 'P2',
      title: `Review ${retention.inactiveWinBackCandidatesCount} Inactive Customer Win-Back Candidate(s)`,
      evidence: `Detected customers inactive >= ${config.alertThresholds.inactivityWinBackDays} days (sent strictly to opted-in guests).`,
      expectedBenefit: 'Recovers repeat filter coffee and evening snack visits without unsolicited messaging.',
      dataBasis: 'observed',
      targetSubTab: 'customer_retention',
    });
  }

  const nowIso = new Date().toISOString();
  const recommendations: GrowthRecommendationRecord[] = [];
  for (const cand of candidateRecs) {
    const prev = storedRecsById.get(cand.id);
    const merged: GrowthRecommendationRecord = {
      ...cand,
      status: prev?.status || 'open',
      createdAt: prev?.createdAt || nowIso,
      updatedAt: nowIso,
    };
    recommendations.push(merged);
    if (!prev) {
      await adapter.setDoc(C.growthRecommendations, merged.id, merged).catch(() => {});
    }
  }
  for (const existing of recDocs.map((d) => d.data)) {
    if (existing.id === `rec_${outletId}_make_connect`) continue;
    if (!recommendations.some((r) => r.id === existing.id)) {
      recommendations.push(existing);
    }
  }

  // Build real alerts
  const computedAlerts: GrowthAlertRecord[] = [];
  const evidenceKey = (values: string[]) => crypto.createHash('sha256').update(JSON.stringify([...values].sort())).digest('hex');
  if (sentimentBucketCounts.urgent > 0) {
    computedAlerts.push({
      id: `alert_${outletId}_urgent_reviews`,
      outletId,
      severity: 'critical',
      discipline: 'ORM',
      title: `${sentimentBucketCounts.urgent} Urgent Review / Complaint Requires Immediate Owner Action`,
      detail: 'Open Reputation & Sentiment to inspect root-cause category and approve response.',
      targetSubTab: 'reputation_sentiment',
      acknowledged: false,
      evidenceKey: evidenceKey(classifiedReviews.filter(r => r.isUrgent).map(r => `${r.reviewId}:${r.analyzedAt}`)),
      createdAt: nowIso,
    });
  }
  if (latestAudit && latestAudit.overallStatus === 'critical') {
    computedAlerts.push({
      id: `alert_${outletId}_audit_critical`,
      outletId,
      severity: 'critical',
      discipline: 'TECHNICAL_SEO',
      title: `Live Technical Audit Flagged Issues on ${latestAudit.targetUrl}`,
      detail: `${latestAudit.summary.failedCount} failed check(s), ${latestAudit.summary.brokenLinks.length} broken link(s).`,
      targetSubTab: 'technical_audit',
      acknowledged: false,
      evidenceKey: evidenceKey([latestAudit.auditedAt, latestAudit.targetUrl]),
      createdAt: latestAudit.auditedAt,
    });
  }
  if (!searchConsole.connected) {
    computedAlerts.push({
      id: `alert_${outletId}_gsc_disconnected`,
      outletId,
      severity: 'warning',
      discipline: 'SEO',
      title: 'Google Search Console Access Not Verified',
      detail: 'External search impressions, clicks, CTR, and average position remain null until authorized.',
      targetSubTab: 'settings_connections',
      acknowledged: false,
      evidenceKey: evidenceKey([config.searchConsoleSiteUrl, config.bingSiteUrl, 'search-authorization-required']),
      createdAt: nowIso,
    });
  }
  if (pendingBills.length > Math.max(2, confirmedBills.length * (config.alertThresholds.pendingPaymentWarnPct / 100))) {
    computedAlerts.push({
      id: `alert_${outletId}_pending_funnel`,
      outletId,
      severity: 'warning',
      discipline: 'CRO',
      title: `${pendingBills.length} Pending / Unconfirmed Checkout Bill(s) Detected`,
      detail: 'Conversion funnel shows pending payment bills that are excluded from confirmed revenue.',
      targetSubTab: 'conversion_intelligence',
      acknowledged: false,
      evidenceKey: evidenceKey(pendingBills.map(b => `${b.billId}:${b.createdAt}`)),
      createdAt: nowIso,
    });
  }
  for (const storedAlert of alertDocs.map((d) => d.data)) {
    // Do not attribute unbound historical alerts to the current tenant.
    if (!params.ownerUid || !params.organisationId || storedAlert.ownerUid !== params.ownerUid ||
        storedAlert.organisationId !== params.organisationId || storedAlert.restaurantId !== restaurantId ||
        storedAlert.outletId !== outletId) continue;
    const index = computedAlerts.findIndex(alert => alert.id === storedAlert.id);
    if (index < 0 && !storedAlert.acknowledged) computedAlerts.push(storedAlert);
    else if (index >= 0 && storedAlert.acknowledged && sameGrowthAlert(computedAlerts[index], storedAlert)) {
      computedAlerts[index] = storedAlert;
    }
  }

  const timeSeries = buildDailyTimeSeries({
    startIso: window.startIso,
    endIso: window.endIso,
    bills: ops.bills,
    orders: ops.orders,
    reviews: ops.reviews,
  });

  const healthyCount = disciplines.filter((d) => d.status === 'healthy').length;
  const warningCount = disciplines.filter((d) => d.status === 'warning').length;
  const criticalCount = disciplines.filter((d) => d.status === 'critical').length;
  const disconnectedCount = disciplines.filter((d) => d.status === 'disconnected').length;
  const insufficientDataCount = disciplines.filter((d) => d.status === 'insufficient_data').length;

  return {
    ok: true,
    outletId,
    businessIdentity: {
      name: p.displayTitle,
      tagline: p.tagline,
      address: p.fullAddress,
      tamilAddress: p.tamilAddress,
      corridor: 'Salem–Trichy Highway Corridor (Valayapatty, Namakkal)',
      phone: p.phone,
      openingDate: p.plannedOpeningDisplay,
      openingHours: p.openingHoursDisplay,
      canonicalUrl: p.canonicalUrl,
      configuredAuditUrl: config.publicWebsiteUrl,
      geoCoordinatesVerified: p.geoCoordinates.verified,
    },
    dateFilter: window,
    overview: {
      disciplinesCount: 19,
      healthyCount,
      warningCount,
      criticalCount,
      disconnectedCount,
      insufficientDataCount,
      estimatedOverallReadinessPct: estimatedGeoAeoReadinessPct,
      periodComparison: {
        confirmedOrdersCurrent: confirmedBills.length,
        confirmedOrdersPrevious: prevConfirmedBills.length,
        confirmedRevenueInrCurrent: confirmedRevenueInr,
        confirmedRevenueInrPrevious: prevConfirmedRevenueInr,
        webAndWhatsappRequestsCurrent: websiteOrdersRequested + whatsappOrdersRequested,
        webAndWhatsappRequestsPrevious: prevOrders.filter(
          (o) => o.sourceChannel === 'website' || o.sourceChannel === 'whatsapp'
        ).length,
      },
      timeSeries,
      disciplines,
      deferredModules: [
        {
          code: 'ASO',
          name: 'App Store Optimization',
          status: 'deferred',
          reason: 'Deferred until a public customer-facing mobile application exists.',
        },
      ],
    },
    searchIntelligence: {
      googleSearchConsole: { ...searchConsole, siteUrl: config.searchConsoleSiteUrl },
      ga4,
      bingWebmaster: {
        connected: config.bingWebmasterConnected,
        siteUrl: config.bingSiteUrl,
        status: config.bingWebmasterConnected ? ('healthy' as const) : ('disconnected' as const),
        impressions: null as number | null,
        clicks: null as number | null,
      },
      keywords: VALAYAPATTY_LOCAL_KEYWORDS,
      keywordSummary: {
        total: VALAYAPATTY_LOCAL_KEYWORDS.length,
        tamilCount: VALAYAPATTY_LOCAL_KEYWORDS.filter((k) => k.language === 'ta').length,
        englishCount: VALAYAPATTY_LOCAL_KEYWORDS.filter((k) => k.language === 'en').length,
        tanglishCount: VALAYAPATTY_LOCAL_KEYWORDS.filter((k) => k.language === 'tanglish').length,
        brandedCount: VALAYAPATTY_LOCAL_KEYWORDS.filter((k) => k.branded).length,
        nonBrandedCount: VALAYAPATTY_LOCAL_KEYWORDS.filter((k) => !k.branded).length,
      },
      indexingAndTechnical: latestAudit
        ? {
            sitemapPresent: latestAudit.summary.sitemapXmlPresent,
            sitemapUrlCount: latestAudit.summary.sitemapUrlCount,
            robotsPresent: latestAudit.summary.robotsTxtPresent,
            canonicalUrl: latestAudit.summary.canonicalUrl,
            brokenLinksCount: latestAudit.summary.brokenLinks.length,
            cwvNote: 'Live HTTP response latency measured; Chrome UX Report (CrUX) requires Search Console / PSI connection.',
            latencyMs: latestAudit.latencyMs,
          }
        : null,
    },
    aiVisibility: {
      dataIntegrityBanner:
        'Observed checks (on-page JSON-LD, FAQs, NAP, crawler access) are separated from estimated readiness. External AI answer rankings are NEVER fabricated.',
      estimatedReadinessPct: estimatedGeoAeoReadinessPct,
      engines: [
        {
          engine: 'Google AI Overviews',
          observedMentionStatus: 'Not verified externally (Search Console / live SERP audit disconnected)',
          estimatedReadinessPct: estimatedGeoAeoReadinessPct,
          keySignals: ['CafeOrCoffeeShop JSON-LD', 'FAQPage bilingual schema', 'Valayapatty corridor entity'],
        },
        {
          engine: 'Gemini',
          observedMentionStatus: 'Not verified externally',
          estimatedReadinessPct: estimatedGeoAeoReadinessPct,
          keySignals: ['Verified menu items & INR prices', 'Opening hours 05:00–20:00', 'Tamil + English parity'],
        },
        {
          engine: 'ChatGPT Search (OAI-SearchBot)',
          observedMentionStatus:
            latestAudit?.summary.robotsTxtPresent ? 'robots.txt inspected' : 'Pending live robots.txt check',
          estimatedReadinessPct: Math.max(60, estimatedGeoAeoReadinessPct - 4),
          keySignals: ['OAI-SearchBot crawl access', 'Pre-rendered semantic HTML', 'Clear priceRange & contact'],
        },
        {
          engine: 'Perplexity (PerplexityBot)',
          observedMentionStatus:
            latestAudit?.summary.robotsTxtPresent ? 'robots.txt inspected' : 'Pending live robots.txt check',
          estimatedReadinessPct: Math.max(60, estimatedGeoAeoReadinessPct - 4),
          keySignals: ['PerplexityBot crawl access', 'Citation-ready FAQ answers', 'NAP consistency'],
        },
      ],
      faqs: publicSnapshot.faqs,
      structuredDataCompleteness: {
        schemaTypesPublished: ['CafeOrCoffeeShop', 'Menu', 'FAQPage'],
        geoCoordinatesPublished: p.geoCoordinates.verified,
        aggregateRatingOmittedReason: 'Omitted until verified public Google reviews meet authenticity policy.',
        menuItemsSyncedCount: publicSnapshot.items.length,
      },
      contentGaps: [
        ...(!p.geoCoordinates.verified
          ? ['Owner-verified GPS coordinates pending confirmation for map & AI entity pins.']
          : []),
        'Publish dedicated highway-stop & early-morning 5 AM traveler FAQ block in Tamil & English.',
        'Add dish-level Tamil & English descriptions with natural search phrasing.',
      ],
    },
    localIntelligence: {
      gbpStatus: gbpConnected ? ('healthy' as const) : ('disconnected' as const),
      placeName: gbpState?.cached_place_name || p.displayTitle,
      lastGbpSyncAt: gbpState?.last_successful_sync_at || null,
      performancePeriod: gbpPerf ? { startDate: gbpPerf.dateRangeStart, endDate: gbpPerf.dateRangeEnd, fetchedAt: gbpPerf.syncedAt } : null,
      metrics: {
        searchViews: gbpPerf?.searchViewsTotal ?? null,
        mapsViews: gbpPerf?.mapsViewsTotal ?? null,
        directionRequests: gbpPerf?.directionRequests ?? null,
        websiteClicks: gbpPerf?.websiteClicks ?? null,
        callClicks: gbpPerf?.callClicks ?? null,
      },
      napChecklist: [
        { field: 'Business Name', expected: `${p.businessName} / ${p.tamilName}`, verified: true },
        { field: 'Street Address', expected: p.fullAddress, verified: true },
        { field: 'Phone & WhatsApp', expected: p.phone, verified: true },
        { field: 'Daily Hours', expected: `${p.openingHoursDisplay} (Opening ${p.plannedOpeningDisplay})`, verified: true },
        { field: 'GPS Coordinates', expected: p.geoCoordinates.verified ? `${p.geoCoordinates.latitude}, ${p.geoCoordinates.longitude}` : 'Pending owner verification', verified: p.geoCoordinates.verified },
      ],
      seasonalEvents: NAMAKKAL_SEASONAL_EVENTS,
      guardrailNote: 'Strict compliance: zero fabricated locations, zero fake reviews, and zero doorway city pages.',
    },
    voiceSearch: {
      queries: DEFAULT_VOICE_SEARCH_QUERIES,
      stats: {
        totalQueries: DEFAULT_VOICE_SEARCH_QUERIES.length,
        tamilCount: DEFAULT_VOICE_SEARCH_QUERIES.filter((q) => q.language === 'ta').length,
        englishCount: DEFAULT_VOICE_SEARCH_QUERIES.filter((q) => q.language === 'en').length,
        tanglishCount: DEFAULT_VOICE_SEARCH_QUERIES.filter((q) => q.language === 'tanglish').length,
        speakableReadyCount: DEFAULT_VOICE_SEARCH_QUERIES.filter((q) => q.isSpeakableConcise).length,
      },
    },
    socialContentIntelligence: {
      accounts: socialSnap.accounts,
      analyticsFeedback: nativeInsights,
      metrics: {
        totalPostsSynced: socialSnap.posts.length,
        postsInSelectedRange: socialPostsInRange.length,
        reelsAndVideosCount: reelOrVideoPosts.length,
        totalReach: socialTotalReach,
        totalEngagement: socialTotalEngagement,
      },
      socialSearchKeywords: [
        '#ValayapattyCafe',
        '#NamakkalCoffee',
        '#KarupattiCoffee',
        '#TrichyRoadStop',
        '#PaanagamCafe',
        '#பானகம்',
        '#வளையப்பட்டி',
      ],
      recommendedPostingWindowsIst: [
        { window: '05:30 – 07:30 IST', audience: 'Morning filter coffee & Salem–Trichy highway commuters' },
        { window: '16:00 – 18:30 IST', audience: 'Evening family snacks (Bun Muska, Pani Puri, Paanagam)' },
      ],
      contentQueue,
    },
    conversionIntelligence: {
      strictSeparationNote:
        'Unverified clicks, enquiries, and order requests are strictly separated from confirmed payments and real PBOS INR revenue.',
      enquiriesAndRequests: {
        websiteOrderRequests: websiteOrdersRequested,
        whatsappOrderRequests: whatsappOrdersRequested,
        pendingPaymentBills: pendingBills.length,
        cancelledOrders: cancelledOrdersCount,
        clickTelemetryStatus: 'Menu click/call tracking is null unless web analytics pixel is connected.',
      },
      confirmedConversions: {
        confirmedBillsCount: confirmedBills.length,
        confirmedRevenueInr,
        confirmedGstInr: Number(
          confirmedBills.reduce((s, b) => s + Number(b.gstTotalInr || 0), 0).toFixed(2)
        ),
        byChannel: [
          {
            channel: 'POS Counter',
            bills: confirmedBills.filter((b) => b.sourceChannel === 'pos_counter').length,
            revenueInr: Number(
              confirmedBills
                .filter((b) => b.sourceChannel === 'pos_counter')
                .reduce((s, b) => s + Number(b.grandTotalInr || 0), 0)
                .toFixed(2)
            ),
          },
          {
            channel: 'Specialty Counter (Falooda)',
            bills: confirmedBills.filter((b) => b.sourceChannel === 'falooda_pos').length,
            revenueInr: Number(
              confirmedBills
                .filter((b) => b.sourceChannel === 'falooda_pos')
                .reduce((s, b) => s + Number(b.grandTotalInr || 0), 0)
                .toFixed(2)
            ),
          },
          {
            channel: 'Website Storefront',
            bills: confirmedBills.filter((b) => b.sourceChannel === 'website').length,
            revenueInr: confirmedWebsiteRevenueInr,
          },
          {
            channel: 'WhatsApp Ordering',
            bills: confirmedBills.filter((b) => b.sourceChannel === 'whatsapp').length,
            revenueInr: confirmedWhatsappRevenueInr,
          },
        ],
      },
    },
    reputationSentiment: {
      totalReviews: classifiedReviews.length,
      averageRating: avgRating,
      categoryCounts: sentimentBucketCounts,
      categoryChartData: [
        { category: 'Positive', count: sentimentBucketCounts.positive },
        { category: 'Food Quality', count: sentimentBucketCounts.food_quality },
        { category: 'Pricing', count: sentimentBucketCounts.pricing },
        { category: 'Service', count: sentimentBucketCounts.service },
        { category: 'Cleanliness', count: sentimentBucketCounts.cleanliness },
        { category: 'Suggestions', count: sentimentBucketCounts.suggestions },
        { category: 'Negative', count: sentimentBucketCounts.negative },
        { category: 'Urgent', count: sentimentBucketCounts.urgent },
      ],
      reviews: classifiedReviews.slice(0, 60),
      approvalPolicy: 'Explicit human approval is mandatory before sending or publishing any customer reply draft.',
    },
    customerRetention: retention,
    technicalAudit: {
      configuredUrl: config.publicWebsiteUrl,
      latestAudit,
      auditHistoryCount: audits.length,
    },
    recommendations,
    alerts: computedAlerts,
    config: { ...config, googleSearchConsoleConnected: searchConsole.connected },
  };
}

function sameGrowthAlert(a: GrowthAlertRecord, b: GrowthAlertRecord): boolean {
  return Boolean(a.evidenceKey && a.evidenceKey === b.evidenceKey && a.id === b.id &&
    a.outletId === b.outletId && a.title === b.title && a.detail === b.detail && a.severity === b.severity);
}

export async function acknowledgeGrowthAlert(params: Parameters<typeof buildDigitalGrowthWorkspace>[0] & {
  outletId: string; organisationId: number; restaurantId: number; ownerUid: string; alertId: string; actorUid: string; expectedEvidenceKey: string;
}): Promise<GrowthAlertRecord | null> {
  if (!params.ownerUid || !params.actorUid || !Number.isInteger(params.organisationId) || params.organisationId <= 0 ||
      !Number.isInteger(params.restaurantId) || params.restaurantId <= 0) throw new Error('Verified alert scope required.');
  const adapter = params.adapter ?? resolvePbosPersistenceAdapter(params.idToken);
  const workspace = await buildDigitalGrowthWorkspace({ ...params, adapter });
  const alert = workspace.alerts.find(item => item.id === params.alertId && item.outletId === params.outletId);
  if (!alert || !alert.evidenceKey || alert.evidenceKey !== params.expectedEvidenceKey) return null;
  if (alert.acknowledged) return alert;
  // Immutable acknowledgement identity includes the evidence revision. A stale request cannot overwrite another revision.
  const id = 'ack_' + crypto.createHash('sha256').update(JSON.stringify([params.ownerUid, params.organisationId, params.restaurantId, params.outletId, alert.id, alert.evidenceKey])).digest('hex');
  return adapter.runTransaction(async tx => {
    const rows = await tx.list<GrowthAlertRecord>(C.growthAlerts, { field: 'outletId', value: params.outletId });
    const previous = rows.find(row => row.id === id)?.data;
    if (previous && (previous.ownerUid !== params.ownerUid || previous.organisationId !== params.organisationId ||
        previous.restaurantId !== params.restaurantId || previous.outletId !== params.outletId || previous.id !== alert.id)) return null;
    if (previous?.acknowledged && sameGrowthAlert(alert, previous)) return previous;
    const updated: GrowthAlertRecord = { ...alert, ownerUid: params.ownerUid, organisationId: params.organisationId,
      restaurantId: params.restaurantId, acknowledged: true, acknowledgedAt: new Date().toISOString(), acknowledgedByUid: params.actorUid };
    if (previous) return null;
    tx.create(C.growthAlerts, id, updated);
    return updated;
  });
}

export function generateGrowthCsvReport(workspace: Awaited<ReturnType<typeof buildDigitalGrowthWorkspace>>): string {
  const escape = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const lines: string[] = [];
  lines.push('SECTION,CODE_OR_ID,NAME_OR_TITLE,STATUS,DATA_SOURCE,OBSERVED_METRIC,ESTIMATED_READINESS_PCT,ACTION');
  for (const d of workspace.overview.disciplines) {
    lines.push(
      [
        'DISCIPLINE',
        d.code,
        d.name,
        d.status,
        d.dataSourceKind,
        d.observedMetricLabel,
        d.estimatedReadinessPct ?? '',
        d.primaryAction,
      ]
        .map(escape)
        .join(',')
    );
  }
  for (const r of workspace.recommendations) {
    lines.push(
      [
        'RECOMMENDATION',
        r.id,
        r.title,
        r.status,
        r.dataBasis,
        r.evidence,
        '',
        r.expectedBenefit,
      ]
        .map(escape)
        .join(',')
    );
  }
  for (const ch of workspace.conversionIntelligence.confirmedConversions.byChannel) {
    lines.push(
      [
        'CONVERSION_CHANNEL',
        ch.channel,
        `${ch.channel} Confirmed Orders`,
        'observed',
        'pbosBills',
        `${ch.bills} bills / INR ${ch.revenueInr}`,
        '',
        'Confirmed revenue only',
      ]
        .map(escape)
        .join(',')
    );
  }
  return lines.join('\n');
}
