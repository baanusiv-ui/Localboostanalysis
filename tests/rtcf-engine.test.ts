import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AiProviderError,
  OPENROUTER_RTCF_IMAGE_MODEL,
  OPENROUTER_RTCF_TEXT_MODEL,
  OPENROUTER_SUNBURST_MODEL_ID,
  __setAiProviderAdaptersForTest,
  __setOpenRouterImageTransportForTest,
  assertOpenRouterRtcfModelAllowed,
  formatRtcfPrompt,
  generateRtcfImage,
  generateRtcfStructuredOutput,
  resetAiProviderAdaptersForTest,
  validateRtcfPromptEnvelope,
} from '../src/services/ai-provider.ts';
import {
  clearLocalStudioDbForTest,
  readStudioCollection,
  readStudioDoc,
} from '../src/services/content-studio-intelligence.ts';
import {
  assembleRtcfWorkspace,
  auditRtcfAntiRepetition,
  buildSharedRtcfContext,
  editRtcfDraft,
  getRtcfSettings,
  regenerateRtcfCaption,
  regenerateRtcfImage,
  runRtcfGoogleSeoDailyWorkflow,
  runRtcfMetaContentEngine,
  transitionRtcfDraftDecision,
  updateRtcfSettings,
  type RtcfHistoryRecord,
} from '../src/services/rtcf-content-engine.ts';
import type {
  CampaignPerformanceRecord,
  CustomerFeedbackRecord,
  KeywordItem,
  MenuItem,
  Restaurant,
  ReviewItem,
} from '../src/lib/api.ts';

const TEST_RESTAURANT: Restaurant = {
  id: 7701,
  name: 'Paanagam Kitchen',
  brandIdentity: 'Authentic Tamil Nadu heritage cuisine served fresh on banana leaf',
  cuisine: 'South Indian Heritage',
  serviceArea: 'Coimbatore, Tamil Nadu',
  primaryLanguage: 'Tamil',
  secondaryLanguage: 'English',
  brandTone: 'Warm, traditional, family-first',
  operatingHours: '7:00 AM – 10:30 PM',
  phone: '+91 422 555 0101',
  address: 'RS Puram, Coimbatore',
} as unknown as Restaurant;

const TEST_MENU: MenuItem[] = [
  {
    id: 101,
    restaurantId: 7701,
    name: 'Madurai Kari Dosa',
    tamilName: 'மதுரை கறி தோசை',
    category: 'Tiffin Specials',
    price: '₹195',
    description: 'Slow-cooked mutton masala layered over crisp dosa.',
    isSignature: true,
    isAvailable: true,
  } as MenuItem,
  {
    id: 102,
    restaurantId: 7701,
    name: 'Kumbakonam Degree Filter Coffee',
    tamilName: 'கும்பகோணம் டிகிரி ஃபில்டர் காபி',
    category: 'Beverages',
    price: '₹65',
    description: 'Freshly brewed brass davara tumbler filter coffee.',
    isSignature: true,
    isAvailable: true,
  } as MenuItem,
  {
    id: 103,
    restaurantId: 7701,
    name: 'Kongu Nattu Kozhi Biryani',
    tamilName: 'கொங்கு நாட்டுக்கோழி பிரியாணி',
    category: 'Biryani',
    price: '₹280',
    description: 'Seeraga samba biryani cooked with freshly ground Kongu spices.',
    isSignature: true,
    isAvailable: true,
  } as MenuItem,
  {
    id: 104,
    restaurantId: 7701,
    name: 'Elaneer Payasam',
    tamilName: 'இளநீர் பாயசம்',
    category: 'Desserts',
    price: '₹120',
    description: 'Chilled tender coconut kheer.',
    isSignature: false,
    isAvailable: true,
  } as MenuItem,
  {
    id: 105,
    restaurantId: 7701,
    name: 'Seasonal Mango Pachadi (Sold Out)',
    tamilName: 'மாங்காய் பச்சடி',
    category: 'Seasonal',
    price: '₹95',
    description: 'Currently unavailable dish.',
    isSignature: false,
    isAvailable: false,
  } as MenuItem,
];

const TEST_KEYWORDS: KeywordItem[] = [
  {
    id: 1,
    restaurantId: 7701,
    term: 'authentic south indian restaurant coimbatore',
    tamilTerm: 'கோவை பாரம்பரிய தென்னிந்திய உணவகம்',
    intent: 'local_discovery',
    opportunityScore: 92,
  } as KeywordItem,
  {
    id: 2,
    restaurantId: 7701,
    term: 'best filter coffee rs puram',
    tamilTerm: 'ஆர்.எஸ். புரம் ஃபில்டர் காபி',
    intent: 'menu_search',
    opportunityScore: 86,
  } as KeywordItem,
];

const TEST_REVIEWS: ReviewItem[] = [
  {
    id: 1,
    restaurantId: 7701,
    authorName: 'Karthik M.',
    rating: 5,
    comment: 'Madurai Kari Dosa and Degree Filter Coffee were outstanding!',
    sentiment: 'positive',
    replyStatus: 'replied',
    createdAt: new Date().toISOString(),
  } as unknown as ReviewItem,
];

const TEST_FEEDBACKS: CustomerFeedbackRecord[] = [
  {
    id: 1,
    restaurantId: 7701,
    customerId: null,
    guestName: 'Meenakshi',
    rating: 5,
    category: 'food',
    comment: 'Loved the authentic aroma of Kongu Nattu Kozhi Biryani.',
    source: 'qr_form',
    resolutionStatus: 'resolved',
    linkedReviewId: null,
    createdAt: new Date().toISOString(),
  },
];

