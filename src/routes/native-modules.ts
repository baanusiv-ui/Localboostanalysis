import crypto from 'crypto';
import { Router, type Response } from 'express';
import {
  deleteDoc,
  getDoc,
  nextNumericId,
  patchDoc,
  queryCollection,
  setDoc,
} from '../db/firestore-rest.ts';
import { decryptCredential, encryptCredential } from '../lib/crypto.ts';
import {
  requireAuth,
  requireRole,
  verifyRestaurantTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  generateStructuredOutput,
  getActiveAiProviderSummary,
  runEvidenceBasedIntelligence,
  runGrowthConsultantTurn,
} from '../services/ai-provider.ts';
import {
  computeDeterministicMenuEngineering,
  getPaanagamPosApiContracts,
  runDeterministicIntelligenceSuite,
} from '../services/intelligence-engine.ts';
import {
  computeFinancialUnitEconomicsSummary,
  normalizeFinancialWindow,
  type PosFinancialSummaryResponse,
} from '../services/financial-unit-economics.ts';
import { runHybridMultiAgentAnalysis } from '../services/intelligence-agents.ts';
import { saveIntelligenceReportToSql } from '../db/sql-repository.ts';
import { isSqlConfigured } from '../db/users.ts';
import { aiRateLimiter, handleAiRouteError } from '../middleware/ai-error.ts';
import { LOCAL_EXPRESS_PORT, getPaanagamHandshakeSecret } from '../lib/pos-handshake.ts';
import { syncAndLoadUnifiedCustomerFeedback } from '../services/unified-feedback-service.ts';

export const nativeModulesRouter = Router();

export function computeDedupeHash(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex').slice(0, 48);
}

export function assertReadOnlyPosMethod(method: string): 'GET' {
  if (method.toUpperCase() !== 'GET') {
    throw new Error(
      `POS Safety Violation: Method "${method}" blocked. Paanagam Intelligence POS integration is strictly READ-ONLY (GET only).`
    );
  }
  return 'GET';
}

export function evaluateGoalStatus(
  baseline: number,
  target: number,
  current: number
): {
  status: 'achieved' | 'on_track' | 'at_risk' | 'off_track';
  progressPct: number;
  suggestedCorrectiveAction: string;
} {
  if (target <= 0) {
    return {
      status: 'on_track',
      progressPct: 100,
      suggestedCorrectiveAction: 'Maintain verified baseline tracking.',
    };
  }
  const span = target - baseline;
  const rawPct =
    span > 0
      ? ((current - baseline) / span) * 100
      : (current / target) * 100;
  const progressPct = Math.max(0, Math.min(100, Math.round(rawPct)));

  if (current >= target) {
    return {
      status: 'achieved',
      progressPct: 100,
      suggestedCorrectiveAction:
        'Target achieved. Lock operational SOPs and set next period stretch goal.',
    };
  }
  if (progressPct >= 70) {
    return {
      status: 'on_track',
      progressPct,
      suggestedCorrectiveAction:
        'On track. Continue daily POS reconciliation and peak-hour combo highlights.',
    };
  }
  if (progressPct >= 40) {
    return {
      status: 'at_risk',
      progressPct,
      suggestedCorrectiveAction:
        'At risk (40–69% of target). Introduce peak-hour beverage/meal pairing and follow up on repeat-guest retention.',
    };
  }
  return {
    status: 'off_track',
    progressPct,
    suggestedCorrectiveAction:
      'Off track (<40% of target). Audit menu pricing mix, resolve customer service bottlenecks, and run targeted neighbourhood outreach.',
  };
}

export function computeLaunchReadinessScore(params: {
  launchPlan: Record<string, any> | null;
  launchTasks: Array<Record<string, any>>;
  launchActivities: Array<Record<string, any>>;
  launchBudgetItems: Array<Record<string, any>>;
  posConnected: boolean;
}): number {
  const { launchPlan, launchTasks, launchActivities, launchBudgetItems, posConnected } = params;
  let score = 0;

  // 1. Dates & targets configured (20 pts)
  if (
    launchPlan?.openingDate &&
    launchPlan?.softLaunchDate &&
    launchPlan?.grandOpeningDate &&
    Number(launchPlan?.totalBudget || 0) > 0
  ) {
    score += 20;
  } else if (launchPlan?.openingDate) {
    score += 10;
  }

  // 2. Checklist & daily task completion (40 pts)
  if (launchTasks.length > 0) {
    const completed = launchTasks.filter((t) => t.status === 'completed').length;
    score += Math.round((completed / launchTasks.length) * 40);
  }

  // 3. Budget tracking discipline (15 pts)
  if (launchBudgetItems.length > 0) {
    const totalBudget = Number(launchPlan?.totalBudget || 0);
    const actualSum = launchBudgetItems.reduce(
      (acc, b) => acc + Number(b.actualAmount || 0),
      0
    );
    score += totalBudget > 0 && actualSum <= totalBudget ? 15 : 10;
  }

  // 4. Marketing calendar readiness (15 pts)
  if (launchActivities.length > 0) {
    const readyCount = launchActivities.filter(
      (a) => a.status === 'approved' || a.status === 'completed' || a.status === 'in_progress'
    ).length;
    score += Math.min(15, 5 + Math.round((readyCount / launchActivities.length) * 10));
  }

  // 5. Read-only POS telemetry readiness (10 pts)
  if (posConnected) {
    score += 10;
  }

  return Math.max(0, Math.min(100, score));
}

async function writeOrgAudit(params: {
  organisationId: number;
  restaurantId: number;
  ownerUid: string;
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
        actorUid: params.ownerUid,
        action: params.action.slice(0, 120),
        entityType: params.entityType.slice(0, 80),
        entityId: String(params.entityId).slice(0, 128),
        metadata: params.metadata ?? {},
        createdAt: new Date().toISOString(),
      },
      params.idToken
    );
  } catch (err) {
    console.error('Native module audit log error:', err);
  }
}

export async function ensureNativeModulesBootstrapped(_params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
  reviewsCount: number;
}) {
  // No-op: starter/sample launch plans, tasks, activities, and goals are never auto-seeded.
  return;
}

// =============================================================================
// MODULE 1: LAUNCH PLANNER ROUTES
// =============================================================================

nativeModulesRouter.put(
  '/restaurants/:restaurantId/launch-plan',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const {
        openingDate = '',
        softLaunchDate = '',
        grandOpeningDate = '',
        totalBudget = 0,
        targetDailyCovers = 0,
        targetLaunchRevenue = 0,
        postLaunchActualRevenue = null,
        postLaunchActualCovers = null,
        postLaunchAvgRating = null,
        postLaunchNotes = '',
      } = req.body || {};

      if (!String(openingDate).trim() || !String(softLaunchDate).trim() || !String(grandOpeningDate).trim()) {
        return res.status(400).json({
          error: 'Opening date, soft launch date, and grand opening date are required.',
        });
      }

      const existing = await queryCollection<any>(
        `restaurants/${restaurantId}`,
        'launchPlans',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      );

      const nowIso = new Date().toISOString();
      const payload = {
        openingDate: String(openingDate).trim().slice(0, 40),
        softLaunchDate: String(softLaunchDate).trim().slice(0, 40),
        grandOpeningDate: String(grandOpeningDate).trim().slice(0, 40),
        totalBudget: Math.max(0, Number(totalBudget) || 0),
        targetDailyCovers: Math.max(0, Number(targetDailyCovers) || 0),
        targetLaunchRevenue: Math.max(0, Number(targetLaunchRevenue) || 0),
        postLaunchActualRevenue:
          postLaunchActualRevenue === null || postLaunchActualRevenue === ''
            ? null
            : Number(postLaunchActualRevenue),
        postLaunchActualCovers:
          postLaunchActualCovers === null || postLaunchActualCovers === ''
            ? null
            : Number(postLaunchActualCovers),
        postLaunchAvgRating:
          postLaunchAvgRating === null || postLaunchAvgRating === ''
            ? null
            : Number(postLaunchAvgRating),
        postLaunchNotes: String(postLaunchNotes || '').slice(0, 2000),
        updatedAt: nowIso,
      };

      let saved: any;
      if (existing[0]) {
        saved = await patchDoc(
          `restaurants/${restaurantId}/launchPlans/${existing[0].id}`,
          payload,
          token
        );
      } else {
        const id = nextNumericId();
        saved = await setDoc(
          `restaurants/${restaurantId}/launchPlans/${id}`,
          {
            id,
            restaurantId,
            ownerUid: uid,
            createdAt: nowIso,
            ...payload,
          },
          token
        );
      }

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'launch_plan.updated',
        entityType: 'launch_plan',
        entityId: saved.id,
        metadata: {
          openingDate: payload.openingDate,
          softLaunchDate: payload.softLaunchDate,
          grandOpeningDate: payload.grandOpeningDate,
          totalBudget: payload.totalBudget,
        },
        idToken: token,
      });

      res.json(saved);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update launch plan.' });
    }
  }
);

nativeModulesRouter.post(
  '/restaurants/:restaurantId/launch-tasks',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const {
        title,
        phase = 'pre_launch',
        category = 'Operations',
        ownerName = 'Owner',
        priority = 'medium',
        status = 'todo',
        dueDate = '',
        reminderAt = null,
        isDailyTask = false,
        notes = '',
        sourceModule = 'launch_planner',
      } = req.body || {};

      if (!title || !String(title).trim()) {
        return res.status(400).json({ error: 'Task title is required.' });
      }

      const validPhase = ['pre_launch', 'soft_launch', 'grand_opening', 'post_launch'].includes(phase)
        ? phase
        : 'pre_launch';
      const validPriority = ['high', 'medium', 'low'].includes(priority) ? priority : 'medium';
      const validStatus = ['todo', 'in_progress', 'completed', 'blocked'].includes(status)
        ? status
        : 'todo';

      const id = nextNumericId();
      const nowIso = new Date().toISOString();
      const defaultDue = dueDate
        ? String(dueDate).slice(0, 40)
        : new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);

      const created = await setDoc(
        `restaurants/${restaurantId}/launchTasks/${id}`,
        {
          id,
          restaurantId,
          ownerUid: uid,
          title: String(title).trim().slice(0, 240),
          phase: validPhase,
          category: String(category || 'Operations').trim().slice(0, 100),
          ownerName: String(ownerName || 'Owner').trim().slice(0, 120),
          priority: validPriority,
          status: validStatus,
          dueDate: defaultDue,
          reminderAt: reminderAt ? String(reminderAt).slice(0, 64) : null,
          isDailyTask: Boolean(isDailyTask),
          notes: String(notes || '').slice(0, 1000),
          sourceModule: String(sourceModule || 'launch_planner').slice(0, 80),
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'launch_task.created',
        entityType: 'launch_task',
        entityId: id,
        metadata: { title: created.title, phase: validPhase, isDailyTask: created.isDailyTask },
        idToken: token,
      });

      res.status(201).json(created);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to create launch task.' });
    }
  }
);

nativeModulesRouter.patch(
  '/restaurants/:restaurantId/launch-tasks/:taskId',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const taskId = Number(req.params.taskId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const docPath = `restaurants/${restaurantId}/launchTasks/${taskId}`;
      const existing = await getDoc<any>(docPath, token);
      if (!existing) return res.status(404).json({ error: 'Task not found.' });

      const updates: Record<string, any> = { updatedAt: new Date().toISOString() };
      if (req.body.title !== undefined) updates.title = String(req.body.title).trim().slice(0, 240);
      if (['pre_launch', 'soft_launch', 'grand_opening', 'post_launch'].includes(req.body.phase)) {
        updates.phase = req.body.phase;
      }
      if (req.body.category !== undefined) {
        updates.category = String(req.body.category).trim().slice(0, 100);
      }
      if (req.body.ownerName !== undefined) {
        updates.ownerName = String(req.body.ownerName).trim().slice(0, 120);
      }
      if (['high', 'medium', 'low'].includes(req.body.priority)) {
        updates.priority = req.body.priority;
      }
      if (['todo', 'in_progress', 'completed', 'blocked'].includes(req.body.status)) {
        updates.status = req.body.status;
      }
      if (req.body.dueDate !== undefined) updates.dueDate = String(req.body.dueDate).slice(0, 40);
      if (req.body.reminderAt !== undefined) {
        updates.reminderAt = req.body.reminderAt ? String(req.body.reminderAt).slice(0, 64) : null;
      }
      if (req.body.isDailyTask !== undefined) updates.isDailyTask = Boolean(req.body.isDailyTask);
      if (req.body.notes !== undefined) updates.notes = String(req.body.notes).slice(0, 1000);

      const updated = await patchDoc(docPath, updates, token);

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'launch_task.updated',
        entityType: 'launch_task',
        entityId: taskId,
        metadata: { status: updated.status },
        idToken: token,
      });

      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update launch task.' });
    }
  }
);

nativeModulesRouter.delete(
  '/restaurants/:restaurantId/launch-tasks/:taskId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const taskId = Number(req.params.taskId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      await deleteDoc(`restaurants/${restaurantId}/launchTasks/${taskId}`, token);
      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'launch_task.deleted',
        entityType: 'launch_task',
        entityId: taskId,
        idToken: token,
      });

      res.json({ deleted: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to delete task.' });
    }
  }
);

nativeModulesRouter.post(
  '/restaurants/:restaurantId/launch-activities',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const {
        title,
        channel = 'Local Outreach',
        activityDate = '',
        phase = 'grand_opening',
        estimatedCost = 0,
        actualCost = 0,
        notes = '',
        requiresOwnerApproval = true,
      } = req.body || {};

      if (!title || !String(title).trim()) {
        return res.status(400).json({ error: 'Activity title is required.' });
      }

      const id = nextNumericId();
      const nowIso = new Date().toISOString();
      const validPhase = ['pre_launch', 'soft_launch', 'grand_opening', 'post_launch'].includes(phase)
        ? phase
        : 'grand_opening';

      const created = await setDoc(
        `restaurants/${restaurantId}/launchActivities/${id}`,
        {
          id,
          restaurantId,
          ownerUid: uid,
          title: String(title).trim().slice(0, 240),
          channel: String(channel || 'Local Outreach').trim().slice(0, 100),
          activityDate: String(activityDate || nowIso.slice(0, 10)).slice(0, 40),
          phase: validPhase,
          status: 'scheduled',
          estimatedCost: Math.max(0, Number(estimatedCost) || 0),
          actualCost: Math.max(0, Number(actualCost) || 0),
          notes: String(notes || '').slice(0, 1000),
          requiresOwnerApproval: Boolean(requiresOwnerApproval),
          ownerApprovedAt: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'launch_activity.created',
        entityType: 'launch_activity',
        entityId: id,
        metadata: { title: created.title, channel: created.channel },
        idToken: token,
      });

      res.status(201).json(created);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to add marketing activity.' });
    }
  }
);

