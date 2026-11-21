import { generateStructuredOutput } from './ai-provider.ts';
import { getPromptDefinition } from './prompt-registry.ts';
import {
  CAMPAIGN_TYPES,
  RESTAURANT_INTENT_CATEGORIES,
  computeContentHash,
  computeEngagementRate,
  detectLanguageHeuristic,
  extractIstDayAndHour,
  type AiReplyDraftRecord,
  type CampaignInsightRecord,
  type CampaignPerformanceRecord,
  type DetectedLanguage,
  type GrowthInsightRecord,
  type ReplyTone,
  type RestaurantIntentCategory,
  type SentimentAnalysisRecord,
  type SentimentLabel,
  type SocialCampaignType,
  type SocialCommentRecord,
  type SocialPlatform,
  type SocialPostMetricSnapshot,
  type SocialPostRecord,
} from './social-intelligence-types.ts';

function normalizeSentimentLabel(val: unknown): SentimentLabel {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'positive') return 'Positive';
  if (s === 'negative') return 'Negative';
  if (s === 'mixed') return 'Mixed';
  return 'Neutral';
}

function normalizeLanguage(val: unknown, fallbackText: string): DetectedLanguage {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'ta' || s === 'tamil') return 'ta';
  if (s === 'tanglish' || s === 'romanized_tamil') return 'tanglish';
  if (s === 'mixed' || s === 'bilingual') return 'mixed';
  if (s === 'en' || s === 'english') return 'en';
  return detectLanguageHeuristic(fallbackText);
}

function normalizeIntents(raw: unknown): RestaurantIntentCategory[] {
  if (!Array.isArray(raw)) return [];
  const out: RestaurantIntentCategory[] = [];
  for (const item of raw) {
    const clean = String(item || '').trim();
    const matched = RESTAURANT_INTENT_CATEGORIES.find(
      (cat) => cat.toLowerCase() === clean.toLowerCase()
    );
    if (matched && !out.includes(matched)) {
      out.push(matched);
    }
  }
  return out;
}

function normalizeCampaignType(val: unknown): SocialCampaignType {
  const clean = String(val || '').trim();
  const exact = CAMPAIGN_TYPES.find((c) => c.toLowerCase() === clean.toLowerCase());
  if (exact) return exact;
  if (/festival|season|pongal|diwali|summer/i.test(clean)) return 'Seasonal/festival campaign';
  if (/slow|weekday|afternoon/i.test(clean)) return 'Slow-day traffic booster';
  if (/new|launch/i.test(clean)) return 'New item launch';
  if (/repeat|loyal|return/i.test(clean)) return 'Repeat customer campaign';
  if (/combo|bundle|offer/i.test(clean)) return 'Combo offer campaign';
  if (/review|rating|feedback/i.test(clean)) return 'Review generation campaign';
  if (/local|aware|nearby/i.test(clean)) return 'Local awareness campaign';
  return 'Signature product promotion';
}

/**
 * Deterministic multilingual backup analyzer used ONLY when AI providers are unreachable/unconfigured.
 * Handles English, Tamil script, Tanglish, and common Tamil/Tanglish sarcasm patterns cleanly.
 */
export function deterministicMultilingualSentimentFallback(params: {
  text: string;
  rating?: number | null;
  menuNames: string[];
}): Omit<
  SentimentAnalysisRecord,
  'id' | 'restaurantId' | 'ownerUid' | 'targetType' | 'targetId' | 'platform' | 'socialPostId' | 'contentHash' | 'analyzedAt'
> {
  const raw = String(params.text || '').trim();
  const lower = raw.toLowerCase();
  const lang = detectLanguageHeuristic(raw);

  // Detect sarcastic praise paired with delay/poor outcome (English, Tamil, Tanglish)
  const sarcasmDetected =
    /(semma|super|great|awesome|அருமை|சூப்பர்).*(1 hour|45 min|late|cold|aaripochi|ஆறிப்போச்சு|waiting|wait panninom|bill athigam|no taste|taste illa)/i.test(
      raw
    ) ||
    /(romba fast|ரொம்ப வேகம்).*(45 min|1 hour|30 min|late)/i.test(raw);

  const positiveRe =
    /(delicious|amazing|loved|great|fresh|authentic|yummy|excellent|best|tasty|must try|super|semma|sema|vera level|romba nalla|nalla irukku|நல்லா|சுவை|அருமை|சூப்பர்|மிக நன்று|பிரமாதம்|மீண்டும் வருவேன்)/i;
  const negativeRe =
    /(bad|worst|cold|stale|late|slow|rude|expensive|overpriced|dirty|unhygienic|salty|spicy|burnt|waste|disappointed|mokka|mokkai|kevalam|taste illa|worth illa|vilai athigam|late aaguthu|aaripochi|மோசம்|சுமார்|ஆறிப்போச்சு|தாமதம்|விலை அதிகம்|சுத்தமில்லை|சுவை இல்லை)/i;

  const hasPos = positiveRe.test(raw);
  const hasNeg = negativeRe.test(raw) || sarcasmDetected;

  let sentiment: SentimentLabel = 'Neutral';
  let sentimentScore = 0;

  if (sarcasmDetected) {
    sentiment = 'Negative';
    sentimentScore = -65;
  } else if (hasPos && hasNeg) {
    sentiment = 'Mixed';
    sentimentScore = 0;
  } else if (hasNeg || (params.rating !== null && params.rating !== undefined && params.rating <= 2)) {
    sentiment = 'Negative';
    sentimentScore = -70;
  } else if (hasPos || (params.rating !== null && params.rating !== undefined && params.rating >= 4)) {
    sentiment = 'Positive';
    sentimentScore = 75;
  }

  const intents: RestaurantIntentCategory[] = [];
  if (/(taste|tasty|delicious|yummy|சுவை|semma|nalla irukku|taste illa)/i.test(raw)) intents.push('Taste');
  if (/(food|quality|dish|item|உணவு|தரம்)/i.test(raw)) intents.push('Food quality');
  if (/(fresh|hot|warm|stale|cold|aaripochi|சூடா|புதிய|ஆறிப்போச்சு)/i.test(raw)) intents.push('Freshness');
  if (/(price|cost|expensive|worth|value|bill|vilai|paisa|விலை|அதிகம்)/i.test(raw)) intents.push('Pricing');
  if (/(service|order|serve|சேவை)/i.test(raw)) intents.push('Service quality');
  if (/(staff|waiter|rude|polite|friendly|cashier|ஊழியர்)/i.test(raw)) intents.push('Staff behaviour');
  if (/(clean|hygiene|dirty|neat|சுத்தம்|சுத்தமில்லை)/i.test(raw)) intents.push('Cleanliness');
  if (/(ambience|atmosphere|seating|ac|parking|decor|இடம்)/i.test(raw)) intents.push('Ambience');
  if (/(delivery|parcel|swiggy|zomato|packing|டெலிவரி)/i.test(raw)) intents.push('Delivery');
  if (/(wait|waiting|delay|late|slow|minutes|hour|தாமதம்|நேரம்)/i.test(raw)) intents.push('Waiting time');
  if (sentiment === 'Negative' || /(complain|issue|problem|worst|kevalam|மோசம்)/i.test(raw)) {
    intents.push('Customer complaints');
  }
  if (/(where|location|price\?|available|open|timing|order|menu|evlo|எங்கே|விலை என்ன|கிடைக்குமா)/i.test(raw)) {
    intents.push('Purchase intent');
  }
  if (/(again|come back|coming back|visit again|regular|every week|kandippa varuvom|varuvom|மீண்டும் வருவேன்)/i.test(raw)) {
    intents.push('Repeat customer intent');
  }
  if (/(please add|should add|suggest|wish you had|bring back|கொண்டு வாங்க|சேர்க்கலாம்)/i.test(raw)) {
    intents.push('Suggestions');
  }
  if (intents.length === 0) {
    intents.push(sentiment === 'Negative' ? 'Customer complaints' : 'Food quality');
  }

  const mentionedProducts: string[] = [];
  for (const m of params.menuNames) {
    if (m.trim().length >= 3 && lower.includes(m.trim().toLowerCase())) {
      mentionedProducts.push(m.trim());
    }
  }

  const requestedMenuItems: string[] = [];
  const reqMatch = raw.match(/(?:please add|bring back|do you have|add)\s+([a-zA-Z\u0B80-\u0BFF\s]{3,35})/i);
  if (reqMatch?.[1]) {
    requestedMenuItems.push(reqMatch[1].trim());
  }

  const escalationRequired =
    /(unhygienic|dirty|cockroach|hair|poison|sick|rude|cheating|overcharged|சுத்தமில்லை|வயிறு|அவமரியாதை)/i.test(
      raw
    ) ||
    (params.rating !== null && params.rating !== undefined && params.rating === 1);

  return {
    sentiment,
    sentimentScore,
    detectedLanguage: lang,
    sarcasmDetected,
    intents: Array.from(new Set(intents)),
    mentionedProducts: Array.from(new Set(mentionedProducts)),
    requestedMenuItems,
    complaintCategory:
      sentiment === 'Negative' || sentiment === 'Mixed'
        ? intents.find((i) =>
            ['Waiting time', 'Pricing', 'Freshness', 'Staff behaviour', 'Cleanliness', 'Delivery', 'Service quality'].includes(i)
          ) || 'Customer complaints'
        : null,
    escalationRequired,
    summary: sarcasmDetected
      ? 'Detected sarcastic complaint regarding service/freshness.'
      : `${sentiment} guest message mentioning ${intents.slice(0, 2).join(', ')}.`,
    provider: 'deterministic_fallback',
    model: 'contextual_rules_v1',
  };
}

