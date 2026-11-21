import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCompetitorSnapshot,
  buildDeterministicDataIntelligence,
  buildGbpMetricsSnapshot,
  buildInternalDataSnapshot,
  buildReviewsMetricsSnapshot,
  computePercentDelta,
  fetchGa4Metrics,
  fetchMetaInsights,
  resolveDateWindow,
  resolveGa4Credentials,
  scrubPiiForGemini,
  type FetchLike,
} from '../src/services/data-intelligence-connectors.ts';
import {
  computeSchedulePeriodKey,
  GeminiDataAnalystService,
  getGeminiAnalystModelConfig,
  validateGeminiAnalysisOutput,
  type GeminiInvokerLike,
} from '../src/services/gemini-data-analyst.ts';
import { decryptCredential, encryptCredential } from '../src/lib/crypto.ts';

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// =============================================================================
// TEST 1: Real GA4 Data API v1beta Payload Parsing & Search Console Separation
// =============================================================================
test('1. GA4 connector parses real Data API v1beta payloads accurately and never claims GSC rankings', async () => {
  const dateWindow = resolveDateWindow({
    preset: 'custom',
    startDate: '2026-10-01',
    endDate: '2026-10-30',
  });

  const mockFetch: FetchLike = async (_url, init) => {
    const body = JSON.parse(String(init?.body || '{}'));
    const dims = (body.dimensions || []).map((d: any) => d.name);

    if (dims.length === 0) {
      return makeJsonResponse({
        rows: [
          {
            dimensionValues: [{ value: 'current' }],
            metricValues: [
              { value: '1200' },
              { value: '1800' },
              { value: '0.642' },
              { value: '90' },
            ],
          },
          {
            dimensionValues: [{ value: 'prior' }],
            metricValues: [
              { value: '1000' },
              { value: '1500' },
              { value: '0.600' },
              { value: '75' },
            ],
          },
        ],
      });
    }
    if (dims[0] === 'date') {
      return makeJsonResponse({
        rows: [
          {
            dimensionValues: [{ value: '20261001' }, { value: 'Organic Search' }],
            metricValues: [{ value: '45' }, { value: '62' }, { value: '4' }],
          },
          {
            dimensionValues: [{ value: '20261001' }, { value: 'Direct' }],
            metricValues: [{ value: '20' }, { value: '25' }, { value: '1' }],
          },
        ],
      });
    }
    if (dims[0] === 'sessionDefaultChannelGroup') {
      return makeJsonResponse({
        rows: [
          {
            dimensionValues: [{ value: 'Organic Search' }, { value: 'current' }],
            metricValues: [{ value: '950' }, { value: '680' }, { value: '52' }],
          },
          {
            dimensionValues: [{ value: 'Organic Search' }, { value: 'prior' }],
            metricValues: [{ value: '800' }, { value: '590' }, { value: '40' }],
          },
          {
            dimensionValues: [{ value: 'Direct' }, { value: 'current' }],
            metricValues: [{ value: '500' }, { value: '380' }, { value: '20' }],
          },
        ],
      });
    }
    // Landing pages
    return makeJsonResponse({
      rows: [
        {
          dimensionValues: [{ value: '/menu' }],
          metricValues: [{ value: '720' }, { value: '510' }, { value: '0.715' }, { value: '38' }],
        },
      ],
    });
  };

  const ga4 = await fetchGa4Metrics({
    credentials: { propertyId: '412345678', accessToken: 'ya29.test-token' },
    dateWindow,
    fetchImpl: mockFetch,
  });

  assert.equal(ga4.connected, true);
  assert.equal(ga4.searchConsoleConnected, false);
  assert.match(ga4.searchConsoleNote, /Search Console/i);
  assert.equal(ga4.current.totalUsers, 1200);
  assert.equal(ga4.current.sessions, 1800);
  assert.equal(ga4.current.organicSessions, 950);
  assert.equal(ga4.current.engagementRatePct, 64.2);
  assert.equal(ga4.current.conversions, 90);
  assert.equal(ga4.deltas.usersPct, 20);
  assert.equal(ga4.deltas.organicSessionsPct, 18.8);
  assert.equal(ga4.landingPages[0].path, '/menu');
  assert.equal(ga4.dailySeries[0].date, '2026-10-01');
  assert.equal(ga4.dailySeries[0].users, 65);
  assert.equal(ga4.dailySeries[0].organicSessions, 62);
});