nativeModulesRouter.patch(
  '/restaurants/:restaurantId/launch-activities/:activityId',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const activityId = Number(req.params.activityId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const docPath = `restaurants/${restaurantId}/launchActivities/${activityId}`;
      const existing = await getDoc<any>(docPath, token);
      if (!existing) return res.status(404).json({ error: 'Marketing activity not found.' });

      const nowIso = new Date().toISOString();
      const updates: Record<string, any> = { updatedAt: nowIso };
      if (['scheduled', 'in_progress', 'approved', 'completed'].includes(req.body.status)) {
        if (req.body.status === 'approved' && req.memberRole !== 'owner') {
          return res.status(403).json({ error: 'Only the restaurant owner can approve external marketing activities.' });
        }
        updates.status = req.body.status;
        if (req.body.status === 'approved') {
          updates.ownerApprovedAt = nowIso;
        }
      }
      if (req.body.actualCost !== undefined) {
        updates.actualCost = Math.max(0, Number(req.body.actualCost) || 0);
      }
      if (req.body.estimatedCost !== undefined) {
        updates.estimatedCost = Math.max(0, Number(req.body.estimatedCost) || 0);
      }
      if (req.body.activityDate !== undefined) {
        updates.activityDate = String(req.body.activityDate).slice(0, 40);
      }
      if (req.body.notes !== undefined) {
        updates.notes = String(req.body.notes).slice(0, 1000);
      }

      const updated = await patchDoc(docPath, updates, token);

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action:
          updates.status === 'approved'
            ? 'launch_activity.owner_approved'
            : 'launch_activity.updated',
        entityType: 'launch_activity',
        entityId: activityId,
        metadata: { status: updated.status, actualCost: updated.actualCost },
        idToken: token,
      });

      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update marketing activity.' });
    }
  }
);

nativeModulesRouter.delete(
  '/restaurants/:restaurantId/launch-activities/:activityId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const activityId = Number(req.params.activityId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      await deleteDoc(`restaurants/${restaurantId}/launchActivities/${activityId}`, token);
      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'launch_activity.deleted',
        entityType: 'launch_activity',
        entityId: activityId,
        idToken: token,
      });
      res.json({ deleted: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to delete marketing activity.' });
    }
  }
);

nativeModulesRouter.post(
  '/restaurants/:restaurantId/launch-budget',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const {
        category = 'Operations',
        itemName,
        plannedAmount = 0,
        actualAmount = 0,
        vendor = '',
        paymentStatus = 'planned',
        dueDate = '',
      } = req.body || {};

      if (!itemName || !String(itemName).trim()) {
        return res.status(400).json({ error: 'Budget item name is required.' });
      }

      const id = nextNumericId();
      const nowIso = new Date().toISOString();
      const validPayment = ['planned', 'committed', 'paid'].includes(paymentStatus)
        ? paymentStatus
        : 'planned';

      const created = await setDoc(
        `restaurants/${restaurantId}/launchBudgetItems/${id}`,
        {
          id,
          restaurantId,
          ownerUid: uid,
          category: String(category || 'Operations').trim().slice(0, 100),
          itemName: String(itemName).trim().slice(0, 200),
          plannedAmount: Math.max(0, Number(plannedAmount) || 0),
          actualAmount: Math.max(0, Number(actualAmount) || 0),
          vendor: String(vendor || '').trim().slice(0, 160),
          paymentStatus: validPayment,
          dueDate: String(dueDate || '').slice(0, 40),
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'launch_budget.created',
        entityType: 'launch_budget_item',
        entityId: id,
        metadata: { itemName: created.itemName, plannedAmount: created.plannedAmount },
        idToken: token,
      });

      res.status(201).json(created);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to add budget item.' });
    }
  }
);

nativeModulesRouter.patch(
  '/restaurants/:restaurantId/launch-budget/:itemId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const itemId = Number(req.params.itemId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const docPath = `restaurants/${restaurantId}/launchBudgetItems/${itemId}`;
      const existing = await getDoc<any>(docPath, token);
      if (!existing) return res.status(404).json({ error: 'Budget item not found.' });

      const updates: Record<string, any> = { updatedAt: new Date().toISOString() };
      if (req.body.plannedAmount !== undefined) {
        updates.plannedAmount = Math.max(0, Number(req.body.plannedAmount) || 0);
      }
      if (req.body.actualAmount !== undefined) {
        updates.actualAmount = Math.max(0, Number(req.body.actualAmount) || 0);
      }
      if (['planned', 'committed', 'paid'].includes(req.body.paymentStatus)) {
        updates.paymentStatus = req.body.paymentStatus;
      }
      if (req.body.vendor !== undefined) {
        updates.vendor = String(req.body.vendor).slice(0, 160);
      }

      const updated = await patchDoc(docPath, updates, token);
      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'launch_budget.updated',
        entityType: 'launch_budget_item',
        entityId: itemId,
        metadata: { actualAmount: updated.actualAmount, paymentStatus: updated.paymentStatus },
        idToken: token,
      });

      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update budget item.' });
    }
  }
);

nativeModulesRouter.delete(
  '/restaurants/:restaurantId/launch-budget/:itemId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const itemId = Number(req.params.itemId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      await deleteDoc(`restaurants/${restaurantId}/launchBudgetItems/${itemId}`, token);
      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'launch_budget.deleted',
        entityType: 'launch_budget_item',
        entityId: itemId,
        idToken: token,
      });
      res.json({ deleted: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to delete budget item.' });
    }
  }
);

// =============================================================================
// MODULE 2: GROWTH GOALS ROUTES
// =============================================================================

const ALLOWED_GOAL_METRICS = [
  'revenue_growth',
  'customer_acquisition',
  'customer_retention',
  'average_order_value',
  'order_volume',
  'repeat_customer_pct',
  'review_growth',
];

nativeModulesRouter.get(
  '/restaurants/:restaurantId/growth-goals',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const goals = await queryCollection<any>(
        `restaurants/${restaurantId}`,
        'growthGoals',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      );
      goals.sort((a, b) => Number(a.id) - Number(b.id));
      res.json({ goals });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load growth goals.' });
    }
  }
);

nativeModulesRouter.post(
  '/restaurants/:restaurantId/growth-goals',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const {
        metricType = 'revenue_growth',
        title,
        horizon = 'monthly',
        periodLabel = '2026-12',
        baselineValue = 0,
        targetValue = 0,
        currentValue = 0,
        unit = '₹',
        deadline = '',
        correctiveAction = '',
        notes = '',
      } = req.body || {};

      if (!title || !String(title).trim()) {
        return res.status(400).json({ error: 'Goal title is required.' });
      }
      const validMetric = ALLOWED_GOAL_METRICS.includes(metricType)
        ? metricType
        : 'revenue_growth';
      const validHorizon = horizon === 'quarterly' ? 'quarterly' : 'monthly';

      const baseNum = Number(baselineValue) || 0;
      const targetNum = Number(targetValue) || 0;
      const currentNum = Number(currentValue) || 0;
      const evaluated = evaluateGoalStatus(baseNum, targetNum, currentNum);

      const id = nextNumericId();
      const nowIso = new Date().toISOString();
      const created = await setDoc(
        `restaurants/${restaurantId}/growthGoals/${id}`,
        {
          id,
          restaurantId,
          ownerUid: uid,
          metricType: validMetric,
          title: String(title).trim().slice(0, 240),
          horizon: validHorizon,
          periodLabel: String(periodLabel || '2026-12').trim().slice(0, 40),
          baselineValue: baseNum,
          targetValue: targetNum,
          currentValue: currentNum,
          unit: String(unit || '₹').trim().slice(0, 24),
          deadline: String(deadline || '').slice(0, 40),
          status: evaluated.status,
          correctiveAction: String(
            correctiveAction || evaluated.suggestedCorrectiveAction
          ).slice(0, 1000),
          notes: String(notes || '').slice(0, 1000),
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'growth_goal.created',
        entityType: 'growth_goal',
        entityId: id,
        metadata: { metricType: validMetric, horizon: validHorizon, targetValue: targetNum },
        idToken: token,
      });

      res.status(201).json(created);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to create growth goal.' });
    }
  }
);

nativeModulesRouter.patch(
  '/restaurants/:restaurantId/growth-goals/:goalId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const goalId = Number(req.params.goalId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const docPath = `restaurants/${restaurantId}/growthGoals/${goalId}`;
      const existing = await getDoc<any>(docPath, token);
      if (!existing) return res.status(404).json({ error: 'Growth goal not found.' });

      const nextBase =
        req.body.baselineValue !== undefined
          ? Number(req.body.baselineValue)
          : Number(existing.baselineValue || 0);
      const nextTarget =
        req.body.targetValue !== undefined
          ? Number(req.body.targetValue)
          : Number(existing.targetValue || 0);
      const nextCurrent =
        req.body.currentValue !== undefined
          ? Number(req.body.currentValue)
          : Number(existing.currentValue || 0);

      const evaluated = evaluateGoalStatus(nextBase, nextTarget, nextCurrent);
      const updates: Record<string, any> = {
        baselineValue: nextBase,
        targetValue: nextTarget,
        currentValue: nextCurrent,
        status: ['on_track', 'at_risk', 'achieved', 'off_track'].includes(req.body.status)
          ? req.body.status
          : evaluated.status,
        correctiveAction:
          req.body.correctiveAction !== undefined
            ? String(req.body.correctiveAction).slice(0, 1000)
            : evaluated.suggestedCorrectiveAction,
        updatedAt: new Date().toISOString(),
      };

      if (req.body.title !== undefined) updates.title = String(req.body.title).trim().slice(0, 240);
      if (req.body.deadline !== undefined) updates.deadline = String(req.body.deadline).slice(0, 40);
      if (req.body.notes !== undefined) updates.notes = String(req.body.notes).slice(0, 1000);

      const updated = await patchDoc(docPath, updates, token);
      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'growth_goal.updated',
        entityType: 'growth_goal',
        entityId: goalId,
        metadata: { currentValue: nextCurrent, status: updated.status },
        idToken: token,
      });

      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update growth goal.' });
    }
  }
);

nativeModulesRouter.delete(
  '/restaurants/:restaurantId/growth-goals/:goalId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const goalId = Number(req.params.goalId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      await deleteDoc(`restaurants/${restaurantId}/growthGoals/${goalId}`, token);
      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'growth_goal.deleted',
        entityType: 'growth_goal',
        entityId: goalId,
        idToken: token,
      });
      res.json({ deleted: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to delete growth goal.' });
    }
  }
);

nativeModulesRouter.post(
  '/restaurants/:restaurantId/growth-goals/reconcile',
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
      const [goals, sales, reviews] = await Promise.all([
        queryCollection<any>(rParent, 'growthGoals', ownerFilter, token),
        queryCollection<any>(rParent, 'posSalesSummaries', ownerFilter, token),
        queryCollection<any>(rParent, 'reviews', ownerFilter, token),
      ]);

      const dailySales = sales.filter((s) => s.periodType === 'daily');
      const sourceSales = dailySales.length > 0 ? dailySales : sales;

      const totalNetSales = sourceSales.reduce((acc, s) => acc + Number(s.netSales || 0), 0);
      const totalOrders = sourceSales.reduce((acc, s) => acc + Number(s.orderCount || 0), 0);
      const computedAov = totalOrders > 0 ? Math.round(totalNetSales / totalOrders) : null;
      const totalUnique = sourceSales.reduce((acc, s) => acc + Number(s.uniqueCustomers || 0), 0);
      const totalRepeat = sourceSales.reduce((acc, s) => acc + Number(s.repeatCustomers || 0), 0);
      const repeatPct =
        totalUnique > 0 ? Math.round((totalRepeat / totalUnique) * 100) : null;

      let updatedCount = 0;
      const nowIso = new Date().toISOString();

      for (const goal of goals) {
        let verifiedCurrent: number | null = null;
        if (goal.metricType === 'revenue_growth' && sourceSales.length > 0) {
          verifiedCurrent = Math.round(totalNetSales);
        } else if (goal.metricType === 'order_volume' && sourceSales.length > 0) {
          verifiedCurrent = totalOrders;
        } else if (goal.metricType === 'average_order_value' && computedAov !== null) {
          verifiedCurrent = computedAov;
        } else if (goal.metricType === 'customer_acquisition' && totalUnique > 0) {
          verifiedCurrent = totalUnique;
        } else if (
          (goal.metricType === 'repeat_customer_pct' || goal.metricType === 'customer_retention') &&
          repeatPct !== null
        ) {
          verifiedCurrent = repeatPct;
        } else if (goal.metricType === 'review_growth') {
          verifiedCurrent = reviews.length;
        }

        if (verifiedCurrent !== null) {
          const evaluated = evaluateGoalStatus(
            Number(goal.baselineValue || 0),
            Number(goal.targetValue || 0),
            verifiedCurrent
          );
          await patchDoc(
            `${rParent}/growthGoals/${goal.id}`,
            {
              currentValue: verifiedCurrent,
              status: evaluated.status,
              correctiveAction: evaluated.suggestedCorrectiveAction,
              updatedAt: nowIso,
            },
            token
          );
          updatedCount += 1;
        }
      }

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'growth_goals.reconciled_verified_data',
        entityType: 'growth_goal',
        entityId: restaurantId,
        metadata: { updatedCount, salesRecordsUsed: sourceSales.length },
        idToken: token,
      });

      res.json({ reconciled: true, updatedCount });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to reconcile growth goals.' });
    }
  }
);

// =============================================================================
// MODULE 3: GROWTH INTELLIGENCE ROUTES
// =============================================================================

