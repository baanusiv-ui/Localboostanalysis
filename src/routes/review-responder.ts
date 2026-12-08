import { Router, type Response } from 'express';
import {
  requireAuth,
  requireRole,
  verifyRestaurantTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  approveReviewResponderReply,
  editReviewResponderReply,
  fetchExternalReviewsForMode,
  getReviewResponderCredentialStatus,
  getReviewResponderState,
  getReviewResponderTemplateConfig,
  markManualReplyPasted,
  processIncomingReviewsForRestaurant,
  rejectReviewResponderReply,
  resetReviewResponderTemplateConfig,
  saveReviewResponderTemplateConfig,
  type IncomingExternalReview,
  type ReviewResponderSource,
} from '../services/review-responder-service.ts';
import { auditLoggingService } from '../services/audit-logging-service.ts';

export const reviewResponderRouter = Router();

async function verifyStrictOwnerAccess(
  req: AuthRequest,
  res: Response
): Promise<{
  restaurantId: number;
  restaurantName: string;
  ownerUid: string;
  ownerEmail: string;
  idToken: string;
} | null> {
  const restaurantId = Number(req.params.restaurantId);
  if (!Number.isFinite(restaurantId) || restaurantId <= 0) {
    res.status(400).json({ error: 'Invalid restaurantId.' });
    return null;
  }

  const uid = req.user?.uid;
  const email = req.user?.email || '';
  const token = req.idToken;
  if (!uid || !token) {
    res.status(401).json({ error: 'Authentication required.' });
    return null;
  }

  if (req.memberRole !== 'owner') {
    res.status(403).json({
      error: 'Only the restaurant owner is authorized to manage Review Responder.',
    });
    return null;
  }

  const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
  if (!restaurant || restaurant.ownerUid !== uid) {
    res.status(403).json({
      error: 'Access denied: restaurant ownership verification failed.',
    });
    return null;
  }

  return {
    restaurantId,
    restaurantName: String(restaurant.name || 'Paanagam'),
    ownerUid: uid,
    ownerEmail: email,
    idToken: token,
  };
}

/**
 * GET /api/v1/restaurants/:restaurantId/review-responder/state
 * Loads all isolated Review Responder reviews, replies, polling schedule, and server credential readiness.
 * Auto-seeds sample test reviews on first open while in test mode.
 */
reviewResponderRouter.get(
  '/restaurants/:restaurantId/review-responder/state',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const verified = await verifyStrictOwnerAccess(req, res);
      if (!verified) return;

      const state = await getReviewResponderState({
        restaurantId: verified.restaurantId,
        restaurantName: verified.restaurantName,
        ownerUid: verified.ownerUid,
        idToken: verified.idToken,
      });

      res.json(state);
    } catch (error: any) {
      res.status(error?.status || 500).json({
        error: error?.message || 'Failed to load Review Responder state.',
      });
    }
  }
);

/**
 * POST /api/v1/restaurants/:restaurantId/review-responder/check-now
 * Runs an immediate server-side check against Google Business Profile and Meta (Facebook)
 * (or test mode sample feed) with strict duplicate-reply protection.
 */
reviewResponderRouter.post(
  '/restaurants/:restaurantId/review-responder/check-now',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const verified = await verifyStrictOwnerAccess(req, res);
      if (!verified) return;

      const mode = getReviewResponderCredentialStatus().mode;
      const incomingReviews = await fetchExternalReviewsForMode(mode);
      const result = await processIncomingReviewsForRestaurant({
        restaurantId: verified.restaurantId,
        restaurantName: verified.restaurantName,
        ownerUid: verified.ownerUid,
        idToken: verified.idToken,
        trigger: 'manual_check',
        incomingReviews,
        modeOverride: mode,
      });

      const state = await getReviewResponderState({
        restaurantId: verified.restaurantId,
        restaurantName: verified.restaurantName,
        ownerUid: verified.ownerUid,
        idToken: verified.idToken,
        autoSeedInTestMode: false,
      });

      res.json({
        syncLog: result.syncLog,
        newItemsCreated: result.createdItems.length,
        skippedDuplicatesCount: result.skippedDuplicatesCount,
        state,
      });
    } catch (error: any) {
      res.status(error?.status || 500).json({
        error: error?.message || 'Failed to check for new reviews.',
      });
    }
  }
);

/**
 * POST /api/v1/restaurants/:restaurantId/review-responder/simulate-review
 * Allows the owner in test mode to simulate a new incoming Google Business Profile or Facebook review
 * with any star rating (1–5) to verify auto-reply, WhatsApp alerts, and Facebook manual paste behavior.
 */
