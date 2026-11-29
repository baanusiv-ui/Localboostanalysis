import assert from 'node:assert/strict';
import {
  __setAiProviderAdaptersForTest,
  resetAiProviderAdaptersForTest,
  getAiAdminState,
  updateRestaurantAiConfig,
} from '../src/services/ai-provider.ts';
import {
  clearLocalStudioDbForTest,
  buildMarketingIntelligenceSnapshot,
  runContentStudioReviewFeedbackAnalysis,
  runPainPointIntelligence,
  validateCampaignAgainstPainPoints,
  computeMenuIntelligence,
  enrichMenuIntelligenceWithAi,
  generateDailyRandomCampaign,
  runCampaignStrategyAgent,
  runStudioSocialCaptionAgent,
  runStudioImageGeneration,
  runStudioVideoGeneration,
  updateDailyCampaignDraft,
  transitionStudioCampaignWorkflow,
  recordCampaignPerformanceMetrics,
  runPerformanceOptimisationAgent,
} from '../src/services/content-studio-intelligence.ts';
import type {
  Restaurant,
  MenuItem,
  ReviewItem,
  CustomerFeedbackRecord,
  PosSalesSummary,
  PosProductStat,
  Integration,
} from '../src/lib/api.ts';

const TEST_RESTAURANT_ID = 990011;
const TEST_OWNER_UID = 'owner-user-test-1';

const sampleRestaurant: Restaurant = {
  id: TEST_RESTAURANT_ID,
  organisationId: 1,
  name: 'Paanagam Heritage Kitchen',
  cuisineCategories: ['South Indian Heritage'],
  services: ['Dine-in', 'Takeaway'],
  brandDescription: 'Authentic Mylapore heritage kitchen',
  brandVoice: 'Warm Tamil Heritage & Authentic Hospitality',
  targetCustomers: 'Families & Traditional Food Lovers',
  serviceArea: 'Chennai',
  languages: ['ta', 'en'],
  brandColors: { primary: '#92400e', secondary: '#fef3c7', accent: '#d97706' },
  website: 'https://paanagam.in',
  logoUrl: '',
  coverImageUrl: '',
};

const sampleMenuItems: MenuItem[] = [
  {
    id: 101,
    restaurantId: TEST_RESTAURANT_ID,
    name: 'Nattu Sakkarai Paanagam',
    tamilName: 'நாட்டு சர்க்கரை பானகம்',
    category: 'Signature Drinks',
    description: 'Traditional temple-style cooling beverage made with unrefined cane jaggery, dry ginger, and cardamom.',
    price: '₹120',
    isSignature: true,
    isAvailable: true,
    isSeasonal: true,
    createdAt: new Date(Date.now() - 60 * 86_400_000).toISOString(),
  },
  {
    id: 102,
    restaurantId: TEST_RESTAURANT_ID,
    name: 'Karupatti Mysore Pak',
    tamilName: 'கருப்பட்டி மைசூர் பாகு',
    category: 'Traditional Sweets',
    description: 'Melt-in-mouth palm jaggery gram flour sweet made with pure cow ghee.',
    price: '₹180',
    isSignature: true,
    isAvailable: true,
    isSeasonal: false,
    createdAt: new Date(Date.now() - 5 * 86_400_000).toISOString(),
  },
  {
    id: 103,
    restaurantId: TEST_RESTAURANT_ID,
    name: 'Out Of Stock Elaneer Payasam',
    tamilName: 'இளநீர் பாயசம்',
    category: 'Desserts',
    description: 'Tender coconut dessert.',
    price: '₹210',
    isSignature: false,
    isAvailable: false,
    isSeasonal: false,
    createdAt: new Date(Date.now() - 45 * 86_400_000).toISOString(),
  },
];

const sampleReviews: ReviewItem[] = [
  {
    id: 501,
    restaurantId: TEST_RESTAURANT_ID,
    authorName: 'Anitha Krishnan',
    rating: 5,
    source: 'Google Business',
    comment: 'Authentic Nattu Sakkarai Paanagam and Karupatti Mysore Pak! Best traditional taste and ambience in Chennai. Must try!',
    reviewDate: '2026-11-15',
    sentiment: 'positive',
    topics: ['Taste', 'Ambience'],
    complaintFlag: false,
    replyDraft: '',
    replyStatus: 'draft',
    approvedAt: null,
    publishedAt: null,
  },
  {
    id: 502,
    restaurantId: TEST_RESTAURANT_ID,
    authorName: 'Ramesh Babu',
    rating: 2,
    source: 'Google Business',
    comment: 'Food taste of Nattu Sakkarai Paanagam is great, but waiting time was 35 minutes on Sunday evening and delayed service.',
    reviewDate: '2026-11-16',
    sentiment: 'negative',
    topics: ['Waiting Time', 'Service'],
    complaintFlag: true,
    replyDraft: '',
    replyStatus: 'draft',
    approvedAt: null,
    publishedAt: null,
  },
];