export function computeRolling30DayTrend(params: {
  restaurantId: number;
  sales: Array<Record<string, any>>;
  referenceDate?: Date;
  days?: number;
}) {
  const ref = params.referenceDate || new Date();
  const totalDays = Math.max(1, Math.min(90, params.days || 30));
  const endUtc = Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate());

  const dailyRows = params.sales.filter((s) => s.periodType === 'daily');
  const sourceRows =
    dailyRows.length > 0
      ? dailyRows
      : params.sales.filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s.periodDate || '')));

  const byDate = new Map<string, Array<Record<string, any>>>();
  for (const row of sourceRows) {
    const d = String(row.periodDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    const bucket = byDate.get(d) || [];
    bucket.push(row);
    byDate.set(d, bucket);
  }

  const points: Array<{
    date: string;
    label: string;
    netRevenue: number;
    grossRevenue: number;
    orderCount: number;
    uniqueCustomers: number;
    repeatCustomers: number;
    customerAcquisition: number;
  }> = [];

  let activeDaysCount = 0;
  let total30dNetRevenue = 0;
  let total30dCustomerAcquisition = 0;

  for (let offset = totalDays - 1; offset >= 0; offset -= 1) {
    const dayDate = new Date(endUtc - offset * 86_400_000);
    const isoDate = dayDate.toISOString().slice(0, 10);
    const label = dayDate.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });

    const matches = byDate.get(isoDate) || [];
    if (matches.length > 0) {
      activeDaysCount += 1;
    }

    const netRevenue = Math.round(
      matches.reduce((acc, r) => acc + Number(r.netSales || 0), 0)
    );
    const grossRevenue = Math.round(
      matches.reduce((acc, r) => acc + Number(r.grossSales || 0), 0)
    );
    const orderCount = Math.round(
      matches.reduce((acc, r) => acc + Number(r.orderCount || 0), 0)
    );
    const uniqueCustomers = Math.round(
      matches.reduce((acc, r) => acc + Number(r.uniqueCustomers || 0), 0)
    );
    const repeatCustomers = Math.min(
      uniqueCustomers,
      Math.round(matches.reduce((acc, r) => acc + Number(r.repeatCustomers || 0), 0))
    );
    const customerAcquisition = Math.max(0, uniqueCustomers - repeatCustomers);

    total30dNetRevenue += netRevenue;
    total30dCustomerAcquisition += customerAcquisition;

    points.push({
      date: isoDate,
      label,
      netRevenue,
      grossRevenue,
      orderCount,
      uniqueCustomers,
      repeatCustomers,
      customerAcquisition,
    });
  }

  return {
    restaurantId: params.restaurantId,
    windowStartDate: points[0]?.date || '',
    windowEndDate: points[points.length - 1]?.date || '',
    days: totalDays,
    activeDaysCount,
    total30dNetRevenue,
    total30dCustomerAcquisition,
    avgDailyNetRevenue: Math.round(total30dNetRevenue / totalDays),
    avgDailyCustomerAcquisition: Number((total30dCustomerAcquisition / totalDays).toFixed(1)),
    points,
    fetchedAt: new Date().toISOString(),
  };
}