// =============================================================================
// TEST 2: Real Google Business Profile Payload Extraction
// =============================================================================
test('2. GBP snapshot extracts verified profile performance, interactions, and audit gaps accurately', () => {
  const dateWindow = resolveDateWindow({ preset: '30d' });
  const gbp = buildGbpMetricsSnapshot({
    googleProfile: {
      isVerifiedSource: true,
      placeName: 'Paanagam Traditional Cafe',
      completenessScore: 84,
      lastAuditAt: '2026-10-30T10:00:00.000Z',
      performanceMetrics: {
        searchViews: 3200,
        mapsViews: 1800,
        websiteClicks: 240,
        calls: 110,
        directionRequests: 350,
        priorTotalViews: 4000,
        priorTotalInteractions: 560,
      },
      auditChecks: [
        { label: 'Menu Photos', passed: true },
        { label: 'Weekly GBP Posts', passed: false },
      ],
    },
    googleIntegration: { status: 'connected', lastSyncAt: '2026-10-30T10:00:00.000Z' },
    reviews: [
      { rating: 5, source: 'Google' },
      { rating: 4, source: 'Google' },
    ],
    dateWindow,
  });

  assert.equal(gbp.connected, true);
  assert.equal(gbp.completenessScore, 84);
  assert.equal(gbp.current.totalViews, 5000);
  assert.equal(gbp.current.totalInteractions, 700);
  assert.equal(gbp.deltas.viewsPct, 25);
  assert.equal(gbp.deltas.interactionsPct, 25);
  assert.equal(gbp.averageRating, 4.5);
  assert.deepEqual(gbp.missingAuditChecks, ['Weekly GBP Posts']);
});

// =============================================================================
// TEST 3: Real Meta Graph API Insights Payload (Facebook + Instagram)
// =============================================================================
test('3. Meta Graph Insights connector aggregates real FB and IG reach, impressions, followers, and media', async () => {
  const dateWindow = resolveDateWindow({
    preset: 'custom',
    startDate: '2026-10-01',
    endDate: '2026-10-07',
  });

  const mockFetch: FetchLike = async (urlInput) => {
    const url = String(urlInput);
    if (url.includes('/fb_page_1?fields=')) {
      return makeJsonResponse({ name: 'Paanagam', followers_count: 4200 });
    }
    if (url.includes('/fb_page_1/insights') && url.includes('page_post_engagements')) {
      return makeJsonResponse({
        data: [
          {
            name: 'page_impressions_unique',
            values: [
              { value: 800, end_time: '2026-10-02T07:00:00+0000' },
              { value: 900, end_time: '2026-10-03T07:00:00+0000' },
            ],
          },
          { name: 'page_impressions', values: [{ value: 2400, end_time: '2026-10-02T07:00:00+0000' }] },
          { name: 'page_post_engagements', values: [{ value: 195 }] },
          { name: 'page_consumptions', values: [{ value: 78 }] },
        ],
      });
    }
    if (url.includes('/fb_page_1/insights')) {
      return makeJsonResponse({
        data: [{ name: 'page_impressions_unique', values: [{ value: 1000 }] }],
      });
    }
    if (url.includes('/ig_biz_1?fields=')) {
      return makeJsonResponse({ username: 'paanagam.cafe', followers_count: 6850 });
    }
    if (url.includes('/ig_biz_1/insights') && url.includes('profile_views')) {
      return makeJsonResponse({
        data: [
          { name: 'reach', values: [{ value: 2500, end_time: '2026-10-02T07:00:00+0000' }] },
          { name: 'impressions', values: [{ value: 4100, end_time: '2026-10-02T07:00:00+0000' }] },
          { name: 'profile_views', values: [{ value: 340 }] },
          { name: 'website_clicks', values: [{ value: 64 }] },
        ],
      });
    }
    if (url.includes('/ig_biz_1/insights')) {
      return makeJsonResponse({ data: [{ name: 'reach', values: [{ value: 2000 }] }] });
    }
    if (url.includes('/ig_biz_1/media')) {
      return makeJsonResponse({
        data: [
          {
            id: 'm1',
            caption: 'Fresh Filter Coffee & Paanagam special! Contact +91 98765 43210',
            timestamp: '2026-10-03T11:30:00+0000',
            like_count: 210,
            comments_count: 24,
            media_type: 'REELS',
          },
        ],
      });
    }
    return makeJsonResponse({ error: { message: 'Unexpected URL' } }, 404);
  };

  const meta = await fetchMetaInsights({
    credentials: {
      accessToken: 'EAAG_test_token',
      facebookPageId: 'fb_page_1',
      facebookPageName: 'Paanagam',
      instagramBusinessId: 'ig_biz_1',
      instagramHandle: '@paanagam.cafe',
    },
    dateWindow,
    fetchImpl: mockFetch,
  });

  assert.equal(meta.connected, true);
  assert.equal(meta.facebook.reach, 1700);
  assert.equal(meta.facebook.reachDeltaPct, 70);
  assert.equal(meta.instagram.reach, 2500);
  assert.equal(meta.instagram.reachDeltaPct, 25);
  assert.equal(meta.instagram.followers, 6850);
  assert.equal(meta.topPosts[0].engagement, 234);
  // Phone number scrubbed before Gemini
  assert.doesNotMatch(meta.topPosts[0].excerpt, /98765/);
});