const TEST_SEGMENTS = [
  { name: 'Weekend Family Diners', description: 'Families visiting RS Puram on weekends', count: 420 },
  { name: 'Morning Coffee Regulars', description: 'Daily filter coffee & tiffin guests', count: 290 },
];

const TEST_PERFORMANCE: CampaignPerformanceRecord[] = [
  {
    id: 1,
    restaurantId: 7701,
    dailyCampaignId: null,
    campaignId: 500,
    contentItemId: null,
    menuItemId: 101,
    menuItemName: 'Madurai Kari Dosa',
    marketingAngle: 'Evening Heritage Tiffin',
    channel: 'Instagram',
    targetSegment: 'Weekend Family Diners',
    metricsAvailable: true,
    reach: 4200,
    impressions: 5100,
    engagement: 380,
    shares: 45,
    saves: 92,
    clicks: 110,
    conversions: 28,
    engagementRatePct: 9.0,
    outcomeLabel: 'strong',
    recordedAt: new Date().toISOString(),
  } as unknown as CampaignPerformanceRecord,
];

const FAKE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function setupEnvForRtcf() {
  process.env.OPENROUTER_API_KEY = 'sk-or-v1-rtcftestkey0123456789abcdef123456';
  process.env.OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
  process.env.RTCF_CAPTION_MODEL = 'openai/gpt-6.2-sol';
  process.env.RTCF_IMAGE_MODEL = 'openai/gpt-image-2.6-flare';
  process.env.RTCF_IMAGE_PREMIUM_MODEL = 'openai/gpt-image-2.6-sunburst';
  process.env.RTCF_IMAGE_ASPECT_RATIO = '4:5';
  process.env.RTCF_IMAGE_QUALITY = 'high';
  process.env.RTCF_IMAGE_OUTPUT_FORMAT = 'png';
  process.env.RTCF_MENU_REPEAT_DAYS = '14';
  process.env.RTCF_CONTENT_HISTORY_DAYS = '30';
  process.env.RTCF_SIMILARITY_THRESHOLD = '0.70';
}