export function computeMtdIntelligenceMetrics(params: {
  restaurantId: number;
  sales: Array<Record<string, any>>;
  goals: Array<Record<string, any>>;
  posConnected: boolean;
  referenceDate?: Date;
}) {
  const ref = params.referenceDate || new Date();
  const year = ref.getUTCFullYear();
  const monthIdx = ref.getUTCMonth(); // 0-indexed
  const monthKey = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
  const monthLabel = ref.toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

  const prevDate = new Date(Date.UTC(year, monthIdx - 1, 1));
  const previousMonthKey = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, '0')}`;

  const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  const daysElapsedInMonth = Math.max(1, Math.min(daysInMonth, ref.getUTCDate()));

  const selectMonthRows = (targetMonth: string) => {
    const matching = params.sales.filter((s) =>
      String(s.periodDate || '').startsWith(targetMonth)
    );
    const daily = matching.filter((s) => s.periodType === 'daily');
    return daily.length > 0 ? daily : matching;
  };

  const mtdRows = selectMonthRows(monthKey);
  const prevRows = selectMonthRows(previousMonthKey);

  const sumField = (rows: Array<Record<string, any>>, key: string) =>
    rows.reduce((acc, r) => acc + Number(r[key] || 0), 0);

  const mtdNetRevenue = Math.round(sumField(mtdRows, 'netSales'));
  const mtdGrossRevenue = Math.round(sumField(mtdRows, 'grossSales'));
  const mtdDiscounts = Math.round(sumField(mtdRows, 'discountAmount'));
  const mtdOrderCount = Math.round(sumField(mtdRows, 'orderCount'));
  const mtdAvgOrderValue = mtdOrderCount > 0 ? Math.round(mtdNetRevenue / mtdOrderCount) : 0;

  const previousMonthNetRevenue = Math.round(sumField(prevRows, 'netSales'));
  const revenueMomPct =
    previousMonthNetRevenue > 0
      ? Number((((mtdNetRevenue - previousMonthNetRevenue) / previousMonthNetRevenue) * 100).toFixed(1))
      : null;

  const dailyRunRate = Math.round(mtdNetRevenue / daysElapsedInMonth);
  const projectedMonthEnd = Math.round(dailyRunRate * daysInMonth);

  const mtdUniqueCustomers = Math.round(sumField(mtdRows, 'uniqueCustomers'));
  const mtdRepeatCustomers = Math.min(
    mtdUniqueCustomers,
    Math.round(sumField(mtdRows, 'repeatCustomers'))
  );
  // When POS provides uniqueCustomers & repeatCustomers, newly acquired = unique - repeat;
  // if guest IDs aren't broken out yet but orders exist, fall back to 0 so metrics remain strictly verified.
  const mtdNewCustomers = Math.max(0, mtdUniqueCustomers - mtdRepeatCustomers);
  const mtdRetentionPct =
    mtdUniqueCustomers > 0 ? Math.round((mtdRepeatCustomers / mtdUniqueCustomers) * 100) : null;

  const prevUnique = Math.round(sumField(prevRows, 'uniqueCustomers'));
  const prevRepeat = Math.min(prevUnique, Math.round(sumField(prevRows, 'repeatCustomers')));
  const previousMonthNewCustomers = Math.max(0, prevUnique - prevRepeat);
  const acqMomPct =
    previousMonthNewCustomers > 0
      ? Number(
          (((mtdNewCustomers - previousMonthNewCustomers) / previousMonthNewCustomers) * 100).toFixed(1)
        )
      : null;

  const dailyNewCustomerRate = Number((mtdNewCustomers / daysElapsedInMonth).toFixed(1));

  const revenueGoal =
    params.goals.find((g) => g.metricType === 'revenue_growth' && g.periodLabel === monthKey) ||
    params.goals.find((g) => g.metricType === 'revenue_growth') ||
    null;

  const acqGoal =
    params.goals.find((g) => g.metricType === 'customer_acquisition' && g.periodLabel === monthKey) ||
    params.goals.find((g) => g.metricType === 'customer_acquisition') ||
    null;

  const revTarget = revenueGoal ? Number(revenueGoal.targetValue || 0) : null;
  const acqTarget = acqGoal ? Number(acqGoal.targetValue || 0) : null;

  return {
    restaurantId: params.restaurantId,
    monthKey,
    monthLabel,
    previousMonthKey,
    daysElapsedInMonth,
    daysInMonth,
    posConnected: params.posConnected,
    mtdRecordsCount: mtdRows.length,
    revenue: {
      mtdNetRevenue,
      mtdGrossRevenue,
      mtdDiscounts,
      mtdOrderCount,
      mtdAvgOrderValue,
      dailyRunRate,
      projectedMonthEnd,
      previousMonthNetRevenue,
      momChangePct: revenueMomPct,
      goalTarget: revTarget && revTarget > 0 ? revTarget : null,
      goalPeriodLabel: revenueGoal ? String(revenueGoal.periodLabel || '') : null,
      goalProgressPct:
        revTarget && revTarget > 0 ? Math.min(100, Math.round((mtdNetRevenue / revTarget) * 100)) : null,
    },
    customerAcquisition: {
      mtdNewCustomers,
      mtdUniqueCustomers,
      mtdRepeatCustomers,
      mtdRetentionPct,
      dailyNewCustomerRate,
      previousMonthNewCustomers,
      momChangePct: acqMomPct,
      goalTarget: acqTarget && acqTarget > 0 ? acqTarget : null,
      goalPeriodLabel: acqGoal ? String(acqGoal.periodLabel || '') : null,
      goalProgressPct:
        acqTarget && acqTarget > 0
          ? Math.min(100, Math.round((mtdNewCustomers / acqTarget) * 100))
          : null,
    },
    trend30Days: computeRolling30DayTrend({
      restaurantId: params.restaurantId,
      sales: params.sales,
      referenceDate: ref,
      days: 30,
    }).points,
    fetchedAt: new Date().toISOString(),
  };
}

nativeModulesRouter.get(
  '/restaurants/:restaurantId/pos/sales-summaries',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const salesSummaries = await queryCollection<any>(
        `restaurants/${restaurantId}`,
        'posSalesSummaries',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      );
      salesSummaries.sort((a, b) => String(a.periodDate || '').localeCompare(String(b.periodDate || '')));
      res.json({ salesSummaries });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load POS sales summaries.' });
    }
  }
);

nativeModulesRouter.get(
  '/restaurants/:restaurantId/intelligence/mtd-summary',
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

      const [sales, goals, integrations] = await Promise.all([
        queryCollection<any>(rParent, 'posSalesSummaries', ownerFilter, token),
        queryCollection<any>(rParent, 'growthGoals', ownerFilter, token),
        queryCollection<any>(rParent, 'integrations', ownerFilter, token),
      ]);

      const posConnected = integrations.some(
        (i) => i.provider === 'pos' && i.status === 'connected'
      );

      const requestedMonth = typeof req.query.month === 'string' ? req.query.month.trim() : '';
      let referenceDate: Date | undefined;
      if (/^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth)) {
        const [yr, mo] = requestedMonth.split('-').map(Number);
        const now = new Date();
        const isCurrentMonth = now.getUTCFullYear() === yr && now.getUTCMonth() + 1 === mo;
        referenceDate = isCurrentMonth
          ? now
          : new Date(Date.UTC(yr, mo, 0)); // end of requested historical month
      }

      const summary = computeMtdIntelligenceMetrics({
        restaurantId,
        sales,
        goals,
        posConnected,
        referenceDate,
      });

      res.json(summary);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to compute Month-to-Date intelligence metrics.' });
    }
  }
);

nativeModulesRouter.get(
  '/restaurants/:restaurantId/intelligence/trends-30d',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const sales = await queryCollection<any>(
        `restaurants/${restaurantId}`,
        'posSalesSummaries',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      );

      const requestedEndDate =
        typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';
      let referenceDate: Date | undefined;
      if (/^\d{4}-\d{2}-\d{2}$/.test(requestedEndDate)) {
        const parsed = new Date(`${requestedEndDate}T12:00:00Z`);
        if (!Number.isNaN(parsed.getTime())) {
          referenceDate = parsed;
        }
      }

      const rawDays = Number(req.query.days);
      const days = [7, 30, 90].includes(rawDays) ? rawDays : 30;

      const trend = computeRolling30DayTrend({
        restaurantId,
        sales,
        referenceDate,
        days,
      });

      res.json(trend);
    } catch (error: any) {
      res.status(500).json({
        error: error.message || 'Failed to load rolling intelligence trend.',
      });
    }
  }
);

export function computeMenuEngineeringMatrix(params: {
  restaurantId: number;
  menuItems: Array<Record<string, any>>;
  productStats: Array<Record<string, any>>;
  recipesBom?: Array<any>;
  purchaseLots?: Array<any>;
  windowDays?: number;
  referenceDate?: Date;
}) {
  return computeDeterministicMenuEngineering({
    restaurantId: params.restaurantId,
    menuItems: params.menuItems,
    productStats: params.productStats,
    recipesBom: params.recipesBom || [],
    purchaseLots: params.purchaseLots || [],
    windowDays: params.windowDays,
    referenceDate: params.referenceDate,
  });
}

nativeModulesRouter.get(
  '/restaurants/:restaurantId/intelligence/menu-engineering',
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

      const [menuItems, productStats, recipesBom, purchaseLots] = await Promise.all([
        queryCollection<any>(rParent, 'menuItems', ownerFilter, token),
        queryCollection<any>(rParent, 'posProductStats', ownerFilter, token),
        queryCollection<any>(rParent, 'posRecipesBom', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'posPurchaseLots', ownerFilter, token).catch(() => []),
      ]);

      const rawDays = Number(req.query.days);
      const windowDays = [30, 60, 90].includes(rawDays) ? rawDays : 30;

      const matrix = computeMenuEngineeringMatrix({
        restaurantId,
        menuItems,
        productStats,
        recipesBom,
        purchaseLots,
        windowDays,
      });

      res.json(matrix);
    } catch (error: any) {
      res.status(500).json({
        error: error.message || 'Failed to compute menu engineering 2x2 matrix.',
      });
    }
  }
);

nativeModulesRouter.get(
  '/restaurants/:restaurantId/intelligence/engine',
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

      const [
        salesSummaries,
        productStats,
        paymentSummaries,
        recipesBom,
        purchaseLots,
        stockMovements,
        operatingExpenses,
        menuItems,
        locations,
        reviews,
        keywords,
        competitors,
        googleProfiles,
        growthGoals,
        launchActivities,
        integrations,
        intelligenceReports,
        crmCustomers,
        crmPrefs,
        crmLoyalty,
        crmFeedbacks,
      ] = await Promise.all([
        queryCollection<any>(rParent, 'posSalesSummaries', ownerFilter, token),
        queryCollection<any>(rParent, 'posProductStats', ownerFilter, token),
        queryCollection<any>(rParent, 'posPaymentSummaries', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'posRecipesBom', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'posPurchaseLots', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'posStockMovements', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'posOperatingExpenses', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'menuItems', ownerFilter, token),
        queryCollection<any>(rParent, 'locations', ownerFilter, token),
        queryCollection<any>(rParent, 'reviews', ownerFilter, token),
        queryCollection<any>(rParent, 'keywords', ownerFilter, token),
        queryCollection<any>(rParent, 'competitors', ownerFilter, token),
        queryCollection<any>(rParent, 'googleProfiles', ownerFilter, token),
        queryCollection<any>(rParent, 'growthGoals', ownerFilter, token),
        queryCollection<any>(rParent, 'launchActivities', ownerFilter, token),
        queryCollection<any>(rParent, 'integrations', ownerFilter, token),
        queryCollection<any>(rParent, 'intelligenceReports', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'customers', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'communicationPreferences', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'loyaltyAccounts', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'customerFeedbacks', ownerFilter, token).catch(() => []),
      ]);

      const startDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : undefined;
      const endDate = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : undefined;
      const branch = typeof req.query.branch === 'string' ? req.query.branch.trim() : undefined;

      const unifiedBundle = await syncAndLoadUnifiedCustomerFeedback({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        existingReviews: reviews,
        runGeminiOnNew: false,
      });
      const unifiedReviews =
        unifiedBundle.mergedReviewsForAnalytics.length > 0
          ? unifiedBundle.mergedReviewsForAnalytics
          : reviews;

      const activeCusts = crmCustomers.filter((c: any) => c.status !== 'erased');
      const crmRepeatCount = activeCusts.filter((c: any) => Number(c.visitsCount || 0) >= 2).length;
      const repliedRevs = unifiedReviews.filter((r: any) => r.replyStatus === 'published').length;

      const suite = runDeterministicIntelligenceSuite({
        restaurantId,
        restaurantName: restaurant.name,
        salesSummaries,
        productStats,
        paymentSummaries,
        recipesBom,
        purchaseLots,
        stockMovements,
        operatingExpenses,
        menuItems,
        locations,
        reviews: unifiedReviews,
        keywords,
        competitors,
        googleProfile: googleProfiles[0] || null,
        growthGoals,
        launchActivities,
        integrations,
        startDate,
        endDate,
        branch,
        crmSummary: {
          totalCustomers: activeCusts.length,
          repeatCustomerRatePct:
            activeCusts.length > 0 ? Math.round((crmRepeatCount / activeCusts.length) * 100) : null,
          optedInReach: crmPrefs.filter(
            (p: any) => !p.doNotContact && (p.whatsappOptIn || p.smsOptIn || p.emailOptIn)
          ).length,
          outstandingPoints: crmLoyalty.reduce((a: number, l: any) => a + Number(l.pointsBalance || 0), 0),
          openFeedbacksCount: crmFeedbacks.filter((f: any) => f.resolutionStatus !== 'resolved').length,
          reviewResponseRatePct:
            unifiedReviews.length > 0 ? Math.round((repliedRevs / unifiedReviews.length) * 100) : null,
        },
      });

      const sortedReports = [...intelligenceReports].sort((a, b) =>
        String(b.generatedAt || '').localeCompare(String(a.generatedAt || ''))
      );

      res.json({
        suite,
        latestReport: sortedReports[0] || null,
        reports: sortedReports.slice(0, 10),
      });
    } catch (error: any) {
      res.status(500).json({
        error: error.message || 'Failed to execute intelligence analysis engine.',
      });
    }
  }
);

nativeModulesRouter.post(
  '/restaurants/:restaurantId/intelligence/report',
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

      const {
        language = 'bilingual',
        startDate,
        endDate,
        branch,
      } = req.body || {};

      const validLang: 'en' | 'ta' | 'bilingual' = ['en', 'ta', 'bilingual'].includes(language)
        ? language
        : 'bilingual';

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];

      const [
        salesSummaries,
        productStats,
        paymentSummaries,
        recipesBom,
        purchaseLots,
        stockMovements,
        operatingExpenses,
        menuItems,
        locations,
        reviews,
        keywords,
        competitors,
        googleProfiles,
        growthGoals,
        launchActivities,
        integrations,
      ] = await Promise.all([
        queryCollection<any>(rParent, 'posSalesSummaries', ownerFilter, token),
        queryCollection<any>(rParent, 'posProductStats', ownerFilter, token),
        queryCollection<any>(rParent, 'posPaymentSummaries', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'posRecipesBom', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'posPurchaseLots', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'posStockMovements', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'posOperatingExpenses', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'menuItems', ownerFilter, token),
        queryCollection<any>(rParent, 'locations', ownerFilter, token),
        queryCollection<any>(rParent, 'reviews', ownerFilter, token),
        queryCollection<any>(rParent, 'keywords', ownerFilter, token),
        queryCollection<any>(rParent, 'competitors', ownerFilter, token),
        queryCollection<any>(rParent, 'googleProfiles', ownerFilter, token),
        queryCollection<any>(rParent, 'growthGoals', ownerFilter, token),
        queryCollection<any>(rParent, 'launchActivities', ownerFilter, token),
        queryCollection<any>(rParent, 'integrations', ownerFilter, token),
      ]);

      const unifiedBundle = await syncAndLoadUnifiedCustomerFeedback({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        existingReviews: reviews,
        runGeminiOnNew: true,
      });
      const unifiedReviews =
        unifiedBundle.mergedReviewsForAnalytics.length > 0
          ? unifiedBundle.mergedReviewsForAnalytics
          : reviews;

      const suite = runDeterministicIntelligenceSuite({
        restaurantId,
        restaurantName: restaurant.name,
        salesSummaries,
        productStats,
        paymentSummaries,
        recipesBom,
        purchaseLots,
        stockMovements,
        operatingExpenses,
        menuItems,
        locations,
        reviews: unifiedReviews,
        keywords,
        competitors,
        googleProfile: googleProfiles[0] || null,
        growthGoals,
        launchActivities,
        integrations,
        startDate: typeof startDate === 'string' ? startDate : undefined,
        endDate: typeof endDate === 'string' ? endDate : undefined,
        branch: typeof branch === 'string' ? branch : undefined,
      });

      const report = await runHybridMultiAgentAnalysis({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        suite,
        language: validLang,
      });

      await setDoc(
        `${rParent}/intelligenceReports/${report.id}`,
        {
          ...report,
          ownerUid: uid,
        },
        token
      );

      if (isSqlConfigured()) {
        try {
          await saveIntelligenceReportToSql({
            ownerUid: uid,
            ownerEmail: req.user!.email || `${uid}@localboost.app`,
            restaurantName: String(restaurant.name || 'Paanagam'),
            report: {
              language: String(report.language || validLang),
              providerName: String(report.providerName || 'deterministic'),
              modelName: String(report.modelName || 'localboost-intelligence'),
              reportingPeriod: String(report.reportingPeriod || 'Current Period'),
              dataHealthStatus: String(report.dataHealthStatus || 'PARTIAL'),
              dataHealthScore: Number(report.dataHealthScore || 0),
              confidence: String(report.confidence || 'medium'),
              hallucinationGuardPassed: Boolean(report.hallucinationGuardPassed),
              hallucinationGuardNotes: Array.isArray(report.hallucinationGuardNotes)
                ? report.hallucinationGuardNotes.map(String)
                : [],
              agentOutputs: Array.isArray(report.agentOutputs) ? report.agentOutputs : [],
              problems: Array.isArray(report.problems) ? report.problems : [],
              opportunities: Array.isArray(report.opportunities) ? report.opportunities : [],
              structuredReport:
                report.structuredReport && typeof report.structuredReport === 'object'
                  ? (report.structuredReport as unknown as Record<string, unknown>)
                  : {},
              markdownReport: String(report.markdownReport || ''),
            },
          });
        } catch (sqlError) {
          console.error('Non-fatal Cloud SQL report sync error:', sqlError);
        }
      }

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'intelligence_engine.report_generated',
        entityType: 'intelligence_report',
        entityId: report.id,
        metadata: {
          language: validLang,
          dataHealthStatus: report.dataHealthStatus,
          dataHealthScore: report.dataHealthScore,
          hallucinationGuardPassed: report.hallucinationGuardPassed,
        },
        idToken: token,
      });

      res.status(201).json({ report, suite });
    } catch (error: any) {
      handleAiRouteError(res, error, 'Failed to generate multi-agent intelligence report.');
    }
  }
);

nativeModulesRouter.post(
  '/restaurants/:restaurantId/intelligence/analyze',
  requireAuth,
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

      const [sales, products, menu, goals, reviews, competitors, integrations] = await Promise.all([
        queryCollection<any>(rParent, 'posSalesSummaries', ownerFilter, token),
        queryCollection<any>(rParent, 'posProductStats', ownerFilter, token),
        queryCollection<any>(rParent, 'menuItems', ownerFilter, token),
        queryCollection<any>(rParent, 'growthGoals', ownerFilter, token),
        queryCollection<any>(rParent, 'reviews', ownerFilter, token),
        queryCollection<any>(rParent, 'competitors', ownerFilter, token),
        queryCollection<any>(rParent, 'integrations', ownerFilter, token),
      ]);

      const posInt = integrations.find((i) => i.provider === 'pos');
      const totalRevenue = sales.reduce((a, s) => a + Number(s.netSales || 0), 0);
      const totalOrders = sales.reduce((a, s) => a + Number(s.orderCount || 0), 0);
      const offTrackGoals = goals.filter((g) => g.status === 'off_track' || g.status === 'at_risk');
      const complaints = reviews.filter((r) => r.complaintFlag || Number(r.rating) <= 2);

      const snapshotLines = [
        `POS Status: ${posInt?.status || 'disconnected'} (${sales.length} sales summary batches, ₹${Math.round(totalRevenue)} net sales, ${totalOrders} orders).`,
        `Top Products Imported: ${
          products.length > 0
            ? products
                .slice(0, 5)
                .map((p) => `${p.itemName} (${p.unitsSold} sold, ₹${p.revenue})`)
                .join('; ')
            : 'No POS product velocity imported yet.'
        }`,
        `Menu Catalog: ${menu.length} items (${menu.map((m) => `${m.name} ${m.price}`).slice(0, 6).join(', ')}).`,
        `Growth Goals At Risk / Off Track: ${offTrackGoals.length} of ${goals.length} (${offTrackGoals.map((g) => `${g.title}: ${g.currentValue}/${g.targetValue} ${g.unit}`).join('; ')}).`,
        `Customer Reviews: ${reviews.length} total, ${complaints.length} flagged complaints.`,
        `Verified Competitors: ${competitors.map((c) => `${c.name} (${c.rating}★, ${c.reviewCount ?? 'N/A'} reviews)`).join('; ') || 'None recorded'}.`,
      ].join('\n');

      const generated = await runEvidenceBasedIntelligence({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        restaurantName: restaurant.name,
        contextSummary: snapshotLines,
      });

      const nowIso = new Date().toISOString();
      const savedList: any[] = [];
      for (const item of generated) {
        const id = nextNumericId();
        const doc = await setDoc(
          `${rParent}/recommendations/${id}`,
          {
            id,
            restaurantId,
            ownerUid: uid,
            priority: item.priority,
            weaknessFlag: item.weaknessFlag,
            category: item.category,
            opportunity: item.opportunity,
            evidence: item.evidence,
            expectedBenefit: item.expectedBenefit,
            confidence: item.confidence,
            recommendedAction: item.recommendedAction,
            requiredOwnerAction: item.requiredOwnerAction,
            status: 'open',
            createdAt: nowIso,
          },
          token
        );
        savedList.push(doc);
      }

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'growth_intelligence.analyzed',
        entityType: 'recommendation',
        entityId: restaurantId,
        metadata: { count: savedList.length },
        idToken: token,
      });

      res.json({ recommendations: savedList });
    } catch (error: any) {
      handleAiRouteError(res, error, 'Growth Intelligence analysis failed.');
    }
  }
);

nativeModulesRouter.post(
  '/restaurants/:restaurantId/intelligence/recommendations/:recId/convert-task',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const recId = Number(req.params.recId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rec = await getDoc<any>(`restaurants/${restaurantId}/recommendations/${recId}`, token);
      if (!rec) return res.status(404).json({ error: 'Recommendation not found.' });

      const taskId = nextNumericId();
      const nowIso = new Date().toISOString();
      const dueDate = new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10);

      const task = await setDoc(
        `restaurants/${restaurantId}/launchTasks/${taskId}`,
        {
          id: taskId,
          restaurantId,
          ownerUid: uid,
          title: String(rec.recommendedAction || rec.opportunity).slice(0, 240),
          phase: 'post_launch',
          category: String(rec.category || 'Growth Intelligence').slice(0, 100),
          ownerName: 'Owner',
          priority: rec.priority === 'P1' ? 'high' : rec.priority === 'P3' ? 'low' : 'medium',
          status: 'todo',
          dueDate,
          reminderAt: null,
          isDailyTask: false,
          notes: `Evidence: ${String(rec.evidence || '').slice(0, 600)}`,
          sourceModule: 'growth_intelligence',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );

      await patchDoc(
        `restaurants/${restaurantId}/recommendations/${recId}`,
        { status: 'accepted' },
        token
      );

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'recommendation.converted_to_task',
        entityType: 'launch_task',
        entityId: taskId,
        metadata: { recommendationId: recId },
        idToken: token,
      });

      res.status(201).json(task);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to convert recommendation to task.' });
    }
  }
);

// =============================================================================
// MODULE 4: GROWTH CONSULTANT & EXTERNAL ACTION OWNER APPROVAL ROUTES
// =============================================================================

nativeModulesRouter.post(
  '/restaurants/:restaurantId/consultant/threads',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const {
        title = 'Restaurant Growth Strategy Session',
        language = 'bilingual',
        focusArea = 'Business Performance',
      } = req.body || {};

      const validLang = ['en', 'ta', 'bilingual'].includes(language) ? language : 'bilingual';
      const id = nextNumericId();
      const nowIso = new Date().toISOString();

      const thread = await setDoc(
        `restaurants/${restaurantId}/consultantThreads/${id}`,
        {
          id,
          restaurantId,
          ownerUid: uid,
          title: String(title).trim().slice(0, 240) || 'Consultation Session',
          language: validLang,
          focusArea: String(focusArea || 'Business Performance').slice(0, 80),
          messageCount: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );

      res.status(201).json(thread);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to create consultant thread.' });
    }
  }
);

nativeModulesRouter.delete(
  '/restaurants/:restaurantId/consultant/threads/:threadId',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const threadId = Number(req.params.threadId);
      const token = req.idToken!;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      await deleteDoc(`restaurants/${restaurantId}/consultantThreads/${threadId}`, token);
      res.json({ deleted: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to delete consultant thread.' });
    }
  }
);

nativeModulesRouter.post(
  '/restaurants/:restaurantId/consultant/chat',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const {
        threadId: rawThreadId,
        message,
        language = 'bilingual',
        focusArea = 'Business Performance',
      } = req.body || {};

      if (!message || !String(message).trim()) {
        return res.status(400).json({ error: 'Message text is required.' });
      }

      const validLang: 'en' | 'ta' | 'bilingual' = ['en', 'ta', 'bilingual'].includes(language)
        ? language
        : 'bilingual';
      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const nowIso = new Date().toISOString();

      let threadId = Number(rawThreadId || 0);
      let activeThread = threadId
        ? await getDoc<any>(`${rParent}/consultantThreads/${threadId}`, token)
        : null;

      if (!activeThread) {
        threadId = nextNumericId();
        activeThread = await setDoc(
          `${rParent}/consultantThreads/${threadId}`,
          {
            id: threadId,
            restaurantId,
            ownerUid: uid,
            title: String(message).trim().slice(0, 80),
            language: validLang,
            focusArea: String(focusArea || 'Business Performance').slice(0, 80),
            messageCount: 0,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          token
        );
      }

      const userMsgId = nextNumericId();
      const userMsgDoc = await setDoc(
        `${rParent}/consultantMessages/${userMsgId}`,
        {
          id: userMsgId,
          restaurantId,
          ownerUid: uid,
          threadId,
          role: 'user',
          content: String(message).trim().slice(0, 12000),
          language: validLang,
          createdAt: nowIso,
        },
        token
      );

      const [
        allMessages,
        launchPlans,
        launchTasks,
        growthGoals,
        posSales,
        posProducts,
        posPayments,
        posRecipes,
        posLots,
        posMovements,
        posExpenses,
        menuItems,
        locations,
        reviews,
        keywords,
        competitors,
        googleProfiles,
        launchActivities,
        integrations,
        crmCustomers,
        crmPrefs,
        crmFeedbacks,
      ] = await Promise.all([
        queryCollection<any>(rParent, 'consultantMessages', ownerFilter, token),
        queryCollection<any>(rParent, 'launchPlans', ownerFilter, token),
        queryCollection<any>(rParent, 'launchTasks', ownerFilter, token),
        queryCollection<any>(rParent, 'growthGoals', ownerFilter, token),
        queryCollection<any>(rParent, 'posSalesSummaries', ownerFilter, token),
        queryCollection<any>(rParent, 'posProductStats', ownerFilter, token),
        queryCollection<any>(rParent, 'posPaymentSummaries', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'posRecipesBom', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'posPurchaseLots', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'posStockMovements', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'posOperatingExpenses', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'menuItems', ownerFilter, token),
        queryCollection<any>(rParent, 'locations', ownerFilter, token),
        queryCollection<any>(rParent, 'reviews', ownerFilter, token),
        queryCollection<any>(rParent, 'keywords', ownerFilter, token),
        queryCollection<any>(rParent, 'competitors', ownerFilter, token),
        queryCollection<any>(rParent, 'googleProfiles', ownerFilter, token),
        queryCollection<any>(rParent, 'launchActivities', ownerFilter, token),
        queryCollection<any>(rParent, 'integrations', ownerFilter, token),
        queryCollection<any>(rParent, 'customers', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'communicationPreferences', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'customerFeedbacks', ownerFilter, token).catch(() => []),
      ]);

      const threadHistory = allMessages
        .filter((m) => Number(m.threadId) === threadId && m.id !== userMsgId)
        .sort((a, b) => Number(a.id) - Number(b.id))
        .map((m) => ({ role: m.role as 'user' | 'assistant', content: String(m.content || '') }));

      const activeCustsChat = crmCustomers.filter((c: any) => c.status !== 'erased');
      const optedInChat = crmPrefs.filter(
        (p: any) => !p.doNotContact && (p.whatsappOptIn || p.smsOptIn || p.emailOptIn)
      ).length;
      const openFbChat = crmFeedbacks.filter((f: any) => f.resolutionStatus !== 'resolved').length;
      const repeatChat = activeCustsChat.filter((c: any) => Number(c.visitsCount || 0) >= 2).length;
      const repliedChat = reviews.filter((r: any) => r.replyStatus === 'published').length;

      const suite = runDeterministicIntelligenceSuite({
        restaurantId,
        restaurantName: restaurant.name,
        salesSummaries: posSales,
        productStats: posProducts,
        paymentSummaries: posPayments,
        recipesBom: posRecipes,
        purchaseLots: posLots,
        stockMovements: posMovements,
        operatingExpenses: posExpenses,
        menuItems,
        locations,
        reviews,
        keywords,
        competitors,
        googleProfile: googleProfiles[0] || null,
        growthGoals,
        launchActivities,
        integrations,
        crmSummary: {
          totalCustomers: activeCustsChat.length,
          repeatCustomerRatePct:
            activeCustsChat.length > 0 ? Math.round((repeatChat / activeCustsChat.length) * 100) : null,
          optedInReach: optedInChat,
          outstandingPoints: 0,
          openFeedbacksCount: openFbChat,
          reviewResponseRatePct:
            reviews.length > 0 ? Math.round((repliedChat / reviews.length) * 100) : null,
        },
      });

      const posConnected = suite.dataHealth.posConnected;
      const totalRevenue = suite.business.netSales;
      const totalOrders = suite.business.totalOrders;
      const avgOrderValue = suite.business.avgOrderValue;
      const openTasksCount = launchTasks.filter((t) => t.status !== 'completed').length;
      const offTrackGoalsCount = growthGoals.filter(
        (g) => g.status === 'off_track' || g.status === 'at_risk'
      ).length;
      const avgRating = suite.growth.avgRating;

      const plan = launchPlans[0] || null;
      const verifiedContextText = [
        `Restaurant: ${restaurant.name} | Service Area: ${restaurant.serviceArea || 'Tamil Nadu'} | Cuisines: ${(restaurant.cuisineCategories || []).join(', ')}`,
        `Data Health (${suite.reportingPeriod}): ${suite.dataHealth.overallStatus} (${suite.dataHealth.score}/100, confidence=${suite.dataHealth.confidence}, missing=${suite.dataHealth.missingSources.join(', ') || 'None'})`,
        `Financials (Strict FIFO, Net separated): Gross=₹${suite.financial.grossSales}, Discounts=₹${suite.financial.discountAmount}, Refunds=₹${suite.financial.refundAmount}, NetSales=₹${suite.financial.netSales}, ActualFIFO_COGS=${suite.financial.actualCogs !== null ? `₹${suite.financial.actualCogs}` : suite.financial.cogsStatus}, FoodCost%=${suite.financial.foodCostPct !== null ? `${suite.financial.foodCostPct}%` : suite.financial.cogsStatus}, OpEx=₹${suite.financial.operatingExpenses} [${suite.financial.opExStatus}], NetOperatingProfit=${suite.financial.netOperatingProfit !== null ? `₹${suite.financial.netOperatingProfit}` : suite.financial.netProfitStatus}, CashVariance=${suite.financial.cashVariance ?? 'UNKNOWN'}, UPIVariance=${suite.financial.upiVariance ?? 'UNKNOWN'}`,
        `Menu Engineering Counts: Stars=${suite.menu.matrix.counts.stars}, Plowhorses=${suite.menu.matrix.counts.plowhorses}, Puzzles=${suite.menu.matrix.counts.puzzles}, Dogs=${suite.menu.matrix.counts.dogs}, Unknown=${suite.menu.matrix.counts.unknown}`,
        `Inventory & Wastage: StockOutRisks=${suite.inventory.stockOutRisks.length}, WastageValued=₹${suite.foodCost.wastageValuation} [${suite.foodCost.wastageStatus}], TransfersExcludedFromPurchases=${suite.inventory.transferEventsCount}`,
        `Expense Anomalies (>=2x spikes): ${suite.expenses.unusualSpikes.map((s) => `${s.category}: ₹${s.amount} vs ₹${s.avgPrior} avg`).join('; ') || 'None'}`,
        `Launch Plan: Opening ${plan?.openingDate || 'Not set'}, Soft Launch ${plan?.softLaunchDate || 'Not set'}, Budget ₹${plan?.totalBudget || 0}, Open Tasks: ${openTasksCount}/${launchTasks.length}`,
        `Growth Goals: ${growthGoals.map((g) => `${g.title} (${g.horizon} ${g.periodLabel}): ${g.currentValue}/${g.targetValue} ${g.unit} [${g.status}]`).join(' | ')}`,
        `Customer Reviews: ${reviews.length} total, Avg Rating=${avgRating ?? 'N/A'}, Replied=${repliedChat}/${reviews.length}`,
        `Restaurant CRM: ${activeCustsChat.length} verified guests, ${optedInChat} opted-in for marketing, ${openFbChat} open private feedback item(s)`,
      ].join('\n');

      const consultantTurn = await runGrowthConsultantTurn({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        restaurantName: restaurant.name,
        language: validLang,
        focusArea: String(focusArea || activeThread.focusArea || 'Business Performance'),
        userMessage: String(message).trim(),
        conversationHistory: threadHistory,
        verifiedContextText,
        workspaceSummary: {
          posConnected,
          totalRevenue,
          totalOrders,
          avgOrderValue: avgOrderValue ?? 0,
          menuCount: menuItems.length,
          openTasksCount,
          offTrackGoalsCount,
          avgRating,
        },
      });

      const assistantMsgId = nextNumericId();
      const replyIso = new Date().toISOString();
      const assistantMsgDoc = await setDoc(
        `${rParent}/consultantMessages/${assistantMsgId}`,
        {
          id: assistantMsgId,
          restaurantId,
          ownerUid: uid,
          threadId,
          role: 'assistant',
          content: consultantTurn.reply.slice(0, 12000),
          language: validLang,
          providerName: consultantTurn.providerName.slice(0, 80),
          modelName: consultantTurn.modelName.slice(0, 120),
          suggestedTasks: consultantTurn.suggestedTasks,
          proposedExternalActions: consultantTurn.proposedExternalActions,
          createdAt: replyIso,
        },
        token
      );

      await patchDoc(
        `${rParent}/consultantThreads/${threadId}`,
        {
          language: validLang,
          focusArea: String(focusArea || activeThread.focusArea).slice(0, 80),
          messageCount: threadHistory.length + 2,
          updatedAt: replyIso,
        },
        token
      );

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'growth_consultant.responded',
        entityType: 'consultant_thread',
        entityId: threadId,
        metadata: {
          language: validLang,
          provider: consultantTurn.providerName,
          suggestedTasksCount: consultantTurn.suggestedTasks.length,
        },
        idToken: token,
      });

      res.json({
        threadId,
        userMessage: userMsgDoc,
        assistantMessage: assistantMsgDoc,
      });
    } catch (error: any) {
      console.error('Consultant chat error:', error);
      handleAiRouteError(res, error, 'Growth Consultant failed to respond.');
    }
  }
);

nativeModulesRouter.post(
  '/restaurants/:restaurantId/consultant/convert-task',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const {
        title,
        phase = 'post_launch',
        category = 'Consultant Action',
        priority = 'medium',
        dueDaysFromNow = 3,
      } = req.body || {};

      if (!title || !String(title).trim()) {
        return res.status(400).json({ error: 'Task title is required.' });
      }

      const taskId = nextNumericId();
      const nowIso = new Date().toISOString();
      const dueDate = new Date(
        Date.now() + Math.max(1, Number(dueDaysFromNow) || 3) * 86400000
      )
        .toISOString()
        .slice(0, 10);

      const created = await setDoc(
        `restaurants/${restaurantId}/launchTasks/${taskId}`,
        {
          id: taskId,
          restaurantId,
          ownerUid: uid,
          title: String(title).trim().slice(0, 240),
          phase: ['pre_launch', 'soft_launch', 'grand_opening', 'post_launch'].includes(phase)
            ? phase
            : 'post_launch',
          category: String(category || 'Consultant Action').slice(0, 100),
          ownerName: 'Owner',
          priority: ['high', 'medium', 'low'].includes(priority) ? priority : 'medium',
          status: 'todo',
          dueDate,
          reminderAt: null,
          isDailyTask: false,
          notes: 'Converted directly from Growth Consultant recommendation.',
          sourceModule: 'growth_consultant',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'consultant.converted_to_task',
        entityType: 'launch_task',
        entityId: taskId,
        metadata: { title: created.title },
        idToken: token,
      });

      res.status(201).json(created);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to convert recommendation into task.' });
    }
  }
);

nativeModulesRouter.post(
  '/restaurants/:restaurantId/external-approvals',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const {
        actionType = 'external_channel_action',
        targetSystem = 'External Channel',
        summary,
        payloadPreview = '{}',
        requestedByModule = 'growth_consultant',
      } = req.body || {};

      if (!summary || !String(summary).trim()) {
        return res.status(400).json({ error: 'External action summary is required.' });
      }

      const id = nextNumericId();
      const nowIso = new Date().toISOString();
      const created = await setDoc(
        `restaurants/${restaurantId}/externalActionApprovals/${id}`,
        {
          id,
          restaurantId,
          ownerUid: uid,
          actionType: String(actionType).slice(0, 100),
          targetSystem: String(targetSystem).slice(0, 100),
          summary: String(summary).trim().slice(0, 500),
          payloadPreview: String(payloadPreview || '{}').slice(0, 4000),
          status: 'pending_owner_approval',
          requestedByModule: String(requestedByModule).slice(0, 80),
          approvedByEmail: null,
          decidedAt: null,
          executionNote: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'external_action.approval_requested',
        entityType: 'external_action_approval',
        entityId: id,
        metadata: { actionType: created.actionType, targetSystem: created.targetSystem },
        idToken: token,
      });

      res.status(201).json(created);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to queue external action approval.' });
    }
  }
);

nativeModulesRouter.post(
  '/restaurants/:restaurantId/external-approvals/:approvalId/decide',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const approvalId = Number(req.params.approvalId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const decision = req.body?.decision === 'approved' ? 'approved' : 'rejected';
      const executionNote = String(req.body?.executionNote || '').slice(0, 1000);
      const docPath = `restaurants/${restaurantId}/externalActionApprovals/${approvalId}`;
      const existing = await getDoc<any>(docPath, token);
      if (!existing) return res.status(404).json({ error: 'Approval request not found.' });
      if (existing.status !== 'pending_owner_approval') {
        return res.status(400).json({ error: 'External action has already been decided.' });
      }

      const nowIso = new Date().toISOString();
      const updated = await patchDoc(
        docPath,
        {
          status: decision,
          approvedByEmail: req.user?.email || null,
          decidedAt: nowIso,
          executionNote:
            executionNote ||
            (decision === 'approved'
              ? 'Explicitly approved by owner for external execution.'
              : 'Rejected by owner — external action blocked.'),
          updatedAt: nowIso,
        },
        token
      );

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: `external_action.${decision}`,
        entityType: 'external_action_approval',
        entityId: approvalId,
        metadata: { targetSystem: existing.targetSystem, decision },
        idToken: token,
      });

      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to record owner approval decision.' });
    }
  }
);

// =============================================================================
// MODULE 5: READ-ONLY POS MONITORING, SALES/PRODUCT IMPORTS & DEDUPLICATION
// =============================================================================

nativeModulesRouter.post(
  '/restaurants/:restaurantId/pos/ping',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      let [credRow, intRows] = await Promise.all([
        getDoc<any>(`restaurants/${restaurantId}/credentials/pos`, token).catch(() => null),
        queryCollection<any>(
          `restaurants/${restaurantId}`,
          'integrations',
          [
            { field: 'ownerUid', op: 'EQUAL', value: uid },
            { field: 'provider', op: 'EQUAL', value: 'pos' },
          ],
          token
        ).catch(() => []),
      ]);

      let posInt =
        intRows.find((r) => r.status === 'connected') ||
        intRows.find((r) => r.status === 'error') ||
        [...intRows].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))[0];
      if (!posInt) {
        return res.status(409).json({
          error: 'POS API is not connected yet. Configure your read-only POS API key first.',
          code: 'POS_NOT_CONFIGURED',
        });
      }

      const meta = (posInt.metadata || {}) as Record<string, any>;
      let decrypted: {
        apiKey?: string;
        baseUrl?: string;
        authType?: 'bearer' | 'api_key_header' | 'basic';
        headerName?: string;
      } | null = null;

      if (credRow) {
        try {
          decrypted = decryptCredential(credRow.encryptedPayload, credRow.iv, credRow.authTag);
        } catch {
          decrypted = null;
        }
      }

      const posProvider = String(
        meta.posProvider ||
          (String(posInt.accountIdentity || '').toLowerCase().includes('paanagam')
            ? 'paanagam_readonly'
            : 'paanagam_readonly')
      );
      const secret =
        String(decrypted?.apiKey || '').trim() ||
        (posProvider === 'paanagam_readonly' ? getPaanagamHandshakeSecret() : '');

      if (!secret) {
        return res.status(409).json({
          error: 'POS API key is missing or expired. Re-save your read-only POS API key.',
          code: 'POS_NOT_CONFIGURED',
        });
      }

      const baseUrl = String(meta.baseUrl || decrypted?.baseUrl || 'https://pos.paanagam.in').trim();
      const menuEndpoint = String(meta.menuEndpoint || '').trim();
      const isPaanagamBuiltIn =
        posProvider === 'paanagam_readonly' &&
        (!baseUrl || baseUrl.includes('pos.paanagam.in') || baseUrl.includes('/integration/localboost/v1'));

      const targetUrl = isPaanagamBuiltIn
        ? `http://127.0.0.1:${LOCAL_EXPRESS_PORT}/integration/localboost/v1/health?restaurant_id=${restaurantId}`
        : menuEndpoint
          ? new URL(menuEndpoint.startsWith('/') ? menuEndpoint : `/${menuEndpoint}`, baseUrl).toString()
          : baseUrl;

      const method = assertReadOnlyPosMethod('GET');
      const authType = (meta.authType || decrypted?.authType || 'bearer') as
        | 'bearer'
        | 'api_key_header'
        | 'basic';
      const headerName = String(meta.headerName || decrypted?.headerName || '').trim();

      const headers: Record<string, string> = {
        Accept: 'application/json',
        'User-Agent': 'PaanagamIntelligence-ReadOnly-Monitor/1.0',
      };
      if (authType === 'bearer') {
        headers[headerName || 'Authorization'] = secret.startsWith('Bearer ')
          ? secret
          : `Bearer ${secret}`;
      } else if (authType === 'basic') {
        headers[headerName || 'Authorization'] = secret.startsWith('Basic ')
          ? secret
          : `Basic ${Buffer.from(secret).toString('base64')}`;
      } else {
        headers[headerName || 'X-API-Key'] = secret;
      }

      const start = Date.now();
      let httpStatus: number | null = null;
      let ok = false;
      let errMsg: string | null = null;

      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        const probeRes = await fetch(targetUrl, {
          method,
          headers,
          signal: controller.signal,
        });
        clearTimeout(timer);
        httpStatus = probeRes.status;
        ok = probeRes.ok;
        if (!ok) {
          errMsg = `POS endpoint returned HTTP ${probeRes.status}`;
        }
      } catch (probeErr: any) {
        errMsg = probeErr?.message || 'Network timeout probing POS endpoint';
      }

      const latencyMs = Date.now() - start;
      const nowIso = new Date().toISOString();

      await patchDoc(
        `restaurants/${restaurantId}/integrations/${posInt.id}`,
        {
          status: ok ? 'connected' : 'error',
          ...(ok ? { lastSyncAt: nowIso } : {}),
          metadata: {
            ...meta,
            readOnlyMode: true,
            lastHttpStatus: httpStatus,
            lastLatencyMs: latencyMs,
            ...(ok
              ? { lastTransmissionAt: nowIso, lastErrorMessage: null }
              : { lastErrorAt: nowIso, lastErrorMessage: errMsg }),
          },
          updatedAt: nowIso,
        },
        token
      );

      const logId = nextNumericId();
      await setDoc(
        `restaurants/${restaurantId}/posSyncLogs/${logId}`,
        {
          id: logId,
          restaurantId,
          ownerUid: uid,
          provider: String(meta.posProviderLabel || meta.posProvider || 'POS API').slice(0, 80),
          mode: 'connection_probe',
          status: ok ? 'success' : 'error',
          httpStatus,
          latencyMs,
          recordsFetched: 0,
          recordsImported: 0,
          duplicatesSkipped: 0,
          errorMessage: errMsg ? errMsg.slice(0, 1000) : null,
          createdAt: nowIso,
        },
        token
      );

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: ok ? 'pos.connection_probe.ok' : 'pos.connection_probe.failed',
        entityType: 'integration',
        entityId: posInt.id,
        metadata: { httpStatus, latencyMs, readOnly: true },
        idToken: token,
      });

      res.json({ ok, httpStatus, latencyMs, checkedAt: nowIso, errorMessage: errMsg });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'POS health check failed.' });
    }
  }
);

