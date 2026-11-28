import { Type } from '@google/genai';
import {
  AiProviderError,
  generateMediaImage,
  generateRecommendations,
  generateStructuredOutput,
  type SunburstAspectRatio,
  type SunburstOutputFormat,
  type SunburstQuality,
} from './ai-provider.ts';

export async function generateCampaignCaptionAndPrompt(input: {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  restaurantName: string;
  brandVoice: string;
  cuisineCategories: string[];
  objective: string;
  menuItem: string;
  offerDetails: string;
  targetAudience: string;
  language: string;
  tone: string;
  platform: string;
}) {
  const systemPrompt = `You are the Paanagam Intelligence Content Strategy, Caption Generation, and Image Prompt Agent.
You create authentic restaurant marketing content that strictly matches the approved restaurant profile.
If language is "ta" (Tamil), write natural, warm, culturally fluent Tamil copy (with Tamil script) suitable for Chennai/Tamil Nadu diners.
If language is "bilingual", provide natural Tamil headline/lines followed by crisp English copy.
If language is "en", write crisp, compelling English copy.
IMPORTANT: You ONLY generate text copy and a detailed image-generation prompt. Never fabricate discounts or dishes not present in the brief.
Return a strict JSON object with keys: title, caption, hashtags (array of 5-8 strings), cta, imageConcept, imagePrompt.`;

  const userPrompt = `Restaurant: ${input.restaurantName}
Cuisines: ${input.cuisineCategories.join(', ')}
Brand Voice: ${input.brandVoice}
Campaign Objective: ${input.objective}
Featured Menu Item: ${input.menuItem}
Offer Details: ${input.offerDetails || 'None specified'}
Target Audience: ${input.targetAudience}
Language: ${input.language}
Tone: ${input.tone}
Platform: ${input.platform}

Return JSON with:
- title: short campaign post title (max 8 words)
- caption: ready-to-review social caption tailored for ${input.platform}
- hashtags: array of 5 to 8 relevant local & culinary hashtags
- cta: clear single-line call to action
- imageConcept: 2-sentence visual art direction concept
- imagePrompt: detailed photographic prompt for image generation (lighting, plating, surface, camera framing, zero text overlays)`;

  const res = await generateStructuredOutput<{
    title: string;
    caption: string;
    hashtags: string[];
    cta: string;
    imageConcept: string;
    imagePrompt: string;
  }>({
    restaurantId: input.restaurantId,
    ownerUid: input.ownerUid,
    idToken: input.idToken,
    moduleId: 'content_studio',
    agentName: 'Caption & Image Prompt Agent',
    promptId: 'content_caption',
    systemPrompt,
    userPrompt,
    inputSummary: `${input.platform} (${input.language}): ${input.objective} - ${input.menuItem}`,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        caption: { type: Type.STRING },
        hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
        cta: { type: Type.STRING },
        imageConcept: { type: Type.STRING },
        imagePrompt: { type: Type.STRING },
      },
      required: ['title', 'caption', 'hashtags', 'cta', 'imageConcept', 'imagePrompt'],
    },
    validate: (parsed) => {
      const title = String(parsed?.title || '').trim();
      const caption = String(parsed?.caption || '').trim();
      if (!title || !caption) {
        throw new AiProviderError({
          message: 'Caption agent returned incomplete JSON payload.',
          code: 'INVALID_RESPONSE',
        });
      }
      return {
        title: title.slice(0, 140),
        caption: caption.slice(0, 2200),
        hashtags: Array.isArray(parsed?.hashtags)
          ? parsed.hashtags.slice(0, 12).map((h: any) => String(h))
          : [],
        cta: String(parsed?.cta || '').slice(0, 300),
        imageConcept: String(parsed?.imageConcept || '').slice(0, 600),
        imagePrompt: String(parsed?.imagePrompt || '').slice(0, 1200),
      };
    },
  });

  return res.response;
}

