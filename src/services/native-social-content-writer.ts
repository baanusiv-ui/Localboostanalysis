/** Native draft generation. No publishing transport, credentials, or external job creation. */
import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import { executeAIRouterJson, shouldUseAIRouterForText } from './airouter-provider.ts';
import { OFFICIAL_VALAYAPATTY_IDENTITY, VALAYAPATTY_CANONICAL_URL } from './public-landing-service.ts';
import { socialIntelligenceRepo } from './social-intelligence-repository.ts';
import { DEFAULT_PBOS_OUTLET_ID } from '../lib/pbos-rbac.ts';
import { PBOS_FIRESTORE_COLLECTIONS as C, resolvePbosPersistenceAdapter, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';

export const SOCIAL_WRITER_MODEL = 'gemini-4-hydrogen';
export type SocialPublishPlatform = 'facebook' | 'instagram' | 'google_business';
type Language = 'ta' | 'en' | 'tanglish' | 'bilingual';
type Guidance = { hasObservedData: boolean; promptGuidanceSummary: string; bestIstWindows: string[]; winningHooks: string[]; topThemes: string[] };
type AiOverride = { models: { generateContent: (args: any) => Promise<{ text?: string }> } };

export async function generateSocialContentFields(params: {
  channel: string; kind?: string; language: Language; topic: string; aiClientOverride?: AiOverride;
}, insightsUsed: Guidance) {
  const useAIRouter = !params.aiClientOverride && shouldUseAIRouterForText();
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey && !params.aiClientOverride && !useAIRouter) {
    throw new Error('AIROUTER_API_KEY / GEMINI_API_KEY is not configured on the server.');
  }

  const candidateGeminiModels = Array.from(
    new Set(
      [
        String(process.env.GEMINI_MODEL || '').trim(),
        SOCIAL_WRITER_MODEL,
        String(process.env.GEMINI_DATA_ANALYST_FALLBACK_MODEL || 'gemini-3.1-flash-lite').trim(),
        'gemini-2.5-flash',
      ].filter(Boolean)
    )
  );

  const analyticsContextBlock = insightsUsed.hasObservedData
    ? `Observed Performance Insights (adapt tone, hooks, and CTAs from real past posts):
- ${insightsUsed.promptGuidanceSummary}
- Best IST Windows: ${insightsUsed.bestIstWindows.join(', ') || 'No measured window'}
- High-performing Hooks: ${insightsUsed.winningHooks.join(' | ') || 'N/A'}
- Top Menu/Content Themes: ${insightsUsed.topThemes.join(', ') || 'N/A'}`
    : `Analytics Baseline: No historical post metrics synced yet. Focus on clear local hooks for Salem–Trichy highway commuters and Valayapatty families.`;

  const prompt = `You are the Social Media Post Writer for ${OFFICIAL_VALAYAPATTY_IDENTITY.displayTitle} (பானகம் — காபியும் கதையும்).
Verified Identity (use accurately, NEVER invent facts):
- Address: ${OFFICIAL_VALAYAPATTY_IDENTITY.fullAddress}
- Phone & WhatsApp: ${OFFICIAL_VALAYAPATTY_IDENTITY.phone}
- Website: ${VALAYAPATTY_CANONICAL_URL}
- Hours: ${OFFICIAL_VALAYAPATTY_IDENTITY.openingHoursDisplay} daily
- Do not claim an opening date, price, offer or product availability unless independently verified for this campaign.

${analyticsContextBlock}

Assignment:
- Channel / Router: "${params.channel}"
- Kind: "${params.kind || 'social_post'}"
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
  let modelUsed = SOCIAL_WRITER_MODEL;

  if (params.aiClientOverride) {
    response = await params.aiClientOverride.models.generateContent({
      model: SOCIAL_WRITER_MODEL,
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
        : new Error('Unable to generate social content draft.');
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


  return { id, title: String(parsed.title || params.topic).slice(0, 180),
    hook: parsed.hook ? String(parsed.hook).slice(0, 320) : null,
    alternativeHooks: altHooks, captionOrBody: String(parsed.captionOrBody || '').slice(0, 2600),
    cta: parsed.cta ? String(parsed.cta).slice(0, 300) : null, hashtags,
    imagePrompt: parsed.imagePrompt ? String(parsed.imagePrompt).slice(0, 900) : null,
    videoScript: parsed.videoScript ? String(parsed.videoScript).slice(0, 1600) : null,
    analyticsAppliedSummary: insightsUsed.promptGuidanceSummary, generatedByModel: modelUsed,
    createdAt: nowIso, updatedAt: nowIso };
}

export async function buildNativeContentPerformanceInsights(params: { restaurantId?: number; ownerUid?: string }) {
  const restaurantId = Number(params.restaurantId || 1);
  const posts = params.ownerUid ? socialIntelligenceRepo.getTenantSnapshot(restaurantId, params.ownerUid).posts : [];
  const metrics = socialIntelligenceRepo.getLatestMetricsMap(restaurantId);
  const rows = posts.flatMap(post => {
    const m = metrics.get(post.id)?.latest;
    if (!m) return [];
    const reach = typeof m.reach === 'number' && Number.isFinite(m.reach) ? m.reach : null;
    const engagement = typeof m.engagement === 'number' && Number.isFinite(m.engagement) ? m.engagement : null;
    return reach === null && engagement === null ? [] : [{ post, reach, engagement }];
  });
  const total = (field: 'reach' | 'engagement') => rows.length && rows.every(row => row[field] !== null)
    ? rows.reduce((sum, row) => sum + (row[field] ?? 0), 0) : null;
  const reach = total('reach'), engagement = total('engagement');
  const measured = rows.filter(row => row.engagement !== null).sort((a,b) => (b.engagement ?? 0)-(a.engagement ?? 0));
  const winningHooks = [...new Set(measured.map(({post}) => String(post.caption || '').split('\n').find(line => line.trim())?.trim().slice(0,120) || '').filter(Boolean))].slice(0,3);
  const topThemes = [...new Set(measured.flatMap(({post}) => post.menuTags || []))].slice(0,5);
  return { hasObservedData: rows.length > 0, totalPostsAnalyzed: rows.length, totalObservedReach: reach,
    totalObservedEngagements: engagement, topLanguage: null, topPlatform: null, bestIstWindows: [] as string[],
    winningHooks, topThemes, promptGuidanceSummary: rows.length
      ? `Observed ${rows.length} directly synced post(s); reach: ${reach ?? 'unavailable (incomplete evidence)'}; engagements: ${engagement ?? 'unavailable (incomplete evidence)'}. No verified posting-window ranking.`
      : 'No directly synced post analytics available. Do not invent performance, prices or availability.' };
}

export async function generateNativeSocialPostWriterPackage(params: {
  outletId?: string; restaurantId?: number; ownerUid?: string; kind: string; channel: string;
  language: Language; topic: string; actorUid: string; adapter?: PbosPersistenceAdapter; idToken?: string; aiClientOverride?: AiOverride;
}) {
  const kinds = ['social_post','voice_qa','geo_faq','reply_draft','retention_offer_draft'] as const;
  const channels = ['instagram','facebook','google_business','whatsapp','website_faq'] as const;
  const kind = kinds.find(value => value === params.kind);
  const channel = channels.find(value => value === params.channel);
  if (!kind || !channel) throw new Error('Unsupported native content kind or channel.');
  const outletId = String(params.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase() || DEFAULT_PBOS_OUTLET_ID;
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const insightsUsed = await buildNativeContentPerformanceInsights(params);
  const fields = await generateSocialContentFields({ ...params, kind, channel }, insightsUsed);
  const item = { ...fields, outletId, kind, channel, language: params.language,
    targetPlatforms: (channel === 'facebook' || channel === 'instagram' || channel === 'google_business') ? [channel] : [] as SocialPublishPlatform[],
    approvalStatus: 'pending_human_approval' as const, requiresHumanApproval: true as const,
    approvedByUid: null, approvedAt: null, rejectionReason: null };
  await adapter.setDoc(C.growthContentQueue, item.id, item);
  return { item, insightsUsed };
}
