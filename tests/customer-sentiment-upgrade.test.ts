import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  analyzeReviewWithAiOrRules,
  buildReviewDedupeKey,
  checkResponseEditInvalidation,
  computeReviewsOverview,
  DEFAULT_REVIEW_EXPERIENCE_SETTINGS,
  detectCustomerLanguage,
  generateBilingualResponseDraft,
  generateCustomerExperienceReport,
  isEligibleForAutoReply,
  validateReplySafetyGuardrails,
} from '../src/services/reviews-intelligence.ts';
import {
  parseMetaFeedbackWebhookEvents,
  publishReplyToOriginPlatform,
  syncFacebookFeedbackFromApi,
  syncGoogleBusinessReviewsFromApi,
  syncInstagramFeedbackFromApi,
  verifyMetaFeedbackSignature,
} from '../src/services/review-platform-sync.ts';
import type {
  CorrectiveActionItem,
  MenuItem,
  ReviewAnalysisItem,
  ReviewExperienceSettings,
  ReviewItem,
  ReviewResponseItem,
} from '../src/lib/api.ts';
import type { MetaVaultBundle } from '../src/services/social-platform-connectors.ts';

function makeReview(overrides: Partial<ReviewItem> & { id: number }): ReviewItem {
  return {
    restaurantId: 1,
    authorName: `Guest ${overrides.id}`,
    rating: overrides.rating ?? 5,
    source: overrides.source ?? 'Google Business',
    comment: overrides.comment ?? 'Great Filter Coffee!',
    reviewDate: overrides.reviewDate ?? '2026-11-20',
    sentiment: overrides.sentiment ?? 'positive',
    topics: [],
    complaintFlag: false,
    replyDraft: '',
    replyStatus: 'none',
    approvedAt: null,
    publishedAt: null,
    createdAt: `${overrides.reviewDate ?? '2026-11-20'}T10:00:00.000Z`,
    ...overrides,
  };
}

function makeMetaVault(overrides: Partial<MetaVaultBundle> = {}): MetaVaultBundle {
  return {
    accessToken: 'sys-user-token',
    expiresAt: null,
    pageAccessToken: 'page-token-123',
    pageId: '1461618607026081',
    pageName: 'Paanagam',
    instagramBusinessId: '17841447844527005',
    instagramHandle: '@paanagam.cafe',
    ...overrides,
  };
}

