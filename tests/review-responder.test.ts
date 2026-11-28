import test from 'node:test';
import assert from 'node:assert/strict';
import {
  approveReviewResponderReply,
  buildFallbackBilingualReply,
  DEFAULT_WHATSAPP_SUGGESTIONS_LINK,
  editReviewResponderReply,
  markManualReplyPasted,
  processIncomingReviewsForRestaurant,
  rejectReviewResponderReply,
  renderAutoReplyTemplate,
  REVIEW_RESPONDER_COLLECTIONS,
  SAMPLE_TEST_REVIEWS,
  type IncomingExternalReview,
  type ReviewResponderDeps,
  type ReviewResponderReplyRecord,
  type ReviewResponderReviewRecord,
  type ReviewResponderStoreAdapter,
  type ReviewResponderSyncLogRecord,
} from '../src/services/review-responder-service.ts';

const UNIT_TEST_REVIEWS: IncomingExternalReview[] = [
  {
    source: 'google_business',
    externalReviewId: 'gbp_sample_001',
    authorName: 'Guest Five Star',
    rating: 5,
    comment: 'Excellent Paanagam and Royal Falooda! Fresh ingredients and warm service for our family.',
    reviewDate: '2026-11-26T09:15:00.000Z',
  },
  {
    source: 'facebook',
    externalReviewId: 'fb_sample_002',
    authorName: 'Guest Four Star',
    rating: 4,
    comment: 'Loved the traditional flavours and neat ambience. Slightly busy in the evening, still a great experience.',
    reviewDate: '2026-11-26T11:30:00.000Z',
  },
  {
    source: 'google_business',
    externalReviewId: 'gbp_sample_003',
    authorName: 'Guest Three Star',
    rating: 3,
    comment: 'Taste was good, though waiting time for takeaway parcel was around 15 minutes.',
    reviewDate: '2026-11-26T13:10:00.000Z',
  },
  {
    source: 'google_business',
    externalReviewId: 'gbp_sample_004',
    authorName: 'Guest Two Star',
    rating: 2,
    comment: 'Ordered two mango faloodas for delivery. Packaging leaked slightly and the ice cream had melted by the time it arrived.',
    reviewDate: '2026-11-26T14:45:00.000Z',
  },
  {
    source: 'facebook',
    externalReviewId: 'fb_sample_005',
    authorName: 'Guest One Star',
    rating: 1,
    comment: 'Very slow table service during lunch rush and one item in our order was missed.',
    reviewDate: '2026-11-26T16:05:00.000Z',
  },
];

function createInMemoryStore() {
  const reviews = new Map<number, ReviewResponderReviewRecord>();
  const replies = new Map<number, ReviewResponderReplyRecord>();
  const syncLogs = new Map<number, ReviewResponderSyncLogRecord>();

  const store: ReviewResponderStoreAdapter = {
    async listReviews(restaurantId, ownerUid) {
      return [...reviews.values()].filter(
        (r) => r.restaurantId === restaurantId && r.ownerUid === ownerUid
      );
    },
    async listReplies(restaurantId, ownerUid) {
      return [...replies.values()].filter(
        (r) => r.restaurantId === restaurantId && r.ownerUid === ownerUid
      );
    },
    async listSyncLogs(restaurantId, ownerUid) {
      return [...syncLogs.values()].filter(
        (l) => l.restaurantId === restaurantId && l.ownerUid === ownerUid
      );
    },
    async getReview(_restaurantId, reviewId) {
      return reviews.get(reviewId) || null;
    },
    async getReply(_restaurantId, replyId) {
      return replies.get(replyId) || null;
    },
    async createReview(_restaurantId, record) {
      reviews.set(record.id, { ...record });
      return { ...record };
    },
    async patchReview(_restaurantId, reviewId, patch) {
      const existing = reviews.get(reviewId);
      if (!existing) throw new Error('Not found');
      const updated = { ...existing, ...patch };
      reviews.set(reviewId, updated);
      return { ...updated };
    },
    async createReply(_restaurantId, record) {
      replies.set(record.id, { ...record });
      return { ...record };
    },
    async patchReply(_restaurantId, replyId, patch) {
      const existing = replies.get(replyId);
      if (!existing) throw new Error('Not found');
      const updated = { ...existing, ...patch };
      replies.set(replyId, updated);
      return { ...updated };
    },
    async createSyncLog(_restaurantId, record) {
      syncLogs.set(record.id, { ...record });
      return { ...record };
    },
  };

  return { store, reviews, replies, syncLogs };
}

