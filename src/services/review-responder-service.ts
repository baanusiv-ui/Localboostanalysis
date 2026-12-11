import { GoogleGenAI } from '@google/genai';
import {
  deleteDoc,
  getDoc,
  nextNumericId,
  patchDoc,
  queryCollection,
  setDoc,
} from '../db/firestore-rest.ts';
import { isSeededUnifiedFeedbackRecord } from '../db/purge-test-data.ts';
import { executeAIRouterJson, shouldUseAIRouterForText } from './airouter-provider.ts';
import { resolveWhatsappGraphApiVersion } from '../config/metaWhatsappConfig.ts';

export type ReviewResponderSource = 'google_business' | 'facebook';
export type ReviewResponderSentiment = 'positive' | 'neutral' | 'negative';
export type ReviewResponderMode = 'test' | 'live';
export type ReviewResponderReplyStatus =
  | 'posted'
  | 'pending_approval'
  | 'manual_copy_needed'
  | 'rejected';
export type ReviewResponderDeliveryChannel =
  | 'google_api'
  | 'google_test_simulated'
  | 'facebook_manual_paste'
  | 'not_sent';
export type ReviewResponderWhatsappAlertStatus =
  | 'not_needed'
  | 'sent_live'
  | 'simulated_test_mode'
  | 'failed';
export type ReviewResponderSyncTrigger =
  | 'scheduled_15m'
  | 'manual_check'
  | 'test_seed'
  | 'simulate_review';

export interface ReviewResponderReviewRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  source: ReviewResponderSource;
  externalReviewId: string;
  dedupeKey: string;
  authorName: string;
  rating: number;
  sentiment: ReviewResponderSentiment;
  comment: string;
  reviewDate: string;
  mode: ReviewResponderMode;
  replyStatus: ReviewResponderReplyStatus;
  apiPostingSupported: boolean;
  whatsappAlertStatus: ReviewResponderWhatsappAlertStatus;
  whatsappAlertSentAt?: string | null;
  whatsappAlertPreview?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewResponderReplyRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  reviewId: number;
  dedupeKey: string;
  source: ReviewResponderSource;
  rating: number;
  sentiment: ReviewResponderSentiment;
  replyTextTamil: string;
  replyTextEnglish: string;
  combinedReplyText: string;
  whatsappLink: string;
  status: ReviewResponderReplyStatus;
  deliveryChannel: ReviewResponderDeliveryChannel;
  manualCopyRequired: boolean;
  autoReplied: boolean;
  whatsappAlertSent: boolean;
  approvedByEmail?: string | null;
  approvedAt?: string | null;
  postedAt?: string | null;
  rejectedAt?: string | null;
  rejectionReason?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewResponderSyncLogRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  trigger: ReviewResponderSyncTrigger;
  mode: ReviewResponderMode;
  checkedAt: string;
  newReviewsFound: number;
  autoRepliedCount: number;
  pendingApprovalCount: number;
  manualCopyCount: number;
  skippedDuplicatesCount: number;
  whatsappAlertsSent: number;
  status: 'success' | 'error';
  note?: string | null;
  createdAt: string;
}

export interface IncomingExternalReview {
  source: ReviewResponderSource;
  externalReviewId: string;
  authorName: string;
  rating: number;
  comment: string;
  reviewDate: string;
}

export interface ReviewResponderCredentialStatus {
  mode: ReviewResponderMode;
  googleBusinessConfigured: boolean;
  metaFacebookConfigured: boolean;
  facebookApiReplySupported: false;
  whatsappAlertsConfigured: boolean;
  geminiConfigured: boolean;
  whatsappSuggestionsLink: string;
  ownerWhatsappNumber: string;
}

export interface ReviewResponderItemView {
  review: ReviewResponderReviewRecord;
  reply: ReviewResponderReplyRecord | null;
}

export interface ReviewResponderTemplateConfigRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  positiveTemplateTamil: string;
  positiveTemplateEnglish: string;
  neutralTemplateTamil: string;
  neutralTemplateEnglish: string;
  whatsappLink: string;
  useTemplatesForAutoReply: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewResponderTemplateConfigInput {
  positiveTemplateTamil: string;
  positiveTemplateEnglish: string;
  neutralTemplateTamil: string;
  neutralTemplateEnglish: string;
  whatsappLink?: string;
  useTemplatesForAutoReply?: boolean;
}

export interface ReviewResponderStateResponse {
  restaurantId: number;
  mode: ReviewResponderMode;
  pollIntervalMinutes: number;
  lastPolledAt: string | null;
  nextPollAt: string | null;
  whatsappSuggestionsLink: string;
  ownerWhatsappNumber: string;
  credentialsStatus: ReviewResponderCredentialStatus;
  templateConfig: ReviewResponderTemplateConfigRecord;
  summary: {
    totalReviews: number;
    postedCount: number;
    pendingApprovalCount: number;
    manualCopyCount: number;
    rejectedCount: number;
    positiveCount: number;
    neutralCount: number;
    negativeCount: number;
    whatsappAlertsSentCount: number;
  };
  items: ReviewResponderItemView[];
  syncLogs: ReviewResponderSyncLogRecord[];
}

export interface ReviewResponderStoreAdapter {
  listReviews(restaurantId: number, ownerUid: string, idToken: string): Promise<ReviewResponderReviewRecord[]>;
  listReplies(restaurantId: number, ownerUid: string, idToken: string): Promise<ReviewResponderReplyRecord[]>;
  listSyncLogs(restaurantId: number, ownerUid: string, idToken: string): Promise<ReviewResponderSyncLogRecord[]>;
  getReview(restaurantId: number, reviewId: number, idToken: string): Promise<ReviewResponderReviewRecord | null>;
  getReply(restaurantId: number, replyId: number, idToken: string): Promise<ReviewResponderReplyRecord | null>;
  createReview(restaurantId: number, record: ReviewResponderReviewRecord, idToken: string): Promise<ReviewResponderReviewRecord>;
  patchReview(
    restaurantId: number,
    reviewId: number,
    patch: Partial<ReviewResponderReviewRecord>,
    idToken: string
  ): Promise<ReviewResponderReviewRecord>;
  createReply(restaurantId: number, record: ReviewResponderReplyRecord, idToken: string): Promise<ReviewResponderReplyRecord>;
  patchReply(
    restaurantId: number,
    replyId: number,
    patch: Partial<ReviewResponderReplyRecord>,
    idToken: string
  ): Promise<ReviewResponderReplyRecord>;
  createSyncLog(restaurantId: number, record: ReviewResponderSyncLogRecord, idToken: string): Promise<ReviewResponderSyncLogRecord>;
  getTemplateConfig?(
    restaurantId: number,
    idToken: string
  ): Promise<ReviewResponderTemplateConfigRecord | null>;
  saveTemplateConfig?(
    restaurantId: number,
    record: ReviewResponderTemplateConfigRecord,
    isExisting: boolean,
    idToken: string
  ): Promise<ReviewResponderTemplateConfigRecord>;
}

export interface ReviewResponderDeps {
  store?: ReviewResponderStoreAdapter;
  generateReply?: (params: {
    restaurantName: string;
    authorName: string;
    rating: number;
    sentiment: ReviewResponderSentiment;
    comment: string;
    source: ReviewResponderSource;
    whatsappLink: string;
  }) => Promise<{ replyTextTamil: string; replyTextEnglish: string }>;
  sendWhatsAppAlert?: (params: {
    mode: ReviewResponderMode;
    ownerWhatsappNumber: string;
    restaurantName: string;
    review: IncomingExternalReview;
    replyTextTamil: string;
    replyTextEnglish: string;
    whatsappLink: string;
  }) => Promise<{ status: ReviewResponderWhatsappAlertStatus; preview: string; sentAt: string }>;
  postGoogleReply?: (params: {
    mode: ReviewResponderMode;
    externalReviewId: string;
    combinedReplyText: string;
  }) => Promise<{ deliveryChannel: 'google_api' | 'google_test_simulated' }>;
}

