import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildCompetitorBenchmarkSnapshot,
  buildSanitizedCompetitorPromptPayload,
  CompetitorInsightsAgentService,
  getCompetitorAgentModelConfig,
  normalizeCompetitorVerifiedFields,
  validateCompetitorInsightsReport,
  type CompetitorRecordInput,
  type RestaurantBaselineInput,
} from '../src/services/competitor-insights-agent.ts';

function sampleBaseline(): RestaurantBaselineInput {
  return {
    restaurant: {
      id: 101,
      name: 'Paanagam Traditional Kitchen',
      serviceArea: 'Anna Nagar, Chennai',
      cuisineCategories: ['South Indian', 'Traditional Beverages'],
    },
    googleProfile: {
      rating: 4.5,
      reviewCount: 310,
    },
    menuItems: [
      { id: 1, name: 'Ghee Podi Dosa', isSignature: true, isAvailable: true },
      { id: 2, name: 'Traditional Filter Coffee', isSignature: true, isAvailable: true },
      { id: 3, name: 'Millet Pongal Bowl', isSignature: false, isAvailable: true },
    ],
    reviews: [
      { rating: 5, sentiment: 'positive', topics: ['taste', 'coffee'] },
      { rating: 4, sentiment: 'positive', topics: ['ambience'] },
      { rating: 2, sentiment: 'negative', topics: ['parking'] },
    ],
    integrations: [
      { provider: 'google_business', status: 'connected', metadata: {} },
      { provider: 'instagram', status: 'connected', metadata: { instagramHandle: '@paanagam' } },
    ],
    keywords: [{ keyword: 'best south indian breakfast anna nagar' }],
  };
}

function sampleCompetitors(): CompetitorRecordInput[] {
  return [
    {
      id: 501,
      restaurantId: 101,
      name: 'Madras Tiffin House',
      location: 'Anna Nagar West',
      category: 'South Indian Tiffin',
      rating: '4.3',
      reviewCount: 620,
      sentimentSummary:
        'Loved for crispy Ghee Podi Dosa and Mini Tiffin Combo. Call 9876543210 or email manager@example.com for catering. Frequent complaints about weekend wait times.',
      verifiedFields: {
        priceTier: '$$',
        website: 'https://madrastiffin.example.com',
        topPraisedThemes: ['Fast breakfast turnover', 'Crispy dosas'],
        commonComplaints: ['Long weekend wait times', 'No kids combo'],
        popularOfferings: ['Ghee Podi Dosa', 'Mini Tiffin Combo', 'Elaneer Payasam'],
        instagramHandle: 'madrastiffinhouse',
        instagramFollowers: 12400,
        postingFrequency: '4 Reels/week',
        topContentFormats: ['Kitchen Reels', 'Blogger Collabs'],
      },
      lastSnapshotAt: '2026-11-20T09:00:00.000Z',
    },
    {
      id: 502,
      restaurantId: 101,
      name: 'Kovai Heritage Cafe',
      location: 'Kilpauk',
      category: 'South Indian / Coffee',
      rating: '4.7',
      reviewCount: 200,
      sentimentSummary: 'Strong filter coffee and weekend banana leaf lunch.',
      verifiedFields: {
        priceTier: '$$$',
        popularOfferings: ['Filter Coffee', 'Elaneer Payasam'],
        commonComplaints: ['Limited parking'],
      },
      lastSnapshotAt: '2026-11-19T12:00:00.000Z',
    },
  ];
}

test('normalizeCompetitorVerifiedFields sanitizes URLs, deduplicates arrays, and formats handles', () => {
  const normalized = normalizeCompetitorVerifiedFields({
    priceTier: ' $$ ',
    website: 'javascript:alert(1)',
    googleMapsUrl: 'https://maps.google.com/?q=test',
    instagramHandle: '@@LocalEats',
    instagramFollowers: '4,850',
    popularOfferings: 'Ghee Dosa, Rose Milk, ghee dosa',
    commonComplaints: ['Slow service', 'slow service', 'Parking'],
  });

  assert.equal(normalized.priceTier, '$$');
  assert.equal(normalized.website, undefined);
  assert.equal(normalized.googleMapsUrl, 'https://maps.google.com/?q=test');
  assert.equal(normalized.instagramHandle, '@LocalEats');
  assert.equal(normalized.instagramFollowers, 4850);
  assert.deepEqual(normalized.popularOfferings, ['Ghee Dosa', 'Rose Milk']);
  assert.deepEqual(normalized.commonComplaints, ['Slow service', 'Parking']);
});