describe('Paanagam Customer Sentiment & Review Management Upgrade', () => {
  it('detects Tamil, English, Tanglish, and Bilingual guest feedback accurately', () => {
    assert.equal(
      detectCustomerLanguage('Amazing Filter Coffee and Bun Muska, friendly staff!'),
      'en'
    );
    assert.equal(
      detectCustomerLanguage('பானகம் கருப்பட்டி காபி மற்றும் சுக்கு காபி மிக அருமையாக இருந்தது!'),
      'ta'
    );
    assert.equal(
      detectCustomerLanguage('Filter coffee semma taste bro, aana waiting time romba late aachu'),
      'tanglish'
    );
    assert.equal(
      detectCustomerLanguage('Karupatti coffee அருமை, ambience is very clean and peaceful.'),
      'bilingual'
    );
  });

  it('classifies 8 feedback categories, intents, Paanagam products, live menuItems, and serious alerts using deterministic rules', async () => {
    const prev = process.env.AI_PROVIDER;
    process.env.AI_PROVIDER = 'deterministic';

    try {
      const customMenu: MenuItem[] = [
        {
          id: 901,
          restaurantId: 1,
          name: 'Kumbakonam Degree Coffee',
          tamilName: 'கும்பகோணம் டிகிரி காபி',
          category: 'Beverages',
          price: '45',
          description: 'Traditional brass davara degree coffee',
          isSignature: true,
        },
      ];

      // Positive purchase intent + appreciation in Tamil/Tanglish
      const posReview = makeReview({
        id: 201,
        rating: 5,
        comment:
          'Karupatti Coffee & Bun Muska semma super taste! Can you do corporate bulk order catering for 50 people next week?',
      });
      const posAnalysis = await analyzeReviewWithAiOrRules({
        review: posReview,
        restaurantName: 'Paanagam Café',
        menuItems: customMenu,
      });

      assert.equal(posAnalysis.sentiment, 'Positive');
      assert.ok((posAnalysis.sentimentScore ?? 0) >= 75);
      assert.ok((posAnalysis.confidenceScore ?? 0) >= 60);
      assert.equal(posAnalysis.detectedLanguage, 'tanglish');
      assert.equal(posAnalysis.isAppreciation, true);
      assert.equal(posAnalysis.hasPurchaseIntent, true);
      assert.ok(posAnalysis.mentionedProducts?.includes('Karupatti Coffee'));
      assert.ok(posAnalysis.mentionedProducts?.includes('Bun Muska'));
      assert.ok(posAnalysis.categories?.includes('taste'));
      assert.equal(posAnalysis.seriousAlertFlag, false);

      // Live dynamic menu item + suggestion
      const suggestionReview = makeReview({
        id: 202,
        rating: 4,
        comment:
          'Loved Kumbakonam Degree Coffee, suggest adding sugar-free jaggery options in the evening menu.',
      });
      const sugAnalysis = await analyzeReviewWithAiOrRules({
        review: suggestionReview,
        restaurantName: 'Paanagam Café',
        menuItems: customMenu,
      });
      assert.equal(sugAnalysis.isSuggestion, true);
      assert.ok(sugAnalysis.mentionedProducts?.includes('Kumbakonam Degree Coffee'));

      // Food safety / Hygiene serious complaint triggers immediate alert & mandatory admin approval
      const safetyReview = makeReview({
        id: 203,
        rating: 1,
        comment:
          'Found hair inside the Pani Puri masala and dirty unhygienic counter, stomach upset afterwards!',
      });
      const safetyAnalysis = await analyzeReviewWithAiOrRules({
        review: safetyReview,
        restaurantName: 'Paanagam Café',
      });
      assert.equal(safetyAnalysis.sentiment, 'Negative');
      assert.equal(safetyAnalysis.seriousAlertFlag, true);
      assert.ok(
        safetyAnalysis.seriousAlertType === 'food_safety' ||
          safetyAnalysis.seriousAlertType === 'hygiene'
      );
      assert.equal(safetyAnalysis.requiresAdminApproval, true);
      assert.equal(safetyAnalysis.urgency, 'critical');
      assert.ok(safetyAnalysis.mentionedProducts?.includes('Pani Puri'));

      // Staff misconduct trigger
      const staffReview = makeReview({
        id: 204,
        rating: 1,
        comment:
          'Cashier staff was very rude and shouted at my family when we asked about Chicken Pops.',
      });
      const staffAnalysis = await analyzeReviewWithAiOrRules({
        review: staffReview,
        restaurantName: 'Paanagam Café',
      });
      assert.equal(staffAnalysis.seriousAlertFlag, true);
      assert.equal(staffAnalysis.seriousAlertType, 'staff_misconduct');
      assert.ok(staffAnalysis.categories?.includes('staff_behaviour'));
      assert.ok(staffAnalysis.mentionedProducts?.includes('Chicken Pops'));
    } finally {
      if (prev === undefined) delete process.env.AI_PROVIDER;
      else process.env.AI_PROVIDER = prev;
    }
  });

  it('enforces reply safety guardrails, default-OFF low-risk auto-reply, and non-repetitive language matching', async () => {
    const prev = process.env.AI_PROVIDER;
    process.env.AI_PROVIDER = 'deterministic';

    try {
      // Guardrail checks: never invent compensation, refunds, discounts, or freebies
      const bad1 = validateReplySafetyGuardrails(
        'Sorry for the wait, we will give you a full refund on your order.'
      );
      assert.equal(bad1.safe, false);

      const bad2 = validateReplySafetyGuardrails(
        'Please accept a complimentary coffee on the house next time!'
      );
      assert.equal(bad2.safe, false);

      const bad3 = validateReplySafetyGuardrails('Use 20% discount coupon next visit.');
      assert.equal(bad3.safe, false);

      const safeReply = validateReplySafetyGuardrails(
        'Thank you for visiting Paanagam Café! We appreciate your kind words on our Filter Coffee and have shared this with our team.'
      );
      assert.equal(safeReply.safe, true);

      // Personalized Tamil/Tanglish/English draft never violates guardrails
      const tamilReview = makeReview({
        id: 301,
        authorName: 'கவிதா',
        rating: 5,
        comment: 'பானகம் சுக்கு காபி மிகவும் அருமை!',
      });
      const draftTa = await generateBilingualResponseDraft({
        review: tamilReview,
        analysis: null,
        restaurantName: 'Paanagam Café',
        brandVoice: 'Warm hospitality',
        requestedLanguage: 'match_customer',
      });
      assert.equal(draftTa.language, 'ta');
      assert.equal(validateReplySafetyGuardrails(draftTa.draftText).safe, true);
      assert.match(draftTa.draftText, /[\u0B80-\u0BFF]/);

      // Auto-reply disabled by default
      const positiveAnalysis: ReviewAnalysisItem = {
        id: 1,
        restaurantId: 1,
        reviewId: 301,
        sentiment: 'Positive',
        sentimentScore: 92,
        confidenceScore: 88,
        mainTopic: 'Taste',
        secondaryTopics: [],
        categories: ['taste'],
        intentType: 'appreciation',
        isComplaint: false,
        isAppreciation: true,
        isSuggestion: false,
        hasPurchaseIntent: false,
        mentionedProducts: ['Sukku Coffee'],
        seriousAlertFlag: false,
        seriousAlertType: null,
        seriousAlertReason: null,
        requiresAdminApproval: false,
        summary: 'Great Sukku Coffee',
        customerComplaint: null,
        positiveFeedback: 'Great Sukku Coffee',
        urgency: 'low',
        operationalImprovement: null,
        suggestedOwnerAction: null,
        detectedLanguage: 'ta',
        recurringPatternKey: null,
        modelName: 'deterministic',
        analysedAt: new Date().toISOString(),
      };

      assert.equal(DEFAULT_REVIEW_EXPERIENCE_SETTINGS.autoReplyLowRiskPositive, false);
      const defaultGate = isEligibleForAutoReply({
        review: tamilReview,
        analysis: positiveAnalysis,
        settings: DEFAULT_REVIEW_EXPERIENCE_SETTINGS,
      });
      assert.equal(defaultGate.eligible, false);

      // Even when enabled, negative or serious alerts are strictly blocked from auto-reply
      const enabledSettings: ReviewExperienceSettings = {
        id: 1,
        restaurantId: 1,
        ...DEFAULT_REVIEW_EXPERIENCE_SETTINGS,
        autoReplyLowRiskPositive: true,
        updatedAt: new Date().toISOString(),
      };
      assert.equal(
        isEligibleForAutoReply({
          review: tamilReview,
          analysis: positiveAnalysis,
          settings: enabledSettings,
        }).eligible,
        true
      );
      assert.equal(
        isEligibleForAutoReply({
          review: makeReview({ id: 302, rating: 2, comment: 'Bad hygiene' }),
          analysis: {
            ...positiveAnalysis,
            reviewId: 302,
            sentiment: 'Negative',
            seriousAlertFlag: true,
            requiresAdminApproval: true,
          },
          settings: enabledSettings,
        }).eligible,
        false
      );

      // Edit invalidates prior approval
      const approvedResp: ReviewResponseItem = {
        id: 10,
        restaurantId: 1,
        reviewId: 301,
        version: 1,
        language: 'ta',
        draftText: draftTa.draftText,
        destinationPlatform: 'Google Business',
        status: 'approved',
        approvedVersion: 1,
        approvedDestination: 'Google Business',
        approvedByUid: 'owner-1',
        approvedByEmail: 'owner@paanagam.in',
        approvedAt: new Date().toISOString(),
        rejectionReason: null,
        providerPublishId: null,
        providerResponse: null,
        publishedAt: null,
        updatedAt: new Date().toISOString(),
      };
      const editCheck = checkResponseEditInvalidation(
        approvedResp,
        `${draftTa.draftText} Updated text`,
        'Google Business'
      );
      assert.equal(editCheck.changed, true);
      assert.equal(editCheck.wasPreviouslyApproved, true);
      assert.equal(editCheck.nextVersion, 2);
    } finally {
      if (prev === undefined) delete process.env.AI_PROVIDER;
      else process.env.AI_PROVIDER = prev;
    }
  });

  it('syncs GBP (with auto token refresh), Facebook ratings/comments, Instagram comments/mentions via mocked fetch ONLY — zero real API calls', async () => {
    let refreshedCalled = false;
    const gbpMockFetch = (async () =>
      new Response(
        JSON.stringify({
          reviews: [
            {
              name: 'accounts/1/locations/2/reviews/r-100',
              starRating: 'FIVE',
              comment: 'Best Filter Coffee and Lemon Tea on Trichy Road!',
              createTime: '2026-11-24T08:00:00Z',
              reviewer: { displayName: 'Arun K' },
            },
          ],
        }),
        { status: 200 }
      )) as any;

    const gbpSync = await syncGoogleBusinessReviewsFromApi({
      accessToken: 'expired-token',
      expiresAt: '2020-01-01T00:00:00.000Z',
      refreshToken: 'refresh-tok-1',
      selectedLocationName: 'accounts/1/locations/2',
      onRefreshToken: async () => {
        refreshedCalled = true;
        return { accessToken: 'fresh-gbp-token', expiresAt: '2099-01-01T00:00:00.000Z' };
      },
      fetchImpl: gbpMockFetch,
    });
    assert.equal(refreshedCalled, true);
    assert.equal(gbpSync.status, 'success');
    assert.equal(gbpSync.items.length, 1);
    assert.equal(gbpSync.items[0].source, 'Google Business');
    assert.equal(gbpSync.refreshedGoogleAccessToken, 'fresh-gbp-token');

    // Deduplication key consistency
    const k1 = buildReviewDedupeKey({
      source: 'Google Business',
      sourceReviewId: 'accounts/1/locations/2/reviews/r-100',
      authorName: 'Arun K',
      reviewDate: '2026-11-24',
      comment: 'Best Filter Coffee',
    });
    const k2 = buildReviewDedupeKey({
      source: 'google business',
      sourceReviewId: 'accounts/1/locations/2/reviews/r-100',
      authorName: 'Arun K',
      reviewDate: '2026-11-24',
      comment: 'Best Filter Coffee',
    });
    assert.equal(k1, k2);

    // Facebook ratings + feed comments sync + skips Page's own comments
    const fbMockFetch = (async (url: string) => {
      if (url.includes('/ratings')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                recommendation_type: 'positive',
                review_text: 'Karupatti coffee super!',
                created_time: '2026-11-24T10:00:00Z',
                reviewer: { id: 'u1', name: 'Priya S' },
                open_graph_story: { id: 'og-1' },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          data: [
            {
              id: 'post-1',
              permalink_url: 'https://facebook.com/post-1',
              created_time: '2026-11-24T11:00:00Z',
              comments: {
                data: [
                  {
                    id: 'c-own',
                    from: { id: '1461618607026081', name: 'Paanagam' },
                    message: 'Welcome all!',
                  },
                  {
                    id: 'c-guest',
                    from: { id: 'u2', name: 'Suresh' },
                    message: 'Do you have Ginger Honey Tea today?',
                    created_time: '2026-11-24T11:15:00Z',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }) as any;

    const fbSync = await syncFacebookFeedbackFromApi({
      metaVault: makeMetaVault(),
      fetchImpl: fbMockFetch,
    });
    assert.equal(fbSync.status, 'success');
    assert.equal(fbSync.items.length, 2);
    assert.equal(fbSync.items[0].feedbackKind, 'recommendation');
    assert.equal(fbSync.items[1].feedbackKind, 'comment');
    assert.equal(fbSync.items[1].sourceReviewId, 'fb_comment:c-guest');

    // Instagram media comments & mentions + missing permission reporting
    const igMockFetch = (async (url: string) => {
      if (url.includes('/media')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'media-1',
                permalink: 'https://instagram.com/p/1',
                timestamp: '2026-11-24T12:00:00Z',
                comments: {
                  data: [
                    {
                      id: 'ig-c-1',
                      username: 'food_lover_tn',
                      text: 'Loved the Bun Muska and Ginger Tea!',
                      timestamp: '2026-11-24T12:10:00Z',
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          error: { code: 200, message: '(#200) Missing permission instagram_basic for tags' },
        }),
        { status: 403 }
      );
    }) as any;

    const igSync = await syncInstagramFeedbackFromApi({
      metaVault: makeMetaVault(),
      fetchImpl: igMockFetch,
    });
    assert.equal(igSync.status, 'partial');
    assert.equal(igSync.items.length, 1);
    assert.equal(igSync.items[0].sourceReviewId, 'ig_comment:ig-c-1');
    assert.ok(igSync.missingPermissions.includes('instagram_basic'));

    // Mocked reply publishing behavior + Facebook recommendation honest manualCopyAvailable fallback
    const fbRecPublish = await publishReplyToOriginPlatform({
      review: {
        source: 'Facebook Page',
        sourceReviewId: 'fb_rating:og-1',
        feedbackKind: 'recommendation',
      },
      destinationPlatform: 'Facebook Page',
      replyText: 'Thank you!',
      metaVault: makeMetaVault(),
      fetchImpl: (async () => {
        throw new Error('Should not perform external HTTP request for unsupported FB recommendations');
      }) as any,
    });
    assert.equal(fbRecPublish.published, false);
    assert.equal(fbRecPublish.manualCopyAvailable, true);

    let gbpPutUrl = '';
    const gbpReplyPub = await publishReplyToOriginPlatform({
      review: {
        source: 'Google Business',
        sourceReviewId: 'accounts/1/locations/2/reviews/r-100',
        feedbackKind: 'review',
      },
      destinationPlatform: 'Google Business',
      replyText: 'Thank you for visiting Paanagam!',
      googleAccessToken: 'fresh-gbp-token',
      fetchImpl: (async (url: string) => {
        gbpPutUrl = url;
        return new Response(JSON.stringify({ comment: 'Thank you for visiting Paanagam!' }), {
          status: 200,
        });
      }) as any,
    });
    assert.equal(gbpReplyPub.published, true);
    assert.ok(gbpPutUrl.endsWith('/reviews/r-100/reply'));

    // Meta webhook signature verification & parsing
    const bodyStr = JSON.stringify({
      object: 'page',
      entry: [
        {
          id: '1461618607026081',
          changes: [
            {
              field: 'feed',
              value: {
                item: 'comment',
                comment_id: 'c-999',
                post_id: 'p-111',
                message: 'Filter coffee was awesome',
                from: { id: 'u9', name: 'Meera' },
              },
            },
          ],
        },
      ],
    });
    const sig =
      'sha256=' +
      crypto.createHmac('sha256', 'meta-secret-xyz').update(bodyStr).digest('hex');
    assert.equal(verifyMetaFeedbackSignature(bodyStr, sig, 'meta-secret-xyz'), true);
    assert.equal(verifyMetaFeedbackSignature(bodyStr, 'sha256=wrong', 'meta-secret-xyz'), false);

    const parsedEvents = parseMetaFeedbackWebhookEvents(JSON.parse(bodyStr));
    assert.equal(parsedEvents.length, 1);
    assert.equal(parsedEvents[0].platform, 'facebook');
    assert.equal(parsedEvents[0].sourceReviewId, 'fb_comment:c-999');
  });

  it('computes Customer Experience Dashboard analytics and Daily/Weekly English & Tamil digests accurately', async () => {
    const prev = process.env.AI_PROVIDER;
    process.env.AI_PROVIDER = 'deterministic';

    try {
      const today = new Date().toISOString().slice(0, 10);
      const reviews: ReviewItem[] = [
        makeReview({
          id: 401,
          rating: 5,
          source: 'Google Business',
          reviewDate: today,
          comment: 'Filter Coffee and Karupatti Coffee were superb!',
          replyStatus: 'published',
        }),
        makeReview({
          id: 402,
          rating: 5,
          source: 'Instagram',
          reviewDate: today,
          comment: 'Filter Coffee aroma is amazing, clean ambience!',
        }),
        makeReview({
          id: 403,
          rating: 2,
          source: 'Facebook Page',
          reviewDate: today,
          comment: 'Waited 30 minutes for Pani Puri, slow waiting time.',
        }),
        makeReview({
          id: 404,
          rating: 1,
          source: 'Google Business',
          reviewDate: today,
          comment: 'Slow waiting time again for Bun Muska and rude staff.',
        }),
      ];

      const analyses: ReviewAnalysisItem[] = [];
      for (const rev of reviews) {
        const res = await analyzeReviewWithAiOrRules({ review: rev, restaurantName: 'Paanagam' });
        analyses.push({
          id: rev.id * 10,
          restaurantId: 1,
          ...res,
          analysedAt: `${today}T12:00:00.000Z`,
        });
      }

      const actions: CorrectiveActionItem[] = [
        {
          id: 1,
          restaurantId: 1,
          title: 'Reduce counter queue waiting time',
          description: 'Assign extra server during evening snacks rush.',
          category: 'waiting_time',
          alertType: null,
          severity: 'high',
          assignee: 'Floor Lead',
          dueDate: '2026-01-01', // deliberately overdue
          status: 'open',
          linkedReviewIds: [403, 404],
          resolutionNotes: null,
          resolvedAt: null,
          createdAt: `${today}T13:00:00.000Z`,
          updatedAt: `${today}T13:00:00.000Z`,
        },
      ];

      const overview = computeReviewsOverview(reviews, analyses, [], undefined, {
        correctiveActions: actions,
        recurringThreshold: 2,
      });

      assert.ok(overview.customerExperience);
      assert.ok((overview.customerExperience?.overallSentimentScore ?? 0) > 0);
      assert.ok((overview.customerExperience?.categoryBreakdown.length ?? 0) === 8);
      assert.ok((overview.sentimentTrends?.dailyTimeline?.length ?? 0) >= 1);
      assert.ok((overview.sentimentTrends?.weeklyTimeline?.length ?? 0) >= 1);
      assert.ok((overview.sentimentTrends?.monthlyTimeline?.length ?? 0) >= 1);
      assert.ok((overview.customerExperience?.campaignRecommendations.length ?? 0) >= 1);
      assert.ok((overview.customerExperience?.recurringComplaints.length ?? 0) >= 1);

      const weeklyReport = generateCustomerExperienceReport({
        period: 'weekly',
        restaurantName: 'Paanagam Café',
        reviews,
        analyses,
        responses: [],
        correctiveActions: actions,
      });

      assert.equal(weeklyReport.totalFeedback, 4);
      assert.equal(weeklyReport.correctiveActionsSummary.overdue, 1);
      assert.match(weeklyReport.digestEnglish, /Paanagam Café/);
      assert.match(weeklyReport.digestTamil, /[\u0B80-\u0BFF]/);
    } finally {
      if (prev === undefined) delete process.env.AI_PROVIDER;
      else process.env.AI_PROVIDER = prev;
    }
  });
});