/**
 * Contextual EN / Tamil / Tanglish / Mixed Sentiment & Intent Analysis routed through
 * LocalBoost Central AI Provider (`generateStructuredOutput`), with content-hash caching.
 */
export async function analyzeSocialItemsWithCentralAi(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  restaurantName: string;
  menuNames: string[];
  items: SocialCommentRecord[];
  findCachedByHash: (hash: string) => SentimentAnalysisRecord | null;
  aiRunner?: typeof generateStructuredOutput;
}): Promise<Array<Omit<SentimentAnalysisRecord, 'id'>>> {
  const { restaurantId, ownerUid, idToken, restaurantName, menuNames, items } = params;
  const runAi = params.aiRunner || generateStructuredOutput;
  const nowIso = new Date().toISOString();

  const out: Array<Omit<SentimentAnalysisRecord, 'id'>> = [];
  const uncached: SocialCommentRecord[] = [];

  for (const item of items) {
    const hash = item.contentHash || computeContentHash(item.message);
    const cached = params.findCachedByHash(hash);
    if (cached && cached.provider !== 'deterministic_fallback') {
      out.push({
        restaurantId,
        ownerUid,
        targetType: item.targetType,
        targetId: item.id,
        platform: item.platform,
        socialPostId: item.socialPostId,
        contentHash: hash,
        sentiment: cached.sentiment,
        sentimentScore: cached.sentimentScore,
        detectedLanguage: cached.detectedLanguage,
        sarcasmDetected: cached.sarcasmDetected,
        intents: cached.intents,
        mentionedProducts: cached.mentionedProducts,
        requestedMenuItems: cached.requestedMenuItems,
        complaintCategory: cached.complaintCategory,
        escalationRequired: cached.escalationRequired,
        summary: cached.summary,
        provider: cached.provider,
        model: `${cached.model} (cached)`,
        analyzedAt: nowIso,
      });
    } else {
      uncached.push(item);
    }
  }

  if (uncached.length === 0) return out;

  // Process in batches of 12 via central AI provider
  const batchSize = 12;
  for (let i = 0; i < uncached.length; i += batchSize) {
    const batch = uncached.slice(i, i + batchSize);
    const payload = batch.map((b) => ({
      itemKey: String(b.id),
      platform: b.platform,
      targetType: b.targetType,
      authorName: b.authorName,
      rating: b.rating ?? null,
      text: b.message.slice(0, 1200),
    }));

    try {
      const aiRes = await runAi<{
        results: Array<{
          itemKey: string;
          sentiment: string;
          sentimentScore?: number;
          detectedLanguage?: string;
          sarcasmDetected?: boolean;
          intents?: string[];
          mentionedProducts?: string[];
          requestedMenuItems?: string[];
          complaintCategory?: string | null;
          escalationRequired?: boolean;
          summary?: string;
        }>;
      }>({
        restaurantId,
        ownerUid,
        idToken,
        moduleId: 'social_intelligence',
        promptId: 'social_comment_sentiment',
        agentName: getPromptDefinition('social_comment_sentiment')?.agentName || 'Social Comment & Review Sentiment Agent',
        systemPrompt:
          getPromptDefinition('social_comment_sentiment')?.systemInstructions ||
          'Analyze social comments and reviews in English, Tamil, and Tanglish and return structured JSON.',
        taskType: 'review_analysis',
        inputSummary: `Social sentiment batch (${batch.length} items) for ${restaurantName}`,
        userPrompt: JSON.stringify({
          restaurantName,
          knownMenuItems: menuNames.slice(0, 40),
          allowedIntents: RESTAURANT_INTENT_CATEGORIES,
          items: payload,
        }),
        validate: (raw: any) => {
          if (!raw || !Array.isArray(raw.results)) {
            throw new Error('Sentiment response must contain results array');
          }
          return raw;
        },
      });

      const byKey = new Map(aiRes.response.results.map((r) => [String(r.itemKey), r]));
      for (const item of batch) {
        const parsed = byKey.get(String(item.id));
        const hash = item.contentHash || computeContentHash(item.message);
        if (parsed) {
          const sentiment = normalizeSentimentLabel(parsed.sentiment);
          const scoreRaw = Number(parsed.sentimentScore);
          const sentimentScore = Number.isFinite(scoreRaw)
            ? Math.max(-100, Math.min(100, Math.round(scoreRaw)))
            : sentiment === 'Positive'
              ? 75
              : sentiment === 'Negative'
                ? -75
                : 0;
          const intents = normalizeIntents(parsed.intents);
          out.push({
            restaurantId,
            ownerUid,
            targetType: item.targetType,
            targetId: item.id,
            platform: item.platform,
            socialPostId: item.socialPostId,
            contentHash: hash,
            sentiment,
            sentimentScore,
            detectedLanguage: normalizeLanguage(parsed.detectedLanguage, item.message),
            sarcasmDetected: Boolean(parsed.sarcasmDetected),
            intents: intents.length > 0 ? intents : ['Food quality'],
            mentionedProducts: Array.isArray(parsed.mentionedProducts)
              ? parsed.mentionedProducts.map((x) => String(x).trim()).filter(Boolean).slice(0, 8)
              : [],
            requestedMenuItems: Array.isArray(parsed.requestedMenuItems)
              ? parsed.requestedMenuItems.map((x) => String(x).trim()).filter(Boolean).slice(0, 8)
              : [],
            complaintCategory: parsed.complaintCategory ? String(parsed.complaintCategory).trim() : null,
            escalationRequired: Boolean(parsed.escalationRequired),
            summary: String(parsed.summary || '').trim().slice(0, 320),
            provider: aiRes.provider,
            model: aiRes.model,
            analyzedAt: nowIso,
          });
        } else {
          const fb = deterministicMultilingualSentimentFallback({
            text: item.message,
            rating: item.rating,
            menuNames,
          });
          out.push({
            restaurantId,
            ownerUid,
            targetType: item.targetType,
            targetId: item.id,
            platform: item.platform,
            socialPostId: item.socialPostId,
            contentHash: hash,
            ...fb,
            analyzedAt: nowIso,
          });
        }
      }
    } catch {
      // Graceful fallback if AI gateway is offline or unconfigured in test/local mode
      for (const item of batch) {
        const hash = item.contentHash || computeContentHash(item.message);
        const fb = deterministicMultilingualSentimentFallback({
          text: item.message,
          rating: item.rating,
          menuNames,
        });
        out.push({
          restaurantId,
          ownerUid,
          targetType: item.targetType,
          targetId: item.id,
          platform: item.platform,
          socialPostId: item.socialPostId,
          contentHash: hash,
          ...fb,
          analyzedAt: nowIso,
        });
      }
    }
  }

  return out;
}

/**
 * AI Customer Reply Assistant — generates 3 distinct tone variants (Friendly, Professional, Warm and personal)
 * matching customer language (Tamil / English / Tanglish / Mixed), routed via Central AI Provider.
 */
