import crypto from 'crypto';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  CampaignRecommendationFromFeedback,
  CategorySentimentStat,
  CorrectiveActionItem,
  CustomerExperienceIntelligence,
  CustomerExperienceReport,
  FeedbackCategoryKey,
  FeedbackIntentType,
  MenuItem,
  NegativeSentimentTrendAlert,
  OperationalImprovementSuggestion,
  ProductSentimentStat,
  RecurringComplaintCluster,
  ReviewAnalysisItem,
  ReviewExperienceSettings,
  ReviewItem,
  ReviewLanguageCode,
  ReviewResponseItem,
  ReviewResponseTemplateCategory,
  ReviewSentimentTrendsReport,
  ReviewsOverviewMetrics,
  ReviewTopicCategory,
  ReviewWorkflowStatus,
  SentimentTrendPeriodPoint,
  SeriousAlertType,
  SeriousComplaintAlertItem,
  TopicSentimentTrendSummary,
} from '../lib/api.ts';
import { AiProviderError } from './ai-provider.ts';
import { executeAIRouterJson, shouldUseAIRouterForText } from './airouter-provider.ts';

export const GEMINI_REVIEWS_MODEL = 'gemini-4-hydrogen';

export const REVIEW_TOPICS: ReviewTopicCategory[] = [
  'Food',
  'Taste',
  'Price',
  'Service',
  'Staff',
  'Hygiene',
  'Ambience',
  'Waiting Time',
  'Delivery',
  'Other',
];

export const FEEDBACK_CATEGORIES: Array<{
  key: FeedbackCategoryKey;
  label: string;
  tamilLabel: string;
  ownerRole: string;
  recommendedFix: string;
  keywords: string[];
}> = [
  {
    key: 'taste',
    label: 'Taste',
    tamilLabel: 'சுவை',
    ownerRole: 'Head Barista & Kitchen Lead',
    recommendedFix:
      'Calibrate decoction ratio, spice balance, and serving temperature checks for signature drinks and snacks each shift.',
    keywords: [
      'taste',
      'tasty',
      'flavour',
      'flavor',
      'delicious',
      'yummy',
      'bland',
      'bitter',
      'watery',
      'overly sweet',
      'too sweet',
      'salty',
      'spicy',
      'burnt',
      'strong',
      'aroma',
      'authentic',
      'rusi',
      'suvai',
      'sema',
      'mokka',
      'ருசி',
      'சுவை',
      'கசப்பு',
      'இனிப்பு',
    ],
  },
  {
    key: 'quality',
    label: 'Quality',
    tamilLabel: 'தரம்',
    ownerRole: 'Kitchen & Inventory Supervisor',
    recommendedFix:
      'Audit raw ingredient freshness, milk quality, palm jaggery consistency, and batch holding times across morning and evening peaks.',
    keywords: [
      'quality',
      'fresh',
      'stale',
      'cold',
      'hot',
      'suda',
      'spoiled',
      'soggy',
      'crispy',
      'oily',
      'portion',
      'quantity',
      'ingredients',
      'milk',
      'decoction',
      'தரம்',
      'புதிய',
      'பழைய',
      'சூடான',
    ],
  },
  {
    key: 'pricing',
    label: 'Pricing',
    tamilLabel: 'விலை',
    ownerRole: 'Store Manager & Owner',
    recommendedFix:
      'Review portion-to-price alignment and highlight clear combo pricing on the Valayapatty counter board.',
    keywords: [
      'price',
      'pricing',
      'costly',
      'expensive',
      'overpriced',
      'affordable',
      'reasonable',
      'value',
      'worth',
      'cheap',
      'rate',
      'bill',
      'overcharged',
      'விலை',
      'அதிகம்',
      'நியாயமான',
    ],
  },
  {
    key: 'hygiene',
    label: 'Hygiene',
    tamilLabel: 'சுத்தம்',
    ownerRole: 'Store Manager & Sanitation Lead',
    recommendedFix:
      'Enforce hourly counter, tumbler, dining table, and washroom sanitation checklists with signed shift inspections.',
    keywords: [
      'hygiene',
      'clean',
      'cleanliness',
      'neat',
      'dirty',
      'unclean',
      'unhygienic',
      'washroom',
      'restroom',
      'flies',
      'insect',
      'cockroach',
      'hair',
      'worm',
      'dust',
      'smell',
      'sanitation',
      'சுத்தம்',
      'அழுக்கு',
      'சுகாதாரம்',
    ],
  },
  {
    key: 'staff_behaviour',
    label: 'Staff Behaviour',
    tamilLabel: 'பணியாளர் நடத்தை',
    ownerRole: 'Floor Supervisor',
    recommendedFix:
      'Conduct shift hospitality coaching on warm Tamil greetings, respectful tone, and calm escalation handling.',
    keywords: [
      'staff',
      'waiter',
      'server',
      'cashier',
      'manager',
      'owner',
      'behaviour',
      'behavior',
      'attitude',
      'rude',
      'impolite',
      'arrogant',
      'shouting',
      'friendly',
      'polite',
      'courteous',
      'welcoming',
      'humble',
      'பணியாளர்',
      'நடத்தை',
      'மரியாதை',
      'அன்பான',
    ],
  },
  {
    key: 'waiting_time',
    label: 'Waiting Time',
    tamilLabel: 'காத்திருப்பு நேரம்',
    ownerRole: 'Shift Supervisor',
    recommendedFix:
      'Streamline token calling, pre-prep evening snack batters before 4:30 PM, and separate takeaway coffee handoffs during rush hours.',
    keywords: [
      'wait',
      'waiting',
      'delay',
      'delayed',
      'slow',
      'late',
      'queue',
      'long time',
      'minutes',
      'quick',
      'fast',
      'prompt',
      'speed',
      'late aaguthu',
      'நேரம்',
      'தாமதம்',
      'காத்திருப்பு',
      'வேகம்',
    ],
  },
  {
    key: 'ambience',
    label: 'Ambience',
    tamilLabel: 'சூழல்',
    ownerRole: 'Store Manager',
    recommendedFix:
      'Inspect seating comfort, lighting warmth, ventilation, parking guidance, and music volume during busy evening hours.',
    keywords: [
      'ambience',
      'ambiance',
      'atmosphere',
      'vibe',
      'cozy',
      'seating',
      'chairs',
      'decor',
      'lighting',
      'music',
      'noise',
      'noisy',
      'crowded',
      'parking',
      'ac',
      'ventilation',
      'space',
      'இருக்கை',
      'சூழல்',
      'அமைதி',
    ],
  },
  {
    key: 'service',
    label: 'Service',
    tamilLabel: 'சேவை',
    ownerRole: 'Shift Supervisor',
    recommendedFix:
      'Standardize order verification before handoff and ensure billing, takeaway packing, and table follow-up run smoothly.',
    keywords: [
      'service',
      'order',
      'wrong order',
      'missing item',
      'billing',
      'parcel',
      'takeaway',
      'packaging',
      'hospitality',
      'experience',
      'delivery',
      'சர்வீஸ்',
      'சேவை',
      'ஆர்டர்',
    ],
  },
];

export const DEFAULT_PAANAGAM_PRODUCTS: Array<{
  canonicalName: string;
  tamilName: string;
  synonyms: string[];
}> = [
  {
    canonicalName: 'Filter Coffee',
    tamilName: 'பில்டர் காபி',
    synonyms: [
      'filter coffee',
      'degree coffee',
      'kaapi',
      'kapi',
      'coffee',
      'காபி',
      'பில்டர் காபி',
      'டிகிரி காபி',
    ],
  },
  {
    canonicalName: 'Karupatti Coffee',
    tamilName: 'கருப்பட்டி காபி',
    synonyms: [
      'karupatti coffee',
      'karupatti kaapi',
      'karupatti',
      'palm jaggery coffee',
      'jaggery coffee',
      'கருப்பட்டி காபி',
      'கருப்பட்டி',
    ],
  },
  {
    canonicalName: 'Sukku Coffee',
    tamilName: 'சுக்கு காபி',
    synonyms: [
      'sukku coffee',
      'sukku malli',
      'sukku kaapi',
      'sukku',
      'dry ginger coffee',
      'சுக்கு காபி',
      'சுக்கு மல்லி',
      'சுக்கு',
    ],
  },
  {
    canonicalName: 'Ginger Tea',
    tamilName: 'இஞ்சி டீ',
    synonyms: [
      'ginger tea',
      'ginger honey tea',
      'inji tea',
      'inji chai',
      'ginger chai',
      'இஞ்சி டீ',
      'இஞ்சி தேநீர்',
      'இஞ்சி தேன் டீ',
    ],
  },
  {
    canonicalName: 'Lemon Tea',
    tamilName: 'எலுமிச்சை டீ',
    synonyms: [
      'lemon tea',
      'lemongrass tea',
      'lemon grass tea',
      'எலுமிச்சை டீ',
      'லெமன் டீ',
      'எலுமிச்சை தேநீர்',
    ],
  },
  {
    canonicalName: 'Bun Muska',
    tamilName: 'பன் மஸ்கா',
    synonyms: ['bun muska', 'bun maska', 'butter bun', 'பன் மஸ்கா'],
  },
  {
    canonicalName: 'Pani Puri',
    tamilName: 'பானி பூரி',
    synonyms: ['pani puri', 'panipuri', 'paani puri', 'பானி பூரி'],
  },
  {
    canonicalName: 'Chicken Pops',
    tamilName: 'சிக்கன் பாப்ஸ்',
    synonyms: ['chicken pops', 'chicken popcorn', 'சிக்கன் பாப்ஸ்'],
  },
  {
    canonicalName: 'Snacks',
    tamilName: 'சிற்றுண்டி',
    synonyms: [
      'snacks',
      'snack',
      'samosa',
      'bajji',
      'bonda',
      'vada',
      'vadai',
      'puff',
      'biscuit',
      'osmania',
      'சிற்றுண்டி',
      'ஸ்நாக்ஸ்',
      'வடை',
      'பஜ்ஜி',
      'சமோசா',
    ],
  },
];

export const REVIEW_TEMPLATE_CATEGORIES: ReviewResponseTemplateCategory[] = [
  'positive',
  'neutral',
  'negative',
  'apology',
  'service_recovery',
  'general',
];

export const DEFAULT_REVIEW_EXPERIENCE_SETTINGS: Omit<
  ReviewExperienceSettings,
  'id' | 'restaurantId' | 'updatedAt'
> = {
  autoReplyLowRiskPositive: false, // STRICTLY disabled by default
  autoReplyMinRating: 5,
  autoAnalyseOnSync: true,
  scheduledSyncEnabled: true,
  syncIntervalMinutes: 60,
  defaultReplyLanguage: 'match_customer',
  alertOnHygieneFoodSafety: true,
  alertOnStaffMisconduct: true,
  recurringComplaintThreshold: 2,
};

function getBuiltInGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new AiProviderError({
      message:
        'Built-in Gemini API key (GEMINI_API_KEY) is not configured on the server. Set GEMINI_API_KEY to run Gemini sentiment analysis and reply drafting.',
      code: 'UNCONFIGURED',
      statusCode: 503,
      provider: 'gemini',
    });
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function callBuiltInGeminiJson<T>(params: {
  systemInstruction: string;
  userPrompt: string;
  responseSchema: Record<string, any>;
}): Promise<{ data: T; modelName: string }> {
  if (shouldUseAIRouterForText()) {
    try {
      const schemaKeys = Object.keys(params.responseSchema?.properties || {});
      const schemaHint =
        schemaKeys.length > 0
          ? `\nReturn strictly valid JSON with keys: ${schemaKeys.join(', ')}.`
          : '\nReturn strictly valid JSON only.';
      const res = await executeAIRouterJson<T>({
        systemPrompt: `${params.systemInstruction}${schemaHint}`,
        userPrompt: params.userPrompt,
        temperature: 0.2,
        maxTokens: 1600,
      });
      return { data: res.parsed, modelName: `airouter/${res.model}` };
    } catch (err: any) {
      if (err instanceof AiProviderError) throw err;
      throw new AiProviderError({
        message: err?.message || 'AIRouter review intelligence request failed.',
        code: 'SERVICE_UNAVAILABLE',
        statusCode: Number(err?.statusCode || err?.status) >= 400 ? Number(err.statusCode || err.status) : 502,
        provider: 'airouter',
      });
    }
  }

  const ai = getBuiltInGeminiClient();
  try {
    const response = await ai.models.generateContent({
      model: GEMINI_REVIEWS_MODEL,
      contents: params.userPrompt,
      config: {
        systemInstruction: params.systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: params.responseSchema as any,
      },
    });
    const rawText = String(response.text || '').trim();
    if (!rawText) {
      throw new AiProviderError({
        message: 'Gemini returned an empty response.',
        code: 'INVALID_RESPONSE',
        statusCode: 502,
        provider: 'gemini',
      });
    }
    const parsed = JSON.parse(rawText) as T;
    return { data: parsed, modelName: `gemini/${GEMINI_REVIEWS_MODEL}` };
  } catch (err: any) {
    if (err instanceof AiProviderError) throw err;
    throw new AiProviderError({
      message: err?.message || 'Built-in Gemini request failed.',
      code: 'SERVICE_UNAVAILABLE',
      statusCode: Number(err?.status) >= 400 ? Number(err.status) : 502,
      provider: 'gemini',
    });
  }
}

export function validateAndSanitizeReviewTemplateInput(raw: {
  title?: unknown;
  category?: unknown;
  language?: unknown;
  body?: unknown;
}): {
  title: string;
  category: ReviewResponseTemplateCategory;
  language: 'en' | 'ta' | 'bilingual';
  body: string;
} {
  const title = String(raw.title ?? '').trim();
  if (!title) {
    throw new Error('Template title is required.');
  }
  if (title.length > 120) {
    throw new Error('Template title must be 120 characters or fewer.');
  }

  const body = String(raw.body ?? '').trim();
  if (!body) {
    throw new Error('Template response text is required.');
  }
  if (body.length > 2000) {
    throw new Error('Template response text must be 2000 characters or fewer.');
  }

  const rawCategory = String(raw.category ?? 'general').trim().toLowerCase();
  const category = (
    REVIEW_TEMPLATE_CATEGORIES.includes(rawCategory as ReviewResponseTemplateCategory)
      ? rawCategory
      : 'general'
  ) as ReviewResponseTemplateCategory;

  const rawLanguage = String(raw.language ?? '').trim().toLowerCase();
  const bodyWithoutPlaceholders = body.replace(/\{\{\s*[a-zA-Z0-9_]+\s*\}\}/g, '');
  const language: 'en' | 'ta' | 'bilingual' =
    rawLanguage === 'en' || rawLanguage === 'ta' || rawLanguage === 'bilingual'
      ? rawLanguage
      : detectLanguageFromText(bodyWithoutPlaceholders);

  return { title, category, language, body };
}

export function renderReviewResponseTemplate(
  templateBody: string,
  vars: {
    customerName?: string | null;
    restaurantName?: string | null;
    rating?: number | null;
  }
): string {
  const customerName = String(vars.customerName || 'Valued Guest').trim() || 'Valued Guest';
  const restaurantName = String(vars.restaurantName || 'our restaurant').trim() || 'our restaurant';
  const ratingText =
    typeof vars.rating === 'number' && Number.isFinite(vars.rating) ? `${vars.rating}/5` : '';

  return String(templateBody || '')
    .replace(/\{\{\s*customerName\s*\}\}/gi, customerName)
    .replace(/\{\{\s*restaurantName\s*\}\}/gi, restaurantName)
    .replace(/\{\{\s*rating\s*\}\}/gi, ratingText);
}