function createTestDeps(store: ReviewResponderStoreAdapter) {
  const alertsSent: Array<{ reviewId: string; rating: number; preview: string }> = [];
  const googlePosts: Array<{ externalReviewId: string; text: string }> = [];

  const deps: ReviewResponderDeps = {
    store,
    async generateReply(params) {
      return buildFallbackBilingualReply({
        authorName: params.authorName,
        rating: params.rating,
        sentiment: params.sentiment,
        whatsappLink: params.whatsappLink,
      });
    },
    async sendWhatsAppAlert(params) {
      const preview = `${params.review.authorName} (${params.review.rating}★): ${params.review.comment}\nTA: ${params.replyTextTamil}\nEN: ${params.replyTextEnglish}`;
      alertsSent.push({
        reviewId: params.review.externalReviewId,
        rating: params.review.rating,
        preview,
      });
      return {
        status: 'simulated_test_mode',
        preview,
        sentAt: new Date().toISOString(),
      };
    },
    async postGoogleReply(params) {
      googlePosts.push({
        externalReviewId: params.externalReviewId,
        text: params.combinedReplyText,
      });
      return { deliveryChannel: 'google_test_simulated' };
    },
  };

  return { deps, alertsSent, googlePosts };
}

test('Review Responder processes 5★/4★/3★/2★/1★ sample reviews with exact star-rating rules, Facebook manual fallback, and WhatsApp alerts', async () => {
  const { store } = createInMemoryStore();
  const { deps, alertsSent, googlePosts } = createTestDeps(store);

  assert.equal(SAMPLE_TEST_REVIEWS.length, 0);

  const result = await processIncomingReviewsForRestaurant({
    restaurantId: 101,
    restaurantName: 'Paanagam',
    ownerUid: 'owner_uid_1',
    idToken: 'test-token',
    trigger: 'test_seed',
    incomingReviews: UNIT_TEST_REVIEWS,
    modeOverride: 'test',
    deps,
  });

  assert.equal(result.createdItems.length, 5);
  assert.equal(result.skippedDuplicatesCount, 0);

  // 5★ GBP (positive) -> auto-replied posted
  const fiveStarGbp = result.createdItems.find(
    (i) => i.review.externalReviewId === 'gbp_sample_001'
  )!;
  assert.equal(fiveStarGbp.review.sentiment, 'positive');
  assert.equal(fiveStarGbp.review.replyStatus, 'posted');
  assert.equal(fiveStarGbp.reply?.status, 'posted');
  assert.equal(fiveStarGbp.reply?.autoReplied, true);
  assert.ok(fiveStarGbp.reply?.replyTextTamil.includes(DEFAULT_WHATSAPP_SUGGESTIONS_LINK));
  assert.ok(fiveStarGbp.reply?.replyTextEnglish.includes(DEFAULT_WHATSAPP_SUGGESTIONS_LINK));

  // 4★ Facebook (positive) -> manual copy needed because FB API cannot post replies
  const fourStarFb = result.createdItems.find(
    (i) => i.review.externalReviewId === 'fb_sample_002'
  )!;
  assert.equal(fourStarFb.review.sentiment, 'positive');
  assert.equal(fourStarFb.review.replyStatus, 'manual_copy_needed');
  assert.equal(fourStarFb.reply?.manualCopyRequired, true);
  assert.equal(fourStarFb.reply?.autoReplied, false);
  assert.ok(fourStarFb.reply?.combinedReplyText.includes(DEFAULT_WHATSAPP_SUGGESTIONS_LINK));

  // 3★ GBP (neutral) -> auto-replied posted
  const threeStarGbp = result.createdItems.find(
    (i) => i.review.externalReviewId === 'gbp_sample_003'
  )!;
  assert.equal(threeStarGbp.review.sentiment, 'neutral');
  assert.equal(threeStarGbp.review.replyStatus, 'posted');
  assert.equal(threeStarGbp.reply?.autoReplied, true);

  // 2★ GBP & 1★ Facebook (negative) -> NEVER posted; saved as pending_approval + WhatsApp alert sent
  const twoStarGbp = result.createdItems.find(
    (i) => i.review.externalReviewId === 'gbp_sample_004'
  )!;
  const oneStarFb = result.createdItems.find(
    (i) => i.review.externalReviewId === 'fb_sample_005'
  )!;
  for (const neg of [twoStarGbp, oneStarFb]) {
    assert.equal(neg.review.sentiment, 'negative');
    assert.equal(neg.review.replyStatus, 'pending_approval');
    assert.equal(neg.reply?.status, 'pending_approval');
    assert.equal(neg.reply?.postedAt, null);
    assert.equal(neg.reply?.whatsappAlertSent, true);
    assert.ok(neg.reply?.replyTextTamil.includes(DEFAULT_WHATSAPP_SUGGESTIONS_LINK));
    assert.ok(neg.reply?.replyTextEnglish.includes(DEFAULT_WHATSAPP_SUGGESTIONS_LINK));
  }

  // Only the two GBP 5★ & 3★ reviews were auto-posted
  assert.equal(googlePosts.length, 2);
  // Both negative reviews (2★ & 1★) triggered owner WhatsApp alerts with review + draft
  assert.equal(alertsSent.length, 2);
  assert.ok(alertsSent[0].preview.includes(DEFAULT_WHATSAPP_SUGGESTIONS_LINK));
});

