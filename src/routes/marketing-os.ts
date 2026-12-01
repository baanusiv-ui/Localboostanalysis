/**
 * Paanagam Intelligence — AI Marketing Operating System (Marketing OS) Routes
 *
 * - `marketingOsProtectedRouter` (mounted at `/api/v1/pbos`):
 *     Authenticated PBOS staff endpoints enforcing `requireAuth`, strict RBAC
 *     (`marketing:read`, `marketing:manage`, `website:manage`, `automations:manage`),
 *     organisation scope, and fail-closed outlet isolation.
 *     Cashiers, kitchen staff, and customers are strictly denied (403).
 *
 * - `marketingOsCallbackRouter` (mounted at `/api/v1/marketing-os`):
 *     Authenticated inbound Make.com callbacks (`verifyInboundMakeCallbackAuth`)
 *     enforcing strict workflow scope isolation (never overwrites POS/SOP/Website).
 */

import { Router, type NextFunction, type Request, type Response } from 'express';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { aiRateLimiter, handleAiRouteError } from '../middleware/ai-error.ts';
import {
  DEFAULT_PBOS_OUTLET_ID,
  hasPbosPermission,
  isInternalStaffRole,
  verifyOrganisationScope,
  verifyOutletAccess,
  type PbosPermission,
} from '../lib/pbos-rbac.ts';
import { PbosPersistenceError, resolvePbosPersistenceAdapter } from '../services/pbos-firestore-store.ts';
import { updateBrandKnowledgeProfile } from '../services/brand-knowledge-engine.ts';
import {
  ALL_20_MARKETING_SKILL_IDS,
  executeMarketingSkill,
  processWhatsappOrderIntelligence,
  routeNaturalLanguageIntentToSkill,
  runOrchestratedWorkflow,
  updateSkillPromptVersion,
  type MarketingSkillId,
  type OrchestratorWorkflowKey,
} from '../services/marketing-skill-engine.ts';
import {
  cancelOutboxJob,
  createMarketingContentDraft,
  decideMarketingContentApproval,
  dispatchOutboxJobToMake,
  enqueueOutboxPublishJob,
  getMarketingOsWorkspace,
  publishApprovedWebsiteContentToFirebase,
  reconcileOutboxDeliveryStatus,
  recordMakeOutboxCallback,
  updateMarketingContentItem,
  updateOutletWorkflowSchedule,
} from '../services/marketing-os-service.ts';
import { verifyInboundMakeCallbackAuth } from '../services/make-automation-engine.ts';

function resolveStatus(err: unknown, fallback = 400): number {
  if (err instanceof PbosPersistenceError) return err.statusCode;
  const anyErr = err as { statusCode?: unknown };
  if (typeof anyErr?.statusCode === 'number' && anyErr.statusCode >= 400) return anyErr.statusCode;
  return fallback;
}

function requireMarketingPermission(...permissions: PbosPermission[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const role = req.memberRole || 'customer';
    if (!isInternalStaffRole(role)) {
      return res.status(403).json({
        error: 'Forbidden: Customers cannot access Marketing OS.',
      });
    }
    const allowed = permissions.some((p) => hasPbosPermission(role, p));
    if (!allowed) {
      return res.status(403).json({
        error: `Forbidden: Role '${role}' lacks Marketing OS permission (${permissions.join(' or ')}).`,
      });
    }

    if (req.organisationId !== undefined) {
      const orgCheck = verifyOrganisationScope({
        requestedOrganisationId:
          (req.headers['x-organisation-id'] as string | undefined) ||
          (req.query?.organisationId as string | undefined) ||
          req.body?.organisationId,
        verifiedOrganisationId: req.organisationId,
      });
      if (!orgCheck.allowed) {
        return res.status(403).json({ error: orgCheck.reason });
      }
    }

    const requestedOutletId = String(
      req.headers['x-pbos-outlet-id'] ||
        req.headers['x-outlet-id'] ||
        req.query?.outletId ||
        req.body?.outletId ||
        DEFAULT_PBOS_OUTLET_ID
    );
    const outletCheck = verifyOutletAccess({
      role,
      requestedOutletId,
      assignedOutletIds: req.assignedOutletIds,
      authorizedOutletIds: req.authorizedOutletIds,
    });
    if (!outletCheck.allowed) {
      return res.status(403).json({ error: outletCheck.reason });
    }
    req.outletId = outletCheck.outletId;
    next();
  };
}

