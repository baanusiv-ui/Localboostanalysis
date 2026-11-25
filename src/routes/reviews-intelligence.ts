import { Router, type Response } from 'express';
import {
  deleteDoc,
  getDoc,
  nextNumericId,
  patchDoc,
  queryCollection,
  setDoc,
} from '../db/firestore-rest.ts';
import { decryptCredential } from '../lib/crypto.ts';
import type {
  Integration,
  ReviewAnalysisItem,
  ReviewItem,
  ReviewResponseApprovalItem,
  ReviewResponseItem,
  ReviewResponseTemplateItem,
  ReviewSourceItem,
  ReviewSyncLogItem,
} from '../lib/api.ts';
import {
  requireAuth,
  requireRole,
  verifyRestaurantTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  analyzeReviewWithAiOrRules,
  buildReviewDedupeKey,
  checkResponseEditInvalidation,
  computeReviewCommentHash,
  computeReviewsOverview,
  detectLanguageFromText,
  filterReviews,
  generateBilingualResponseDraft,
  inferEffectiveWorkflowStatus,
  validateAndSanitizeReviewTemplateInput,
  type ReviewFilterParams,
} from '../services/reviews-intelligence.ts';
import { aiRateLimiter, handleAiRouteError } from '../middleware/ai-error.ts';

export const reviewsIntelligenceRouter = Router();

async function logReviewsAudit(params: {
  organisationId: number;
  restaurantId: number;
  ownerUid: string;
  actorUid: string;
  action: string;
  entityType: string;
  entityId: string | number;
  metadata?: Record<string, unknown>;
  idToken: string;
}) {
  try {
    const id = nextNumericId();
    await setDoc(
      `organisations/${params.organisationId}/auditLogs/${id}`,
      {
        id,
        organisationId: params.organisationId,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        actorUid: params.actorUid,
        action: params.action.slice(0, 120),
        entityType: params.entityType.slice(0, 80),
        entityId: String(params.entityId).slice(0, 128),
        metadata: params.metadata ?? {},
        createdAt: new Date().toISOString(),
      },
      params.idToken
    );
  } catch (err) {
    console.error('Reviews audit log write error:', err);
  }
}

async function ensureAndRefreshReviewSources(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
}): Promise<ReviewSourceItem[]> {
  const rParent = `restaurants/${params.restaurantId}`;
  const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: params.ownerUid }];

  const [existingSources, integrations] = await Promise.all([
    queryCollection<ReviewSourceItem>(rParent, 'reviewSources', ownerFilter, params.idToken).catch(() => []),
    queryCollection<Integration>(rParent, 'integrations', ownerFilter, params.idToken).catch(() => []),
  ]);

  const gbpInt = integrations.find((i) => i.provider === 'google_business');
  const fbInt = integrations.find((i) => i.provider === 'facebook');
  const igInt = integrations.find((i) => i.provider === 'instagram');

  const mapIntStatus = (int?: Integration): ReviewSourceItem['connectionStatus'] => {
    if (!int) return 'Not Connected';
    if (int.status === 'connected') return 'Connected';
    if (int.status === 'expired') return 'Expired';
    if (int.status === 'error') return 'Error';
    return 'Not Connected';
  };

  const desiredDefaults: Array<{
    platform: ReviewSourceItem['platform'];
    displayName: string;
    connectionStatus: ReviewSourceItem['connectionStatus'];
    accountIdentity: string | null;
  }> = [
    {
      platform: 'google_business',
      displayName: 'Google Business Profile',
      connectionStatus: mapIntStatus(gbpInt),
      accountIdentity: gbpInt?.accountIdentity || null,
    },
    {
      platform: 'facebook',
      displayName: 'Facebook Page Recommendations',
      connectionStatus: mapIntStatus(fbInt),
      accountIdentity: fbInt?.accountIdentity || null,
    },
    {
      platform: 'instagram',
      displayName: 'Instagram Comments & Mentions',
      connectionStatus: mapIntStatus(igInt),
      accountIdentity: igInt?.accountIdentity || null,
    },
    {
      platform: 'localboost_qr',
      displayName: 'LocalBoost QR Feedback Portal',
      connectionStatus: 'Connected',
      accountIdentity: 'Native Dining Table QR Portal',
    },
  ];

  const nowIso = new Date().toISOString();
  const byPlatform = new Map<string, ReviewSourceItem>();
  for (const s of existingSources) {
    byPlatform.set(s.platform, s);
  }

  for (const def of desiredDefaults) {
    const existing = byPlatform.get(def.platform);
    if (!existing) {
      const id = nextNumericId();
      const doc: ReviewSourceItem & { ownerUid: string } = {
        id,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        platform: def.platform,
        displayName: def.displayName,
        connectionStatus: def.connectionStatus,
        accountIdentity: def.accountIdentity,
        syncCursor: null,
        lastSyncAt: null,
        lastError: null,
        totalSynced: 0,
        autoAnalyse: true,
        defaultReplyLanguage: 'match_customer',
        updatedAt: nowIso,
      };
      await setDoc(`${rParent}/reviewSources/${id}`, doc, params.idToken);
      byPlatform.set(def.platform, doc);
    } else if (
      existing.connectionStatus !== def.connectionStatus ||
      (def.accountIdentity && existing.accountIdentity !== def.accountIdentity)
    ) {
      const updated = await patchDoc<ReviewSourceItem>(
        `${rParent}/reviewSources/${existing.id}`,
        {
          connectionStatus: def.connectionStatus,
          accountIdentity: def.accountIdentity ?? existing.accountIdentity ?? null,
          updatedAt: nowIso,
        },
        params.idToken
      );
      byPlatform.set(def.platform, updated);
    }
  }

  return Array.from(byPlatform.values()).sort((a, b) => a.id - b.id);
}