export async function generateImageFromPrompt(input: {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  prompt: string;
  negativePrompt?: string;
  provider?: 'openrouter' | 'gemini';
  model?: string;
  quality?: SunburstQuality;
  aspectRatio?: SunburstAspectRatio;
  outputFormat?: SunburstOutputFormat;
  referenceImages?: string[];
}) {
  const res = await generateMediaImage({
    restaurantId: input.restaurantId,
    ownerUid: input.ownerUid,
    idToken: input.idToken,
    prompt: input.prompt,
    negativePrompt: input.negativePrompt,
    provider: input.provider,
    model: input.model,
    quality: input.quality,
    aspectRatio: input.aspectRatio,
    outputFormat: input.outputFormat,
    referenceImages: input.referenceImages,
  });
  return {
    dataUrl: res.dataUrl,
    model: res.model,
    provider: res.provider,
    quality: res.quality,
    aspectRatio: res.aspectRatio,
    outputFormat: res.outputFormat,
    estimatedCostUsd: res.estimatedCostUsd,
    referenceImageCount: res.referenceImageCount,
    fallbackTriggered: res.fallbackTriggered,
  };
}

export async function generateVideoBriefAndScript(input: {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  restaurantName: string;
  topic: string;
  voiceoverLanguage: string;
  platform: string;
}) {
  const res = await generateStructuredOutput<{
    script: string;
    voiceoverLanguage: string;
    scenes: Array<{
      sceneNumber: number;
      visual: string;
      overlayText: string;
      durationSec: number;
    }>;
  }>({
    restaurantId: input.restaurantId,
    ownerUid: input.ownerUid,
    idToken: input.idToken,
    moduleId: 'content_studio',
    agentName: 'Video Generation Agent',
    promptId: 'content_video_brief',
    systemPrompt:
      'Create a concise 15-second short-form restaurant video plan. Return strict JSON: { script, voiceoverLanguage, scenes: [{ sceneNumber, visual, overlayText, durationSec }] }.',
    userPrompt: `Create a 15-second short-form restaurant video plan for ${input.restaurantName}.
Topic: ${input.topic}
Voiceover Language: ${input.voiceoverLanguage}
Platform: ${input.platform}
Include a concise voiceover script and 4 structured scenes with visual direction, verified on-screen text overlays (only factual restaurant details), and duration in seconds.`,
    inputSummary: `${input.platform} (${input.voiceoverLanguage}): ${input.topic}`,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        script: { type: Type.STRING },
        voiceoverLanguage: { type: Type.STRING },
        scenes: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              sceneNumber: { type: Type.INTEGER },
              visual: { type: Type.STRING },
              overlayText: { type: Type.STRING },
              durationSec: { type: Type.INTEGER },
            },
            required: ['sceneNumber', 'visual', 'overlayText', 'durationSec'],
          },
        },
      },
      required: ['script', 'voiceoverLanguage', 'scenes'],
    },
    validate: (parsed) => {
      const script = String(parsed?.script || '').trim();
      const scenes = Array.isArray(parsed?.scenes) ? parsed.scenes : [];
      if (!script || scenes.length === 0) {
        throw new AiProviderError({
          message: 'Video script agent returned incomplete scenes or script.',
          code: 'INVALID_RESPONSE',
        });
      }
      return {
        script: script.slice(0, 2500),
        voiceoverLanguage: String(parsed?.voiceoverLanguage || input.voiceoverLanguage),
        scenes: scenes.slice(0, 8).map((s: any, idx: number) => ({
          sceneNumber: Number(s?.sceneNumber) || idx + 1,
          visual: String(s?.visual || '').slice(0, 500),
          overlayText: String(s?.overlayText || '').slice(0, 200),
          durationSec: Math.max(1, Number(s?.durationSec) || 4),
        })),
      };
    },
  });

  return res.response;
}