// =============================================================================
// TEST 4: Actual Review Records + Strict PII Scrubbing
// =============================================================================
test('4. Customer review aggregator calculates exact sentiment/complaints and strips all customer PII', () => {
  const dateWindow = resolveDateWindow({
    preset: 'custom',
    startDate: '2026-10-01',
    endDate: '2026-10-30',
  });

  const reviews = buildReviewsMetricsSnapshot({
    dateWindow,
    reviews: [
      {
        authorName: 'Karthik Rajan',
        rating: 5,
        sentiment: 'positive',
        comment: 'Best traditional paanagam and hot snacks! Call me at +91 99887 76655',
        reviewDate: '2026-10-12',
        replyStatus: 'published',
      },
      {
        authorName: 'Priya S',
        rating: 2,
        sentiment: 'negative',
        complaintFlag: true,
        comment: 'Slow service and long wait time during weekend evening. Email priya@example.com',
        reviewDate: '2026-10-15',
        replyStatus: 'none',
      },
      {
        authorName: 'Arun M',
        rating: 4,
        sentiment: 'positive',
        comment: 'Great taste and clean ambience.',
        reviewDate: '2026-10-20',
        replyStatus: 'published',
      },
    ],
  });

  assert.equal(reviews.totalReviews, 3);
  assert.equal(reviews.periodReviewCount, 3);
  assert.equal(reviews.averageRating, 3.67);
  assert.equal(reviews.sentimentBreakdown.positive, 2);
  assert.equal(reviews.sentimentBreakdown.negative, 1);
  assert.equal(reviews.sentimentBreakdown.positivePct, 66.7);
  assert.equal(reviews.complaintCount, 1);
  assert.equal(reviews.serviceIssueCount, 1);
  assert.equal(reviews.replyRatePct, 66.7);

  // Strict PII check on anonymized excerpts sent to Gemini
  const serialized = JSON.stringify(reviews.anonymizedExcerpts);
  assert.doesNotMatch(serialized, /Karthik Rajan|Priya S|Arun M/);
  assert.doesNotMatch(serialized, /priya@example\.com/);
  assert.doesNotMatch(serialized, /99887/);
  assert.equal(scrubPiiForGemini('test@domain.com +91 9876543210'), '[redacted-email] [redacted-phone]');
});