export const DEFAULT_WHATSAPP_SUGGESTIONS_LINK = 'https://wa.me/917871797171';
export const DEFAULT_OWNER_WHATSAPP_NUMBER = '917871797171';
export const DEFAULT_POLL_INTERVAL_MINUTES = 15;
const GEMINI_REVIEW_MODEL = 'gemini-4-hydrogen';

export const REVIEW_RESPONDER_COLLECTIONS = {
  reviews: 'reviewResponderReviews',
  replies: 'reviewResponderReplies',
  syncLogs: 'reviewResponderSyncLogs',
  templates: 'reviewResponderTemplates',
} as const;

export const TEMPLATE_DOC_ID = 'default';

export const DEFAULT_AUTO_REPLY_TEMPLATES = {
  positiveTemplateTamil:
    'வணக்கம் {{reviewerName}}, {{restaurantName}} குறித்த உங்கள் அன்பான பாராட்டிற்கு மிக்க நன்றி. எங்களை மேலும் மேம்படுத்த உங்கள் ஆலோசனைகளை இங்கே பகிரவும்: {{whatsappLink}}',
  positiveTemplateEnglish:
    'Thank you for your kind review of {{restaurantName}}, {{reviewerName}}. Please share any suggestions to help us improve further: {{whatsappLink}}',
  neutralTemplateTamil:
    'வணக்கம் {{reviewerName}}, {{restaurantName}} குறித்த உங்கள் கருத்திற்கு மிக்க நன்றி. இன்னும் சிறந்த சேவை வழங்க உங்கள் ஆலோசனைகளை இங்கே பகிரவும்: {{whatsappLink}}',
  neutralTemplateEnglish:
    'Thank you for sharing your feedback about {{restaurantName}}, {{reviewerName}}. We would appreciate your suggestions on how we can serve you even better: {{whatsappLink}}',
} as const;

// Strictly live-only: zero hardcoded sample or mock reviews exist in production.
export const SAMPLE_TEST_REVIEWS: IncomingExternalReview[] = [];

export const firestoreReviewResponderStore: ReviewResponderStoreAdapter = {
  async listReviews(restaurantId, ownerUid, idToken) {
    return queryCollection<ReviewResponderReviewRecord>(
      `restaurants/${restaurantId}`,
      REVIEW_RESPONDER_COLLECTIONS.reviews,
      [{ field: 'ownerUid', op: 'EQUAL', value: ownerUid }],
      idToken
    );
  },
  async listReplies(restaurantId, ownerUid, idToken) {
    return queryCollection<ReviewResponderReplyRecord>(
      `restaurants/${restaurantId}`,
      REVIEW_RESPONDER_COLLECTIONS.replies,
      [{ field: 'ownerUid', op: 'EQUAL', value: ownerUid }],
      idToken
    );
  },
  async listSyncLogs(restaurantId, ownerUid, idToken) {
    return queryCollection<ReviewResponderSyncLogRecord>(
      `restaurants/${restaurantId}`,
      REVIEW_RESPONDER_COLLECTIONS.syncLogs,
      [{ field: 'ownerUid', op: 'EQUAL', value: ownerUid }],
      idToken
    );
  },
  async getReview(restaurantId, reviewId, idToken) {
    return getDoc<ReviewResponderReviewRecord>(
      `restaurants/${restaurantId}/${REVIEW_RESPONDER_COLLECTIONS.reviews}/${reviewId}`,
      idToken
    );
  },
  async getReply(restaurantId, replyId, idToken) {
    return getDoc<ReviewResponderReplyRecord>(
      `restaurants/${restaurantId}/${REVIEW_RESPONDER_COLLECTIONS.replies}/${replyId}`,
      idToken
    );
  },
  async createReview(restaurantId, record, idToken) {
    return (await setDoc(
      `restaurants/${restaurantId}/${REVIEW_RESPONDER_COLLECTIONS.reviews}/${record.id}`,
      record as unknown as Record<string, unknown>,
      idToken
    )) as unknown as ReviewResponderReviewRecord;
  },
  async patchReview(restaurantId, reviewId, patch, idToken) {
    return patchDoc<ReviewResponderReviewRecord>(
      `restaurants/${restaurantId}/${REVIEW_RESPONDER_COLLECTIONS.reviews}/${reviewId}`,
      patch as Record<string, unknown>,
      idToken
    );
  },
  async createReply(restaurantId, record, idToken) {
    return (await setDoc(
      `restaurants/${restaurantId}/${REVIEW_RESPONDER_COLLECTIONS.replies}/${record.id}`,
      record as unknown as Record<string, unknown>,
      idToken
    )) as unknown as ReviewResponderReplyRecord;
  },
  async patchReply(restaurantId, replyId, patch, idToken) {
    return patchDoc<ReviewResponderReplyRecord>(
      `restaurants/${restaurantId}/${REVIEW_RESPONDER_COLLECTIONS.replies}/${replyId}`,
      patch as Record<string, unknown>,
      idToken
    );
  },
  async createSyncLog(restaurantId, record, idToken) {
    return (await setDoc(
      `restaurants/${restaurantId}/${REVIEW_RESPONDER_COLLECTIONS.syncLogs}/${record.id}`,
      record as unknown as Record<string, unknown>,
      idToken
    )) as unknown as ReviewResponderSyncLogRecord;
  },
  async getTemplateConfig(restaurantId, idToken) {
    return getDoc<ReviewResponderTemplateConfigRecord>(
      `restaurants/${restaurantId}/${REVIEW_RESPONDER_COLLECTIONS.templates}/${TEMPLATE_DOC_ID}`,
      idToken
    );
  },
  async saveTemplateConfig(restaurantId, record, isExisting, idToken) {
    const docPath = `restaurants/${restaurantId}/${REVIEW_RESPONDER_COLLECTIONS.templates}/${TEMPLATE_DOC_ID}`;
    if (isExisting) {
      return patchDoc<ReviewResponderTemplateConfigRecord>(
        docPath,
        {
          positiveTemplateTamil: record.positiveTemplateTamil,
          positiveTemplateEnglish: record.positiveTemplateEnglish,
          neutralTemplateTamil: record.neutralTemplateTamil,
          neutralTemplateEnglish: record.neutralTemplateEnglish,
          whatsappLink: record.whatsappLink,
          useTemplatesForAutoReply: record.useTemplatesForAutoReply,
          updatedAt: record.updatedAt,
        },
        idToken
      );
    }
    return (await setDoc(
      docPath,
      record as unknown as Record<string, unknown>,
      idToken
    )) as unknown as ReviewResponderTemplateConfigRecord;
  },
};

export function getWhatsAppSuggestionsLink(): string {
  const configured = String(process.env.REVIEW_RESPONDER_WHATSAPP_SUGGESTIONS_LINK || '').trim();
  return configured || DEFAULT_WHATSAPP_SUGGESTIONS_LINK;
}

export function getOwnerWhatsAppNumber(): string {
  const configured = String(process.env.REVIEW_RESPONDER_OWNER_WHATSAPP_NUMBER || '')
    .replace(/\D/g, '')
    .trim();
  return configured || DEFAULT_OWNER_WHATSAPP_NUMBER;
}

export function getPollIntervalMinutes(): number {
  const raw = Number(process.env.REVIEW_RESPONDER_POLL_INTERVAL_MINUTES);
  if (!Number.isFinite(raw) || raw < 5) return DEFAULT_POLL_INTERVAL_MINUTES;
  return Math.min(1440, Math.trunc(raw));
}

function isNonPlaceholderSecret(value: string | undefined): boolean {
  const trimmed = String(value || '').trim();
  if (!trimmed) return false;
  const lowered = trimmed.toLowerCase();
  return (
    !lowered.includes('your_') &&
    !lowered.includes('placeholder') &&
    !lowered.includes('replace_me') &&
    !lowered.startsWith('todo')
  );
}