test('Review Responder NEVER replies twice to the same review and enforces edit/approve/reject/manual-paste transitions', async () => {
  const { store } = createInMemoryStore();
  const { deps, googlePosts } = createTestDeps(store);

  const firstRun = await processIncomingReviewsForRestaurant({
    restaurantId: 101,
    restaurantName: 'Paanagam',
    ownerUid: 'owner_uid_1',
    idToken: 'test-token',
    trigger: 'test_seed',
    incomingReviews: UNIT_TEST_REVIEWS,
    modeOverride: 'test',
    deps,
  });

  // Re-polling the exact same reviews must skip all 5 duplicates and post 0 new replies
  const secondRun = await processIncomingReviewsForRestaurant({
    restaurantId: 101,
    restaurantName: 'Paanagam',
    ownerUid: 'owner_uid_1',
    idToken: 'test-token',
    trigger: 'scheduled_15m',
    incomingReviews: UNIT_TEST_REVIEWS,
    modeOverride: 'test',
    deps,
  });
  assert.equal(secondRun.createdItems.length, 0);
  assert.equal(secondRun.skippedDuplicatesCount, 5);
  assert.equal(googlePosts.length, 2);

  // Edit 2★ GBP draft — even if editor omits link, service preserves https://wa.me/917871797171
  const twoStarGbp = firstRun.createdItems.find(
    (i) => i.review.externalReviewId === 'gbp_sample_004'
  )!;
  const edited = await editReviewResponderReply({
    restaurantId: 101,
    replyId: twoStarGbp.reply!.id,
    replyTextTamil: 'மன்னிக்கவும், உங்கள் கருத்திற்கு நன்றி.',
    replyTextEnglish: 'We apologize for the leak and appreciate your feedback.',
    idToken: 'test-token',
    deps,
  });
  assert.ok(edited.replyTextTamil.includes(DEFAULT_WHATSAPP_SUGGESTIONS_LINK));
  assert.ok(edited.replyTextEnglish.includes(DEFAULT_WHATSAPP_SUGGESTIONS_LINK));

  // Approve 2★ GBP draft -> posts once and blocks any second approval
  const approvedGbp = await approveReviewResponderReply({
    restaurantId: 101,
    replyId: twoStarGbp.reply!.id,
    ownerEmail: 'psivakumar1974@gmail.com',
    idToken: 'test-token',
    deps,
  });
  assert.equal(approvedGbp.reply?.status, 'posted');
  assert.equal(googlePosts.length, 3);

  await assert.rejects(
    () =>
      approveReviewResponderReply({
        restaurantId: 101,
        replyId: twoStarGbp.reply!.id,
        ownerEmail: 'psivakumar1974@gmail.com',
        idToken: 'test-token',
        deps,
      }),
    /Duplicate replies are blocked/
  );

  // Approve 1★ Facebook draft -> moves to manual_copy_needed, then mark-pasted locks it as posted
  const oneStarFb = firstRun.createdItems.find(
    (i) => i.review.externalReviewId === 'fb_sample_005'
  )!;
  const approvedFb = await approveReviewResponderReply({
    restaurantId: 101,
    replyId: oneStarFb.reply!.id,
    ownerEmail: 'psivakumar1974@gmail.com',
    idToken: 'test-token',
    deps,
  });
  assert.equal(approvedFb.reply?.status, 'manual_copy_needed');
  assert.equal(approvedFb.reply?.manualCopyRequired, true);

  const pastedFb = await markManualReplyPasted({
    restaurantId: 101,
    replyId: oneStarFb.reply!.id,
    ownerEmail: 'psivakumar1974@gmail.com',
    idToken: 'test-token',
    deps,
  });
  assert.equal(pastedFb.reply?.status, 'posted');

  // Rejecting an already posted reply is blocked
  await assert.rejects(
    () =>
      rejectReviewResponderReply({
        restaurantId: 101,
        replyId: oneStarFb.reply!.id,
        idToken: 'test-token',
        deps,
      }),
    /already been posted/
  );

  // Rejecting an unposted manual draft succeeds cleanly
  const fourStarFb = firstRun.createdItems.find(
    (i) => i.review.externalReviewId === 'fb_sample_002'
  )!;
  const rejected = await rejectReviewResponderReply({
    restaurantId: 101,
    replyId: fourStarFb.reply!.id,
    reason: 'Will respond in person',
    idToken: 'test-token',
    deps,
  });
  assert.equal(rejected.reply?.status, 'rejected');
  assert.equal(rejected.review.replyStatus, 'rejected');
});