// =============================================================================
// TEST 5: Graceful Handling of Missing / Unauthorized Integrations
// =============================================================================
test('5. Missing or unauthorized integrations fail gracefully with null metrics and explicit pending permissions', async () => {
  const dateWindow = resolveDateWindow({ preset: '30d' });
  const ga4 = await fetchGa4Metrics({
    credentials: { propertyId: '412345678', accessToken: null },
    dateWindow,
  });
  const meta = await fetchMetaInsights({
    credentials: {
      accessToken: null,
      facebookPageId: null,
      facebookPageName: 'Paanagam',
      instagramBusinessId: null,
      instagramHandle: '@paanagam.cafe',
    },
    dateWindow,
  });

  assert.equal(ga4.connected, false);
  assert.equal(ga4.status, 'pending_permission');
  assert.equal(ga4.current.totalUsers, null);
  assert.ok(ga4.missingPermissions.some((p) => p.includes('analytics.readonly')));

  assert.equal(meta.connected, false);
  assert.equal(meta.status, 'pending_permission');
  assert.equal(meta.facebook.reach, null);
  assert.equal(meta.instagram.reach, null);
  assert.ok(meta.missingPermissions.includes('read_insights'));
});

// =============================================================================
// TEST 6: Exact Historical Date Range Parity
// =============================================================================
test('6. Historical comparison date windows match exact day counts with zero overlap', () => {
  const w7 = resolveDateWindow({ preset: '7d', now: new Date('2026-10-30T12:00:00Z') });
  assert.equal(w7.dayCount, 7);
  assert.equal(w7.startDate, '2026-10-24');
  assert.equal(w7.endDate, '2026-10-30');
  assert.equal(w7.priorStartDate, '2026-10-17');
  assert.equal(w7.priorEndDate, '2026-10-23');

  const wCustom = resolveDateWindow({
    preset: 'custom',
    startDate: '2026-09-01',
    endDate: '2026-09-14',
  });
  assert.equal(wCustom.dayCount, 14);
  assert.equal(wCustom.priorStartDate, '2026-08-18');
  assert.equal(wCustom.priorEndDate, '2026-08-31');
});

// =============================================================================
// TEST 7: Independent Verification of Deterministic Calculations
// =============================================================================
test('7. Deterministic backend calculations (deltas, ROI, best timing gate, competitor gap) verify accurately', () => {
  assert.equal(computePercentDelta(150, 100), 50);
  assert.equal(computePercentDelta(80, 100), -20);
  assert.equal(computePercentDelta(50, 0), null);
  assert.equal(computePercentDelta(null, 100), null);

  const dateWindow = resolveDateWindow({
    preset: 'custom',
    startDate: '2026-10-01',
    endDate: '2026-10-30',
  });

  const internal = buildInternalDataSnapshot({
    campaigns: [{ id: 1, title: 'Diwali Filter Coffee', platform: 'instagram', status: 'active', objective: 'Footfall', campaignDate: '2026-10-10' }],
    contentItems: [
      { id: 1, platform: 'instagram', approvalStatus: 'published', publishedAt: '2026-10-02T09:00:00Z' },
      { id: 2, platform: 'google', approvalStatus: 'draft' },
    ],
    launchBudgetItems: [{ category: 'Marketing', itemName: 'Meta Boost', actualAmount: 5000 }],
    posOperatingExpenses: [],
    posSalesSummaries: [{ periodDate: '2026-10-12', netSales: 50000, orderCount: 250 }],
    posProductStats: [{ externalId: 'p1', itemName: 'Elaneer Paanagam', category: 'Beverages', unitsSold: 120, revenue: 14400, periodDate: '2026-10-12' }],
    menuItems: [{ id: 1, name: 'Elaneer Paanagam' }],
    growthGoals: [{ title: 'Monthly Revenue', metricType: 'revenue_growth', status: 'on_track', currentValue: 50000, targetValue: 100000, unit: 'INR' }],
    crmCustomers: [
      { id: 1, name: 'Secret PII Name', phone: '+919876543210', marketingOptIn: true, visitCount: 3, segment: 'VIP' },
      { id: 2, name: 'Another PII Name', marketingOptIn: false, visitCount: 1, segment: 'New' },
    ],
    posConnected: true,
    ga4Conversions: 50,
    metaTopPosts: [],
    dateWindow,
  });

  assert.equal(internal.campaignRoi.available, true);
  assert.equal(internal.campaignRoi.costPerConversion, 100); // 5000 / 50
  assert.equal(internal.campaignRoi.roas, 10); // 50000 / 5000
  assert.equal(internal.menuPerformance.avgOrderValue, 200); // 50000 / 250
  assert.equal(internal.menuPerformance.cannotInferSalesFromTraffic, true);
  assert.equal(internal.bestPublishingTimeAnalysis.sufficientHistory, false); // Only 1 post (< 5)
  assert.equal(internal.crmAggregates.piiExcluded, true);
  assert.equal(internal.crmAggregates.repeatRatePct, 50);
  assert.doesNotMatch(JSON.stringify(internal.crmAggregates), /Secret PII Name|9876543210/);

  const comp = buildCompetitorSnapshot({
    competitors: [
      { name: 'Competitor A', location: 'Madurai', category: 'Cafe', rating: '4.2', reviewCount: 120 },
      { name: 'Competitor B', location: 'Madurai', category: 'Cafe', rating: '4.6', reviewCount: 200 },
    ],
    restaurantRating: 4.7,
  });
  assert.equal(comp.ratingComparison.competitorAverageRating, 4.4);
  assert.equal(comp.ratingComparison.ratingGap, 0.3);
});