const sampleFeedbacks: CustomerFeedbackRecord[] = [
  {
    id: 601,
    restaurantId: TEST_RESTAURANT_ID,
    customerId: 701,
    guestName: 'Kavitha S',
    source: 'qr_form',
    rating: 4,
    category: 'Food Quality',
    comment: 'Please introduce a combo of Nattu Sakkarai Paanagam with Karupatti Mysore Pak.',
    resolutionStatus: 'open',
    linkedReviewId: null,
    createdAt: new Date().toISOString(),
  },
];

const samplePosSales: PosSalesSummary[] = [
  {
    id: 801,
    restaurantId: TEST_RESTAURANT_ID,
    periodDate: '2026-11-15',
    periodType: 'daily',
    grossSales: 28500,
    discountAmount: 500,
    taxAmount: 1400,
    netSales: 28000,
    orderCount: 95,
    avgOrderValue: 294.74,
    uniqueCustomers: 80,
    repeatCustomers: 36,
    dedupeKey: 'dedupe-sale-801',
    sourceProvider: 'paanagam_pos',
    syncedAt: new Date().toISOString(),
  },
];

const samplePosProducts: PosProductStat[] = [
  {
    id: 901,
    restaurantId: TEST_RESTAURANT_ID,
    externalId: 'pos-prod-901',
    itemName: 'Nattu Sakkarai Paanagam',
    category: 'Signature Drinks',
    unitsSold: 145,
    revenue: 17400,
    avgUnitPrice: 120,
    periodDate: '2026-11-15',
    dedupeKey: 'dedupe-prod-901',
    syncedAt: new Date().toISOString(),
  },
  {
    id: 902,
    restaurantId: TEST_RESTAURANT_ID,
    externalId: 'pos-prod-902',
    itemName: 'Karupatti Mysore Pak',
    category: 'Traditional Sweets',
    unitsSold: 38,
    revenue: 6840,
    avgUnitPrice: 180,
    periodDate: '2026-11-15',
    dedupeKey: 'dedupe-prod-902',
    syncedAt: new Date().toISOString(),
  },
];

const samplePosRecipesBom = [
  {
    id: 1001,
    restaurantId: TEST_RESTAURANT_ID,
    menuItemId: 101,
    itemName: 'Nattu Sakkarai Paanagam',
    portionYieldCount: 1,
    ingredients: [
      { ingredientId: 'ing-jaggery', ingredientName: 'Nattu Sakkarai', quantity: 1, unitCost: 24 },
      { ingredientId: 'ing-spices', ingredientName: 'Dry Ginger & Cardamom', quantity: 1, unitCost: 12 },
    ],
  },
];

