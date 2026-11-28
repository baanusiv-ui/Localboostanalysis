import { Router, type Response } from 'express';
import {
  requireAuth,
  requireRole,
  verifyRestaurantTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import { aiRateLimiter, handleAiRouteError } from '../middleware/ai-error.ts';
import {
  answerOwnerDashboardQuestionWithGemini,
  loadReadOnlyOwnerDashboardSnapshot,
  type DashboardAgentChatTurnInput,
} from '../services/owner-dashboard-chat-agent.ts';

export const ownerDashboardChatRouter = Router();

/**
 * Verify that the authenticated caller is strictly the restaurant owner.
 */
async function verifyStrictRestaurantOwner(
  req: AuthRequest,
  res: Response
): Promise<{ restaurantId: number; ownerUid: string; idToken: string } | null> {
  const restaurantId = Number(req.params.restaurantId);
  if (!Number.isFinite(restaurantId) || restaurantId <= 0) {
    res.status(400).json({ error: 'Invalid restaurantId.' });
    return null;
  }

  const uid = req.user?.uid;
  const token = req.idToken;
  if (!uid || !token) {
    res.status(401).json({ error: 'Authentication required.' });
    return null;
  }

  if (req.memberRole !== 'owner') {
    res.status(403).json({
      error: 'Only the restaurant owner is authorized to use the Owner Dashboard AI Chat Agent.',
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

  return { restaurantId, ownerUid: uid, idToken: token };
}

/**
 * GET /api/v1/restaurants/:restaurantId/owner-chat/context
 * Read-only inspection of Firestore collections across Sales & Orders, Costs/Expenses/Profit,
 * Stock & Inventory, Meta Review Sentiment, and GMB Review Sentiment.
 */
ownerDashboardChatRouter.get(
  '/restaurants/:restaurantId/owner-chat/context',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const verified = await verifyStrictRestaurantOwner(req, res);
      if (!verified) return;

      const snapshot = await loadReadOnlyOwnerDashboardSnapshot({
        restaurantId: verified.restaurantId,
        ownerUid: verified.ownerUid,
        idToken: verified.idToken,
      });

      res.json(snapshot);
    } catch (error: any) {
      res.status(500).json({
        error: error?.message || 'Failed to load read-only dashboard snapshot.',
      });
    }
  }
);

/**
 * POST /api/v1/restaurants/:restaurantId/owner-chat/ask
 * Answers owner questions about dashboard data using server-side Gemini (`@google/genai`)
 * and strictly read-only Firestore queries.
 */
ownerDashboardChatRouter.post(
  '/restaurants/:restaurantId/owner-chat/ask',
  requireAuth,
  requireRole(['owner']),
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const verified = await verifyStrictRestaurantOwner(req, res);
      if (!verified) return;

      const question = String(req.body?.question || '').trim();
      if (!question) {
        return res.status(400).json({ error: 'Please enter a question.' });
      }
      if (question.length > 1200) {
        return res.status(400).json({ error: 'Question must be 1,200 characters or fewer.' });
      }

      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
      const history: DashboardAgentChatTurnInput[] = rawHistory
        .slice(-6)
        .map((item: any): DashboardAgentChatTurnInput => ({
          role: item?.role === 'assistant' ? 'assistant' : 'user',
          text: String(item?.text || '').slice(0, 400),
        }))
        .filter((item: DashboardAgentChatTurnInput) => Boolean(item.text));

      const reply = await answerOwnerDashboardQuestionWithGemini({
        restaurantId: verified.restaurantId,
        ownerUid: verified.ownerUid,
        idToken: verified.idToken,
        question,
        history,
      });

      res.json(reply);
    } catch (error: any) {
      return handleAiRouteError(error, res, 'Owner Dashboard AI Chat Agent failed');
    }
  }
);