export async function generateReviewReplyDraft(input: {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  restaurantName: string;
  brandVoice: string;
  authorName: string;
  rating: number;
  comment: string;
  language?: string;
}) {
  const res = await generateStructuredOutput<{
    replyDraft: string;
    sentiment: 'positive' | 'neutral' | 'negative';
    topics: string[];
    complaintFlag: boolean;
  }>({
    restaurantId: input.restaurantId,
    ownerUid: input.ownerUid,
    idToken: input.idToken,
    moduleId: 'reviews_intelligence',
    agentName: 'Review Response Drafting Agent',
    promptId: 'reviews_reply_draft',
    systemPrompt: `You draft authentic, courteous restaurant owner replies for owner approval.
Never invent dishes, staff names, or compensation offers. Never claim a complaint was resolved without evidence.
Return strict JSON: { replyDraft: string, sentiment: "positive"|"neutral"|"negative", topics: string[], complaintFlag: boolean }.`,
    userPrompt: `Draft a courteous, personalized restaurant owner reply for ${input.restaurantName}.
Brand Voice: ${input.brandVoice}
Reviewer: ${input.authorName}
Rating: ${input.rating}/5
Review: "${input.comment}"
Preferred Language: ${input.language || 'English'}
Keep it under 70 words. Address specific points raised. Do not make unverified compensation promises.`,
    inputSummary: `Review from ${input.authorName} (${input.rating}★)`,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        replyDraft: { type: Type.STRING },
        sentiment: { type: Type.STRING },
        topics: { type: Type.ARRAY, items: { type: Type.STRING } },
        complaintFlag: { type: Type.BOOLEAN },
      },
      required: ['replyDraft', 'sentiment', 'topics', 'complaintFlag'],
    },
    validate: (parsed) => {
      const replyDraft = String(parsed?.replyDraft || '').trim();
      if (!replyDraft) {
        throw new AiProviderError({
          message: 'Review reply agent returned an empty draft.',
          code: 'INVALID_RESPONSE',
        });
      }
      const sentimentRaw = String(parsed?.sentiment || '').toLowerCase();
      const sentiment: 'positive' | 'neutral' | 'negative' =
        sentimentRaw === 'positive' || sentimentRaw === 'negative' || sentimentRaw === 'neutral'
          ? sentimentRaw
          : input.rating >= 4
            ? 'positive'
            : input.rating <= 2
              ? 'negative'
              : 'neutral';
      return {
        replyDraft: replyDraft.slice(0, 1200),
        sentiment,
        topics: Array.isArray(parsed?.topics) ? parsed.topics.slice(0, 8).map(String) : [],
        complaintFlag: Boolean(parsed?.complaintFlag ?? input.rating <= 2),
      };
    },
  });

  return res.response;
}

export async function generateLocalSeoKeywords(input: {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  restaurantName: string;
  cuisines: string[];
  serviceArea: string;
  focusTopic: string;
}) {
  const res = await generateStructuredOutput<
    Array<{
      term: string;
      tamilTerm: string;
      groupName: string;
      intent: string;
      language: string;
      opportunityScore: number;
      recommendation: string;
    }>
  >({
    restaurantId: input.restaurantId,
    ownerUid: input.ownerUid,
    idToken: input.idToken,
    moduleId: 'visibility_seo',
    agentName: 'Local SEO Agent',
    promptId: 'local_seo_keywords',
    systemPrompt:
      'Generate 5 high-intent local SEO keywords (include Tamil script translations where natural). Return strict JSON array (or { keywords: [...] }) where each item has: term, tamilTerm, groupName, intent, language, opportunityScore (integer 1-100), recommendation.',
    userPrompt: `Generate 5 high-intent local SEO keywords (include Tamil script translations where natural) for restaurant "${input.restaurantName}".
Cuisines: ${input.cuisines.join(', ')}
Service Area: ${input.serviceArea}
Focus Topic: ${input.focusTopic}`,
    inputSummary: `${input.serviceArea}: ${input.focusTopic}`,
    responseSchema: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          term: { type: Type.STRING },
          tamilTerm: { type: Type.STRING },
          groupName: { type: Type.STRING },
          intent: { type: Type.STRING },
          language: { type: Type.STRING },
          opportunityScore: { type: Type.INTEGER },
          recommendation: { type: Type.STRING },
        },
        required: [
          'term',
          'tamilTerm',
          'groupName',
          'intent',
          'language',
          'opportunityScore',
          'recommendation',
        ],
      },
    },
    validate: (parsed) => {
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.keywords)
          ? parsed.keywords
          : [];
      if (list.length === 0) {
        throw new AiProviderError({
          message: 'Local SEO agent returned an empty keyword list.',
          code: 'INVALID_RESPONSE',
        });
      }
      return list.slice(0, 10).map((k: any) => ({
        term: String(k?.term || '').slice(0, 140),
        tamilTerm: String(k?.tamilTerm || '').slice(0, 140),
        groupName: String(k?.groupName || input.focusTopic || 'Local Search').slice(0, 100),
        intent: String(k?.intent || 'local_discovery').slice(0, 60),
        language: String(k?.language || 'bilingual').slice(0, 40),
        opportunityScore: Math.min(100, Math.max(1, Number(k?.opportunityScore) || 75)),
        recommendation: String(k?.recommendation || '').slice(0, 400),
      }));
    },
  });

  return res.response;
}