// =============================================================================
// TEST 8: Strict Gemini JSON Output Validation & Evidence Requirement
// =============================================================================
test('8. Strict Gemini JSON validator enforces required fields and rejects recommendations without evidence', () => {
  const valid = validateGeminiAnalysisOutput({
    analysis_date: '2026-10-30T00:00:00.000Z',
    period: '2026-10-01 to 2026-10-30 (30d)',
    data_sources: ['Google Business Profile', 'Customer Reviews'],
    data_quality: {
      status: 'partial',
      missing_data: ['Google Analytics 4 (not connected)'],
      freshness: '2/6 sources active',
    },
    executive_summary: 'GBP completeness is 84% with strong 4.5 rating.',
    key_findings: ['Customer sentiment is 66.7% positive across 3 reviews.'],
    growth_opportunities: ['Add weekly GBP posts to close profile audit gap.'],
    risks: ['1 service wait-time complaint remains unreplied.'],
    recommendations: [
      {
        priority: 'high',
        category: 'Customer Experience',
        finding: 'Weekend wait-time complaint detected',
        evidence: '1 of 3 reviews (33.3%) flagged slow weekend evening service',
        recommended_action: 'Draft an apology reply for owner approval and review weekend staffing',
        expected_impact: 'Improve review response rate from 66.7% to 100%',
        confidence: 'high',
      },
    ],
    forecast: {
      available: false,
      assumptions: ['Requires at least 30 days of GA4/GBP daily time-series'],
      prediction: 'Forecast unavailable until daily traffic series is connected.',
    },
  });

  assert.equal(valid.recommendations.length, 1);
  assert.ok(valid.recommendations[0].evidence.length > 0);
  assert.equal(valid.forecast.available, false);

  // Must reject recommendation missing evidence
  assert.throws(() => {
    validateGeminiAnalysisOutput({
      ...valid,
      recommendations: [
        {
          priority: 'high',
          category: 'SEO',
          finding: 'Test',
          evidence: '   ',
          recommended_action: 'Do something',
          expected_impact: 'High',
          confidence: 'low',
        },
      ],
    });
  }, /evidence/i);
});