test('Review Responder uses exclusively new isolated Firestore collections', () => {
  assert.deepEqual(Object.values(REVIEW_RESPONDER_COLLECTIONS), [
    'reviewResponderReviews',
    'reviewResponderReplies',
    'reviewResponderSyncLogs',
    'reviewResponderTemplates',
  ]);
});

test('Review Responder saves custom positive/neutral templates and substitutes restaurant name and WhatsApp link placeholders', async () => {
  const { store } = createInMemoryStore();
  let savedTemplateConfig: any = null;
  store.getTemplateConfig = async () => savedTemplateConfig;
  store.saveTemplateConfig = async (_restaurantId, record) => {
    savedTemplateConfig = { ...record };
    return { ...record };
  };

  const { deps } = createTestDeps(store);
  const {
    renderAutoReplyTemplate,
    resetReviewResponderTemplateConfig,
    saveReviewResponderTemplateConfig,
  } = await import('../src/services/review-responder-service.ts');

  // Verify pure placeholder rendering
  const rendered = renderAutoReplyTemplate(
    'Thanks {{reviewer_name}} for visiting {{restaurant_name}}! Share ideas: {{whatsapp_link}}',
    {
      restaurantName: 'Paanagam Café',
      whatsappLink: 'https://wa.me/917871797171',
      reviewerName: 'Divya',
    }
  );
  assert.equal(
    rendered,
    'Thanks Divya for visiting Paanagam Café! Share ideas: https://wa.me/917871797171'
  );

  // Reject unsafe non-WhatsApp links
  await assert.rejects(
    () =>
      saveReviewResponderTemplateConfig({
        restaurantId: 101,
        ownerUid: 'owner_uid_1',
        idToken: 'test-token',
        input: {
          positiveTemplateTamil: 'நன்றி {{restaurant_name}} {{whatsapp_link}}',
          positiveTemplateEnglish: 'Thanks {{restaurant_name}} {{whatsapp_link}}',
          neutralTemplateTamil: 'நன்றி {{restaurant_name}} {{whatsapp_link}}',
          neutralTemplateEnglish: 'Thanks {{restaurant_name}} {{whatsapp_link}}',
          whatsappLink: 'javascript:alert(1)',
        },
        deps,
      }),
    /WhatsApp link must start with/
  );

  // Save valid custom templates
  const saved = await saveReviewResponderTemplateConfig({
    restaurantId: 101,
    ownerUid: 'owner_uid_1',
    idToken: 'test-token',
    input: {
      positiveTemplateTamil:
        'நன்றி {{reviewer_name}}! {{restaurant_name}} உங்கள் வருகையை மகிழ்கிறது: {{whatsapp_link}}',
      positiveTemplateEnglish:
        'Warm thanks {{reviewer_name}} from {{restaurant_name}}! Send suggestions here: {{whatsapp_link}}',
      neutralTemplateTamil:
        'கருத்திற்கு நன்றி {{reviewer_name}} ({{restaurant_name}}). ஆலோசனைகளுக்கு: {{whatsapp_link}}',
      neutralTemplateEnglish:
        'Appreciate your note on {{restaurant_name}}, {{reviewer_name}}. Help us improve: {{whatsapp_link}}',
      whatsappLink: 'https://wa.me/919999988888',
      useTemplatesForAutoReply: true,
    },
    deps,
  });
  assert.equal(saved.whatsappLink, 'https://wa.me/919999988888');

  // Process a new 5★ positive and 3★ neutral review and verify exact custom templates were rendered
  const run = await processIncomingReviewsForRestaurant({
    restaurantId: 101,
    restaurantName: 'Paanagam Heritage',
    ownerUid: 'owner_uid_1',
    idToken: 'test-token',
    trigger: 'simulate_review',
    incomingReviews: [
      {
        source: 'google_business',
        externalReviewId: 'gbp_custom_pos_1',
        authorName: 'Ananya',
        rating: 5,
        comment: 'Superb filter coffee!',
        reviewDate: '2026-11-26T18:00:00.000Z',
      },
      {
        source: 'google_business',
        externalReviewId: 'gbp_custom_neu_1',
        authorName: 'Bala',
        rating: 3,
        comment: 'Decent taste, average speed.',
        reviewDate: '2026-11-26T18:05:00.000Z',
      },
    ],
    modeOverride: 'test',
    deps,
  });

  const posItem = run.createdItems.find((i) => i.review.externalReviewId === 'gbp_custom_pos_1')!;
  const neuItem = run.createdItems.find((i) => i.review.externalReviewId === 'gbp_custom_neu_1')!;

  assert.equal(
    posItem.reply?.replyTextEnglish,
    'Warm thanks Ananya from Paanagam Heritage! Send suggestions here: https://wa.me/919999988888'
  );
  assert.ok(posItem.reply?.replyTextTamil.includes('Paanagam Heritage'));
  assert.ok(posItem.reply?.replyTextTamil.includes('https://wa.me/919999988888'));

  assert.equal(
    neuItem.reply?.replyTextEnglish,
    'Appreciate your note on Paanagam Heritage, Bala. Help us improve: https://wa.me/919999988888'
  );

  // Verify both camelCase and legacy snake_case placeholder rendering
  const renderedCamel = renderAutoReplyTemplate(
    'Thanks {{reviewerName}} for visiting {{restaurantName}}! Reach us: {{whatsappLink}}',
    {
      restaurantName: 'Paanagam Heritage',
      whatsappLink: 'https://wa.me/919999988888',
      reviewerName: 'Divya',
    }
  );
  assert.equal(
    renderedCamel,
    'Thanks Divya for visiting Paanagam Heritage! Reach us: https://wa.me/919999988888'
  );

  const renderedLegacy = renderAutoReplyTemplate(
    'Thanks {{reviewer_name}} for visiting {{restaurant_name}}! Reach us: {{whatsapp_link}}',
    {
      restaurantName: 'Paanagam Heritage',
      whatsappLink: 'https://wa.me/919999988888',
      reviewerName: 'Divya',
    }
  );
  assert.equal(renderedLegacy, renderedCamel);

  // Reset back to defaults
  const reset = await resetReviewResponderTemplateConfig({
    restaurantId: 101,
    ownerUid: 'owner_uid_1',
    idToken: 'test-token',
    deps,
  });
  assert.equal(reset.whatsappLink, DEFAULT_WHATSAPP_SUGGESTIONS_LINK);
  assert.ok(reset.positiveTemplateEnglish.includes('{{restaurantName}}'));
  assert.ok(reset.positiveTemplateEnglish.includes('{{whatsappLink}}'));
});