nativeModulesRouter.post(
  '/restaurants/:restaurantId/pos/toggle-autosync',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const intRows = await queryCollection<any>(
        `restaurants/${restaurantId}`,
        'integrations',
        [
          { field: 'ownerUid', op: 'EQUAL', value: uid },
          { field: 'provider', op: 'EQUAL', value: 'pos' },
        ],
        token
      );
      if (!intRows[0]) {
        return res.status(404).json({ error: 'Connect a POS provider first.' });
      }

      const enabled = Boolean(req.body?.autoSyncEnabled);
      const prevMeta = (intRows[0].metadata || {}) as Record<string, any>;
      const nowIso = new Date().toISOString();

      const updated = await patchDoc(
        `restaurants/${restaurantId}/integrations/${intRows[0].id}`,
        {
          metadata: {
            ...prevMeta,
            readOnlyMode: true,
            autoSyncEnabled: enabled,
          },
          updatedAt: nowIso,
        },
        token
      );

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: enabled ? 'pos.autosync.enabled' : 'pos.autosync.paused',
        entityType: 'integration',
        entityId: intRows[0].id,
        idToken: token,
      });

      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update POS auto-sync setting.' });
    }
  }
);

// Read-only POS Sales Summary & Product Performance Batch Import with SHA-256 Duplicate Prevention
nativeModulesRouter.post(
  '/restaurants/:restaurantId/pos/import-readonly',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const {
        sourceProvider = 'POS Read-Only Export',
        salesSummaries = [],
        productStats = [],
      } = req.body || {};

      if (!Array.isArray(salesSummaries) && !Array.isArray(productStats)) {
        return res.status(400).json({ error: 'Provide salesSummaries or productStats arrays.' });
      }

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];

      const [existingSales, existingProducts, intRows] = await Promise.all([
        queryCollection<any>(rParent, 'posSalesSummaries', ownerFilter, token),
        queryCollection<any>(rParent, 'posProductStats', ownerFilter, token),
        queryCollection<any>(
          rParent,
          'integrations',
          [
            { field: 'ownerUid', op: 'EQUAL', value: uid },
            { field: 'provider', op: 'EQUAL', value: 'pos' },
          ],
          token
        ),
      ]);

      const seenSalesKeys = new Set(existingSales.map((s) => String(s.dedupeKey)));
      const seenProductKeys = new Set(existingProducts.map((p) => String(p.dedupeKey)));

      const nowIso = new Date().toISOString();
      let recordsFetched = 0;
      let recordsImported = 0;
      let duplicatesSkipped = 0;

      if (Array.isArray(salesSummaries)) {
        for (const raw of salesSummaries.slice(0, 90)) {
          const periodDate = String(raw?.periodDate || raw?.date || '').trim().slice(0, 40);
          if (!periodDate) continue;
          recordsFetched += 1;

          const periodType: 'daily' | 'weekly' | 'monthly' = ['daily', 'weekly', 'monthly'].includes(
            raw?.periodType
          )
            ? raw.periodType
            : 'daily';
          const grossSales = Math.max(0, Number(raw?.grossSales ?? raw?.totalSales ?? 0) || 0);
          const netSales = Math.max(0, Number(raw?.netSales ?? grossSales) || 0);
          const orderCount = Math.max(0, Math.round(Number(raw?.orderCount ?? raw?.orders ?? 0) || 0));
          const avgOrderValue =
            orderCount > 0
              ? Number((netSales / orderCount).toFixed(2))
              : Math.max(0, Number(raw?.avgOrderValue || 0));

          const dedupeKey = computeDedupeHash(
            `sales:${restaurantId}:${sourceProvider}:${periodType}:${periodDate}:${grossSales}:${orderCount}`
          );

          if (seenSalesKeys.has(dedupeKey)) {
            duplicatesSkipped += 1;
            continue;
          }
          seenSalesKeys.add(dedupeKey);

          const id = nextNumericId();
          const hourlyOrders: Record<string, number> = {};
          if (raw?.hourlyOrders && typeof raw.hourlyOrders === 'object') {
            for (const [hr, cnt] of Object.entries(raw.hourlyOrders)) {
              hourlyOrders[String(hr).slice(0, 16)] = Math.max(0, Math.round(Number(cnt) || 0));
            }
          }

          await setDoc(
            `${rParent}/posSalesSummaries/${id}`,
            {
              id,
              restaurantId,
              ownerUid: uid,
              periodDate,
              periodType,
              grossSales,
              netSales,
              taxAmount: Math.max(0, Number(raw?.taxAmount || 0)),
              discountAmount: Math.max(0, Number(raw?.discountAmount || 0)),
              orderCount,
              avgOrderValue,
              dineInOrders:
                raw?.dineInOrders !== undefined ? Math.round(Number(raw.dineInOrders) || 0) : null,
              takeawayOrders:
                raw?.takeawayOrders !== undefined
                  ? Math.round(Number(raw.takeawayOrders) || 0)
                  : null,
              uniqueCustomers:
                raw?.uniqueCustomers !== undefined
                  ? Math.round(Number(raw.uniqueCustomers) || 0)
                  : null,
              repeatCustomers:
                raw?.repeatCustomers !== undefined
                  ? Math.round(Number(raw.repeatCustomers) || 0)
                  : null,
              peakHour: raw?.peakHour ? String(raw.peakHour).slice(0, 40) : null,
              hourlyOrders,
              dedupeKey,
              sourceProvider: String(sourceProvider).slice(0, 80),
              syncedAt: nowIso,
            },
            token
          );
          recordsImported += 1;
        }
      }

      if (Array.isArray(productStats)) {
        for (const raw of productStats.slice(0, 100)) {
          const itemName = String(raw?.itemName || raw?.name || '').trim().slice(0, 160);
          const periodDate = String(raw?.periodDate || raw?.date || nowIso.slice(0, 10))
            .trim()
            .slice(0, 40);
          if (!itemName) continue;
          recordsFetched += 1;

          const externalId = String(raw?.externalId || raw?.sku || itemName.toLowerCase().replace(/\s+/g, '-')).slice(0, 120);
          const unitsSold = Math.max(0, Number(raw?.unitsSold ?? raw?.quantity ?? 0) || 0);
          const revenue = Math.max(0, Number(raw?.revenue ?? raw?.sales ?? 0) || 0);
          const avgUnitPrice =
            unitsSold > 0
              ? Number((revenue / unitsSold).toFixed(2))
              : Math.max(0, Number(raw?.avgUnitPrice || 0));

          const dedupeKey = computeDedupeHash(
            `prod:${restaurantId}:${periodDate}:${externalId}:${unitsSold}:${revenue}`
          );
          if (seenProductKeys.has(dedupeKey)) {
            duplicatesSkipped += 1;
            continue;
          }
          seenProductKeys.add(dedupeKey);

          const id = nextNumericId();
          await setDoc(
            `${rParent}/posProductStats/${id}`,
            {
              id,
              restaurantId,
              ownerUid: uid,
              externalId,
              itemName,
              category: String(raw?.category || 'POS Menu').slice(0, 100),
              unitsSold,
              revenue,
              avgUnitPrice,
              periodDate,
              dedupeKey,
              syncedAt: nowIso,
            },
            token
          );
          recordsImported += 1;
        }
      }

      const logId = nextNumericId();
      await setDoc(
        `${rParent}/posSyncLogs/${logId}`,
        {
          id: logId,
          restaurantId,
          ownerUid: uid,
          provider: String(sourceProvider).slice(0, 80),
          mode: 'read_only_import',
          status: 'success',
          httpStatus: 200,
          latencyMs: 0,
          recordsFetched,
          recordsImported,
          duplicatesSkipped,
          errorMessage: null,
          createdAt: nowIso,
        },
        token
      );

      if (intRows[0] && recordsImported > 0) {
        const prevMeta = (intRows[0].metadata || {}) as Record<string, any>;
        await patchDoc(
          `${rParent}/integrations/${intRows[0].id}`,
          {
            lastSyncAt: nowIso,
            metadata: {
              ...prevMeta,
              lastTransmissionAt: nowIso,
              duplicatesSkippedTotal:
                Number(prevMeta.duplicatesSkippedTotal || 0) + duplicatesSkipped,
            },
            updatedAt: nowIso,
          },
          token
        );
      }

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'pos.readonly_batch_imported',
        entityType: 'pos_sync_log',
        entityId: logId,
        metadata: { recordsFetched, recordsImported, duplicatesSkipped },
        idToken: token,
      });

      res.json({
        imported: true,
        recordsFetched,
        recordsImported,
        duplicatesSkipped,
        syncedAt: nowIso,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Read-only POS batch import failed.' });
    }
  }
);