// 1. Complete Reviews Intelligence workspace payload + overview metrics + filters
reviewsIntelligenceRouter.get(
  '/restaurants/:restaurantId/reviews-intel',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];

      const [reviews, analyses, responses, approvals, syncLogs, sources, templates] = await Promise.all([
        queryCollection<ReviewItem>(rParent, 'reviews', ownerFilter, token),
        queryCollection<ReviewAnalysisItem>(rParent, 'reviewAnalyses', ownerFilter, token).catch(() => []),
        queryCollection<ReviewResponseItem>(rParent, 'reviewResponses', ownerFilter, token).catch(() => []),
        queryCollection<ReviewResponseApprovalItem>(rParent, 'reviewResponseApprovals', ownerFilter, token).catch(() => []),
        queryCollection<ReviewSyncLogItem>(rParent, 'reviewSyncLogs', ownerFilter, token).catch(() => []),
        ensureAndRefreshReviewSources({ restaurantId, ownerUid: uid, idToken: token }),
        queryCollection<ReviewResponseTemplateItem>(rParent, 'reviewResponseTemplates', ownerFilter, token).catch(() => []),
      ]);

      const analysesMap = new Map<number, ReviewAnalysisItem>();
      for (const a of analyses) analysesMap.set(a.reviewId, a);
      const responsesMap = new Map<number, ReviewResponseItem>();
      for (const r of responses) responsesMap.set(r.reviewId, r);

      const filters: ReviewFilterParams = {
        range: (req.query.range as any) || 'all',
        startDate: req.query.startDate ? String(req.query.startDate) : undefined,
        endDate: req.query.endDate ? String(req.query.endDate) : undefined,
        source: req.query.source ? String(req.query.source) : 'all',
        rating: req.query.rating ? Number(req.query.rating) : null,
        sentiment: req.query.sentiment ? String(req.query.sentiment) : 'all',
        status: req.query.status ? String(req.query.status) : 'all',
        topic: req.query.topic ? String(req.query.topic) : 'all',
        search: req.query.search ? String(req.query.search) : '',
      };

      const filteredReviews = filterReviews(reviews, analysesMap, responsesMap, filters)
        .map((rev) => ({
          ...rev,
          workflowStatus: inferEffectiveWorkflowStatus(
            rev,
            analysesMap.get(rev.id),
            responsesMap.get(rev.id)
          ),
        }))
        .sort((a, b) => Number(b.id) - Number(a.id));

      const overview = computeReviewsOverview(reviews, analyses, responses, {
        range: filters.range,
        startDate: filters.startDate,
        endDate: filters.endDate,
        source: filters.source,
        rating: filters.rating,
        sentiment: filters.sentiment,
        status: filters.status,
      });

      approvals.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      syncLogs.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      templates.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));

      res.json({
        reviews: filteredReviews,
        allReviewsCount: reviews.length,
        analyses,
        responses,
        approvals: approvals.slice(0, 80),
        sources,
        syncLogs: syncLogs.slice(0, 40),
        templates,
        overview,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load Reviews Intelligence workspace.' });
    }
  }
);

// 2. Update Review Source Settings (auto-analyse, default reply language)
reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/sources/:platform/settings',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const platform = String(req.params.platform);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const sources = await ensureAndRefreshReviewSources({ restaurantId, ownerUid: uid, idToken: token });
      const target = sources.find((s) => s.platform === platform);
      if (!target) return res.status(404).json({ error: `Review source '${platform}' not found.` });

      const autoAnalyse =
        req.body.autoAnalyse !== undefined ? Boolean(req.body.autoAnalyse) : target.autoAnalyse;
      const defaultReplyLanguage = ['en', 'ta', 'bilingual', 'match_customer'].includes(
        req.body.defaultReplyLanguage
      )
        ? req.body.defaultReplyLanguage
        : target.defaultReplyLanguage;

      const updated = await patchDoc<ReviewSourceItem>(
        `restaurants/${restaurantId}/reviewSources/${target.id}`,
        {
          autoAnalyse,
          defaultReplyLanguage,
          updatedAt: new Date().toISOString(),
        },
        token
      );
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update review source settings.' });
    }
  }
);