export function getReviewResponderCredentialStatus(): ReviewResponderCredentialStatus {
  const googleBusinessConfigured =
    isNonPlaceholderSecret(process.env.REVIEW_RESPONDER_GBP_ACCESS_TOKEN) &&
    isNonPlaceholderSecret(process.env.REVIEW_RESPONDER_GBP_ACCOUNT_ID) &&
    isNonPlaceholderSecret(process.env.REVIEW_RESPONDER_GBP_LOCATION_ID);

  const metaFacebookConfigured =
    isNonPlaceholderSecret(process.env.REVIEW_RESPONDER_META_PAGE_ACCESS_TOKEN) &&
    isNonPlaceholderSecret(process.env.REVIEW_RESPONDER_META_PAGE_ID);

  const whatsappAlertsConfigured =
    isNonPlaceholderSecret(
      process.env.REVIEW_RESPONDER_WHATSAPP_ACCESS_TOKEN || process.env.WHATSAPP_ACCESS_TOKEN
    ) &&
    isNonPlaceholderSecret(process.env.REVIEW_RESPONDER_WHATSAPP_PHONE_NUMBER_ID);

  const geminiConfigured = isNonPlaceholderSecret(process.env.GEMINI_API_KEY);

  const requestedLive = String(process.env.REVIEW_RESPONDER_MODE || 'live').trim().toLowerCase() !== 'disabled';
  const mode: ReviewResponderMode =
    requestedLive && (googleBusinessConfigured || metaFacebookConfigured) ? 'live' : 'test';

  return {
    mode,
    googleBusinessConfigured,
    metaFacebookConfigured,
    facebookApiReplySupported: false,
    whatsappAlertsConfigured,
    geminiConfigured,
    whatsappSuggestionsLink: getWhatsAppSuggestionsLink(),
    ownerWhatsappNumber: getOwnerWhatsAppNumber(),
  };
}

export function classifyStarRating(rating: number): ReviewResponderSentiment {
  const clamped = Math.max(1, Math.min(5, Math.round(rating)));
  if (clamped >= 4) return 'positive';
  if (clamped === 3) return 'neutral';
  return 'negative';
}

export function buildDedupeKey(source: ReviewResponderSource, externalReviewId: string): string {
  const cleanExternalId = String(externalReviewId || '').trim().toLowerCase();
  return `${source}:${cleanExternalId}`.slice(0, 200);
}

export function isApiPostingSupportedForSource(source: ReviewResponderSource): boolean {
  // Meta Graph API does not support publishing replies to Facebook Page Reviews / Recommendations.
  return source === 'google_business';
}

export function ensureWhatsAppLinkInReply(
  replyTextTamil: string,
  replyTextEnglish: string,
  whatsappLink: string
): { replyTextTamil: string; replyTextEnglish: string; combinedReplyText: string } {
  const link = whatsappLink.trim() || DEFAULT_WHATSAPP_SUGGESTIONS_LINK;
  let tamil = String(replyTextTamil || '').trim();
  let english = String(replyTextEnglish || '').trim();

  if (!tamil.includes(link)) {
    tamil = `${tamil} ${link}`.trim();
  }
  if (!english.includes(link)) {
    english = `${english} ${link}`.trim();
  }

  const combinedReplyText = `${tamil}\n\n${english}`.slice(0, 4000);
  return {
    replyTextTamil: tamil.slice(0, 2000),
    replyTextEnglish: english.slice(0, 2000),
    combinedReplyText,
  };
}

export function sanitizeWhatsAppSuggestionsLink(raw: string | undefined): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return getWhatsAppSuggestionsLink();
  if (!/^https:\/\/(wa\.me\/|api\.whatsapp\.com\/)/i.test(trimmed)) {
    const err: any = new Error(
      'WhatsApp link must start with https://wa.me/ or https://api.whatsapp.com/.'
    );
    err.status = 400;
    throw err;
  }
  return trimmed.slice(0, 120);
}

export function buildDefaultTemplateConfig(params: {
  restaurantId: number;
  ownerUid: string;
}): ReviewResponderTemplateConfigRecord {
  const now = new Date().toISOString();
  return {
    id: 1,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    positiveTemplateTamil: DEFAULT_AUTO_REPLY_TEMPLATES.positiveTemplateTamil,
    positiveTemplateEnglish: DEFAULT_AUTO_REPLY_TEMPLATES.positiveTemplateEnglish,
    neutralTemplateTamil: DEFAULT_AUTO_REPLY_TEMPLATES.neutralTemplateTamil,
    neutralTemplateEnglish: DEFAULT_AUTO_REPLY_TEMPLATES.neutralTemplateEnglish,
    whatsappLink: getWhatsAppSuggestionsLink(),
    useTemplatesForAutoReply: true,
    createdAt: now,
    updatedAt: now,
  };
}

export function renderAutoReplyTemplate(
  template: string,
  values: {
    restaurantName: string;
    whatsappLink: string;
    reviewerName: string;
  }
): string {
  const safeRestaurant = String(values.restaurantName || 'Paanagam').trim().slice(0, 120);
  const safeWhatsapp = String(values.whatsappLink || DEFAULT_WHATSAPP_SUGGESTIONS_LINK)
    .trim()
    .slice(0, 120);
  const safeReviewer = String(values.reviewerName || 'Guest').trim().slice(0, 60);

  return String(template || '')
    .replace(/\{\{\s*(?:restaurantName|restaurant_name)\s*\}\}/gi, safeRestaurant)
    .replace(/\{\{\s*(?:whatsappLink|whatsapp_link)\s*\}\}/gi, safeWhatsapp)
    .replace(/\{\{\s*(?:reviewerName|reviewer_name)\s*\}\}/gi, safeReviewer)
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function renderConfiguredBilingualReply(params: {
  templateConfig: ReviewResponderTemplateConfigRecord;
  restaurantName: string;
  authorName: string;
  sentiment: 'positive' | 'neutral';
}): { replyTextTamil: string; replyTextEnglish: string } {
  const tamilTemplate =
    params.sentiment === 'positive'
      ? params.templateConfig.positiveTemplateTamil
      : params.templateConfig.neutralTemplateTamil;
  const englishTemplate =
    params.sentiment === 'positive'
      ? params.templateConfig.positiveTemplateEnglish
      : params.templateConfig.neutralTemplateEnglish;

  const vars = {
    restaurantName: params.restaurantName,
    whatsappLink: params.templateConfig.whatsappLink || getWhatsAppSuggestionsLink(),
    reviewerName: params.authorName,
  };

  return {
    replyTextTamil: renderAutoReplyTemplate(tamilTemplate, vars),
    replyTextEnglish: renderAutoReplyTemplate(englishTemplate, vars),
  };
}

export async function getReviewResponderTemplateConfig(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
  deps?: ReviewResponderDeps;
}): Promise<ReviewResponderTemplateConfigRecord> {
  const store = params.deps?.store || firestoreReviewResponderStore;
  const defaults = buildDefaultTemplateConfig({
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
  });
  if (!store.getTemplateConfig) {
    return defaults;
  }

  try {
    const saved = await store.getTemplateConfig(params.restaurantId, params.idToken);
    if (!saved) return defaults;
    return {
      ...defaults,
      ...saved,
      whatsappLink: saved.whatsappLink || defaults.whatsappLink,
      useTemplatesForAutoReply:
        typeof saved.useTemplatesForAutoReply === 'boolean'
          ? saved.useTemplatesForAutoReply
          : true,
    };
  } catch (err) {
    console.warn('[ReviewResponder] Using default templates:', (err as Error)?.message);
    return defaults;
  }
}