test('buildCompetitorBenchmarkSnapshot computes deterministic gaps, offering overlap, and missing data honestly', () => {
  const snapshot = buildCompetitorBenchmarkSnapshot(sampleBaseline(), sampleCompetitors());

  assert.equal(snapshot.summary.trackedCompetitorsCount, 2);
  assert.equal(snapshot.summary.avgCompetitorRating, 4.5);
  assert.equal(snapshot.summary.ratingGapVsAvg, 0);
  assert.equal(snapshot.summary.avgCompetitorReviews, 410);
  assert.equal(snapshot.summary.reviewVolumeGapVsAvg, -100);
  assert.equal(snapshot.summary.competitorsWithSocialCount, 1);
  assert.equal(snapshot.summary.avgCompetitorSocialFollowers, 12400);

  const elaneer = snapshot.offeringComparison.find((o) => o.offering === 'Elaneer Payasam');
  assert.ok(elaneer);
  assert.equal(elaneer.competitorCount, 2);
  assert.equal(elaneer.userMenuMatch, 'not_on_menu');

  const gheeDosa = snapshot.offeringComparison.find((o) => o.offering === 'Ghee Podi Dosa');
  assert.ok(gheeDosa);
  assert.equal(gheeDosa.userMenuMatch, 'exact_or_strong');

  // Kovai Heritage Cafe has no social presence recorded — must be reported transparently, never zero-filled
  const kovai = snapshot.competitors.find((c) => c.id === 502);
  assert.ok(kovai);
  assert.equal(kovai.totalSocialFollowers, null);
  assert.equal(kovai.signalCoverage.hasSocial, false);
  assert.ok(snapshot.missingDataSummary.some((m) => m.includes('1 of 2 tracked competitor')));
});

test('buildSanitizedCompetitorPromptPayload scrubs PII before sending to Gemini', () => {
  const baseline = sampleBaseline();
  const comps = sampleCompetitors();
  const benchmark = buildCompetitorBenchmarkSnapshot(baseline, comps);
  const payload = buildSanitizedCompetitorPromptPayload(benchmark, comps, 'comprehensive');
  const serialized = JSON.stringify(payload);

  assert.equal(serialized.includes('manager@example.com'), false);
  assert.equal(serialized.includes('9876543210'), false);
});

test('validateCompetitorInsightsReport rejects malformed or evidence-free payloads', () => {
  const benchmark = buildCompetitorBenchmarkSnapshot(sampleBaseline(), sampleCompetitors());

  assert.throws(
    () => validateCompetitorInsightsReport({ executive_summary: 'Summary only' }, benchmark, 'comprehensive'),
    /actionable recommendation/i
  );

  assert.throws(
    () =>
      validateCompetitorInsightsReport(
        {
          executive_summary: '',
          actionable_recommendations: [
            { title: 'Test', action: 'Do X', evidence: 'Evidence Y' },
          ],
        },
        benchmark,
        'comprehensive'
      ),
    /executive_summary/i
  );
});