function resolveAppBaseUrl(req: Request): string | undefined {
  const host = req.get('host');
  if (!host) return undefined;
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  return `${proto}://${host}`;
}

export const marketingOsProtectedRouter = Router();
marketingOsProtectedRouter.use(requireAuth);

marketingOsProtectedRouter.get(
  '/marketing-os/workspace',
  requireMarketingPermission('marketing:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const workspace = await getMarketingOsWorkspace({
        outletId: req.outletId!,
        appBaseUrl: resolveAppBaseUrl(req),
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.json(workspace);
    } catch (err: any) {
      res.status(resolveStatus(err, 500)).json({
        error: err?.message || 'Failed to load Marketing OS workspace.',
      });
    }
  }
);

marketingOsProtectedRouter.patch(
  '/marketing-os/brand',
  requireMarketingPermission('marketing:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const profile = await updateBrandKnowledgeProfile({
        outletId: req.outletId!,
        actorUid: req.user!.uid,
        patch: req.body || {},
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.json({ ok: true, profile });
    } catch (err: any) {
      res.status(resolveStatus(err, 400)).json({
        error: err?.message || 'Failed to update Brand Knowledge profile.',
      });
    }
  }
);

marketingOsProtectedRouter.post(
  '/marketing-os/skills/route',
  requireMarketingPermission('marketing:read'),
  async (req: AuthRequest, res: Response) => {
    const query = String(req.body?.query || '').trim();
    if (!query) {
      return res.status(400).json({ error: 'Query text is required to auto-route intent.' });
    }
    const match = routeNaturalLanguageIntentToSkill(query);
    res.json({ ok: true, ...match });
  }
);

marketingOsProtectedRouter.post(
  '/marketing-os/skills/execute',
  requireMarketingPermission('marketing:manage'),
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const skillId = String(req.body?.skillId || '').trim() as MarketingSkillId;
      if (!ALL_20_MARKETING_SKILL_IDS.includes(skillId)) {
        return res.status(400).json({ error: `Invalid skillId '${skillId}'.` });
      }
      const result = await executeMarketingSkill({
        outletId: req.outletId!,
        skillId,
        inputs: (req.body?.inputs && typeof req.body.inputs === 'object' ? req.body.inputs : {}) as Record<string, any>,
        actorUid: req.user!.uid,
        actorRole: req.memberRole,
        bypassCache: Boolean(req.body?.bypassCache),
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      const statusCode =
        result.status === 'blocked_prompt_injection' || result.status === 'blocked_permission'
          ? 403
          : result.status === 'quota_exceeded'
            ? 429
            : result.status === 'validation_failed'
              ? 400
              : 200;
      res.status(statusCode).json({ ok: result.status === 'succeeded', result });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Skill execution failed.');
    }
  }
);