export async function saveReviewResponderTemplateConfig(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
  input: ReviewResponderTemplateConfigInput;
  deps?: ReviewResponderDeps;
}): Promise<ReviewResponderTemplateConfigRecord> {
  const store = params.deps?.store || firestoreReviewResponderStore;
  if (!store.saveTemplateConfig || !store.getTemplateConfig) {
    const err: any = new Error('Template storage is not configured.');
    err.status = 500;
    throw err;
  }

  const positiveTemplateTamil = String(params.input.positiveTemplateTamil || '').trim();
  const positiveTemplateEnglish = String(params.input.positiveTemplateEnglish || '').trim();
  const neutralTemplateTamil = String(params.input.neutralTemplateTamil || '').trim();
  const neutralTemplateEnglish = String(params.input.neutralTemplateEnglish || '').trim();

  if (
    !positiveTemplateTamil ||
    !positiveTemplateEnglish ||
    !neutralTemplateTamil ||
    !neutralTemplateEnglish
  ) {
    const err: any = new Error(
      'Positive and neutral templates in both Tamil and English are required.'
    );
    err.status = 400;
    throw err;
  }

  if (
    positiveTemplateTamil.length > 1500 ||
    positiveTemplateEnglish.length > 1500 ||
    neutralTemplateTamil.length > 1500 ||
    neutralTemplateEnglish.length > 1500
  ) {
    const err: any = new Error('Each template must be 1,500 characters or fewer.');
    err.status = 400;
    throw err;
  }

  const whatsappLink = sanitizeWhatsAppSuggestionsLink(params.input.whatsappLink);
  const useTemplatesForAutoReply =
    typeof params.input.useTemplatesForAutoReply === 'boolean'
      ? params.input.useTemplatesForAutoReply
      : true;

  const existing = await store.getTemplateConfig(params.restaurantId, params.idToken);
  const now = new Date().toISOString();

  const record: ReviewResponderTemplateConfigRecord = {
    id: existing?.id || 1,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    positiveTemplateTamil,
    positiveTemplateEnglish,
    neutralTemplateTamil,
    neutralTemplateEnglish,
    whatsappLink,
    useTemplatesForAutoReply,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  return store.saveTemplateConfig(params.restaurantId, record, Boolean(existing), params.idToken);
}

export async function resetReviewResponderTemplateConfig(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
  deps?: ReviewResponderDeps;
}): Promise<ReviewResponderTemplateConfigRecord> {
  return saveReviewResponderTemplateConfig({
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    input: {
      positiveTemplateTamil: DEFAULT_AUTO_REPLY_TEMPLATES.positiveTemplateTamil,
      positiveTemplateEnglish: DEFAULT_AUTO_REPLY_TEMPLATES.positiveTemplateEnglish,
      neutralTemplateTamil: DEFAULT_AUTO_REPLY_TEMPLATES.neutralTemplateTamil,
      neutralTemplateEnglish: DEFAULT_AUTO_REPLY_TEMPLATES.neutralTemplateEnglish,
      whatsappLink: getWhatsAppSuggestionsLink(),
      useTemplatesForAutoReply: true,
    },
    deps: params.deps,
  });
}

export function buildFallbackBilingualReply(params: {
  restaurantName?: string;
  authorName: string;
  rating: number;
  sentiment: ReviewResponderSentiment;
  whatsappLink: string;
}): { replyTextTamil: string; replyTextEnglish: string } {
  const safeName = String(params.authorName || 'விருந்தினர்').trim().slice(0, 60);
  const safeRestaurant = String(params.restaurantName || 'Paanagam').trim().slice(0, 120);
  const link = params.whatsappLink || DEFAULT_WHATSAPP_SUGGESTIONS_LINK;

  if (params.sentiment === 'negative') {
    return {
      replyTextTamil: `வணக்கம் ${safeName}, உங்களுக்கு ஏற்பட்ட சிரமத்திற்கு மனம் வருந்துகிறோம். எங்கள் சேவையை மேம்படுத்த உங்கள் ஆலோசனைகளை இங்கே பகிரவும்: ${link}`,
      replyTextEnglish: `Hello ${safeName}, we sincerely apologize for the inconvenience you experienced. Please share your suggestions so we can improve: ${link}`,
    };
  }

  if (params.sentiment === 'neutral') {
    return {
      replyTextTamil: renderAutoReplyTemplate(DEFAULT_AUTO_REPLY_TEMPLATES.neutralTemplateTamil, {
        restaurantName: safeRestaurant,
        whatsappLink: link,
        reviewerName: safeName,
      }),
      replyTextEnglish: renderAutoReplyTemplate(
        DEFAULT_AUTO_REPLY_TEMPLATES.neutralTemplateEnglish,
        {
          restaurantName: safeRestaurant,
          whatsappLink: link,
          reviewerName: safeName,
        }
      ),
    };
  }

  return {
    replyTextTamil: renderAutoReplyTemplate(DEFAULT_AUTO_REPLY_TEMPLATES.positiveTemplateTamil, {
      restaurantName: safeRestaurant,
      whatsappLink: link,
      reviewerName: safeName,
    }),
    replyTextEnglish: renderAutoReplyTemplate(
      DEFAULT_AUTO_REPLY_TEMPLATES.positiveTemplateEnglish,
      {
        restaurantName: safeRestaurant,
        whatsappLink: link,
        reviewerName: safeName,
      }
    ),
  };
}

export async function generateBilingualReplyText(params: {
  restaurantName: string;
  authorName: string;
  rating: number;
  sentiment: ReviewResponderSentiment;
  comment: string;
  source: ReviewResponderSource;
  whatsappLink: string;
  templateGuidance?: { replyTextTamil: string; replyTextEnglish: string };
}): Promise<{ replyTextTamil: string; replyTextEnglish: string }> {
  const fallback = params.templateGuidance || buildFallbackBilingualReply(params);
  const useAIRouter = shouldUseAIRouterForText();
  const apiKey = process.env.GEMINI_API_KEY;
  if (!useAIRouter && !isNonPlaceholderSecret(apiKey)) {
    return fallback;
  }

  try {
    const isNegative = params.sentiment === 'negative';
    const prompt = [
      `You are writing a customer review reply for the restaurant "${params.restaurantName}".`,
      `Platform: ${params.source === 'google_business' ? 'Google Business Profile' : 'Facebook'}`,
      `Reviewer name: ${params.authorName}`,
      `Star rating: ${params.rating}/5 (${params.sentiment})`,
      `Customer comment: "${params.comment}"`,
      '',
      'Strict rules:',
      '1. Return ONLY valid JSON with keys "replyTextTamil" and "replyTextEnglish".',
      '2. Keep each language short (1-2 brief sentences), warm, and polite.',
      '3. NEVER be promotional (no discounts, no offers, no ads, no menu upsells).',
      isNegative
        ? `4. Because this is a ${params.rating}-star negative review, politely apologize for their experience, ask for their suggestions to improve, and include this exact link in both Tamil and English: ${params.whatsappLink}`
        : `4. Because this is a ${params.rating}-star ${params.sentiment} review, thank them sincerely, ask for suggestions to improve, and include this exact link in both Tamil and English: ${params.whatsappLink}`,
    ].join('\n');

    let parsed: any;
    if (useAIRouter) {
      const routerRes = await executeAIRouterJson<any>({
        systemPrompt: 'You are a polite South Indian hospitality review responder. Return valid JSON only with keys "replyTextTamil" and "replyTextEnglish".',
        userPrompt: prompt,
        temperature: 0.3,
        maxTokens: 500,
      });
      parsed = routerRes.parsed;
    } else {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
      const response = await ai.models.generateContent({
        model: GEMINI_REVIEW_MODEL,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          temperature: 0.3,
        },
      });
      const rawText = String(response.text || '').trim();
      parsed = JSON.parse(rawText);
    }

    const tamil = String(parsed?.replyTextTamil || '').trim();
    const english = String(parsed?.replyTextEnglish || '').trim();
    if (!tamil || !english) {
      return fallback;
    }

    const ensured = ensureWhatsAppLinkInReply(tamil, english, params.whatsappLink);
    return {
      replyTextTamil: ensured.replyTextTamil,
      replyTextEnglish: ensured.replyTextEnglish,
    };
  } catch (err) {
    console.warn('[ReviewResponder] AI reply generation fallback used:', (err as Error)?.message);
    return fallback;
  }
}