// 3. Official API Sync for Connected Review Sources (Google Business / Meta) — Zero Scraping
reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/sync',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const platform = String(req.body?.platform || 'google_business');
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const sources = await ensureAndRefreshReviewSources({ restaurantId, ownerUid: uid, idToken: token });
      const sourceDoc = sources.find((s) => s.platform === platform);
      const nowIso = new Date().toISOString();

      const writeSyncLog = async (payload: {
        status: 'success' | 'error' | 'unavailable';
        fetchedCount: number;
        importedCount: number;
        updatedCount: number;
        duplicatesSkipped: number;
        errorMessage?: string | null;
      }) => {
        const logId = nextNumericId();
        return setDoc(
          `${rParent}/reviewSyncLogs/${logId}`,
          {
            id: logId,
            restaurantId,
            ownerUid: uid,
            platform,
            status: payload.status,
            fetchedCount: payload.fetchedCount,
            importedCount: payload.importedCount,
            updatedCount: payload.updatedCount,
            duplicatesSkipped: payload.duplicatesSkipped,
            errorMessage: payload.errorMessage ? String(payload.errorMessage).slice(0, 1000) : null,
            createdAt: nowIso,
          },
          token
        );
      };

      if (platform !== 'google_business') {
        const msg =
          platform === 'localboost_qr'
            ? 'LocalBoost QR feedback syncs automatically on form submission.'
            : `${platform === 'facebook' ? 'Facebook Page Recommendations' : 'Instagram Comments'} official API sync requires connected Meta Business OAuth & Page review permissions.`;
        const log = await writeSyncLog({
          status: 'unavailable',
          fetchedCount: 0,
          importedCount: 0,
          updatedCount: 0,
          duplicatesSkipped: 0,
          errorMessage: msg,
        });
        return res.status(platform === 'localboost_qr' ? 200 : 409).json({
          synced: false,
          unavailable: true,
          message: msg,
          syncLog: log,
        });
      }

      const credRow = await getDoc<Record<string, any>>(`${rParent}/credentials/google_business`, token);
      if (!credRow) {
        const errMsg =
          'Google Business Profile is not connected. Connect OAuth2 in Google Business or Channel Connections before syncing reviews.';
        if (sourceDoc) {
          await patchDoc(
            `${rParent}/reviewSources/${sourceDoc.id}`,
            { connectionStatus: 'Not Connected', lastError: errMsg, updatedAt: nowIso },
            token
          );
        }
        const log = await writeSyncLog({
          status: 'unavailable',
          fetchedCount: 0,
          importedCount: 0,
          updatedCount: 0,
          duplicatesSkipped: 0,
          errorMessage: errMsg,
        });
        return res.status(409).json({ error: errMsg, code: 'OAUTH_REQUIRED', syncLog: log });
      }

      if (new Date(credRow.expiresAt).getTime() <= Date.now()) {
        const errMsg = 'Google Business OAuth2 session has expired. Reconnect with Google to resume review sync.';
        if (sourceDoc) {
          await patchDoc(
            `${rParent}/reviewSources/${sourceDoc.id}`,
            { connectionStatus: 'Expired', lastError: errMsg, updatedAt: nowIso },
            token
          );
        }
        const log = await writeSyncLog({
          status: 'error',
          fetchedCount: 0,
          importedCount: 0,
          updatedCount: 0,
          duplicatesSkipped: 0,
          errorMessage: errMsg,
        });
        return res.status(401).json({ error: errMsg, code: 'TOKEN_EXPIRED', syncLog: log });
      }

      const decrypted = decryptCredential<{ accessToken: string; email?: string }>(
        credRow.encryptedPayload,
        credRow.iv,
        credRow.authTag
      );

      const ints = await queryCollection<Integration>(rParent, 'integrations', ownerFilter, token);
      const gbpInt = ints.find((i) => i.provider === 'google_business');
      const selectedLocationName = gbpInt?.metadata?.selectedLocationName as string | undefined;

      if (!selectedLocationName || !selectedLocationName.includes('locations/')) {
        const errMsg =
          'No Google Business location resource ID selected. Run Google Business Profile Sync first to bind an official GBP location.';
        if (sourceDoc) {
          await patchDoc(
            `${rParent}/reviewSources/${sourceDoc.id}`,
            { connectionStatus: 'Error', lastError: errMsg, updatedAt: nowIso },
            token
          );
        }
        const log = await writeSyncLog({
          status: 'unavailable',
          fetchedCount: 0,
          importedCount: 0,
          updatedCount: 0,
          duplicatesSkipped: 0,
          errorMessage: errMsg,
        });
        return res.status(409).json({ error: errMsg, code: 'LOCATION_REQUIRED', syncLog: log });
      }

      // Official GBP Reviews API paginated fetch (max 5 pages per manual sync to remain bounded)
      let pageToken: string | null = null;
      let pageCount = 0;
      const fetchedExternal: Array<Record<string, any>> = [];
      let apiErrorMessage: string | null = null;

      while (pageCount < 5) {
        pageCount += 1;
        const url = new URL(`https://mybusiness.googleapis.com/v4/${selectedLocationName}/reviews`);
        url.searchParams.set('pageSize', '50');
        if (pageToken) url.searchParams.set('pageToken', pageToken);

        const apiRes = await fetch(url.toString(), {
          headers: { Authorization: `Bearer ${decrypted.accessToken}` },
        });
        if (!apiRes.ok) {
          const text = await apiRes.text().catch(() => '');
          apiErrorMessage = `Google Business Reviews API HTTP ${apiRes.status}: ${text.slice(0, 260)}`;
          break;
        }
        const json: any = await apiRes.json();
        const batch = Array.isArray(json.reviews) ? json.reviews : [];
        fetchedExternal.push(...batch);
        pageToken = json.nextPageToken || null;
        if (!pageToken) break;
      }

      if (apiErrorMessage && fetchedExternal.length === 0) {
        if (sourceDoc) {
          await patchDoc(
            `${rParent}/reviewSources/${sourceDoc.id}`,
            { connectionStatus: 'Error', lastError: apiErrorMessage, updatedAt: nowIso },
            token
          );
        }
        const log = await writeSyncLog({
          status: 'error',
          fetchedCount: 0,
          importedCount: 0,
          updatedCount: 0,
          duplicatesSkipped: 0,
          errorMessage: apiErrorMessage,
        });
        return res.status(502).json({ error: apiErrorMessage, syncLog: log });
      }

      const existingReviews = await queryCollection<ReviewItem>(rParent, 'reviews', ownerFilter, token);
      const existingByDedupe = new Map<string, ReviewItem>();
      for (const r of existingReviews) {
        existingByDedupe.set(
          buildReviewDedupeKey({
            source: r.source,
            sourceReviewId: r.sourceReviewId,
            authorName: r.authorName,
            reviewDate: r.reviewDate,
            comment: r.comment,
          }),
          r
        );
      }

      const starMap: Record<string, number> = {
        FIVE: 5,
        FOUR: 4,
        THREE: 3,
        TWO: 2,
        ONE: 1,
      };

      let importedCount = 0;
      let updatedCount = 0;
      let duplicatesSkipped = 0;
      const seenRemoteIds = new Set<string>();

      for (const ext of fetchedExternal) {
        const sourceReviewId = String(ext.name || ext.reviewId || '').trim();
        if (sourceReviewId) seenRemoteIds.add(sourceReviewId);
        const authorName = String(ext.reviewer?.displayName || 'Google Guest').slice(0, 160);
        const comment = String(ext.comment || '(Star rating submitted without comment)').slice(0, 4000);
        const rating = starMap[String(ext.starRating || '').toUpperCase()] || Number(ext.starRating) || 5;
        const reviewDate = String(ext.updateTime || ext.createTime || nowIso).slice(0, 10);
        const dedupeKey = buildReviewDedupeKey({
          source: 'Google Business',
          sourceReviewId,
          authorName,
          reviewDate,
          comment,
        });

        const existing = existingByDedupe.get(dedupeKey);
        if (existing) {
          const nextHash = computeReviewCommentHash(comment);
          if (existing.originalCommentHash !== nextHash || existing.rating !== rating) {
            await patchDoc(
              `${rParent}/reviews/${existing.id}`,
              {
                workflowStatus: existing.workflowStatus || 'new',
                updatedAt: nowIso,
              },
              token
            );
            updatedCount += 1;
          } else {
            duplicatesSkipped += 1;
          }
          continue;
        }

        const revId = nextNumericId();
        const lang = detectLanguageFromText(comment);
        const created = await setDoc<ReviewItem & { ownerUid: string }>(
          `${rParent}/reviews/${revId}`,
          {
            id: revId,
            restaurantId,
            ownerUid: uid,
            authorName,
            rating,
            source: 'Google Business',
            sourceReviewId: sourceReviewId || null,
            locationName: selectedLocationName,
            comment,
            originalCommentHash: computeReviewCommentHash(comment),
            reviewDate,
            sentiment: rating >= 4 ? 'positive' : rating === 3 ? 'neutral' : 'negative',
            topics: [],
            complaintFlag: rating <= 2,
            replyDraft: ext.reviewReply?.comment ? String(ext.reviewReply.comment) : '',
            replyStatus: ext.reviewReply?.comment ? 'published' : 'none',
            workflowStatus: ext.reviewReply?.comment ? 'replied' : rating <= 2 ? 'needs_attention' : 'new',
            language: lang,
            approvedByUid: null,
            approvedAt: null,
            publishedAt: ext.reviewReply?.updateTime || null,
            updatedAt: nowIso,
            createdAt: nowIso,
          } as any,
          token
        );
        importedCount += 1;

        if (sourceDoc?.autoAnalyse !== false) {
          try {
            const analysed = await analyzeReviewWithAiOrRules({
              review: created,
              restaurantName: restaurant.name,
              restaurantId,
              ownerUid: uid,
              idToken: token,
            });
            const analysisId = nextNumericId();
            await setDoc(
              `${rParent}/reviewAnalyses/${analysisId}`,
              {
                id: analysisId,
                restaurantId,
                ownerUid: uid,
                ...analysed,
                analysedAt: nowIso,
              },
              token
            );
          } catch (autoErr: any) {
            console.warn(
              `[Reviews Sync] Imported review #${created.id} preserved; auto-AI analysis deferred (${autoErr?.message || 'provider unavailable'}).`
            );
          }
        }
      }

      if (sourceDoc) {
        await patchDoc(
          `${rParent}/reviewSources/${sourceDoc.id}`,
          {
            connectionStatus: 'Connected',
            lastSyncAt: nowIso,
            lastError: null,
            totalSynced: Number(sourceDoc.totalSynced || 0) + importedCount,
            updatedAt: nowIso,
          },
          token
        );
      }

      const log = await writeSyncLog({
        status: 'success',
        fetchedCount: fetchedExternal.length,
        importedCount,
        updatedCount,
        duplicatesSkipped,
        errorMessage: null,
      });

      await logReviewsAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'reviews.source_synced',
        entityType: 'review_source',
        entityId: platform,
        metadata: { fetched: fetchedExternal.length, importedCount, updatedCount, duplicatesSkipped },
        idToken: token,
      });

      res.json({
        synced: true,
        fetchedCount: fetchedExternal.length,
        importedCount,
        updatedCount,
        duplicatesSkipped,
        syncLog: log,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Review sync failed.' });
    }
  }
);