marketingOsProtectedRouter.patch(
  '/marketing-os/skills/:skillId',
  requireMarketingPermission('marketing:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const role = req.memberRole || 'customer';
      if (!['owner', 'administrator', 'manager'].includes(role)) {
        return res.status(403).json({
          error: 'Only owner, administrator, or manager can modify AI Skill prompt instructions.',
        });
      }
      const skillId = String(req.params.skillId || '') as MarketingSkillId;
      const updated = await updateSkillPromptVersion({
        outletId: req.outletId!,
        skillId,
        systemInstructions: String(req.body?.systemInstructions || ''),
        enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
        changeNote: req.body?.changeNote ? String(req.body.changeNote) : undefined,
        actorUid: req.user!.uid,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.json({ ok: true, ...updated });
    } catch (err: any) {
      res.status(resolveStatus(err, 400)).json({ error: err?.message || 'Failed to update skill version.' });
    }
  }
);

marketingOsProtectedRouter.post(
  '/marketing-os/orchestrate',
  requireMarketingPermission('marketing:manage'),
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const workflowKey = String(req.body?.workflowKey || '').trim() as OrchestratorWorkflowKey;
      const trace = await runOrchestratedWorkflow({
        outletId: req.outletId!,
        workflowKey,
        inputs: (req.body?.inputs && typeof req.body.inputs === 'object' ? req.body.inputs : {}) as Record<string, any>,
        actorUid: req.user!.uid,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.json({ ok: trace.status === 'completed', trace });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Multi-skill orchestration failed.');
    }
  }
);

marketingOsProtectedRouter.post(
  '/marketing-os/content',
  requireMarketingPermission('marketing:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const item = await createMarketingContentDraft({
        outletId: req.outletId!,
        title: String(req.body?.title || ''),
        contentType: req.body?.contentType || 'social_post',
        language: req.body?.language || 'bilingual',
        targetPlatforms: Array.isArray(req.body?.targetPlatforms) ? req.body.targetPlatforms : ['facebook', 'instagram'],
        primaryHook: req.body?.primaryHook,
        alternativeHooks: req.body?.alternativeHooks,
        caption: String(req.body?.caption || ''),
        tamilCaption: req.body?.tamilCaption,
        englishCaption: req.body?.englishCaption,
        cta: req.body?.cta,
        hashtags: req.body?.hashtags,
        creativePrompt: req.body?.creativePrompt,
        referencedSkus: req.body?.referencedSkus,
        audienceSegment: req.body?.audienceSegment,
        scheduledForIst: req.body?.scheduledForIst || null,
        sourceSkillId: req.body?.sourceSkillId || 'manual',
        actorUid: req.user!.uid,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.status(201).json({ ok: true, item });
    } catch (err: any) {
      res.status(resolveStatus(err, 400)).json({ error: err?.message || 'Failed to create content draft.' });
    }
  }
);

marketingOsProtectedRouter.patch(
  '/marketing-os/content/:contentId',
  requireMarketingPermission('marketing:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const result = await updateMarketingContentItem({
        outletId: req.outletId!,
        contentId: String(req.params.contentId),
        patch: req.body || {},
        actorUid: req.user!.uid,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(resolveStatus(err, 400)).json({ error: err?.message || 'Failed to update content item.' });
    }
  }
);

marketingOsProtectedRouter.post(
  '/marketing-os/content/:contentId/decision',
  requireMarketingPermission('marketing:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const decision = req.body?.decision;
      if (!['approve', 'reject', 'cancel'].includes(decision)) {
        return res.status(400).json({ error: "Decision must be 'approve', 'reject', or 'cancel'." });
      }
      const item = await decideMarketingContentApproval({
        outletId: req.outletId!,
        contentId: String(req.params.contentId),
        decision,
        reason: req.body?.reason ? String(req.body.reason) : undefined,
        scheduledForIst: req.body?.scheduledForIst,
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || 'staff@paanagam.local',
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.json({ ok: true, item });
    } catch (err: any) {
      res.status(resolveStatus(err, 400)).json({ error: err?.message || 'Approval decision failed.' });
    }
  }
);

marketingOsProtectedRouter.post(
  '/marketing-os/content/:contentId/queue',
  requireMarketingPermission('marketing:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const queued = await enqueueOutboxPublishJob({
        outletId: req.outletId!,
        contentId: String(req.params.contentId),
        scenarioKey: req.body?.scenarioKey ? String(req.body.scenarioKey) : undefined,
        dryRun: Boolean(req.body?.dryRun),
        actorUid: req.user!.uid,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.status(queued.duplicate ? 200 : 201).json({ ok: true, ...queued });
    } catch (err: any) {
      res.status(resolveStatus(err, 400)).json({ error: err?.message || 'Failed to queue outbox job.' });
    }
  }
);

marketingOsProtectedRouter.post(
  '/marketing-os/content/:contentId/publish-website',
  requireMarketingPermission('website:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const result = await publishApprovedWebsiteContentToFirebase({
        outletId: req.outletId!,
        contentId: String(req.params.contentId),
        actorUid: req.user!.uid,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.json(result);
    } catch (err: any) {
      res.status(resolveStatus(err, 400)).json({ error: err?.message || 'Failed to sync approved website content.' });
    }
  }
);

marketingOsProtectedRouter.post(
  '/marketing-os/outbox/:jobId/dispatch',
  requireMarketingPermission('marketing:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const job = await dispatchOutboxJobToMake({
        outletId: req.outletId!,
        jobId: String(req.params.jobId),
        actorUid: req.user!.uid,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.json({ ok: true, job });
    } catch (err: any) {
      res.status(resolveStatus(err, 400)).json({ error: err?.message || 'Failed to dispatch outbox job.' });
    }
  }
);

