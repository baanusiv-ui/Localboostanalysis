import assert from 'assert';
import {
  analyzeReviewWithAiOrRules,
  buildReviewDedupeKey,
  checkResponseEditInvalidation,
  computeReviewsOverview,
  detectLanguageFromText,
  filterReviews,
  generateBilingualResponseDraft,
  inferEffectiveWorkflowStatus,
} from '../src/services/reviews-intelligence.ts';
import {
  checkCrmCampaignEditInvalidation,
  computeCrmAnalytics,
  computeLoyaltySummaryFromLedger,
  DEFAULT_CRM_SEGMENTS,
  drainPendingQrSubmissions,
  evaluateCustomerMatchesSegment,
  findDuplicateCustomer,
  normalizeEmail,
  normalizePhone,
  queuePendingQrSubmission,
  signQrFormToken,
  validateChannelSendEligibility,
  verifyQrFormToken,
} from '../src/services/crm-engine.ts';
import { runDeterministicIntelligenceSuite } from '../src/services/intelligence-engine.ts';
import { requireRole } from '../src/middleware/auth.ts';
import type {
  CommunicationPreferenceRecord,
  CrmCampaignRecord,
  CustomerFeedbackRecord,
  CustomerRecord,
  CustomerSegmentRecord,
  LoyaltyAccountRecord,
  LoyaltyTransactionRecord,
  ReviewAnalysisItem,
  ReviewItem,
  ReviewResponseItem,
} from '../src/lib/api.ts';