test('CompetitorInsightsAgentService runs structured Gemini analysis, caches results, and falls back on 429', async () => {
  const tmpStore = path.join(os.tmpdir(), `localboost-comp-test-${Date.now()}.json`);
  const calls: string[] = [];

  const validJson = JSON.stringify({
    analysis_date: '2026-11-20',
    focus_area: 'comprehensive',
    competitors_analyzed_count: 2,
    competitor_names: ['Madras Tiffin House', 'Kovai Heritage Cafe'],
    data_coverage: {
      profiles_analyzed: 2,
      reviews_analyzed: 2,
      social_profiles_analyzed: 1,
      offerings_analyzed: 2,
      missing_data_notes: ['Kovai Heritage Cafe has no recorded social handles.'],
    },
    executive_summary:
      'Paanagam matches the local 4.5 star average but trails Madras Tiffin House in review volume by 310 reviews.',
    competitive_positioning: {
      overall_standing: 'Competitive on rating, room to grow review velocity and seasonal dessert offerings.',
      rating_position: '4.5★ matches the 4.5★ tracked competitor average.',
      review_volume_position: '310 reviews vs 410 market average (-100 gap).',
      social_presence_position: 'Madras Tiffin House posts 4 Reels/week to 12,400 followers.',
      key_differentiators: ['Millet Pongal Bowl healthy option', 'Connected Google Business Profile'],
    },
    successful_strategies: [
      {
        competitor_name: 'Madras Tiffin House',
        channel: 'social',
        strategy_title: 'High-Frequency Kitchen Reels',
        summary: 'Publishes 4 Reels/week paired with local food blogger collaborations.',
        why_it_works: 'Builds repeat visual discovery for crispy dosas among local families.',
        evidence: '12,400 Instagram followers with 4 Reels/week cadence.',
      },
    ],
    popular_offerings: [
      {
        offering_name: 'Elaneer Payasam',
        competitors_featuring: ['Madras Tiffin House', 'Kovai Heritage Cafe'],
        demand_signal: 'Featured as a popular offering by both tracked local competitors.',
        user_menu_status: 'opportunity_gap',
        recommendation_note: 'Test a weekend traditional Elaneer Payasam special to capture dessert demand.',
      },
    ],
    market_gaps: [
      {
        gap_title: 'Faster Weekend Family Dining & Kids Combo',
        category: 'experience',
        opportunity_summary: 'Competitor guests complain about weekend wait times and missing kids combos.',
        customer_evidence: 'Madras Tiffin House complaints cite long weekend wait times and no kids combo.',
        estimated_effort: 'low',
        strategic_upside: 'Captures weekend family groups seeking quicker service.',
      },
    ],
    actionable_recommendations: [
      {
        id: 'rec_1',
        priority: 'high',
        category: 'Menu & Offerings',
        title: 'Launch Weekend Elaneer Payasam Special',
        action: 'Introduce a limited weekend Elaneer Payasam add-on and highlight it on GBP and Instagram.',
        evidence: 'Both tracked competitors feature Elaneer Payasam while it is currently not on your menu.',
        expected_impact: 'Increases weekend average ticket and closes a visible dessert offering gap.',
        target_channel: 'menu',
        confidence: 'high',
      },
    ],
  });

  const service = new CompetitorInsightsAgentService({
    storePath: tmpStore,
    clientFactory: () => ({
      models: {
        generateContent: async (args: any) => {
          calls.push(args.model);
          if (calls.length === 1) {
            const err: any = new Error('429 RESOURCE_EXHAUSTED');
            err.status = 429;
            throw err;
          }
          return {
            text: validJson,
            usageMetadata: {
              promptTokenCount: 900,
              candidatesTokenCount: 450,
              totalTokenCount: 1350,
            },
          };
        },
      },
    }),
  });

  const prevRetries = process.env.GEMINI_DATA_ANALYST_MAX_RETRIES;
  process.env.GEMINI_DATA_ANALYST_MAX_RETRIES = '1';

  try {
    const first = await service.runCompetitorAnalysis({
      restaurantId: 101,
      baseline: sampleBaseline(),
      competitors: sampleCompetitors(),
      focusArea: 'comprehensive',
    });

    assert.equal(first.envelope.execution.fallbackUsed, true);
    assert.equal(first.envelope.execution.model, 'gemini-3.1-flash-lite');
    assert.equal(first.envelope.execution.cached, false);
    assert.equal(first.envelope.report.popular_offerings[0].offering_name, 'Elaneer Payasam');
    assert.equal(first.envelope.report.market_gaps.length, 1);

    // Second call with identical inputs should hit cache without calling Gemini again
    const callsBeforeCache = calls.length;
    const second = await service.runCompetitorAnalysis({
      restaurantId: 101,
      baseline: sampleBaseline(),
      competitors: sampleCompetitors(),
      focusArea: 'comprehensive',
    });
    assert.equal(second.envelope.execution.cached, true);
    assert.equal(calls.length, callsBeforeCache);
  } finally {
    if (prevRetries === undefined) delete process.env.GEMINI_DATA_ANALYST_MAX_RETRIES;
    else process.env.GEMINI_DATA_ANALYST_MAX_RETRIES = prevRetries;
    if (fs.existsSync(tmpStore)) fs.unlinkSync(tmpStore);
  }
});

test('getCompetitorAgentModelConfig blocks deprecated Gemini 1.5/2.0 models', () => {
  const prevModel = process.env.GEMINI_COMPETITOR_AGENT_MODEL;
  process.env.GEMINI_COMPETITOR_AGENT_MODEL = 'gemini-1.5-pro';
  try {
    const cfg = getCompetitorAgentModelConfig();
    assert.equal(cfg.primaryModel, 'gemini-4-hydrogen');
  } finally {
    if (prevModel === undefined) delete process.env.GEMINI_COMPETITOR_AGENT_MODEL;
    else process.env.GEMINI_COMPETITOR_AGENT_MODEL = prevModel;
  }
});