export async function generateGrowthRecommendations(input: {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  restaurantName: string;
  contextSummary: string;
}) {
  const res = await generateRecommendations<
    Array<{
      category: string;
      opportunity: string;
      evidence: string;
      expectedBenefit: string;
      confidence: string;
      recommendedAction: string;
      requiredOwnerAction: string;
    }>
  >({
    restaurantId: input.restaurantId,
    ownerUid: input.ownerUid,
    idToken: input.idToken,
    moduleId: 'growth_intelligence',
    agentName: 'Growth Intelligence Agent',
    promptId: 'growth_intelligence_recommendations',
    systemPrompt:
      'Analyze verified restaurant state and produce 3 concrete, evidence-backed growth recommendations. Cite exact snapshot evidence and specify requiredOwnerAction. Return a strict JSON array or { recommendations: [...] }.',
    userPrompt: `Analyze this restaurant's verified data and produce 3 concrete, evidence-backed growth recommendations.
Restaurant: ${input.restaurantName}
Verified State Snapshot:
${input.contextSummary}

Every recommendation must clearly cite the supporting evidence from the snapshot and specify the required owner action (recommendations NEVER auto-execute external changes).`,
    inputSummary: `Snapshot analysis for ${input.restaurantName}`,
    responseSchema: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING },
          opportunity: { type: Type.STRING },
          evidence: { type: Type.STRING },
          expectedBenefit: { type: Type.STRING },
          confidence: { type: Type.STRING },
          recommendedAction: { type: Type.STRING },
          requiredOwnerAction: { type: Type.STRING },
        },
        required: [
          'category',
          'opportunity',
          'evidence',
          'expectedBenefit',
          'confidence',
          'recommendedAction',
          'requiredOwnerAction',
        ],
      },
    },
    validate: (parsed) => {
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.recommendations)
          ? parsed.recommendations
          : [];
      if (list.length === 0) {
        throw new AiProviderError({
          message: 'Growth recommendations agent returned an empty array.',
          code: 'INVALID_RESPONSE',
        });
      }
      return list.slice(0, 6).map((r: any) => ({
        category: String(r?.category || 'Growth Opportunity').slice(0, 120),
        opportunity: String(r?.opportunity || '').slice(0, 500),
        evidence: String(r?.evidence || '').slice(0, 900),
        expectedBenefit: String(r?.expectedBenefit || '').slice(0, 900),
        confidence: String(r?.confidence || 'high').slice(0, 40),
        recommendedAction: String(r?.recommendedAction || '').slice(0, 900),
        requiredOwnerAction: String(r?.requiredOwnerAction || 'Owner review required').slice(0, 900),
      }));
    },
  });

  return res.response;
}
