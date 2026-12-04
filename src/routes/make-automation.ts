/**
 * Paanagam Intelligence — Make.com Automation & Callback Routes
 *
 * - `makeProtectedRouter` (mounted at `/api/v1/pbos`):
 *     Authenticated PBOS staff endpoints (`requireAuth`, verified RBAC, org scope, outlet isolation).
 * - `makeCallbackRouter` (mounted at `/api/v1/make`):
 *     Authenticated inbound webhook callbacks from Make.com verified with timing-safe
 *     callback secret / HMAC-SHA256 signature and strict workflow scope isolation
 *     (never permits Make to mutate POS, Website, or SOP data).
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
import {
  dispatchApprovedContentToMake,
  generateSocialPostWriterPackage,
  getImportableMakeBlueprints,
  getMakeAutomationWorkspace,
  handleMakeAnalyticsCallback,
  handleMakeExecutionCallback,
  retryMakeJob,
  runDaily6AmIstContentCheck,
  sendSocialContentToMake,
  testMakeConnection,
  updateMakeAutomationConfig,
  verifyInboundMakeCallbackAuth,
  type MakePublishPlatform,
  type SocialContentReadyPlatform,
} from '../services/make-automation-engine.ts';

function resolveErrorStatus(err: unknown, fallback = 400): number {
  if (err instanceof PbosPersistenceError) return err.statusCode;
  const anyErr = err as { statusCode?: unknown };
  if (typeof anyErr?.statusCode === 'number' && anyErr.statusCode >= 400) {
    return anyErr.statusCode;
  }
  return fallback;
}

function requireAnyPbosPermission(...permissions: PbosPermission[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const role = req.memberRole || 'customer';
    if (!isInternalStaffRole(role)) {
      return res.status(403).json({
        error: 'Forbidden: Customers cannot access Make Automation workflows.',
      });
    }
    const allowedPerm = permissions.some((p) => hasPbosPermission(role, p));
    if (!allowedPerm) {
      return res.status(403).json({
        error: `Access denied: role '${role}' lacks required permissions (${permissions.join(' or ')}).`,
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

function resolveRequestAppBaseUrl(req: Request): string | undefined {
  const host = req.get('host');
  if (!host) return undefined;
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  return `${proto}://${host}`;
}

export const makeProtectedRouter = Router();
makeProtectedRouter.use(requireAuth);

makeProtectedRouter.get(
  '/make/workspace',
  requireAnyPbosPermission('automations:read', 'seo_geo:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.query.restaurantId || 1);
      const workspace = await getMakeAutomationWorkspace({
        outletId: req.outletId!,
        restaurantId: Number.isInteger(restaurantId) && restaurantId > 0 ? restaurantId : 1,
        ownerUid: req.user?.uid,
        appBaseUrl: resolveRequestAppBaseUrl(req),
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.json(workspace);
    } catch (err: any) {
      res.status(resolveErrorStatus(err, 500)).json({
        error: err?.message || 'Failed to load Make Automation workspace.',
      });
    }
  }
);

makeProtectedRouter.patch(
  '/make/config',
  requireAnyPbosPermission('automations:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const result = await updateMakeAutomationConfig({
        outletId: req.outletId!,
        actorUid: req.user!.uid,
        patch: req.body || {},
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(resolveErrorStatus(err, 400)).json({
        error: err?.message || 'Failed to save Make Automation configuration.',
      });
    }
  }
);

makeProtectedRouter.post(
  '/make/test-connection',
  requireAnyPbosPermission('automations:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const result = await testMakeConnection({
        outletId: req.outletId!,
        actorUid: req.user!.uid,
        webhookUrlOverride:
          typeof req.body?.webhookUrl === 'string' ? req.body.webhookUrl : undefined,
        dryRun: true, // Strictly enforce dry-run for connection checks
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.status(result.ok ? 200 : 400).json({
        ...result,
        ...(result.ok ? {} : { error: result.message }),
      });
    } catch (err: any) {
      res.status(resolveErrorStatus(err, 400)).json({
        error: err?.message || 'Make connection test failed.',
      });
    }
  }
);

makeProtectedRouter.post(
  '/make/post-writer/generate',
  requireAnyPbosPermission('seo_geo:manage', 'automations:manage'),
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const topic = String(req.body?.topic || '').trim().slice(0, 260);
      if (!topic) {
        return res.status(400).json({ error: 'Topic is required for Social Media Post Writer.' });
      }
      const allowedChannels = ['instagram', 'facebook', 'google_business', 'whatsapp', 'website_faq', 'make_router'] as const;
      const allowedLanguages = ['ta', 'en', 'tanglish', 'bilingual'] as const;
      const allowedKinds = ['social_post', 'voice_qa', 'geo_faq', 'reply_draft', 'make_scheduled_post', 'retention_offer_draft'] as const;

      const channel = allowedChannels.includes(req.body?.channel)
        ? req.body.channel
        : 'make_router';
      const language = allowedLanguages.includes(req.body?.language)
        ? req.body.language
        : 'bilingual';
      const kind = allowedKinds.includes(req.body?.kind)
        ? req.body.kind
        : 'make_scheduled_post';
      const restaurantId = Number(req.body?.restaurantId || 1);

      const targetPlatforms: MakePublishPlatform[] = Array.isArray(req.body?.targetPlatforms)
        ? req.body.targetPlatforms.filter((p: string) =>
            ['facebook', 'instagram', 'google_business'].includes(p)
          )
        : ['facebook', 'instagram', 'google_business'];

      const result = await generateSocialPostWriterPackage({
        outletId: req.outletId!,
        restaurantId: Number.isInteger(restaurantId) && restaurantId > 0 ? restaurantId : 1,
        ownerUid: req.user?.uid,
        channel,
        language,
        kind,
        topic,
        scheduledForIst: req.body?.scheduledForIst ?? null,
        targetPlatforms,
        actorUid: req.user!.uid,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });

      res.status(201).json({ ok: true, ...result });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Social Media Post Writer failed.');
    }
  }
);

makeProtectedRouter.post(
  '/make/daily-generate',
  requireAnyPbosPermission('seo_geo:manage', 'automations:manage'),
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.body?.restaurantId || 1);
      const result = await runDaily6AmIstContentCheck({
        outletId: req.outletId!,
        restaurantId: Number.isInteger(restaurantId) && restaurantId > 0 ? restaurantId : 1,
        ownerUid: req.user?.uid,
        actorUid: req.user!.uid,
        forceManual: req.body?.forceManual !== false,
        languageOverride: req.body?.language,
        topicOverride: req.body?.topic ? String(req.body.topic).slice(0, 260) : undefined,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.status(result.executed ? 201 : 200).json({ ok: true, ...result });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Daily 6:00 AM IST batch generation failed.');
    }
  }
);

makeProtectedRouter.post(
  '/make/dispatch',
  requireAnyPbosPermission('seo_geo:manage', 'automations:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const itemId = String(req.body?.itemId || '').trim();
      if (!itemId) {
        return res.status(400).json({ error: 'itemId is required to dispatch to Make.' });
      }
      const targetPlatforms: MakePublishPlatform[] | undefined = Array.isArray(
        req.body?.targetPlatforms
      )
        ? req.body.targetPlatforms.filter((p: string) =>
            ['facebook', 'instagram', 'google_business'].includes(p)
          )
        : undefined;

      const result = await dispatchApprovedContentToMake({
        outletId: req.outletId!,
        itemId,
        targetPlatforms,
        scheduledForIst: req.body?.scheduledForIst ?? null,
        dryRun: req.body?.dryRun !== false ? true : false,
        actorUid: req.user!.uid,
        callbackBaseUrl: resolveRequestAppBaseUrl(req),
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });

      res.status(result.ok ? 200 : 502).json(result);
    } catch (err: any) {
      res.status(resolveErrorStatus(err, 400)).json({
        error: err?.message || 'Failed to dispatch approved content to Make.',
      });
    }
  }
);

makeProtectedRouter.post(
  '/make/send-social-content',
  requireAnyPbosPermission('seo_geo:manage', 'automations:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const result = await sendSocialContentToMake({
        outletId: req.outletId!,
        campaignId: req.body?.campaignId ?? null,
        platform: String(req.body?.platform || 'Instagram') as SocialContentReadyPlatform,
        pageName: String(req.body?.pageName || req.body?.page_name || 'Paanagam Café'),
        postType: String(req.body?.postType || req.body?.post_type || 'Post'),
        caption: String(req.body?.caption || ''),
        mediaUrl: req.body?.mediaUrl ?? req.body?.media_url ?? null,
        scheduledAt: req.body?.scheduledAt ?? req.body?.scheduled_at ?? null,
        actorUid: req.user!.uid,
        forceRetry: req.body?.forceRetry === true,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });

      res.status(result.ok ? 200 : 502).json({
        ...result,
        ...(result.ok ? {} : { error: result.message }),
      });
    } catch (err: any) {
      res.status(resolveErrorStatus(err, 400)).json({
        error: err?.message || 'Failed to send social content to Make.',
      });
    }
  }
);

makeProtectedRouter.post(
  '/make/jobs/:jobId/retry',
  requireAnyPbosPermission('automations:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const jobId = String(req.params.jobId || '').trim();
      const result = await retryMakeJob({
        outletId: req.outletId!,
        jobId,
        actorUid: req.user!.uid,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.status(result.ok ? 200 : 502).json(result);
    } catch (err: any) {
      res.status(resolveErrorStatus(err, 400)).json({
        error: err?.message || 'Failed to retry Make job.',
      });
    }
  }
);

makeProtectedRouter.get(
  '/make/blueprints',
  requireAnyPbosPermission('automations:read', 'seo_geo:read'),
  (req: AuthRequest, res: Response) => {
    const bundle = getImportableMakeBlueprints({
      appBaseUrl: resolveRequestAppBaseUrl(req),
      outletId: req.outletId!,
    });
    res.json({ ok: true, outletId: req.outletId!, ...bundle });
  }
);

makeProtectedRouter.post(
  '/make/analytics/record',
  requireAnyPbosPermission('seo_geo:manage', 'automations:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const result = await handleMakeAnalyticsCallback({
        outletId: req.outletId!,
        payload: req.body || {},
        adapter: resolvePbosPersistenceAdapter(req.idToken),
      });
      res.status(201).json(result);
    } catch (err: any) {
      res.status(resolveErrorStatus(err, 400)).json({
        error: err?.message || 'Failed to record post analytics.',
      });
    }
  }
);

// =========================================================================
// Inbound Make.com Callback Router (HMAC / Shared Secret Authenticated)
// =========================================================================

export const makeCallbackRouter = Router();

makeCallbackRouter.post('/callbacks/execution', async (req: Request, res: Response) => {
  try {
    const outletId = String(req.body?.outletId || req.query?.outletId || DEFAULT_PBOS_OUTLET_ID);
    const rawBodyBuf = (req as any).rawBody as Buffer | undefined;
    const rawBody = rawBodyBuf ? rawBodyBuf.toString('utf8') : JSON.stringify(req.body || {});
    const adapter = resolvePbosPersistenceAdapter();

    const authCheck = await verifyInboundMakeCallbackAuth({
      outletId,
      headers: req.headers,
      rawBody,
      adapter,
    });
    if (!authCheck.authorized) {
      return res.status(401).json({ ok: false, error: authCheck.reason || 'Unauthorized Make callback.' });
    }

    const result = await handleMakeExecutionCallback({
      outletId,
      payload: req.body || {},
      adapter,
    });
    res.json(result);
  } catch (err: any) {
    res.status(resolveErrorStatus(err, 400)).json({
      ok: false,
      error: err?.message || 'Make execution callback rejected.',
    });
  }
});

makeCallbackRouter.post('/callbacks/analytics', async (req: Request, res: Response) => {
  try {
    const outletId = String(req.body?.outletId || req.query?.outletId || DEFAULT_PBOS_OUTLET_ID);
    const rawBodyBuf = (req as any).rawBody as Buffer | undefined;
    const rawBody = rawBodyBuf ? rawBodyBuf.toString('utf8') : JSON.stringify(req.body || {});
    const adapter = resolvePbosPersistenceAdapter();

    const authCheck = await verifyInboundMakeCallbackAuth({
      outletId,
      headers: req.headers,
      rawBody,
      adapter,
    });
    if (!authCheck.authorized) {
      return res.status(401).json({ ok: false, error: authCheck.reason || 'Unauthorized Make callback.' });
    }

    const result = await handleMakeAnalyticsCallback({
      outletId,
      payload: req.body || {},
      adapter,
    });
    res.json(result);
  } catch (err: any) {
    res.status(resolveErrorStatus(err, 400)).json({
      ok: false,
      error: err?.message || 'Make analytics callback rejected.',
    });
  }
});