// 4. Separate AI Review Analysis (Preserves Original Review Permanently)
reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/:reviewId/analyse',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const reviewId = Number(req.params.reviewId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const review = await getDoc<ReviewItem>(`${rParent}/reviews/${reviewId}`, token);
      if (!review) return res.status(404).json({ error: 'Review not found.' });

      const analysed = await analyzeReviewWithAiOrRules({
        review,
        restaurantName: restaurant.name,
        restaurantId,
        ownerUid: uid,
        idToken: token,
      });
      const nowIso = new Date().toISOString();

      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const existingAnalyses = await queryCollection<ReviewAnalysisItem>(
        rParent,
        'reviewAnalyses',
        ownerFilter,
        token
      ).catch(() => []);
      const existing = existingAnalyses.find((a) => Number(a.reviewId) === reviewId);

      let savedAnalysis: ReviewAnalysisItem;
      if (existing) {
        savedAnalysis = await patchDoc<ReviewAnalysisItem>(
          `${rParent}/reviewAnalyses/${existing.id}`,
          { ...analysed, analysedAt: nowIso },
          token
        );
      } else {
        const analysisId = nextNumericId();
        savedAnalysis = await setDoc<ReviewAnalysisItem & { ownerUid: string }>(
          `${rParent}/reviewAnalyses/${analysisId}`,
          {
            id: analysisId,
            restaurantId,
            ownerUid: uid,
            ...analysed,
            analysedAt: nowIso,
          },
          token
        );
      }

      const nextWorkflow =
        review.workflowStatus === 'replied' || review.replyStatus === 'published'
          ? 'replied'
          : analysed.urgency === 'high' || analysed.urgency === 'critical' || analysed.sentiment === 'Negative'
            ? 'needs_attention'
            : review.workflowStatus === 'approved' || review.workflowStatus === 'awaiting_approval'
              ? review.workflowStatus
              : 'analysed';

      await patchDoc(
        `${rParent}/reviews/${reviewId}`,
        {
          sentiment: analysed.sentiment.toLowerCase(),
          topics: [analysed.mainTopic, ...analysed.secondaryTopics].slice(0, 10),
          complaintFlag: analysed.sentiment === 'Negative',
          language: analysed.detectedLanguage,
          workflowStatus: nextWorkflow,
          updatedAt: nowIso,
        },
        token
      );

      res.json({ analysis: savedAnalysis, workflowStatus: nextWorkflow });
    } catch (error: any) {
      handleAiRouteError(res, error, 'Review AI analysis failed.');
    }
  }
);