// =============================================================================
// TEST 9: No Fabricated Metrics + Fallback Model Handling on Transient Errors
// =============================================================================
test('9. Central Gemini Data Analyst falls back to secondary model on 429 and rejects deprecated models', async () => {
  const prevModel = process.env.GEMINI_DATA_ANALYST_MODEL;
  process.env.GEMINI_DATA_ANALYST_MODEL = 'gemini-1.5-pro'; // deprecated -> must auto-guard to gemini-4-hydrogen
  const guardedCfg = getGeminiAnalystModelConfig();
  assert.equal(guardedCfg.primaryModel, 'gemini-4-hydrogen');
  if (prevModel === undefined) delete process.env.GEMINI_DATA_ANALYST_MODEL;
  else process.env.GEMINI_DATA_ANALYST_MODEL = prevModel;

  const dateWindow = resolveDateWindow({ preset: '7d' });
  const payload = buildDeterministicDataIntelligence({
    restaurantId: 999001,
    restaurantName: 'Test Kitchen',
    dateWindow,
    selectedSources: ['ga4', 'gbp', 'meta', 'reviews', 'internal', 'competitors'],
    ga4: await fetchGa4Metrics({ credentials: { propertyId: null, accessToken: null }, dateWindow }),
    gbp: buildGbpMetricsSnapshot({ googleProfile: null, googleIntegration: null, reviews: [], dateWindow }),
    meta: await fetchMetaInsights({
      credentials: { accessToken: null, facebookPageId: null, facebookPageName: null, instagramBusinessId: null, instagramHandle: null },
      dateWindow,
    }),
    reviews: buildReviewsMetricsSnapshot({ reviews: [], dateWindow }),
    internal: buildInternalDataSnapshot({
      campaigns: [],
      contentItems: [],
      launchBudgetItems: [],
      posOperatingExpenses: [],
      posSalesSummaries: [],
      posProductStats: [],
      menuItems: [],
      growthGoals: [],
      crmCustomers: [],
      posConnected: false,
      ga4Conversions: null,
      metaTopPosts: [],
      dateWindow,
    }),
    competitors: buildCompetitorSnapshot({ competitors: [], restaurantRating: null }),
  });

  // Zero fabricated numbers when nothing is connected
  assert.equal(payload.kpis.overallGrowthScore, null);
  assert.equal(payload.kpis.websiteTrafficUsers, null);
  assert.equal(payload.kpis.metaTotalReach, null);
  assert.equal(payload.internal.menuPerformance.totalNetSales, null);

  const modelsCalled: string[] = [];
  const fallbackInvoker: GeminiInvokerLike = {
    async generateJson({ model }) {
      modelsCalled.push(model);
      if (model === guardedCfg.primaryModel) {
        const err: any = new Error('HTTP 429 RESOURCE_EXHAUSTED');
        err.status = 429;
        throw err;
      }
      return {
        parsed: {
          analysis_date: payload.generatedAt,
          period: dateWindow.label,
          data_sources: [],
          data_quality: {
            status: 'limited',
            missing_data: payload.dataQuality.missingData,
            freshness: payload.dataQuality.freshnessSummary,
          },
          executive_summary: 'No external analytics channels are connected yet; zero metrics were fabricated.',
          key_findings: ['0 of 6 data sources are currently connected.'],
          growth_opportunities: ['Connect GA4 and Google Business Profile to unlock verified metrics.'],
          risks: ['Visibility blind spot without connected channels.'],
          recommendations: [
            {
              priority: 'high',
              category: 'Data Connections',
              finding: 'All 6 analytics sources are disconnected',
              evidence: 'connectedSourcesCount=0 out of 6 requested sources',
              recommended_action: 'Connect GA4 Property ID and authorize Google Business Profile & Meta OAuth',
              expected_impact: 'Enable verified cross-channel intelligence',
              confidence: 'high',
            },
          ],
          forecast: {
            available: false,
            assumptions: ['At least 14 days of verified historical metrics required'],
            prediction: 'Unavailable due to missing connected data.',
          },
        },
        promptTokens: 320,
        completionTokens: 180,
        totalTokens: 500,
      };
    },
  };

  const svc = new GeminiDataAnalystService(fallbackInvoker);
  const env = await svc.runAnalysis({
    payload,
    module: 'executive',
    forceRefresh: true,
  });

  assert.equal(env.execution.fallbackUsed, true);
  assert.equal(env.execution.model, guardedCfg.fallbackModel);
  assert.ok(modelsCalled.includes(guardedCfg.primaryModel));
  assert.ok(modelsCalled.includes(guardedCfg.fallbackModel));
});