reviewResponderRouter.post(
  '/restaurants/:restaurantId/review-responder/simulate-review',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const verified = await verifyStrictOwnerAccess(req, res);
      if (!verified) return;

      const credStatus = getReviewResponderCredentialStatus();
      if (credStatus.mode !== 'test') {
        return res.status(400).json({
          error: 'Simulated test reviews are only available while Review Responder is in test mode.',
        });
      }

      const rawSource = String(req.body?.source || 'google_business').trim();
      const source: ReviewResponderSource =
        rawSource === 'facebook' ? 'facebook' : 'google_business';
      const rating = Number(req.body?.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return res.status(400).json({ error: 'Rating must be an integer between 1 and 5.' });
      }

      const authorName = String(req.body?.authorName || '').trim().slice(0, 120);
      const comment = String(req.body?.comment || '').trim().slice(0, 2000);
      if (!authorName || !comment) {
        return res.status(400).json({ error: 'Reviewer name and review comment are required.' });
      }

      const externalReviewId =
        String(req.body?.externalReviewId || '').trim().slice(0, 120) ||
        `${source === 'facebook' ? 'fb' : 'gbp'}_sim_${Date.now()}`;

      const incoming: IncomingExternalReview = {
        source,
        externalReviewId,
        authorName,
        rating,
        comment,
        reviewDate: new Date().toISOString(),
      };

      const result = await processIncomingReviewsForRestaurant({
        restaurantId: verified.restaurantId,
        restaurantName: verified.restaurantName,
        ownerUid: verified.ownerUid,
        idToken: verified.idToken,
        trigger: 'simulate_review',
        incomingReviews: [incoming],
        modeOverride: 'test',
      });

      const state = await getReviewResponderState({
        restaurantId: verified.restaurantId,
        restaurantName: verified.restaurantName,
        ownerUid: verified.ownerUid,
        idToken: verified.idToken,
        autoSeedInTestMode: false,
      });

      res.status(201).json({
        created: result.createdItems[0] || null,
        skippedDuplicate: result.skippedDuplicatesCount > 0,
        state,
      });
    } catch (error: any) {
      res.status(error?.status || 500).json({
        error: error?.message || 'Failed to simulate incoming review.',
      });
    }
  }
);

/**
 * POST /api/v1/restaurants/:restaurantId/review-responder/replies/:replyId/approve
 * Approves a pending 1–2 star draft and posts it (or moves Facebook draft to manual paste).
 */
reviewResponderRouter.post(
  '/restaurants/:restaurantId/review-responder/replies/:replyId/approve',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const verified = await verifyStrictOwnerAccess(req, res);
      if (!verified) return;

      const replyId = Number(req.params.replyId);
      if (!Number.isFinite(replyId) || replyId <= 0) {
        return res.status(400).json({ error: 'Invalid replyId.' });
      }

      const updated = await approveReviewResponderReply({
        restaurantId: verified.restaurantId,
        replyId,
        ownerEmail: verified.ownerEmail,
        idToken: verified.idToken,
      });

      await auditLoggingService.logContentApproval({
        organisationId: req.organisationId ?? null,
        restaurantId: verified.restaurantId,
        ownerUid: verified.ownerUid,
        actorUid: verified.ownerUid,
        actorEmail: verified.ownerEmail || null,
        decision: 'approved',
        entityType: 'review_reply_draft',
        entityId: replyId,
        targetLabel: `Review Reply Draft #${replyId}`,
        outcome: 'success',
        reason: 'Owner approved review reply draft.',
        idToken: verified.idToken,
      });

      res.json(updated);
    } catch (error: any) {
      if (req.user?.uid) {
        void auditLoggingService
          .logContentApproval({
            organisationId: req.organisationId ?? null,
            restaurantId: Number(req.params.restaurantId) || null,
            ownerUid: req.user.uid,
            actorUid: req.user.uid,
            actorEmail: req.user.email || null,
            decision: 'approved',
            entityType: 'review_reply_draft',
            entityId: String(req.params.replyId || 'unknown'),
            outcome: 'failure',
            reason: error?.message || 'Failed to approve reply draft.',
            idToken: req.idToken,
          })
          .catch(() => {});
      }
      res.status(error?.status || 500).json({
        error: error?.message || 'Failed to approve reply draft.',
      });
    }
  }
);

/**
 * PUT /api/v1/restaurants/:restaurantId/review-responder/replies/:replyId
 * Updates Tamil and English reply text on an unposted draft.
 */
reviewResponderRouter.put(
  '/restaurants/:restaurantId/review-responder/replies/:replyId',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const verified = await verifyStrictOwnerAccess(req, res);
      if (!verified) return;

      const replyId = Number(req.params.replyId);
      if (!Number.isFinite(replyId) || replyId <= 0) {
        return res.status(400).json({ error: 'Invalid replyId.' });
      }

      const replyTextTamil = String(req.body?.replyTextTamil || '').trim();
      const replyTextEnglish = String(req.body?.replyTextEnglish || '').trim();

      const updatedReply = await editReviewResponderReply({
        restaurantId: verified.restaurantId,
        replyId,
        replyTextTamil,
        replyTextEnglish,
        idToken: verified.idToken,
      });

      res.json({ reply: updatedReply });
    } catch (error: any) {
      res.status(error?.status || 500).json({
        error: error?.message || 'Failed to update reply draft.',
      });
    }
  }
);

/**
 * POST /api/v1/restaurants/:restaurantId/review-responder/replies/:replyId/reject
 * Rejects a pending draft so it will not be posted.
 */