// 5. Batch Analyse All Unanalysed Reviews
reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/analyse-all',
  requireAuth,
  requireRole(['owner', 'manager']),
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const [reviews, existingAnalyses] = await Promise.all([
        queryCollection<ReviewItem>(rParent, 'reviews', ownerFilter, token),
        queryCollection<ReviewAnalysisItem>(rParent, 'reviewAnalyses', ownerFilter, token).catch(() => []),
      ]);

      const analysedIds = new Set(existingAnalyses.map((a) => Number(a.reviewId)));
      const pending = reviews.filter((r) => !analysedIds.has(Number(r.id)));
      const nowIso = new Date().toISOString();
      let analysedCount = 0;

      for (const review of pending.slice(0, 25)) {
        const analysed = await analyzeReviewWithAiOrRules({
          review,
          restaurantName: restaurant.name,
          restaurantId,
          ownerUid: uid,
          idToken: token,
        });
        const analysisId = nextNumericId();
        await setDoc(
          `${rParent}/reviewAnalyses/${analysisId}`,
          {
            id: analysisId,
            restaurantId,
            ownerUid: uid,
            ...analysed,
            analysedAt: nowIso,
          },
          token
        );
        await patchDoc(
          `${rParent}/reviews/${review.id}`,
          {
            sentiment: analysed.sentiment.toLowerCase(),
            topics: [analysed.mainTopic, ...analysed.secondaryTopics].slice(0, 10),
            complaintFlag: analysed.sentiment === 'Negative',
            language: analysed.detectedLanguage,
            workflowStatus:
              review.replyStatus === 'published'
                ? 'replied'
                : analysed.sentiment === 'Negative'
                  ? 'needs_attention'
                  : 'analysed',
            updatedAt: nowIso,
          },
          token
        );
        analysedCount += 1;
      }

      res.json({ analysedCount, remainingCount: Math.max(0, pending.length - analysedCount) });
    } catch (error: any) {
      handleAiRouteError(res, error, 'Batch review analysis failed.');
    }
  }
);

// 6. Generate / Regenerate Bilingual AI Response Draft
reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/:reviewId/response-draft',
  requireAuth,
  requireRole(['owner', 'manager']),
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const reviewId = Number(req.params.reviewId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const email = req.user!.email || null;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const review = await getDoc<ReviewItem>(`${rParent}/reviews/${reviewId}`, token);
      if (!review) return res.status(404).json({ error: 'Review not found.' });

      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const [analyses, responses] = await Promise.all([
        queryCollection<ReviewAnalysisItem>(rParent, 'reviewAnalyses', ownerFilter, token).catch(() => []),
        queryCollection<ReviewResponseItem>(rParent, 'reviewResponses', ownerFilter, token).catch(() => []),
      ]);

      const analysis = analyses.find((a) => Number(a.reviewId) === reviewId) || null;
      const existingResp = responses.find((rp) => Number(rp.reviewId) === reviewId) || null;

      const requestedLanguage = req.body?.language as 'en' | 'ta' | 'bilingual' | 'match_customer' | undefined;
      const destinationPlatform = String(req.body?.destinationPlatform || review.source || 'Google Business').slice(0, 80);

      const generated = await generateBilingualResponseDraft({
        review,
        analysis,
        restaurantName: restaurant.name,
        brandVoice: restaurant.brandVoice || 'Warm South Indian hospitality',
        requestedLanguage,
        restaurantId,
        ownerUid: uid,
        idToken: token,
      });

      const nowIso = new Date().toISOString();
      let savedResp: ReviewResponseItem;

      if (existingResp) {
        const editCheck = checkResponseEditInvalidation(
          existingResp,
          generated.draftText,
          destinationPlatform
        );
        savedResp = await patchDoc<ReviewResponseItem>(
          `${rParent}/reviewResponses/${existingResp.id}`,
          {
            version: editCheck.nextVersion,
            language: generated.language,
            draftText: generated.draftText,
            destinationPlatform,
            status: 'awaiting_approval',
            approvedVersion: null,
            approvedDestination: null,
            approvedByUid: null,
            approvedByEmail: null,
            approvedAt: null,
            rejectionReason: null,
            updatedAt: nowIso,
          },
          token
        );

        if (editCheck.wasPreviouslyApproved) {
          const appId = nextNumericId();
          await setDoc(
            `${rParent}/reviewResponseApprovals/${appId}`,
            {
              id: appId,
              restaurantId,
              ownerUid: uid,
              reviewId,
              responseId: existingResp.id,
              responseVersion: editCheck.nextVersion,
              destinationPlatform,
              action: 'invalidated_by_edit',
              actorUid: uid,
              actorEmail: email,
              notes: 'Regenerated AI response invalidated prior owner approval.',
              createdAt: nowIso,
            },
            token
          );
        }
      } else {
        const respId = nextNumericId();
        savedResp = await setDoc<ReviewResponseItem & { ownerUid: string }>(
          `${rParent}/reviewResponses/${respId}`,
          {
            id: respId,
            restaurantId,
            ownerUid: uid,
            reviewId,
            version: 1,
            language: generated.language,
            draftText: generated.draftText,
            destinationPlatform,
            status: 'awaiting_approval',
            approvedVersion: null,
            approvedDestination: null,
            approvedByUid: null,
            approvedByEmail: null,
            approvedAt: null,
            rejectionReason: null,
            providerPublishId: null,
            providerResponse: null,
            publishedAt: null,
            updatedAt: nowIso,
          },
          token
        );
      }

      await patchDoc(
        `${rParent}/reviews/${reviewId}`,
        {
          replyDraft: generated.draftText,
          replyStatus: 'draft',
          workflowStatus: 'awaiting_approval',
          approvedByUid: null,
          approvedAt: null,
          updatedAt: nowIso,
        },
        token
      );

      res.json({ response: savedResp, modelName: generated.modelName });
    } catch (error: any) {
      handleAiRouteError(res, error, 'Failed to generate review response draft.');
    }
  }
);

