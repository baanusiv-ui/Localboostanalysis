/**
 * Paanagam Intelligence — Digital Growth Intelligence API Routes
 *
 * Mounted at `/api/v1/pbos` with strict authentication, verified RBAC (`seo_geo:read` /
 * `seo_geo:manage`), organisation scoping, and fail-closed outlet isolation.
 */

import { Router, type Response } from 'express';
import { requireAuth, verifyRestaurantTenant, type AuthRequest } from '../middleware/auth.ts';
import { aiRateLimiter, handleAiRouteError } from '../middleware/ai-error.ts';
import { PbosPersistenceError, resolvePbosPersistenceAdapter } from '../services/pbos-firestore-store.ts';
import { requirePbosPermission } from './pbos.ts';
import { readTenantSearchConsole } from '../services/search-console-connector.ts';
import { readTenantGrowthGa4 } from '../services/growth-ga4-evidence.ts';
import {
  acknowledgeGrowthAlert,
  buildDigitalGrowthWorkspace,
  decideGrowthContentQueueItem,
  generateGrowthAiContent,
  generateGrowthCsvReport,
  getOrCreateGrowthConfig,
  runLiveTechnicalWebsiteAudit,
  updateGrowthConfig,
  updateRecommendationStatus,
  type GrowthContentQueueItem,
  type GrowthDateRangePreset,
  type GrowthRecommendationRecord,
} from '../services/digital-growth-engine.ts';

export const digitalGrowthRouter = Router();
digitalGrowthRouter.use(requireAuth);

function resolveErrorStatus(err: unknown, fallback = 400): number {
  if (err instanceof PbosPersistenceError) return err.statusCode;
  const anyErr = err as { statusCode?: unknown };
  if (typeof anyErr?.statusCode === 'number' && anyErr.statusCode >= 400) {
    return anyErr.statusCode;
  }
  return fallback;
}

async function verifiedGrowthRestaurant(req: AuthRequest, requested: unknown) {
  const restaurantId = Number(requested ?? 1);
  if (!req.organisationId || !req.idToken || !Number.isInteger(restaurantId) || restaurantId <= 0) {
    throw new PbosPersistenceError('GROWTH_SCOPE_DENIED', 'Verified restaurant scope required.', 403);
  }
  const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId, req.idToken);
  if (!restaurant || typeof restaurant.ownerUid !== 'string' || !restaurant.ownerUid ||
      (req.ownerUid && restaurant.ownerUid !== req.ownerUid)) {
    throw new PbosPersistenceError('GROWTH_SCOPE_DENIED', 'Verified restaurant scope required.', 403);
  }
  return { restaurantId, ownerUid: restaurant.ownerUid };
}

digitalGrowthRouter.get(
  '/growth/workspace',
  requirePbosPermission('seo_geo:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const rangeRaw = String(req.query.range || 'weekly').toLowerCase();
      const range: GrowthDateRangePreset = ['daily', 'weekly', 'monthly', 'custom'].includes(rangeRaw)
        ? (rangeRaw as GrowthDateRangePreset)
        : 'weekly';

      const scope = await verifiedGrowthRestaurant(req, req.query.restaurantId);
      const workspace = await buildDigitalGrowthWorkspace({
        outletId: req.outletId!,
        ...scope,
        loadSearchConsole: (property, startDate, endDate) => readTenantSearchConsole({ restaurantId: scope.restaurantId, idToken: req.idToken!, property, startDate, endDate }),
        loadGa4: (startDate, endDate) => readTenantGrowthGa4({ restaurantId: scope.restaurantId, ownerUid: scope.ownerUid, idToken: req.idToken!, startDate, endDate }),
        organisationId: req.organisationId!,
        dateFilter: {
          range,
          startDate: req.query.startDate ? String(req.query.startDate) : undefined,
          endDate: req.query.endDate ? String(req.query.endDate) : undefined,
        },
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });

      res.json(workspace);
    } catch (err: any) {
      res.status(resolveErrorStatus(err, 500)).json({
        error: err?.message || 'Failed to build Digital Growth Intelligence workspace.',
      });
    }
  }
);