function createMockAdapters(options?: { failPrimaryWith?: number }) {
  const calls = { gemini: 0, openai: 0 };

  const buildMockJson = (userPrompt: string, systemPrompt: string): string => {
    const combined = `${systemPrompt}\n${userPrompt}`;

    if (combined.includes('Positive dimensions taxonomy:')) {
      return JSON.stringify({
        overallSentiment: 'Mixed',
        executiveSummary: 'Guests strongly praise Nattu Sakkarai Paanagam and Karupatti Mysore Pak, while noting Sunday evening waiting time.',
        positiveThemes: [
          {
            dimension: 'Taste',
            frequency: 2,
            trend: 'rising',
            summary: 'High praise for authentic Nattu Sakkarai Paanagam and Karupatti Mysore Pak.',
            supportingIds: [501, 601],
          },
        ],
        negativeThemes: [
          {
            dimension: 'Delayed service',
            frequency: 1,
            severity: 'high',
            trend: 'stable',
            summary: '35-minute wait reported during peak Sunday dinner service.',
            supportingIds: [502],
          },
        ],
        customerIntent: {
          appreciates: ['Authentic unrefined jaggery flavours', 'Traditional Mylapore ambience'],
          expects: ['Faster peak-hour beverage counter dispatch'],
          dislikes: ['Weekend evening queue wait time'],
          repeatVisitDrivers: ['Nattu Sakkarai Paanagam freshness'],
          purchaseBlockers: ['Sunday evening waiting time'],
        },
        recurringComplaints: ['35-minute Sunday evening wait time (Review #502)'],
        businessImprovements: ['Add a dedicated express beverage token counter on Sunday evenings.'],
        marketingOpportunities: ['Promote relaxed weekday afternoon Paanagam & Karupatti Mysore Pak hours.'],
      });
    }

    if (combined.includes('Identify up to Top 5 pain points')) {
      return JSON.stringify({
        topPainPoints: [
          {
            title: 'Sunday Evening Waiting Time & Service Delay',
            category: 'Waiting time',
            description: 'Guests experienced a 35-minute wait during Sunday evening rush.',
            supportingReviewIds: [502],
            supportingFeedbackIds: [],
            evidenceQuotes: ['waiting time was 35 minutes on Sunday evening and delayed service'],
            occurrenceCount: 1,
            affectedSegment: 'Weekend Family Diners',
            businessImpact: 'Risk of walk-outs during peak Sunday dinner hours.',
            severity: 'high',
            operationalImprovement: 'Prepare chilled Paanagam batches prior to 6 PM on Sundays and add an express takeaway counter.',
            promotionalOpportunity: 'Invite guests for peaceful weekday afternoon heritage refreshment hours (3 PM - 6 PM).',
            suggestedCampaignMessage: 'Enjoy calm afternoon heritage hospitality with freshly brewed Nattu Sakkarai Paanagam.',
            blockedClaims: ['fastest service', 'zero wait', 'instant service'],
          },
        ],
        topExpectations: ['Authentic traditional jaggery taste', 'Predictable dining wait times'],
        topPreferences: ['Nattu Sakkarai Paanagam', 'Karupatti Mysore Pak'],
        topPurchaseMotivations: ['Chemical-free traditional sweeteners', 'Authentic Mylapore culinary craft'],
        frequentlyRequestedItems: ['Nattu Sakkarai Paanagam + Karupatti Mysore Pak combo'],
        dissatisfiedProducts: [],
        priceSensitivitySummary: 'Strong perceived value at ₹120–₹180 price points.',
        serviceConcernsSummary: 'Sunday evening peak queue needs operational streamlining before making speed claims.',
      });
    }

    if (combined.includes('Provide portfolioSummary')) {
      return JSON.stringify({
        portfolioSummary: 'Nattu Sakkarai Paanagam leads velocity with a verified 70% gross margin, while Karupatti Mysore Pak is a high-potential new sweet.',
        comboOpportunities: [
          {
            items: ['Nattu Sakkarai Paanagam', 'Karupatti Mysore Pak'],
            rationale: 'Directly requested by guests in QR feedback #601.',
            targetSegment: 'Traditional Food Lovers',
          },
        ],
        itemAngles: [
          {
            menuItemId: 101,
            recommendedAngle: 'Temple-style cooling jaggery refreshment crafted fresh every morning.',
            bestChannel: 'Instagram',
          },
          {
            menuItemId: 102,
            recommendedAngle: 'Warm palm jaggery Mysore Pak made with pure cow ghee.',
            bestChannel: 'WhatsApp',
          },
        ],
      });
    }

    if (combined.includes('Create an execution-ready multi-channel strategy')) {
      return JSON.stringify({
        strategyTitle: 'Mylapore Heritage Jaggery Spotlight',
        positioningStatement: 'Celebrate authentic unrefined cane & palm jaggery delicacies crafted fresh daily.',
        messagingPillars: ['100% Unrefined Nattu Sakkarai & Karupatti', 'Authentic Temple-Style Preparation'],
        channelPlan: [
          {
            channel: 'Instagram',
            format: 'Carousel & Reel',
            postingWindow: '3:30 PM IST',
            rationale: 'Captures afternoon refreshment cravings.',
          },
        ],
        operationalGuardrails: ['Never claim fastest service or zero wait while Sunday wait pain point is open.'],
        kpiTargets: ['15% increase in afternoon dine-in inquiries'],
      });
    }

    if (combined.includes('Selected Available Menu Item:')) {
      return JSON.stringify({
        marketingAngle: 'Authentic temple-style Nattu Sakkarai refreshment crafted with dry ginger and cardamom.',
        headline: 'Pure Nattu Sakkarai Paanagam — Mylapore Heritage in Every Sip',
        tamilCaption:
          'மயிலாப்பூர் பாரம்பரிய சுவையுடன் சுத்தமான நாட்டு சர்க்கரை, சுக்கு மற்றும் ஏலக்காய் சேர்த்து தயாரிக்கப்பட்ட பானகம்! இன்றே சுவைத்து மகிழுங்கள்.',
        englishCaption:
          'Savour authentic temple-style Nattu Sakkarai Paanagam crafted with unrefined cane jaggery, crushed dry ginger, and green cardamom at Paanagam Heritage Kitchen, Chennai.',
        hashtags: ['#Paanagam', '#ChennaiFoodies', '#MylaporeEats', '#NattuSakkarai'],
        cta: 'Visit Paanagam Heritage Kitchen in Mylapore today for a fresh glass!',
        visualStyle: 'Warm natural sunlight over a traditional brass tumbler on a banana leaf',
        imagePrompt:
          'Close-up editorial food photography of South Indian Nattu Sakkarai Paanagam in a brass tumbler garnished with cardamom and tulsi leaves on a fresh banana leaf',
        videoPrompt:
          '15-second vertical reel showing cane jaggery dissolving, dry ginger crush, pouring chilled Paanagam into brass tumbler',
        recommendedChannels: ['Instagram', 'WhatsApp', 'Google Business'],
      });
    }

    if (combined.includes('Caption Studio')) {
      return JSON.stringify({
        headline: 'Fresh Nattu Sakkarai Paanagam in Mylapore',
        tamilCaption:
          'சுத்தமான நாட்டு சர்க்கரை மற்றும் ஏலக்காய் மணத்துடன் பாரம்பரிய பானகம் தயார்! இன்றே வருகை தாருங்கள்.',
        englishCaption:
          'Freshly prepared Nattu Sakkarai Paanagam infused with dry ginger and cardamom awaits you in Mylapore.',
        hashtags: ['#Paanagam', '#ChennaiEats', '#SouthIndianTradition'],
        cta: 'Drop by this afternoon or message us on WhatsApp!',
      });
    }

    if (combined.includes('Video Format:')) {
      return JSON.stringify({
        script:
          'சுத்தமான நாட்டு சர்க்கரை, சுக்கு, ஏலக்காய் சேர்த்த பாரம்பரிய பானகம்! Experience authentic Mylapore Nattu Sakkarai Paanagam today.',
        voiceoverLanguage: 'ta',
        scenes: [
          {
            sceneNumber: 1,
            visual: 'Close-up of unrefined Nattu Sakkarai, dry ginger, and green cardamom pods on brass plate.',
            overlayText: '100% சுத்தமான நாட்டு சர்க்கரை',
            durationSec: 4,
          },
          {
            sceneNumber: 2,
            visual: 'Slow-motion pour of golden amber Paanagam into a frosted brass tumbler.',
            overlayText: 'பாரம்பரிய செய்முறை',
            durationSec: 4,
          },
          {
            sceneNumber: 3,
            visual: 'Garnishing with fresh tulsi leaves and crushed cardamom.',
            overlayText: 'இயற்கையான புத்துணர்ச்சி',
            durationSec: 4,
          },
          {
            sceneNumber: 4,
            visual: 'Served at Paanagam Heritage Kitchen in Mylapore with warm hospitality.',
            overlayText: 'இன்றே வருகை தாருங்கள்!',
            durationSec: 4,
          },
        ],
      });
    }

    if (combined.includes('Verified Campaign Performance Records:')) {
      return JSON.stringify({
        learningSummary:
          'Nattu Sakkarai Paanagam drives the highest saves and shares on Instagram when paired with Tamil-first heritage storytelling.',
        bestPerformingMenuItems: ['Nattu Sakkarai Paanagam'],
        bestCampaignAngles: ['Authentic temple-style jaggery craft'],
        bestCaptionStyles: ['Tamil-first cultural storytelling followed by English'],
        bestChannels: ['Instagram', 'WhatsApp'],
        responsiveSegments: ['Families & Traditional Food Lovers'],
        nextRecommendations: ['Feature Karupatti Mysore Pak alongside Nattu Sakkarai Paanagam next week.'],
      });
    }

    return JSON.stringify({ status: 'ok' });
  };

  const geminiAdapter = {
    provider: 'gemini' as const,
    defaultModel: 'gemini-4-hydrogen',
    isConfigured: () => true,
    execute: async (req: any) => {
      calls.gemini += 1;
      if (options?.failPrimaryWith) {
        const err: any = new Error(`Simulated Gemini HTTP ${options.failPrimaryWith} service failure`);
        err.status = options.failPrimaryWith;
        throw err;
      }
      return {
        text: buildMockJson(req.userPrompt, req.systemPrompt),
        model: req.model || 'gemini-4-hydrogen',
        inputTokens: 210,
        outputTokens: 260,
        totalTokens: 470,
      };
    },
    generateImage: async (req: any) => {
      calls.gemini += 1;
      return {
        dataUrl:
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        model: req.model || 'gemini-3.1-flash-lite-image',
        totalTokens: 120,
      };
    },
  };

  const openaiAdapter = {
    provider: 'openai' as const,
    defaultModel: 'gpt-4o-mini',
    isConfigured: () => true,
    execute: async (req: any) => {
      calls.openai += 1;
      return {
        text: buildMockJson(req.userPrompt, req.systemPrompt),
        model: req.model || 'gpt-4o-mini',
        inputTokens: 220,
        outputTokens: 270,
        totalTokens: 490,
      };
    },
  };

  return { geminiAdapter, openaiAdapter, calls };
}