// 7. Edit Response Draft (Automatically Invalidates Any Prior Approval!)
reviewsIntelligenceRouter.put(
  '/restaurants/:restaurantId/reviews-intel/:reviewId/response',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const reviewId = Number(req.params.reviewId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const email = req.user!.email || null;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const draftText = String(req.body?.draftText || '').trim();
      if (!draftText) return res.status(400).json({ error: 'Reply draft text cannot be empty.' });

      const rParent = `restaurants/${restaurantId}`;
      const review = await getDoc<ReviewItem>(`${rParent}/reviews/${reviewId}`, token);
      if (!review) return res.status(404).json({ error: 'Review not found.' });

      const destinationPlatform = String(req.body?.destinationPlatform || review.source || 'Google Business').slice(0, 80);
      const language = ['en', 'ta', 'bilingual'].includes(req.body?.language)
        ? req.body.language
        : detectLanguageFromText(draftText);

      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const responses = await queryCollection<ReviewResponseItem>(
        rParent,
        'reviewResponses',
        ownerFilter,
        token
      ).catch(() => []);
      const existingResp = responses.find((rp) => Number(rp.reviewId) === reviewId) || null;
      const nowIso = new Date().toISOString();

      let savedResp: ReviewResponseItem;
      let approvalInvalidated = false;

      if (existingResp) {
        const editCheck = checkResponseEditInvalidation(existingResp, draftText, destinationPlatform);
        approvalInvalidated = editCheck.changed && editCheck.wasPreviouslyApproved;

        savedResp = await patchDoc<ReviewResponseItem>(
          `${rParent}/reviewResponses/${existingResp.id}`,
          {
            version: editCheck.nextVersion,
            language,
            draftText,
            destinationPlatform,
            status: editCheck.changed ? 'awaiting_approval' : existingResp.status,
            ...(editCheck.changed
              ? {
                  approvedVersion: null,
                  approvedDestination: null,
                  approvedByUid: null,
                  approvedByEmail: null,
                  approvedAt: null,
                }
              : {}),
            updatedAt: nowIso,
          },
          token
        );

        if (approvalInvalidated) {
          const appId = nextNumericId();
          await setDoc(
            `${rParent}/reviewResponseApprovals/${appId}`,
            {
              id: appId,
              restaurantId,
              ownerUid: uid,
              reviewId,
              responseId: existingResp.id,
              responseVersion: editCheck.nextVersion,
              destinationPlatform,
              action: 'invalidated_by_edit',
              actorUid: uid,
              actorEmail: email,
              notes: 'Owner/manager edited response text or destination; prior approval invalidated.',
              createdAt: nowIso,
            },
            token
          );
        }
      } else {
        const respId = nextNumericId();
        savedResp = await setDoc<ReviewResponseItem & { ownerUid: string }>(
          `${rParent}/reviewResponses/${respId}`,
          {
            id: respId,
            restaurantId,
            ownerUid: uid,
            reviewId,
            version: 1,
            language,
            draftText,
            destinationPlatform,
            status: 'awaiting_approval',
            approvedVersion: null,
            approvedDestination: null,
            approvedByUid: null,
            approvedByEmail: null,
            approvedAt: null,
            rejectionReason: null,
            providerPublishId: null,
            providerResponse: null,
            publishedAt: null,
            updatedAt: nowIso,
          },
          token
        );
      }

      await patchDoc(
        `${rParent}/reviews/${reviewId}`,
        {
          replyDraft: draftText,
          replyStatus: 'draft',
          workflowStatus: 'awaiting_approval',
          approvedByUid: null,
          approvedAt: null,
          updatedAt: nowIso,
        },
        token
      );

      // Optional template usage telemetry (never bypasses owner approval)
      const appliedTemplateId = Number(req.body?.appliedTemplateId || 0);
      if (Number.isInteger(appliedTemplateId) && appliedTemplateId > 0) {
        const tpl = await getDoc<ReviewResponseTemplateItem & { ownerUid?: string }>(
          `${rParent}/reviewResponseTemplates/${appliedTemplateId}`,
          token
        ).catch(() => null);
        if (tpl && tpl.ownerUid === uid) {
          await patchDoc(
            `${rParent}/reviewResponseTemplates/${appliedTemplateId}`,
            {
              usageCount: Number(tpl.usageCount || 0) + 1,
              updatedAt: nowIso,
            },
            token
          ).catch(() => {});
          await logReviewsAudit({
            organisationId: req.organisationId!,
            restaurantId,
            ownerUid: uid,
            actorUid: uid,
            action: 'review.response_template_applied',
            entityType: 'review_response_template',
            entityId: appliedTemplateId,
            metadata: { reviewId, responseVersion: savedResp.version, requiresOwnerApproval: true },
            idToken: token,
          });
        }
      }

      res.json({ response: savedResp, approvalInvalidated });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to save response draft.' });
    }
  }
);

// 8. Owner-Only Response Approval / Rejection (Tied to Exact Version + Destination)
reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/:reviewId/response-approval',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const reviewId = Number(req.params.reviewId);
      const decision = req.body?.decision === 'reject' ? 'reject' : 'approve';
      const rejectionReason = String(req.body?.rejectionReason || '').trim().slice(0, 500);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const email = req.user!.email || null;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const [review, responses] = await Promise.all([
        getDoc<ReviewItem>(`${rParent}/reviews/${reviewId}`, token),
        queryCollection<ReviewResponseItem>(rParent, 'reviewResponses', ownerFilter, token).catch(() => []),
      ]);
      if (!review) return res.status(404).json({ error: 'Review not found.' });

      const existingResp = responses.find((rp) => Number(rp.reviewId) === reviewId);
      if (!existingResp || !existingResp.draftText.trim()) {
        return res.status(400).json({ error: 'Create or generate a response draft before approving.' });
      }

      if (
        req.body?.expectedVersion !== undefined &&
        Number(req.body.expectedVersion) !== Number(existingResp.version)
      ) {
        return res.status(409).json({
          error: 'Draft version changed before approval. Review the latest draft text and re-approve.',
        });
      }

      const nowIso = new Date().toISOString();
      const updatedResp = await patchDoc<ReviewResponseItem>(
        `${rParent}/reviewResponses/${existingResp.id}`,
        decision === 'approve'
          ? {
              status: 'approved',
              approvedVersion: existingResp.version,
              approvedDestination: existingResp.destinationPlatform,
              approvedByUid: uid,
              approvedByEmail: email,
              approvedAt: nowIso,
              rejectionReason: null,
              updatedAt: nowIso,
            }
          : {
              status: 'rejected',
              approvedVersion: null,
              approvedDestination: null,
              approvedByUid: null,
              approvedByEmail: null,
              approvedAt: null,
              rejectionReason: rejectionReason || 'Rejected by owner during review.',
              updatedAt: nowIso,
            },
        token
      );

      const appId = nextNumericId();
      await setDoc(
        `${rParent}/reviewResponseApprovals/${appId}`,
        {
          id: appId,
          restaurantId,
          ownerUid: uid,
          reviewId,
          responseId: existingResp.id,
          responseVersion: existingResp.version,
          destinationPlatform: existingResp.destinationPlatform,
          action: decision === 'approve' ? 'approved' : 'rejected',
          actorUid: uid,
          actorEmail: email,
          notes:
            decision === 'approve'
              ? `Owner approved exact draft v${existingResp.version} for ${existingResp.destinationPlatform}.`
              : rejectionReason || 'Rejected by owner.',
          createdAt: nowIso,
        },
        token
      );

      await patchDoc(
        `${rParent}/reviews/${reviewId}`,
        {
          replyDraft: existingResp.draftText,
          replyStatus: decision === 'approve' ? 'approved' : 'draft',
          workflowStatus: decision === 'approve' ? 'approved' : 'draft_ready',
          approvedByUid: decision === 'approve' ? uid : null,
          approvedAt: decision === 'approve' ? nowIso : null,
          updatedAt: nowIso,
        },
        token
      );

      await logReviewsAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: decision === 'approve' ? 'review.response_approved' : 'review.response_rejected',
        entityType: 'review_response',
        entityId: existingResp.id,
        metadata: { reviewId, version: existingResp.version, destination: existingResp.destinationPlatform },
        idToken: token,
      });

      res.json({ response: updatedResp });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to record response approval.' });
    }
  }
);