digitalGrowthRouter.get(
  '/growth/export',
  requirePbosPermission('seo_geo:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const rangeRaw = String(req.query.range || 'weekly').toLowerCase();
      const range: GrowthDateRangePreset = ['daily', 'weekly', 'monthly', 'custom'].includes(rangeRaw)
        ? (rangeRaw as GrowthDateRangePreset)
        : 'weekly';
      const format = String(req.query.format || 'csv').toLowerCase();
      const scope = await verifiedGrowthRestaurant(req, req.query.restaurantId);

      const workspace = await buildDigitalGrowthWorkspace({
        outletId: req.outletId!,
        ...scope,
        loadSearchConsole: (property, startDate, endDate) => readTenantSearchConsole({ restaurantId: scope.restaurantId, idToken: req.idToken!, property, startDate, endDate }),
        loadGa4: (startDate, endDate) => readTenantGrowthGa4({ restaurantId: scope.restaurantId, ownerUid: scope.ownerUid, idToken: req.idToken!, startDate, endDate }),
        organisationId: req.organisationId!,
        dateFilter: {
          range,
          startDate: req.query.startDate ? String(req.query.startDate) : undefined,
          endDate: req.query.endDate ? String(req.query.endDate) : undefined,
        },
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });

      if (format === 'json') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="paanagam-growth-report-${range}.json"`
        );
        return res.json(workspace);
      }

      const csv = generateGrowthCsvReport(workspace);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="paanagam-growth-report-${range}.csv"`
      );
      return res.send(csv);
    } catch (err: any) {
      res.status(resolveErrorStatus(err, 500)).json({
        error: err?.message || 'Failed to export Digital Growth report.',
      });
    }
  }
);

digitalGrowthRouter.post(
  '/growth/audit',
  requirePbosPermission('seo_geo:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const targetUrl =
        typeof req.body?.targetUrl === 'string' && req.body.targetUrl.trim()
          ? req.body.targetUrl.trim()
          : undefined;
      const report = await runLiveTechnicalWebsiteAudit({
        outletId: req.outletId!,
        targetUrl,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.json({ ok: true, report });
    } catch (err: any) {
      res.status(resolveErrorStatus(err, 400)).json({
        error: err?.message || 'Live technical website audit failed.',
      });
    }
  }
);

digitalGrowthRouter.get(
  '/growth/config',
  requirePbosPermission('seo_geo:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const config = await getOrCreateGrowthConfig({ outletId: req.outletId!, idToken: req.idToken });
      res.json({ config });
    } catch {
      res.status(503).json({ error: 'Growth settings are unavailable.' });
    }
  }
);

digitalGrowthRouter.patch(
  '/growth/config',
  requirePbosPermission('seo_geo:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const updated = await updateGrowthConfig({
        outletId: req.outletId!,
        patch: Object.fromEntries(
          ['publicWebsiteUrl', 'searchConsoleSiteUrl', 'bingSiteUrl', 'autoAuditFrequency', 'alertThresholds']
            .filter(key => Object.prototype.hasOwnProperty.call(req.body || {}, key))
            .map(key => [key, req.body[key]])
        ),
        actorUid: req.user!.uid,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.json({ ok: true, config: updated });
    } catch (err: any) {
      res.status(resolveErrorStatus(err, 400)).json({
        error: err?.message || 'Failed to update Digital Growth configuration.',
      });
    }
  }
);

digitalGrowthRouter.post(
  '/growth/ai-content/generate',
  requirePbosPermission('seo_geo:manage'),
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const allowedKinds: GrowthContentQueueItem['kind'][] = [
        'social_post',
        'voice_qa',
        'geo_faq',
        'reply_draft',
        'retention_offer_draft',
      ];
      const allowedChannels: GrowthContentQueueItem['channel'][] = [
        'instagram',
        'facebook',
        'google_business',
        'whatsapp',
        'website_faq',
      ];
      const allowedLanguages: GrowthContentQueueItem['language'][] = [
        'ta',
        'en',
        'tanglish',
        'bilingual',
      ];

      if (req.body?.kind != null && !allowedKinds.includes(req.body.kind)) return res.status(400).json({ error: 'Unsupported content kind.' });
      if (req.body?.channel != null && !allowedChannels.includes(req.body.channel)) return res.status(400).json({ error: 'Unsupported publishing channel.' });
      const kind = allowedKinds.includes(req.body?.kind) ? req.body.kind : 'social_post';
      const channel = allowedChannels.includes(req.body?.channel) ? req.body.channel : 'instagram';
      const language = allowedLanguages.includes(req.body?.language)
        ? req.body.language
        : 'bilingual';
      const topic = String(req.body?.topic || '').trim().slice(0, 240);
      if (!topic) {
        return res.status(400).json({ error: 'Topic is required to generate content.' });
      }
      const restaurantId = Number(req.body?.restaurantId || 1);

      const item = await generateGrowthAiContent({
        outletId: req.outletId!,
        restaurantId: Number.isInteger(restaurantId) && restaurantId > 0 ? restaurantId : 1,
        ownerUid: req.user?.uid,
        kind,
        channel,
        language,
        topic,
        actorUid: req.user!.uid,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });

      res.status(201).json({ ok: true, item });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to generate AI growth content.');
    }
  }
);