test('1-4. RTCF envelope validation, OpenRouter GPT-6.2-Sol caption, GPT Image 2.6 Flare/Sunburst, and strict non-substitution', async () => {
  setupEnvForRtcf();
  clearLocalStudioDbForTest();
  resetAiProviderAdaptersForTest();

  // 1. Validate RTCF envelope enforcement (missing section must reject)
  assert.throws(
    () => validateRtcfPromptEnvelope({ role: 'R', task: 'T', context: '', format: 'F' }),
    /CONTEXT/i
  );
  const formatted = formatRtcfPrompt({
    role: 'Specialist Local SEO Copywriter',
    task: 'Write a Tamil-first GBP post',
    context: 'Paanagam Kitchen verified menu',
    format: 'Strict JSON only',
  });
  assert.match(formatted.systemPrompt, /ROLE:/);
  assert.match(formatted.userPrompt, /TASK:/);
  assert.match(formatted.userPrompt, /CONTEXT:/);
  assert.match(formatted.userPrompt, /FORMAT:/);

  // 2. Strict non-substitution guard blocks Gemini, FLUX, Nano Banana
  assert.throws(() => assertOpenRouterRtcfModelAllowed('google/gemini-2.5-flash', 'text'), /blocks substituting/i);
  assert.throws(() => assertOpenRouterRtcfModelAllowed('black-forest-labs/flux-pro', 'image'), /blocks substituting/i);
  assert.throws(() => assertOpenRouterRtcfModelAllowed('poyo/nano-banana', 'image'), /blocks substituting/i);
  assert.equal(assertOpenRouterRtcfModelAllowed('openai/gpt-6.2-sol', 'text'), 'openai/gpt-6.2-sol');
  assert.equal(assertOpenRouterRtcfModelAllowed('openai/gpt-image-2.6-flare', 'image'), 'openai/gpt-image-2.6-flare');
  assert.equal(assertOpenRouterRtcfModelAllowed('openai/gpt-image-2.6-sunburst', 'image'), 'openai/gpt-image-2.6-sunburst');

  // 3. GPT caption generation through OpenRouter & strict failure without Gemini fallback
  let geminiCalled = false;
  let capturedModel = '';
  __setAiProviderAdaptersForTest({
    openrouter: {
      provider: 'openrouter',
      defaultModel: 'openai/gpt-6.2-sol',
      isConfigured: () => true,
      execute: async (req) => {
        capturedModel = req.model;
        return {
          text: JSON.stringify({ headline: 'Test Sol Headline', ok: true }),
          model: req.model,
          inputTokens: 120,
          outputTokens: 45,
          totalTokens: 165,
        };
      },
    },
    gemini: {
      provider: 'gemini',
      defaultModel: 'gemini-2.5-flash',
      isConfigured: () => true,
      execute: async () => {
        geminiCalled = true;
        return { text: '{"shouldNever":"run"}', model: 'gemini', inputTokens: 1, outputTokens: 1, totalTokens: 2 };
      },
    },
  });

  const textRes = await generateRtcfStructuredOutput<{ headline: string; ok: boolean }>({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: 'owner-1',
    idToken: 'test-token',
    moduleId: 'content_studio',
    agentName: 'RTCF Test Agent',
    promptId: 'rtcf_gbp_seo_caption',
    promptVersion: 'v1.0.0',
    model: OPENROUTER_RTCF_TEXT_MODEL,
    rtcf: {
      role: 'Specialist Copywriter',
      task: 'Produce test JSON',
      context: 'Paanagam Kitchen Coimbatore',
      format: 'Return JSON { headline, ok }',
    },
    validate: (raw: any) => ({ headline: String(raw.headline), ok: Boolean(raw.ok) }),
  });

  assert.equal(capturedModel, 'openai/gpt-6.2-sol');
  assert.equal(textRes.provider, 'openrouter');
  assert.equal(textRes.response.ok, true);
  assert.equal(geminiCalled, false);

  // Verify OpenRouter failure NEVER silently falls back to Gemini
  __setAiProviderAdaptersForTest({
    openrouter: {
      provider: 'openrouter',
      defaultModel: 'openai/gpt-6.2-sol',
      isConfigured: () => true,
      execute: async () => {
        throw new AiProviderError({
          message: 'OpenRouter model openai/gpt-6.2-sol temporarily unavailable',
          code: 'MODEL_UNAVAILABLE',
          provider: 'openrouter',
          statusCode: 503,
        });
      },
    },
    gemini: {
      provider: 'gemini',
      defaultModel: 'gemini-2.5-flash',
      isConfigured: () => true,
      execute: async () => {
        geminiCalled = true;
        return { text: '{"headline":"hacked","ok":true}', model: 'gemini', inputTokens: 1, outputTokens: 1, totalTokens: 2 };
      },
    },
  });

  await assert.rejects(
    () =>
      generateRtcfStructuredOutput({
        restaurantId: TEST_RESTAURANT.id,
        ownerUid: 'owner-1',
        idToken: 'test-token',
        moduleId: 'content_studio',
        agentName: 'RTCF Test Agent',
        promptId: 'rtcf_gbp_seo_caption',
        promptVersion: 'v1.0.0',
        model: OPENROUTER_RTCF_TEXT_MODEL,
        rtcf: {
          role: 'Specialist Copywriter',
          task: 'Produce test JSON',
          context: 'Paanagam Kitchen',
          format: 'Return JSON',
        },
        validate: (raw: any) => raw,
      }),
    /temporarily unavailable/i
  );
  assert.equal(geminiCalled, false, 'Gemini must NEVER be silently substituted for failed OpenRouter RTCF model');

  // 4. GPT Image 2.6 Flare (4:5 PNG high) & optional Premium Sunburst via POST /api/v1/images
  const imageCalls: Array<{ endpoint: string; model: string; ratio: string; quality: string; format: string }> = [];
  __setOpenRouterImageTransportForTest(async (req) => {
    imageCalls.push({
      endpoint: req.endpoint,
      model: String(req.payload.model || req.model),
      ratio: String(req.payload.aspect_ratio || req.aspectRatio),
      quality: String(req.payload.quality || req.quality),
      format: String(req.payload.output_format || req.outputFormat),
    });
    return {
      dataUrl: FAKE_PNG_DATA_URL,
      mimeType: 'image/png',
      provider: 'openrouter',
      model: String(req.payload.model || req.model),
      estimatedCostUsd: 0.04,
      actualCostUsd: 0.04,
      tokensUsed: 0,
      metadata: {
        endpoint: req.endpoint,
        aspectRatio: (req.aspectRatio || '4:5') as any,
        quality: (req.quality || 'high') as any,
        outputFormat: (req.outputFormat || 'png') as any,
        referenceImageCount: req.referenceImages?.length || 0,
      },
    };
  });

  const flareImg = await generateRtcfImage({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: 'owner-1',
    idToken: 'test-token',
    prompt: 'Authentic Madurai Kari Dosa on banana leaf',
    model: OPENROUTER_RTCF_IMAGE_MODEL,
    aspectRatio: '4:5',
    quality: 'high',
    outputFormat: 'png',
  });
  assert.equal(flareImg.model, 'openai/gpt-image-2.6-flare');
  assert.equal(flareImg.aspectRatio, '4:5');
  assert.equal(flareImg.quality, 'high');
  assert.equal(flareImg.outputFormat, 'png');
  assert.match(imageCalls[0].endpoint, /\/api\/v1\/images$/);

  const sunburstImg = await generateRtcfImage({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: 'owner-1',
    idToken: 'test-token',
    prompt: 'Editorial festival spread at Paanagam Kitchen',
    usePremiumSunburst: true,
    aspectRatio: '4:5',
    quality: 'high',
    outputFormat: 'png',
  });
  assert.equal(sunburstImg.model, OPENROUTER_SUNBURST_MODEL_ID);
  assert.equal(imageCalls[1].model, 'openai/gpt-image-2.6-sunburst');

  resetAiProviderAdaptersForTest();
});