// 9. Owner-Only Publish Approved Review Response (Official API or Explicit Manual Copy)
reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/:reviewId/publish',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const reviewId = Number(req.params.reviewId);
      const mode = req.body?.mode === 'manual_copy' ? 'manual_copy' : 'api_publish';
      const token = req.idToken!;
      const uid = req.user!.uid;
      const email = req.user!.email || null;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const [review, responses] = await Promise.all([
        getDoc<ReviewItem>(`${rParent}/reviews/${reviewId}`, token),
        queryCollection<ReviewResponseItem>(rParent, 'reviewResponses', ownerFilter, token).catch(() => []),
      ]);
      if (!review) return res.status(404).json({ error: 'Review not found.' });

      const resp = responses.find((rp) => Number(rp.reviewId) === reviewId);
      if (
        !resp ||
        resp.status !== 'approved' ||
        Number(resp.approvedVersion) !== Number(resp.version) ||
        resp.approvedDestination !== resp.destinationPlatform
      ) {
        return res.status(409).json({
          error:
            'Only an owner-approved response matching the exact current version and destination can be published.',
        });
      }

      const nowIso = new Date().toISOString();

      if (mode === 'manual_copy') {
        const updatedResp = await patchDoc<ReviewResponseItem>(
          `${rParent}/reviewResponses/${resp.id}`,
          {
            status: 'published',
            providerResponse: 'Published manually by owner via copy-and-paste to destination portal.',
            publishedAt: nowIso,
            updatedAt: nowIso,
          },
          token
        );
        const appId = nextNumericId();
        await setDoc(
          `${rParent}/reviewResponseApprovals/${appId}`,
          {
            id: appId,
            restaurantId,
            ownerUid: uid,
            reviewId,
            responseId: resp.id,
            responseVersion: resp.version,
            destinationPlatform: resp.destinationPlatform,
            action: 'manual_copy_marked',
            actorUid: uid,
            actorEmail: email,
            notes: 'Owner confirmed manual reply post.',
            createdAt: nowIso,
          },
          token
        );
        await patchDoc(
          `${rParent}/reviews/${reviewId}`,
          {
            replyStatus: 'published',
            workflowStatus: 'replied',
            publishedAt: nowIso,
            updatedAt: nowIso,
          },
          token
        );
        return res.json({ published: true, mode: 'manual_copy', response: updatedResp });
      }

      // Direct API publishing check — never simulate a push!
      const isGoogle = resp.destinationPlatform.toLowerCase().includes('google');
      if (!isGoogle) {
        return res.status(409).json({
          error: `Direct API reply publishing is not supported for '${resp.destinationPlatform}'. Use Copy & Mark Manual Reply after posting on the portal.`,
          manualCopyAvailable: true,
        });
      }

      const credRow = await getDoc<Record<string, any>>(`${rParent}/credentials/google_business`, token);
      if (!credRow || new Date(credRow.expiresAt).getTime() <= Date.now()) {
        const errMsg = !credRow
          ? 'Google Business Profile OAuth2 is not connected.'
          : 'Google Business Profile OAuth2 token is expired.';
        await patchDoc(
          `${rParent}/reviewResponses/${resp.id}`,
          { status: 'publish_failed', providerResponse: errMsg, updatedAt: nowIso },
          token
        );
        await patchDoc(
          `${rParent}/reviews/${reviewId}`,
          { workflowStatus: 'reply_failed', updatedAt: nowIso },
          token
        );
        return res.status(409).json({ error: errMsg, manualCopyAvailable: true });
      }

      if (!review.sourceReviewId || !review.sourceReviewId.includes('reviews/')) {
        const errMsg =
          'This review does not have an official Google Business review resource ID (manual/local record). Use Copy & Mark Manual Reply instead.';
        return res.status(409).json({ error: errMsg, manualCopyAvailable: true });
      }

      const decrypted = decryptCredential<{ accessToken: string }>(
        credRow.encryptedPayload,
        credRow.iv,
        credRow.authTag
      );

      const gbpReplyRes = await fetch(
        `https://mybusiness.googleapis.com/v4/${review.sourceReviewId}/reply`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${decrypted.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ comment: resp.draftText }),
        }
      );

      const gbpBody = await gbpReplyRes.text().catch(() => '');
      if (!gbpReplyRes.ok) {
        const errMsg = `GBP API returned HTTP ${gbpReplyRes.status}: ${gbpBody.slice(0, 300)}`;
        await patchDoc(
          `${rParent}/reviewResponses/${resp.id}`,
          { status: 'publish_failed', providerResponse: errMsg, updatedAt: nowIso },
          token
        );
        const appId = nextNumericId();
        await setDoc(
          `${rParent}/reviewResponseApprovals/${appId}`,
          {
            id: appId,
            restaurantId,
            ownerUid: uid,
            reviewId,
            responseId: resp.id,
            responseVersion: resp.version,
            destinationPlatform: resp.destinationPlatform,
            action: 'publish_failed',
            actorUid: uid,
            actorEmail: email,
            notes: errMsg.slice(0, 1000),
            createdAt: nowIso,
          },
          token
        );
        await patchDoc(
          `${rParent}/reviews/${reviewId}`,
          { workflowStatus: 'reply_failed', updatedAt: nowIso },
          token
        );
        return res.status(502).json({ error: errMsg, manualCopyAvailable: true });
      }

      const updatedResp = await patchDoc<ReviewResponseItem>(
        `${rParent}/reviewResponses/${resp.id}`,
        {
          status: 'published',
          providerPublishId: review.sourceReviewId,
          providerResponse: gbpBody.slice(0, 900) || 'GBP HTTP 200 OK',
          publishedAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );
      const appId = nextNumericId();
      await setDoc(
        `${rParent}/reviewResponseApprovals/${appId}`,
        {
          id: appId,
          restaurantId,
          ownerUid: uid,
          reviewId,
          responseId: resp.id,
          responseVersion: resp.version,
          destinationPlatform: resp.destinationPlatform,
          action: 'published',
          actorUid: uid,
          actorEmail: email,
          notes: `Published v${resp.version} via Google Business Reviews API`,
          createdAt: nowIso,
        },
        token
      );
      await patchDoc(
        `${rParent}/reviews/${reviewId}`,
        {
          replyStatus: 'published',
          workflowStatus: 'replied',
          publishedAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );

      await logReviewsAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'review.response_published',
        entityType: 'review_response',
        entityId: resp.id,
        metadata: { reviewId, version: resp.version, destination: resp.destinationPlatform },
        idToken: token,
      });

      res.json({ published: true, mode: 'api_publish', response: updatedResp });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to publish review response.' });
    }
  }
);

