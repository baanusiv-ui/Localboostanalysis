import { Router } from 'express';
import {
  deleteDoc,
  getDoc,
  nextNumericId,
  patchDoc,
  queryCollection,
  setDoc,
} from '../db/firestore-rest.ts';
import {
  requireAuth,
  requireRole,
  verifyRestaurantTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import { aiRateLimiter } from '../middleware/ai-error.ts';
import {
  buildCompetitorBenchmarkSnapshot,
  competitorInsightsAgent,
  getCompetitorAgentModelConfig,
  normalizeCompetitorVerifiedFields,
  type CompetitorAnalysisFocus,
  type CompetitorRecordInput,
} from '../services/competitor-insights-agent.ts';

export const competitorInsightsRouter = Router();

const VALID_FOCUS_AREAS = new Set<CompetitorAnalysisFocus>([
  'comprehensive',
  'strategies',
  'popular_offerings',
  'market_gaps',
  'social_and_reviews',
]);

function parseFocusArea(raw: unknown): CompetitorAnalysisFocus {
  const s = String(raw || 'comprehensive').toLowerCase().trim() as CompetitorAnalysisFocus;
  return VALID_FOCUS_AREAS.has(s) ? s : 'comprehensive';
}

async function safeQueryCollection(
  parentPath: string,
  collectionId: string,
  uid: string,
  token: string
): Promise<Array<Record<string, any>>> {
  try {
    return await queryCollection<Record<string, any>>(
      parentPath,
      collectionId,
      [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
      token
    );
  } catch {
    return [];
  }
}

async function loadCompetitorContext(
  restaurantId: number,
  restaurant: Record<string, any>,
  uid: string,
  token: string
) {
  const parent = `restaurants/${restaurantId}`;
  const [competitors, menuItems, reviews, integrations, keywords, seoKeywords, googleProfiles, primaryGoogleProfile] =
    await Promise.all([
      safeQueryCollection(parent, 'competitors', uid, token),
      safeQueryCollection(parent, 'menuItems', uid, token),
      safeQueryCollection(parent, 'reviews', uid, token),
      safeQueryCollection(parent, 'integrations', uid, token),
      safeQueryCollection(parent, 'keywords', uid, token),
      safeQueryCollection(parent, 'seoKeywords', uid, token),
      safeQueryCollection(parent, 'googleProfiles', uid, token),
      getDoc<Record<string, any>>(`restaurants/${restaurantId}/googleProfiles/primary`, token).catch(
        () => null
      ),
    ]);

  const allProfiles = [
    ...googleProfiles,
    ...(primaryGoogleProfile ? [primaryGoogleProfile] : []),
  ];
  const googleProfile =
    allProfiles.find(
      (p) => Array.isArray(p?.performanceMetrics?.dailyViewsTrend) && p.performanceMetrics.dailyViewsTrend.length > 0
    ) ||
    allProfiles[0] ||
    null;

  const combinedKeywords = keywords.length > 0 ? keywords : seoKeywords;

  return {
    competitors: competitors as CompetitorRecordInput[],
    baseline: {
      restaurant,
      googleProfile,
      menuItems,
      reviews,
      integrations,
      keywords: combinedKeywords,
    },
  };
}

async function logAuditSafe(params: {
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
        action: params.action,
        entityType: params.entityType,
        entityId: String(params.entityId),
        metadata: params.metadata || {},
        createdAt: new Date().toISOString(),
      },
      params.idToken
    );
  } catch {
    // Non-fatal
  }
}