reviewResponderRouter.post(
  '/restaurants/:restaurantId/review-responder/replies/:replyId/reject',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const verified = await verifyStrictOwnerAccess(req, res);
      if (!verified) return;

      const replyId = Number(req.params.replyId);
      if (!Number.isFinite(replyId) || replyId <= 0) {
        return res.status(400).json({ error: 'Invalid replyId.' });
      }

      const reason = String(req.body?.reason || '').trim().slice(0, 500);
      const updated = await rejectReviewResponderReply({
        restaurantId: verified.restaurantId,
        replyId,
        reason: reason || 'Rejected by owner',
        idToken: verified.idToken,
      });

      await auditLoggingService.logContentApproval({
        organisationId: req.organisationId ?? null,
        restaurantId: verified.restaurantId,
        ownerUid: verified.ownerUid,
        actorUid: verified.ownerUid,
        actorEmail: verified.ownerEmail || null,
        decision: 'rejected',
        entityType: 'review_reply_draft',
        entityId: replyId,
        targetLabel: `Review Reply Draft #${replyId}`,
        outcome: 'blocked',
        reason: reason || 'Rejected by owner',
        idToken: verified.idToken,
      });

      res.json(updated);
    } catch (error: any) {
      res.status(error?.status || 500).json({
        error: error?.message || 'Failed to reject reply draft.',
      });
    }
  }
);

/**
 * POST /api/v1/restaurants/:restaurantId/review-responder/replies/:replyId/mark-pasted
 * Marks a Facebook manual-paste draft as posted after the owner copies and pastes it on Facebook.
 */
reviewResponderRouter.post(
  '/restaurants/:restaurantId/review-responder/replies/:replyId/mark-pasted',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const verified = await verifyStrictOwnerAccess(req, res);
      if (!verified) return;

      const replyId = Number(req.params.replyId);
      if (!Number.isFinite(replyId) || replyId <= 0) {
        return res.status(400).json({ error: 'Invalid replyId.' });
      }

      const updated = await markManualReplyPasted({
        restaurantId: verified.restaurantId,
        replyId,
        ownerEmail: verified.ownerEmail,
        idToken: verified.idToken,
      });

      res.json(updated);
    } catch (error: any) {
      res.status(error?.status || 500).json({
        error: error?.message || 'Failed to mark manual reply as posted.',
      });
    }
  }
);

/**
 * GET /api/v1/restaurants/:restaurantId/review-responder/templates
 * Fetches the owner's customizable Tamil & English auto-reply templates for positive and neutral reviews.
 */
reviewResponderRouter.get(
  '/restaurants/:restaurantId/review-responder/templates',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const verified = await verifyStrictOwnerAccess(req, res);
      if (!verified) return;

      const templateConfig = await getReviewResponderTemplateConfig({
        restaurantId: verified.restaurantId,
        ownerUid: verified.ownerUid,
        idToken: verified.idToken,
      });

      res.json({ templateConfig });
    } catch (error: any) {
      res.status(error?.status || 500).json({
        error: error?.message || 'Failed to load auto-reply templates.',
      });
    }
  }
);

/**
 * PUT /api/v1/restaurants/:restaurantId/review-responder/templates
 * Saves customized Tamil & English positive/neutral auto-reply templates with placeholder support.
 */
reviewResponderRouter.put(
  '/restaurants/:restaurantId/review-responder/templates',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const verified = await verifyStrictOwnerAccess(req, res);
      if (!verified) return;

      const templateConfig = await saveReviewResponderTemplateConfig({
        restaurantId: verified.restaurantId,
        ownerUid: verified.ownerUid,
        idToken: verified.idToken,
        input: {
          positiveTemplateTamil: String(req.body?.positiveTemplateTamil || ''),
          positiveTemplateEnglish: String(req.body?.positiveTemplateEnglish || ''),
          neutralTemplateTamil: String(req.body?.neutralTemplateTamil || ''),
          neutralTemplateEnglish: String(req.body?.neutralTemplateEnglish || ''),
          whatsappLink:
            typeof req.body?.whatsappLink === 'string' ? req.body.whatsappLink : undefined,
          useTemplatesForAutoReply:
            typeof req.body?.useTemplatesForAutoReply === 'boolean'
              ? req.body.useTemplatesForAutoReply
              : true,
        },
      });

      res.json({ templateConfig });
    } catch (error: any) {
      res.status(error?.status || 500).json({
        error: error?.message || 'Failed to save auto-reply templates.',
      });
    }
  }
);

/**
 * POST /api/v1/restaurants/:restaurantId/review-responder/templates/reset
 * Resets positive and neutral auto-reply templates back to defaults.
 */
reviewResponderRouter.post(
  '/restaurants/:restaurantId/review-responder/templates/reset',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const verified = await verifyStrictOwnerAccess(req, res);
      if (!verified) return;

      const templateConfig = await resetReviewResponderTemplateConfig({
        restaurantId: verified.restaurantId,
        ownerUid: verified.ownerUid,
        idToken: verified.idToken,
      });

      res.json({ templateConfig });
    } catch (error: any) {
      res.status(error?.status || 500).json({
        error: error?.message || 'Failed to reset auto-reply templates.',
      });
    }
  }
);