// 10. Archive Review Workflow (Original Review Permanently Preserved)
reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/:reviewId/archive',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const reviewId = Number(req.params.reviewId);
      const token = req.idToken!;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const nowIso = new Date().toISOString();
      const updated = await patchDoc<ReviewItem>(
        `restaurants/${restaurantId}/reviews/${reviewId}`,
        {
          workflowStatus: 'archived',
          archivedAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to archive review.' });
    }
  }
);

// 11. List Saved Review Response Templates
reviewsIntelligenceRouter.get(
  '/restaurants/:restaurantId/reviews-intel/templates',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const templates = await queryCollection<ReviewResponseTemplateItem>(
        `restaurants/${restaurantId}`,
        'reviewResponseTemplates',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ).catch(() => []);

      templates.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
      res.json({ templates });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load review response templates.' });
    }
  }
);

// 12. Create Review Response Template
reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/templates',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      let sanitized: ReturnType<typeof validateAndSanitizeReviewTemplateInput>;
      try {
        sanitized = validateAndSanitizeReviewTemplateInput({
          title: req.body?.title,
          category: req.body?.category,
          language: req.body?.language,
          body: req.body?.body,
        });
      } catch (validationErr: any) {
        return res.status(400).json({ error: validationErr?.message || 'Invalid template input.' });
      }

      const templateId = nextNumericId();
      const nowIso = new Date().toISOString();
      const created = await setDoc<ReviewResponseTemplateItem & { ownerUid: string }>(
        `restaurants/${restaurantId}/reviewResponseTemplates/${templateId}`,
        {
          id: templateId,
          restaurantId,
          ownerUid: uid,
          title: sanitized.title,
          category: sanitized.category,
          language: sanitized.language,
          body: sanitized.body,
          usageCount: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );

      await logReviewsAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'review.response_template_created',
        entityType: 'review_response_template',
        entityId: templateId,
        metadata: { title: sanitized.title, category: sanitized.category, language: sanitized.language },
        idToken: token,
      });

      res.status(201).json({ template: created });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to create review response template.' });
    }
  }
);

// 13. Update Review Response Template
reviewsIntelligenceRouter.put(
  '/restaurants/:restaurantId/reviews-intel/templates/:templateId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const templateId = Number(req.params.templateId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      if (!Number.isInteger(templateId) || templateId <= 0) {
        return res.status(400).json({ error: 'Invalid template ID.' });
      }

      const existing = await getDoc<ReviewResponseTemplateItem & { ownerUid?: string }>(
        `restaurants/${restaurantId}/reviewResponseTemplates/${templateId}`,
        token
      );
      if (!existing || existing.ownerUid !== uid) {
        return res.status(404).json({ error: 'Response template not found.' });
      }

      let sanitized: ReturnType<typeof validateAndSanitizeReviewTemplateInput>;
      try {
        sanitized = validateAndSanitizeReviewTemplateInput({
          title: req.body?.title ?? existing.title,
          category: req.body?.category ?? existing.category,
          language: req.body?.language ?? existing.language,
          body: req.body?.body ?? existing.body,
        });
      } catch (validationErr: any) {
        return res.status(400).json({ error: validationErr?.message || 'Invalid template input.' });
      }

      const nowIso = new Date().toISOString();
      const updated = await patchDoc<ReviewResponseTemplateItem>(
        `restaurants/${restaurantId}/reviewResponseTemplates/${templateId}`,
        {
          title: sanitized.title,
          category: sanitized.category,
          language: sanitized.language,
          body: sanitized.body,
          updatedAt: nowIso,
        },
        token
      );

      await logReviewsAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'review.response_template_updated',
        entityType: 'review_response_template',
        entityId: templateId,
        metadata: { title: sanitized.title, category: sanitized.category, language: sanitized.language },
        idToken: token,
      });

      res.json({ template: updated });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update review response template.' });
    }
  }
);

// 14. Delete Review Response Template
reviewsIntelligenceRouter.delete(
  '/restaurants/:restaurantId/reviews-intel/templates/:templateId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const templateId = Number(req.params.templateId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      if (!Number.isInteger(templateId) || templateId <= 0) {
        return res.status(400).json({ error: 'Invalid template ID.' });
      }

      const existing = await getDoc<ReviewResponseTemplateItem & { ownerUid?: string }>(
        `restaurants/${restaurantId}/reviewResponseTemplates/${templateId}`,
        token
      );
      if (!existing || existing.ownerUid !== uid) {
        return res.status(404).json({ error: 'Response template not found.' });
      }

      await deleteDoc(`restaurants/${restaurantId}/reviewResponseTemplates/${templateId}`, token);

      await logReviewsAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'review.response_template_deleted',
        entityType: 'review_response_template',
        entityId: templateId,
        metadata: { title: existing.title },
        idToken: token,
      });

      res.json({ deleted: true, templateId });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to delete review response template.' });
    }
  }
);