export async function generateMultilingualReplyDrafts(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  restaurantName: string;
  brandVoice: string;
  item: SocialCommentRecord;
  sentimentRecord?: SentimentAnalysisRecord | null;
  aiRunner?: typeof generateStructuredOutput;
}): Promise<Omit<AiReplyDraftRecord, 'id' | 'version' | 'createdAt' | 'updatedAt'>> {
  const { restaurantId, ownerUid, idToken, restaurantName, brandVoice, item, sentimentRecord } = params;
  const runAi = params.aiRunner || generateStructuredOutput;
  const lang: DetectedLanguage = sentimentRecord?.detectedLanguage || item.detectedLanguage || detectLanguageHeuristic(item.message);
  const sentiment: SentimentLabel = sentimentRecord?.sentiment || 'Neutral';
  const intents = sentimentRecord?.intents || [];

  try {
    const aiRes = await runAi<{
      customerLanguage?: string;
      friendly: string;
      professional: string;
      warmAndPersonal: string;
      escalationWarning?: string | null;
      suggestedTone?: string;
    }>({
      restaurantId,
      ownerUid,
      idToken,
      moduleId: 'social_intelligence',
      promptId: 'social_reply_assistant',
      agentName: getPromptDefinition('social_reply_assistant')?.agentName || 'AI Customer Reply Assistant',
      systemPrompt:
        getPromptDefinition('social_reply_assistant')?.systemInstructions ||
        'Generate 3 customer reply tones in the customer language and return structured JSON.',
      taskType: 'tamil_english_content',
      inputSummary: `3-tone reply draft for ${item.platform} ${item.targetType} #${item.id}`,
      userPrompt: JSON.stringify({
        restaurantName,
        brandVoice,
        platform: item.platform,
        targetType: item.targetType,
        authorName: item.authorName,
        rating: item.rating ?? null,
        message: item.message.slice(0, 1500),
        sentiment,
        intents,
        detectedLanguage: lang,
        escalationRequired: Boolean(sentimentRecord?.escalationRequired),
      }),
      validate: (raw: any) => {
        if (!raw || typeof raw.friendly !== 'string' || typeof raw.professional !== 'string' || typeof raw.warmAndPersonal !== 'string') {
          throw new Error('Reply assistant must return friendly, professional, and warmAndPersonal strings');
        }
        return raw;
      },
    });

    const suggestedTone: ReplyTone =
      aiRes.response.suggestedTone === 'Friendly' || aiRes.response.suggestedTone === 'Professional'
        ? aiRes.response.suggestedTone
        : 'Warm and personal';
    const activeDraftText =
      suggestedTone === 'Friendly'
        ? aiRes.response.friendly
        : suggestedTone === 'Professional'
          ? aiRes.response.professional
          : aiRes.response.warmAndPersonal;

    return {
      restaurantId,
      ownerUid,
      targetType: item.targetType,
      targetId: item.id,
      platform: item.platform,
      customerLanguage: normalizeLanguage(aiRes.response.customerLanguage, item.message),
      selectedTone: suggestedTone,
      friendlyDraft: aiRes.response.friendly.trim(),
      professionalDraft: aiRes.response.professional.trim(),
      warmPersonalDraft: aiRes.response.warmAndPersonal.trim(),
      activeDraftText: activeDraftText.trim(),
      escalationWarning:
        aiRes.response.escalationWarning ||
        (sentimentRecord?.escalationRequired
          ? 'Serious guest complaint detected — owner review and direct private follow-up recommended before publishing.'
          : null),
      status: 'draft',
      approvedVersion: null,
      approvedByUid: null,
      approvedByEmail: null,
      approvedAt: null,
      provider: aiRes.provider,
      model: aiRes.model,
    };
  } catch {
    const isNeg = sentiment === 'Negative' || sentiment === 'Mixed';
    const guest = item.authorName && item.authorName !== 'Guest' ? item.authorName : '';
    let friendly = '';
    let professional = '';
    let warmPersonal = '';

    if (lang === 'ta') {
      friendly = isNeg
        ? `வணக்கம் ${guest}! உங்கள் கருத்தைப் பகிர்ந்தமைக்கு நன்றி. ஏற்பட்ட சிரமத்திற்கு மனம் வருந்துகிறோம் — தயவுசெய்து எங்களுக்கு நேரடியாக செய்தி அனுப்புங்கள், உடனடியாக சரி செய்கிறோம்.`
        : `வணக்கம் ${guest}! ${restaurantName} பற்றிய உங்கள் அன்பான கருத்திற்கு மிக்க நன்றி! விரைவில் மீண்டும் உங்களை வரவேற்க ஆவலாக உள்ளோம்.`;
      professional = isNeg
        ? `வணக்கம் ${guest}, உங்கள் அனுபவத்தை எங்களுடன் பகிர்ந்தமைக்கு நன்றி. இந்த சிரமத்திற்கு வருத்தம் தெரிவிக்கிறோம். எங்கள் உரிமையாளர் இதனை நேரில் கவனித்து தீர்வு காண எங்களை நேரடியாக தொடர்பு கொள்ளவும்.`
        : `வணக்கம் ${guest}, ${restaurantName} குறித்த உங்கள் மேலான மதிப்பீட்டிற்கு நன்றி. தரமான உணவும் சேவையும் தொடர்ந்து வழங்குவோம்.`;
      warmPersonal = isNeg
        ? `அன்புள்ள ${guest}, உங்கள் வருகையில் ஏற்பட்ட சிரமத்திற்கு மனமார்ந்த மன்னிப்பு கோருகிறோம். ${restaurantName} குடும்பத்தின் சார்பில் உங்கள் கருத்தை மிக முக்கியமாக எடுத்துக்கொள்கிறோம் — நேரடியாக எங்களிடம் பேசுங்கள், சரிசெய்து தருகிறோம்.`
        : `அன்புள்ள ${guest}, உங்கள் வார்த்தைகள் எங்கள் சமையலறை குழுவிற்கு பெரும் மகிழ்ச்சி! ${restaurantName} எப்போதும் உங்கள் அன்பிற்கு நன்றிக்கடன் பட்டிருக்கும். மீண்டும் குடும்பத்துடன் வாருங்கள்!`;
    } else if (lang === 'tanglish' || lang === 'mixed') {
      friendly = isNeg
        ? `Vanakkam ${guest}! Ungal feedback share pannadhuku romba nandri. Indha inconvenience-ku sorry — please DM pannunga, namma team udane check panni sari pannuvom.`
        : `Vanakkam ${guest}! Ungal lovely comment-ku romba nandri! ${restaurantName}-la seekiram thirumba ungalai paaka aavalaga irukkom.`;
      professional = isNeg
        ? `Vanakkam ${guest}, ungal feedback-ku nandri. Ungaluku erpatta inconvenience-ku varutham therivikirom. Please reach out directly so our owner can review this personally.`
        : `Vanakkam ${guest}, thank you for your kind words about ${restaurantName}. Ungal support engaluku romba mukkiyam — we look forward to serving you again.`;
      warmPersonal = isNeg
        ? `Anbulla ${guest}, ungal visit-la ungaluku erpatta siramathuku manamarndha sorry. ${restaurantName} team-aaga idhai serious-a eduthukrom — please message us directly so our owner can make this right.`
        : `Anbulla ${guest}, ungal vaarthaigal enga kitchen team-ku romba santhosham! ${restaurantName}-ku thirumba family-oda vaanga, we would love to host you again!`;
    } else {
      friendly = isNeg
        ? `Hi ${guest || 'there'}, thank you for letting us know! We're genuinely sorry this fell short. Please send us a direct message so we can look into this right away.`
        : `Hi ${guest || 'there'}, thank you so much for the lovely feedback! We're thrilled you enjoyed ${restaurantName} and can't wait to welcome you back soon.`;
      professional = isNeg
        ? `Thank you for sharing your feedback, ${guest || 'Guest'}. We sincerely apologize for the inconvenience you experienced. Please contact us directly so our owner can personally review and address this.`
        : `Thank you for your thoughtful feedback about ${restaurantName}, ${guest || 'Guest'}. We appreciate your support and look forward to serving you again.`;
      warmPersonal = isNeg
        ? `Dear ${guest || 'Guest'}, we are truly sorry that your experience at ${restaurantName} was not up to our standard. Your feedback matters deeply to our family — please reach out directly so our owner can personally follow up.`
        : `Dear ${guest || 'Guest'}, your kind words truly made our kitchen team's day! Thank you for being part of the ${restaurantName} community — we'd love to welcome you and your family back soon.`;
    }

    return {
      restaurantId,
      ownerUid,
      targetType: item.targetType,
      targetId: item.id,
      platform: item.platform,
      customerLanguage: lang,
      selectedTone: isNeg ? 'Professional' : 'Warm and personal',
      friendlyDraft: friendly,
      professionalDraft: professional,
      warmPersonalDraft: warmPersonal,
      activeDraftText: isNeg ? professional : warmPersonal,
      escalationWarning:
        sentimentRecord?.escalationRequired || isNeg
          ? 'Negative or sensitive customer feedback detected — review carefully and confirm owner approval before publishing.'
          : null,
      status: 'draft',
      approvedVersion: null,
      approvedByUid: null,
      approvedByEmail: null,
      approvedAt: null,
      provider: 'deterministic_fallback',
      model: 'hospitality_reply_templates_v1',
    };
  }
}