async function logAiRunSafe(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
  requestId: string;
  model: string;
  inputSummary: string;
  outputSummary: string;
  status: 'success' | 'error';
  durationMs: number;
  promptTokens?: number | null;
  completionTokens?: number | null;
  totalTokens?: number | null;
  estimatedCostUsd?: number;
  fallbackUsed?: boolean;
  fallbackReason?: string | null;
  attemptCount?: number;
  errorMessage?: string | null;
}) {
  try {
    const id = nextNumericId();
    await setDoc(
      `restaurants/${params.restaurantId}/aiRuns/${id}`,
      {
        id,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        agentName: 'CompetitorInsightsAgent',
        provider: 'google-gemini',
        model: params.model.slice(0, 120),
        promptVersion: 'competitor-insights-v1',
        inputSummary: params.inputSummary.slice(0, 950),
        outputSummary: params.outputSummary.slice(0, 950),
        tokensUsed: Math.max(0, Math.round(params.totalTokens || 0)),
        durationMs: Math.max(0, Math.round(params.durationMs || 0)),
        status: params.status,
        errorMessage: params.errorMessage ? params.errorMessage.slice(0, 950) : null,
        requestId: params.requestId.slice(0, 120),
        moduleId: 'competitor_insights',
        promptTokens: params.promptTokens ?? null,
        completionTokens: params.completionTokens ?? null,
        estimatedCostUsd: params.estimatedCostUsd ?? 0,
        fallbackUsed: Boolean(params.fallbackUsed),
        fallbackReason: params.fallbackReason ? params.fallbackReason.slice(0, 480) : null,
        attemptCount: Math.max(1, Math.round(params.attemptCount || 1)),
        createdAt: new Date().toISOString(),
      },
      params.idToken
    );
  } catch {
    // Non-fatal
  }
}

async function mirrorReportToFirestore(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
  envelopeId: string;
  focusArea: string;
  competitorsAnalyzed: number;
  executiveSummary: string;
  model: string;
  createdAt: string;
}) {
  try {
    const id = nextNumericId();
    await setDoc(
      `restaurants/${params.restaurantId}/aiAnalysisHistory/${id}`,
      {
        id,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        recordType: 'competitor_insights_report',
        reportId: params.envelopeId,
        focusArea: params.focusArea,
        competitorsAnalyzed: params.competitorsAnalyzed,
        executiveSummary: params.executiveSummary.slice(0, 950),
        model: params.model,
        createdAt: params.createdAt,
      },
      params.idToken
    );
  } catch {
    // Non-fatal mirror
  }
}

// 1. Update / enrich an existing competitor (profile, reviews, offerings, social presence)
competitorInsightsRouter.patch(
  '/restaurants/:restaurantId/competitors/:compId',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const compId = Number(req.params.compId);
      const token = req.idToken!;
      const uid = req.user!.uid;

      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const existing = await getDoc<Record<string, any>>(
        `restaurants/${restaurantId}/competitors/${compId}`,
        token
      );
      if (!existing || existing.ownerUid !== uid) {
        return res.status(404).json({ error: 'Competitor not found.' });
      }

      const body = req.body || {};
      const nextName =
        body.name !== undefined ? String(body.name).trim().slice(0, 160) : String(existing.name || '');
      if (!nextName) {
        return res.status(400).json({ error: 'Competitor name cannot be empty.' });
      }

      const nextLocation =
        body.location !== undefined
          ? String(body.location).trim().slice(0, 240)
          : String(existing.location || '');
      const nextCategory =
        body.category !== undefined
          ? String(body.category).trim().slice(0, 160)
          : String(existing.category || '');
      const nextRating =
        body.rating !== undefined
          ? String(body.rating || 'Unavailable').trim().slice(0, 40)
          : String(existing.rating || 'Unavailable');

      let nextReviewCount: number | null = existing.reviewCount ?? null;
      if (body.reviewCount !== undefined) {
        if (body.reviewCount === null || body.reviewCount === '') {
          nextReviewCount = null;
        } else {
          const parsed = Math.round(Number(body.reviewCount));
          nextReviewCount = Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
        }
      }

      const nextSentiment =
        body.sentimentSummary !== undefined
          ? String(body.sentimentSummary || '').trim().slice(0, 1000)
          : String(existing.sentimentSummary || '');

      const nextNotes =
        body.aiInferredNotes !== undefined
          ? String(body.aiInferredNotes || '').trim().slice(0, 1000)
          : String(existing.aiInferredNotes || '');

      const mergedVerifiedFields =
        body.verifiedFields !== undefined
          ? normalizeCompetitorVerifiedFields({
              ...(existing.verifiedFields && typeof existing.verifiedFields === 'object'
                ? existing.verifiedFields
                : {}),
              ...(body.verifiedFields && typeof body.verifiedFields === 'object'
                ? body.verifiedFields
                : {}),
            })
          : normalizeCompetitorVerifiedFields(existing.verifiedFields);

      const updated = await setDoc(
        `restaurants/${restaurantId}/competitors/${compId}`,
        {
          id: compId,
          restaurantId,
          ownerUid: uid,
          name: nextName,
          location: nextLocation,
          category: nextCategory,
          rating: nextRating,
          reviewCount: nextReviewCount,
          sentimentSummary: nextSentiment,
          verifiedFields: mergedVerifiedFields,
          aiInferredNotes: nextNotes,
          lastSnapshotAt: new Date().toISOString(),
        },
        token
      );

      await logAuditSafe({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'competitor.updated',
        entityType: 'competitor',
        entityId: compId,
        metadata: {
          name: nextName,
          hasSocial: Boolean(mergedVerifiedFields.instagramHandle || mergedVerifiedFields.facebookPage),
          popularOfferingsCount: mergedVerifiedFields.popularOfferings?.length || 0,
        },
        idToken: token,
      });

      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to update competitor.' });
    }
  }
);