export interface ReviewFilterParams {
  range?: 'today' | '7d' | '30d' | '90d' | 'custom' | 'all';
  startDate?: string;
  endDate?: string;
  source?: string;
  rating?: number | null;
  sentiment?: string;
  status?: string;
  topic?: string;
  category?: string;
  product?: string;
  language?: string;
  search?: string;
  referenceDate?: Date;
}

const TANGLISH_STRONG_MARKERS = [
  'romba',
  'nalla',
  'supera',
  'superaa',
  'sema',
  'semma',
  'mokka',
  'konjam',
  'irukku',
  'iruku',
  'irunthuchu',
  'irundhuchu',
  'illai',
  'illa',
  'nandri',
  'vanakkam',
  'vaanga',
  'vanga',
  'saapadu',
  'sapadu',
  'sapten',
  'kudichen',
  'kudikka',
  'rusi',
  'suvai',
  'aaguthu',
  'aagudhu',
  'pannanga',
  'panranga',
  'podunga',
  'venum',
  'paravala',
  'paravailla',
  'sariya',
  'mosam',
  'kedaikala',
  'suda',
  'sudaa',
  'kaapi',
  'thala',
  'anna',
  'akka',
  'machan',
  'paanagam',
];

/**
 * Backward-compatible 3-way detector (`en` | `ta` | `bilingual`) preserved for legacy callers/tests.
 */
export function detectLanguageFromText(text: string): 'en' | 'ta' | 'bilingual' {
  const hasTamil = /[\u0B80-\u0BFF]/.test(text || '');
  const hasLatin = /[a-zA-Z]/.test(text || '');
  if (hasTamil && hasLatin) return 'bilingual';
  if (hasTamil) return 'ta';
  return 'en';
}

/**
 * 4-way customer language detector supporting Tamil, English, Tanglish (Romanized Tamil), and Bilingual.
 */
export function detectCustomerLanguage(text: string): ReviewLanguageCode {
  const raw = String(text || '').trim();
  const hasTamil = /[\u0B80-\u0BFF]/.test(raw);
  const hasLatin = /[a-zA-Z]/.test(raw);
  if (hasTamil && hasLatin) return 'bilingual';
  if (hasTamil) return 'ta';

  const words = raw
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const wordSet = new Set(words);
  let tanglishHits = 0;
  for (const marker of TANGLISH_STRONG_MARKERS) {
    if (wordSet.has(marker)) {
      tanglishHits += 1;
    }
  }
  if (tanglishHits >= 2) return 'tanglish';
  if (
    tanglishHits === 1 &&
    (wordSet.has('romba') ||
      wordSet.has('irukku') ||
      wordSet.has('irunthuchu') ||
      wordSet.has('nalla') ||
      wordSet.has('aaguthu') ||
      wordSet.has('semma') ||
      wordSet.has('sema') ||
      wordSet.has('mokka') ||
      wordSet.has('konjam') ||
      wordSet.has('nandri'))
  ) {
    return 'tanglish';
  }
  return 'en';
}

export function extractMentionedPaanagamProducts(
  text: string,
  liveMenuItems: Array<Pick<MenuItem, 'name' | 'tamilName'>> = []
): string[] {
  const raw = String(text || '');
  const lower = raw.toLowerCase();
  if (!lower.trim()) return [];

  const matched = new Set<string>();

  // 1. Check specific coffee/tea variants first so "karupatti coffee" doesn't only match generic "coffee"
  const hasSpecificCoffee =
    lower.includes('karupatti') ||
    lower.includes('கருப்பட்டி') ||
    lower.includes('sukku') ||
    lower.includes('சுக்கு') ||
    lower.includes('filter coffee') ||
    lower.includes('பில்டர் காபி') ||
    lower.includes('degree coffee');

  for (const prod of DEFAULT_PAANAGAM_PRODUCTS) {
    for (const syn of prod.synonyms) {
      if (syn === 'coffee' && hasSpecificCoffee && prod.canonicalName === 'Filter Coffee') {
        continue;
      }
      if (syn === 'காபி' && hasSpecificCoffee && prod.canonicalName === 'Filter Coffee') {
        continue;
      }
      if (lower.includes(syn.toLowerCase())) {
        matched.add(prod.canonicalName);
        break;
      }
    }
  }

  // 2. Dynamically match live restaurant menu items (English & Tamil names)
  for (const item of liveMenuItems) {
    const enName = String(item.name || '').trim();
    const taName = String(item.tamilName || '').trim();
    if (enName.length >= 3 && lower.includes(enName.toLowerCase())) {
      matched.add(enName);
    } else if (taName.length >= 2 && raw.includes(taName)) {
      matched.add(enName || taName);
    }
  }

  return Array.from(matched).slice(0, 12);
}

export function detectFeedbackCategories(
  comment: string,
  mainTopic?: string | null,
  secondaryTopics: string[] = []
): FeedbackCategoryKey[] {
  const lower = String(comment || '').toLowerCase();
  const matched = new Set<FeedbackCategoryKey>();

  const topicMap: Record<string, FeedbackCategoryKey> = {
    taste: 'taste',
    food: 'quality',
    quality: 'quality',
    price: 'pricing',
    pricing: 'pricing',
    hygiene: 'hygiene',
    staff: 'staff_behaviour',
    'staff behaviour': 'staff_behaviour',
    staff_behaviour: 'staff_behaviour',
    'waiting time': 'waiting_time',
    waiting_time: 'waiting_time',
    ambience: 'ambience',
    ambiance: 'ambience',
    service: 'service',
    delivery: 'service',
  };

  for (const t of [mainTopic, ...secondaryTopics]) {
    if (!t) continue;
    const mapped = topicMap[String(t).trim().toLowerCase()];
    if (mapped) matched.add(mapped);
  }

  for (const cat of FEEDBACK_CATEGORIES) {
    if (cat.keywords.some((kw) => lower.includes(kw.toLowerCase()))) {
      matched.add(cat.key);
    }
  }

  if (matched.size === 0) {
    matched.add('service');
  }
  return Array.from(matched).slice(0, 8);
}

export function detectSeriousComplaint(params: {
  comment: string;
  rating: number;
  sentiment: 'Positive' | 'Neutral' | 'Negative';
}): {
  triggered: boolean;
  severity: 'critical' | 'high' | 'none';
  alertType: SeriousAlertType | null;
  reason: string | null;
} {
  const lower = String(params.comment || '').toLowerCase();

  const foodSafetyTerms = [
    'food poisoning',
    'stomach upset',
    'stomach pain',
    'vomiting',
    'diarrhea',
    'spoiled',
    'rotten',
    'expired',
    'contaminated',
    'fungus',
    'mold',
    'mould',
    'worm',
    'cockroach',
    'insect',
    'mosquito',
    'lizard',
    'hair in',
    'plastic in',
    'sour milk',
    'curdled',
    'stale food',
    'கெட்டுப்போன',
    'புழு',
    'பூச்சி',
    'முடி',
    'வயிற்றுவலி',
  ];

  const hygieneTerms = [
    'unhygienic',
    'very dirty',
    'dirty table',
    'dirty cup',
    'dirty glass',
    'dirty tumbler',
    'dirty kitchen',
    'dirty washroom',
    'dirty restroom',
    'filthy',
    'stinking',
    'bad smell',
    'foul smell',
    'flies everywhere',
    'no hygiene',
    'poor hygiene',
    'not clean',
    'அழுக்கு',
    'சுத்தம் இல்லை',
    'சுத்தமில்லை',
    'நாற்றம்',
  ];

  const misconductTerms = [
    'rude staff',
    'very rude',
    'extremely rude',
    'abusive',
    'shouted at',
    'shouting at',
    'harassment',
    'harassed',
    'misbehaved',
    'misconduct',
    'disrespectful',
    'arrogant staff',
    'arrogant cashier',
    'insulted',
    'cheated',
    'scam',
    'worst behavior',
    'worst behaviour',
    'bad attitude',
    'அவமரியாதை',
    'மரியாதை இல்லை',
    'திட்டினார்',
  ];

  const matchedFoodSafety = foodSafetyTerms.find((t) => lower.includes(t));
  if (matchedFoodSafety) {
    return {
      triggered: true,
      severity: 'critical',
      alertType: 'food_safety',
      reason: `Immediate food safety alert triggered by guest report ("${matchedFoodSafety}").`,
    };
  }

  const matchedMisconduct = misconductTerms.find((t) => lower.includes(t));
  if (matchedMisconduct && (params.sentiment === 'Negative' || params.rating <= 3)) {
    return {
      triggered: true,
      severity: 'critical',
      alertType: 'staff_misconduct',
      reason: `Immediate staff misconduct alert triggered by guest report ("${matchedMisconduct}").`,
    };
  }

  const matchedHygiene = hygieneTerms.find((t) => lower.includes(t));
  if (matchedHygiene && (params.sentiment === 'Negative' || params.rating <= 3)) {
    return {
      triggered: true,
      severity: 'high',
      alertType: 'hygiene',
      reason: `Immediate hygiene alert triggered by guest report ("${matchedHygiene}").`,
    };
  }

  return { triggered: false, severity: 'none', alertType: null, reason: null };
}

const FORBIDDEN_UNAPPROVED_OFFER_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'free item / complimentary offer', regex: /\b(free\s+(coffee|tea|meal|snack|drink|item|voucher|coupon)|on\s+the\s+house|complimentary)\b/i },
  { label: 'refund promise', regex: /\b(full\s+refund|refund\s+(your|the|amount|money)|money\s+back|reimburse|cashback)\b/i },
  { label: 'discount or voucher offer', regex: /\b(\d{1,2}\s*%\s*off|discount\s+(code|coupon|voucher|on\s+your\s+next)|gift\s+voucher|free\s+coupon)\b/i },
  { label: 'Tamil free/refund offer', regex: /(இலவசம்|இலவசமாக|பணம்\s*திரும்ப|தள்ளுபடி\s*கூப்பன்)/ },
];

export function validateReplySafetyGuardrails(draftText: string): {
  safe: boolean;
  violations: string[];
} {
  const text = String(draftText || '').trim();
  const violations: string[] = [];
  for (const rule of FORBIDDEN_UNAPPROVED_OFFER_PATTERNS) {
    if (rule.regex.test(text)) {
      violations.push(`Unapproved ${rule.label} detected — replies must never invent compensation, refunds, or offers.`);
    }
  }
  return { safe: violations.length === 0, violations };
}

export function isEligibleForAutoReply(params: {
  review: ReviewItem;
  analysis?: ReviewAnalysisItem | null;
  settings?: Partial<ReviewExperienceSettings> | null;
}): { eligible: boolean; reason: string } {
  const autoEnabled = Boolean(params.settings?.autoReplyLowRiskPositive);
  if (!autoEnabled) {
    return {
      eligible: false,
      reason: 'Auto-reply for low-risk positive feedback is disabled by default.',
    };
  }

  const minRating = Math.max(4, Math.min(5, Number(params.settings?.autoReplyMinRating ?? 5)));
  if (params.review.rating < minRating) {
    return {
      eligible: false,
      reason: `Rating ${params.review.rating}/5 is below the ${minRating}★ threshold for low-risk auto-reply.`,
    };
  }

  if (params.review.complaintFlag) {
    return {
      eligible: false,
      reason: 'Complaint-flagged reviews always require administrator approval.',
    };
  }

  if (!params.analysis) {
    return {
      eligible: false,
      reason: 'Review must be analysed before auto-reply eligibility can be verified.',
    };
  }

  if (params.analysis.sentiment !== 'Positive') {
    return {
      eligible: false,
      reason: `${params.analysis.sentiment} reviews always require administrator approval.`,
    };
  }

  if (
    params.analysis.seriousAlertFlag ||
    params.analysis.requiresAdminApproval ||
    params.analysis.isComplaint ||
    params.analysis.isSuggestion
  ) {
    return {
      eligible: false,
      reason: 'Sensitive feedback, complaints, and suggestions require administrator approval.',
    };
  }

  const conf = Number(params.analysis.confidenceScore ?? 0);
  if (conf < 80) {
    return {
      eligible: false,
      reason: `Confidence score (${conf}%) is below the 80% threshold for auto-reply.`,
    };
  }

  return { eligible: true, reason: 'Eligible low-risk positive feedback.' };
}

export function computeReviewCommentHash(comment: string): string {
  return crypto
    .createHash('sha256')
    .update(String(comment || '').trim().toLowerCase())
    .digest('hex')
    .slice(0, 32);
}

export function inferEffectiveWorkflowStatus(
  review: ReviewItem,
  analysis?: ReviewAnalysisItem,
  response?: ReviewResponseItem
): ReviewWorkflowStatus {
  if (review.archivedAt || review.workflowStatus === 'archived') return 'archived';
  if (response?.status === 'published' || review.replyStatus === 'published') return 'replied';
  if (response?.status === 'publish_failed') return 'reply_failed';
  if (response?.status === 'approved' && response.approvedVersion === response.version) {
    return 'approved';
  }
  if (response?.status === 'awaiting_approval') return 'awaiting_approval';
  if (response?.status === 'draft_ready' || review.replyStatus === 'draft') {
    return 'draft_ready';
  }
  if (
    review.complaintFlag ||
    review.rating <= 2 ||
    analysis?.seriousAlertFlag ||
    analysis?.urgency === 'high' ||
    analysis?.urgency === 'critical'
  ) {
    return 'needs_attention';
  }
  if (analysis) return 'analysed';
  return review.workflowStatus || 'new';
}

export function filterReviews(
  reviews: ReviewItem[],
  analysesByReviewId: Map<number, ReviewAnalysisItem>,
  responsesByReviewId: Map<number, ReviewResponseItem>,
  filters: ReviewFilterParams
): ReviewItem[] {
  const ref = filters.referenceDate || new Date();
  const refDay = ref.toISOString().slice(0, 10);
  let minDateStr: string | null = null;
  let maxDateStr: string | null = null;

  const range = filters.range || 'all';
  if (range === 'today') {
    minDateStr = refDay;
    maxDateStr = refDay;
  } else if (range === '7d' || range === '30d' || range === '90d') {
    const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
    const d = new Date(ref.getTime());
    d.setUTCDate(d.getUTCDate() - (days - 1));
    minDateStr = d.toISOString().slice(0, 10);
    maxDateStr = refDay;
  } else if (range === 'custom') {
    if (filters.startDate) minDateStr = filters.startDate.slice(0, 10);
    if (filters.endDate) maxDateStr = filters.endDate.slice(0, 10);
  }

  const searchLower = (filters.search || '').trim().toLowerCase();

  return reviews.filter((r) => {
    const revDate = String(r.reviewDate || r.createdAt || '').slice(0, 10);
    if (minDateStr && revDate && revDate < minDateStr) return false;
    if (maxDateStr && revDate && revDate > maxDateStr) return false;

    if (filters.source && filters.source !== 'all') {
      if (String(r.source || '').toLowerCase() !== filters.source.toLowerCase()) return false;
    }

    if (filters.rating && Number(filters.rating) >= 1 && Number(filters.rating) <= 5) {
      if (Number(r.rating) !== Number(filters.rating)) return false;
    }

    const analysis = analysesByReviewId.get(r.id);
    const response = responsesByReviewId.get(r.id);
    const effectiveSentiment = (
      analysis?.sentiment ||
      r.sentiment ||
      (r.rating >= 4 ? 'positive' : r.rating === 3 ? 'neutral' : 'negative')
    ).toLowerCase();

    if (filters.sentiment && filters.sentiment !== 'all') {
      if (effectiveSentiment !== filters.sentiment.toLowerCase()) return false;
    }

    const effectiveStatus = inferEffectiveWorkflowStatus(r, analysis, response);
    if (filters.status && filters.status !== 'all') {
      if (effectiveStatus !== filters.status) return false;
    }

    if (filters.topic && filters.topic !== 'all') {
      const mainTopic = analysis?.mainTopic || r.topics?.[0] || 'Other';
      if (mainTopic.toLowerCase() !== filters.topic.toLowerCase()) return false;
    }

    if (filters.category && filters.category !== 'all') {
      const cats =
        analysis?.categories && analysis.categories.length > 0
          ? analysis.categories
          : detectFeedbackCategories(r.comment, analysis?.mainTopic, analysis?.secondaryTopics);
      if (!cats.includes(filters.category as FeedbackCategoryKey)) return false;
    }

    if (filters.product && filters.product !== 'all') {
      const prods =
        analysis?.mentionedProducts && analysis.mentionedProducts.length > 0
          ? analysis.mentionedProducts
          : extractMentionedPaanagamProducts(r.comment);
      if (!prods.some((p) => p.toLowerCase() === filters.product!.toLowerCase())) return false;
    }

    if (filters.language && filters.language !== 'all') {
      const lang = analysis?.detectedLanguage || r.language || detectCustomerLanguage(r.comment);
      if (lang !== filters.language) return false;
    }

    if (searchLower) {
      const haystack = [
        r.authorName,
        r.comment,
        r.source,
        r.locationName || '',
        analysis?.summary || '',
        analysis?.mainTopic || '',
        ...(analysis?.mentionedProducts || []),
        ...(analysis?.categories || []),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(searchLower)) return false;
    }

    return true;
  });
}