nativeModulesRouter.get(
  '/restaurants/:restaurantId/pos/contracts',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });
      res.json(getPaanagamPosApiContracts());
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load POS API contracts.' });
    }
  }
);

nativeModulesRouter.post(
  '/restaurants/:restaurantId/pos/import-operational',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const {
        sourceProvider = 'Paanagam POS Operational Read-Only',
        paymentSummaries = [],
        recipesBom = [],
        purchaseLots = [],
        stockMovements = [],
        operatingExpenses = [],
      } = req.body || {};

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];

      const [
        existingPayments,
        existingRecipes,
        existingLots,
        existingMovements,
        existingExpenses,
        intRows,
      ] = await Promise.all([
        queryCollection<any>(rParent, 'posPaymentSummaries', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'posRecipesBom', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'posPurchaseLots', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'posStockMovements', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'posOperatingExpenses', ownerFilter, token).catch(() => []),
        queryCollection<any>(
          rParent,
          'integrations',
          [
            { field: 'ownerUid', op: 'EQUAL', value: uid },
            { field: 'provider', op: 'EQUAL', value: 'pos' },
          ],
          token
        ),
      ]);

      const seenPayments = new Set(existingPayments.map((r) => String(r.dedupeKey)));
      const seenRecipes = new Set(existingRecipes.map((r) => String(r.dedupeKey)));
      const seenLots = new Set(existingLots.map((r) => String(r.dedupeKey)));
      const seenMovements = new Set(existingMovements.map((r) => String(r.dedupeKey)));
      const seenExpenses = new Set(existingExpenses.map((r) => String(r.dedupeKey)));

      const nowIso = new Date().toISOString();
      let recordsFetched = 0;
      let recordsImported = 0;
      let duplicatesSkipped = 0;

      if (Array.isArray(paymentSummaries)) {
        for (const raw of paymentSummaries.slice(0, 90)) {
          const periodDate = String(raw?.periodDate || raw?.date || '').trim().slice(0, 40);
          if (!periodDate) continue;
          recordsFetched += 1;
          const cashCollected = Math.max(0, Number(raw?.cashCollected || 0));
          const upiCollected = Math.max(0, Number(raw?.upiCollected || 0));
          const cardCollected = Math.max(0, Number(raw?.cardCollected || 0));
          const refundsCash = Math.max(0, Number(raw?.refundsCash || 0));
          const refundsUpi = Math.max(0, Number(raw?.refundsUpi || 0));
          const branchName = raw?.branchName ? String(raw.branchName).trim().slice(0, 120) : null;
          const dedupeKey = computeDedupeHash(
            `pay:${restaurantId}:${periodDate}:${branchName || ''}:${cashCollected}:${upiCollected}:${cardCollected}:${refundsCash}:${refundsUpi}`
          );
          if (seenPayments.has(dedupeKey)) {
            duplicatesSkipped += 1;
            continue;
          }
          seenPayments.add(dedupeKey);
          const id = nextNumericId();
          await setDoc(
            `${rParent}/posPaymentSummaries/${id}`,
            {
              id,
              restaurantId,
              ownerUid: uid,
              periodDate,
              branchName,
              cashCollected,
              upiCollected,
              cardCollected,
              otherCollected: raw?.otherCollected !== undefined ? Math.max(0, Number(raw.otherCollected)) : null,
              refundsCash,
              refundsUpi,
              refundsCard: raw?.refundsCard !== undefined ? Math.max(0, Number(raw.refundsCard)) : null,
              cashDrawerExpected: raw?.cashDrawerExpected !== undefined && raw?.cashDrawerExpected !== null ? Number(raw.cashDrawerExpected) : null,
              cashDrawerActual: raw?.cashDrawerActual !== undefined && raw?.cashDrawerActual !== null ? Number(raw.cashDrawerActual) : null,
              upiSettlementExpected: raw?.upiSettlementExpected !== undefined && raw?.upiSettlementExpected !== null ? Number(raw.upiSettlementExpected) : null,
              upiSettlementActual: raw?.upiSettlementActual !== undefined && raw?.upiSettlementActual !== null ? Number(raw.upiSettlementActual) : null,
              dedupeKey,
              syncedAt: nowIso,
            },
            token
          );
          recordsImported += 1;
        }
      }

      if (Array.isArray(recipesBom)) {
        for (const raw of recipesBom.slice(0, 100)) {
          const itemName = String(raw?.itemName || '').trim().slice(0, 160);
          if (!itemName) continue;
          recordsFetched += 1;
          const externalRecipeId = String(raw?.externalRecipeId || itemName.toLowerCase().replace(/\s+/g, '-')).slice(0, 120);
          const yieldPct = Math.max(1, Math.min(100, Number(raw?.yieldPct ?? 100)));
          const ingredients = Array.isArray(raw?.ingredients)
            ? raw.ingredients.slice(0, 50).map((ing: any) => ({
                ingredientId: String(ing?.ingredientId || ing?.ingredientName || 'ing').slice(0, 120),
                ingredientName: String(ing?.ingredientName || ing?.ingredientId || 'Ingredient').slice(0, 160),
                subRecipeId: ing?.subRecipeId ? String(ing.subRecipeId).slice(0, 120) : null,
                qtyPerPortion: Math.max(0, Number(ing?.qtyPerPortion || 0)),
                unit: String(ing?.unit || 'kg').slice(0, 40),
                prepLossPct: Number(ing?.prepLossPct || 0),
              }))
            : [];
          const dedupeKey = computeDedupeHash(
            `bom:${restaurantId}:${externalRecipeId}:${yieldPct}:${JSON.stringify(ingredients)}`
          );
          if (seenRecipes.has(dedupeKey)) {
            duplicatesSkipped += 1;
            continue;
          }
          seenRecipes.add(dedupeKey);
          const id = nextNumericId();
          await setDoc(
            `${rParent}/posRecipesBom/${id}`,
            {
              id,
              restaurantId,
              ownerUid: uid,
              externalRecipeId,
              menuItemId: raw?.menuItemId ? Number(raw.menuItemId) : null,
              itemName,
              isSubRecipe: Boolean(raw?.isSubRecipe),
              yieldPct,
              portionYieldCount: raw?.portionYieldCount ? Math.max(1, Math.round(Number(raw.portionYieldCount))) : null,
              ingredients,
              dedupeKey,
              syncedAt: nowIso,
            },
            token
          );
          recordsImported += 1;
        }
      }

      if (Array.isArray(purchaseLots)) {
        for (const raw of purchaseLots.slice(0, 200)) {
          const lotId = String(raw?.lotId || '').trim().slice(0, 120);
          const ingredientId = String(raw?.ingredientId || '').trim().slice(0, 120);
          const ingredientName = String(raw?.ingredientName || ingredientId).trim().slice(0, 160);
          const purchasedAt = String(raw?.purchasedAt || '').trim().slice(0, 40);
          if (!lotId || !ingredientId || !purchasedAt) continue;
          recordsFetched += 1;
          const quantityPurchased = Math.max(0, Number(raw?.quantityPurchased || 0));
          const remainingQty = Math.max(0, Number(raw?.remainingQty ?? quantityPurchased));
          const unitCost = Math.max(0, Number(raw?.unitCost || 0));
          const totalCost = Math.max(0, Number(raw?.totalCost ?? Number((quantityPurchased * unitCost).toFixed(2))));
          const dedupeKey = computeDedupeHash(
            `lot:${restaurantId}:${lotId}:${ingredientId}:${purchasedAt}:${quantityPurchased}:${unitCost}`
          );
          if (seenLots.has(dedupeKey)) {
            duplicatesSkipped += 1;
            continue;
          }
          seenLots.add(dedupeKey);
          const id = nextNumericId();
          await setDoc(
            `${rParent}/posPurchaseLots/${id}`,
            {
              id,
              restaurantId,
              ownerUid: uid,
              lotId,
              ingredientId,
              ingredientName,
              branchName: raw?.branchName ? String(raw.branchName).slice(0, 120) : null,
              purchasedAt,
              quantityPurchased,
              remainingQty,
              unit: String(raw?.unit || 'kg').slice(0, 40),
              unitCost,
              totalCost,
              supplierName: raw?.supplierName ? String(raw.supplierName).slice(0, 160) : null,
              expiryDate: raw?.expiryDate ? String(raw.expiryDate).slice(0, 40) : null,
              dedupeKey,
              syncedAt: nowIso,
            },
            token
          );
          recordsImported += 1;
        }
      }

      if (Array.isArray(stockMovements)) {
        const validMovTypes = [
          'store_balance',
          'kitchen_balance',
          'transfer',
          'production_batch',
          'consumption',
          'wastage',
        ];
        for (const raw of stockMovements.slice(0, 200)) {
          const movementDate = String(raw?.movementDate || '').trim().slice(0, 40);
          const movementType = validMovTypes.includes(raw?.movementType) ? raw.movementType : null;
          const ingredientId = String(raw?.ingredientId || '').trim().slice(0, 120);
          const ingredientName = String(raw?.ingredientName || ingredientId).trim().slice(0, 160);
          if (!movementDate || !movementType || !ingredientId) continue;
          recordsFetched += 1;
          const quantity = Math.max(0, Number(raw?.quantity || 0));
          const unit = String(raw?.unit || 'kg').slice(0, 40);
          const dedupeKey = computeDedupeHash(
            `mov:${restaurantId}:${movementDate}:${movementType}:${ingredientId}:${quantity}:${raw?.fromLocation || ''}:${raw?.toLocation || ''}:${raw?.reason || ''}`
          );
          if (seenMovements.has(dedupeKey)) {
            duplicatesSkipped += 1;
            continue;
          }
          seenMovements.add(dedupeKey);
          const id = nextNumericId();
          await setDoc(
            `${rParent}/posStockMovements/${id}`,
            {
              id,
              restaurantId,
              ownerUid: uid,
              movementDate,
              branchName: raw?.branchName ? String(raw.branchName).slice(0, 120) : null,
              movementType,
              ingredientId,
              ingredientName,
              quantity,
              unit,
              fromLocation: raw?.fromLocation ? String(raw.fromLocation).slice(0, 120) : null,
              toLocation: raw?.toLocation ? String(raw.toLocation).slice(0, 120) : null,
              expiryDate: raw?.expiryDate ? String(raw.expiryDate).slice(0, 40) : null,
              reason: raw?.reason ? String(raw.reason).slice(0, 300) : null,
              dedupeKey,
              syncedAt: nowIso,
            },
            token
          );
          recordsImported += 1;
        }
      }

      if (Array.isArray(operatingExpenses)) {
        const validCats = [
          'labour',
          'rent',
          'electricity',
          'lpg_gas',
          'maintenance',
          'marketing',
          'other',
        ];
        const validRec = ['daily', 'recurring', 'monthly', 'one_time'];
        for (const raw of operatingExpenses.slice(0, 200)) {
          const expenseDate = String(raw?.expenseDate || '').trim().slice(0, 40);
          const description = String(raw?.description || '').trim().slice(0, 400);
          if (!expenseDate || !description) continue;
          recordsFetched += 1;
          const category = validCats.includes(raw?.category) ? raw.category : 'other';
          const recurrence = validRec.includes(raw?.recurrence) ? raw.recurrence : 'one_time';
          const amount = Math.max(0, Number(raw?.amount || 0));
          const dedupeKey = computeDedupeHash(
            `exp:${restaurantId}:${expenseDate}:${category}:${recurrence}:${amount}:${description}`
          );
          if (seenExpenses.has(dedupeKey)) {
            duplicatesSkipped += 1;
            continue;
          }
          seenExpenses.add(dedupeKey);
          const id = nextNumericId();
          await setDoc(
            `${rParent}/posOperatingExpenses/${id}`,
            {
              id,
              restaurantId,
              ownerUid: uid,
              expenseDate,
              branchName: raw?.branchName ? String(raw.branchName).slice(0, 120) : null,
              category,
              recurrence,
              amount,
              description,
              vendor: raw?.vendor ? String(raw.vendor).slice(0, 160) : null,
              dedupeKey,
              syncedAt: nowIso,
            },
            token
          );
          recordsImported += 1;
        }
      }

      const logId = nextNumericId();
      await setDoc(
        `${rParent}/posSyncLogs/${logId}`,
        {
          id: logId,
          restaurantId,
          ownerUid: uid,
          provider: String(sourceProvider).slice(0, 80),
          mode: 'read_only_import',
          status: 'success',
          httpStatus: 200,
          latencyMs: 0,
          recordsFetched,
          recordsImported,
          duplicatesSkipped,
          errorMessage: null,
          createdAt: nowIso,
        },
        token
      );

      if (intRows[0] && recordsImported > 0) {
        const prevMeta = (intRows[0].metadata || {}) as Record<string, any>;
        await patchDoc(
          `${rParent}/integrations/${intRows[0].id}`,
          {
            lastSyncAt: nowIso,
            metadata: {
              ...prevMeta,
              lastTransmissionAt: nowIso,
              duplicatesSkippedTotal:
                Number(prevMeta.duplicatesSkippedTotal || 0) + duplicatesSkipped,
            },
            updatedAt: nowIso,
          },
          token
        );
      }

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'pos.operational_batch_imported',
        entityType: 'pos_sync_log',
        entityId: logId,
        metadata: { recordsFetched, recordsImported, duplicatesSkipped },
        idToken: token,
      });

      res.json({
        imported: true,
        recordsFetched,
        recordsImported,
        duplicatesSkipped,
        syncedAt: nowIso,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Operational POS batch import failed.' });
    }
  }
);