/**
 * Deterministic Social Growth & Timing Analytics derived strictly from stored posts,
 * metric snapshots, and analyzed sentiment (zero fabricated data).
 */
export function computeDeterministicSocialAnalytics(params: {
  posts: SocialPostRecord[];
  latestMetricsByPostId: Map<number, { latest: SocialPostMetricSnapshot; previous: SocialPostMetricSnapshot | null }>;
  comments: SocialCommentRecord[];
  sentiments: SentimentAnalysisRecord[];
}) {
  const { posts, latestMetricsByPostId, comments, sentiments } = params;

  const enrichedPosts = posts.map((post) => {
    const m = latestMetricsByPostId.get(post.id);
    const latest = m?.latest || null;
    const eng = latest?.engagement ?? null;
    const reach = latest?.reach ?? null;
    const engRate = latest?.engagementRate ?? computeEngagementRate(eng, reach);
    return {
      post,
      latest,
      previous: m?.previous || null,
      engagementScore: eng ?? latest?.views ?? 0,
      engagementRate: engRate,
      istTime: extractIstDayAndHour(post.publishedAt),
    };
  });

  const sortedByEng = [...enrichedPosts].sort((a, b) => b.engagementScore - a.engagementScore);
  const bestPosts = sortedByEng.slice(0, 5);
  const lowestPosts = [...enrichedPosts]
    .sort((a, b) => a.engagementScore - b.engagementScore)
    .slice(0, 5);

  // Historical best posting days & hours (Asia/Kolkata) — strictly from real posts
  const dayBuckets = new Map<string, { count: number; totalEngagement: number; totalReach: number; reachCount: number }>();
  const hourBuckets = new Map<number, { count: number; totalEngagement: number }>();
  const formatBuckets = new Map<string, { count: number; totalEngagement: number; totalRate: number; rateCount: number }>();

  for (const row of enrichedPosts) {
    const day = row.istTime.dayOfWeek;
    const db = dayBuckets.get(day) || { count: 0, totalEngagement: 0, totalReach: 0, reachCount: 0 };
    db.count += 1;
    db.totalEngagement += row.engagementScore;
    if (row.latest?.reach !== null && row.latest?.reach !== undefined) {
      db.totalReach += row.latest.reach;
      db.reachCount += 1;
    }
    dayBuckets.set(day, db);

    const hr = row.istTime.hour;
    const hb = hourBuckets.get(hr) || { count: 0, totalEngagement: 0 };
    hb.count += 1;
    hb.totalEngagement += row.engagementScore;
    hourBuckets.set(hr, hb);

    const fmt = row.post.postType;
    const fb = formatBuckets.get(fmt) || { count: 0, totalEngagement: 0, totalRate: 0, rateCount: 0 };
    fb.count += 1;
    fb.totalEngagement += row.engagementScore;
    if (row.engagementRate !== null) {
      fb.totalRate += row.engagementRate;
      fb.rateCount += 1;
    }
    formatBuckets.set(fmt, fb);
  }

  const bestDays = Array.from(dayBuckets.entries())
    .map(([day, v]) => ({
      day,
      postsCount: v.count,
      avgEngagement: Math.round((v.totalEngagement / v.count) * 10) / 10,
      avgReach: v.reachCount > 0 ? Math.round(v.totalReach / v.reachCount) : null,
    }))
    .sort((a, b) => b.avgEngagement - a.avgEngagement);

  const bestHours = Array.from(hourBuckets.entries())
    .map(([hour, v]) => {
      const h12 = hour % 12 === 0 ? 12 : hour % 12;
      const suffix = hour >= 12 ? 'PM' : 'AM';
      return {
        hour,
        labelIst: `${h12}:00 ${suffix} IST`,
        postsCount: v.count,
        avgEngagement: Math.round((v.totalEngagement / v.count) * 10) / 10,
      };
    })
    .sort((a, b) => b.avgEngagement - a.avgEngagement);

  const formatPerformance = Array.from(formatBuckets.entries())
    .map(([format, v]) => ({
      format,
      postsCount: v.count,
      avgEngagement: Math.round((v.totalEngagement / v.count) * 10) / 10,
      avgEngagementRatePct: v.rateCount > 0 ? Math.round((v.totalRate / v.rateCount) * 100) / 100 : null,
    }))
    .sort((a, b) => b.avgEngagement - a.avgEngagement);

  // Sentiment aggregation
  const totalAnalyzed = sentiments.length;
  const counts = { Positive: 0, Negative: 0, Neutral: 0, Mixed: 0 };
  const intentCounts = new Map<string, number>();
  const complaintCounts = new Map<string, number>();
  const productSentiment = new Map<string, { positive: number; negative: number; total: number }>();
  const requestedItems = new Map<string, number>();
  const languageCounts = { en: 0, ta: 0, tanglish: 0, mixed: 0 };
  let scoreSum = 0;

  for (const s of sentiments) {
    counts[s.sentiment] = (counts[s.sentiment] || 0) + 1;
    scoreSum += s.sentimentScore;
    languageCounts[s.detectedLanguage] = (languageCounts[s.detectedLanguage] || 0) + 1;
    for (const intent of s.intents) {
      intentCounts.set(intent, (intentCounts.get(intent) || 0) + 1);
    }
    if (s.complaintCategory) {
      complaintCounts.set(s.complaintCategory, (complaintCounts.get(s.complaintCategory) || 0) + 1);
    }
    for (const prod of s.mentionedProducts) {
      const entry = productSentiment.get(prod) || { positive: 0, negative: 0, total: 0 };
      entry.total += 1;
      if (s.sentiment === 'Positive') entry.positive += 1;
      if (s.sentiment === 'Negative') entry.negative += 1;
      productSentiment.set(prod, entry);
    }
    for (const reqItem of s.requestedMenuItems) {
      requestedItems.set(reqItem, (requestedItems.get(reqItem) || 0) + 1);
    }
  }

  const pct = (n: number) => (totalAnalyzed > 0 ? Math.round((n / totalAnalyzed) * 1000) / 10 : 0);
  const overallSentimentScore =
    totalAnalyzed > 0 ? Math.round(((scoreSum / totalAnalyzed + 100) / 2) * 10) / 10 : null; // 0-100 scale

  const topComplaints = Array.from(complaintCounts.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  const mostAppreciatedProducts = Array.from(productSentiment.entries())
    .filter(([, v]) => v.positive > 0)
    .map(([product, v]) => ({ product, positiveMentions: v.positive, totalMentions: v.total }))
    .sort((a, b) => b.positiveMentions - a.positiveMentions)
    .slice(0, 8);

  const customerRequestedItems = Array.from(requestedItems.entries())
    .map(([item, count]) => ({ item, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  return {
    postsCount: posts.length,
    commentsCount: comments.length,
    analyzedCount: totalAnalyzed,
    bestPosts,
    lowestPosts,
    timing: {
      hasSufficientData: posts.length >= 3,
      bestDays,
      bestHours,
    },
    formatPerformance,
    sentimentSummary: {
      totalAnalyzed,
      overallSentimentScore,
      counts,
      percentages: {
        positivePct: pct(counts.Positive),
        negativePct: pct(counts.Negative),
        neutralPct: pct(counts.Neutral),
        mixedPct: pct(counts.Mixed),
      },
      languageCounts,
      topComplaints,
      mostAppreciatedProducts,
      customerRequestedItems,
      topIntents: Array.from(intentCounts.entries())
        .map(([intent, count]) => ({ intent, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10),
    },
  };
}

/**
 * Generate Social Growth Intelligence Insights via Central AI Provider,
 * explicitly separating Measured Facts from AI Predictions.
 */
export async function generateSocialGrowthInsights(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  restaurantName: string;
  posts: SocialPostRecord[];
  latestMetricsByPostId: Map<number, { latest: SocialPostMetricSnapshot; previous: SocialPostMetricSnapshot | null }>;
  comments: SocialCommentRecord[];
  sentiments: SentimentAnalysisRecord[];
  competitors: Array<Record<string, any>>;
  pastCampaignPerformance: CampaignPerformanceRecord[];
  aiRunner?: typeof generateStructuredOutput;
}): Promise<{
  executiveSummary: string;
  insights: Array<Omit<GrowthInsightRecord, 'id' | 'restaurantId' | 'ownerUid' | 'createdAt'>>;
  provider: string;
  model: string;
}> {
  const analytics = computeDeterministicSocialAnalytics({
    posts: params.posts,
    latestMetricsByPostId: params.latestMetricsByPostId,
    comments: params.comments,
    sentiments: params.sentiments,
  });
  const runAi = params.aiRunner || generateStructuredOutput;

  const compactContext = {
    restaurantName: params.restaurantName,
    totalPosts: analytics.postsCount,
    totalCommentsAndReviews: analytics.commentsCount,
    bestPosts: analytics.bestPosts.slice(0, 3).map((b) => ({
      id: b.post.id,
      platform: b.post.platform,
      postType: b.post.postType,
      captionExcerpt: b.post.caption.slice(0, 140),
      publishedIst: `${b.istTime.dayOfWeek} ${b.istTime.hour}:00 IST`,
      reach: b.latest?.reach ?? null,
      engagement: b.latest?.engagement ?? null,
      engagementRate: b.engagementRate,
      menuTags: b.post.menuTags,
    })),
    lowestPosts: analytics.lowestPosts.slice(0, 3).map((b) => ({
      id: b.post.id,
      platform: b.post.platform,
      postType: b.post.postType,
      captionExcerpt: b.post.caption.slice(0, 140),
      engagement: b.latest?.engagement ?? null,
      reach: b.latest?.reach ?? null,
    })),
    timing: analytics.timing,
    formatPerformance: analytics.formatPerformance,
    sentimentSummary: analytics.sentimentSummary,
    competitors: params.competitors.slice(0, 5).map((c) => ({
      name: c.name,
      rating: c.rating,
      reviewCount: c.reviewCount,
      sentimentSummary: c.sentimentSummary,
    })),
    pastCampaignLearnings: params.pastCampaignPerformance.slice(0, 5).map((p) => ({
      campaignId: p.campaignId,
      overallStatus: p.kpiComparison.overallStatus,
      winningContentNotes: p.winningContentNotes,
      underperformingNotes: p.underperformingNotes,
      learningSummary: p.learningSummary,
    })),
  };

  try {
    const aiRes = await runAi<{
      executiveSummary: string;
      insights: Array<{
        insightType: string;
        title: string;
        measuredFacts: string[];
        aiPredictions: string[];
        reason: string;
        expectedOutcome: string;
        priority: string;
        recommendedAction: string;
        confidence?: string;
        relatedCampaignSuggestion?: {
          campaignType?: string;
          title?: string;
          objective?: string;
          platform?: string;
          contentFormat?: string;
          productOrService?: string;
        };
      }>;
    }>({
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      idToken: params.idToken,
      moduleId: 'social_intelligence',
      promptId: 'social_growth_intelligence',
      agentName: getPromptDefinition('social_growth_intelligence')?.agentName || 'Social Growth Intelligence Engine',
      systemPrompt:
        getPromptDefinition('social_growth_intelligence')?.systemInstructions ||
        'Synthesize measured facts and AI growth predictions from social analytics and return structured JSON.',
      taskType: 'business_intelligence',
      inputSummary: `Social Growth Intelligence across ${analytics.postsCount} posts & ${analytics.commentsCount} comments/reviews`,
      userPrompt: JSON.stringify(compactContext),
      validate: (raw: any) => {
        if (!raw || !Array.isArray(raw.insights)) {
          throw new Error('Social Growth Intelligence must return an insights array');
        }
        return raw;
      },
    });

    const validTypes = new Set([
      'best_post',
      'lowest_post',
      'best_timing',
      'format_winner',
      'food_category',
      'offer_response',
      'customer_objection',
      'competitor_opportunity',
      'campaign_learning',
    ]);

    const insights: Array<Omit<GrowthInsightRecord, 'id' | 'restaurantId' | 'ownerUid' | 'createdAt'>> =
      aiRes.response.insights.slice(0, 8).map((ins) => {
        const pri = ins.priority === 'P1' || ins.priority === 'P3' ? ins.priority : 'P2';
        const conf = ins.confidence === 'high' || ins.confidence === 'low' ? ins.confidence : 'medium';
        return {
          insightType: (validTypes.has(ins.insightType) ? ins.insightType : 'format_winner') as GrowthInsightRecord['insightType'],
          title: String(ins.title || 'Social Growth Opportunity').slice(0, 200),
          supportingData: {
            postsAnalyzed: analytics.postsCount,
            commentsAnalyzed: analytics.analyzedCount,
            topFormat: analytics.formatPerformance[0]?.format || null,
            topDayIst: analytics.timing.bestDays[0]?.day || null,
          },
          measuredFacts: Array.isArray(ins.measuredFacts)
            ? ins.measuredFacts.map((x) => String(x)).filter(Boolean).slice(0, 5)
            : [],
          aiPredictions: Array.isArray(ins.aiPredictions)
            ? ins.aiPredictions.map((x) => String(x)).filter(Boolean).slice(0, 4)
            : [],
          reason: String(ins.reason || '').slice(0, 600),
          expectedOutcome: String(ins.expectedOutcome || '').slice(0, 400),
          priority: pri,
          recommendedAction: String(ins.recommendedAction || '').slice(0, 500),
          relatedCampaignSuggestion: {
            campaignType: normalizeCampaignType(ins.relatedCampaignSuggestion?.campaignType),
            title: String(ins.relatedCampaignSuggestion?.title || ins.title || 'Targeted Social Campaign').slice(0, 180),
            objective: String(ins.relatedCampaignSuggestion?.objective || ins.recommendedAction || 'Increase qualified local engagement').slice(0, 300),
            platform: String(ins.relatedCampaignSuggestion?.platform || 'Instagram'),
            contentFormat: String(ins.relatedCampaignSuggestion?.contentFormat || analytics.formatPerformance[0]?.format || 'Reel'),
            productOrService: String(
              ins.relatedCampaignSuggestion?.productOrService ||
                analytics.sentimentSummary.mostAppreciatedProducts[0]?.product ||
                'Signature Menu Item'
            ),
          },
          confidence: conf,
          status: 'open',
        };
      });

    return {
      executiveSummary: String(aiRes.response.executiveSummary || 'Social Growth Intelligence updated from verified posts and customer sentiment.'),
      insights,
      provider: aiRes.provider,
      model: aiRes.model,
    };
  } catch {
    // Deterministic strictly fact-grounded insights when AI provider is offline
    const fallbackInsights: Array<Omit<GrowthInsightRecord, 'id' | 'restaurantId' | 'ownerUid' | 'createdAt'>> = [];

    if (analytics.bestPosts[0]) {
      const top = analytics.bestPosts[0];
      fallbackInsights.push({
        insightType: 'best_post',
        title: `Replicate top-performing ${top.post.platform} ${top.post.postType} format`,
        supportingData: {
          postId: top.post.id,
          platform: top.post.platform,
          postType: top.post.postType,
          engagement: top.latest?.engagement ?? null,
          reach: top.latest?.reach ?? null,
        },
        measuredFacts: [
          `Top ${top.post.platform} ${top.post.postType} recorded ${top.engagementScore} engagement${top.latest?.reach ? ` across ${top.latest.reach} reach` : ''}.`,
          `Published on ${top.istTime.dayOfWeek} around ${top.istTime.hour}:00 IST.`,
        ],
        aiPredictions: [
          'AI Prediction: Producing a follow-up in this proven visual format with bilingual Tamil-first copy is projected to outperform average feed posts.',
        ],
        reason: `This ${top.post.postType} delivered the strongest measured engagement in the synced history.`,
        expectedOutcome: 'Higher saves, shares, and local discovery clicks on similar dishes.',
        priority: 'P1',
        recommendedAction: `Schedule a fresh ${top.post.postType} spotlighting ${top.post.menuTags[0] || analytics.sentimentSummary.mostAppreciatedProducts[0]?.product || 'your signature dish'} in the top posting window.`,
        relatedCampaignSuggestion: {
          campaignType: 'Signature product promotion',
          title: `${top.post.menuTags[0] || 'Signature Dish'} ${top.post.postType} Spotlight`,
          objective: 'Scale proven high-engagement visual storytelling to drive local visits.',
          platform: top.post.platform === 'facebook' ? 'Facebook' : top.post.platform === 'google_business' ? 'Google Business' : 'Instagram',
          contentFormat: top.post.postType,
          productOrService: top.post.menuTags[0] || analytics.sentimentSummary.mostAppreciatedProducts[0]?.product || 'Signature Dish',
        },
        confidence: 'high',
        status: 'open',
      });
    }

    if (analytics.timing.bestDays[0] && analytics.timing.bestHours[0]) {
      const bestDay = analytics.timing.bestDays[0];
      const bestHr = analytics.timing.bestHours[0];
      fallbackInsights.push({
        insightType: 'best_timing',
        title: `Publish priority campaigns on ${bestDay.day} around ${bestHr.labelIst}`,
        supportingData: {
          bestDay,
          bestHour: bestHr,
          postsAnalyzed: analytics.postsCount,
        },
        measuredFacts: [
          `Historical ${bestDay.day} posts averaged ${bestDay.avgEngagement} engagement across ${bestDay.postsCount} post(s).`,
          `Posts near ${bestHr.labelIst} averaged ${bestHr.avgEngagement} engagement.`,
        ],
        aiPredictions: [
          'AI Prediction: Shifting slow-day promotions into this historical high-response IST window may lift first-hour engagement velocity.',
        ],
        reason: 'Derived directly from historical published timestamps in Asia/Kolkata.',
        expectedOutcome: 'Improved organic initial distribution without extra ad spend.',
        priority: 'P2',
        recommendedAction: `Queue weekly hero posts for ${bestDay.day} at ${bestHr.labelIst}.`,
        relatedCampaignSuggestion: {
          campaignType: 'Slow-day traffic booster',
          title: `${bestDay.day} Peak-Hour Local Discovery Push`,
          objective: 'Capture evening and weekend dining decisions at proven peak social times.',
          platform: 'Instagram',
          contentFormat: analytics.formatPerformance[0]?.format || 'Reel',
          productOrService: analytics.sentimentSummary.mostAppreciatedProducts[0]?.product || 'Evening Combos',
        },
        confidence: analytics.timing.hasSufficientData ? 'high' : 'low',
        status: 'open',
      });
    }

    if (analytics.sentimentSummary.topComplaints[0]) {
      const topComp = analytics.sentimentSummary.topComplaints[0];
      fallbackInsights.push({
        insightType: 'customer_objection',
        title: `Address recurring "${topComp.category}" feedback & rebuild guest trust`,
        supportingData: {
          complaintCategory: topComp.category,
          occurrences: topComp.count,
          negativePct: analytics.sentimentSummary.percentages.negativePct,
        },
        measuredFacts: [
          `"${topComp.category}" appeared in ${topComp.count} analyzed guest comment(s)/review(s).`,
          `Overall negative sentiment is ${analytics.sentimentSummary.percentages.negativePct}% across ${analytics.analyzedCount} analyzed items.`,
        ],
        aiPredictions: [
          'AI Prediction: Resolving the operational root cause first and then inviting satisfied diners to share fresh reviews can improve average sentiment.',
        ],
        reason: 'Repeated customer objections directly suppress repeat visits and social conversion.',
        expectedOutcome: 'Reduced negative comments and higher verified review velocity.',
        priority: 'P1',
        recommendedAction: `Fix the underlying "${topComp.category}" workflow internally, reply empathetically to all affected guests, and run an honest Review Generation campaign.`,
        relatedCampaignSuggestion: {
          campaignType: 'Review generation campaign',
          title: 'Guest Experience & Review Appreciation Drive',
          objective: 'Encourage delighted diners to share authentic Tamil & English reviews after service improvements.',
          platform: 'Google Business',
          contentFormat: 'Google Update',
          productOrService: 'Dine-in Hospitality & Signature Menu',
        },
        confidence: 'medium',
        status: 'open',
      });
    }

    if (analytics.sentimentSummary.customerRequestedItems[0]) {
      const req = analytics.sentimentSummary.customerRequestedItems[0];
      fallbackInsights.push({
        insightType: 'food_category',
        title: `Guest demand signal for "${req.item}"`,
        supportingData: { requestedItem: req.item, requestCount: req.count },
        measuredFacts: [`Customers explicitly requested "${req.item}" ${req.count} time(s) in comments/reviews.`],
        aiPredictions: [
          'AI Prediction: Testing this requested item as a weekend limited-run special could attract strong repeat customer engagement.',
        ],
        reason: 'Direct unsolicited customer menu requests represent high-intent demand.',
        expectedOutcome: 'Strong comment engagement and repeat footfall during weekend trial.',
        priority: 'P2',
        recommendedAction: `Evaluate kitchen feasibility for "${req.item}" and prepare a New Item Launch teaser campaign.`,
        relatedCampaignSuggestion: {
          campaignType: 'New item launch',
          title: `Guest-Requested "${req.item}" Weekend Launch`,
          objective: 'Convert direct customer suggestions into high-engagement launch footfall.',
          platform: 'Instagram',
          contentFormat: 'Reel',
          productOrService: req.item,
        },
        confidence: 'medium',
        status: 'open',
      });
    }

    return {
      executiveSummary: `Analyzed ${analytics.postsCount} synced posts and ${analytics.analyzedCount} comments/reviews to surface measured performance leaders, peak IST posting times, and customer sentiment actions.`,
      insights: fallbackInsights,
      provider: 'deterministic_fallback',
      model: 'social_growth_rules_v1',
    };
  }
}

/**
 * Convert a Social Growth Insight into a complete editable Campaign Planner Draft (all 14 fields).
 * NEVER auto-launches or auto-publishes.
 */
export async function generateCampaignDraftFromInsight(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  restaurantName: string;
  brandVoice: string;
  targetCustomers: string;
  insight: GrowthInsightRecord;
  menuNames: string[];
  bestDays: string[];
  bestTimeIst: string;
  pastCampaignLearnings: CampaignPerformanceRecord[];
  aiRunner?: typeof generateStructuredOutput;
}): Promise<Omit<CampaignInsightRecord, 'id' | 'campaignId' | 'contentItemId' | 'createdAt' | 'updatedAt'>> {
  const runAi = params.aiRunner || generateStructuredOutput;
  const sug = params.insight.relatedCampaignSuggestion;
  const fallbackDays = params.bestDays.length > 0 ? params.bestDays.slice(0, 3) : ['Friday', 'Saturday', 'Sunday'];
  const fallbackTime = params.bestTimeIst || '6:00 PM IST';

  try {
    const aiRes = await runAi<any>({
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      idToken: params.idToken,
      moduleId: 'social_intelligence',
      promptId: 'social_insight_to_campaign',
      agentName: getPromptDefinition('social_insight_to_campaign')?.agentName || 'Insight-to-Campaign Planner Agent',
      systemPrompt:
        getPromptDefinition('social_insight_to_campaign')?.systemInstructions ||
        'Convert a social growth insight into an editable Tamil-first and English campaign draft in structured JSON.',
      taskType: 'daily_random_campaign',
      inputSummary: `Create campaign planner draft from insight #${params.insight.id}`,
      userPrompt: JSON.stringify({
        restaurantName: params.restaurantName,
        brandVoice: params.brandVoice,
        defaultTargetCustomers: params.targetCustomers,
        allowedCampaignTypes: CAMPAIGN_TYPES,
        insight: {
          title: params.insight.title,
          insightType: params.insight.insightType,
          measuredFacts: params.insight.measuredFacts,
          reason: params.insight.reason,
          recommendedAction: params.insight.recommendedAction,
          relatedCampaignSuggestion: sug,
        },
        menuItems: params.menuNames.slice(0, 30),
        historicalTiming: { bestDays: fallbackDays, bestTimeIst: fallbackTime },
        pastCampaignLearnings: params.pastCampaignLearnings.slice(0, 5).map((p) => ({
          learningSummary: p.learningSummary,
          winningContentNotes: p.winningContentNotes,
          underperformingNotes: p.underperformingNotes,
        })),
      }),
      validate: (raw: any) => {
        if (!raw || typeof raw.title !== 'string' || typeof raw.tamilFirstCaption !== 'string') {
          throw new Error('Campaign draft must include title and tamilFirstCaption');
        }
        return raw;
      },
    });

    const r = aiRes.response;
    return {
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      sourceInsightId: params.insight.id,
      campaignType: normalizeCampaignType(r.campaignType || sug.campaignType),
      title: String(r.title || sug.title).slice(0, 200),
      objective: String(r.objective || sug.objective).slice(0, 500),
      targetAudience: String(r.targetAudience || params.targetCustomers || 'Local families & food lovers').slice(0, 300),
      productOrService: String(r.productOrService || sug.productOrService || params.menuNames[0] || 'Signature Dish').slice(0, 200),
      platform: String(r.platform || sug.platform || 'Instagram').slice(0, 60),
      durationDays: Math.max(1, Math.min(60, Number(r.durationDays) || 7)),
      contentFormat: String(r.contentFormat || sug.contentFormat || 'Reel').slice(0, 60),
      tamilFirstCaption: String(r.tamilFirstCaption || '').slice(0, 2000),
      englishCaption: String(r.englishCaption || '').slice(0, 2000),
      imageBrief: String(r.imageBrief || '').slice(0, 1200),
      cta: String(r.cta || 'Visit us today or order via Google Maps directions.').slice(0, 300),
      recommendedSchedule: {
        bestDays: Array.isArray(r.recommendedSchedule?.bestDays) && r.recommendedSchedule.bestDays.length > 0
          ? r.recommendedSchedule.bestDays.map((x: any) => String(x))
          : fallbackDays,
        bestTimeIst: String(r.recommendedSchedule?.bestTimeIst || fallbackTime),
        postingCadence: String(r.recommendedSchedule?.postingCadence || '3 posts over 7 days'),
        scheduledStartDate: null,
      },
      kpiTargets: {
        targetReach: Number.isFinite(Number(r.kpiTargets?.targetReach)) ? Math.round(Number(r.kpiTargets.targetReach)) : null,
        targetEngagementRatePct: Number.isFinite(Number(r.kpiTargets?.targetEngagementRatePct))
          ? Math.round(Number(r.kpiTargets.targetEngagementRatePct) * 10) / 10
          : null,
        targetComments: Number.isFinite(Number(r.kpiTargets?.targetComments)) ? Math.round(Number(r.kpiTargets.targetComments)) : null,
        targetPositiveSentimentPct: Number.isFinite(Number(r.kpiTargets?.targetPositiveSentimentPct))
          ? Math.round(Number(r.kpiTargets.targetPositiveSentimentPct))
          : 85,
      },
      budgetSuggestion: String(r.budgetSuggestion || 'Organic-first (optional ₹1,500 local radius boost after owner review)').slice(0, 300),
      approvalStatus: 'draft',
    };
  } catch {
    const prod = sug.productOrService || params.menuNames[0] || 'Signature Dish';
    return {
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      sourceInsightId: params.insight.id,
      campaignType: normalizeCampaignType(sug.campaignType),
      title: sug.title || `${prod} Growth Campaign`,
      objective: sug.objective || params.insight.recommendedAction,
      targetAudience: params.targetCustomers || 'Local families, commuters & regular diners',
      productOrService: prod,
      platform: sug.platform || 'Instagram',
      durationDays: 7,
      contentFormat: sug.contentFormat || 'Reel',
      tamilFirstCaption: `${params.restaurantName}-இன் சுவையான ${prod}! பாரம்பரிய சுவையும் புதிய தயாரிப்பும் ஒரே இடத்தில் — இன்று குடும்பத்துடன் வந்து சுவைத்து மகிழுங்கள்.`,
      englishCaption: `Experience freshly prepared ${prod} at ${params.restaurantName}. Crafted with authentic local flavours — visit us with family and friends this week!`,
      imageBrief: `Warm natural-light South Indian editorial food photography of ${prod} freshly plated at ${params.restaurantName}, brass/banana-leaf accents, crisp steam detail, zero text overlays.`,
      cta: 'Tap Directions on Google Maps or visit us this evening!',
      recommendedSchedule: {
        bestDays: fallbackDays,
        bestTimeIst: fallbackTime,
        postingCadence: '3 posts across peak IST engagement days',
        scheduledStartDate: null,
      },
      kpiTargets: {
        targetReach: 1500,
        targetEngagementRatePct: 5.5,
        targetComments: 15,
        targetPositiveSentimentPct: 85,
      },
      budgetSuggestion: 'Organic-first; optionally boost top-performing post with ₹1,000–₹2,000 within 5 km radius.',
      approvalStatus: 'draft',
    };
  }
}

/**
 * Post-Campaign Performance Feedback Loop:
 * Measures actual linked post metrics + post-campaign comment sentiment vs KPI targets,
 * identifies winners/losers, and returns a new Growth Intelligence learning insight.
 */
export async function evaluateCampaignPerformanceLoop(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  restaurantName: string;
  campaignInsight: CampaignInsightRecord;
  linkedPosts: SocialPostRecord[];
  latestMetricsByPostId: Map<number, { latest: SocialPostMetricSnapshot; previous: SocialPostMetricSnapshot | null }>;
  linkedComments: SocialCommentRecord[];
  sentimentsByTargetId: Map<number, SentimentAnalysisRecord>;
  aiRunner?: typeof generateStructuredOutput;
}): Promise<{
  performance: Omit<CampaignPerformanceRecord, 'id' | 'evaluatedAt'>;
  growthLearningInsight: Omit<GrowthInsightRecord, 'id' | 'restaurantId' | 'ownerUid' | 'createdAt'>;
}> {
  const { campaignInsight, linkedPosts, latestMetricsByPostId, linkedComments, sentimentsByTargetId } = params;
  const runAi = params.aiRunner || generateStructuredOutput;

  let reachSum = 0;
  let reachCount = 0;
  let impSum = 0;
  let impCount = 0;
  let engSum = 0;
  let engCount = 0;
  let shareSum = 0;
  let shareCount = 0;
  let saveSum = 0;
  let saveCount = 0;
  let rateSum = 0;
  let rateCount = 0;

  for (const post of linkedPosts) {
    const m = latestMetricsByPostId.get(post.id)?.latest;
    if (!m) continue;
    if (m.reach !== null) {
      reachSum += m.reach;
      reachCount += 1;
    }
    if (m.impressions !== null) {
      impSum += m.impressions;
      impCount += 1;
    }
    if (m.engagement !== null) {
      engSum += m.engagement;
      engCount += 1;
    }
    if (m.shares !== null) {
      shareSum += m.shares;
      shareCount += 1;
    }
    if (m.saves !== null) {
      saveSum += m.saves;
      saveCount += 1;
    }
    const rate = m.engagementRate ?? computeEngagementRate(m.engagement, m.reach);
    if (rate !== null) {
      rateSum += rate;
      rateCount += 1;
    }
  }

  const actualMetrics = {
    postsCount: linkedPosts.length,
    totalReach: reachCount > 0 ? reachSum : null,
    totalImpressions: impCount > 0 ? impSum : null,
    totalEngagement: engCount > 0 ? engSum : null,
    avgEngagementRatePct: rateCount > 0 ? Math.round((rateSum / rateCount) * 100) / 100 : null,
    totalComments: linkedComments.length,
    totalShares: shareCount > 0 ? shareSum : null,
    totalSaves: saveCount > 0 ? saveSum : null,
  };

  let pos = 0;
  let neg = 0;
  let neu = 0;
  let mix = 0;
  const themeCounts = new Map<string, number>();
  for (const c of linkedComments) {
    const s = sentimentsByTargetId.get(c.id);
    if (!s) continue;
    if (s.sentiment === 'Positive') pos += 1;
    else if (s.sentiment === 'Negative') neg += 1;
    else if (s.sentiment === 'Mixed') mix += 1;
    else neu += 1;
    for (const i of s.intents) {
      themeCounts.set(i, (themeCounts.get(i) || 0) + 1);
    }
  }
  const analyzedTotal = pos + neg + neu + mix;
  const pct = (n: number) => (analyzedTotal > 0 ? Math.round((n / analyzedTotal) * 1000) / 10 : null);
  const commentSentimentSummary = {
    totalComments: linkedComments.length,
    positivePct: pct(pos),
    negativePct: pct(neg),
    neutralPct: pct(neu),
    mixedPct: pct(mix),
    topThemes: Array.from(themeCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([k]) => k),
  };

  const target = campaignInsight.kpiTargets;
  const reachAchievementPct =
    actualMetrics.totalReach !== null && target.targetReach
      ? Math.round((actualMetrics.totalReach / target.targetReach) * 1000) / 10
      : null;
  const engagementRateDeltaPts =
    actualMetrics.avgEngagementRatePct !== null && target.targetEngagementRatePct !== null
      ? Math.round((actualMetrics.avgEngagementRatePct - target.targetEngagementRatePct) * 100) / 100
      : null;
  const commentsAchievementPct =
    target.targetComments && target.targetComments > 0
      ? Math.round((actualMetrics.totalComments / target.targetComments) * 1000) / 10
      : null;
  const sentimentAchievementPts =
    commentSentimentSummary.positivePct !== null && target.targetPositiveSentimentPct !== null
      ? Math.round((commentSentimentSummary.positivePct - target.targetPositiveSentimentPct) * 10) / 10
      : null;

  let overallStatus: CampaignPerformanceRecord['kpiComparison']['overallStatus'] = 'insufficient_data';
  if (linkedPosts.length > 0) {
    if (
      (reachAchievementPct !== null && reachAchievementPct >= 105) ||
      (engagementRateDeltaPts !== null && engagementRateDeltaPts >= 0.5)
    ) {
      overallStatus = 'exceeded';
    } else if (
      (reachAchievementPct !== null && reachAchievementPct < 75) ||
      (engagementRateDeltaPts !== null && engagementRateDeltaPts <= -1.0)
    ) {
      overallStatus = 'underperformed';
    } else {
      overallStatus = 'on_track';
    }
  }

  let learningSummary = `Campaign "${campaignInsight.title}" (${campaignInsight.contentFormat} on ${campaignInsight.platform}) evaluated across ${linkedPosts.length} published post(s) with status: ${overallStatus}.`;
  let winningContentNotes: string[] = [];
  let underperformingNotes: string[] = [];
  let nextRec = {
    title: `Apply learnings from "${campaignInsight.title}"`,
    reason: learningSummary,
    expectedOutcome: 'Improved engagement rate and sentiment alignment on the next campaign cycle.',
    priority: (overallStatus === 'underperformed' ? 'P1' : 'P2') as 'P1' | 'P2' | 'P3',
    recommendedAction:
      overallStatus === 'exceeded'
        ? `Scale ${campaignInsight.contentFormat} storytelling for adjacent menu items while rotating caption hooks to prevent fatigue.`
        : `Test a fresh visual format and stronger Tamil-first opening hook for ${campaignInsight.productOrService}.`,
  };

  try {
    const aiRes = await runAi<any>({
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      idToken: params.idToken,
      moduleId: 'social_intelligence',
      promptId: 'social_campaign_feedback_loop',
      agentName: getPromptDefinition('social_campaign_feedback_loop')?.agentName || 'Post-Campaign Performance Learning Agent',
      systemPrompt:
        getPromptDefinition('social_campaign_feedback_loop')?.systemInstructions ||
        'Evaluate post-campaign actuals against KPI targets and return structured JSON learnings.',
      taskType: 'business_intelligence',
      inputSummary: `Post-campaign feedback loop for "${campaignInsight.title}"`,
      userPrompt: JSON.stringify({
        restaurantName: params.restaurantName,
        campaign: {
          title: campaignInsight.title,
          campaignType: campaignInsight.campaignType,
          platform: campaignInsight.platform,
          contentFormat: campaignInsight.contentFormat,
          productOrService: campaignInsight.productOrService,
        },
        actualMetrics,
        targetMetrics: target,
        kpiComparison: { reachAchievementPct, engagementRateDeltaPts, commentsAchievementPct, sentimentAchievementPts, overallStatus },
        commentSentimentSummary,
      }),
      validate: (raw: any) => {
        if (!raw || typeof raw.learningSummary !== 'string') {
          throw new Error('Feedback loop must return learningSummary');
        }
        return raw;
      },
    });
    learningSummary = String(aiRes.response.learningSummary || learningSummary);
    if (Array.isArray(aiRes.response.winningContentNotes)) {
      winningContentNotes = aiRes.response.winningContentNotes.map((x: any) => String(x)).filter(Boolean);
    }
    if (Array.isArray(aiRes.response.underperformingNotes)) {
      underperformingNotes = aiRes.response.underperformingNotes.map((x: any) => String(x)).filter(Boolean);
    }
    if (aiRes.response.nextGrowthRecommendation) {
      const nr = aiRes.response.nextGrowthRecommendation;
      nextRec = {
        title: String(nr.title || nextRec.title),
        reason: String(nr.reason || nextRec.reason),
        expectedOutcome: String(nr.expectedOutcome || nextRec.expectedOutcome),
        priority: nr.priority === 'P1' || nr.priority === 'P3' ? nr.priority : 'P2',
        recommendedAction: String(nr.recommendedAction || nextRec.recommendedAction),
      };
    }
  } catch {
    if (overallStatus === 'exceeded' || overallStatus === 'on_track') {
      winningContentNotes.push(
        `${campaignInsight.contentFormat} on ${campaignInsight.platform} for ${campaignInsight.productOrService} achieved ${actualMetrics.totalReach ?? 'N/A'} reach and ${actualMetrics.avgEngagementRatePct ?? 'N/A'}% engagement rate.`
      );
    } else {
      underperformingNotes.push(
        `Campaign reached ${actualMetrics.totalReach ?? 'N/A'} vs target ${target.targetReach ?? 'N/A'} — adjust creative hook and posting time on next cycle.`
      );
    }
  }

  return {
    performance: {
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      campaignId: campaignInsight.campaignId,
      campaignInsightId: campaignInsight.id,
      linkedSocialPostIds: linkedPosts.map((p) => p.id),
      actualMetrics,
      targetMetrics: target,
      kpiComparison: {
        reachAchievementPct,
        engagementRateDeltaPts,
        commentsAchievementPct,
        sentimentAchievementPts,
        overallStatus,
      },
      commentSentimentSummary,
      winningContentNotes,
      underperformingNotes,
      learningSummary,
      fedBackToGrowth: true,
    },
    growthLearningInsight: {
      insightType: 'campaign_learning',
      title: nextRec.title,
      supportingData: {
        campaignInsightId: campaignInsight.id,
        campaignId: campaignInsight.campaignId,
        actualMetrics,
        kpiComparison: { reachAchievementPct, engagementRateDeltaPts, overallStatus },
      },
      measuredFacts: [
        `Evaluated campaign "${campaignInsight.title}" across ${linkedPosts.length} post(s): reach ${actualMetrics.totalReach ?? 'N/A'}, avg engagement rate ${actualMetrics.avgEngagementRatePct !== null ? `${actualMetrics.avgEngagementRatePct}%` : 'N/A'}, comments ${actualMetrics.totalComments}.`,
        ...(commentSentimentSummary.positivePct !== null
          ? [`Post-campaign comment sentiment: ${commentSentimentSummary.positivePct}% Positive, ${commentSentimentSummary.negativePct ?? 0}% Negative.`]
          : []),
      ],
      aiPredictions: [
        `AI Prediction: ${nextRec.expectedOutcome}`,
      ],
      reason: nextRec.reason,
      expectedOutcome: nextRec.expectedOutcome,
      priority: nextRec.priority,
      recommendedAction: nextRec.recommendedAction,
      relatedCampaignSuggestion: {
        campaignType: campaignInsight.campaignType,
        title: `Next Cycle: ${campaignInsight.productOrService} Refreshed Angle`,
        objective: nextRec.recommendedAction,
        platform: campaignInsight.platform,
        contentFormat: campaignInsight.contentFormat,
        productOrService: campaignInsight.productOrService,
      },
      confidence: linkedPosts.length > 0 ? 'high' : 'low',
      status: 'open',
    },
  };
}