// 2. Delete a tracked competitor
competitorInsightsRouter.delete(
  '/restaurants/:restaurantId/competitors/:compId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const compId = Number(req.params.compId);
      const token = req.idToken!;
      const uid = req.user!.uid;

      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const existing = await getDoc<Record<string, any>>(
        `restaurants/${restaurantId}/competitors/${compId}`,
        token
      );
      if (!existing || existing.ownerUid !== uid) {
        return res.status(404).json({ error: 'Competitor not found.' });
      }

      await deleteDoc(`restaurants/${restaurantId}/competitors/${compId}`, token);

      await logAuditSafe({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'competitor.deleted',
        entityType: 'competitor',
        entityId: compId,
        metadata: { name: existing.name },
        idToken: token,
      });

      res.json({ deleted: true, id: compId });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to delete competitor.' });
    }
  }
);

// 3. Get deterministic competitive benchmark + AI insights history
competitorInsightsRouter.get(
  '/restaurants/:restaurantId/competitors/insights',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;

      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const { competitors, baseline } = await loadCompetitorContext(
        restaurantId,
        restaurant,
        uid,
        token
      );
      const benchmark = buildCompetitorBenchmarkSnapshot(baseline, competitors);
      const history = competitorInsightsAgent.getReports(restaurantId, 12);
      const queuedRecommendations =
        competitorInsightsAgent.getQueuedRecommendations(restaurantId);
      const modelConfig = getCompetitorAgentModelConfig();

      res.json({
        benchmark,
        latestReport: history[0] || null,
        history,
        queuedRecommendations,
        modelConfig: {
          primaryModel: modelConfig.primaryModel,
          fallbackModel: modelConfig.fallbackModel,
          apiKeyConfigured: modelConfig.apiKeyConfigured,
        },
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to load competitor insights.' });
    }
  }
);

