import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  __setAiProviderAdaptersForTest,
  resetAiProviderAdaptersForTest,
  updateRestaurantAiConfig,
} from '../src/services/ai-provider.ts';
import {
  __setPoyoTransportForTest,
  resetPoyoTransportForTest,
  resolvePoyoModelSelection,
  getPoyoProviderStatus,
} from '../src/services/poyo-image-provider.ts';
import {
  computeMenuIntelligence,
  generateDailyRandomCampaign,
  runStudioSocialCaptionAgent,
  runStudioImageGeneration,
  refreshStudioPoyoAssetStatus,
  updateDailyCampaignDraft,
  transitionStudioCampaignWorkflow,
  recordCampaignPerformanceMetrics,
  runPerformanceOptimisationAgent,
} from '../src/services/content-studio-intelligence.ts';
import type {
  Restaurant,
  MenuItem,
  PosProductStat,
  ReviewItem,
  CustomerFeedbackRecord,
  CustomerPainPointRecord,
} from '../src/lib/api.ts';

const TEST_OWNER_UID = 'owner-hybrid-poyo-test-uid';
const TEST_RESTAURANT: Restaurant = {
  id: 901,
  organisationId: 1,
  name: 'Madurai Mess & Filter Coffee Co.',
  cuisineCategories: ['South Indian Heritage Dining', 'Madurai Tiffin'],
  services: ['Dine-In', 'Takeaway'],
  brandDescription: 'Traditional banana-leaf meals, brass-davara filter coffee, and Kari Dosa.',
  brandVoice: 'Warm, hospitable Madurai culinary pride',
  targetCustomers: 'Families, food lovers, and filter coffee enthusiasts in Madurai',
  serviceArea: 'Madurai',
  languages: ['ta', 'en'],
  brandColors: { primary: '#1e3a8a', secondary: '#0f172a', accent: '#d97706' },
  website: 'https://maduraimess.in',
  logoUrl: '',
  coverImageUrl: '',
};

const TEST_MENU_ITEMS: MenuItem[] = [
  {
    id: 101,
    restaurantId: 901,
    name: 'Madurai Kari Dosa',
    tamilName: 'மதுரை கறி தோசை',
    category: 'Signature Tiffin',
    description: 'Three-layered roast dosa topped with slow-simmered mutton sukka & egg.',
    price: '₹220',
    isSignature: true,
    isAvailable: true,
    createdAt: new Date().toISOString(),
  },
  {
    id: 102,
    restaurantId: 901,
    name: 'Kumbakonam Degree Filter Coffee',
    tamilName: 'கும்பகோணம் டிகிரி பில்டர் காபி',
    category: 'Beverages',
    description: '80-20 Arabica-Peaberry decoction poured frothy in a traditional brass davara-tumbler.',
    price: '₹65',
    isSignature: true,
    isAvailable: true,
    createdAt: new Date().toISOString(),
  },
  {
    id: 103,
    restaurantId: 901,
    name: 'Karupatti Paniyaram Basket',
    tamilName: 'கருப்பட்டி பணியாரம்',
    category: 'Evening Snacks',
    description: 'Golden cast-iron paniyaram sweetened with palm jaggery and cardamom.',
    price: '₹110',
    isSignature: false,
    isAvailable: true,
    createdAt: new Date().toISOString(),
  },
];

const TEST_POS_STATS: PosProductStat[] = [
  {
    id: 1,
    restaurantId: 901,
    externalId: 'POS-101',
    itemName: 'Madurai Kari Dosa',
    category: 'Signature Tiffin',
    unitsSold: 145,
    revenue: 31900,
    avgUnitPrice: 220,
    periodDate: '2026-11-18',
    dedupeKey: 'stat-101',
    syncedAt: new Date().toISOString(),
  },
  {
    id: 2,
    restaurantId: 901,
    externalId: 'POS-103',
    itemName: 'Karupatti Paniyaram Basket',
    category: 'Evening Snacks',
    unitsSold: 18,
    revenue: 1980,
    avgUnitPrice: 110,
    periodDate: '2026-11-18',
    dedupeKey: 'stat-103',
    syncedAt: new Date().toISOString(),
  },
];