export async function runContentStudioAcceptanceTests() {
  console.log('=== Starting Central AI Provider & Intelligent Content Studio Acceptance Suite ===');
  clearLocalStudioDbForTest();

  // 1. Marketing Intelligence Engine (Connected Data Only — Zero vs Unavailable)
  const integrations: Integration[] = [
    {
      id: 1,
      restaurantId: TEST_RESTAURANT_ID,
      provider: 'google_business',
      accountIdentity: 'Google Business Profile',
      status: 'connected',
      permissions: ['business.manage'],
      lastSyncAt: new Date().toISOString(),
      tokenExpiresAt: null,
      metadata: {},
    },
    {
      id: 2,
      restaurantId: TEST_RESTAURANT_ID,
      provider: 'pos',
      accountIdentity: 'Paanagam POS (Read-Only)',
      status: 'connected',
      permissions: ['pos.readonly'],
      lastSyncAt: new Date().toISOString(),
      tokenExpiresAt: null,
      metadata: {},
    },
  ];

  const snapshot = buildMarketingIntelligenceSnapshot({
    restaurant: sampleRestaurant,
    integrations,
    menuItems: sampleMenuItems,
    reviews: sampleReviews,
    reviewAnalyses: [],
    customerFeedbacks: sampleFeedbacks,
    customers: [{ id: 1, visitsCount: 3, status: 'active' }, { id: 2, visitsCount: 1, status: 'active' }],
    customerSegments: [{ id: 1, name: 'Repeat Heritage Guests', memberCount: 1 }],
    posSalesSummaries: samplePosSales,
    posProductStats: samplePosProducts,
    posRecipesBom: samplePosRecipesBom,
    posPurchaseLots: [],
    campaigns: [],
    contentItems: [],
    competitors: [], // 0 competitors connected -> must be unavailable (null recordCount)
    performanceRecords: [],
    painPoints: [],
    feedbackAnalysis: null,
  });

  assert.ok(snapshot.intelligenceScore > 0 && snapshot.intelligenceScore <= 100);
  const compSource = snapshot.sources.find((s) => s.sourceKey === 'competitors')!;
  assert.equal(compSource.connected, false);
  assert.equal(compSource.recordCount, null, 'Disconnected competitor source must return null recordCount, not 0');
  const posSource = snapshot.sources.find((s) => s.sourceKey === 'pos_sales')!;
  assert.equal(posSource.connected, true);
  assert.equal(snapshot.repeatCustomerSummary.repeatRatePct, 50);
  console.log('[PASS] 1. Marketing Intelligence Engine distinguishes unavailable (null) vs 0 & synthesises connected data.');

  // 2. Central AI Provider: Gemini Primary + Automatic OpenAI Fallback on 503
  const fallbackMocks = createMockAdapters({ failPrimaryWith: 503 });
  __setAiProviderAdaptersForTest({
    gemini: fallbackMocks.geminiAdapter,
    openai: fallbackMocks.openaiAdapter,
  });

  await updateRestaurantAiConfig({
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    primaryProvider: 'gemini',
    fallbackEnabled: true,
  });

  const feedbackAnalysis = await runContentStudioReviewFeedbackAnalysis({
    restaurant: sampleRestaurant,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    reviews: sampleReviews,
    customerFeedbacks: sampleFeedbacks,
    menuItems: sampleMenuItems,
  });

  assert.ok(fallbackMocks.calls.gemini >= 1, 'Gemini primary must be attempted first');
  assert.equal(fallbackMocks.calls.openai, 1, 'OpenAI alternate provider must execute automatically on 503');
  assert.equal(feedbackAnalysis.provider, 'openai');
  assert.equal(feedbackAnalysis.fallbackUsed, true);
  assert.ok(feedbackAnalysis.positiveThemes.length > 0);
  assert.ok(feedbackAnalysis.negativeThemes.some((t) => t.dimension === 'Delayed service'));
  console.log('[PASS] 2. Central AI Provider Gemini -> OpenAI automatic fallback & Review/Feedback AI Analysis verified.');

  // Switch to healthy Gemini primary for remaining tests
  const primaryMocks = createMockAdapters();
  __setAiProviderAdaptersForTest({
    gemini: primaryMocks.geminiAdapter,
    openai: primaryMocks.openaiAdapter,
  });

  // 3. Customer Pain Point Intelligence & Operational Honesty / Anti-Deception Guard
  const painPointSummary = await runPainPointIntelligence({
    restaurant: sampleRestaurant,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    reviews: sampleReviews,
    customerFeedbacks: sampleFeedbacks,
    customerSegments: [{ id: 1, name: 'Repeat Heritage Guests', memberCount: 12 }],
    menuItems: sampleMenuItems,
  });

  assert.equal(painPointSummary.painPoints.length, 1);
  const waitPainPoint = painPointSummary.painPoints[0];
  assert.deepEqual(waitPainPoint.supportingReviewIds, [502]);
  assert.ok(waitPainPoint.operationalImprovement.includes('Prepare chilled Paanagam'));
  assert.ok(waitPainPoint.promotionalOpportunity.includes('weekday afternoon'));

  const deceptiveCheck = validateCampaignAgainstPainPoints({
    textFields: ['Visit us today for the fastest service and zero wait in Chennai!'],
    painPoints: painPointSummary.painPoints,
    offerDetails: '',
  });
  assert.equal(deceptiveCheck.passed, false, 'Must block deceptive fastest service / zero wait claims');

  const unverifiedOfferCheck = validateCampaignAgainstPainPoints({
    textFields: ['Enjoy flat 50% off on all drinks today!'],
    painPoints: painPointSummary.painPoints,
    offerDetails: '',
  });
  assert.equal(unverifiedOfferCheck.passed, false, 'Must block unapproved discount claims when offerDetails is empty');
  console.log('[PASS] 3 & 4. Customer Pain Point Intelligence & Anti-Deception Guardrails verified.');

  // 4. Menu Intelligence Engine (8 classifications, verified BOM margin vs null, unavailable item exclusion)
  const menuIntel = computeMenuIntelligence({
    restaurantId: TEST_RESTAURANT_ID,
    menuItems: sampleMenuItems,
    posProductStats: samplePosProducts,
    posRecipesBom: samplePosRecipesBom,
    posPurchaseLots: [],
    reviews: sampleReviews,
    customerFeedbacks: sampleFeedbacks,
    dailyCampaignHistory: [],
    campaigns: [],
    cooldownDays: 7,
  });

  const paanagamItem = menuIntel.items.find((i) => i.menuItemId === 101)!;
  const mysorePakItem = menuIntel.items.find((i) => i.menuItemId === 102)!;
  const unavailableItem = menuIntel.items.find((i) => i.menuItemId === 103)!;

  assert.equal(paanagamItem.marginVerified, true);
  assert.equal(paanagamItem.grossMarginPct, 70, ' ₹120 price with ₹36 BOM cost must equal 70% gross margin');
  assert.ok(paanagamItem.buckets.includes('Best Sellers'));
  assert.ok(paanagamItem.buckets.includes('High Margin'));
  assert.equal(paanagamItem.eligibleForPromotion, true);

  assert.equal(mysorePakItem.marginVerified, false);
  assert.equal(mysorePakItem.grossMarginPct, null, 'Missing BOM recipe must yield null grossMarginPct, never fabricated');
  assert.ok(mysorePakItem.buckets.includes('New Items'));

  assert.equal(unavailableItem.isAvailable, false);
  assert.equal(unavailableItem.eligibleForPromotion, false, 'Unavailable menu items must never be eligible for promotion');

  const enrichedMenu = await enrichMenuIntelligenceWithAi({
    restaurant: sampleRestaurant,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    classifiedItems: menuIntel.items,
  });
  assert.ok(enrichedMenu.comboOpportunities.length > 0);
  console.log('[PASS] 5. Menu Intelligence Engine (8 classifications, BOM margins, availability exclusion) verified.');

  // 5. Daily Random Campaign Generator (Weighted random, cooldown anti-repetition, blocks unavailable item, Tamil-first)
  await assert.rejects(
    async () =>
      generateDailyRandomCampaign({
        restaurant: sampleRestaurant,
        ownerUid: TEST_OWNER_UID,
        idToken: 'test-token',
        preferredMenuItemId: 103, // Unavailable item
        menuIntelligenceItems: menuIntel.items,
        dailyCampaignHistory: [],
        painPoints: painPointSummary.painPoints,
        customerSegments: [{ id: 1, name: 'Repeat Heritage Guests' }],
      }),
    (err: any) => err?.code === 'MENU_ITEM_UNAVAILABLE'
  );

  const dailyCampaign = await generateDailyRandomCampaign({
    restaurant: sampleRestaurant,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    cooldownDays: 7,
    menuIntelligenceItems: menuIntel.items,
    dailyCampaignHistory: [],
    painPoints: painPointSummary.painPoints,
    customerSegments: [{ id: 1, name: 'Repeat Heritage Guests' }],
    rng: () => 0.1,
  });

  assert.ok(dailyCampaign.id > 0);
  assert.notEqual(dailyCampaign.selectedMenuItemId, 103);
  assert.match(dailyCampaign.tamilCaption, /[\u0B80-\u0BFF]/, 'Primary Tamil caption must contain Tamil Unicode script');
  assert.ok(dailyCampaign.englishCaption.length > 20, 'Secondary English caption must be present');
  assert.equal(dailyCampaign.status, 'Content Generated');
  assert.equal(dailyCampaign.antiDeceptionPassed, true);
  console.log('[PASS] 6 & 7. Daily Random Campaign Generator + Primary Tamil & Secondary English Captions verified.');

  // 6. Separate AI Content Workflows (Strategy, Social Captions, Image Generation, Video Storyboard)
  const withStrategy = await runCampaignStrategyAgent({
    restaurant: sampleRestaurant,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    dailyCampaign,
    painPoints: painPointSummary.painPoints,
    customerSegments: [{ id: 1, name: 'Repeat Heritage Guests' }],
    learningSummary: null,
  });
  assert.ok(withStrategy.strategyPlan?.strategyTitle);

  const socialCaptions = await runStudioSocialCaptionAgent({
    restaurant: sampleRestaurant,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    menuItem: paanagamItem,
    channel: 'Instagram',
    objective: dailyCampaign.objective,
    painPoints: painPointSummary.painPoints,
  });
  assert.match(socialCaptions.tamilCaption, /[\u0B80-\u0BFF]/);

  const imageGen = await runStudioImageGeneration({
    restaurant: sampleRestaurant,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    dailyCampaign: withStrategy,
    visualPreset: 'Product-focused food visual',
    aspectRatio: '1:1',
    imageProvider: 'gemini',
  });
  assert.ok(
    imageGen.asset.dataUrl.startsWith('data:image/') || imageGen.asset.dataUrl.startsWith('/api/media/'),
    'Image asset must have a verified image payload URL'
  );

  const videoGen = await runStudioVideoGeneration({
    restaurant: sampleRestaurant,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    dailyCampaign: imageGen.updatedCampaign,
    videoType: 'Short-form Reels',
    voiceoverLanguage: 'ta',
  });
  assert.equal(videoGen.videoBrief?.scenes?.length, 4);
  assert.ok(videoGen.videoBrief?.renderProviderStatus?.includes('Storyboard Generated'));
  console.log('[PASS] 8. Separate Strategy, Social Caption, Image Asset, and Video Storyboard workflows verified.');

  // 7. Campaign Approval & Publishing Lifecycle + Owner/Manager RBAC + Edit Invalidation
  const activeDraft = videoGen.updatedCampaign!;

  // Operator cannot approve
  await assert.rejects(
    async () =>
      transitionStudioCampaignWorkflow({
        restaurantId: TEST_RESTAURANT_ID,
        ownerUid: TEST_OWNER_UID,
        actorUid: 'op-1',
        actorEmail: 'operator@paanagam.in',
        actorRole: 'operator',
        idToken: 'test-token',
        campaign: activeDraft,
        action: 'approve',
      }),
    (err: any) => err?.status === 403
  );

  const awaitingApproval = await transitionStudioCampaignWorkflow({
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
    actorUid: 'op-1',
    actorEmail: 'operator@paanagam.in',
    actorRole: 'operator',
    idToken: 'test-token',
    campaign: activeDraft,
    action: 'submit_approval',
  });
  assert.equal(awaitingApproval.status, 'Awaiting Approval');

  const approvedV1 = await transitionStudioCampaignWorkflow({
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
    actorUid: TEST_OWNER_UID,
    actorEmail: 'psivakumar1974@gmail.com',
    actorRole: 'owner',
    idToken: 'test-token',
    campaign: awaitingApproval,
    action: 'approve',
  });
  assert.equal(approvedV1.status, 'Approved');
  assert.equal(approvedV1.approvedVersion, 1);

  // Editing an Approved campaign MUST invalidate prior approval and bump version to 2
  const editedV2 = await updateDailyCampaignDraft({
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    existing: approvedV1,
    patch: {
      englishCaption:
        'Updated English caption: Enjoy authentic temple-style Nattu Sakkarai Paanagam crafted fresh every morning in Mylapore!',
    },
    painPoints: painPointSummary.painPoints,
  });
  assert.equal(editedV2.version, 2, 'Edit must increment version');
  assert.equal(editedV2.approvedVersion, null, 'Edit must reset approvedVersion to null');
  assert.equal(editedV2.status, 'Content Generated', 'Edit must invalidate Approved status');

  // Publishing unapproved v2 must be blocked with 403 APPROVAL_REQUIRED
  await assert.rejects(
    async () =>
      transitionStudioCampaignWorkflow({
        restaurantId: TEST_RESTAURANT_ID,
        ownerUid: TEST_OWNER_UID,
        actorUid: TEST_OWNER_UID,
        actorEmail: 'psivakumar1974@gmail.com',
        actorRole: 'owner',
        idToken: 'test-token',
        campaign: editedV2,
        action: 'publish',
      }),
    (err: any) => err?.code === 'APPROVAL_REQUIRED'
  );

  // Re-approve v2 and verify publishing without a connected social channel fails honestly (never fabricates URLs)
  const approvedV2 = await transitionStudioCampaignWorkflow({
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
    actorUid: TEST_OWNER_UID,
    actorEmail: 'psivakumar1974@gmail.com',
    actorRole: 'owner',
    idToken: 'test-token',
    campaign: editedV2,
    action: 'approve',
  });

  await assert.rejects(
    async () =>
      transitionStudioCampaignWorkflow({
        restaurantId: TEST_RESTAURANT_ID,
        ownerUid: TEST_OWNER_UID,
        actorUid: TEST_OWNER_UID,
        actorEmail: 'psivakumar1974@gmail.com',
        actorRole: 'owner',
        idToken: 'test-token',
        campaign: approvedV2,
        action: 'publish',
        integrations: [],
      }),
    (err: any) => err?.code === 'CHANNEL_NOT_CONNECTED'
  );

  // Verify publishing succeeds when a verified externalPublisher adapter is provided
  const publishedV2 = await transitionStudioCampaignWorkflow({
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
    actorUid: TEST_OWNER_UID,
    actorEmail: 'psivakumar1974@gmail.com',
    actorRole: 'owner',
    idToken: 'test-token',
    campaign: approvedV2,
    action: 'publish',
    externalPublisher: async () => ({
      publishedPostUrl: 'https://www.instagram.com/p/PaanagamRealPost123/',
      providerPostId: 'ig_media_98765',
    }),
  });
  assert.equal(publishedV2.status, 'Published');
  assert.equal(publishedV2.publishedPostUrl, 'https://www.instagram.com/p/PaanagamRealPost123/');
  console.log('[PASS] 9. Campaign Approval RBAC, Edit Approval Invalidation, and Anti-Fake Publishing verified.');

  // 8. Campaign Performance Tracking & Closed-Loop Learning
  const perfRecord = await recordCampaignPerformanceMetrics({
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    dailyCampaign: publishedV2,
    channel: 'Instagram',
    reach: 2800,
    impressions: 3600,
    engagement: 410,
    shares: 64,
    saves: 112,
    clicks: 95,
    profileVisits: 78,
    leads: 18,
    conversions: 12,
    verifiedAttribution: false, // Unverified conversions must be stripped to null
  });
  assert.equal(perfRecord.conversions, null, 'Unverified conversions must be null when verifiedAttribution is false');

  const learningSummary = await runPerformanceOptimisationAgent({
    restaurant: sampleRestaurant,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
    performanceRecords: [perfRecord],
    dailyCampaignHistory: [publishedV2],
  });
  assert.ok(learningSummary.bestPerformingMenuItems.includes('Nattu Sakkarai Paanagam'));

  const aiAdmin = await getAiAdminState({
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
    idToken: 'test-token',
  });
  assert.ok(aiAdmin.telemetry.totalRuns > 0, 'Central AI Provider telemetry must record all AI runs');
  console.log('[PASS] 10. Campaign Performance Learning Loop & Central AI Provider Telemetry verified.');

  resetAiProviderAdaptersForTest();
  clearLocalStudioDbForTest();
  console.log('=== ALL 10 ACCEPTANCE TEST GROUPS PASSED ===');
}

runContentStudioAcceptanceTests().catch((err) => {
  console.error('Content Studio Acceptance Test Failed:', err);
  process.exit(1);
});