// 4. Run AI Competitor Insights Agent
competitorInsightsRouter.post(
  '/restaurants/:restaurantId/competitors/insights/analyze',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res) => {
    const startedAt = Date.now();
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;

    try {
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const { competitors, baseline } = await loadCompetitorContext(
        restaurantId,
        restaurant,
        uid,
        token
      );

      if (competitors.length === 0) {
        return res.status(400).json({
          error: 'Add at least one tracked competitor before running AI Competitor Insights.',
        });
      }

      const rawSelectedIds = Array.isArray(req.body?.competitorIds)
        ? req.body.competitorIds.map((id: any) => Number(id)).filter((n: number) => Number.isFinite(n))
        : [];
      const targetCompetitors =
        rawSelectedIds.length > 0
          ? competitors.filter((c) => rawSelectedIds.includes(Number(c.id)))
          : competitors;

      if (targetCompetitors.length === 0) {
        return res.status(400).json({
          error: 'None of the selected competitors were found in this workspace.',
        });
      }

      const focusArea = parseFocusArea(req.body?.focusArea);
      const customQuestion =
        typeof req.body?.customQuestion === 'string'
          ? req.body.customQuestion.trim().slice(0, 300)
          : undefined;
      const forceRefresh = Boolean(req.body?.forceRefresh);

      const { benchmark, envelope } = await competitorInsightsAgent.runCompetitorAnalysis({
        restaurantId,
        baseline,
        competitors: targetCompetitors,
        focusArea,
        customQuestion,
        forceRefresh,
      });

      await Promise.all([
        mirrorReportToFirestore({
          restaurantId,
          ownerUid: uid,
          idToken: token,
          envelopeId: envelope.id,
          focusArea: envelope.focusArea,
          competitorsAnalyzed: targetCompetitors.length,
          executiveSummary: envelope.report.executive_summary,
          model: envelope.execution.model,
          createdAt: envelope.createdAt,
        }),
        logAiRunSafe({
          restaurantId,
          ownerUid: uid,
          idToken: token,
          requestId: envelope.execution.requestId,
          model: envelope.execution.model,
          inputSummary: `Competitor Insights (${focusArea}) across ${targetCompetitors.length} competitors`,
          outputSummary: envelope.report.executive_summary,
          status: 'success',
          durationMs: envelope.execution.durationMs,
          promptTokens: envelope.execution.promptTokens,
          completionTokens: envelope.execution.completionTokens,
          totalTokens: envelope.execution.totalTokens,
          estimatedCostUsd: envelope.execution.estimatedCostUsd,
          fallbackUsed: envelope.execution.fallbackUsed,
          fallbackReason: envelope.execution.fallbackReason,
          attemptCount: envelope.execution.attemptCount,
        }),
        logAuditSafe({
          organisationId: req.organisationId!,
          restaurantId,
          ownerUid: uid,
          actorUid: uid,
          action: 'competitor_insights.analyzed',
          entityType: 'competitor_insights_report',
          entityId: envelope.id,
          metadata: {
            focusArea,
            competitorsCount: targetCompetitors.length,
            model: envelope.execution.model,
            cached: envelope.execution.cached,
          },
          idToken: token,
        }),
      ]);

      // Optionally persist a concise AI note back to each analyzed competitor when a strategy mentions them
      for (const comp of targetCompetitors) {
        const matchedStrategy = envelope.report.successful_strategies.find(
          (s) => s.competitor_name.toLowerCase() === String(comp.name || '').toLowerCase()
        );
        if (matchedStrategy && !comp.aiInferredNotes) {
          patchDoc(
            `restaurants/${restaurantId}/competitors/${comp.id}`,
            {
              aiInferredNotes: `${matchedStrategy.strategy_title}: ${matchedStrategy.summary}`.slice(0, 980),
            },
            token
          ).catch(() => {});
        }
      }

      res.json({
        benchmark,
        envelope,
        history: competitorInsightsAgent.getReports(restaurantId, 12),
      });
    } catch (error: any) {
      const cfg = getCompetitorAgentModelConfig();
      await logAiRunSafe({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        requestId: `comp_ai_err_${Date.now()}`,
        model: cfg.primaryModel,
        inputSummary: `Competitor Insights analysis request failed`,
        outputSummary: '',
        status: 'error',
        durationMs: Math.max(1, Date.now() - startedAt),
        errorMessage: error?.message || 'Competitor insights analysis failed',
      });
      res.status(502).json({
        error: error?.message || 'Failed to generate AI Competitor Insights.',
      });
    }
  }
);