nativeModulesRouter.get('/ai-provider/status', requireAuth, (_req: AuthRequest, res: Response) => {
  res.json(getActiveAiProviderSummary());
});

// =============================================================================
// FINANCIAL PERFORMANCE & UNIT ECONOMICS (READ-ONLY POS + RBAC FISCAL CLOSE)
// =============================================================================

async function loadVerifiedPosFinancialSummary(params: {
  restaurantId: number;
  restaurantName: string;
  organisationId: number;
  uid: string;
  idToken: string;
  window?: unknown;
}): Promise<PosFinancialSummaryResponse> {
  assertReadOnlyPosMethod('GET');
  const rParent = `restaurants/${params.restaurantId}`;
  const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: params.uid }];

  const [
    posSalesSummaries,
    posProductStats,
    posRecipesBom,
    posPurchaseLots,
    posOperatingExpenses,
    posPaymentSummaries,
    menuItems,
    integrations,
    auditLogs,
  ] = await Promise.all([
    queryCollection<any>(rParent, 'posSalesSummaries', ownerFilter, params.idToken).catch(() => []),
    queryCollection<any>(rParent, 'posProductStats', ownerFilter, params.idToken).catch(() => []),
    queryCollection<any>(rParent, 'posRecipesBom', ownerFilter, params.idToken).catch(() => []),
    queryCollection<any>(rParent, 'posPurchaseLots', ownerFilter, params.idToken).catch(() => []),
    queryCollection<any>(rParent, 'posOperatingExpenses', ownerFilter, params.idToken).catch(() => []),
    queryCollection<any>(rParent, 'posPaymentSummaries', ownerFilter, params.idToken).catch(() => []),
    queryCollection<any>(rParent, 'menuItems', ownerFilter, params.idToken).catch(() => []),
    queryCollection<any>(
      rParent,
      'integrations',
      [
        { field: 'ownerUid', op: 'EQUAL' as const, value: params.uid },
        { field: 'provider', op: 'EQUAL' as const, value: 'pos' },
      ],
      params.idToken
    ).catch(() => []),
    queryCollection<any>(
      `organisations/${params.organisationId}`,
      'auditLogs',
      [{ field: 'restaurantId', op: 'EQUAL' as const, value: params.restaurantId }],
      params.idToken
    ).catch(() => []),
  ]);

  return computeFinancialUnitEconomicsSummary({
    restaurantId: params.restaurantId,
    restaurantName: params.restaurantName,
    window: normalizeFinancialWindow(params.window),
    posIntegration: integrations[0] || null,
    posSalesSummaries,
    posProductStats,
    posRecipesBom,
    posPurchaseLots,
    posOperatingExpenses,
    posPaymentSummaries,
    menuItems,
    auditLogs,
    avgPrepMinutes: null,
  });
}