digitalGrowthRouter.post(
  '/growth/ai-content/:itemId/decide',
  requirePbosPermission('seo_geo:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
      if (!decision) {
        return res.status(400).json({ error: "Decision must be 'approve' or 'reject'." });
      }
      const updated = await decideGrowthContentQueueItem({
        outletId: req.outletId!,
        itemId: String(req.params.itemId || '').trim(),
        decision,
        actorUid: req.user!.uid,
        rejectionReason: req.body?.rejectionReason,
        scheduledForIst: req.body?.scheduledForIst,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.json({ ok: true, item: updated });
    } catch (err: any) {
      res.status(resolveErrorStatus(err, 400)).json({
        error: err?.message || 'Failed to record approval decision.',
      });
    }
  }
);

digitalGrowthRouter.patch(
  '/growth/alerts/:alertId',
  requirePbosPermission('seo_geo:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const scope = await verifiedGrowthRestaurant(req, req.body?.restaurantId);
      if (typeof req.body?.expectedEvidenceKey !== 'string' || !/^[a-f0-9]{64}$/.test(req.body.expectedEvidenceKey)) {
        return res.status(400).json({ error: 'Current alert evidence is required.' });
      }
      const rawRange = String(req.body?.range || 'weekly');
      const range = (['daily','weekly','monthly','custom'].includes(rawRange) ? rawRange : 'weekly') as GrowthDateRangePreset;
      const alert = await acknowledgeGrowthAlert({
        ...scope, organisationId: req.organisationId!, outletId: req.outletId!,
        loadSearchConsole: (property, startDate, endDate) => readTenantSearchConsole({ restaurantId: scope.restaurantId, idToken: req.idToken!, property, startDate, endDate }),
        loadGa4: (startDate, endDate) => readTenantGrowthGa4({ restaurantId: scope.restaurantId, ownerUid: scope.ownerUid, idToken: req.idToken!, startDate, endDate }),
        actorUid: req.user!.uid, alertId: String(req.params.alertId), expectedEvidenceKey: req.body.expectedEvidenceKey, idToken: req.idToken,
        dateFilter: { range, startDate: req.body?.startDate, endDate: req.body?.endDate },
      });
      if (!alert) return res.status(404).json({ error: 'Current growth alert not found or not acknowledgeable.' });
      res.json({ alert });
    } catch (err) {
      res.status(resolveErrorStatus(err, 503)).json({ error: 'Unable to acknowledge growth alert.' });
    }
  }
);

digitalGrowthRouter.patch(
  '/growth/recommendations/:recommendationId',
  requirePbosPermission('seo_geo:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const allowed: GrowthRecommendationRecord['status'][] = [
        'open',
        'in_progress',
        'applied',
        'dismissed',
      ];
      const status = req.body?.status;
      if (!allowed.includes(status)) {
        return res.status(400).json({
          error: "Status must be 'open', 'in_progress', 'applied', or 'dismissed'.",
        });
      }
      const updated = await updateRecommendationStatus({
        outletId: req.outletId!,
        recommendationId: String(req.params.recommendationId || '').trim(),
        status,
        adapter: resolvePbosPersistenceAdapter(req.idToken),
        idToken: req.idToken,
      });
      res.json({ ok: true, recommendation: updated });
    } catch (err: any) {
      res.status(resolveErrorStatus(err, 400)).json({
        error: err?.message || 'Failed to update recommendation status.',
      });
    }
  }
);