// 5. Queue an actionable recommendation for Owner Approval (and optional Content Studio draft)
competitorInsightsRouter.post(
  '/restaurants/:restaurantId/competitors/insights/recommendations/queue-approval',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;

      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const reportId = String(req.body?.reportId || '').trim();
      const recId = String(req.body?.recId || `comp_rec_${Date.now()}`).trim().slice(0, 60);
      const title = String(req.body?.title || '').trim().slice(0, 160);
      const action = String(req.body?.action || '').trim().slice(0, 600);
      const evidence = String(req.body?.evidence || '').trim().slice(0, 400);
      const category = String(req.body?.category || 'Competitive Strategy').trim().slice(0, 80);
      const targetChannel = String(req.body?.targetChannel || 'operations').trim().slice(0, 40);
      const createContentDraft = Boolean(req.body?.createContentDraft);

      if (!title || !action) {
        return res.status(400).json({ error: 'Recommendation title and action are required.' });
      }

      const now = new Date().toISOString();
      const approvalId = nextNumericId();
      const providerMap: Record<string, string> = {
        google_business: 'google_business',
        social_media: 'instagram',
        reviews: 'google_business',
        campaigns: 'instagram',
        menu: 'localboost_menu',
        operations: 'localboost_ops',
      };

      await setDoc(
        `restaurants/${restaurantId}/externalActionApprovals/${approvalId}`,
        {
          id: approvalId,
          restaurantId,
          ownerUid: uid,
          actionType: 'competitor_insight_recommendation',
          provider: providerMap[targetChannel] || 'localboost_ops',
          targetEntityType: 'competitor_insights_report',
          targetEntityId: reportId || recId,
          payloadPreview: {
            title,
            category,
            targetChannel,
            action,
            evidence,
            source: 'AI Competitor Insights Agent',
          },
          status: 'pending_owner_approval',
          requestedByUid: uid,
          approvedByUid: null,
          rejectedReason: null,
          executionResult: null,
          createdAt: now,
          updatedAt: now,
        },
        token
      );

      let draftContentItemId: number | null = null;
      if (
        createContentDraft &&
        ['social_media', 'google_business', 'campaigns'].includes(targetChannel)
      ) {
        draftContentItemId = nextNumericId();
        const platform =
          targetChannel === 'google_business' ? 'Google Business Profile' : 'Instagram';
        await setDoc(
          `restaurants/${restaurantId}/contentItems/${draftContentItemId}`,
          {
            id: draftContentItemId,
            restaurantId,
            ownerUid: uid,
            campaignId: null,
            title: title.slice(0, 180),
            platform,
            language: 'English',
            caption: `${action}\n\nCompetitive basis: ${evidence}`.slice(0, 1800),
            hashtags: ['#LocalFavorites', '#FreshLocalFood'],
            cta: 'Visit us today or order direct.',
            imageConcept: `Highlight ${title} with authentic dish photography and clear local positioning.`,
            imagePrompt: '',
            videoBrief: {},
            selectedAssetId: null,
            version: 1,
            approvalStatus: 'draft',
            scheduledAt: null,
            publishedAt: null,
            externalPostId: null,
            createdAt: now,
            updatedAt: now,
          },
          token
        );
      }

      const queuedRecord = competitorInsightsAgent.recordQueuedRecommendation({
        recId,
        restaurantId,
        reportId: reportId || 'latest',
        title,
        category,
        targetChannel,
        approvalId,
        draftContentItemId,
        queuedAt: now,
        autonomousExecutionBlocked: true,
      });

      await logAuditSafe({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'competitor_insights.recommendation_queued',
        entityType: 'external_action_approval',
        entityId: approvalId,
        metadata: {
          reportId,
          recId,
          targetChannel,
          draftContentItemId,
        },
        idToken: token,
      });

      res.status(201).json({
        queued: queuedRecord,
        approvalId,
        draftContentItemId,
        autonomousExecutionBlocked: true,
      });
    } catch (error: any) {
      res.status(500).json({
        error: error?.message || 'Failed to queue recommendation for owner approval.',
      });
    }
  }
);