// =============================================================================
// TEST 10: Deduplicated Schedules & Approval-Only Execution Safety Gate
// =============================================================================
test('10. Deduplicated scheduling prevents duplicate period runs and approval gate blocks autonomous execution', async () => {
  let invocations = 0;
  const fixedNow = new Date('2026-10-30T08:00:00Z');
  assert.equal(computeSchedulePeriodKey('daily', fixedNow), '2026-10-30');
  assert.equal(computeSchedulePeriodKey('monthly', fixedNow), '2026-10');
  assert.match(computeSchedulePeriodKey('weekly', fixedNow), /^2026-W\d{2}$/);

  const dateWindow = resolveDateWindow({ preset: '7d', now: fixedNow });
  const payload = buildDeterministicDataIntelligence({
    restaurantId: 999777,
    restaurantName: 'Schedule Test Cafe',
    dateWindow,
    selectedSources: ['reviews'],
    ga4: await fetchGa4Metrics({ credentials: { propertyId: null, accessToken: null }, dateWindow }),
    gbp: buildGbpMetricsSnapshot({ googleProfile: null, googleIntegration: null, reviews: [], dateWindow }),
    meta: await fetchMetaInsights({
      credentials: { accessToken: null, facebookPageId: null, facebookPageName: null, instagramBusinessId: null, instagramHandle: null },
      dateWindow,
    }),
    reviews: buildReviewsMetricsSnapshot({
      reviews: [{ rating: 5, comment: 'Great filter coffee', reviewDate: '2026-10-28' }],
      dateWindow,
    }),
    internal: buildInternalDataSnapshot({
      campaigns: [],
      contentItems: [],
      launchBudgetItems: [],
      posOperatingExpenses: [],
      posSalesSummaries: [],
      posProductStats: [],
      menuItems: [],
      growthGoals: [],
      crmCustomers: [],
      posConnected: false,
      ga4Conversions: null,
      metaTopPosts: [],
      dateWindow,
    }),
    competitors: buildCompetitorSnapshot({ competitors: [], restaurantRating: 5 }),
  });

  const countingInvoker: GeminiInvokerLike = {
    async generateJson() {
      invocations += 1;
      return {
        parsed: {
          analysis_date: payload.generatedAt,
          period: dateWindow.label,
          data_sources: ['Customer Reviews'],
          data_quality: { status: 'limited', missing_data: ['GA4'], freshness: '1/1 active' },
          executive_summary: '1 verified 5-star review in the last 7 days.',
          key_findings: ['Average rating is 5.0 across 1 review.'],
          growth_opportunities: ['Request more guest reviews via QR card.'],
          risks: ['Small sample size (n=1).'],
          recommendations: [
            {
              id: 'rec_safety_test_1',
              priority: 'medium',
              category: 'Reviews',
              finding: 'Low review sample size',
              evidence: 'Only 1 review recorded between 2026-10-24 and 2026-10-30',
              recommended_action: 'Prepare QR review card draft for owner approval',
              expected_impact: 'Increase verified monthly review volume',
              confidence: 'medium',
            },
          ],
          forecast: { available: false, assumptions: [], prediction: 'Insufficient history' },
        },
        promptTokens: 200,
        completionTokens: 120,
        totalTokens: 320,
      };
    },
  };

  const svc = new GeminiDataAnalystService(countingInvoker);
  // Use a unique synthetic date so previous test runs don't interfere
  const uniqueDate = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  const firstRun = await svc.runScheduledIfDue({
    restaurantId: 999777,
    cadence: 'daily',
    payload,
    now: uniqueDate,
  });
  const secondRun = await svc.runScheduledIfDue({
    restaurantId: 999777,
    cadence: 'daily',
    payload,
    now: uniqueDate,
  });

  assert.equal(firstRun.ran, true);
  assert.equal(firstRun.deduplicated, false);
  assert.equal(secondRun.ran, false);
  assert.equal(secondRun.deduplicated, true);
  assert.equal(invocations, 1);

  // Approval-only safety gate verification
  const queued = svc.markRecommendationQueuedForApproval({
    restaurantId: 999777,
    recId: 'rec_safety_test_1',
    reportId: firstRun.report!.id,
    category: 'Reviews',
    finding: 'Low review sample size',
    recommendedAction: 'Prepare QR review card draft for owner approval',
    evidence: 'Only 1 review recorded',
    approvalId: 5001,
    draftContentItemId: 6001,
    baselineKpis: payload.kpis,
    capturedAt: payload.generatedAt,
  });
  assert.equal(queued.status, 'queued_for_approval');
  assert.equal(queued.autonomousExecutionBlocked, true);
  assert.equal(queued.approvalId, 5001);

  // Outcome tracking against updated data
  const tracked = svc.trackRecommendationOutcome({
    restaurantId: 999777,
    recId: 'rec_safety_test_1',
    currentPayload: payload,
  });
  assert.ok(tracked);
  assert.equal(tracked.status, 'outcome_measured');
  assert.ok(tracked.latestOutcome?.summary.length);
});