const TEST_REVIEWS: ReviewItem[] = [
  {
    id: 501,
    restaurantId: 901,
    source: 'Google',
    authorName: 'Karthik S.',
    rating: 5,
    comment: 'Madurai Kari Dosa is crispy on the edges and loaded with authentic mutton masala!',
    reviewDate: '2026-11-17',
    sentiment: 'positive',
    topics: ['taste', 'Madurai Kari Dosa'],
    complaintFlag: false,
    replyDraft: 'நன்றி கார்த்திக்!',
    replyStatus: 'published',
    approvedAt: new Date().toISOString(),
    publishedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  },
];

const TEST_FEEDBACKS: CustomerFeedbackRecord[] = [];
const TEST_PAIN_POINTS: CustomerPainPointRecord[] = [];

function createMockAdapters(opts: {
  geminiExec: () => Promise<string>;
  openaiExec: () => Promise<string>;
}) {
  return {
    gemini: {
      provider: 'gemini' as const,
      defaultModel: 'gemini-4-hydrogen',
      isConfigured: () => true,
      execute: async () => ({
        text: await opts.geminiExec(),
        model: 'gemini-4-hydrogen',
        inputTokens: 120,
        outputTokens: 180,
        totalTokens: 300,
      }),
    },
    openai: {
      provider: 'openai' as const,
      defaultModel: 'gpt-4o-mini',
      isConfigured: () => true,
      execute: async () => ({
        text: await opts.openaiExec(),
        model: 'gpt-4o-mini',
        inputTokens: 110,
        outputTokens: 170,
        totalTokens: 280,
      }),
    },
  };
}