test('5, 7, 8, 9, 10, 11, 12. Google GBP SEO 9-step workflow, Shared Context, 14d rotation, 30d similarity auto-regen, Campaign handoff, Reference image edit, Approval & Usage tracking', async () => {
  setupEnvForRtcf();
  clearLocalStudioDbForTest();
  resetAiProviderAdaptersForTest();

  // Verify Shared RTCF Context Builder includes all verified domains
  const sharedCtx = buildSharedRtcfContext({
    restaurant: TEST_RESTAURANT,
    selectedMenu: [TEST_MENU[0], TEST_MENU[1]],
    keywords: TEST_KEYWORDS,
    reviews: TEST_REVIEWS,
    customerFeedbacks: TEST_FEEDBACKS,
    customerSegments: TEST_SEGMENTS,
    performanceRecords: TEST_PERFORMANCE,
  });
  assert.match(sharedCtx.combinedContextText, /Paanagam Kitchen/);
  assert.match(sharedCtx.combinedContextText, /Madurai Kari Dosa/);
  assert.match(sharedCtx.combinedContextText, /Weekend Family Diners/);
  assert.match(sharedCtx.combinedContextText, /Evening Heritage Tiffin/);
  assert.match(sharedCtx.combinedContextText, /authentic south indian restaurant coimbatore/i);

  let textCallIndex = 0;
  let imageCallCount = 0;
  const capturedImageRefs: string[][] = [];

  __setAiProviderAdaptersForTest({
    openrouter: {
      provider: 'openrouter',
      defaultModel: 'openai/gpt-6.2-sol',
      isConfigured: () => true,
      execute: async () => {
        textCallIndex += 1;
        if (textCallIndex === 1) {
          return {
            text: JSON.stringify({
              headline: 'கோவையில் சுவையான மதுரை கறி தோசை & டிகிரி காபி',
              openingHook: 'இன்று மாலை பாணகம் கிச்சனில் சூடான சுவை!',
              tamilCaption:
                'ஆர்.எஸ். புரம் பாணகம் கிச்சனில் இன்று மாலை சூடான மதுரை கறி தோசை (₹195) மற்றும் கும்பகோணம் டிகிரி ஃபில்டர் காபி (₹65) சுவைத்து மகிழுங்கள்.',
              englishCaption:
                'Visit Paanagam Kitchen in RS Puram, Coimbatore today for freshly prepared Madurai Kari Dosa (₹195) paired with authentic Kumbakonam Degree Filter Coffee (₹65).',
              cta: 'Visit Paanagam Kitchen in RS Puram today for dine-in or takeaway.',
              hashtags: ['#PaanagamKitchen', '#CoimbatoreFood', '#MaduraiKariDosa', '#FilterCoffee'],
              seoKeywords: [
                'authentic south indian restaurant coimbatore',
                'best filter coffee rs puram',
                'madurai kari dosa coimbatore',
              ],
              campaignTheme: 'Evening Tiffin Heritage',
              visualStyle: 'Warm golden afternoon sunlight on brass davara and banana leaf',
              imageConcept: 'Crisp Madurai Kari Dosa beside steaming brass davara filter coffee',
              imagePrompt:
                'Editorial South Indian food photograph of Madurai Kari Dosa and brass davara filter coffee on banana leaf, warm sunlight, zero text',
            }),
            model: 'openai/gpt-6.2-sol',
            inputTokens: 420,
            outputTokens: 210,
            totalTokens: 630,
          };
        }
        if (textCallIndex === 2) {
          // Attempt 1 of Day 2 intentionally duplicates Attempt 1 headline/caption to test 30-day anti-repetition auto-regeneration!
          return {
            text: JSON.stringify({
              headline: 'கோவையில் சுவையான மதுரை கறி தோசை & டிகிரி காபி',
              openingHook: 'இன்று மாலை பாணகம் கிச்சனில் சூடான சுவை!',
              tamilCaption:
                'ஆர்.எஸ். புரம் பாணகம் கிச்சனில் இன்று மாலை சூடான மதுரை கறி தோசை (₹195) மற்றும் கும்பகோணம் டிகிரி ஃபில்டர் காபி (₹65) சுவைத்து மகிழுங்கள்.',
              englishCaption:
                'Visit Paanagam Kitchen in RS Puram, Coimbatore today for freshly prepared Madurai Kari Dosa (₹195) paired with authentic Kumbakonam Degree Filter Coffee (₹65).',
              cta: 'Visit Paanagam Kitchen in RS Puram today for dine-in or takeaway.',
              hashtags: ['#PaanagamKitchen', '#CoimbatoreFood'],
              seoKeywords: ['authentic south indian restaurant coimbatore'],
              campaignTheme: 'Evening Tiffin Heritage',
              visualStyle: 'Warm golden afternoon sunlight',
              imageConcept: 'Crisp Madurai Kari Dosa beside steaming brass davara filter coffee',
              imagePrompt: 'Same image prompt',
            }),
            model: 'openai/gpt-6.2-sol',
            inputTokens: 380,
            outputTokens: 190,
            totalTokens: 570,
          };
        }
        if (textCallIndex === 3) {
          // Fresh unique variation for Day 2 Attempt 2 (Kongu Nattu Kozhi Biryani + Elaneer Payasam)
          return {
            text: JSON.stringify({
              headline: 'கொங்கு நாட்டுக்கோழி பிரியாணி & இளநீர் பாயசம் — மதிய விருந்து',
              openingHook: 'பாரம்பரிய சீரக சம்பா மணம் இன்று உங்கள் மேஜையில்!',
              tamilCaption:
                'குடும்பத்துடன் மதிய விருந்துக்கு பாணகம் கிச்சனின் கொங்கு நாட்டுக்கோழி பிரியாணி (₹280) மற்றும் குளிர்ந்த இளநீர் பாயசம் (₹120) தயாராக உள்ளது.',
              englishCaption:
                'Gather your family at Paanagam Kitchen for aromatic Seeraga Samba Kongu Nattu Kozhi Biryani (₹280) finished with chilled Elaneer Payasam (₹120).',
              cta: 'Reserve your family lunch table at Paanagam Kitchen RS Puram.',
              hashtags: ['#KonguBiryani', '#ElaneerPayasam', '#CoimbatoreLunch'],
              seoKeywords: ['kongu nattu kozhi biryani coimbatore', 'family lunch rs puram', 'elaneer payasam'],
              campaignTheme: 'Kongu Family Feast',
              visualStyle: 'Bright midday courtyard light with clay pot plating',
              imageConcept: 'Steaming seeraga samba chicken biryani in clay handi with tender coconut payasam',
              imagePrompt:
                'Photorealistic overhead shot of Kongu Nattu Kozhi Biryani in clay pot with chilled Elaneer Payasam in silver bowl, natural daylight, zero text',
            }),
            model: 'openai/gpt-6.2-sol',
            inputTokens: 450,
            outputTokens: 230,
            totalTokens: 680,
          };
        }
        // Distinct regenerated caption for Day 1 (reuses existing succeeded image without calling image API)
        return {
          text: JSON.stringify({
            headline: 'சூடான மாலை சிற்றுண்டி: நறுமணக் காபியுடன் காரசார தோசை',
            openingHook: 'மழை மாலைக்கு இதமான தென்னிந்திய பாரம்பரிய சுவை!',
            tamilCaption:
              'வேலை முடிந்து திரும்பும் மாலைப் பொழுதில் மணமணக்கும் மசாலா கறி தோசையும் நுரை பொங்கும் பித்தளை டவரா காபியும் உங்கள் களைப்பைப் போக்கும்.',
            englishCaption:
              'Unwind after work with crisp spice-layered Kari Dosa and frothy brass-tumbler filter coffee brewed the traditional Kumbakonam way.',
            cta: 'Drop by our RS Puram dining hall after 5 PM or call for fresh takeaway.',
            hashtags: ['#CoimbatoreEvenings', '#BrassTumblerCoffee', '#SouthIndianTiffin'],
            seoKeywords: ['evening snacks rs puram', 'traditional tiffin coimbatore', 'filter coffee house'],
            campaignTheme: 'Rainy Evening Unwind',
            visualStyle: 'Soft dusk lantern glow over warm teak dining table',
            imageConcept: 'Top-down dusk framing of crispy tawa dosa next to frothy brass coffee pour',
            imagePrompt:
              'Warm dusk editorial dining table view of crisp South Indian dosa and brass coffee tumbler, soft bokeh, zero text',
          }),
          model: 'openai/gpt-6.2-sol',
          inputTokens: 410,
          outputTokens: 205,
          totalTokens: 615,
        };
      },
    },
  });

  __setOpenRouterImageTransportForTest(async (req) => {
    imageCallCount += 1;
    capturedImageRefs.push(req.referenceImages ? [...req.referenceImages] : []);
    return {
      dataUrl: FAKE_PNG_DATA_URL,
      mimeType: 'image/png',
      provider: 'openrouter',
      model: String(req.payload.model || req.model),
      estimatedCostUsd: 0.04,
      actualCostUsd: 0.04,
      tokensUsed: 0,
      metadata: {
        endpoint: req.endpoint,
        aspectRatio: (req.aspectRatio || '4:5') as any,
        quality: (req.quality || 'high') as any,
        outputFormat: (req.outputFormat || 'png') as any,
        referenceImageCount: req.referenceImages?.length || 0,
      },
    };
  });

  // Day 1 GBP SEO Generation
  const gbpDay1 = await runRtcfGoogleSeoDailyWorkflow({
    restaurant: TEST_RESTAURANT,
    ownerUid: 'owner-1',
    idToken: 'test-token',
    menuItems: TEST_MENU,
    keywords: TEST_KEYWORDS,
    reviews: TEST_REVIEWS,
    customerFeedbacks: TEST_FEEDBACKS,
    customerSegments: TEST_SEGMENTS,
    performanceRecords: TEST_PERFORMANCE,
    scheduledAt: '2026-11-20T12:00:00.000Z',
  });

  assert.equal(gbpDay1.steps.length, 9, 'GBP workflow must record all 9 daily steps');
  assert.equal(gbpDay1.record.status, 'awaiting_approval');
  assert.equal(gbpDay1.record.aspectRatio, '4:5');
  assert.equal(gbpDay1.record.imageQuality, 'high');
  assert.equal(gbpDay1.record.imageOutputFormat, 'png');
  assert.ok(!gbpDay1.record.menuItemIds.includes(105), 'Unavailable menu item 105 must never be selected');
  assert.equal(imageCallCount, 1);

  // Verify unified image-to-campaign handoff (campaigns + contentItems + assets share same campaignId!)
  assert.ok(gbpDay1.record.campaignId, 'Draft must be linked to a unified campaignId');
  assert.ok(gbpDay1.record.contentItemId, 'Draft must be linked to a contentItemId');
  assert.ok(gbpDay1.record.assetId, 'Draft must be linked to an assetId');

  const linkedCampaign = await readStudioDoc<any>(TEST_RESTAURANT.id, 'owner-1', 'campaigns', gbpDay1.record.campaignId!, 'test-token');
  const linkedContent = await readStudioDoc<any>(TEST_RESTAURANT.id, 'owner-1', 'contentItems', gbpDay1.record.contentItemId!, 'test-token');
  const linkedAsset = await readStudioDoc<any>(TEST_RESTAURANT.id, 'owner-1', 'assets', gbpDay1.record.assetId!, 'test-token');
  assert.ok(linkedCampaign && linkedContent && linkedAsset);
  assert.equal(linkedContent.campaignId, linkedCampaign.id);
  assert.equal(linkedAsset.campaignId, linkedCampaign.id);
  assert.equal(linkedContent.selectedAssetId, linkedAsset.id);
  assert.equal(linkedAsset.contentItemId, linkedContent.id);
  // Tamil first + English second ordering in linked ContentItem caption
  assert.ok(
    linkedContent.caption.indexOf(gbpDay1.record.tamilCaption) <
      linkedContent.caption.indexOf(gbpDay1.record.englishCaption),
    'Tamil caption must appear before English caption'
  );

  // Day 2 GBP SEO Generation: tests 14-day menu rotation AND 30-day similarity auto-regeneration!
  const gbpDay2 = await runRtcfGoogleSeoDailyWorkflow({
    restaurant: TEST_RESTAURANT,
    ownerUid: 'owner-1',
    idToken: 'test-token',
    menuItems: TEST_MENU,
    keywords: TEST_KEYWORDS,
    reviews: TEST_REVIEWS,
    customerFeedbacks: TEST_FEEDBACKS,
    customerSegments: TEST_SEGMENTS,
    performanceRecords: TEST_PERFORMANCE,
  });

  // 14-day menu repeat prevention: Day 2 selected dishes must NOT overlap Day 1 dishes
  for (const id of gbpDay2.record.menuItemIds) {
    assert.ok(
      !gbpDay1.record.menuItemIds.includes(id),
      `14-day rotation violated: dish #${id} repeated on Day 2`
    );
  }
  assert.equal(gbpDay2.regeneratedAttempts.length, 1, 'Duplicate attempt 1 must trigger auto-regeneration');
  assert.equal(gbpDay2.regeneratedAttempts[0].status, 'regenerated');
  assert.equal(gbpDay2.record.attemptNumber, 2);
  assert.equal(gbpDay2.record.similarityAudit.passed, true);
  assert.ok(gbpDay2.record.similarityAudit.maxSimilarityPct < 70);

  // Verify superseded attempt was PRESERVED (never deleted) in rtcfGoogleHistory
  const googleHistoryAfterDay2 = await readStudioCollection<RtcfHistoryRecord>(
    TEST_RESTAURANT.id,
    'owner-1',
    'rtcfGoogleHistory',
    'test-token'
  );
  assert.equal(googleHistoryAfterDay2.length, 3, 'Day 1 + superseded attempt + Day 2 must all remain in history');
  assert.equal(imageCallCount, 2, 'Superseded text attempt must NOT waste an image generation call');

  // Test Caption Regeneration reuses ALREADY-SUCCEEDED image (0 additional image API calls!)
  const imgCountBeforeCaptionRegen = imageCallCount;
  const regenCap = await regenerateRtcfCaption({
    restaurant: TEST_RESTAURANT,
    ownerUid: 'owner-1',
    actorUid: 'owner-1',
    actorEmail: 'owner@paanagam.in',
    actorRole: 'owner',
    idToken: 'test-token',
    channelGroup: 'google',
    historyId: gbpDay1.record.id,
    menuItems: TEST_MENU,
    keywords: TEST_KEYWORDS,
    reviews: TEST_REVIEWS,
  });
  assert.equal(regenCap.reusedExistingImage, true);
  assert.equal(imageCallCount, imgCountBeforeCaptionRegen, 'Caption regeneration must NOT call OpenRouter Image API again when previous image succeeded');
  assert.equal(regenCap.record.assetId, gbpDay1.record.assetId);
  assert.equal(regenCap.record.campaignId, gbpDay1.record.campaignId);
  assert.equal(regenCap.record.usage?.reusedExistingImage, true);
  assert.equal(regenCap.record.usage?.imageGenerationsCount, 0);

  // Test Reference Image Editing via regenerateRtcfImage
  const refEditRes = await regenerateRtcfImage({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: 'owner-1',
    actorRole: 'owner',
    idToken: 'test-token',
    channelGroup: 'google',
    historyId: gbpDay2.record.id,
    useCurrentImageAsReference: true,
    usePremiumSunburst: true,
    customImagePrompt: 'Enhance banana leaf lighting and add subtle steam rising from clay pot',
  });
  assert.equal(refEditRes.record.imageModelUsed, 'openai/gpt-image-2.6-sunburst');
  assert.equal(refEditRes.record.version, 2);
  assert.ok(
    capturedImageRefs[capturedImageRefs.length - 1].length >= 1,
    'Reference image editing must send current image in referenceImages'
  );

  // Test Owner Approval Enforcement
  // 1) Cannot publish unapproved draft
  await assert.rejects(
    () =>
      transitionRtcfDraftDecision({
        restaurantId: TEST_RESTAURANT.id,
        ownerUid: 'owner-1',
        actorUid: 'owner-1',
        actorEmail: 'owner@paanagam.in',
        actorRole: 'owner',
        idToken: 'test-token',
        channelGroup: 'google',
        historyId: gbpDay2.record.id,
        action: 'mark_published',
      }),
    /explicit owner approval/i
  );

  // 2) Operator cannot approve (RBAC)
  await assert.rejects(
    () =>
      transitionRtcfDraftDecision({
        restaurantId: TEST_RESTAURANT.id,
        ownerUid: 'owner-1',
        actorUid: 'op-1',
        actorEmail: 'staff@paanagam.in',
        actorRole: 'operator',
        idToken: 'test-token',
        channelGroup: 'google',
        historyId: gbpDay2.record.id,
        action: 'approve',
      }),
    /Owner or Manager/i
  );

  // 3) Approve draft, then Edit -> approval must be invalidated!
  const approvedDay2 = await transitionRtcfDraftDecision({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: 'owner-1',
    actorUid: 'owner-1',
    actorEmail: 'owner@paanagam.in',
    actorRole: 'owner',
    idToken: 'test-token',
    channelGroup: 'google',
    historyId: gbpDay2.record.id,
    action: 'approve',
  });
  assert.equal(approvedDay2.status, 'approved');
  assert.equal(approvedDay2.approvedVersion, approvedDay2.version);

  // Approving Day 2 does NOT authorize regenCap draft (unrelated draft stays awaiting_approval)
  const unrelatedDraft = await readStudioDoc<RtcfHistoryRecord>(
    TEST_RESTAURANT.id,
    'owner-1',
    'rtcfGoogleHistory',
    regenCap.record.id,
    'test-token'
  );
  assert.equal(unrelatedDraft?.status, 'awaiting_approval');

  const editedDay2 = await editRtcfDraft({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: 'owner-1',
    actorRole: 'owner',
    idToken: 'test-token',
    channelGroup: 'google',
    historyId: gbpDay2.record.id,
    patch: {
      cta: 'Updated owner CTA: Call Paanagam Kitchen RS Puram for fresh takeaway.',
    },
  });
  assert.equal(editedDay2.status, 'awaiting_approval', 'Editing must clear prior approval');
  assert.equal(editedDay2.approvedVersion, null);
  assert.equal(editedDay2.version, approvedDay2.version + 1);

  // Re-approve current version and mark published
  await transitionRtcfDraftDecision({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: 'owner-1',
    actorUid: 'owner-1',
    actorEmail: 'owner@paanagam.in',
    actorRole: 'owner',
    idToken: 'test-token',
    channelGroup: 'google',
    historyId: gbpDay2.record.id,
    action: 'approve',
  });
  const publishedDay2 = await transitionRtcfDraftDecision({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: 'owner-1',
    actorUid: 'owner-1',
    actorEmail: 'owner@paanagam.in',
    actorRole: 'owner',
    idToken: 'test-token',
    channelGroup: 'google',
    historyId: gbpDay2.record.id,
    action: 'mark_published',
    publishedPostUrl: 'https://business.google.com/posts/l/123456',
  });
  assert.equal(publishedDay2.status, 'published');
  assert.equal(publishedDay2.publishedPostUrl, 'https://business.google.com/posts/l/123456');

  // Verify Cost & Usage Summaries (Daily + Monthly)
  const ws = await assembleRtcfWorkspace({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: 'owner-1',
    idToken: 'test-token',
    menuItems: TEST_MENU,
  });
  assert.ok(ws.usageSummary.daily.textCalls >= 3);
  assert.ok(ws.usageSummary.daily.totalTokens > 0);
  assert.ok(ws.usageSummary.daily.reusedImageCount >= 1);
  assert.ok(ws.usageSummary.daily.estimatedCostUsd > 0);
  assert.ok(ws.usageSummary.monthly.totalTokens >= ws.usageSummary.daily.totalTokens);

  resetAiProviderAdaptersForTest();
});