function buildTimelineForGranularity(
  items: Array<{ date: string; sentiment: 'positive' | 'neutral' | 'negative' }>,
  granularity: 'day' | 'week' | 'month'
): SentimentTrendPeriodPoint[] {
  const bucketKeyForDate = (date: string): string => {
    if (granularity === 'month') return date.slice(0, 7);
    if (granularity === 'week') return getIsoWeekStart(date);
    return date;
  };
  const buckets = new Map<string, { positive: number; neutral: number; negative: number }>();
  for (const item of items) {
    const key = bucketKeyForDate(item.date);
    const b = buckets.get(key) || { positive: 0, neutral: 0, negative: 0 };
    b[item.sentiment] += 1;
    buckets.set(key, b);
  }
  return Array.from(buckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, counts]) => buildPeriodPoint(period, granularity, counts));
}

export function computeCustomerExperienceIntelligence(params: {
  reviews: ReviewItem[];
  analyses: ReviewAnalysisItem[];
  responses: ReviewResponseItem[];
  correctiveActions?: CorrectiveActionItem[];
  menuItems?: Array<Pick<MenuItem, 'name' | 'tamilName'>>;
  recurringThreshold?: number;
}): CustomerExperienceIntelligence {
  const analysesByReview = new Map<number, ReviewAnalysisItem>();
  for (const a of params.analyses) analysesByReview.set(Number(a.reviewId), a);
  const responsesByReview = new Map<number, ReviewResponseItem>();
  for (const rp of params.responses) responsesByReview.set(Number(rp.reviewId), rp);

  const active = params.reviews.filter(
    (r) =>
      inferEffectiveWorkflowStatus(r, analysesByReview.get(r.id), responsesByReview.get(r.id)) !==
      'archived'
  );

  const linkedActionReviewIds = new Set<number>();
  for (const act of params.correctiveActions || []) {
    for (const rid of act.linkedReviewIds || []) {
      linkedActionReviewIds.add(Number(rid));
    }
  }

  let sentimentScoreSum = 0;
  let confidenceSum = 0;
  let confidenceCount = 0;

  const googleTrendMap = new Map<string, { sum: number; count: number }>();
  const platformMap = new Map<
    string,
    {
      total: number;
      ratingSum: number;
      sentimentScoreSum: number;
      positive: number;
      negative: number;
      pending: number;
      completed: number;
    }
  >();

  const replyPipeline = {
    pendingCount: 0,
    draftReadyCount: 0,
    awaitingApprovalCount: 0,
    approvedReadyCount: 0,
    completedCount: 0,
    failedCount: 0,
  };

  const intentBreakdown = {
    complaints: 0,
    appreciation: 0,
    suggestions: 0,
    purchaseIntent: 0,
  };

  const languageBreakdown = {
    en: 0,
    ta: 0,
    tanglish: 0,
    bilingual: 0,
  };

  const categoryAgg = new Map<
    FeedbackCategoryKey,
    { positive: number; neutral: number; negative: number }
  >();
  for (const def of FEEDBACK_CATEGORIES) {
    categoryAgg.set(def.key, { positive: 0, neutral: 0, negative: 0 });
  }

  const productAgg = new Map<
    string,
    {
      total: number;
      positive: number;
      neutral: number;
      negative: number;
      ratingSum: number;
      praiseQuote: string | null;
      complaintQuote: string | null;
    }
  >();

  const seriousAlerts: SeriousComplaintAlertItem[] = [];
  const complaintClusters = new Map<
    FeedbackCategoryKey,
    {
      count: number;
      platforms: Set<string>;
      latestDate: string;
      reviewIds: number[];
      sampleQuotes: string[];
    }
  >();

  for (const r of active) {
    const analysis = analysesByReview.get(r.id);
    const response = responsesByReview.get(r.id);
    const effStatus = inferEffectiveWorkflowStatus(r, analysis, response);

    const sRaw = (
      analysis?.sentiment ||
      r.sentiment ||
      (r.rating >= 4 ? 'Positive' : r.rating === 3 ? 'Neutral' : 'Negative')
    ).toLowerCase();
    const sentimentNorm: 'Positive' | 'Neutral' | 'Negative' =
      sRaw === 'positive' ? 'Positive' : sRaw === 'negative' ? 'Negative' : 'Neutral';

    const score =
      typeof analysis?.sentimentScore === 'number'
        ? analysis.sentimentScore
        : sentimentNorm === 'Positive'
          ? Math.min(100, Math.max(70, r.rating * 20))
          : sentimentNorm === 'Negative'
            ? Math.max(5, Math.min(35, r.rating * 15))
            : 55;
    sentimentScoreSum += score;

    if (typeof analysis?.confidenceScore === 'number') {
      confidenceSum += analysis.confidenceScore;
      confidenceCount += 1;
    }

    // Reply pipeline counts
    if (effStatus === 'replied') replyPipeline.completedCount += 1;
    else if (effStatus === 'reply_failed') replyPipeline.failedCount += 1;
    else if (effStatus === 'approved') replyPipeline.approvedReadyCount += 1;
    else if (effStatus === 'awaiting_approval') replyPipeline.awaitingApprovalCount += 1;
    else if (effStatus === 'draft_ready') replyPipeline.draftReadyCount += 1;
    else replyPipeline.pendingCount += 1;

    // Google rating trend
    const srcLower = String(r.source || '').toLowerCase();
    const dateKey = String(r.reviewDate || r.createdAt || '').slice(0, 10) || 'Unknown';
    if (srcLower.includes('google')) {
      const g = googleTrendMap.get(dateKey) || { sum: 0, count: 0 };
      g.sum += Number(r.rating || 0);
      g.count += 1;
      googleTrendMap.set(dateKey, g);
    }

    // Platform satisfaction
    const srcLabel = r.source || 'Google Business';
    const plat = platformMap.get(srcLabel) || {
      total: 0,
      ratingSum: 0,
      sentimentScoreSum: 0,
      positive: 0,
      negative: 0,
      pending: 0,
      completed: 0,
    };
    plat.total += 1;
    plat.ratingSum += Number(r.rating || 0);
    plat.sentimentScoreSum += score;
    if (sentimentNorm === 'Positive') plat.positive += 1;
    if (sentimentNorm === 'Negative') plat.negative += 1;
    if (effStatus === 'replied') plat.completed += 1;
    else plat.pending += 1;
    platformMap.set(srcLabel, plat);

    // Language breakdown
    const lang: ReviewLanguageCode =
      analysis?.detectedLanguage || r.language || detectCustomerLanguage(r.comment);
    if (lang === 'ta') languageBreakdown.ta += 1;
    else if (lang === 'tanglish') languageBreakdown.tanglish += 1;
    else if (lang === 'bilingual') languageBreakdown.bilingual += 1;
    else languageBreakdown.en += 1;

    // Intents
    const commentLower = String(r.comment || '').toLowerCase();
    const isComplaint =
      analysis?.isComplaint ?? (sentimentNorm === 'Negative' || Boolean(r.complaintFlag));
    const isAppreciation =
      analysis?.isAppreciation ?? (sentimentNorm === 'Positive' && r.rating >= 4);
    const isSuggestion =
      analysis?.isSuggestion ??
      /\b(suggest|should|could|please add|improve|wish|hope you|better if|request)\b|வேண்டும்|சேர்க்கலாம்/i.test(
        r.comment || ''
      );
    const hasPurchaseIntent =
      analysis?.hasPurchaseIntent ??
      /\b(price|cost|open|timing|hours|delivery|order|available|bulk|catering|party|parcel|where is|location|how much|today open)\b|விலை|எங்கே|டெலிவரி|இருக்கா/i.test(
        commentLower
      );

    if (isComplaint) intentBreakdown.complaints += 1;
    if (isAppreciation) intentBreakdown.appreciation += 1;
    if (isSuggestion) intentBreakdown.suggestions += 1;
    if (hasPurchaseIntent) intentBreakdown.purchaseIntent += 1;

    // 8 Categories
    const categories =
      analysis?.categories && analysis.categories.length > 0
        ? analysis.categories
        : detectFeedbackCategories(r.comment, analysis?.mainTopic, analysis?.secondaryTopics);

    for (const catKey of categories) {
      const bucket = categoryAgg.get(catKey);
      if (!bucket) continue;
      if (sentimentNorm === 'Positive') bucket.positive += 1;
      else if (sentimentNorm === 'Negative') bucket.negative += 1;
      else bucket.neutral += 1;

      if (sentimentNorm === 'Negative' || isComplaint) {
        const cl = complaintClusters.get(catKey) || {
          count: 0,
          platforms: new Set<string>(),
          latestDate: dateKey,
          reviewIds: [],
          sampleQuotes: [],
        };
        cl.count += 1;
        cl.platforms.add(srcLabel);
        if (dateKey > cl.latestDate) cl.latestDate = dateKey;
        cl.reviewIds.push(r.id);
        if (cl.sampleQuotes.length < 3) {
          cl.sampleQuotes.push(r.comment.slice(0, 160));
        }
        complaintClusters.set(catKey, cl);
      }
    }

    // Serious complaints (hygiene, food safety, staff misconduct)
    const seriousCheck =
      analysis?.seriousAlertFlag && analysis?.seriousAlertType
        ? {
            triggered: true,
            severity:
              analysis.seriousAlertType === 'food_safety' ||
              analysis.seriousAlertType === 'staff_misconduct'
                ? ('critical' as const)
                : ('high' as const),
            alertType: analysis.seriousAlertType,
            reason:
              analysis.seriousAlertReason ||
              `Serious ${analysis.seriousAlertType.replace('_', ' ')} complaint reported.`,
          }
        : detectSeriousComplaint({
            comment: r.comment,
            rating: r.rating,
            sentiment: sentimentNorm,
          });

    if (seriousCheck.triggered && seriousCheck.alertType) {
      seriousAlerts.push({
        reviewId: r.id,
        authorName: r.authorName,
        source: srcLabel,
        rating: r.rating,
        reviewDate: dateKey,
        alertType: seriousCheck.alertType,
        severity: seriousCheck.severity === 'none' ? 'high' : seriousCheck.severity,
        reason: seriousCheck.reason || 'Serious complaint detected.',
        excerpt: r.comment.slice(0, 220),
        hasCorrectiveAction: linkedActionReviewIds.has(r.id),
      });
    }

    // Paanagam products + dynamic live menu items
    const mentioned =
      analysis?.mentionedProducts && analysis.mentionedProducts.length > 0
        ? analysis.mentionedProducts
        : extractMentionedPaanagamProducts(r.comment, params.menuItems || []);

    for (const prod of mentioned) {
      const p = productAgg.get(prod) || {
        total: 0,
        positive: 0,
        neutral: 0,
        negative: 0,
        ratingSum: 0,
        praiseQuote: null,
        complaintQuote: null,
      };
      p.total += 1;
      p.ratingSum += Number(r.rating || 0);
      if (sentimentNorm === 'Positive') {
        p.positive += 1;
        if (!p.praiseQuote) p.praiseQuote = r.comment.slice(0, 140);
      } else if (sentimentNorm === 'Negative') {
        p.negative += 1;
        if (!p.complaintQuote) p.complaintQuote = r.comment.slice(0, 140);
      } else {
        p.neutral += 1;
      }
      productAgg.set(prod, p);
    }
  }

  const googleRatingTrend = Array.from(googleTrendMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, agg]) => ({
      date,
      avgRating: Number((agg.sum / agg.count).toFixed(2)),
      count: agg.count,
    }));

  const platformSatisfaction = Array.from(platformMap.entries())
    .sort(([, a], [, b]) => b.total - a.total)
    .map(([source, agg]) => ({
      source,
      total: agg.total,
      avgRating: agg.total > 0 ? Number((agg.ratingSum / agg.total).toFixed(2)) : null,
      sentimentScore: agg.total > 0 ? Math.round(agg.sentimentScoreSum / agg.total) : null,
      positivePct: agg.total > 0 ? Math.round((agg.positive / agg.total) * 100) : 0,
      negativePct: agg.total > 0 ? Math.round((agg.negative / agg.total) * 100) : 0,
      pendingReplies: agg.pending,
      completedReplies: agg.completed,
    }));

  const categoryBreakdown: CategorySentimentStat[] = FEEDBACK_CATEGORIES.map((def) => {
    const agg = categoryAgg.get(def.key) || { positive: 0, neutral: 0, negative: 0 };
    const total = agg.positive + agg.neutral + agg.negative;
    const satisfactionScore =
      total > 0 ? Math.round(((agg.positive + agg.neutral * 0.5) / total) * 100) : 0;
    return {
      category: def.key,
      label: def.label,
      total,
      positive: agg.positive,
      neutral: agg.neutral,
      negative: agg.negative,
      satisfactionScore,
    };
  });

  const productSatisfaction: ProductSentimentStat[] = Array.from(productAgg.entries())
    .map(([productName, agg]) => ({
      productName,
      totalMentions: agg.total,
      positiveCount: agg.positive,
      neutralCount: agg.neutral,
      negativeCount: agg.negative,
      satisfactionScore:
        agg.total > 0 ? Math.round(((agg.positive + agg.neutral * 0.5) / agg.total) * 100) : 0,
      avgRating: agg.total > 0 ? Number((agg.ratingSum / agg.total).toFixed(2)) : null,
      topPraiseQuote: agg.praiseQuote,
      topComplaintQuote: agg.complaintQuote,
    }))
    .sort((a, b) => b.totalMentions - a.totalMentions || b.satisfactionScore - a.satisfactionScore);

  const recurringThreshold = Math.max(2, Number(params.recurringThreshold ?? 2));
  const recurringComplaints: RecurringComplaintCluster[] = Array.from(complaintClusters.entries())
    .filter(([, cl]) => cl.count >= recurringThreshold)
    .map(([catKey, cl]) => {
      const def = FEEDBACK_CATEGORIES.find((c) => c.key === catKey)!;
      return {
        clusterKey: `complaint:${catKey}`,
        category: catKey,
        categoryLabel: def.label,
        count: cl.count,
        platforms: Array.from(cl.platforms),
        latestDate: cl.latestDate,
        reviewIds: cl.reviewIds.slice(0, 20),
        sampleQuotes: cl.sampleQuotes,
        recommendedOperationalFix: def.recommendedFix,
      };
    })
    .sort((a, b) => b.count - a.count);

  // Genuine positive feedback -> Paanagam marketing campaign recommendations (NEVER fabricated)
  const campaignRecommendations: CampaignRecommendationFromFeedback[] = productSatisfaction
    .filter((p) => p.positiveCount >= 1 && p.satisfactionScore >= 70 && p.topPraiseQuote)
    .slice(0, 5)
    .map((p) => {
      const def = DEFAULT_PAANAGAM_PRODUCTS.find(
        (d) => d.canonicalName.toLowerCase() === p.productName.toLowerCase()
      );
      const tamilName = def?.tamilName || p.productName;
      return {
        id: `camp-${p.productName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        productName: p.productName,
        title: `Spotlight Guest Love for ${p.productName}`,
        tamilHeadline: `பானகம் விருந்தினர்களின் விருப்பம் — ${tamilName}`,
        rationale: `${p.positiveCount} genuine positive guest mention${p.positiveCount === 1 ? '' : 's'} (${p.satisfactionScore}% satisfaction${p.avgRating ? `, ${p.avgRating}★ avg` : ''}). Feature authentic guest appreciation in morning & evening reels.`,
        positiveMentions: p.positiveCount,
        sampleGuestQuote: p.topPraiseQuote!,
        suggestedChannels: ['Instagram Reels', 'Facebook Page', 'Google Business Post'],
      };
    });

  // Recurring negative feedback -> Operational improvement suggestions
  const operationalSuggestions: OperationalImprovementSuggestion[] = Array.from(
    complaintClusters.entries()
  )
    .filter(([, cl]) => cl.count >= 1)
    .sort(([, a], [, b]) => b.count - a.count)
    .slice(0, 6)
    .map(([catKey, cl]) => {
      const def = FEEDBACK_CATEGORIES.find((c) => c.key === catKey)!;
      const priority: 'critical' | 'high' | 'medium' =
        catKey === 'hygiene' || catKey === 'staff_behaviour' || cl.count >= 3
          ? 'critical'
          : cl.count >= 2
            ? 'high'
            : 'medium';
      return {
        id: `ops-${catKey}`,
        category: catKey,
        categoryLabel: def.label,
        priority,
        issueSummary: `${cl.count} negative feedback record${cl.count === 1 ? '' : 's'} linked to ${def.label} across ${Array.from(cl.platforms).join(', ')}.`,
        complaintCount: cl.count,
        recommendedAction: def.recommendedFix,
        suggestedOwnerRole: def.ownerRole,
      };
    });

  seriousAlerts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    return b.reviewDate.localeCompare(a.reviewDate);
  });

  return {
    overallSentimentScore:
      active.length > 0 ? Math.round(sentimentScoreSum / active.length) : null,
    averageConfidenceScore:
      confidenceCount > 0 ? Math.round(confidenceSum / confidenceCount) : null,
    googleRatingTrend,
    platformSatisfaction,
    replyPipeline,
    intentBreakdown,
    languageBreakdown,
    categoryBreakdown,
    productSatisfaction,
    seriousAlerts,
    recurringComplaints,
    campaignRecommendations,
    operationalSuggestions,
  };
}

export function generateCustomerExperienceReport(params: {
  period: 'daily' | 'weekly';
  restaurantName: string;
  reviews: ReviewItem[];
  analyses: ReviewAnalysisItem[];
  responses: ReviewResponseItem[];
  correctiveActions: CorrectiveActionItem[];
  menuItems?: Array<Pick<MenuItem, 'name' | 'tamilName'>>;
  referenceDate?: Date;
}): CustomerExperienceReport {
  const ref = params.referenceDate || new Date();
  const windowEnd = ref.toISOString().slice(0, 10);
  const startDt = new Date(ref.getTime());
  startDt.setUTCDate(startDt.getUTCDate() - (params.period === 'daily' ? 0 : 6));
  const windowStart = startDt.toISOString().slice(0, 10);

  const analysesMap = new Map<number, ReviewAnalysisItem>();
  for (const a of params.analyses) analysesMap.set(Number(a.reviewId), a);
  const responsesMap = new Map<number, ReviewResponseItem>();
  for (const rp of params.responses) responsesMap.set(Number(rp.reviewId), rp);

  const periodReviews = filterReviews(params.reviews, analysesMap, responsesMap, {
    range: params.period === 'daily' ? 'today' : '7d',
    referenceDate: ref,
  }).filter(
    (r) =>
      inferEffectiveWorkflowStatus(r, analysesMap.get(r.id), responsesMap.get(r.id)) !== 'archived'
  );

  const overview = computeReviewsOverview(
    periodReviews,
    params.analyses,
    params.responses,
    { range: 'all', referenceDate: ref },
    { correctiveActions: params.correctiveActions, menuItems: params.menuItems }
  );

  const cx = overview.customerExperience!;
  const googleReviews = periodReviews.filter((r) =>
    String(r.source || '').toLowerCase().includes('google')
  );
  const googleAverageRating =
    googleReviews.length > 0
      ? Number(
          (
            googleReviews.reduce((acc, r) => acc + Number(r.rating || 0), 0) / googleReviews.length
          ).toFixed(2)
        )
      : null;

  const openActions = params.correctiveActions.filter((a) => a.status === 'open').length;
  const inProgressActions = params.correctiveActions.filter(
    (a) => a.status === 'in_progress'
  ).length;
  const resolvedInPeriod = params.correctiveActions.filter(
    (a) =>
      a.status === 'resolved' &&
      String(a.resolvedAt || a.updatedAt || '').slice(0, 10) >= windowStart
  ).length;
  const overdueActions = params.correctiveActions.filter(
    (a) => a.status !== 'resolved' && String(a.dueDate || '').slice(0, 10) < windowEnd
  ).length;

  const periodLabelEn = params.period === 'daily' ? 'Daily' : 'Weekly';
  const periodLabelTa = params.period === 'daily' ? 'தினசரி' : 'வாராந்திர';
  const topProductNames = cx.productSatisfaction
    .slice(0, 3)
    .map((p) => `${p.productName} (${p.satisfactionScore}%)`)
    .join(', ');

  const digestEnglish = [
    `${params.restaurantName} — ${periodLabelEn} Customer Experience Report (${windowStart} to ${windowEnd})`,
    `Total Feedback: ${overview.totalReviews} | Overall Sentiment Score: ${cx.overallSentimentScore !== null ? `${cx.overallSentimentScore}/100` : 'N/A'} | Avg Rating: ${overview.averageRating !== null ? `${overview.averageRating}/5` : 'N/A'}`,
    `Sentiment Split: ${overview.sentimentBreakdown.positiveCount} Positive · ${overview.sentimentBreakdown.neutralCount} Neutral · ${overview.sentimentBreakdown.negativeCount} Negative`,
    `Replies: ${overview.repliedCount} Completed · ${overview.unansweredCount} Pending`,
    `Serious Alerts (Hygiene / Food Safety / Staff Misconduct): ${cx.seriousAlerts.length}`,
    topProductNames
      ? `Top Mentioned Paanagam Products: ${topProductNames}`
      : 'Top Mentioned Products: No product-specific mentions in this period.',
    `Corrective Actions: ${openActions} Open · ${inProgressActions} In Progress · ${resolvedInPeriod} Resolved · ${overdueActions} Overdue`,
  ].join('\n');

  const digestTamil = [
    `${params.restaurantName} (பானகம்) — ${periodLabelTa} வாடிக்கையாளர் அனுபவ அறிக்கை (${windowStart} - ${windowEnd})`,
    `மொத்த கருத்துகள்: ${overview.totalReviews} | உணர்வு மதிப்பெண்: ${cx.overallSentimentScore !== null ? `${cx.overallSentimentScore}/100` : 'இல்லை'} | சராசரி மதிப்பீடு: ${overview.averageRating !== null ? `${overview.averageRating}/5` : 'இல்லை'}`,
    `நேர்மறை: ${overview.sentimentBreakdown.positiveCount} · நடுநிலை: ${overview.sentimentBreakdown.neutralCount} · எதிர்மறை: ${overview.sentimentBreakdown.negativeCount}`,
    `பதில்கள்: ${overview.repliedCount} நிறைவு · ${overview.unansweredCount} நிலுவை`,
    `முக்கிய புகார் எச்சரிக்கைகள்: ${cx.seriousAlerts.length} | திருத்த நடவடிக்கைகள்: ${openActions} திறந்தவை · ${resolvedInPeriod} தீர்வு`,
  ].join('\n');

  return {
    period: params.period,
    generatedAt: ref.toISOString(),
    restaurantName: params.restaurantName,
    windowStart,
    windowEnd,
    totalFeedback: overview.totalReviews,
    overallSentimentScore: cx.overallSentimentScore,
    averageRating: overview.averageRating,
    googleAverageRating,
    positiveCount: overview.sentimentBreakdown.positiveCount,
    neutralCount: overview.sentimentBreakdown.neutralCount,
    negativeCount: overview.sentimentBreakdown.negativeCount,
    pendingRepliesCount: overview.unansweredCount,
    completedRepliesCount: overview.repliedCount,
    seriousAlertsCount: cx.seriousAlerts.length,
    seriousAlerts: cx.seriousAlerts,
    recurringComplaints: cx.recurringComplaints,
    topProducts: cx.productSatisfaction.slice(0, 8),
    correctiveActionsSummary: {
      open: openActions,
      inProgress: inProgressActions,
      resolvedInPeriod,
      overdue: overdueActions,
    },
    campaignRecommendations: cx.campaignRecommendations,
    operationalSuggestions: cx.operationalSuggestions,
    digestEnglish,
    digestTamil,
  };
}

export function computeReviewsOverview(
  allReviews: ReviewItem[],
  analyses: ReviewAnalysisItem[],
  responses: ReviewResponseItem[],
  filters: ReviewFilterParams = {},
  extras?: {
    correctiveActions?: CorrectiveActionItem[];
    menuItems?: Array<Pick<MenuItem, 'name' | 'tamilName'>>;
    recurringThreshold?: number;
  }
): ReviewsOverviewMetrics {
  const analysesByReview = new Map<number, ReviewAnalysisItem>();
  for (const a of analyses) {
    analysesByReview.set(a.reviewId, a);
  }
  const responsesByReview = new Map<number, ReviewResponseItem>();
  for (const resp of responses) {
    responsesByReview.set(resp.reviewId, resp);
  }

  const scoped = filterReviews(allReviews, analysesByReview, responsesByReview, filters).filter(
    (r) =>
      inferEffectiveWorkflowStatus(r, analysesByReview.get(r.id), responsesByReview.get(r.id)) !==
      'archived'
  );

  const totalReviews = scoped.length;
  const averageRating =
    totalReviews > 0
      ? Number(
          (scoped.reduce((acc, r) => acc + Number(r.rating || 0), 0) / totalReviews).toFixed(2)
        )
      : null;

  const ratingDistribution = [5, 4, 3, 2, 1].map((star) => {
    const count = scoped.filter((r) => Number(r.rating) === star).length;
    return {
      star,
      count,
      pct: totalReviews > 0 ? Math.round((count / totalReviews) * 100) : 0,
    };
  });

  let positiveCount = 0;
  let neutralCount = 0;
  let negativeCount = 0;
  let unansweredCount = 0;
  let needsAttentionCount = 0;
  let repliedCount = 0;

  const trendMap = new Map<string, { sum: number; count: number }>();
  const sourceMap = new Map<string, { total: number; ratingSum: number; replied: number }>();
  const patternMap = new Map<
    string,
    { topic: string; sentiment: 'Positive' | 'Neutral' | 'Negative'; count: number; sampleSummary: string }
  >();

  for (const r of scoped) {
    const analysis = analysesByReview.get(r.id);
    const response = responsesByReview.get(r.id);
    const effStatus = inferEffectiveWorkflowStatus(r, analysis, response);
    const sRaw = (
      analysis?.sentiment ||
      r.sentiment ||
      (r.rating >= 4 ? 'Positive' : r.rating === 3 ? 'Neutral' : 'Negative')
    ).toLowerCase();

    const sentimentNormalized: 'Positive' | 'Neutral' | 'Negative' =
      sRaw === 'positive' ? 'Positive' : sRaw === 'negative' ? 'Negative' : 'Neutral';

    if (sentimentNormalized === 'Positive') positiveCount += 1;
    else if (sentimentNormalized === 'Negative') negativeCount += 1;
    else neutralCount += 1;

    if (effStatus === 'replied') {
      repliedCount += 1;
    } else {
      unansweredCount += 1;
    }
    if (effStatus === 'needs_attention' || effStatus === 'reply_failed') {
      needsAttentionCount += 1;
    }

    const dayKey = String(r.reviewDate || r.createdAt || '').slice(0, 10) || 'Unknown';
    const prevTrend = trendMap.get(dayKey) || { sum: 0, count: 0 };
    prevTrend.sum += Number(r.rating || 0);
    prevTrend.count += 1;
    trendMap.set(dayKey, prevTrend);

    const srcKey = r.source || 'Google Business';
    const prevSrc = sourceMap.get(srcKey) || { total: 0, ratingSum: 0, replied: 0 };
    prevSrc.total += 1;
    prevSrc.ratingSum += Number(r.rating || 0);
    if (effStatus === 'replied') prevSrc.replied += 1;
    sourceMap.set(srcKey, prevSrc);

    const patternKey =
      analysis?.recurringPatternKey ||
      `${(analysis?.mainTopic || r.topics?.[0] || 'Other').toLowerCase()}:${sentimentNormalized.toLowerCase()}`;
    const prevPat = patternMap.get(patternKey) || {
      topic: analysis?.mainTopic || r.topics?.[0] || 'Other',
      sentiment: sentimentNormalized,
      count: 0,
      sampleSummary: analysis?.summary || r.comment.slice(0, 140),
    };
    prevPat.count += 1;
    patternMap.set(patternKey, prevPat);
  }

  const ratingTrend = Array.from(trendMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, agg]) => ({
      date,
      avgRating: Number((agg.sum / agg.count).toFixed(2)),
      count: agg.count,
    }));

  const sourcePerformance = Array.from(sourceMap.entries())
    .sort(([, a], [, b]) => b.total - a.total)
    .map(([source, agg]) => ({
      source,
      total: agg.total,
      avgRating: agg.total > 0 ? Number((agg.ratingSum / agg.total).toFixed(2)) : null,
      repliedCount: agg.replied,
      responseRatePct: agg.total > 0 ? Math.round((agg.replied / agg.total) * 100) : null,
    }));

  const recurringPatterns = Array.from(patternMap.entries())
    .map(([patternKey, p]) => ({ patternKey, ...p }))
    .filter((p) => p.count >= 1)
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  const sentimentTrends = computeSentimentTrendAnalysis(allReviews, analyses, responses, filters);
  const customerExperience = computeCustomerExperienceIntelligence({
    reviews: scoped,
    analyses,
    responses,
    correctiveActions: extras?.correctiveActions,
    menuItems: extras?.menuItems,
    recurringThreshold: extras?.recurringThreshold,
  });

  return {
    totalReviews,
    averageRating,
    ratingDistribution,
    sentimentBreakdown: {
      positiveCount,
      neutralCount,
      negativeCount,
      positivePct: totalReviews > 0 ? Math.round((positiveCount / totalReviews) * 100) : 0,
      neutralPct: totalReviews > 0 ? Math.round((neutralCount / totalReviews) * 100) : 0,
      negativePct: totalReviews > 0 ? Math.round((negativeCount / totalReviews) * 100) : 0,
    },
    unansweredCount,
    needsAttentionCount,
    repliedCount,
    responseCompletionRatePct:
      totalReviews > 0 ? Math.round((repliedCount / totalReviews) * 100) : null,
    ratingTrend,
    sourcePerformance,
    recurringPatterns,
    sentimentTrends,
    customerExperience,
  };
}

interface CanonicalTopicDefinition {
  topicKey: string;
  label: string;
  core: boolean;
  sourceTopics: string[];
  keywords: string[];
  recommendedAction: string;
}

const CANONICAL_SENTIMENT_TOPICS: CanonicalTopicDefinition[] = [
  {
    topicKey: 'food_quality',
    label: 'Food Quality',
    core: true,
    sourceTopics: ['Food', 'Taste'],
    keywords: [
      'food',
      'taste',
      'tasty',
      'flavor',
      'flavour',
      'quality',
      'fresh',
      'stale',
      'cold',
      'burnt',
      'spicy',
      'sweet',
      'salty',
      'dish',
      'coffee',
      'paanagam',
      'karupatti',
      'sukku',
      'tea',
      'dosa',
      'idli',
      'pongal',
      'meal',
      'portion',
      'ருசி',
      'சுவை',
      'உணவு',
      'பானகம்',
      'காபி',
    ],
    recommendedAction:
      'Audit kitchen prep temperatures, ingredient freshness, and recipe consistency on the affected dishes with the head chef.',
  },
  {
    topicKey: 'service_speed',
    label: 'Service Speed',
    core: true,
    sourceTopics: ['Waiting Time', 'Service'],
    keywords: [
      'service',
      'speed',
      'slow',
      'wait',
      'waiting',
      'delay',
      'delayed',
      'late',
      'queue',
      'minutes',
      'quick',
      'fast',
      'prompt',
      'order',
      'billing',
      'நேரம்',
      'தாமதம்',
      'சர்வீஸ்',
      'சேவை',
    ],
    recommendedAction:
      'Inspect peak-hour kitchen ticket times, order handoffs, and table turnaround bottlenecks with the shift supervisor.',
  },
  {
    topicKey: 'ambiance',
    label: 'Ambiance',
    core: true,
    sourceTopics: ['Ambience'],
    keywords: [
      'ambiance',
      'ambience',
      'atmosphere',
      'seating',
      'decor',
      'lighting',
      'music',
      'noise',
      'noisy',
      'crowded',
      'ac',
      'air conditioning',
      'parking',
      'vibe',
      'cozy',
      'இருக்கை',
      'சூழல்',
    ],
    recommendedAction:
      'Review dining room lighting, noise levels, AC comfort, and seating layout during peak service periods.',
  },
  {
    topicKey: 'staff',
    label: 'Staff & Hospitality',
    core: false,
    sourceTopics: ['Staff'],
    keywords: [
      'staff',
      'waiter',
      'server',
      'cashier',
      'manager',
      'rude',
      'friendly',
      'polite',
      'courteous',
      'attentive',
      'attitude',
      'பணியாளர்',
    ],
    recommendedAction:
      'Hold a quick shift briefing on warm guest greetings, attentiveness, and escalation etiquette.',
  },
  {
    topicKey: 'hygiene',
    label: 'Hygiene & Cleanliness',
    core: false,
    sourceTopics: ['Hygiene'],
    keywords: [
      'hygiene',
      'clean',
      'cleanliness',
      'dirty',
      'washroom',
      'restroom',
      'table',
      'sanitation',
      'cockroach',
      'hair',
      'சுத்தம்',
    ],
    recommendedAction:
      'Run an immediate floor, table, and washroom sanitation audit and log corrective checks with shift leads.',
  },
  {
    topicKey: 'value_pricing',
    label: 'Value & Pricing',
    core: false,
    sourceTopics: ['Price'],
    keywords: [
      'price',
      'pricing',
      'costly',
      'expensive',
      'overpriced',
      'affordable',
      'value',
      'bill',
      'worth',
      'விலை',
    ],
    recommendedAction:
      'Review portion-to-price alignment and highlight combo value options clearly on menus and table cards.',
  },
  {
    topicKey: 'delivery',
    label: 'Delivery & Packaging',
    core: false,
    sourceTopics: ['Delivery'],
    keywords: [
      'delivery',
      'takeaway',
      'parcel',
      'packaging',
      'spilled',
      'leaked',
      'swiggy',
      'zomato',
      'பேக்கிங்',
    ],
    recommendedAction:
      'Audit tamper-proof seals, spill-resistant beverage containers, and takeaway packing checklists.',
  },
];

export function extractCanonicalSentimentTopics(
  review: ReviewItem,
  analysis?: ReviewAnalysisItem
): string[] {
  const matchedKeys = new Set<string>();
  const rawTopics = new Set<string>();

  if (analysis?.mainTopic) rawTopics.add(analysis.mainTopic.toLowerCase());
  for (const t of analysis?.secondaryTopics || []) {
    if (t) rawTopics.add(String(t).toLowerCase());
  }
  for (const t of review.topics || []) {
    if (t) rawTopics.add(String(t).toLowerCase());
  }

  const commentLower = String(review.comment || '').toLowerCase();

  for (const def of CANONICAL_SENTIMENT_TOPICS) {
    const matchesStructuredTopic = def.sourceTopics.some((src) =>
      rawTopics.has(src.toLowerCase())
    );
    const matchesText = def.keywords.some((kw) => commentLower.includes(kw));
    if (matchesStructuredTopic || matchesText) {
      matchedKeys.add(def.topicKey);
    }
  }

  return Array.from(matchedKeys);
}

function getIsoWeekStart(isoDate: string): string {
  const dt = new Date(`${isoDate}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  const day = dt.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diffToMonday);
  return dt.toISOString().slice(0, 10);
}

function formatTrendPeriodLabel(period: string, granularity: 'day' | 'week' | 'month'): string {
  if (granularity === 'month') {
    const dt = new Date(`${period}-01T00:00:00.000Z`);
    if (Number.isNaN(dt.getTime())) return period;
    return new Intl.DateTimeFormat('en-IN', {
      month: 'short',
      year: '2-digit',
      timeZone: 'UTC',
    }).format(dt);
  }
  const dt = new Date(`${period}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) return period;
  const formatted = new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).format(dt);
  return granularity === 'week' ? `Wk ${formatted}` : formatted;
}

function buildPeriodPoint(
  period: string,
  granularity: 'day' | 'week' | 'month',
  counts: { positive: number; neutral: number; negative: number }
): SentimentTrendPeriodPoint {
  const total = counts.positive + counts.neutral + counts.negative;
  return {
    period,
    label: formatTrendPeriodLabel(period, granularity),
    positive: counts.positive,
    neutral: counts.neutral,
    negative: counts.negative,
    total,
    positivePct: total > 0 ? Math.round((counts.positive / total) * 100) : 0,
    negativePct: total > 0 ? Math.round((counts.negative / total) * 100) : 0,
    netSentimentScore:
      total > 0 ? Math.round(((counts.positive - counts.negative) / total) * 100) : 0,
  };
}

export function computeSentimentTrendAnalysis(
  allReviews: ReviewItem[],
  analyses: ReviewAnalysisItem[],
  responses: ReviewResponseItem[],
  filters: ReviewFilterParams = {}
): ReviewSentimentTrendsReport {
  const analysesByReview = new Map<number, ReviewAnalysisItem>();
  for (const a of analyses) analysesByReview.set(a.reviewId, a);
  const responsesByReview = new Map<number, ReviewResponseItem>();
  for (const r of responses) responsesByReview.set(r.reviewId, r);

  const scoped = filterReviews(allReviews, analysesByReview, responsesByReview, filters)
    .filter(
      (r) =>
        inferEffectiveWorkflowStatus(r, analysesByReview.get(r.id), responsesByReview.get(r.id)) !==
        'archived'
    )
    .map((r) => {
      const analysis = analysesByReview.get(r.id);
      const rawDate = String(r.reviewDate || r.createdAt || '').slice(0, 10);
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : new Date().toISOString().slice(0, 10);
      const sRaw = (
        analysis?.sentiment ||
        r.sentiment ||
        (r.rating >= 4 ? 'Positive' : r.rating === 3 ? 'Neutral' : 'Negative')
      ).toLowerCase();
      const sentiment: 'positive' | 'neutral' | 'negative' =
        sRaw === 'positive' ? 'positive' : sRaw === 'negative' ? 'negative' : 'neutral';
      const topicKeys = extractCanonicalSentimentTopics(r, analysis);
      return {
        review: r,
        date: validDate,
        sentiment,
        topicKeys,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || Number(a.review.id) - Number(b.review.id));

  let granularity: 'day' | 'week' | 'month' = 'day';
  if (scoped.length >= 2) {
    const firstMs = Date.parse(`${scoped[0].date}T00:00:00.000Z`);
    const lastMs = Date.parse(`${scoped[scoped.length - 1].date}T00:00:00.000Z`);
    const spanDays =
      Number.isFinite(firstMs) && Number.isFinite(lastMs)
        ? Math.round((lastMs - firstMs) / (24 * 60 * 60 * 1000))
        : 0;
    if (spanDays > 120) {
      granularity = 'month';
    } else if (spanDays > 21) {
      granularity = 'week';
    } else {
      granularity = 'day';
    }
  }

  const bucketKeyForDate = (date: string): string => {
    if (granularity === 'month') return date.slice(0, 7);
    if (granularity === 'week') return getIsoWeekStart(date);
    return date;
  };

  const allPeriodSet = new Set<string>();
  const overallBuckets = new Map<string, { positive: number; neutral: number; negative: number }>();

  for (const item of scoped) {
    const period = bucketKeyForDate(item.date);
    allPeriodSet.add(period);
    const bucket = overallBuckets.get(period) || { positive: 0, neutral: 0, negative: 0 };
    bucket[item.sentiment] += 1;
    overallBuckets.set(period, bucket);
  }

  const sortedPeriods = Array.from(allPeriodSet).sort((a, b) => a.localeCompare(b));
  const overallTimeline: SentimentTrendPeriodPoint[] = sortedPeriods.map((period) =>
    buildPeriodPoint(
      period,
      granularity,
      overallBuckets.get(period) || { positive: 0, neutral: 0, negative: 0 }
    )
  );

  const dailyTimeline = buildTimelineForGranularity(scoped, 'day');
  const weeklyTimeline = buildTimelineForGranularity(scoped, 'week');
  const monthlyTimeline = buildTimelineForGranularity(scoped, 'month');

  const topics: TopicSentimentTrendSummary[] = [];
  const negativeTrendAlerts: NegativeSentimentTrendAlert[] = [];

  for (const def of CANONICAL_SENTIMENT_TOPICS) {
    const topicMentions = scoped.filter((item) => item.topicKeys.includes(def.topicKey));
    if (!def.core && topicMentions.length === 0) {
      continue;
    }

    const topicBuckets = new Map<string, { positive: number; neutral: number; negative: number }>();
    let positiveCount = 0;
    let neutralCount = 0;
    let negativeCount = 0;

    for (const m of topicMentions) {
      if (m.sentiment === 'positive') positiveCount += 1;
      else if (m.sentiment === 'negative') negativeCount += 1;
      else neutralCount += 1;

      const period = bucketKeyForDate(m.date);
      const b = topicBuckets.get(period) || { positive: 0, neutral: 0, negative: 0 };
      b[m.sentiment] += 1;
      topicBuckets.set(period, b);
    }

    const totalMentions = topicMentions.length;
    const positivePct = totalMentions > 0 ? Math.round((positiveCount / totalMentions) * 100) : 0;
    const negativePct = totalMentions > 0 ? Math.round((negativeCount / totalMentions) * 100) : 0;
    const netSentimentScore =
      totalMentions > 0 ? Math.round(((positiveCount - negativeCount) / totalMentions) * 100) : 0;

    const timeline: SentimentTrendPeriodPoint[] = sortedPeriods.map((period) =>
      buildPeriodPoint(
        period,
        granularity,
        topicBuckets.get(period) || { positive: 0, neutral: 0, negative: 0 }
      )
    );

    const activeTopicPeriods = timeline.filter((pt) => pt.total > 0);
    let previousNegativePct: number | null = null;
    let recentNegativePct: number | null = null;
    let negativeDeltaPct: number | null = null;
    let recentNegativeCount = 0;
    let recentReviewIds: number[] = [];

    if (activeTopicPeriods.length >= 2) {
      const splitIdx = Math.floor(activeTopicPeriods.length / 2);
      const prevSlice = activeTopicPeriods.slice(0, splitIdx);
      const recentSlice = activeTopicPeriods.slice(splitIdx);

      const prevTotal = prevSlice.reduce((sum, p) => sum + p.total, 0);
      const prevNeg = prevSlice.reduce((sum, p) => sum + p.negative, 0);
      const recTotal = recentSlice.reduce((sum, p) => sum + p.total, 0);
      const recNeg = recentSlice.reduce((sum, p) => sum + p.negative, 0);

      previousNegativePct = prevTotal > 0 ? Math.round((prevNeg / prevTotal) * 100) : 0;
      recentNegativePct = recTotal > 0 ? Math.round((recNeg / recTotal) * 100) : 0;
      negativeDeltaPct = recentNegativePct - previousNegativePct;
      recentNegativeCount = recNeg;

      const recentPeriodSet = new Set(recentSlice.map((p) => p.period));
      recentReviewIds = topicMentions
        .filter((m) => m.sentiment === 'negative' && recentPeriodSet.has(bucketKeyForDate(m.date)))
        .map((m) => m.review.id);
    } else if (topicMentions.length >= 2) {
      const splitIdx = Math.floor(topicMentions.length / 2);
      const prevSlice = topicMentions.slice(0, splitIdx);
      const recentSlice = topicMentions.slice(splitIdx);

      const prevNeg = prevSlice.filter((m) => m.sentiment === 'negative').length;
      const recNegItems = recentSlice.filter((m) => m.sentiment === 'negative');
      const recNeg = recNegItems.length;

      previousNegativePct = prevSlice.length > 0 ? Math.round((prevNeg / prevSlice.length) * 100) : 0;
      recentNegativePct =
        recentSlice.length > 0 ? Math.round((recNeg / recentSlice.length) * 100) : 0;
      negativeDeltaPct = recentNegativePct - previousNegativePct;
      recentNegativeCount = recNeg;
      recentReviewIds = recNegItems.map((m) => m.review.id);
    } else if (topicMentions.length === 1) {
      recentNegativeCount = topicMentions[0].sentiment === 'negative' ? 1 : 0;
      recentNegativePct = recentNegativeCount * 100;
      recentReviewIds = recentNegativeCount > 0 ? [topicMentions[0].review.id] : [];
    }

    let trendDirection: TopicSentimentTrendSummary['trendDirection'] = 'insufficient_data';
    if (totalMentions >= 2 && negativeDeltaPct !== null) {
      if (negativeDeltaPct >= 15) {
        trendDirection = 'declining';
      } else if (negativeDeltaPct <= -15) {
        trendDirection = 'improving';
      } else {
        trendDirection = 'stable';
      }
    }

    topics.push({
      topicKey: def.topicKey,
      label: def.label,
      sourceTopics: def.sourceTopics,
      totalMentions,
      positiveCount,
      neutralCount,
      negativeCount,
      positivePct,
      negativePct,
      netSentimentScore,
      previousNegativePct,
      recentNegativePct,
      negativeDeltaPct,
      trendDirection,
      timeline,
    });

    const latestActivePeriod = activeTopicPeriods[activeTopicPeriods.length - 1] || null;
    const isCriticalSurge =
      negativeDeltaPct !== null && negativeDeltaPct >= 25 && recentNegativeCount >= 2;
    const isCriticalSustained =
      negativePct >= 50 && negativeCount >= 3 && recentNegativeCount >= 2;
    const isWarningSurge =
      negativeDeltaPct !== null && negativeDeltaPct >= 15 && recentNegativeCount >= 2;
    const isWarningLatestSpike =
      Boolean(latestActivePeriod) &&
      latestActivePeriod.negative >= 2 &&
      latestActivePeriod.negative > latestActivePeriod.positive;

    if (isCriticalSurge || isCriticalSustained || isWarningSurge || isWarningLatestSpike) {
      const severity: 'critical' | 'warning' =
        isCriticalSurge || isCriticalSustained ? 'critical' : 'warning';
      const effectiveRecentPct = recentNegativePct ?? negativePct;
      const sampleIds = (
        recentReviewIds.length > 0
          ? recentReviewIds
          : topicMentions.filter((m) => m.sentiment === 'negative').map((m) => m.review.id)
      ).slice(0, 5);

      const summary =
        negativeDeltaPct !== null && negativeDeltaPct >= 15
          ? `Negative mentions for ${def.label} jumped by +${negativeDeltaPct}% (from ${previousNegativePct ?? 0}% to ${effectiveRecentPct}%) with ${recentNegativeCount} recent negative review${recentNegativeCount === 1 ? '' : 's'}.`
          : isCriticalSustained
            ? `${def.label} shows sustained negative sentiment (${negativePct}% negative across ${totalMentions} mentions, including ${recentNegativeCount} recent complaint${recentNegativeCount === 1 ? '' : 's'}).`
            : `${def.label} recorded ${latestActivePeriod?.negative ?? recentNegativeCount} negative reviews in the latest period (${latestActivePeriod?.label ?? 'recent'}), outweighing positive feedback.`;

      negativeTrendAlerts.push({
        id: `neg-trend-${def.topicKey}`,
        topicKey: def.topicKey,
        topicLabel: def.label,
        severity,
        title:
          severity === 'critical'
            ? `Significant Negative Trend Detected in ${def.label}`
            : `Rising Negative Sentiment in ${def.label}`,
        summary,
        recentNegativeCount,
        recentNegativePct: effectiveRecentPct,
        previousNegativePct,
        deltaPct: negativeDeltaPct,
        recommendedAction: def.recommendedAction,
        sampleReviewIds: sampleIds,
      });
    }
  }

  negativeTrendAlerts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    return (b.deltaPct ?? 0) - (a.deltaPct ?? 0) || b.recentNegativeCount - a.recentNegativeCount;
  });

  return {
    granularity,
    totalAnalysedReviews: scoped.length,
    overallTimeline,
    dailyTimeline,
    weeklyTimeline,
    monthlyTimeline,
    topics,
    negativeTrendAlerts,
  };
}

export function deterministicReviewAnalysis(
  review: ReviewItem,
  menuItems: Array<Pick<MenuItem, 'name' | 'tamilName'>> = []
): Omit<ReviewAnalysisItem, 'id' | 'restaurantId' | 'analysedAt'> {
  const lower = String(review.comment || '').toLowerCase();
  const detectedLanguage = detectCustomerLanguage(review.comment);

  const topicMatchers: Array<{ topic: ReviewTopicCategory; terms: string[] }> = [
    {
      topic: 'Waiting Time',
      terms: ['wait', 'delay', 'slow', 'late', 'queue', 'minutes', 'late aaguthu', 'நேரம்', 'தாமதம்'],
    },
    {
      topic: 'Hygiene',
      terms: [
        'clean',
        'hygiene',
        'dirty',
        'unhygienic',
        'washroom',
        'cockroach',
        'hair',
        'insect',
        'சுத்தம்',
        'அழுக்கு',
      ],
    },
    {
      topic: 'Taste',
      terms: [
        'taste',
        'delicious',
        'flavour',
        'flavor',
        'spicy',
        'sweet',
        'salty',
        'bitter',
        'rusi',
        'suvai',
        'sema',
        'mokka',
        'ருசி',
        'சுவை',
      ],
    },
    {
      topic: 'Food',
      terms: [
        'paanagam',
        'coffee',
        'kaapi',
        'karupatti',
        'sukku',
        'tea',
        'bun muska',
        'pani puri',
        'chicken pops',
        'snack',
        'dosa',
        'idli',
        'pongal',
        'meal',
        'dish',
        'portion',
        'quality',
        'fresh',
        'பானகம்',
        'காபி',
        'டீ',
      ],
    },
    {
      topic: 'Staff',
      terms: [
        'staff',
        'waiter',
        'server',
        'cashier',
        'rude',
        'friendly',
        'polite',
        'courteous',
        'behaviour',
        'behavior',
        'பணியாளர்',
        'மரியாதை',
      ],
    },
    {
      topic: 'Price',
      terms: ['price', 'costly', 'expensive', 'value', 'bill', 'overpriced', 'affordable', 'விலை'],
    },
    {
      topic: 'Delivery',
      terms: ['delivery', 'takeaway', 'packaging', 'parcel', 'swiggy', 'zomato', 'spilled', 'பேக்கிங்'],
    },
    {
      topic: 'Ambience',
      terms: ['ambience', 'ambiance', 'seating', 'ac', 'noise', 'lighting', 'decor', 'parking', 'இருக்கை', 'சூழல்'],
    },
    {
      topic: 'Service',
      terms: ['service', 'order', 'billing', 'experience', 'சர்வீஸ்', 'சேவை'],
    },
  ];

  const matchedTopics: ReviewTopicCategory[] = [];
  for (const m of topicMatchers) {
    if (m.terms.some((t) => lower.includes(t))) {
      matchedTopics.push(m.topic);
    }
  }
  const mainTopic: ReviewTopicCategory = matchedTopics[0] || 'Other';

  const negSignals = [
    'cold',
    'late',
    'wait',
    'rude',
    'expensive',
    'dirty',
    'bad',
    'worst',
    'poor',
    'slow',
    'mokka',
    'mosam',
    'stale',
    'spoiled',
    'bitter',
    'watery',
    'unhygienic',
    'தாமதம்',
    'மோசம்',
    'அழுக்கு',
    'இல்லை',
  ];
  const posSignals = [
    'great',
    'excellent',
    'authentic',
    'delicious',
    'love',
    'loved',
    'warm',
    'best',
    'fresh',
    'super',
    'supera',
    'sema',
    'semma',
    'nalla',
    'romba nalla',
    'amazing',
    'must try',
    'நல்ல',
    'சிறப்பு',
    'அருமை',
    'சுவை',
  ];

  const negHits = negSignals.filter((t) => lower.includes(t)).length;
  const posHits = posSignals.filter((t) => lower.includes(t)).length;

  let sentiment: 'Positive' | 'Neutral' | 'Negative' = 'Neutral';
  if (review.rating >= 4 && negHits === 0) sentiment = 'Positive';
  else if (review.rating <= 2 || negHits > posHits) sentiment = 'Negative';
  else if (review.rating === 3 && posHits > negHits) sentiment = 'Neutral';
  else if (review.rating >= 4) sentiment = 'Positive';

  const serious = detectSeriousComplaint({
    comment: review.comment,
    rating: review.rating,
    sentiment,
  });

  const sentimentScore =
    sentiment === 'Positive'
      ? Math.min(98, Math.max(72, review.rating * 18 + posHits * 4 - negHits * 8))
      : sentiment === 'Negative'
        ? Math.max(5, Math.min(35, review.rating * 10 - negHits * 5))
        : 52;

  const confidenceScore = Math.min(95, 68 + (posHits + negHits) * 6 + (matchedTopics.length > 0 ? 8 : 0));

  const categories = detectFeedbackCategories(review.comment, mainTopic, matchedTopics.slice(1));
  const mentionedProducts = extractMentionedPaanagamProducts(review.comment, menuItems);

  const isComplaint = sentiment === 'Negative' || negHits > 0 || serious.triggered;
  const isAppreciation = sentiment === 'Positive' || posHits > 0;
  const isSuggestion =
    /\b(suggest|should|could|please add|improve|wish|better if|request)\b|வேண்டும்|சேர்க்கலாம்/i.test(
      review.comment || ''
    );
  const hasPurchaseIntent =
    /\b(price|cost|open|timing|hours|delivery|order|available|bulk|catering|parcel|where is|location|how much|today open)\b|விலை|எங்கே|டெலிவரி|இருக்கா/i.test(
      lower
    );

  const intentType: FeedbackIntentType = isComplaint
    ? 'complaint'
    : hasPurchaseIntent
      ? 'purchase_intent'
      : isSuggestion
        ? 'suggestion'
        : isAppreciation
          ? 'appreciation'
          : 'general';

  const urgency: 'low' | 'medium' | 'high' | 'critical' = serious.triggered
    ? 'critical'
    : sentiment === 'Negative' && (categories.includes('hygiene') || categories.includes('staff_behaviour') || review.rating === 1)
      ? 'critical'
      : sentiment === 'Negative'
        ? 'high'
        : sentiment === 'Neutral'
          ? 'medium'
          : 'low';

  const requiresAdminApproval =
    sentiment === 'Negative' || review.rating <= 2 || serious.triggered || isComplaint || isSuggestion;

  const customerComplaint = isComplaint
    ? `Guest raised concern regarding ${mainTopic.toLowerCase()} in ${review.rating}-star feedback.`
    : null;

  const positiveFeedback = isAppreciation
    ? `Guest appreciated ${mentionedProducts.length > 0 ? mentionedProducts.join(', ') : mainTopic.toLowerCase()} ("${review.comment.slice(0, 90)}").`
    : null;

  const primaryCatDef = FEEDBACK_CATEGORIES.find((c) => c.key === categories[0]);
  const operationalImprovement =
    sentiment === 'Negative' || isComplaint
      ? primaryCatDef?.recommendedFix || `Inspect ${mainTopic.toLowerCase()} workflow with shift manager.`
      : null;

  const suggestedOwnerAction = serious.triggered
    ? `IMMEDIATE ACTION: ${serious.reason} Create a corrective action task and draft an owner-approved response.`
    : sentiment === 'Negative'
      ? `Draft a courteous, personalized ${detectedLanguage === 'ta' ? 'Tamil' : detectedLanguage === 'tanglish' ? 'Tanglish' : 'bilingual'} apology acknowledging the ${mainTopic.toLowerCase()} feedback without making unverified promises.`
      : `Thank ${review.authorName} warmly and invite them back for ${mentionedProducts[0] || 'signature Paanagam specials'}.`;

  return {
    reviewId: review.id,
    sentiment,
    sentimentScore: Math.round(sentimentScore),
    confidenceScore: Math.round(confidenceScore),
    mainTopic,
    secondaryTopics: matchedTopics.slice(1),
    categories,
    intentType,
    isComplaint,
    isAppreciation,
    isSuggestion,
    hasPurchaseIntent,
    mentionedProducts,
    seriousAlertFlag: serious.triggered,
    seriousAlertType: serious.alertType,
    seriousAlertReason: serious.reason,
    requiresAdminApproval,
    summary: `${sentiment} ${review.rating}★ feedback focused on ${mainTopic}${mentionedProducts.length ? ` (${mentionedProducts.join(', ')})` : ''} from ${review.source}.`,
    customerComplaint,
    positiveFeedback,
    urgency,
    operationalImprovement,
    suggestedOwnerAction,
    detectedLanguage,
    recurringPatternKey: `${mainTopic.toLowerCase()}:${sentiment.toLowerCase()}`,
    modelName: 'deterministic-rules-v2',
  };
}

export async function analyzeReviewWithAiOrRules(input: {
  review: ReviewItem;
  restaurantName: string;
  restaurantId?: number;
  ownerUid?: string;
  idToken?: string;
  menuItems?: Array<Pick<MenuItem, 'name' | 'tamilName'>>;
  mode?: 'ai' | 'deterministic_rules';
}): Promise<Omit<ReviewAnalysisItem, 'id' | 'restaurantId' | 'analysedAt'>> {
  const baseline = deterministicReviewAnalysis(input.review, input.menuItems || []);
  if (input.mode === 'deterministic_rules' || process.env.AI_PROVIDER === 'deterministic') {
    return baseline;
  }

  const menuList = Array.from(
    new Set([
      ...DEFAULT_PAANAGAM_PRODUCTS.map((p) => p.canonicalName),
      ...(input.menuItems || []).map((m) => m.name).filter(Boolean),
    ])
  ).slice(0, 35);

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      sentiment: { type: Type.STRING, enum: ['Positive', 'Neutral', 'Negative'] },
      sentimentScore: { type: Type.INTEGER },
      confidenceScore: { type: Type.INTEGER },
      mainTopic: { type: Type.STRING, enum: REVIEW_TOPICS },
      secondaryTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
      categories: {
        type: Type.ARRAY,
        items: {
          type: Type.STRING,
          enum: FEEDBACK_CATEGORIES.map((c) => c.key),
        },
      },
      intentType: {
        type: Type.STRING,
        enum: ['complaint', 'appreciation', 'suggestion', 'purchase_intent', 'general'],
      },
      isComplaint: { type: Type.BOOLEAN },
      isAppreciation: { type: Type.BOOLEAN },
      isSuggestion: { type: Type.BOOLEAN },
      hasPurchaseIntent: { type: Type.BOOLEAN },
      mentionedProducts: { type: Type.ARRAY, items: { type: Type.STRING } },
      seriousAlertFlag: { type: Type.BOOLEAN },
      seriousAlertType: {
        type: Type.STRING,
        enum: ['none', 'hygiene', 'food_safety', 'staff_misconduct'],
      },
      seriousAlertReason: { type: Type.STRING },
      summary: { type: Type.STRING },
      customerComplaint: { type: Type.STRING },
      positiveFeedback: { type: Type.STRING },
      urgency: { type: Type.STRING, enum: ['low', 'medium', 'high', 'critical'] },
      operationalImprovement: { type: Type.STRING },
      suggestedOwnerAction: { type: Type.STRING },
      detectedLanguage: { type: Type.STRING, enum: ['en', 'ta', 'tanglish', 'bilingual'] },
      recurringPatternKey: { type: Type.STRING },
    },
    required: [
      'sentiment',
      'sentimentScore',
      'confidenceScore',
      'mainTopic',
      'categories',
      'intentType',
      'summary',
      'urgency',
      'detectedLanguage',
    ],
  };

  const { data: parsed, modelName } = await callBuiltInGeminiJson<Record<string, any>>({
    systemInstruction: `You are the Customer Experience & Sentiment Intelligence Analyst for ${input.restaurantName} (Paanagam Café / பானகம், Valayapatty, Namakkal, Tamil Nadu).
You understand English, Tamil (தமிழ்), Tanglish (Romanized Tamil written in English letters like "romba nalla irukku", "karupatti coffee sema taste"), and mixed Tamil+English (bilingual).
STRICT RULES:
1. Analyse ONLY what is written in the guest feedback. Never invent facts, dishes, or claim a complaint was resolved.
2. Calculate sentimentScore (0 = extremely negative, 50 = neutral, 100 = extremely positive) and confidenceScore (0-100).
3. Categorize into one or more of: taste, quality, pricing, hygiene, staff_behaviour, waiting_time, ambience, service.
4. Detect customer complaints, appreciation, suggestions, and purchase intent accurately.
5. Identify mentioned menu items from this restaurant catalogue (or exact item names in the text): ${menuList.join(', ')}.
6. Set seriousAlertFlag=true ONLY for serious complaints involving hygiene, food_safety (spoiled/stale/insect/hair/stomach upset), or staff_misconduct (rude/abusive/harassment/cheating). Otherwise set seriousAlertType="none".`,
    userPrompt: `Analyse this customer feedback:
Platform: ${input.review.source}
Guest: ${input.review.authorName}
Rating: ${input.review.rating}/5
Text: "${input.review.comment}"`,
    responseSchema,
  });

  const sentiment: 'Positive' | 'Neutral' | 'Negative' =
    parsed.sentiment === 'Positive' ||
    parsed.sentiment === 'Neutral' ||
    parsed.sentiment === 'Negative'
      ? parsed.sentiment
      : baseline.sentiment;

  const mainTopic: ReviewTopicCategory = REVIEW_TOPICS.includes(parsed.mainTopic)
    ? parsed.mainTopic
    : baseline.mainTopic;

  const validCategorySet = new Set(FEEDBACK_CATEGORIES.map((c) => c.key));
  const aiCategories = Array.isArray(parsed.categories)
    ? (parsed.categories.filter((c: any) => validCategorySet.has(c)) as FeedbackCategoryKey[])
    : [];
  const mergedCategories = Array.from(
    new Set([...aiCategories, ...(baseline.categories || [])])
  ).slice(0, 8);

  const mergedProducts = Array.from(
    new Set([
      ...(Array.isArray(parsed.mentionedProducts)
        ? parsed.mentionedProducts.map((p: any) => String(p).trim()).filter(Boolean)
        : []),
      ...(baseline.mentionedProducts || []),
    ])
  ).slice(0, 12);

  const aiSeriousType: SeriousAlertType | null =
    parsed.seriousAlertFlag &&
    ['hygiene', 'food_safety', 'staff_misconduct'].includes(parsed.seriousAlertType)
      ? parsed.seriousAlertType
      : null;

  const seriousAlertFlag = Boolean(aiSeriousType || baseline.seriousAlertFlag);
  const seriousAlertType = aiSeriousType || baseline.seriousAlertType || null;
  const seriousAlertReason = seriousAlertFlag
    ? String(parsed.seriousAlertReason || baseline.seriousAlertReason || 'Serious complaint flagged.').slice(0, 500)
    : null;

  const sentimentScore = Math.max(
    0,
    Math.min(100, Math.round(Number(parsed.sentimentScore ?? baseline.sentimentScore ?? 50)))
  );
  const confidenceScore = Math.max(
    0,
    Math.min(100, Math.round(Number(parsed.confidenceScore ?? baseline.confidenceScore ?? 75)))
  );

  const detectedLanguage: ReviewLanguageCode = ['en', 'ta', 'tanglish', 'bilingual'].includes(
    parsed.detectedLanguage
  )
    ? parsed.detectedLanguage
    : baseline.detectedLanguage;

  const isComplaint = Boolean(
    parsed.isComplaint ?? (sentiment === 'Negative' || baseline.isComplaint)
  );
  const isAppreciation = Boolean(
    parsed.isAppreciation ?? (sentiment === 'Positive' || baseline.isAppreciation)
  );
  const isSuggestion = Boolean(parsed.isSuggestion ?? baseline.isSuggestion);
  const hasPurchaseIntent = Boolean(parsed.hasPurchaseIntent ?? baseline.hasPurchaseIntent);

  const intentType: FeedbackIntentType = [
    'complaint',
    'appreciation',
    'suggestion',
    'purchase_intent',
    'general',
  ].includes(parsed.intentType)
    ? parsed.intentType
    : baseline.intentType || 'general';

  const urgency: 'low' | 'medium' | 'high' | 'critical' = seriousAlertFlag
    ? 'critical'
    : ['low', 'medium', 'high', 'critical'].includes(parsed.urgency)
      ? parsed.urgency
      : baseline.urgency;

  const requiresAdminApproval =
    sentiment === 'Negative' ||
    input.review.rating <= 2 ||
    seriousAlertFlag ||
    isComplaint ||
    isSuggestion;

  return {
    reviewId: input.review.id,
    sentiment,
    sentimentScore,
    confidenceScore,
    mainTopic,
    secondaryTopics: Array.isArray(parsed.secondaryTopics)
      ? parsed.secondaryTopics.slice(0, 6).map(String)
      : baseline.secondaryTopics,
    categories: mergedCategories.length > 0 ? mergedCategories : ['service'],
    intentType,
    isComplaint,
    isAppreciation,
    isSuggestion,
    hasPurchaseIntent,
    mentionedProducts: mergedProducts,
    seriousAlertFlag,
    seriousAlertType,
    seriousAlertReason,
    requiresAdminApproval,
    summary: String(parsed.summary || baseline.summary).slice(0, 800),
    customerComplaint: parsed.customerComplaint
      ? String(parsed.customerComplaint).slice(0, 1000)
      : baseline.customerComplaint,
    positiveFeedback: parsed.positiveFeedback
      ? String(parsed.positiveFeedback).slice(0, 1000)
      : baseline.positiveFeedback,
    urgency,
    operationalImprovement: parsed.operationalImprovement
      ? String(parsed.operationalImprovement).slice(0, 1000)
      : baseline.operationalImprovement,
    suggestedOwnerAction: parsed.suggestedOwnerAction
      ? String(parsed.suggestedOwnerAction).slice(0, 1000)
      : baseline.suggestedOwnerAction,
    detectedLanguage,
    recurringPatternKey: String(
      parsed.recurringPatternKey || `${mainTopic.toLowerCase()}:${sentiment.toLowerCase()}`
    ).slice(0, 160),
    modelName,
  };
}

export async function generateBilingualResponseDraft(input: {
  review: ReviewItem;
  analysis?: ReviewAnalysisItem | null;
  restaurantName: string;
  brandVoice: string;
  requestedLanguage?: ReviewLanguageCode | 'match_customer';
  recentReplies?: string[];
  restaurantId?: number;
  ownerUid?: string;
  idToken?: string;
  mode?: 'ai' | 'deterministic_rules';
}): Promise<{ draftText: string; language: ReviewLanguageCode; modelName: string }> {
  const detected = input.analysis?.detectedLanguage || detectCustomerLanguage(input.review.comment);
  const lang: ReviewLanguageCode =
    !input.requestedLanguage || input.requestedLanguage === 'match_customer'
      ? detected
      : input.requestedLanguage;

  const isNegative =
    input.review.rating <= 2 ||
    input.analysis?.sentiment === 'Negative' ||
    input.review.complaintFlag ||
    Boolean(input.analysis?.seriousAlertFlag);
  const topicLabel = input.analysis?.mainTopic || 'experience';
  const mentionedProduct = input.analysis?.mentionedProducts?.[0] || null;

  const deterministicDraft = () => {
    const productPhraseEn = mentionedProduct ? ` especially our ${mentionedProduct}` : '';
    const productPhraseTa = mentionedProduct ? ` குறிப்பாக ${mentionedProduct} பற்றிய` : '';
    if (lang === 'ta') {
      if (isNegative) {
        return `வணக்கம் ${input.review.authorName}, ${input.restaurantName} (பானகம்) சார்பாக உங்கள் கருத்துக்கு நன்றி. ${topicLabel} குறித்த உங்கள் அனுபவத்திற்கு மனமார்ந்த வருத்தம் தெரிவிக்கிறோம். இதை எங்கள் மேலாளர் குழுவிடம் உடனடியாகப் பகிர்ந்துள்ளோம். மேலும் விவரங்களுக்கு +91 7871797171 எண்ணில் எங்களைத் தொடர்பு கொள்ளலாம்.`;
      }
      return `வணக்கம் ${input.review.authorName}, ${input.restaurantName} (பானகம்)${productPhraseTa} உங்கள் அன்பான ${input.review.rating} நட்சத்திர கருத்துக்கு மனமார்ந்த நன்றி! உங்கள் ஆதரவு எங்கள் குழுவிற்கு பெரும் ஊக்கமளிக்கிறது. விரைவில் மீண்டும் உங்களை வரவேற்க ஆவலுடன் உள்ளோம்.`;
    }
    if (lang === 'tanglish') {
      if (isNegative) {
        return `Vanakkam ${input.review.authorName}, unga honest feedback-ku romba nandri. ${topicLabel} vishayathula ungalukku nalla experience kidaikkathathukku mannikkavum. Idha enga manager team kitta udane share pannirukkom — venumna +91 7871797171-la engala contact pannunga, kandippa sari seiyvom.`;
      }
      return `Vanakkam ${input.review.authorName}! ${input.restaurantName}${productPhraseEn} pathi unga anbaana ${input.review.rating}-star feedback-ku romba nandri! Ungaloda support enga team-ku periya boost. Seekiram marupadiyum vaanga!`;
    }
    if (lang === 'bilingual') {
      if (isNegative) {
        return `வணக்கம் ${input.review.authorName}, உங்கள் கருத்துக்கு நன்றி. Thank you for sharing your honest feedback with ${input.restaurantName}. We sincerely apologise that our ${topicLabel.toLowerCase()} fell short during your visit. Our store manager is reviewing this directly, and you may reach us at +91 7871797171 so we can follow up personally.`;
      }
      return `வணக்கம் ${input.review.authorName}! ${input.restaurantName} குறித்த உங்கள் அன்பான கருத்துக்கு நன்றி. Thank you for the ${input.review.rating}-star review${productPhraseEn}! We are delighted you enjoyed your visit and look forward to welcoming you again soon.`;
    }
    if (isNegative) {
      return `Vanakkam ${input.review.authorName}, thank you for taking the time to share your feedback with ${input.restaurantName}. We sincerely apologise that your experience with ${topicLabel.toLowerCase()} did not meet expectations. Our shift manager is reviewing this carefully, and we welcome you to share your visit details at +91 7871797171 so we can address it thoroughly.`;
    }
    return `Vanakkam ${input.review.authorName}, thank you so much for your kind ${input.review.rating}-star review of ${input.restaurantName}${productPhraseEn}! Authentic feedback like yours inspires our team in Valayapatty every day. We look forward to serving you again soon.`;
  };

  if (input.mode === 'deterministic_rules' || process.env.AI_PROVIDER === 'deterministic') {
    return {
      draftText: deterministicDraft(),
      language: lang,
      modelName: 'deterministic-rules-v2',
    };
  }

  const languageGuidance =
    lang === 'ta'
      ? 'Write naturally and respectfully in Tamil Unicode script (தமிழ்).'
      : lang === 'tanglish'
        ? 'Write naturally in polite, warm Tanglish (Tamil written in English letters, matching how Tamil Nadu café guests speak, e.g., "Vanakkam", "romba nandri", "marupadiyum vaanga").'
        : lang === 'bilingual'
          ? 'Write a warm bilingual Tamil + English reply (start with a brief natural Tamil greeting followed by clear English).'
          : 'Write clear, warm English suitable for authentic Tamil Nadu café hospitality.';

  const recentAvoidBlock =
    input.recentReplies && input.recentReplies.length > 0
      ? `\nRECENT REPLIES ALREADY USED (DO NOT repeat these exact opening phrases or templates):\n${input.recentReplies
          .slice(0, 5)
          .map((r, i) => `${i + 1}. "${r.slice(0, 160)}"`)
          .join('\n')}`
      : '';

  const schema = {
    type: Type.OBJECT,
    properties: {
      draftText: { type: Type.STRING },
    },
    required: ['draftText'],
  };

  const buildPrompt = (extraWarning = '') => `Guest Name: ${input.review.authorName}
Rating: ${input.review.rating}/5
Platform: ${input.review.source}
Sentiment: ${input.analysis?.sentiment || (isNegative ? 'Negative' : 'Positive')}
Categories: ${(input.analysis?.categories || []).join(', ') || topicLabel}
Mentioned Paanagam Products: ${(input.analysis?.mentionedProducts || []).join(', ') || 'None explicitly named'}
Serious Complaint Alert: ${input.analysis?.seriousAlertFlag ? input.analysis.seriousAlertType : 'No'}
Original Guest Feedback: "${input.review.comment}"${recentAvoidBlock}${extraWarning}

Draft ONE personalized, non-repetitive owner reply.`;

  const systemInstruction = `You draft authentic, personalized, human-sounding owner replies for ${input.restaurantName} (Paanagam Café / பானகம், 3/15 Trichy Road, Valayapatty, Namakkal, Phone: +91 7871797171).
Brand Voice: ${input.brandVoice}.
STRICT SAFETY & QUALITY RULES:
1. NEVER invent or promise compensation, refunds, discounts, free items, vouchers, coupons, or cashback.
2. NEVER invent dishes, facts, or staff names not mentioned by the guest.
3. NEVER claim a complaint has already been resolved without evidence.
4. For positive reviews: thank the guest warmly and reference the specific Paanagam item or detail they enjoyed.
5. For negative reviews: apologize sincerely, acknowledge the exact concern politely, and invite them to share visit details or reach the store manager on +91 7871797171 for personal follow-up.
6. Avoid generic corporate clichés; make each reply sound fresh and personalized.
7. Keep the reply concise (under 75 words).
8. Language requirement: ${languageGuidance}`;

  const firstAttempt = await callBuiltInGeminiJson<{ draftText: string }>({
    systemInstruction,
    userPrompt: buildPrompt(),
    responseSchema: schema,
  });

  let cleanText = String(firstAttempt.data?.draftText || '')
    .replace(/^["']|["']$/g, '')
    .trim();

  const safetyCheck = validateReplySafetyGuardrails(cleanText);
  if (!safetyCheck.safe) {
    // Retry once with explicit guardrail correction
    const retryAttempt = await callBuiltInGeminiJson<{ draftText: string }>({
      systemInstruction,
      userPrompt: buildPrompt(
        `\nCRITICAL CORRECTION: Your previous draft violated safety rules (${safetyCheck.violations.join('; ')}). Rewrite with ZERO mentions of refunds, discounts, vouchers, or free items.`
      ),
      responseSchema: schema,
    });
    cleanText = String(retryAttempt.data?.draftText || '')
      .replace(/^["']|["']$/g, '')
      .trim();
    const recheck = validateReplySafetyGuardrails(cleanText);
    if (!recheck.safe) {
      throw new AiProviderError({
        message: `Generated reply was blocked by safety guardrails: ${recheck.violations.join(' ')}`,
        code: 'INVALID_INPUT',
        statusCode: 422,
        provider: 'gemini',
      });
    }
  }

  if (!cleanText) {
    throw new AiProviderError({
      message: 'Built-in Gemini returned an empty reply draft.',
      code: 'INVALID_RESPONSE',
      statusCode: 502,
      provider: 'gemini',
    });
  }

  return {
    draftText: cleanText.slice(0, 1400),
    language: lang,
    modelName: firstAttempt.modelName,
  };
}

export async function compareCompetitorReviewsWithAi(input: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
  restaurantName: string;
  ownOverview: ReviewsOverviewMetrics;
  competitors: Array<{
    name: string;
    averageRating?: number | null;
    reviewCount?: number | null;
    summary?: string | null;
    strengths?: string[];
  }>;
}) {
  const schema = {
    type: Type.OBJECT,
    properties: {
      summary: { type: Type.STRING },
      strengthsVsCompetitors: { type: Type.ARRAY, items: { type: Type.STRING } },
      gapsToClose: { type: Type.ARRAY, items: { type: Type.STRING } },
      quickWins: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            rationale: { type: Type.STRING },
            expectedImpact: { type: Type.STRING },
          },
          required: ['title', 'rationale', 'expectedImpact'],
        },
      },
    },
    required: ['summary', 'strengthsVsCompetitors', 'gapsToClose', 'quickWins'],
  };

  const { data: parsed, modelName } = await callBuiltInGeminiJson<{
    summary: string;
    strengthsVsCompetitors: string[];
    gapsToClose: string[];
    quickWins: Array<{ title: string; rationale: string; expectedImpact: string }>;
  }>({
    systemInstruction: `You compare ${input.restaurantName}'s verified review profile against verified competitor records.
Cite ONLY the provided ratings, review counts, sentiment ratios, recurring patterns, and competitor details. Never fabricate competitor reviews or numbers.`,
    userPrompt: JSON.stringify({
      restaurantName: input.restaurantName,
      ownReviewsOverview: input.ownOverview,
      competitors: input.competitors,
    }),
    responseSchema: schema,
  });

  return {
    summary: String(parsed.summary || '').slice(0, 1200),
    strengthsVsCompetitors: Array.isArray(parsed.strengthsVsCompetitors)
      ? parsed.strengthsVsCompetitors.slice(0, 6).map(String)
      : [],
    gapsToClose: Array.isArray(parsed.gapsToClose)
      ? parsed.gapsToClose.slice(0, 6).map(String)
      : [],
    quickWins: Array.isArray(parsed.quickWins)
      ? parsed.quickWins.slice(0, 5).map((q) => ({
          title: String(q?.title || 'Quick win').slice(0, 180),
          rationale: String(q?.rationale || '').slice(0, 400),
          expectedImpact: String(q?.expectedImpact || '').slice(0, 300),
        }))
      : [],
    provider: 'gemini',
    model: modelName,
    requestId: crypto.randomUUID(),
  };
}

export function buildReviewDedupeKey(params: {
  source: string;
  sourceReviewId?: string | null;
  authorName: string;
  reviewDate: string;
  comment: string;
}): string {
  if (params.sourceReviewId && params.sourceReviewId.trim()) {
    return `${params.source.toLowerCase()}::${params.sourceReviewId.trim()}`;
  }
  return `${params.source.toLowerCase()}::${params.authorName.trim().toLowerCase()}::${params.reviewDate.slice(0, 10)}::${computeReviewCommentHash(params.comment)}`;
}

export function checkResponseEditInvalidation(
  existingResponse: ReviewResponseItem,
  nextDraftText: string,
  nextDestinationPlatform: string
): {
  changed: boolean;
  wasPreviouslyApproved: boolean;
  nextVersion: number;
  nextStatus: ReviewResponseItem['status'];
} {
  const draftChanged = existingResponse.draftText.trim() !== nextDraftText.trim();
  const destChanged = existingResponse.destinationPlatform !== nextDestinationPlatform;
  const changed = draftChanged || destChanged;
  const wasPreviouslyApproved =
    existingResponse.status === 'approved' || existingResponse.approvedVersion !== null;

  return {
    changed,
    wasPreviouslyApproved,
    nextVersion: changed
      ? Number(existingResponse.version || 1) + 1
      : Number(existingResponse.version || 1),
    nextStatus: changed ? 'awaiting_approval' : existingResponse.status,
  };
}

export interface GrowthSuiteReviewInput {
  id: string;
  platform: 'google_business' | 'facebook' | 'instagram';
  kind: 'gmb_review' | 'places_review' | 'fb_rating' | 'fb_comment' | 'ig_comment';
  author: string;
  rating: number | null;
  text: string;
  createdAt: string;
}

export interface GrowthSuiteThemeInsight {
  theme: 'Product Quality' | 'Service' | 'Pricing' | 'Atmosphere';
  sentiment: 'praise' | 'pain_point' | 'mixed';
  summary: string;
  mentionCount: number;
}

export interface GrowthSuiteUnifiedAnalysisResult {
  totalAnalyzed: number;
  ratedCount: number;
  overallStarRating: number | null;
  sentimentBreakdown: {
    positivePct: number;
    neutralPct: number;
    negativePct: number;
    positiveCount: number;
    neutralCount: number;
    negativeCount: number;
  };
  topPraise: GrowthSuiteThemeInsight[];
  painPoints: GrowthSuiteThemeInsight[];
  actionableImprovements: string[];
  executiveSummary: string;
  modelName: string;
}

export async function generateGrowthSuiteCaptionWithGemini(params: {
  topicOrOffer: string;
  restaurantName: string;
  tone?: string;
  channels?: string[];
}): Promise<{
  unifiedCaption: string;
  facebookCaption: string;
  instagramCaption: string;
  gbpCaption: string;
  hashtags: string[];
  modelName: string;
}> {
  const topic = String(params.topicOrOffer || '').trim();
  if (!topic) {
    throw new AiProviderError({
      message: 'Enter a topic or offer before generating an AI caption.',
      code: 'INVALID_INPUT',
      statusCode: 400,
    });
  }
  const brand = String(params.restaurantName || 'Paanagam Café').trim();
  const tone = String(params.tone || 'Warm, inviting South Indian café hospitality').trim();

  if (process.env.AI_PROVIDER === 'deterministic') {
    const base = `${brand}: ${topic}. Visit us today for freshly brewed traditional taste and warm hospitality!`;
    return {
      unifiedCaption: base,
      facebookCaption: `${base} Share your visit with friends & family!`,
      instagramCaption: `${base}\n.\n#PaanagamCafe #FilterCoffee #SouthIndianCafe`,
      gbpCaption: `${topic} — now available at ${brand}. Stop by today!`,
      hashtags: ['#PaanagamCafe', '#FilterCoffee', '#FreshlyBrewed'],
      modelName: 'deterministic',
    };
  }

  const schema = {
    type: Type.OBJECT,
    properties: {
      unifiedCaption: { type: Type.STRING },
      facebookCaption: { type: Type.STRING },
      instagramCaption: { type: Type.STRING },
      gbpCaption: { type: Type.STRING },
      hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: ['unifiedCaption', 'facebookCaption', 'instagramCaption', 'gbpCaption', 'hashtags'],
  };

  const { data, modelName } = await callBuiltInGeminiJson<{
    unifiedCaption: string;
    facebookCaption: string;
    instagramCaption: string;
    gbpCaption: string;
    hashtags: string[];
  }>({
    systemInstruction:
      'You write authentic, high-converting social media posts for restaurants and cafés without inventing discounts or claims not given in the prompt.',
    userPrompt: `Business: ${brand}
Topic or offer: "${topic}"
Tone: ${tone}
Target channels: ${(params.channels || ['facebook', 'instagram', 'gmb']).join(', ')}

Write:
1. unifiedCaption: versatile 2-3 sentence post ready to publish across Facebook, Instagram, and Google Business Profile.
2. facebookCaption: warm community-oriented Facebook post.
3. instagramCaption: engaging Instagram caption with 3-5 relevant hashtags.
4. gbpCaption: concise Google Business Profile update (under 300 chars) with clear invite.
5. hashtags: 4 relevant hashtags.`,
    responseSchema: schema,
  });

  return {
    unifiedCaption: String(data.unifiedCaption || topic).trim(),
    facebookCaption: String(data.facebookCaption || data.unifiedCaption || topic).trim(),
    instagramCaption: String(data.instagramCaption || data.unifiedCaption || topic).trim(),
    gbpCaption: String(data.gbpCaption || data.unifiedCaption || topic).trim(),
    hashtags: Array.isArray(data.hashtags) ? data.hashtags.slice(0, 8).map(String) : [],
    modelName,
  };
}

export async function analyseUnifiedGrowthSuiteReviewsWithGemini(params: {
  restaurantName: string;
  items: GrowthSuiteReviewInput[];
}): Promise<GrowthSuiteUnifiedAnalysisResult> {
  const items = Array.isArray(params.items) ? params.items.filter((i) => i.text.trim()) : [];
  if (items.length === 0) {
    throw new AiProviderError({
      message: 'No reviews or comments fetched yet. Fetch reviews first before running AI analysis.',
      code: 'INVALID_INPUT',
      statusCode: 400,
    });
  }

  const rated = items.filter(
    (i) => typeof i.rating === 'number' && Number.isFinite(i.rating) && i.rating >= 1 && i.rating <= 5
  );
  const overallStarRating =
    rated.length > 0
      ? Number((rated.reduce((sum, i) => sum + Number(i.rating), 0) / rated.length).toFixed(2))
      : null;

  if (process.env.AI_PROVIDER === 'deterministic') {
    let pos = 0;
    let neu = 0;
    let neg = 0;
    for (const item of items) {
      const lower = item.text.toLowerCase();
      const hasNeg = /\b(slow|bad|cold|stale|late|rude|dirty|worst|poor|expensive|wait|waiting)\b/.test(
        lower
      );
      const hasPos = /\b(great|super|superb|good|love|loved|best|fresh|clean|amazing|nice|நன்றி|அருமை)\b/.test(
        lower
      );
      const r = item.rating;
      if ((typeof r === 'number' && r <= 2) || (hasNeg && !hasPos)) neg += 1;
      else if ((typeof r === 'number' && r >= 4) || (hasPos && !hasNeg)) pos += 1;
      else neu += 1;
    }
    const total = items.length;
    return {
      totalAnalyzed: total,
      ratedCount: rated.length,
      overallStarRating,
      sentimentBreakdown: {
        positiveCount: pos,
        neutralCount: neu,
        negativeCount: neg,
        positivePct: Math.round((pos / total) * 100),
        neutralPct: Math.round((neu / total) * 100),
        negativePct: Math.round((neg / total) * 100),
      },
      topPraise: [
        {
          theme: 'Product Quality',
          sentiment: 'praise',
          summary: 'Guests appreciate fresh signature coffee and snack flavors.',
          mentionCount: Math.max(1, pos),
        },
        {
          theme: 'Atmosphere',
          sentiment: 'praise',
          summary: 'Clean café ambience and comfortable seating noted by visitors.',
          mentionCount: Math.max(1, Math.floor(pos / 2)),
        },
      ],
      painPoints:
        neg > 0
          ? [
              {
                theme: 'Service',
                sentiment: 'pain_point',
                summary: 'Some guests noted peak-hour waiting time or service delays.',
                mentionCount: neg,
              },
              {
                theme: 'Pricing',
                sentiment: 'pain_point',
                summary: 'Isolated pricing and portion value comments surfaced.',
                mentionCount: 1,
              },
            ]
          : [],
      actionableImprovements: [
        'Audit peak-hour order turnaround and dispatch beverages within 5 minutes.',
        'Train counter and table staff on consistent warm greeting and proactive updates.',
        'Spotlight high-praise signature beverages across social posts and in-store menus.',
      ],
      executiveSummary: `Analyzed ${total} reviews/comments (${pos} positive, ${neu} neutral, ${neg} negative).`,
      modelName: 'deterministic',
    };
  }

  const compactItems = items.slice(0, 120).map((item, idx) => ({
    idx: idx + 1,
    platform: item.platform,
    kind: item.kind,
    rating: item.rating,
    text: item.text.slice(0, 450),
  }));

  const schema = {
    type: Type.OBJECT,
    properties: {
      positiveCount: { type: Type.INTEGER },
      neutralCount: { type: Type.INTEGER },
      negativeCount: { type: Type.INTEGER },
      topPraise: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            theme: {
              type: Type.STRING,
              enum: ['Product Quality', 'Service', 'Pricing', 'Atmosphere'],
            },
            summary: { type: Type.STRING },
            mentionCount: { type: Type.INTEGER },
          },
          required: ['theme', 'summary', 'mentionCount'],
        },
      },
      painPoints: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            theme: {
              type: Type.STRING,
              enum: ['Product Quality', 'Service', 'Pricing', 'Atmosphere'],
            },
            summary: { type: Type.STRING },
            mentionCount: { type: Type.INTEGER },
          },
          required: ['theme', 'summary', 'mentionCount'],
        },
      },
      actionableImprovements: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      executiveSummary: { type: Type.STRING },
    },
    required: [
      'positiveCount',
      'neutralCount',
      'negativeCount',
      'topPraise',
      'painPoints',
      'actionableImprovements',
      'executiveSummary',
    ],
  };

  const { data, modelName } = await callBuiltInGeminiJson<{
    positiveCount: number;
    neutralCount: number;
    negativeCount: number;
    topPraise: Array<{ theme: GrowthSuiteThemeInsight['theme']; summary: string; mentionCount: number }>;
    painPoints: Array<{ theme: GrowthSuiteThemeInsight['theme']; summary: string; mentionCount: number }>;
    actionableImprovements: string[];
    executiveSummary: string;
  }>({
    systemInstruction:
      'You are a customer experience analyst. Analyze only the provided customer reviews/comments (English, Tamil, Tanglish). Never invent issues or facts not present in the input.',
    userPrompt: `Business: ${params.restaurantName}
Total reviews/comments provided: ${compactItems.length}

Feedback items JSON:
${JSON.stringify(compactItems)}

Classify every item into positive, neutral, or negative (so positiveCount + neutralCount + negativeCount = ${compactItems.length}).
Group recurring praise into topPraise and recurring issues into painPoints using strictly the 4 themes: "Product Quality", "Service", "Pricing", "Atmosphere".
Provide exactly 3 concrete actionableImprovements to increase customer satisfaction.`,
    responseSchema: schema,
  });

  const pos = Math.max(0, Number(data.positiveCount || 0));
  const neu = Math.max(0, Number(data.neutralCount || 0));
  const neg = Math.max(0, Number(data.negativeCount || 0));
  const denom = Math.max(1, pos + neu + neg);

  return {
    totalAnalyzed: compactItems.length,
    ratedCount: rated.length,
    overallStarRating,
    sentimentBreakdown: {
      positiveCount: pos,
      neutralCount: neu,
      negativeCount: neg,
      positivePct: Math.round((pos / denom) * 100),
      neutralPct: Math.round((neu / denom) * 100),
      negativePct: Math.round((neg / denom) * 100),
    },
    topPraise: (data.topPraise || []).slice(0, 6).map((p) => ({
      theme: p.theme,
      sentiment: 'praise',
      summary: String(p.summary || '').slice(0, 350),
      mentionCount: Math.max(1, Number(p.mentionCount || 1)),
    })),
    painPoints: (data.painPoints || []).slice(0, 6).map((p) => ({
      theme: p.theme,
      sentiment: 'pain_point',
      summary: String(p.summary || '').slice(0, 350),
      mentionCount: Math.max(1, Number(p.mentionCount || 1)),
    })),
    actionableImprovements: (data.actionableImprovements || []).slice(0, 3).map(String),
    executiveSummary: String(data.executiveSummary || '').slice(0, 600),
    modelName,
  };
}