async function runAcceptanceTests() {
  console.log('=== LOCALBOOST AI – HYBRID CONTENT STUDIO WITH POYO IMAGE GENERATION ACCEPTANCE SUITE ===\n');

  const menuIntelResult = computeMenuIntelligence({
    restaurantId: TEST_RESTAURANT.id,
    menuItems: TEST_MENU_ITEMS,
    posProductStats: TEST_POS_STATS,
    posRecipesBom: [],
    posPurchaseLots: [],
    reviews: TEST_REVIEWS,
    customerFeedbacks: TEST_FEEDBACKS,
    dailyCampaignHistory: [],
    campaigns: [],
    cooldownDays: 7,
  });
  const menuIntelligence = menuIntelResult.items;

  // --------------------------------------------------------------------------
  // 1. Gemini caption generation works
  // --------------------------------------------------------------------------
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  process.env.OPENAI_API_KEY = 'test-openai-key';
  process.env.POYO_API_KEY = 'test-poyo-key';

  __setAiProviderAdaptersForTest(
    createMockAdapters({
      geminiExec: async () =>
        JSON.stringify({
          headline: 'மதுரை கறி தோசை — சுடச்சுட சுவை!',
          tamilCaption:
            'தோசைக்கல்லில் நெய் மணக்க, மட்டன் சுக்கா மசாலாவோடு சுடச்சுட மதுரை கறி தோசை தயார்! இன்றே குடும்பத்துடன் சுவைக்க வாருங்கள். 🍽️🔥',
          englishCaption:
            'Sizzling on the cast-iron tawa with rich mutton sukka masala — our Madurai Kari Dosa is served piping hot! Visit with family tonight.',
          hashtags: ['#MaduraiMess', '#KariDosa', '#MaduraiFoodies', '#SouthIndianFood'],
          cta: 'இன்றே நேரில் வாருங்கள் அல்லது முன்பதிவு செய்யுங்கள்!',
        }),
      openaiExec: async () =>
        JSON.stringify({
          headline: 'டிகிரி பில்டர் காபி — காலைப் பொழுதின் புத்துணர்ச்சி!',
          tamilCaption:
            'பித்தளை தவராவில் நுரை பொங்க மணக்கும் கும்பகோணம் டிகிரி பில்டர் காபி! முதல் சிப்பிலேயே உற்சாகம் நிச்சயம். ☕✨',
          englishCaption:
            'Frothy Kumbakonam Degree Filter Coffee poured fresh in a traditional brass davara. Pure morning bliss in every sip!',
          hashtags: ['#FilterCoffee', '#KumbakonamCoffee', '#MaduraiMorning'],
          cta: 'இப்போதே ஒரு கப் காபி அருந்த வாருங்கள்!',
        }),
    })
  );

  const geminiCaptionRes = await runStudioSocialCaptionAgent({
    restaurant: TEST_RESTAURANT,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    menuItem: menuIntelligence[0],
    channel: 'Instagram',
    objective: 'Promote best-selling item',
    preferredProvider: 'gemini',
    includeAlternatives: false,
    painPoints: TEST_PAIN_POINTS,
  });

  assert.equal(geminiCaptionRes.provider, 'gemini', 'Expected Gemini provider when preferredProvider="gemini"');
  assert.equal(geminiCaptionRes.requestedProvider, 'gemini');
  assert.equal(geminiCaptionRes.fallbackUsed, false);
  assert.ok(geminiCaptionRes.tamilCaption.includes('மதுரை கறி தோசை'), 'Expected Tamil-first caption from Gemini');
  assert.ok(geminiCaptionRes.englishCaption.includes('Madurai Kari Dosa'), 'Expected English translation');
  console.log('✓ 1. Gemini caption generation works');

  // --------------------------------------------------------------------------
  // 2. OpenAI GPT fallback / manual selection caption generation works
  // --------------------------------------------------------------------------
  const openaiManualRes = await runStudioSocialCaptionAgent({
    restaurant: TEST_RESTAURANT,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    menuItem: menuIntelligence[1],
    channel: 'Instagram',
    objective: 'Morning coffee promotion',
    preferredProvider: 'openai',
    includeAlternatives: false,
    painPoints: TEST_PAIN_POINTS,
  });

  assert.equal(openaiManualRes.provider, 'openai', 'Expected OpenAI provider when preferredProvider="openai"');
  assert.equal(openaiManualRes.fallbackUsed, false);

  // Explicitly opt into Gemini -> OpenAI fallback for this dual-provider test scenario
  await updateRestaurantAiConfig({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    primaryProvider: 'gemini',
    alternateProvider: 'openai',
    fallbackEnabled: true,
  });

  // Now simulate Gemini failure and verify automatic fallback to OpenAI GPT
  __setAiProviderAdaptersForTest(
    createMockAdapters({
      geminiExec: async () => {
        const err: any = new Error('Simulated Gemini 503 Service Unavailable');
        err.status = 503;
        throw err;
      },
      openaiExec: async () =>
        JSON.stringify({
          headline: 'கருப்பட்டி பணியாரம் — மாலை நேர இனிப்பு!',
          tamilCaption:
            'சுடச்சுட நெய் மணக்கும் கருப்பட்டி பணியாரம் மாலை காபியுடன் சுவைக்கத் தயார்! 😋✨',
          englishCaption:
            'Golden palm-jaggery paniyaram served hot for your evening coffee break!',
          hashtags: ['#KarupattiPaniyaram', '#MaduraiSnacks', '#EveningTiffin'],
          cta: 'இன்று மாலை 4 மணி முதல் நேரில் வாருங்கள்!',
        }),
    })
  );

  const fallbackCaptionRes = await runStudioSocialCaptionAgent({
    restaurant: TEST_RESTAURANT,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    menuItem: menuIntelligence[2],
    channel: 'Instagram',
    objective: 'Evening snack promotion',
    preferredProvider: 'gemini',
    includeAlternatives: false,
    painPoints: TEST_PAIN_POINTS,
  });

  assert.equal(fallbackCaptionRes.provider, 'openai', 'Expected automatic fallback to OpenAI when Gemini fails');
  assert.equal(fallbackCaptionRes.fallbackUsed, true, 'Expected fallbackUsed=true when primary fails');
  console.log('✓ 2. OpenAI GPT manual & fallback caption generation works');

  // Restore clean dual-provider transport for subsequent tests
  __setAiProviderAdaptersForTest(
    createMockAdapters({
      geminiExec: async () =>
        JSON.stringify({
          headline: 'மதுரை கறி தோசை — சுடச்சுட சுவை!',
          tamilCaption:
            'தோசைக்கல்லில் நெய் மணக்க, மட்டன் சுக்கா மசாலாவோடு சுடச்சுட மதுரை கறி தோசை தயார்! இன்றே குடும்பத்துடன் சுவைக்க வாருங்கள். 🍽️🔥',
          englishCaption:
            'Sizzling on the cast-iron tawa with rich mutton sukka masala — our Madurai Kari Dosa is served piping hot! Visit with family tonight.',
          hashtags: ['#MaduraiMess', '#KariDosa', '#MaduraiFoodies'],
          cta: 'இன்றே நேரில் வாருங்கள்!',
          recommendedChannels: ['Instagram', 'WhatsApp', 'Google Business'],
          postingTimeRecommendation: '7:00 PM – 9:00 PM IST (Dinner Peak)',
          visualStyle: 'Warm rustic banana-leaf presentation with brass davara side',
          imagePrompt: 'Close-up 45-degree dining table shot of golden roasted Madurai Kari Dosa on a fresh green banana leaf',
          videoPrompt: 'Sizzling cast-iron tawa pour and crispy fold of Madurai Kari Dosa',
          expectedBusinessOutcome: 'Increase evening dine-in covers by 18%',
          alternatives: [
            {
              headline: 'Alternative Hook 1',
              tamilCaption: 'மாற்று தமிழ் வாசகம் 1',
              englishCaption: 'Alternative English Caption 1',
            },
          ],
        }),
      openaiExec: async () => '{}',
    })
  );

  // --------------------------------------------------------------------------
  // 3. Random daily campaign engine works
  // --------------------------------------------------------------------------
  const dailyCampaign = await generateDailyRandomCampaign({
    restaurant: TEST_RESTAURANT,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    menuIntelligenceItems: menuIntelligence,
    painPoints: TEST_PAIN_POINTS,
    customerSegments: [],
    dailyCampaignHistory: [],
    cooldownDays: 7,
    preferredCaptionProvider: 'gemini',
    rng: () => 0.25,
  });

  assert.ok(dailyCampaign.id > 0, 'Daily campaign should be assigned a canonical ID');
  assert.ok(dailyCampaign.objective.length > 0, 'Daily campaign must select a campaign objective');
  assert.ok(dailyCampaign.selectedMenuItemName.length > 0, 'Daily campaign must select an available menu item');
  assert.equal(dailyCampaign.provider, 'gemini');
  console.log('✓ 3. Random daily campaign engine works');

  // --------------------------------------------------------------------------
  // 4. Single punchy caption is generated by default
  // --------------------------------------------------------------------------
  assert.equal(
    geminiCaptionRes.alternatives.length,
    0,
    'Default caption generation must return ONLY 1 primary caption (0 alternatives)'
  );

  const explicitAltRes = await runStudioSocialCaptionAgent({
    restaurant: TEST_RESTAURANT,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    menuItem: menuIntelligence[0],
    channel: 'Instagram',
    objective: 'Promote best-selling item',
    preferredProvider: 'gemini',
    includeAlternatives: true,
    painPoints: TEST_PAIN_POINTS,
  });
  assert.equal(
    explicitAltRes.alternatives.length,
    1,
    'When includeAlternatives=true is explicitly requested, alternatives are returned'
  );
  console.log('✓ 4. Single punchy caption is generated by default (alternatives only when explicitly requested)');

  // --------------------------------------------------------------------------
  // 5. Image prompt is automatically generated from the caption
  // --------------------------------------------------------------------------
  assert.ok(
    geminiCaptionRes.imagePrompt.includes('commercial food photography'),
    'Caption Studio must automatically synthesize a photorealistic food image prompt'
  );
  assert.ok(
    geminiCaptionRes.imagePrompt.includes('zero embedded text'),
    'Auto-generated image prompt must enforce zero embedded text inside raw AI image'
  );
  assert.ok(
    dailyCampaign.imagePrompt.includes('Photorealistic food textures'),
    'Daily campaign must also synthesize a structured photorealistic food image prompt'
  );
  console.log('✓ 5. Image prompt is automatically generated from the caption with zero-text rule');

  // --------------------------------------------------------------------------
  // 6. PoYo API connection & strict non-substitution guard work
  // --------------------------------------------------------------------------
  const savedPoyoKey = process.env.POYO_API_KEY;
  delete process.env.POYO_API_KEY;
  assert.equal(getPoyoProviderStatus().configured, false);

  let unconfiguredBlocked = false;
  try {
    await runStudioImageGeneration({
      restaurant: TEST_RESTAURANT,
      ownerUid: TEST_OWNER_UID,
      idToken: 'test-token',
      dailyCampaign,
      visualPreset: 'Product-focused food visual',
      imageProvider: 'poyo',
      selectionMode: 'manual',
      preferredModelFamily: 'nano_banana',
    });
  } catch (err: any) {
    unconfiguredBlocked = err?.code === 'UNCONFIGURED' && String(err?.message).includes('POYO_API_KEY');
  }
  assert.equal(
    unconfiguredBlocked,
    true,
    'When POYO_API_KEY is missing, PoYo image generation must fail explicitly and NEVER substitute Gemini image generation'
  );
  process.env.POYO_API_KEY = savedPoyoKey;
  console.log('✓ 6. PoYo API connection & strict non-substitution guard verified');

  // --------------------------------------------------------------------------
  // 7. Nano Banana image generation works
  // --------------------------------------------------------------------------
  const submittedPayloads: Array<{ modelId: string; prompt: string }> = [];
  __setPoyoTransportForTest({
    submitTask: async ({ modelId, prompt }) => {
      submittedPayloads.push({ modelId, prompt });
      return { taskId: `poyo-task-${modelId}-${submittedPayloads.length}`, status: 'not_started' };
    },
    pollTaskStatus: async ({ taskId }) => ({
      taskId,
      status: 'completed',
      outputUrl: `https://cdn.poyo.ai/generated/${taskId}.png`,
      errorMessage: null,
    }),
  });

  const nanoRes = await runStudioImageGeneration({
    restaurant: TEST_RESTAURANT,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    dailyCampaign,
    visualPreset: 'Product-focused food visual',
    imageProvider: 'poyo',
    selectionMode: 'manual',
    preferredModelFamily: 'nano_banana',
    pollIntervalMs: 5,
    pollTimeoutMs: 500,
  });

  assert.equal(nanoRes.asset.modelFamily, 'nano_banana');
  assert.equal(nanoRes.asset.modelDisplayName, 'Nano Banana');
  assert.equal(nanoRes.asset.modelId, 'nano-banana');
  assert.equal(nanoRes.asset.generationStatus, 'completed');
  assert.equal(nanoRes.asset.acceptanceStatus, 'accepted');
  assert.ok(nanoRes.asset.dataUrl.includes('poyo-task-nano-banana'));
  console.log('✓ 7. Nano Banana (nano-banana) image generation works');

  // --------------------------------------------------------------------------
  // 8. FLUX image generation works
  // --------------------------------------------------------------------------
  const fluxRes = await runStudioImageGeneration({
    restaurant: TEST_RESTAURANT,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    dailyCampaign: nanoRes.updatedCampaign || dailyCampaign,
    visualPreset: 'Promotional poster concept',
    imageProvider: 'poyo',
    selectionMode: 'manual',
    preferredModelFamily: 'flux',
    pollIntervalMs: 5,
    pollTimeoutMs: 500,
  });

  assert.equal(fluxRes.asset.modelFamily, 'flux');
  assert.equal(fluxRes.asset.modelDisplayName, 'FLUX');
  assert.equal(fluxRes.asset.modelId, 'flux-3-klein');
  assert.equal(fluxRes.asset.generationStatus, 'completed');
  assert.ok(fluxRes.asset.dataUrl.includes('poyo-task-flux-3-klein'));
  console.log('✓ 8. FLUX (flux-3-klein) image generation works');

  // --------------------------------------------------------------------------
  // 9. Random model selection (Mode A — Automatic) works
  // --------------------------------------------------------------------------
  const autoSelection1 = resolvePoyoModelSelection({
    selectionMode: 'automatic',
    rng: () => 0.15, // < 0.5 -> nano_banana
  });
  const autoSelection2 = resolvePoyoModelSelection({
    selectionMode: 'automatic',
    rng: () => 0.85, // >= 0.5 -> flux
  });
  assert.equal(autoSelection1.model.family, 'nano_banana');
  assert.equal(autoSelection1.model.modelId, 'nano-banana');
  assert.equal(autoSelection2.model.family, 'flux');
  assert.equal(autoSelection2.model.modelId, 'flux-3-klein');
  console.log('✓ 9. Random model selection (Mode A — Automatic) works');

  // --------------------------------------------------------------------------
  // 10. Regenerate with alternate model (Mode C) & async completion verification work
  // --------------------------------------------------------------------------
  const regenSwitchRes = await runStudioImageGeneration({
    restaurant: TEST_RESTAURANT,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    dailyCampaign: fluxRes.updatedCampaign,
    visualPreset: 'Product-focused food visual',
    imageProvider: 'poyo',
    selectionMode: 'regenerate',
    previousModelFamily: 'flux',
    switchModelOnRegenerate: true,
    pollIntervalMs: 5,
    pollTimeoutMs: 500,
  });

  assert.equal(
    regenSwitchRes.asset.modelFamily,
    'nano_banana',
    'Regenerate with switchModelOnRegenerate=true must switch from FLUX to Nano Banana'
  );

  // Also verify that if PoYo is still processing, asset is NOT marked completed until PoYo confirms completion
  let pollCounter = 0;
  __setPoyoTransportForTest({
    submitTask: async ({ modelId }) => ({
      taskId: `poyo-async-${modelId}`,
      status: 'processing',
    }),
    pollTaskStatus: async ({ taskId }) => {
      pollCounter += 1;
      if (pollCounter < 3) {
        return {
          taskId,
          status: 'processing',
          outputUrl: null,
          errorMessage: null,
        };
      }
      return {
        taskId,
        status: 'completed',
        outputUrl: `https://cdn.poyo.ai/generated/${taskId}-final.png`,
        errorMessage: null,
      };
    },
  });

  const pendingGen = await runStudioImageGeneration({
    restaurant: TEST_RESTAURANT,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    dailyCampaign: regenSwitchRes.updatedCampaign,
    visualPreset: 'Product-focused food visual',
    imageProvider: 'poyo',
    selectionMode: 'manual',
    preferredModelFamily: 'flux',
    pollIntervalMs: 10,
    pollTimeoutMs: 15, // Only 1 poll during bounded window -> stays processing
  });

  assert.equal(
    pendingGen.asset.generationStatus,
    'processing',
    'Asset must remain in processing status while PoYo has not confirmed completion'
  );
  assert.equal(
    pendingGen.asset.acceptanceStatus,
    'pending',
    'Asset must NOT be marked accepted while still processing'
  );

  // Now poll via refreshStudioPoyoAssetStatus to transition to completed
  pollCounter = 3;
  const refreshedGen = await refreshStudioPoyoAssetStatus({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    assetId: pendingGen.asset.id,
    dailyCampaignId: regenSwitchRes.updatedCampaign?.id,
  });

  assert.equal(refreshedGen.asset.generationStatus, 'completed');
  assert.equal(refreshedGen.asset.acceptanceStatus, 'accepted');
  assert.ok(refreshedGen.asset.dataUrl.includes('-final.png'));
  console.log('✓ 10. Regenerate with alternate model & strict async completion verification work');

  // --------------------------------------------------------------------------
  // 11. Generated image & Controlled Tamil Text Overlay layer exist in Campaign Preview
  // --------------------------------------------------------------------------
  const previewComponentSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/content-studio/CampaignCreationAndLifecycleSections.tsx'),
    'utf8'
  );
  assert.ok(
    previewComponentSource.includes('Controlled Tamil Text Overlay Layer'),
    'CampaignPreviewSection must include the Controlled Tamil Text Overlay Layer'
  );
  assert.ok(
    previewComponentSource.includes('handleExportCompositeCanvas'),
    'CampaignPreviewSection must include HTML5 Canvas export for the Tamil text overlay composite'
  );
  console.log('✓ 11. Generated image & Controlled Tamil Text Overlay with Canvas export verified in Campaign Preview');

  // --------------------------------------------------------------------------
  // 12. Campaign editing and human approval workflow work
  // --------------------------------------------------------------------------
  let activeCampaign = refreshedGen.updatedCampaign!;
  assert.ok(activeCampaign, 'Expected updated campaign record');

  // Attempt to publish BEFORE approval must be blocked with 403 APPROVAL_REQUIRED
  let unapprovedBlocked = false;
  try {
    await transitionStudioCampaignWorkflow({
      restaurantId: TEST_RESTAURANT.id,
      ownerUid: TEST_OWNER_UID,
      actorUid: TEST_OWNER_UID,
      actorEmail: 'owner@maduraimess.in',
      actorRole: 'owner',
      idToken: 'test-token',
      campaign: activeCampaign,
      action: 'publish',
    });
  } catch (err: any) {
    unapprovedBlocked = err?.code === 'APPROVAL_REQUIRED' && err?.status === 403;
  }
  assert.equal(unapprovedBlocked, true, 'Publishing without human approval must be strictly blocked');

  // Submit for approval -> Approve
  activeCampaign = await transitionStudioCampaignWorkflow({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: TEST_OWNER_UID,
    actorUid: TEST_OWNER_UID,
    actorEmail: 'owner@maduraimess.in',
    actorRole: 'owner',
    idToken: 'test-token',
    campaign: activeCampaign,
    action: 'submit_approval',
  });
  assert.equal(activeCampaign.status, 'Awaiting Approval');

  activeCampaign = await transitionStudioCampaignWorkflow({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: TEST_OWNER_UID,
    actorUid: TEST_OWNER_UID,
    actorEmail: 'owner@maduraimess.in',
    actorRole: 'owner',
    idToken: 'test-token',
    campaign: activeCampaign,
    action: 'approve',
  });
  assert.equal(activeCampaign.status, 'Approved');
  assert.equal(activeCampaign.approvedVersion, activeCampaign.version);

  // Edit after approval must invalidate approval and bump version
  activeCampaign = await updateDailyCampaignDraft({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    existing: activeCampaign,
    patch: {
      headline: 'மதுரை கறி தோசை — இன்றைய ஸ்பெஷல்!',
    },
    painPoints: TEST_PAIN_POINTS,
  });
  assert.equal(
    activeCampaign.approvedVersion,
    null,
    'Editing an approved campaign must invalidate prior approval'
  );
  assert.equal(activeCampaign.status, 'Content Generated');

  // Re-approve updated version
  activeCampaign = await transitionStudioCampaignWorkflow({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: TEST_OWNER_UID,
    actorUid: TEST_OWNER_UID,
    actorEmail: 'owner@maduraimess.in',
    actorRole: 'owner',
    idToken: 'test-token',
    campaign: activeCampaign,
    action: 'approve',
  });
  assert.equal(activeCampaign.status, 'Approved');
  console.log('✓ 12. Campaign editing and human approval workflow work');

  // --------------------------------------------------------------------------
  // 13. Social media publishing and campaign performance tracking work
  // --------------------------------------------------------------------------
  activeCampaign = await transitionStudioCampaignWorkflow({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: TEST_OWNER_UID,
    actorUid: TEST_OWNER_UID,
    actorEmail: 'owner@maduraimess.in',
    actorRole: 'owner',
    idToken: 'test-token',
    campaign: activeCampaign,
    action: 'publish',
    publishChannel: 'Instagram',
    externalPublisher: async ({ channel, campaign }) => ({
      publishedPostUrl: `https://www.instagram.com/p/localboost-${campaign.id}/`,
      providerPostId: `ig_${channel.toLowerCase()}_${campaign.id}`,
    }),
  });
  assert.equal(activeCampaign.status, 'Published');
  assert.ok(activeCampaign.publishedPostUrl?.includes('instagram.com'));

  const perfRecord = await recordCampaignPerformanceMetrics({
    restaurantId: TEST_RESTAURANT.id,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    dailyCampaign: activeCampaign,
    channel: 'Instagram',
    impressions: 4200,
    reach: 3650,
    engagement: 450,
    shares: 62,
    saves: 95,
    clicks: 180,
    leads: 28,
    conversions: 19,
    verifiedAttribution: true,
    attributionNote: 'Verified via MaduraiKariDosa19 POS redemption code',
  });

  assert.equal(perfRecord.conversions, 19);
  assert.equal(perfRecord.verifiedAttribution, true);

  __setAiProviderAdaptersForTest(
    createMockAdapters({
      geminiExec: async () =>
        JSON.stringify({
          learningSummary:
            'Madurai Kari Dosa campaigns with warm banana-leaf visuals and Tamil-first hooks achieved strong engagement and 19 verified conversions.',
          bestPerformingMenuItems: ['Madurai Kari Dosa'],
          bestCampaignAngles: ['Promote best-selling item'],
          bestCaptionStyles: ['Warm conversational Tamil-first hook'],
          bestChannels: ['Instagram'],
          responsiveSegments: ['Families & Evening Dine-In Guests'],
          nextRecommendations: ['Highlight Kumbakonam Degree Filter Coffee morning combo'],
        }),
      openaiExec: async () => '{}',
    })
  );

  const learningSummary = await runPerformanceOptimisationAgent({
    restaurant: TEST_RESTAURANT,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    performanceRecords: [perfRecord],
    dailyCampaignHistory: [activeCampaign],
  });

  assert.ok(learningSummary.bestPerformingMenuItems.includes('Madurai Kari Dosa'));
  console.log('✓ 13. Social media publishing & campaign performance tracking work');

  resetAiProviderAdaptersForTest();
  resetPoyoTransportForTest();
  console.log('\nALL 13 HYBRID CONTENT STUDIO + POYO IMAGE GENERATION ACCEPTANCE TESTS PASSED!');
}

runAcceptanceTests().catch((err) => {
  console.error('Hybrid Content Studio acceptance test failed:', err);
  process.exit(1);
});