test('6, 7, 11. Meta Content Engine (Shared Brief + 2 Independent GPT Calls, Reels & Tamil Voiceover, Separate Meta History)', async () => {
  setupEnvForRtcf();
  clearLocalStudioDbForTest();
  resetAiProviderAdaptersForTest();

  const gptAgentsInvoked: string[] = [];
  __setAiProviderAdaptersForTest({
    openrouter: {
      provider: 'openrouter',
      defaultModel: 'openai/gpt-6.2-sol',
      isConfigured: () => true,
      execute: async (req) => {
        const promptStr = `${req.systemPrompt || ''}\n${req.userPrompt}`;
        const isImageArtDirector = /Food Photography Art Director/i.test(promptStr);
        gptAgentsInvoked.push(isImageArtDirector ? 'image_prompt_agent' : 'caption_agent');

        if (isImageArtDirector) {
          return {
            text: JSON.stringify({
              imageConcept: 'Close-up of bubbling Madurai Kari Dosa on sizzling cast-iron tawa at Paanagam Kitchen',
              visualStyle: 'Moody heritage kitchen warm amber lighting, 50mm f/1.8',
              imagePrompt:
                'Editorial South Indian food photography of Madurai Kari Dosa on traditional banana leaf at Paanagam Kitchen, authentic textures, natural warm light, zero text overlays',
            }),
            model: 'openai/gpt-6.2-sol',
            inputTokens: 310,
            outputTokens: 120,
            totalTokens: 430,
          };
        }

        return {
          text: JSON.stringify({
            headline: 'பாணகம் ரீல்ஸ் — மதுரை கறி தோசை தயாரிப்பு ரகசியம்!',
            openingHook: 'சூடான தோசைக்கல்லில் கமகமக்கும் மதுரை கறி தோசை பார்த்திருக்கீங்களா?',
            tamilCaption:
              'பாணகம் கிச்சனில் ஒவ்வொரு மதுரை கறி தோசையும் (₹195) பாரம்பரிய மசாலாவுடன் சூடாகத் தயாராகிறது. இன்று மாலை குடும்பத்துடன் வாருங்கள்!',
            englishCaption:
              'Watch how Paanagam Kitchen crafts every Madurai Kari Dosa (₹195) fresh on the tawa with slow-simmered traditional spices. Bring your family tonight!',
            reelsScript:
              '0-3s: Sizzle close-up on tawa\n3-10s: Ladling rich mutton masala over crisp dosa\n10-18s: Serving fresh onto banana leaf\n18-25s: Family smiling at RS Puram dining table',
            tamilVoiceoverScript:
              'கோவையில் உண்மையான மதுரை சுவை தேடுறீங்களா? பாணகம் கிச்சனின் சூடான கறி தோசை, பாரம்பரிய மசாலா மணத்தோடு உங்களுக்காக தயாராக இருக்கு!',
            cta: 'Save this Reel and visit Paanagam Kitchen in RS Puram this evening.',
            hashtags: ['#PaanagamKitchen', '#CoimbatoreReels', '#MaduraiKariDosa', '#TamilFoodie'],
            keywords: ['madurai kari dosa coimbatore', 'south indian reels', 'paanagam kitchen'],
            campaignTheme: 'Reels Heritage Sizzle',
          }),
          model: 'openai/gpt-6.2-sol',
          inputTokens: 480,
          outputTokens: 290,
          totalTokens: 770,
        };
      },
    },
  });

  __setOpenRouterImageTransportForTest(async (req) => ({
    dataUrl: FAKE_PNG_DATA_URL,
    mimeType: 'image/png',
    provider: 'openrouter',
    model: String(req.payload.model || req.model),
    estimatedCostUsd: 0.04,
    actualCostUsd: 0.04,
    tokensUsed: 0,
    metadata: {
      endpoint: req.endpoint,
      aspectRatio: (req.aspectRatio || '4:5') as any,
      quality: (req.quality || 'high') as any,
      outputFormat: (req.outputFormat || 'png') as any,
      referenceImageCount: req.referenceImages?.length || 0,
    },
  }));

  const metaRes = await runRtcfMetaContentEngine({
    restaurant: TEST_RESTAURANT,
    ownerUid: 'owner-1',
    idToken: 'test-token',
    platform: 'Instagram',
    contentCategory: 'reels_caption_hook',
    menuItems: TEST_MENU,
    keywords: TEST_KEYWORDS,
    reviews: TEST_REVIEWS,
    customerFeedbacks: TEST_FEEDBACKS,
    customerSegments: TEST_SEGMENTS,
    performanceRecords: TEST_PERFORMANCE,
  });

  // Verify 2 independent GPT calls (Caption Agent + Image Prompt Art Director) sharing the same campaign brief
  assert.deepEqual(gptAgentsInvoked, ['caption_agent', 'image_prompt_agent']);
  assert.ok(metaRes.sharedBrief.id > 0);
  assert.equal(metaRes.record.briefId, metaRes.sharedBrief.id);
  assert.ok(metaRes.record.rtcfEnvelope.role.length > 10);
  assert.ok(metaRes.record.imagePromptRtcfEnvelope?.role.length);
  assert.ok(metaRes.record.reelsScript && metaRes.record.reelsScript.includes('0-3s'));
  assert.ok(metaRes.record.tamilVoiceoverScript && metaRes.record.tamilVoiceoverScript.includes('கோவை'));
  assert.equal(metaRes.record.channel, 'Instagram');
  assert.equal(metaRes.record.aspectRatio, '4:5');

  // Verify Google and Meta histories are strictly separated
  const googleHist = await readStudioCollection(TEST_RESTAURANT.id, 'owner-1', 'rtcfGoogleHistory', 'test-token');
  const metaHist = await readStudioCollection(TEST_RESTAURANT.id, 'owner-1', 'rtcfMetaHistory', 'test-token');
  assert.equal(googleHist.length, 0);
  assert.equal(metaHist.length, 1);

  // Verify Meta Approve -> Publish transition
  await transitionRtcfDraftDecision({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: 'owner-1',
    actorUid: 'owner-1',
    actorEmail: 'owner@paanagam.in',
    actorRole: 'owner',
    idToken: 'test-token',
    channelGroup: 'meta',
    historyId: metaRes.record.id,
    action: 'approve',
  });
  const pubMeta = await transitionRtcfDraftDecision({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: 'owner-1',
    actorUid: 'owner-1',
    actorEmail: 'owner@paanagam.in',
    actorRole: 'owner',
    idToken: 'test-token',
    channelGroup: 'meta',
    historyId: metaRes.record.id,
    action: 'mark_published',
    publishedPostUrl: 'https://instagram.com/p/C9PaanagamTest',
  });
  assert.equal(pubMeta.status, 'published');
  assert.equal(pubMeta.publishedPostUrl, 'https://instagram.com/p/C9PaanagamTest');

  // Verify configurable settings persistence
  const updatedCfg = await updateRtcfSettings({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: 'owner-1',
    idToken: 'test-token',
    menuRotationDays: 14,
    contentHistoryDays: 30,
    similarityThresholdPct: 70,
    usePremiumSunburstByDefault: true,
  });
  assert.equal(updatedCfg.usePremiumSunburstByDefault, true);
  const reloadedCfg = await getRtcfSettings({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: 'owner-1',
    idToken: 'test-token',
  });
  assert.equal(reloadedCfg.textModel, 'openai/gpt-6.2-sol');
  assert.equal(reloadedCfg.imageModel, 'openai/gpt-image-2.6-flare');
  assert.equal(reloadedCfg.premiumImageModel, 'openai/gpt-image-2.6-sunburst');

  // Verify direct anti-repetition audit catches exact duplicate headlines even if other text differs
  const dupAudit = auditRtcfAntiRepetition({
    channelGroup: 'meta',
    history: [metaRes.record],
    historyWindowDays: 30,
    thresholdPct: 70,
    candidate: {
      headline: metaRes.record.headline,
      openingHook: 'Brand new hook',
      tamilCaption: 'வேறுபட்ட தமிழ் குறிப்பு',
      englishCaption: 'Completely different English paragraph',
      keywords: ['different keyword'],
      menuCombinationKey: '104',
      menuItemNames: ['Elaneer Payasam'],
      imageConcept: 'Completely different photo concept',
      campaignTheme: 'Different Theme',
      cta: 'Different CTA',
    },
  });
  assert.equal(dupAudit.passed, false);
  assert.equal(dupAudit.exactDuplicateDetected, true);
  assert.ok(dupAudit.exactDuplicateFields.includes('headline'));

  resetAiProviderAdaptersForTest();
});