export function formatOwnerNegativeReviewWhatsAppAlert(params: {
  restaurantName: string;
  review: IncomingExternalReview;
  replyTextTamil: string;
  replyTextEnglish: string;
}): string {
  const sourceLabel =
    params.review.source === 'google_business' ? 'Google Business Profile' : 'Meta (Facebook)';
  return [
    `[Review Alert - ${params.restaurantName}]`,
    `Source: ${sourceLabel}`,
    `Rating: ${params.review.rating}/5 Stars`,
    `Reviewer: ${params.review.authorName}`,
    `Review: "${params.review.comment}"`,
    '',
    'Draft Apology (Pending Your Approval - Not Posted):',
    `TA: ${params.replyTextTamil}`,
    `EN: ${params.replyTextEnglish}`,
    '',
    'Open your dashboard Reviews page to Approve, Edit, or Reject this draft.',
  ].join('\n');
}

export async function sendOwnerNegativeReviewWhatsAppAlert(params: {
  mode: ReviewResponderMode;
  ownerWhatsappNumber: string;
  restaurantName: string;
  review: IncomingExternalReview;
  replyTextTamil: string;
  replyTextEnglish: string;
  whatsappLink: string;
}): Promise<{ status: ReviewResponderWhatsappAlertStatus; preview: string; sentAt: string }> {
  const sentAt = new Date().toISOString();
  const preview = formatOwnerNegativeReviewWhatsAppAlert({
    restaurantName: params.restaurantName,
    review: params.review,
    replyTextTamil: params.replyTextTamil,
    replyTextEnglish: params.replyTextEnglish,
  }).slice(0, 4000);

  const token =
    process.env.REVIEW_RESPONDER_WHATSAPP_ACCESS_TOKEN || process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.REVIEW_RESPONDER_WHATSAPP_PHONE_NUMBER_ID;

  if (
    params.mode === 'live' &&
    isNonPlaceholderSecret(token) &&
    isNonPlaceholderSecret(phoneNumberId)
  ) {
    try {
      const response = await fetch(
        `https://graph.facebook.com/${resolveWhatsappGraphApiVersion()}/${encodeURIComponent(phoneNumberId!)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: params.ownerWhatsappNumber,
            type: 'text',
            text: {
              preview_url: false,
              body: preview,
            },
          }),
        }
      );

      if (response.ok) {
        return { status: 'sent_live', preview, sentAt };
      }
      const errBody = await response.text().catch(() => '');
      console.warn('[ReviewResponder] WhatsApp Cloud API alert failed:', response.status, errBody);
      return { status: 'failed', preview, sentAt };
    } catch (err) {
      console.warn('[ReviewResponder] WhatsApp Cloud API alert error:', (err as Error)?.message);
      return { status: 'failed', preview, sentAt };
    }
  }

  return {
    status: 'failed',
    preview,
    sentAt,
  };
}

export async function postReplyToGoogleBusinessProfile(params: {
  mode: ReviewResponderMode;
  externalReviewId: string;
  combinedReplyText: string;
}): Promise<{ deliveryChannel: 'google_api' | 'google_test_simulated' }> {
  const token = process.env.REVIEW_RESPONDER_GBP_ACCESS_TOKEN;
  const accountId = process.env.REVIEW_RESPONDER_GBP_ACCOUNT_ID;
  const locationId = process.env.REVIEW_RESPONDER_GBP_LOCATION_ID;

  if (
    params.mode === 'live' &&
    isNonPlaceholderSecret(token) &&
    isNonPlaceholderSecret(accountId) &&
    isNonPlaceholderSecret(locationId)
  ) {
    const endpoint = `https://mybusiness.googleapis.com/v4/accounts/${encodeURIComponent(
      accountId!
    )}/locations/${encodeURIComponent(locationId!)}/reviews/${encodeURIComponent(
      params.externalReviewId
    )}/reply`;

    const res = await fetch(endpoint, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ comment: params.combinedReplyText }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Google Business Profile reply failed (${res.status}): ${errText.slice(0, 200)}`);
    }

    return { deliveryChannel: 'google_api' };
  }

  const err: any = new Error(
    'Google Business Profile API credentials are not configured on the server. Set REVIEW_RESPONDER_GBP_ACCESS_TOKEN, REVIEW_RESPONDER_GBP_ACCOUNT_ID, and REVIEW_RESPONDER_GBP_LOCATION_ID to post live replies.'
  );
  err.status = 422;
  throw err;
}

function parseGoogleStarRating(starRating: unknown): number {
  if (typeof starRating === 'number' && Number.isFinite(starRating)) {
    return Math.max(1, Math.min(5, Math.round(starRating)));
  }
  const map: Record<string, number> = {
    ONE: 1,
    TWO: 2,
    THREE: 3,
    FOUR: 4,
    FIVE: 5,
  };
  return map[String(starRating || '').toUpperCase()] || 5;
}