export async function runReviewsAndCrmTestSuite(): Promise<string> {
  const prevProvider = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = 'deterministic';

  try {
    // 1. Reviews Overview Metrics, Filters, Rating Trend & Source Performance From Real Records Only
    const sampleReviews: ReviewItem[] = [
      {
        id: 101,
        restaurantId: 999,
        authorName: 'Aravindh S',
        rating: 5,
        source: 'Google Business',
        comment: 'Filter coffee and ghee roast were superb and hot!',
        reviewDate: '2026-11-16',
        sentiment: 'positive',
        topics: ['Taste', 'Food'],
        complaintFlag: false,
        replyDraft: '',
        replyStatus: 'published',
        approvedAt: '2026-11-16T10:00:00Z',
        publishedAt: '2026-11-16T10:05:00Z',
      },
      {
        id: 102,
        restaurantId: 999,
        authorName: 'மீனாட்சி',
        rating: 2,
        source: 'Google Business',
        comment: 'சர்வீஸ் மிகவும் தாமதமாக இருந்தது, waiting time 35 minutes.',
        reviewDate: '2026-11-17',
        sentiment: 'negative',
        topics: ['Waiting Time'],
        complaintFlag: true,
        replyDraft: '',
        replyStatus: 'none',
        approvedAt: null,
        publishedAt: null,
      },
    ];

    const emptyOverview = computeReviewsOverview([], [], []);
    assert.strictEqual(emptyOverview.totalReviews, 0);
    assert.strictEqual(emptyOverview.averageRating, null);
    assert.strictEqual(emptyOverview.responseCompletionRatePct, null);

    const overview = computeReviewsOverview(sampleReviews, [], []);
    assert.strictEqual(overview.totalReviews, 2);
    assert.strictEqual(overview.averageRating, 3.5);
    assert.strictEqual(overview.repliedCount, 1);
    assert.strictEqual(overview.unansweredCount, 1);
    assert.strictEqual(overview.needsAttentionCount, 1);
    assert.strictEqual(overview.responseCompletionRatePct, 50);
    assert.strictEqual(overview.ratingTrend.length, 2);
    assert.strictEqual(overview.sourcePerformance[0].source, 'Google Business');

    // 2. Separate AI Review Analysis & Original Review Preservation
    const originalCommentBefore = sampleReviews[1].comment;
    const analysis = await analyzeReviewWithAiOrRules({
      review: sampleReviews[1],
      restaurantName: 'Paanagam',
    });
    assert.strictEqual(analysis.reviewId, 102);
    assert.strictEqual(analysis.sentiment, 'Negative');
    assert.strictEqual(analysis.mainTopic, 'Waiting Time');
    assert.strictEqual(analysis.detectedLanguage, 'bilingual');
    assert.strictEqual(
      sampleReviews[1].comment,
      originalCommentBefore,
      'AI analysis must never overwrite original customer review text'
    );

    const analysisItem: ReviewAnalysisItem = {
      id: 5001,
      restaurantId: 999,
      ...analysis,
      analysedAt: '2026-11-17T12:00:00Z',
    };
    const filteredNegative = filterReviews(
      sampleReviews,
      new Map([[102, analysisItem]]),
      new Map(),
      { sentiment: 'Negative', topic: 'Waiting Time' }
    );
    assert.strictEqual(filteredNegative.length, 1);
    assert.strictEqual(filteredNegative[0].id, 102);

    // 3. Bilingual Tamil/English Drafts & Edit Invalidates Approval
    const taDraft = await generateBilingualResponseDraft({
      review: sampleReviews[1],
      analysis: analysisItem,
      restaurantName: 'Paanagam',
      brandVoice: 'Warm Tamil hospitality',
      requestedLanguage: 'bilingual',
    });
    assert.strictEqual(taDraft.language, 'bilingual');
    assert(/[\u0B80-\u0BFF]/.test(taDraft.draftText), 'Bilingual reply must include Tamil script');

    const approvedResponse: ReviewResponseItem = {
      id: 7001,
      restaurantId: 999,
      reviewId: 102,
      version: 1,
      language: 'bilingual',
      draftText: taDraft.draftText,
      destinationPlatform: 'Google Business',
      status: 'approved',
      approvedVersion: 1,
      approvedDestination: 'Google Business',
      approvedByUid: 'owner_1',
      approvedByEmail: 'owner@paanagam.test',
      approvedAt: '2026-11-17T12:10:00Z',
      rejectionReason: null,
      providerPublishId: null,
      providerResponse: null,
      publishedAt: null,
      updatedAt: '2026-11-17T12:10:00Z',
    };

    const editTextCheck = checkResponseEditInvalidation(
      approvedResponse,
      taDraft.draftText + ' Edited.',
      'Google Business'
    );
    assert.strictEqual(editTextCheck.changed, true);
    assert.strictEqual(editTextCheck.wasPreviouslyApproved, true);
    assert.strictEqual(editTextCheck.nextVersion, 2);
    assert.strictEqual(editTextCheck.nextStatus, 'awaiting_approval');

    const editDestCheck = checkResponseEditInvalidation(
      approvedResponse,
      taDraft.draftText,
      'Facebook Page'
    );
    assert.strictEqual(
      editDestCheck.changed,
      true,
      'Changing destination platform must also invalidate prior approval'
    );

    // Dedupe key verification
    const k1 = buildReviewDedupeKey({
      source: 'Google Business',
      sourceReviewId: 'accounts/1/locations/2/reviews/abc',
      authorName: 'A',
      reviewDate: '2026-11-17',
      comment: 'Hello',
    });
    const k2 = buildReviewDedupeKey({
      source: 'Google Business',
      sourceReviewId: 'accounts/1/locations/2/reviews/abc',
      authorName: 'A',
      reviewDate: '2026-11-17',
      comment: 'Hello updated',
    });
    assert.strictEqual(k1, k2);
    assert.strictEqual(detectLanguageFromText('வணக்கம்'), 'ta');
    assert.strictEqual(inferEffectiveWorkflowStatus(sampleReviews[1], analysisItem), 'needs_attention');

    // 4. CRM Contact Normalization & Duplicate Prevention (Phone, Email, POS Ref)
    assert.strictEqual(normalizePhone('98765 43210'), '+919876543210');
    assert.strictEqual(normalizeEmail('  Karthik@Example.COM '), 'karthik@example.com');

    const existingCusts: CustomerRecord[] = [
      {
        id: 1,
        restaurantId: 999,
        fullName: 'Karthik M',
        phone: '9876543210',
        normalizedPhone: '+919876543210',
        email: 'karthik@example.com',
        normalizedEmail: 'karthik@example.com',
        preferredLanguage: 'ta',
        source: 'qr_signup',
        posCustomerRef: 'POS_CUST_11',
        birthday: '1994-11-20',
        anniversary: null,
        dietaryPreferences: ['Vegetarian'],
        favouriteItems: ['Filter Coffee'],
        tags: ['regular'],
        notes: null,
        visitsCount: 5,
        totalSpend: 3400,
        avgOrderValue: 680,
        lastVisitAt: '2026-11-16',
        firstVisitAt: '2026-10-01',
        status: 'active',
        erasedAt: null,
        createdAt: '2026-10-01T09:00:00Z',
        updatedAt: '2026-11-16T18:00:00Z',
      },
      {
        id: 2,
        restaurantId: 999,
        fullName: 'Divya R',
        phone: '+919111122222',
        normalizedPhone: '+919111122222',
        email: null,
        normalizedEmail: null,
        preferredLanguage: 'en',
        source: 'manual',
        posCustomerRef: null,
        birthday: null,
        anniversary: null,
        dietaryPreferences: [],
        favouriteItems: [],
        tags: [],
        notes: null,
        visitsCount: 2,
        totalSpend: 900,
        avgOrderValue: 450,
        lastVisitAt: '2026-10-01', // ~47 days before 2026-11-17 => At-Risk
        firstVisitAt: '2026-09-10',
        status: 'active',
        erasedAt: null,
        createdAt: '2026-09-10T09:00:00Z',
        updatedAt: '2026-10-01T18:00:00Z',
      },
    ];

    assert.strictEqual(
      findDuplicateCustomer(existingCusts, { phone: '+91 98765-43210' })?.matchedBy,
      'phone'
    );
    assert.strictEqual(
      findDuplicateCustomer(existingCusts, { email: 'KARTHIK@EXAMPLE.COM' })?.matchedBy,
      'email'
    );
    assert.strictEqual(
      findDuplicateCustomer(existingCusts, { posCustomerRef: 'POS_CUST_11' })?.matchedBy,
      'pos_ref'
    );

    // 5. Explicit Per-Channel Opt-In, Withdrawal & Do-Not-Contact Enforcement
    const prefActiveWaNoSms: CommunicationPreferenceRecord = {
      id: 1,
      restaurantId: 999,
      customerId: 1,
      whatsappOptIn: true,
      smsOptIn: false,
      emailOptIn: false,
      doNotContact: false,
      preferredLanguage: 'ta',
      updatedAt: '2026-11-16T18:00:00Z',
    };
    assert.strictEqual(validateChannelSendEligibility(existingCusts[0], prefActiveWaNoSms, 'whatsapp').eligible, true);
    assert.strictEqual(validateChannelSendEligibility(existingCusts[0], prefActiveWaNoSms, 'sms').eligible, false);
    assert.strictEqual(
      validateChannelSendEligibility(
        existingCusts[0],
        { ...prefActiveWaNoSms, doNotContact: true },
        'whatsapp'
      ).eligible,
      false
    );
    assert.strictEqual(
      validateChannelSendEligibility({ ...existingCusts[0], status: 'erased' }, prefActiveWaNoSms, 'whatsapp').eligible,
      false
    );

    // 6. Dynamic Segment Evaluation Across Default Segments
    const loyaltyAcc: LoyaltyAccountRecord = {
      id: 1,
      restaurantId: 999,
      customerId: 1,
      pointsBalance: 300,
      lifetimeEarned: 350,
      lifetimeRedeemed: 50,
      lifetimeExpired: 0,
      tier: 'Silver Member',
      updatedAt: '2026-11-16T18:00:00Z',
    };
    const loyalDef = DEFAULT_CRM_SEGMENTS.find((s) => s.slug === 'loyal_customers')!;
    const atRiskDef = DEFAULT_CRM_SEGMENTS.find((s) => s.slug === 'at_risk_customers')!;
    const birthdayDef = DEFAULT_CRM_SEGMENTS.find((s) => s.slug === 'birthday_customers')!;
    const makeSeg = (d: typeof loyalDef, id: number): CustomerSegmentRecord => ({
      id,
      restaurantId: 999,
      name: d.name,
      slug: d.slug,
      description: d.description,
      segmentType: 'system_dynamic',
      rules: d.rules,
      memberCount: 0,
      updatedAt: '2026-11-17T00:00:00Z',
    });

    const refNow = new Date('2026-11-17T12:00:00Z');
    assert.strictEqual(
      evaluateCustomerMatchesSegment({
        customer: existingCusts[0],
        segment: makeSeg(loyalDef, 1),
        loyaltyAccount: loyaltyAcc,
        referenceDate: refNow,
      }),
      true
    );
    assert.strictEqual(
      evaluateCustomerMatchesSegment({
        customer: existingCusts[0],
        segment: makeSeg(birthdayDef, 2),
        referenceDate: refNow,
      }),
      true
    );
    assert.strictEqual(
      evaluateCustomerMatchesSegment({
        customer: existingCusts[1],
        segment: makeSeg(atRiskDef, 3),
        referenceDate: refNow,
      }),
      true
    );

    // 7. Immutable Append-Only Loyalty Points Ledger + Expiry Handling
    const ledger: LoyaltyTransactionRecord[] = [
      {
        id: 1,
        restaurantId: 999,
        customerId: 1,
        loyaltyAccountId: 1,
        txType: 'earn',
        pointsDelta: 200,
        balanceAfter: 200,
        reason: 'Dine-in earn',
        rewardId: null,
        expiresAt: '2027-05-01',
        referenceId: null,
        actorUid: 'owner_1',
        createdAt: '2026-11-01T10:00:00Z',
      },
      {
        id: 2,
        restaurantId: 999,
        customerId: 1,
        loyaltyAccountId: 1,
        txType: 'earn',
        pointsDelta: 50,
        balanceAfter: 250,
        reason: 'Promo bonus expired',
        rewardId: null,
        expiresAt: '2026-11-10', // already expired by 2026-11-17
        referenceId: null,
        actorUid: 'owner_1',
        createdAt: '2026-11-02T10:00:00Z',
      },
      {
        id: 3,
        restaurantId: 999,
        customerId: 1,
        loyaltyAccountId: 1,
        txType: 'redeem',
        pointsDelta: -80,
        balanceAfter: 120,
        reason: 'Filter coffee reward',
        rewardId: 1,
        expiresAt: null,
        referenceId: null,
        actorUid: 'owner_1',
        createdAt: '2026-11-05T10:00:00Z',
      },
    ];
    const loyaltySummary = computeLoyaltySummaryFromLedger(ledger, refNow);
    assert.strictEqual(loyaltySummary.lifetimeEarned, 250);
    assert.strictEqual(loyaltySummary.lifetimeRedeemed, 80);
    assert.strictEqual(loyaltySummary.lifetimeExpired, 50);
    assert.strictEqual(loyaltySummary.pointsBalance, 120);

    // 8. CRM Campaign Edit Invalidates Approval
    const approvedCampaign: CrmCampaignRecord = {
      id: 90,
      restaurantId: 999,
      name: 'Karthigai Deepam Special',
      channel: 'whatsapp',
      segmentId: 1,
      language: 'bilingual',
      messageBody: 'Enjoy special sweets this weekend!',
      scheduledAt: null,
      version: 1,
      status: 'approved',
      approvedVersion: 1,
      approvedByUid: 'owner_1',
      approvedByEmail: 'owner@paanagam.test',
      approvedAt: '2026-11-17T09:00:00Z',
      eligibleCount: 1,
      sentCount: 0,
      failedCount: 0,
      lastSendError: null,
      updatedAt: '2026-11-17T09:00:00Z',
    };
    const campEdit = checkCrmCampaignEditInvalidation(approvedCampaign, {
      messageBody: 'Updated copy requiring re-approval!',
    });
    assert.strictEqual(campEdit.changed, true);
    assert.strictEqual(campEdit.wasPreviouslyApproved, true);
    assert.strictEqual(campEdit.nextVersion, 2);

    // 9. Signed QR Token & Queue Drain Validation + RBAC Enforcement
    const sig = signQrFormToken(999, 12);
    assert.strictEqual(verifyQrFormToken(999, 12, sig), true);
    assert.strictEqual(verifyQrFormToken(999, 13, sig), false);
    assert.strictEqual(verifyQrFormToken(999, 12, 'tampered_signature_12345'), false);

    queuePendingQrSubmission({
      id: 'q-1',
      restaurantId: 999,
      formId: 12,
      formType: 'customer_signup',
      fullName: 'QR Guest',
      phone: '+919999988888',
      email: null,
      preferredLanguage: 'ta',
      whatsappOptIn: false,
      smsOptIn: false,
      emailOptIn: false,
      submittedAt: '2026-11-17T12:00:00Z',
    });
    const drained = drainPendingQrSubmissions(999);
    assert.strictEqual(drained.length, 1);
    assert.strictEqual(drained[0].whatsappOptIn, false);

    // RBAC checks: operator blocked from owner-only approvals/publishing/erasure
    const testRoleGate = (
      role: 'owner' | 'manager' | 'operator',
      allowed: Array<'owner' | 'manager' | 'operator'>
    ): boolean => {
      let nextCalled = false;
      let statusCode = 200;
      const middleware = requireRole(allowed);
      const mockReq = { memberRole: role } as any;
      const mockRes = {
        status(code: number) {
          statusCode = code;
          return this;
        },
        json() {
          return this;
        },
      } as any;
      middleware(mockReq, mockRes, () => {
        nextCalled = true;
      });
      return nextCalled && statusCode === 200;
    };
    assert.strictEqual(testRoleGate('operator', ['owner']), false);
    assert.strictEqual(testRoleGate('manager', ['owner']), false);
    assert.strictEqual(testRoleGate('owner', ['owner']), true);
    assert.strictEqual(testRoleGate('operator', ['owner', 'manager', 'operator']), true);

    // 10. CRM Analytics + Growth Intelligence Integration
    const feedbacks: CustomerFeedbackRecord[] = [
      {
        id: 1,
        restaurantId: 999,
        customerId: 1,
        guestName: 'Karthik M',
        rating: 4,
        category: 'Food',
        comment: 'Great pongal',
        source: 'qr_form',
        resolutionStatus: 'open',
        linkedReviewId: null,
        createdAt: '2026-11-17T08:00:00Z',
      },
    ];
    const crmAnalytics = computeCrmAnalytics({
      customers: existingCusts,
      preferences: [prefActiveWaNoSms],
      events: [],
      loyaltyAccounts: [loyaltyAcc],
      memberships: [],
      referrals: [],
      feedbacks,
      campaigns: [approvedCampaign],
    });
    assert.strictEqual(crmAnalytics.totalCustomers, 2);
    assert.strictEqual(crmAnalytics.repeatCustomerRatePct, 100);
    assert.strictEqual(crmAnalytics.consentReach.whatsappOptedIn, 1);
    assert.strictEqual(crmAnalytics.consentReach.smsOptedIn, 0);

    const suiteWithCrm = runDeterministicIntelligenceSuite({
      restaurantId: 999,
      restaurantName: 'Paanagam',
      reviews: sampleReviews,
      crmSummary: {
        totalCustomers: crmAnalytics.totalCustomers,
        repeatCustomerRatePct: crmAnalytics.repeatCustomerRatePct,
        optedInReach: crmAnalytics.consentReach.anyChannelOptedIn,
        outstandingPoints: crmAnalytics.loyalty.totalPointsOutstanding,
        openFeedbacksCount: crmAnalytics.unresolvedFeedbacksCount,
        reviewResponseRatePct: overview.responseCompletionRatePct,
      },
    });
    assert.strictEqual(suiteWithCrm.growth.crmCustomersCount, 2);
    assert.strictEqual(suiteWithCrm.growth.consentedReachCount, 1);
    assert.strictEqual(suiteWithCrm.growth.repeatCustomerPct, 100);

    // 11. Live Endpoint Security & Signed QR Locks on Running Server
    const lockedEndpoints = [
      { method: 'GET', path: '/api/v1/restaurants/1/reviews-intel' },
      { method: 'POST', path: '/api/v1/restaurants/1/reviews-intel/sync' },
      { method: 'POST', path: '/api/v1/restaurants/1/reviews-intel/1/response-approval' },
      { method: 'GET', path: '/api/v1/restaurants/1/crm' },
      { method: 'POST', path: '/api/v1/restaurants/1/crm/customers' },
      { method: 'POST', path: '/api/v1/restaurants/1/crm/customers/1/erasure' },
      { method: 'POST', path: '/api/v1/restaurants/1/crm/pos-sync' },
      { method: 'POST', path: '/api/v1/restaurants/1/crm/campaigns/1/send' },
    ];
    for (const ep of lockedEndpoints) {
      const res = await fetch(`http://localhost:3000${ep.path}`, {
        method: ep.method,
        headers: { 'Content-Type': 'application/json' },
        ...(ep.method !== 'GET' ? { body: JSON.stringify({}) } : {}),
      });
      assert.strictEqual(
        res.status,
        401,
        `Expected 401 Unauthorized for ${ep.method} ${ep.path}, got ${res.status}`
      );
    }

    // Tampered QR signature rejected with 403
    const badQrRes = await fetch('http://localhost:3000/api/v1/public/qr/1/1?sig=invalid_sig');
    assert.strictEqual(badQrRes.status, 403, 'Tampered QR signature must return 403');

    return 'Verified all Reviews Intelligence & Restaurant CRM domain invariants, approval invalidation, consent/ledger immutability, QR HMAC locks, RBAC & Growth Intelligence integration';
  } finally {
    if (prevProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = prevProvider;
  }
}