nativeModulesRouter.get(
  '/restaurants/:restaurantId/pos/summary',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      if (!Number.isInteger(restaurantId) || restaurantId <= 0) {
        return res.status(400).json({ error: 'Invalid restaurantId.' });
      }
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const summary = await loadVerifiedPosFinancialSummary({
        restaurantId,
        restaurantName: String(restaurant.name || 'Paanagam'),
        organisationId: req.organisationId!,
        uid,
        idToken: token,
        window: req.query.window,
      });

      res.json(summary);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to compute read-only POS financial summary.' });
    }
  }
);

nativeModulesRouter.get(
  '/restaurants/:restaurantId/pos/recipes-bom/analysis',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      assertReadOnlyPosMethod('GET');
      const restaurantId = Number(req.params.restaurantId);
      if (!Number.isInteger(restaurantId) || restaurantId <= 0) {
        return res.status(400).json({ error: 'Invalid restaurantId.' });
      }
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const itemNameParam = String(req.query.itemName || '').trim();
      const recipeCodeParam = String(req.query.recipeCode || '').trim();
      const windowKey = normalizeFinancialWindow(req.query.window);

      const summary = await loadVerifiedPosFinancialSummary({
        restaurantId,
        restaurantName: String(restaurant.name || 'Paanagam'),
        organisationId: req.organisationId!,
        uid,
        idToken: token,
        window: windowKey,
      });

      const normQueryName = itemNameParam.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const normQueryCode = recipeCodeParam.toLowerCase().trim();

      const matchedRow =
        summary.menuEngineering.rows.find((row) => {
          const rName = row.itemName.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
          const rCode = row.recipeCode.toLowerCase().trim();
          if (normQueryCode && rCode === normQueryCode) return true;
          if (normQueryName && rName === normQueryName) return true;
          return false;
        }) ||
        summary.menuEngineering.rows.find((row) => {
          const rName = row.itemName.toLowerCase();
          return normQueryName ? rName.includes(normQueryName) : false;
        }) ||
        null;

      if (!matchedRow) {
        return res.status(404).json({
          error: 'No matching menu item or BOM recipe record found in POS telemetry.',
        });
      }

      const unitMargin =
        matchedRow.sellingPrice !== null && matchedRow.ingredientCost !== null
          ? Math.round((matchedRow.sellingPrice - matchedRow.ingredientCost) * 100) / 100
          : null;

      res.json({
        restaurantId,
        window: summary.window,
        windowLabel: summary.windowLabel,
        fetchedAt: new Date().toISOString(),
        item: {
          ...matchedRow,
          unitMargin,
          targetFoodCostPct: 30.0,
        },
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load BOM recipe cost breakdown.' });
    }
  }
);

nativeModulesRouter.post(
  '/restaurants/:restaurantId/intelligence/cost-optimization-plan',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      if (!Number.isInteger(restaurantId) || restaurantId <= 0) {
        return res.status(400).json({ error: 'Invalid restaurantId.' });
      }
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const windowKey = normalizeFinancialWindow(req.body?.window);
      const summary = await loadVerifiedPosFinancialSummary({
        restaurantId,
        restaurantName: String(restaurant.name || 'Paanagam'),
        organisationId: req.organisationId!,
        uid,
        idToken: token,
        window: windowKey,
      });

      const verifiedFactPayload = {
        restaurantName: summary.restaurantName,
        window: summary.windowLabel,
        dateRange: summary.dateRange,
        kpis: summary.kpis,
        channelAttribution: summary.channelAttribution,
        marginWaterfall: summary.marginWaterfall,
        topMenuItems: summary.menuEngineering.rows.slice(0, 12).map((r) => ({
          itemName: r.itemName,
          category: r.category,
          classification: r.classification,
          unitsSold: r.unitsSold,
          sellingPrice: r.sellingPrice,
          ingredientCost: r.ingredientCost,
          foodCostPct: r.foodCostPct,
          grossRevenue: r.grossRevenue,
          marginContribution: r.marginContribution,
        })),
        dataSourcesStatus: summary.dataSourcesStatus,
      };

      const aiResult = await generateStructuredOutput<{
        executiveSummary: string;
        dataCompletenessNote: string;
        priorityActions: Array<{
          title: string;
          category: 'COGS & Recipes' | 'Pricing & Menu Mix' | 'Channel & Aggregator' | 'Labour & OpEx' | 'Data Hygiene';
          priority: 'P1' | 'P2' | 'P3';
          estimatedImpact: string;
          groundedEvidence: string;
          actionSteps: string[];
        }>;
      }>({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        moduleId: 'financial_intelligence',
        taskType: 'financial_intelligence',
        agentName: 'Paanagam Intelligence Cost Optimization Specialist',
        systemPrompt: [
          'You are a senior South Indian restaurant financial controller and menu engineering advisor for Paanagam.',
          'CRITICAL ZERO-FABRICATION RULE: Base every recommendation STRICTLY on the verified JSON metrics provided.',
          'NEVER invent sales figures, food cost percentages, vendor prices, or EBITDA amounts when fields are null or unverified.',
          'If POS sales, FIFO BOM recipes, purchase lots, or operating expenses are missing, explicitly prioritize data-sync steps before projecting Rupee savings.',
          'Return valid JSON matching: { "executiveSummary": string, "dataCompletenessNote": string, "priorityActions": [{ "title": string, "category": "COGS & Recipes"|"Pricing & Menu Mix"|"Channel & Aggregator"|"Labour & OpEx"|"Data Hygiene", "priority": "P1"|"P2"|"P3", "estimatedImpact": string, "groundedEvidence": string, "actionSteps": string[] }] }.',
        ].join(' '),
        userPrompt: `Analyze this verified read-only POS & Unit Economics snapshot and produce a practical Cost Optimization Plan (3 to 5 prioritized actions) in INR (₹):\n\n${JSON.stringify(
          verifiedFactPayload,
          null,
          2
        )}`,
        temperature: 0.2,
        maxTokens: 1400,
        validate: (parsed: any) => {
          const validCats = new Set([
            'COGS & Recipes',
            'Pricing & Menu Mix',
            'Channel & Aggregator',
            'Labour & OpEx',
            'Data Hygiene',
          ]);
          const validPri = new Set(['P1', 'P2', 'P3']);
          const actions = Array.isArray(parsed?.priorityActions)
            ? parsed.priorityActions.slice(0, 6).map((a: any) => ({
                title: String(a?.title || 'Action Item').slice(0, 140),
                category: (validCats.has(String(a?.category))
                  ? String(a.category)
                  : 'COGS & Recipes') as
                  | 'COGS & Recipes'
                  | 'Pricing & Menu Mix'
                  | 'Channel & Aggregator'
                  | 'Labour & OpEx'
                  | 'Data Hygiene',
                priority: (validPri.has(String(a?.priority)) ? String(a.priority) : 'P2') as
                  | 'P1'
                  | 'P2'
                  | 'P3',
                estimatedImpact: String(a?.estimatedImpact || 'Depends on verified POS baseline').slice(0, 160),
                groundedEvidence: String(a?.groundedEvidence || 'Grounded in current POS summary').slice(0, 240),
                actionSteps: Array.isArray(a?.actionSteps)
                  ? a.actionSteps.slice(0, 4).map((s: any) => String(s).slice(0, 200))
                  : [],
              }))
            : [];
          return {
            executiveSummary: String(
              parsed?.executiveSummary ||
                'Cost optimization review completed against verified POS and FIFO unit economics.'
            ).slice(0, 600),
            dataCompletenessNote: String(
              parsed?.dataCompletenessNote ||
                (summary.marginWaterfall.ebitda.missingSources.length > 0
                  ? `Unverified inputs: ${summary.marginWaterfall.ebitda.missingSources.join(', ')}.`
                  : 'All core revenue, FIFO COGS, and staff OpEx inputs are verified.')
            ).slice(0, 320),
            priorityActions: actions,
          };
        },
      });

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'financial.cost_optimization_plan_generated',
        entityType: 'financial_plan',
        entityId: `${restaurantId}-${windowKey}`,
        metadata: {
          window: windowKey,
          provider: aiResult.provider,
          model: aiResult.model,
          actionsCount: aiResult.response.priorityActions.length,
        },
        idToken: token,
      });

      res.json({
        generatedAt: new Date().toISOString(),
        window: summary.window,
        windowLabel: summary.windowLabel,
        provider: aiResult.provider,
        model: aiResult.model,
        plan: aiResult.response,
      });
    } catch (error: any) {
      return handleAiRouteError(res, error, 'Failed to generate Cost Optimization Plan.');
    }
  }
);

nativeModulesRouter.post(
  '/restaurants/:restaurantId/intelligence/close-fiscal-period',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      if (!Number.isInteger(restaurantId) || restaurantId <= 0) {
        return res.status(400).json({ error: 'Invalid restaurantId.' });
      }
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const windowKey = normalizeFinancialWindow(req.body?.window);
      const customPeriodLabel = String(req.body?.fiscalPeriodLabel || '').trim().slice(0, 80);
      const notes = String(req.body?.notes || '').trim().slice(0, 500);

      const summary = await loadVerifiedPosFinancialSummary({
        restaurantId,
        restaurantName: String(restaurant.name || 'Paanagam'),
        organisationId: req.organisationId!,
        uid,
        idToken: token,
        window: windowKey,
      });

      const periodLabel = customPeriodLabel || summary.fiscalPeriodLabel;
      const closeRecordId = nextNumericId();
      const closedAt = new Date().toISOString();

      await writeOrgAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        action: 'financial.fiscal_period_closed',
        entityType: 'fiscal_period_close',
        entityId: closeRecordId,
        metadata: {
          fiscalPeriodLabel: periodLabel,
          window: windowKey,
          dateRange: summary.dateRange,
          grossSales: summary.kpis.totalGrossSales.value,
          netSales: summary.kpis.totalGrossSales.netSales,
          foodCostPct: summary.kpis.foodBeverageCost.pct,
          ebitdaAmount: summary.marginWaterfall.ebitda.amount,
          ebitdaPct: summary.marginWaterfall.ebitda.marginPct,
          orderCount: summary.kpis.avgTicketSize.orderCount,
          notes,
          readOnlyPosVerified: true,
        },
        idToken: token,
      });

      res.json({
        closed: true,
        closeRecordId,
        fiscalPeriodLabel: periodLabel,
        window: windowKey,
        closedAt,
        closedByRole: req.memberRole || 'unknown',
        snapshot: {
          grossSales: summary.kpis.totalGrossSales.value,
          netSales: summary.kpis.totalGrossSales.netSales,
          foodCostPct: summary.kpis.foodBeverageCost.pct,
          ebitdaAmount: summary.marginWaterfall.ebitda.amount,
          orderCount: summary.kpis.avgTicketSize.orderCount,
        },
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to close fiscal period.' });
    }
  }
);