export async function generateGrowthSuiteReplyWithGemini(params: {
  restaurantName: string;
  platform: string;
  author: string;
  rating: number | null;
  text: string;
}): Promise<{ replyText: string; modelName: string }> {
  const safeAuthor = String(params.author || 'Guest').trim();
  const safeText = String(params.text || '').trim();
  if (!safeText) {
    throw new AiProviderError({
      message: 'Review or comment text is empty.',
      code: 'INVALID_INPUT',
      statusCode: 400,
    });
  }

  const fakeReview: ReviewItem = {
    id: 0,
    restaurantId: 0,
    authorName: safeAuthor,
    rating: params.rating ?? 4,
    source: params.platform,
    comment: safeText,
    reviewDate: new Date().toISOString().slice(0, 10),
    sentiment: 'neutral',
    topics: [],
    complaintFlag: (params.rating ?? 4) <= 2,
    replyDraft: '',
    replyStatus: 'none',
    approvedAt: null,
    publishedAt: null,
  };

  const generated = await generateBilingualResponseDraft({
    review: fakeReview,
    analysis: null,
    restaurantName: params.restaurantName || 'Paanagam Café',
    brandVoice: 'Warm, polite, non-repetitive hospitality',
    requestedLanguage: 'match_customer',
  });

  return {
    replyText: generated.draftText,
    modelName: generated.modelName,
  };
}