marketingOsProtectedRouter.post(
  '/marketing-os/outbox/:jobId/reconcile',
  requireMarketingPermission('marketing:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const result = await reconcileOutboxDeliveryStatus({
        outletId: req.outletId!,
        jobId: String(req.params.jobId),
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(resolveStatus(err, 400)).json({ error: err?.message || 'Reconciliation failed.' });
    }
  }
);

marketingOsProtectedRouter.post(
  '/marketing-os/outbox/:jobId/cancel',
  requireMarketingPermission('marketing:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const job = await cancelOutboxJob({
        outletId: req.outletId!,
        jobId: String(req.params.jobId),
        actorUid: req.user!.uid,
        reason: req.body?.reason ? String(req.body.reason) : undefined,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.json({ ok: true, job });
    } catch (err: any) {
      res.status(resolveStatus(err, 400)).json({ error: err?.message || 'Failed to cancel job.' });
    }
  }
);

marketingOsProtectedRouter.post(
  '/marketing-os/whatsapp-order-extract',
  requireMarketingPermission('whatsapp:manage', 'marketing:manage'),
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const result = await processWhatsappOrderIntelligence({
        outletId: req.outletId!,
        customerName: String(req.body?.customerName || 'WhatsApp Guest'),
        customerPhone: String(req.body?.customerPhone || ''),
        messageText: String(req.body?.messageText || ''),
        idempotencyKey: req.body?.idempotencyKey ? String(req.body.idempotencyKey) : undefined,
        actorUid: req.user!.uid,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.status(result.ok ? 201 : 422).json(result);
    } catch (err: any) {
      return handleAiRouteError(res, err, 'WhatsApp order extraction failed.');
    }
  }
);

marketingOsProtectedRouter.patch(
  '/marketing-os/schedule',
  requireMarketingPermission('marketing:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const slots = Array.isArray(req.body?.slots) ? req.body.slots : [];
      const schedule = await updateOutletWorkflowSchedule({
        outletId: req.outletId!,
        slots,
        actorUid: req.user!.uid,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.json({ ok: true, schedule });
    } catch (err: any) {
      res.status(resolveStatus(err, 400)).json({ error: err?.message || 'Failed to update schedule.' });
    }
  }
);

// ============================================================================
// AUTHENTICATED MAKE.COM CALLBACK ROUTER (STRICT AUTHORITY BOUNDARY)
// ============================================================================

export const marketingOsCallbackRouter = Router();

marketingOsCallbackRouter.post('/callbacks/make', async (req: Request, res: Response) => {
  try {
    const outletId = String(req.body?.outletId || req.headers['x-outlet-id'] || DEFAULT_PBOS_OUTLET_ID);
    const targetDomain = String(req.body?.targetDomain || req.body?.collection || '').toLowerCase();
    if (
      targetDomain &&
      ['pos', 'pos_bills', 'pos_menu', 'website_menu', 'sop', 'finance', 'pbosbills', 'pbossops', 'pbosaccounts'].includes(
        targetDomain
      )
    ) {
      return res.status(403).json({
        error: 'Forbidden: Make.com callbacks cannot modify authoritative POS, Website menu, Finance, or SOP collections.',
      });
    }

    const rawBody = JSON.stringify(req.body || {});
    const authCheck = await verifyInboundMakeCallbackAuth({
      outletId,
      headers: req.headers,
      rawBody,
    });
    if (!authCheck.authorized) {
      return res.status(401).json({ error: authCheck.reason || 'Unauthorized Make callback.' });
    }

    const jobId = String(req.body?.jobId || '').trim();
    if (!jobId) {
      return res.status(400).json({ error: 'jobId is required.' });
    }
    const status = ['succeeded', 'dry_run_passed', 'failed'].includes(req.body?.status)
      ? req.body.status
      : 'succeeded';

    const updatedJob = await recordMakeOutboxCallback({
      outletId,
      jobId,
      status,
      postIds: req.body?.postIds,
      errorMessage: req.body?.errorMessage,
    });
    res.json({ ok: true, job: updatedJob });
  } catch (err: any) {
    res.status(resolveStatus(err, 400)).json({
      error: err?.message || 'Failed to process Make callback.',
    });
  }
});