test('visibilityTrend30d plots user cafe against top 3 nearby coffee shops over 30 days and uses GBP dailyViewsTrend when available', () => {
  const today = new Date();
  const baseUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const dailyViewsTrend = Array.from({ length: 30 }, (_, idx) => {
    const d = new Date(baseUtc - (29 - idx) * 24 * 60 * 60 * 1000);
    return {
      date: d.toISOString().slice(0, 10),
      searchViews: 40 + (idx % 5) * 6,
      mapsViews: 55 + (idx % 4) * 5,
      directionRequests: 6,
      callClicks: 2,
      websiteClicks: 4,
    };
  });

  const baseline = sampleBaseline();
  baseline.restaurant.name = 'Paanagam Café';
  baseline.restaurant.serviceArea = 'Valayapatty, Namakkal';
  baseline.googleProfile = {
    rating: 4.6,
    reviewCount: 340,
    completenessScore: 88,
    performanceMetrics: {
      dataSource: 'google_performance_api',
      searchViewsTotal: dailyViewsTrend.reduce((s, d) => s + d.searchViews, 0),
      mapsViewsTotal: dailyViewsTrend.reduce((s, d) => s + d.mapsViews, 0),
      dailyViewsTrend,
    },
  };

  const competitors: CompetitorRecordInput[] = [
    {
      id: 701,
      restaurantId: 101,
      name: 'Sri Murugan Biryani',
      location: 'Namakkal Town',
      category: 'Biryani & Non-Veg Meals',
      rating: '4.8',
      reviewCount: 1500,
      sentimentSummary: 'Popular biryani spot',
    },
    {
      id: 702,
      restaurantId: 101,
      name: 'Trichy Road Filter Coffee Bar',
      location: 'Valayapatty',
      category: 'Coffee Shop / Cafe',
      rating: '4.5',
      reviewCount: 410,
      sentimentSummary: 'Strong morning filter coffee',
      verifiedFields: { popularOfferings: ['Filter Coffee', 'Vadai'], postingFrequency: '3 posts/week' },
    },
    {
      id: 703,
      restaurantId: 101,
      name: 'Namakkal Roast & Chai',
      location: 'Trichy Main Rd',
      category: 'Cafe & Tea',
      rating: '4.4',
      reviewCount: 280,
      sentimentSummary: 'Highway tea and coffee break',
    },
    {
      id: 704,
      restaurantId: 101,
      name: 'Kovai Degree Coffee',
      location: 'Namakkal',
      category: 'Traditional Coffee Shop',
      rating: '4.3',
      reviewCount: 195,
      sentimentSummary: 'Brass davara coffee',
    },
    {
      id: 705,
      restaurantId: 101,
      name: 'Highway Brews Café',
      location: 'Valayapatty Bypass',
      category: 'Coffee Shop',
      rating: '4.0',
      reviewCount: 90,
      sentimentSummary: 'Quick coffee counter',
    },
  ];

  const snapshot = buildCompetitorBenchmarkSnapshot(baseline, competitors);
  const trend = snapshot.visibilityTrend30d;

  assert.equal(trend.windowDays, 30);
  assert.equal(trend.points.length, 30);
  assert.equal(trend.hasObservedGbpSeries, true);
  assert.equal(trend.coffeeShopMatchCount, 3);
  assert.equal(trend.series.length, 4); // Paanagam Café + Top 3 coffee shops

  const selectedNames = trend.series.map((s) => s.name);
  assert.equal(selectedNames[0], 'Paanagam Café');
  assert.equal(selectedNames.includes('Sri Murugan Biryani'), false);
  assert.equal(selectedNames.includes('Trichy Road Filter Coffee Bar'), true);
  assert.equal(selectedNames.includes('Namakkal Roast & Chai'), true);
  assert.equal(selectedNames.includes('Kovai Degree Coffee'), true);

  const userMeta = trend.series[0];
  assert.equal(userMeta.dataSource, 'google_performance_api');
  assert.equal(
    userMeta.observed30dViewsTotal,
    dailyViewsTrend.reduce((s, d) => s + d.searchViews + d.mapsViews, 0)
  );

  for (const pt of trend.points) {
    assert.ok(pt.userScore >= 0 && pt.userScore <= 100);
    assert.ok(pt.userObservedViews !== null && pt.userObservedViews > 0);
    assert.ok(pt.comp0Score !== null && pt.comp0Score >= 0 && pt.comp0Score <= 100);
    assert.ok(pt.comp1Score !== null && pt.comp1Score >= 0 && pt.comp1Score <= 100);
    assert.ok(pt.comp2Score !== null && pt.comp2Score >= 0 && pt.comp2Score <= 100);
  }
});

test('visibilityTrend30d degrades gracefully when zero competitors are tracked', () => {
  const snapshot = buildCompetitorBenchmarkSnapshot(sampleBaseline(), []);
  assert.equal(snapshot.visibilityTrend30d.points.length, 30);
  assert.equal(snapshot.visibilityTrend30d.series.length, 1);
  assert.equal(snapshot.visibilityTrend30d.series[0].isUserRestaurant, true);
  assert.equal(snapshot.visibilityTrend30d.points[0].comp0Score, null);
  assert.equal(snapshot.visibilityTrend30d.points[0].comp1Score, null);
  assert.equal(snapshot.visibilityTrend30d.points[0].comp2Score, null);
});