export async function fetchExternalReviewsForMode(
  mode: ReviewResponderMode
): Promise<IncomingExternalReview[]> {
  if (mode === 'test') {
    return [];
  }

  const fetched: IncomingExternalReview[] = [];

  // 1. Google Business Profile live reviews (server-side env secrets)
  const gbpToken = process.env.REVIEW_RESPONDER_GBP_ACCESS_TOKEN;
  const gbpAccountId = process.env.REVIEW_RESPONDER_GBP_ACCOUNT_ID;
  const gbpLocationId = process.env.REVIEW_RESPONDER_GBP_LOCATION_ID;
  if (
    isNonPlaceholderSecret(gbpToken) &&
    isNonPlaceholderSecret(gbpAccountId) &&
    isNonPlaceholderSecret(gbpLocationId)
  ) {
    try {
      const res = await fetch(
        `https://mybusiness.googleapis.com/v4/accounts/${encodeURIComponent(
          gbpAccountId!
        )}/locations/${encodeURIComponent(gbpLocationId!)}/reviews?pageSize=50`,
        {
          headers: { Authorization: `Bearer ${gbpToken}` },
        }
      );
      if (res.ok) {
        const json: any = await res.json();
        const reviews = Array.isArray(json?.reviews) ? json.reviews : [];
        for (const r of reviews) {
          const externalId = String(r?.reviewId || r?.name || '').trim();
          if (!externalId) continue;
          fetched.push({
            source: 'google_business',
            externalReviewId: externalId,
            authorName: String(r?.reviewer?.displayName || 'Google Guest').slice(0, 160),
            rating: parseGoogleStarRating(r?.starRating),
            comment: String(r?.comment || '(No written comment)').slice(0, 4000),
            reviewDate: String(r?.updateTime || r?.createTime || new Date().toISOString()),
          });
        }
      }
    } catch (err) {
      console.warn('[ReviewResponder] Failed to fetch Google Business reviews:', (err as Error)?.message);
    }
  }

  // 2. Meta (Facebook) Page reviews / recommendations (server-side env secrets)
  const fbToken = process.env.REVIEW_RESPONDER_META_PAGE_ACCESS_TOKEN;
  const fbPageId = process.env.REVIEW_RESPONDER_META_PAGE_ID;
  if (isNonPlaceholderSecret(fbToken) && isNonPlaceholderSecret(fbPageId)) {
    try {
      const url = new URL(`https://graph.facebook.com/v21.0/${encodeURIComponent(fbPageId!)}/ratings`);
      url.searchParams.set('fields', 'reviewer,rating,review_text,created_time,recommendation_type,open_graph_story');
      url.searchParams.set('limit', '50');
      const res = await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${fbToken}` },
      });
      if (res.ok) {
        const json: any = await res.json();
        const items = Array.isArray(json?.data) ? json.data : [];
        for (const item of items) {
          const externalId = String(item?.open_graph_story?.id || `${item?.reviewer?.id || 'fb'}_${item?.created_time || ''}`).trim();
          if (!externalId) continue;
          const numericRating =
            typeof item?.rating === 'number' && Number.isFinite(item.rating)
              ? Math.max(1, Math.min(5, Math.round(item.rating)))
              : item?.recommendation_type === 'negative'
                ? 2
                : 5;
          fetched.push({
            source: 'facebook',
            externalReviewId: externalId,
            authorName: String(item?.reviewer?.name || 'Facebook Guest').slice(0, 160),
            rating: numericRating,
            comment: String(item?.review_text || '(No written comment)').slice(0, 4000),
            reviewDate: String(item?.created_time || new Date().toISOString()),
          });
        }
      }
    } catch (err) {
      console.warn('[ReviewResponder] Failed to fetch Meta Facebook reviews:', (err as Error)?.message);
    }
  }

  return fetched;
}

export async function processIncomingReviewsForRestaurant(params: {
  restaurantId: number;
  restaurantName: string;
  ownerUid: string;
  idToken: string;
  trigger: ReviewResponderSyncTrigger;
  incomingReviews: IncomingExternalReview[];
  modeOverride?: ReviewResponderMode;
  deps?: ReviewResponderDeps;
}): Promise<{
  syncLog: ReviewResponderSyncLogRecord;
  createdItems: ReviewResponderItemView[];
  skippedDuplicatesCount: number;
}> {
  const store = params.deps?.store || firestoreReviewResponderStore;
  const generateReplyFn = params.deps?.generateReply || generateBilingualReplyText;
  const sendWhatsAppAlertFn = params.deps?.sendWhatsAppAlert || sendOwnerNegativeReviewWhatsAppAlert;
  const postGoogleReplyFn = params.deps?.postGoogleReply || postReplyToGoogleBusinessProfile;

  const credStatus = getReviewResponderCredentialStatus();
  const mode: ReviewResponderMode = params.modeOverride || credStatus.mode;
  const templateConfig = await getReviewResponderTemplateConfig({
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    deps: params.deps,
  });
  const whatsappLink = templateConfig.whatsappLink || getWhatsAppSuggestionsLink();
  const ownerWhatsappNumber = getOwnerWhatsAppNumber();

  const [existingReviews, existingReplies] = await Promise.all([
    store.listReviews(params.restaurantId, params.ownerUid, params.idToken),
    store.listReplies(params.restaurantId, params.ownerUid, params.idToken),
  ]);

  // Strict idempotency set: never reply twice to the same review across either collection
  const existingDedupeKeys = new Set<string>();
  for (const r of existingReviews) {
    if (r?.dedupeKey) existingDedupeKeys.add(r.dedupeKey);
  }
  for (const rep of existingReplies) {
    if (rep?.dedupeKey) existingDedupeKeys.add(rep.dedupeKey);
  }

  let newReviewsFound = 0;
  let autoRepliedCount = 0;
  let pendingApprovalCount = 0;
  let manualCopyCount = 0;
  let skippedDuplicatesCount = 0;
  let whatsappAlertsSent = 0;
  const createdItems: ReviewResponderItemView[] = [];

  for (const rawReview of params.incomingReviews) {
    const rating = Math.max(1, Math.min(5, Math.round(Number(rawReview.rating) || 5)));
    const source: ReviewResponderSource =
      rawReview.source === 'facebook' ? 'facebook' : 'google_business';
    const dedupeKey = buildDedupeKey(source, rawReview.externalReviewId);

    if (existingDedupeKeys.has(dedupeKey)) {
      skippedDuplicatesCount += 1;
      continue;
    }
    existingDedupeKeys.add(dedupeKey);
    newReviewsFound += 1;

    const now = new Date().toISOString();
    const sentiment = classifyStarRating(rating);
    const apiPostingSupported = isApiPostingSupportedForSource(source);

    let generated: { replyTextTamil: string; replyTextEnglish: string };
    if (
      (sentiment === 'positive' || sentiment === 'neutral') &&
      templateConfig.useTemplatesForAutoReply
    ) {
      generated = renderConfiguredBilingualReply({
        templateConfig,
        restaurantName: params.restaurantName,
        authorName: rawReview.authorName,
        sentiment,
      });
    } else {
      const templateGuidance =
        sentiment === 'positive' || sentiment === 'neutral'
          ? renderConfiguredBilingualReply({
              templateConfig,
              restaurantName: params.restaurantName,
              authorName: rawReview.authorName,
              sentiment,
            })
          : undefined;
      generated = await generateReplyFn({
        restaurantName: params.restaurantName,
        authorName: rawReview.authorName,
        rating,
        sentiment,
        comment: rawReview.comment,
        source,
        whatsappLink,
        ...(templateGuidance ? { templateGuidance } : {}),
      } as any);
    }
    const ensured = ensureWhatsAppLinkInReply(
      generated.replyTextTamil,
      generated.replyTextEnglish,
      whatsappLink
    );

    let replyStatus: ReviewResponderReplyStatus;
    let deliveryChannel: ReviewResponderDeliveryChannel;
    let manualCopyRequired = false;
    let autoReplied = false;
    let postedAt: string | null = null;
    let whatsappAlertStatus: ReviewResponderWhatsappAlertStatus = 'not_needed';
    let whatsappAlertSentAt: string | null = null;
    let whatsappAlertPreview: string | null = null;
    let whatsappAlertSent = false;

    if (sentiment === 'negative') {
      // 1-2 stars: NEVER auto-post. Save draft as pending_approval and alert owner on WhatsApp.
      replyStatus = 'pending_approval';
      deliveryChannel = 'not_sent';
      manualCopyRequired = !apiPostingSupported;
      autoReplied = false;
      pendingApprovalCount += 1;

      const alertResult = await sendWhatsAppAlertFn({
        mode,
        ownerWhatsappNumber,
        restaurantName: params.restaurantName,
        review: { ...rawReview, source, rating },
        replyTextTamil: ensured.replyTextTamil,
        replyTextEnglish: ensured.replyTextEnglish,
        whatsappLink,
      });

      whatsappAlertStatus = alertResult.status;
      whatsappAlertSentAt = alertResult.sentAt;
      whatsappAlertPreview = alertResult.preview;
      whatsappAlertSent =
        alertResult.status === 'sent_live' || alertResult.status === 'simulated_test_mode';
      if (whatsappAlertSent) {
        whatsappAlertsSent += 1;
      }
    } else if (apiPostingSupported) {
      // 4-5 stars (positive) and 3 stars (neutral) on Google Business Profile: auto-reply immediately.
      const postResult = await postGoogleReplyFn({
        mode,
        externalReviewId: rawReview.externalReviewId,
        combinedReplyText: ensured.combinedReplyText,
      });
      replyStatus = 'posted';
      deliveryChannel = postResult.deliveryChannel;
      manualCopyRequired = false;
      autoReplied = true;
      postedAt = now;
      autoRepliedCount += 1;
    } else {
      // Facebook API cannot post replies directly: draft for manual copy & paste.
      replyStatus = 'manual_copy_needed';
      deliveryChannel = 'facebook_manual_paste';
      manualCopyRequired = true;
      autoReplied = false;
      manualCopyCount += 1;
    }

    const reviewId = nextNumericId();
    const replyId = nextNumericId();

    const reviewRecord: ReviewResponderReviewRecord = {
      id: reviewId,
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      source,
      externalReviewId: String(rawReview.externalReviewId).trim().slice(0, 160),
      dedupeKey,
      authorName: String(rawReview.authorName || 'Guest').trim().slice(0, 160),
      rating,
      sentiment,
      comment: String(rawReview.comment || '').trim().slice(0, 4000),
      reviewDate: String(rawReview.reviewDate || now).slice(0, 64),
      mode,
      replyStatus,
      apiPostingSupported,
      whatsappAlertStatus,
      whatsappAlertSentAt,
      whatsappAlertPreview,
      createdAt: now,
      updatedAt: now,
    };

    const replyRecord: ReviewResponderReplyRecord = {
      id: replyId,
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      reviewId,
      dedupeKey,
      source,
      rating,
      sentiment,
      replyTextTamil: ensured.replyTextTamil,
      replyTextEnglish: ensured.replyTextEnglish,
      combinedReplyText: ensured.combinedReplyText,
      whatsappLink,
      status: replyStatus,
      deliveryChannel,
      manualCopyRequired,
      autoReplied,
      whatsappAlertSent,
      approvedByEmail: null,
      approvedAt: null,
      postedAt,
      rejectedAt: null,
      rejectionReason: null,
      createdAt: now,
      updatedAt: now,
    };

    const savedReview = await store.createReview(params.restaurantId, reviewRecord, params.idToken);
    const savedReply = await store.createReply(params.restaurantId, replyRecord, params.idToken);
    createdItems.push({ review: savedReview, reply: savedReply });
  }

  const checkedAt = new Date().toISOString();
  const syncLog: ReviewResponderSyncLogRecord = {
    id: nextNumericId(),
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    trigger: params.trigger,
    mode,
    checkedAt,
    newReviewsFound,
    autoRepliedCount,
    pendingApprovalCount,
    manualCopyCount,
    skippedDuplicatesCount,
    whatsappAlertsSent,
    status: 'success',
    note:
      newReviewsFound > 0
        ? `Processed ${newReviewsFound} new review(s): ${autoRepliedCount} auto-replied, ${pendingApprovalCount} pending approval, ${manualCopyCount} Facebook manual drafts.`
        : `Checked Google Business Profile & Meta Facebook: no new reviews (${skippedDuplicatesCount} already processed).`,
    createdAt: checkedAt,
  };

  const savedLog = await store.createSyncLog(params.restaurantId, syncLog, params.idToken);
  recordPollTimestamp(params.restaurantId, checkedAt);

  return {
    syncLog: savedLog,
    createdItems,
    skippedDuplicatesCount,
  };
}

export async function approveReviewResponderReply(params: {
  restaurantId: number;
  replyId: number;
  ownerEmail: string;
  idToken: string;
  deps?: ReviewResponderDeps;
}): Promise<ReviewResponderItemView> {
  const store = params.deps?.store || firestoreReviewResponderStore;
  const postGoogleReplyFn = params.deps?.postGoogleReply || postReplyToGoogleBusinessProfile;

  const reply = await store.getReply(params.restaurantId, params.replyId, params.idToken);
  if (!reply) {
    const err: any = new Error('Reply draft not found.');
    err.status = 404;
    throw err;
  }
  if (reply.status === 'posted') {
    const err: any = new Error('This review has already been replied to. Duplicate replies are blocked.');
    err.status = 409;
    throw err;
  }

  const review = await store.getReview(params.restaurantId, reply.reviewId, params.idToken);
  if (!review) {
    const err: any = new Error('Parent review record not found.');
    err.status = 404;
    throw err;
  }
  if (review.replyStatus === 'posted') {
    const err: any = new Error('This review already has a posted reply. Duplicate replies are blocked.');
    err.status = 409;
    throw err;
  }

  const now = new Date().toISOString();
  const mode = getReviewResponderCredentialStatus().mode;

  // If Facebook API posting is unsupported, approve moves it cleanly to manual_copy_needed
  if (!isApiPostingSupportedForSource(reply.source)) {
    const updatedReply = await store.patchReply(
      params.restaurantId,
      reply.id,
      {
        status: 'manual_copy_needed',
        deliveryChannel: 'facebook_manual_paste',
        manualCopyRequired: true,
        approvedByEmail: params.ownerEmail,
        approvedAt: now,
        updatedAt: now,
      },
      params.idToken
    );

    const updatedReview = await store.patchReview(
      params.restaurantId,
      review.id,
      {
        replyStatus: 'manual_copy_needed',
        updatedAt: now,
      },
      params.idToken
    );

    return { review: updatedReview, reply: updatedReply };
  }

  const postResult = await postGoogleReplyFn({
    mode,
    externalReviewId: review.externalReviewId,
    combinedReplyText: reply.combinedReplyText,
  });

  const updatedReply = await store.patchReply(
    params.restaurantId,
    reply.id,
    {
      status: 'posted',
      deliveryChannel: postResult.deliveryChannel,
      manualCopyRequired: false,
      approvedByEmail: params.ownerEmail,
      approvedAt: now,
      postedAt: now,
      updatedAt: now,
    },
    params.idToken
  );

  const updatedReview = await store.patchReview(
    params.restaurantId,
    review.id,
    {
      replyStatus: 'posted',
      updatedAt: now,
    },
    params.idToken
  );

  return { review: updatedReview, reply: updatedReply };
}

export async function editReviewResponderReply(params: {
  restaurantId: number;
  replyId: number;
  replyTextTamil: string;
  replyTextEnglish: string;
  idToken: string;
  deps?: ReviewResponderDeps;
}): Promise<ReviewResponderReplyRecord> {
  const store = params.deps?.store || firestoreReviewResponderStore;
  const reply = await store.getReply(params.restaurantId, params.replyId, params.idToken);
  if (!reply) {
    const err: any = new Error('Reply draft not found.');
    err.status = 404;
    throw err;
  }
  if (reply.status === 'posted') {
    const err: any = new Error('Cannot edit a reply that has already been posted.');
    err.status = 409;
    throw err;
  }

  const cleanTamil = String(params.replyTextTamil || '').trim();
  const cleanEnglish = String(params.replyTextEnglish || '').trim();
  if (!cleanTamil || !cleanEnglish) {
    const err: any = new Error('Both Tamil and English reply texts are required.');
    err.status = 400;
    throw err;
  }

  const ensured = ensureWhatsAppLinkInReply(
    cleanTamil,
    cleanEnglish,
    reply.whatsappLink || getWhatsAppSuggestionsLink()
  );
  const now = new Date().toISOString();

  return store.patchReply(
    params.restaurantId,
    reply.id,
    {
      replyTextTamil: ensured.replyTextTamil,
      replyTextEnglish: ensured.replyTextEnglish,
      combinedReplyText: ensured.combinedReplyText,
      updatedAt: now,
    },
    params.idToken
  );
}

export async function rejectReviewResponderReply(params: {
  restaurantId: number;
  replyId: number;
  reason?: string;
  idToken: string;
  deps?: ReviewResponderDeps;
}): Promise<ReviewResponderItemView> {
  const store = params.deps?.store || firestoreReviewResponderStore;
  const reply = await store.getReply(params.restaurantId, params.replyId, params.idToken);
  if (!reply) {
    const err: any = new Error('Reply draft not found.');
    err.status = 404;
    throw err;
  }
  if (reply.status === 'posted') {
    const err: any = new Error('Cannot reject a reply that has already been posted.');
    err.status = 409;
    throw err;
  }

  const review = await store.getReview(params.restaurantId, reply.reviewId, params.idToken);
  if (!review) {
    const err: any = new Error('Parent review record not found.');
    err.status = 404;
    throw err;
  }

  const now = new Date().toISOString();
  const updatedReply = await store.patchReply(
    params.restaurantId,
    reply.id,
    {
      status: 'rejected',
      deliveryChannel: 'not_sent',
      rejectedAt: now,
      rejectionReason: String(params.reason || 'Rejected by owner').trim().slice(0, 500),
      updatedAt: now,
    },
    params.idToken
  );

  const updatedReview = await store.patchReview(
    params.restaurantId,
    review.id,
    {
      replyStatus: 'rejected',
      updatedAt: now,
    },
    params.idToken
  );

  return { review: updatedReview, reply: updatedReply };
}

export async function markManualReplyPasted(params: {
  restaurantId: number;
  replyId: number;
  ownerEmail: string;
  idToken: string;
  deps?: ReviewResponderDeps;
}): Promise<ReviewResponderItemView> {
  const store = params.deps?.store || firestoreReviewResponderStore;
  const reply = await store.getReply(params.restaurantId, params.replyId, params.idToken);
  if (!reply) {
    const err: any = new Error('Reply draft not found.');
    err.status = 404;
    throw err;
  }
  if (reply.status === 'posted') {
    const err: any = new Error('This review reply is already marked as posted.');
    err.status = 409;
    throw err;
  }

  const review = await store.getReview(params.restaurantId, reply.reviewId, params.idToken);
  if (!review) {
    const err: any = new Error('Parent review record not found.');
    err.status = 404;
    throw err;
  }

  const now = new Date().toISOString();
  const updatedReply = await store.patchReply(
    params.restaurantId,
    reply.id,
    {
      status: 'posted',
      deliveryChannel: 'facebook_manual_paste',
      manualCopyRequired: false,
      approvedByEmail: reply.approvedByEmail || params.ownerEmail,
      approvedAt: reply.approvedAt || now,
      postedAt: now,
      updatedAt: now,
    },
    params.idToken
  );

  const updatedReview = await store.patchReview(
    params.restaurantId,
    review.id,
    {
      replyStatus: 'posted',
      updatedAt: now,
    },
    params.idToken
  );

  return { review: updatedReview, reply: updatedReply };
}

// --- 15-Minute Server-Side Polling Scheduler ---
interface PollingTarget {
  restaurantId: number;
  restaurantName: string;
  ownerUid: string;
  idToken: string;
  registeredAtMs: number;
}

const pollingTargets = new Map<number, PollingTarget>();
const lastPolledByRestaurant = new Map<number, string>();
let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let schedulerStartedAtMs = Date.now();

function recordPollTimestamp(restaurantId: number, isoTimestamp: string): void {
  lastPolledByRestaurant.set(restaurantId, isoTimestamp);
}

export function registerReviewResponderPollingTarget(target: {
  restaurantId: number;
  restaurantName: string;
  ownerUid: string;
  idToken: string;
}): void {
  pollingTargets.set(target.restaurantId, {
    ...target,
    registeredAtMs: Date.now(),
  });
}

export function getPollingTimestamps(restaurantId: number): {
  pollIntervalMinutes: number;
  lastPolledAt: string | null;
  nextPollAt: string;
} {
  const pollIntervalMinutes = getPollIntervalMinutes();
  const intervalMs = pollIntervalMinutes * 60 * 1000;
  const lastPolledAt = lastPolledByRestaurant.get(restaurantId) || null;
  const baseMs = lastPolledAt ? new Date(lastPolledAt).getTime() : schedulerStartedAtMs;
  const nextPollAt = new Date(
    Number.isFinite(baseMs) ? baseMs + intervalMs : Date.now() + intervalMs
  ).toISOString();

  return {
    pollIntervalMinutes,
    lastPolledAt,
    nextPollAt,
  };
}

export async function runScheduledReviewResponderPollPass(): Promise<void> {
  if (pollingTargets.size === 0) return;

  const { withDistributedLease } = await import('../lib/distributed-lease.ts');
  await withDistributedLease(
    {
      leaseKey: 'scheduler_review_responder_15m',
      ttlMs: 120_000,
    },
    async () => {
      const mode = getReviewResponderCredentialStatus().mode;
      for (const target of pollingTargets.values()) {
        try {
          const incomingReviews = await fetchExternalReviewsForMode(mode);
          await processIncomingReviewsForRestaurant({
            restaurantId: target.restaurantId,
            restaurantName: target.restaurantName,
            ownerUid: target.ownerUid,
            idToken: target.idToken,
            trigger: 'scheduled_15m',
            incomingReviews,
            modeOverride: mode,
          });
        } catch (err) {
          // Token expiration after long idle is expected; next owner session refreshes target token automatically
          console.warn(
            `[ReviewResponder] 15-min poll skipped for restaurant ${target.restaurantId}:`,
            (err as Error)?.message
          );
        }
      }
    }
  );
}

export function startReviewResponderScheduler(): void {
  if (schedulerTimer) return;
  const intervalMinutes = getPollIntervalMinutes();
  const intervalMs = intervalMinutes * 60 * 1000;
  schedulerStartedAtMs = Date.now();

  schedulerTimer = setInterval(() => {
    void runScheduledReviewResponderPollPass();
  }, intervalMs);

  if (typeof schedulerTimer.unref === 'function') {
    schedulerTimer.unref();
  }

  console.log(
    `[ReviewResponder] Server-side polling scheduler active (every ${intervalMinutes} minutes, mode=${getReviewResponderCredentialStatus().mode}).`
  );
}

export async function getReviewResponderState(params: {
  restaurantId: number;
  restaurantName: string;
  ownerUid: string;
  idToken: string;
  autoSeedInTestMode?: boolean;
  deps?: ReviewResponderDeps;
}): Promise<ReviewResponderStateResponse> {
  const store = params.deps?.store || firestoreReviewResponderStore;
  const credStatus = getReviewResponderCredentialStatus();

  registerReviewResponderPollingTarget({
    restaurantId: params.restaurantId,
    restaurantName: params.restaurantName,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
  });

  let [reviews, replies, syncLogs] = await Promise.all([
    store.listReviews(params.restaurantId, params.ownerUid, params.idToken),
    store.listReplies(params.restaurantId, params.ownerUid, params.idToken),
    store.listSyncLogs(params.restaurantId, params.ownerUid, params.idToken),
  ]);

  // Strictly live-only: auto-purge any legacy seeded or simulated test-mode reviews from Firestore
  const isLegacyDemoReview = (r: ReviewResponderReviewRecord): boolean =>
    isSeededUnifiedFeedbackRecord(r as unknown as Record<string, any>) ||
    r.mode === 'test' ||
    String(r.externalReviewId || '').includes('_sim_');

  const seededReviews = reviews.filter(isLegacyDemoReview);
  if (seededReviews.length > 0 && store === firestoreReviewResponderStore && params.idToken) {
    await Promise.allSettled(
      seededReviews.map((r) =>
        deleteDoc(
          `restaurants/${params.restaurantId}/${REVIEW_RESPONDER_COLLECTIONS.reviews}/${r.id}`,
          params.idToken
        )
      )
    );
  }
  reviews = reviews.filter((r) => !isLegacyDemoReview(r));

  const replyByReviewId = new Map<number, ReviewResponderReplyRecord>();
  for (const rep of replies) {
    replyByReviewId.set(rep.reviewId, rep);
  }

  const sortedReviews = [...reviews].sort((a, b) =>
    String(b.reviewDate || b.createdAt).localeCompare(String(a.reviewDate || a.createdAt))
  );
  const sortedLogs = [...syncLogs]
    .sort((a, b) => String(b.checkedAt).localeCompare(String(a.checkedAt)))
    .slice(0, 12);

  if (sortedLogs[0]?.checkedAt && !lastPolledByRestaurant.has(params.restaurantId)) {
    recordPollTimestamp(params.restaurantId, sortedLogs[0].checkedAt);
  }

  const items: ReviewResponderItemView[] = sortedReviews.map((review) => ({
    review,
    reply: replyByReviewId.get(review.id) || null,
  }));

  const summary = {
    totalReviews: items.length,
    postedCount: items.filter((i) => i.review.replyStatus === 'posted').length,
    pendingApprovalCount: items.filter((i) => i.review.replyStatus === 'pending_approval').length,
    manualCopyCount: items.filter((i) => i.review.replyStatus === 'manual_copy_needed').length,
    rejectedCount: items.filter((i) => i.review.replyStatus === 'rejected').length,
    positiveCount: items.filter((i) => i.review.sentiment === 'positive').length,
    neutralCount: items.filter((i) => i.review.sentiment === 'neutral').length,
    negativeCount: items.filter((i) => i.review.sentiment === 'negative').length,
    whatsappAlertsSentCount: items.filter(
      (i) => i.review.whatsappAlertStatus === 'sent_live'
    ).length,
  };

  const timing = getPollingTimestamps(params.restaurantId);
  const templateConfig = await getReviewResponderTemplateConfig({
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    deps: params.deps,
  });

  return {
    restaurantId: params.restaurantId,
    mode: credStatus.mode,
    pollIntervalMinutes: timing.pollIntervalMinutes,
    lastPolledAt: timing.lastPolledAt,
    nextPollAt: timing.nextPollAt,
    whatsappSuggestionsLink: templateConfig.whatsappLink || credStatus.whatsappSuggestionsLink,
    ownerWhatsappNumber: credStatus.ownerWhatsappNumber,
    credentialsStatus: credStatus,
    templateConfig,
    summary,
    items,
    syncLogs: sortedLogs,
  };
}