// =============================================================================
// TEST 11: GA4 Credential Resolution & Encrypted Local Fallback Persistence
// =============================================================================
test('11. GA4 credential resolver handles Firestore, encrypted local fallback, and env fallbacks cleanly', () => {
  // 1. Firestore wins over local and env
  const fromFirestore = resolveGa4Credentials({
    firestorePropertyId: 'properties/111222333',
    firestoreAccessToken: 'fs_tok_abc',
    localPropertyId: '444555666',
    localAccessToken: 'local_tok_xyz',
    env: { GA4_PROPERTY_ID: '777888999', GA4_ACCESS_TOKEN: 'env_tok_999' },
  });
  assert.equal(fromFirestore.propertyId, '111222333');
  assert.equal(fromFirestore.accessToken, 'fs_tok_abc');
  assert.equal(fromFirestore.sourceLabel, 'firestore_vault');

  // 2. Local encrypted fallback wins when Firestore is unavailable
  const fromLocal = resolveGa4Credentials({
    firestorePropertyId: null,
    firestoreAccessToken: null,
    localPropertyId: '444555666',
    localAccessToken: 'local_tok_xyz',
    env: { GA4_PROPERTY_ID: '777888999', GA4_ACCESS_TOKEN: 'env_tok_999' },
  });
  assert.equal(fromLocal.propertyId, '444555666');
  assert.equal(fromLocal.accessToken, 'local_tok_xyz');
  assert.equal(fromLocal.sourceLabel, 'local_encrypted_fallback');

  // 3. Env fallback works when both Firestore and local store are empty
  const fromEnv = resolveGa4Credentials({
    env: { GA4_PROPERTY_ID: 'properties/777888999', GA4_ACCESS_TOKEN: 'env_tok_999' },
  });
  assert.equal(fromEnv.propertyId, '777888999');
  assert.equal(fromEnv.accessToken, 'env_tok_999');
  assert.equal(fromEnv.sourceLabel, 'env_variable');

  // 4. Local encrypted persistence round-trip never stores plaintext token
  const testRestaurantId = 999888777;
  const svc = new GeminiDataAnalystService();
  try {
    const encrypted = encryptCredential({
      propertyId: '412345678',
      accessToken: 'ya29.test_secret_ga4_token',
      updatedAt: new Date().toISOString(),
    });
    svc.saveLocalEncryptedGa4Config({
      restaurantId: testRestaurantId,
      propertyId: '412345678',
      encryptedPayload: encrypted.encryptedPayload,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
      hasAccessToken: true,
      status: 'connected',
      lastSyncAt: new Date().toISOString(),
      lastProbeError: null,
      storageMode: 'local_fallback',
      updatedAt: new Date().toISOString(),
    });
    const loaded = svc.getLocalEncryptedGa4Config(testRestaurantId);
    assert.ok(loaded);
    assert.equal(loaded.propertyId, '412345678');
    assert.ok(loaded.encryptedPayload && loaded.iv && loaded.authTag);
    assert.equal(loaded.encryptedPayload.includes('ya29.test_secret_ga4_token'), false);
    const decrypted = decryptCredential<{ accessToken: string }>(
      loaded.encryptedPayload,
      loaded.iv,
      loaded.authTag
    );
    assert.equal(decrypted.accessToken, 'ya29.test_secret_ga4_token');
  } finally {
    svc.clearLocalEncryptedGa4Config(testRestaurantId);
  }
});

