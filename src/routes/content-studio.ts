import { Router, type Response } from 'express';
import { getDoc, queryCollection } from '../db/firestore-rest.ts';
import {
  requireAuth,
  requireRole,
  verifyRestaurantTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  aiRateLimiter,
  aiAdminHealthRateLimiter,
  handleAiRouteError,
} from '../middleware/ai-error.ts';
import {
  getAiAdminState,
  getRestaurantAiConfig,
  updateRestaurantAiConfig,
  resetRestaurantAiConfig,
  healthCheck,
  discoverOpenRouterModels,
  runAdminTestTextGeneration,
  runAdminTestImageGeneration,
  runAdminTestGeminiFallback,
  OPENROUTER_SUNBURST_MODEL_ID,
  type AiProviderName,
  type AiFallbackProviderName,
  type ImageProviderName,
  type ImageFallbackProviderName,
  type SunburstAspectRatio,
  type SunburstOutputFormat,
  type SunburstQuality,
  type AiTaskType,
} from '../services/ai-provider.ts';
import {
  discoverAIRouterModelsDetailed,
  getAIRouterBaseUrl,
} from '../services/airouter-provider.ts';
import {
  validateContentCompliance,
  type ComplianceValidationReport,
} from '../services/compliance-validator-agent.ts';
import { auditLoggingService } from '../services/audit-logging-service.ts';
import {
  assembleContentStudioWorkspace,
  runContentStudioReviewFeedbackAnalysis,
  runPainPointIntelligence,
  enrichMenuIntelligenceWithAi,
  generateDailyRandomCampaign,
  runCampaignStrategyAgent,
  runStudioSocialCaptionAgent,
  runStudioImageGeneration,
  refreshStudioPoyoAssetStatus,
  runStudioVideoGeneration,
  updateDailyCampaignDraft,
  transitionStudioCampaignWorkflow,
  recordCampaignPerformanceMetrics,
  runPerformanceOptimisationAgent,
  readStudioDoc,
  writeStudioDoc,
} from '../services/content-studio-intelligence.ts';
import {
  generatePoyoCampaignImage,
  getPoyoProviderStatus,
  type PoyoModelFamily,
  type PoyoSelectionMode,
} from '../services/poyo-image-provider.ts';
import {
  assembleRtcfWorkspace,
  editRtcfDraft,
  getRtcfSettings,
  regenerateRtcfCaption,
  regenerateRtcfImage,
  runRtcfGoogleSeoDailyWorkflow,
  runRtcfMetaContentEngine,
  transitionRtcfDraftDecision,
  updateRtcfSettings,
  verifyRtcfModels,
  type MetaContentCategory,
  type RtcfChannelGroup,
  type RtcfHistoryRecord,
} from '../services/rtcf-content-engine.ts';
import type {
  Restaurant,
  MenuItem,
  ReviewItem,
  CustomerFeedbackRecord,
  DailyCampaignRecommendationRecord,
  CustomerPainPointRecord,
  Integration,
  KeywordItem,
} from '../lib/api.ts';

export const contentStudioRouter = Router();

// ============================================================================
// Central AI Provider Administration Endpoints (Owner / Manager RBAC)
// ============================================================================

contentStudioRouter.get(
  '/restaurants/:restaurantId/ai-admin',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rawState = await getAiAdminState({ restaurantId, ownerUid: uid, idToken: token });
      const byProvider: Record<string, { calls: number; tokens: number; errors: number; avgLatencyMs: number }> = {
        airouter: { calls: 0, tokens: 0, errors: 0, avgLatencyMs: 0 },
        openrouter: { calls: 0, tokens: 0, errors: 0, avgLatencyMs: 0 },
        gemini: { calls: 0, tokens: 0, errors: 0, avgLatencyMs: 0 },
        openai: { calls: 0, tokens: 0, errors: 0, avgLatencyMs: 0 },
      };
      for (const r of rawState.telemetry.recentRuns) {
        const rawProv = String(r.provider || 'airouter').toLowerCase();
        const p = rawProv.includes('airouter')
          ? 'airouter'
          : rawProv.includes('openrouter')
            ? 'openrouter'
            : rawProv.includes('openai')
              ? 'openai'
              : 'gemini';
        byProvider[p].calls += 1;
        byProvider[p].tokens += Number(r.tokensUsed || 0);
        if (r.status === 'error') byProvider[p].errors += 1;
        byProvider[p].avgLatencyMs += Number(r.durationMs || 0);
      }
      for (const p of ['airouter', 'openrouter', 'gemini', 'openai']) {
        if (byProvider[p].calls > 0) {
          byProvider[p].avgLatencyMs = Math.round(byProvider[p].avgLatencyMs / byProvider[p].calls);
        }
      }

      const byModule: Record<string, { calls: number; tokens: number; fallbacks: number }> = {};
      for (const m of rawState.telemetry.moduleUsage) {
        byModule[m.moduleId] = {
          calls: m.runs,
          tokens: m.tokens,
          fallbacks: rawState.telemetry.recentRuns.filter(
            (r: any) => String(r.moduleId || r.agentName) === m.moduleId && Boolean(r.fallbackUsed)
          ).length,
        };
      }

      const poyoStatus = getPoyoProviderStatus();

      res.json({
        config: rawState.config,
        freeModelStatus: rawState.freeModelStatus,
        environmentProfile: rawState.environmentProfile,
        imageProvider: {
          provider: poyoStatus.provider,
          configured: poyoStatus.configured,
          independentOfTextAi: true,
          nanoBananaModelId: poyoStatus.models.nano_banana.modelId,
          fluxModelId: poyoStatus.models.flux.modelId,
          defaultImageProvider: rawState.config.defaultImageProvider,
          sunburstModelId: rawState.config.defaultImageModel || OPENROUTER_SUNBURST_MODEL_ID,
          sunburstDisplayName: 'GPT Image 2.6 Sunburst',
          sunburstConfigured: rawState.credentials.openrouter.status === 'configured',
          sunburstEndpoint: `${rawState.environmentProfile.openrouterBaseUrl}/images`,
        },
        providers: {
          airouter: {
            configured: rawState.credentials.airouter.status === 'configured',
            keyStatus: rawState.credentials.airouter.keyStatus,
            defaultModel: rawState.credentials.airouter.model,
            keyEnvVar: 'AIROUTER_API_KEY',
            maskedKey: rawState.credentials.airouter.maskedKey,
            keySource: rawState.credentials.airouter.status === 'missing' ? 'none' : 'env',
            baseUrl: rawState.credentials.airouter.baseUrl || getAIRouterBaseUrl(),
            modelsCount: rawState.credentials.airouter.modelsCount,
            error: rawState.credentials.airouter.error || null,
          },
          openrouter: {
            configured: rawState.credentials.openrouter.status === 'configured',
            defaultModel: rawState.credentials.openrouter.model,
            imageModel: rawState.credentials.openrouter.imageModel || OPENROUTER_SUNBURST_MODEL_ID,
            isFreeModel: rawState.credentials.openrouter.isFreeModel,
            keyEnvVar: 'OPENROUTER_API_KEY',
            maskedKey: rawState.credentials.openrouter.maskedKey,
            keySource: rawState.credentials.openrouter.keySource,
            baseUrl: rawState.environmentProfile.openrouterBaseUrl,
            siteUrl: rawState.environmentProfile.openrouterSiteUrl,
            appName: rawState.environmentProfile.openrouterAppName,
          },
          gemini: {
            configured: rawState.credentials.gemini.status === 'configured',
            defaultModel: rawState.credentials.gemini.model,
            imageModel: rawState.credentials.gemini.imageModel,
            keyEnvVar: 'GEMINI_API_KEY',
            maskedKey: rawState.credentials.gemini.maskedKey,
            keySource: rawState.credentials.gemini.status === 'configured' ? 'env' : 'none',
          },
          openai: {
            configured: rawState.credentials.openai.status === 'configured',
            defaultModel: rawState.credentials.openai.model,
            keyEnvVar: 'OPENAI_API_KEY',
            maskedKey: rawState.credentials.openai.maskedKey,
            keySource: rawState.credentials.openai.status === 'configured' ? 'env' : 'none',
          },
        },
        health: null,
        telemetry: {
          totalCalls: rawState.telemetry.totalRuns,
          requestCount: rawState.telemetry.requestCount,
          successCalls: rawState.telemetry.successCount,
          failedCalls: rawState.telemetry.errorCount,
          fallbackCalls: rawState.telemetry.fallbackCount,
          imageGenerationCount: rawState.telemetry.imageGenerationCount,
          avgLatencyMs: rawState.telemetry.avgDurationMs,
          totalTokens: rawState.telemetry.totalTokens,
          estimatedTotalCostUsd: rawState.telemetry.totalEstimatedCostUsd,
          lastSuccessfulRequest: rawState.telemetry.lastSuccessfulRequest,
          lastError: rawState.telemetry.lastError,
          errorHistory: rawState.telemetry.errorHistory,
          fallbackHistory: rawState.telemetry.fallbackHistory,
          byProvider,
          byModule,
          recentRuns: rawState.telemetry.recentRuns,
        },
        taskCatalog: rawState.taskCatalog.map((t) => ({
          code: t.code,
          taskType: t.taskId,
          label: t.label,
          description: t.description,
          recommendedOpenRouterModel: t.defaultModel,
        })),
        availableAIRouterModels: rawState.availableAIRouterModels,
        airouterMeta: rawState.airouterMeta,
        availableOpenRouterModels: rawState.availableOpenRouterModels.map((m) => ({
          id: m.id,
          label: m.label,
          tier: m.tier,
          isFree: m.isFree,
          modality: m.modality,
        })),
        discoveredModels: rawState.discoveredModels,
        catalogueMeta: rawState.catalogueMeta,
        prompts: rawState.prompts.map((p) => ({
          promptId: p.promptId,
          moduleId: p.moduleId,
          agentName: p.agentName,
          version: p.version,
          outputSchemaSummary: p.outputSchemaSummary,
        })),
        rtcfConfig: await getRtcfSettings({
          restaurantId,
          ownerUid: uid,
          idToken: token,
        }),
      });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to load Central AI Provider state.');
    }
  }
);

contentStudioRouter.put(
  '/restaurants/:restaurantId/ai-admin/config',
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
        primaryProvider,
        alternateProvider,
        airouterModel,
        openrouterModel,
        geminiModel,
        openaiModel,
        fallbackEnabled,
        approvePaidFallback,
        defaultImageProvider,
        defaultImageModel,
        imageFallbackEnabled,
        imageFallbackProvider,
        taskRouting,
        approveProductionOverwrite,
        approvePaidModel,
      } = req.body || {};

      const normPrimary = primaryProvider === 'google' ? 'gemini' : primaryProvider;
      const normAlt = alternateProvider === 'google' ? 'gemini' : alternateProvider;
      const normImgFallback = imageFallbackProvider === 'google' ? 'gemini' : imageFallbackProvider;

      const updated = await updateRestaurantAiConfig({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        primaryProvider:
          normPrimary === 'airouter' ||
          normPrimary === 'openrouter' ||
          normPrimary === 'openai' ||
          normPrimary === 'gemini'
            ? (normPrimary as AiProviderName)
            : undefined,
        alternateProvider:
          normAlt === 'airouter' ||
          normAlt === 'openrouter' ||
          normAlt === 'openai' ||
          normAlt === 'gemini' ||
          normAlt === 'none'
            ? (normAlt as AiFallbackProviderName)
            : undefined,
        airouterModel: typeof airouterModel === 'string' ? airouterModel : undefined,
        openrouterModel: typeof openrouterModel === 'string' ? openrouterModel : undefined,
        geminiModel: typeof geminiModel === 'string' ? geminiModel : undefined,
        openaiModel: typeof openaiModel === 'string' ? openaiModel : undefined,
        fallbackEnabled: typeof fallbackEnabled === 'boolean' ? fallbackEnabled : undefined,
        approvePaidFallback:
          typeof approvePaidFallback === 'boolean' ? approvePaidFallback : undefined,
        defaultImageProvider:
          defaultImageProvider === 'openrouter' ||
          defaultImageProvider === 'poyo' ||
          defaultImageProvider === 'gemini'
            ? (defaultImageProvider as ImageProviderName)
            : undefined,
        defaultImageModel: typeof defaultImageModel === 'string' ? defaultImageModel : undefined,
        imageFallbackEnabled:
          typeof imageFallbackEnabled === 'boolean' ? imageFallbackEnabled : undefined,
        imageFallbackProvider:
          normImgFallback === 'openrouter' ||
          normImgFallback === 'poyo' ||
          normImgFallback === 'gemini' ||
          normImgFallback === 'none'
            ? (normImgFallback as ImageFallbackProviderName)
            : undefined,
        taskRouting:
          taskRouting && typeof taskRouting === 'object'
            ? (taskRouting as Partial<Record<AiTaskType, string>>)
            : undefined,
        approveProductionOverwrite: Boolean(approveProductionOverwrite),
        approvePaidModel: Boolean(approvePaidModel),
      });

      res.json({ config: updated });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to update AI provider configuration.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/ai-admin/reset',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const reset = await resetRestaurantAiConfig({
        restaurantId,
        ownerUid: uid,
        idToken: token,
      });

      res.json({ config: reset });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to reset AI provider configuration.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/ai-admin/health-check',
  requireAuth,
  requireRole(['owner', 'manager']),
  aiAdminHealthRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const targetProvider =
        req.body?.provider === 'airouter' ||
        req.body?.provider === 'openrouter' ||
        req.body?.provider === 'gemini' ||
        req.body?.provider === 'openai'
          ? (req.body.provider as AiProviderName)
          : undefined;
      const modelOverride = typeof req.body?.model === 'string' ? req.body.model.trim() : undefined;
      const hc = await healthCheck(targetProvider, restaurantId, uid, token, modelOverride);
      const adminState = await getAiAdminState({ restaurantId, ownerUid: uid, idToken: token });

      const normalizedProviders = Object.fromEntries(
        Object.entries(hc.results).map(([provKey, item]) => [
          provKey,
          {
            provider: item.provider,
            configured: item.keyStatus === 'configured',
            keyStatus: item.keyStatus,
            maskedKey: item.maskedKey || undefined,
            model: item.model,
            isFreeModel: item.isFreeModel,
            status:
              item.status === 'healthy'
                ? 'healthy'
                : item.status === 'unconfigured'
                  ? 'unconfigured'
                  : item.errorCode === 'RATE_LIMIT' || item.errorCode === 'QUOTA_EXCEEDED'
                    ? 'degraded'
                    : 'unavailable',
            errorCode: item.errorCode,
            latencyMs: item.latencyMs,
            checkedAt: item.checkedAt,
            message: item.message || item.error || 'Checked.',
          },
        ])
      );

      res.json({
        checkedAt: hc.checkedAt,
        primaryProvider: adminState.config.primaryProvider,
        alternateProvider: adminState.config.alternateProvider,
        fallbackEnabled: adminState.config.fallbackEnabled,
        freeModelStatus: hc.freeModelStatus,
        providers: normalizedProviders,
      });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to execute AI provider health check.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/ai-admin/models/refresh',
  requireAuth,
  requireRole(['owner', 'manager']),
  aiAdminHealthRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const [catalogue, airouterCatalogue] = await Promise.all([
        discoverOpenRouterModels(true),
        discoverAIRouterModelsDetailed(undefined, true),
      ]);
      res.json({
        success: true,
        source: catalogue.source,
        fetchedAt: catalogue.fetchedAt,
        totalDiscovered: catalogue.models.length,
        error: catalogue.error || null,
        models: catalogue.models,
        airouter: {
          ok: airouterCatalogue.ok,
          keyStatus: airouterCatalogue.keyStatus,
          baseUrl: airouterCatalogue.baseUrl,
          fetchedAt: airouterCatalogue.fetchedAt,
          totalDiscovered: airouterCatalogue.models.length,
          error: airouterCatalogue.error,
          models: airouterCatalogue.models,
        },
      });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to refresh AI model catalogue.');
    }
  }
);

contentStudioRouter.get(
  '/restaurants/:restaurantId/ai-admin/airouter/models',
  requireAuth,
  requireRole(['owner', 'manager']),
  aiAdminHealthRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const discovery = await discoverAIRouterModelsDetailed(undefined, forceRefresh);
      res.json(discovery);
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to retrieve AIRouter models.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/ai-admin/test-text',
  requireAuth,
  requireRole(['owner', 'manager']),
  aiAdminHealthRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const result = await runAdminTestTextGeneration({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        modelOverride: typeof req.body?.model === 'string' ? req.body.model.trim() : undefined,
      });
      res.json({
        ...result,
        success: result.ok,
        output: result.preview,
        latencyMs: result.durationMs,
      });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Text generation diagnostic test failed.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/ai-admin/test-image',
  requireAuth,
  requireRole(['owner', 'manager']),
  aiAdminHealthRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const result = await runAdminTestImageGeneration({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        provider: req.body?.provider === 'gemini' ? 'gemini' : 'openrouter',
        quality: req.body?.quality as SunburstQuality | undefined,
        aspectRatio: req.body?.aspectRatio as SunburstAspectRatio | undefined,
        outputFormat: req.body?.outputFormat as SunburstOutputFormat | undefined,
      });
      res.json(result);
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Image generation diagnostic test failed.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/ai-admin/test-fallback',
  requireAuth,
  requireRole(['owner', 'manager']),
  aiAdminHealthRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const result = await runAdminTestGeminiFallback({
        restaurantId,
        ownerUid: uid,
        idToken: token,
      });
      res.json(result);
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Gemini fallback diagnostic test failed.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/ai-admin/test-poyo',
  requireAuth,
  requireRole(['owner', 'manager']),
  aiAdminHealthRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const start = Date.now();
      const poyoOut = await generatePoyoCampaignImage({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        prompt:
          'Editorial photograph of freshly brewed South Indian filter coffee in a brass davara tumbler, morning sunlight, zero text',
        aspectRatio: '1:1',
        selectionMode: 'automatic',
        pollTimeoutMs: 20_000,
      });
      res.json({
        ok: poyoOut.status === 'completed' || poyoOut.status === 'processing',
        provider: 'poyo',
        model: poyoOut.modelId,
        modelDisplayName: poyoOut.modelDisplayName,
        taskId: poyoOut.poyoTaskId,
        status: poyoOut.status,
        durationMs: Date.now() - start,
        outputUrl: poyoOut.outputUrl,
      });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'PoYo image diagnostic test failed.');
    }
  }
);

// ============================================================================
// Intelligent Content Studio Endpoints
// ============================================================================

contentStudioRouter.get(
  '/restaurants/:restaurantId/content-studio/workspace',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const workspace = await assembleContentStudioWorkspace({
        restaurantId,
        ownerUid: uid,
        idToken: token,
      });
      res.json(workspace);
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to load Content Studio workspace.');
    }
  }
);

contentStudioRouter.get(
  '/restaurants/:restaurantId/content-studio/providers/status',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const aiAdmin = await getAiAdminState({ restaurantId, ownerUid: uid, idToken: token });
      const poyoStatus = getPoyoProviderStatus();
      res.json({
        captionIntelligence: {
          primaryProvider: aiAdmin.config.primaryProvider,
          alternateProvider: aiAdmin.config.alternateProvider,
          fallbackEnabled: aiAdmin.config.fallbackEnabled,
          openrouter: aiAdmin.credentials.openrouter,
          gemini: aiAdmin.credentials.gemini,
          openai: aiAdmin.credentials.openai,
        },
        imageIntelligence: poyoStatus,
      });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to load Content Studio provider status.');
    }
  }
);

contentStudioRouter.put(
  '/restaurants/:restaurantId/content-studio/settings',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const cooldownDays = Math.max(1, Math.min(60, Number(req.body?.cooldownDays || 7)));
      await writeStudioDoc(
        restaurantId,
        uid,
        'contentStudioSettings',
        1,
        { id: 1, cooldownDays, updatedAt: new Date().toISOString() },
        token
      );
      res.json({ cooldownDays });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to save Content Studio settings.');
    }
  }
);

contentStudioRouter.put(
  '/restaurants/:restaurantId/content-studio/menu-items/:menuItemId/availability',
  requireAuth,
  requireRole(['owner', 'manager', 'operator']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const menuItemId = Number(req.params.menuItemId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const existingOverride = await readStudioDoc<{
        id: number;
        menuItemId: number;
        isAvailable?: boolean;
        isSeasonal?: boolean;
      }>(restaurantId, uid, 'menuAvailabilityOverrides', menuItemId, token);

      const isAvailable =
        typeof req.body?.isAvailable === 'boolean'
          ? req.body.isAvailable
          : existingOverride?.isAvailable ?? true;
      const isSeasonal =
        typeof req.body?.isSeasonal === 'boolean'
          ? req.body.isSeasonal
          : existingOverride?.isSeasonal ?? false;

      const saved = await writeStudioDoc(
        restaurantId,
        uid,
        'menuAvailabilityOverrides',
        menuItemId,
        {
          id: menuItemId,
          menuItemId,
          isAvailable,
          isSeasonal,
          updatedAt: new Date().toISOString(),
        },
        token
      );

      res.json(saved);
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to update menu item availability.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/content-studio/analyse-reviews-feedback',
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
      const [restDoc, reviews, customerFeedbacks, menuItems] = await Promise.all([
        getDoc<Restaurant>(`restaurants/${restaurantId}`, token),
        queryCollection<ReviewItem>(rParent, 'reviews', ownerFilter, token).catch(() => []),
        queryCollection<CustomerFeedbackRecord>(rParent, 'customerFeedbacks', ownerFilter, token).catch(() => []),
        queryCollection<MenuItem>(rParent, 'menuItems', ownerFilter, token).catch(() => []),
      ]);
      if (!restDoc) return res.status(404).json({ error: 'Restaurant not found.' });

      const analysis = await runContentStudioReviewFeedbackAnalysis({
        restaurant: restDoc,
        ownerUid: uid,
        idToken: token,
        reviews,
        customerFeedbacks,
        menuItems,
      });
      res.json({ analysis });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Review & Feedback AI analysis failed.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/content-studio/analyse-pain-points',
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
      const [restDoc, reviews, customerFeedbacks, customerSegments, menuItems] = await Promise.all([
        getDoc<Restaurant>(`restaurants/${restaurantId}`, token),
        queryCollection<ReviewItem>(rParent, 'reviews', ownerFilter, token).catch(() => []),
        queryCollection<CustomerFeedbackRecord>(rParent, 'customerFeedbacks', ownerFilter, token).catch(() => []),
        queryCollection<any>(rParent, 'customerSegments', ownerFilter, token).catch(() => []),
        queryCollection<MenuItem>(rParent, 'menuItems', ownerFilter, token).catch(() => []),
      ]);
      if (!restDoc) return res.status(404).json({ error: 'Restaurant not found.' });

      const summary = await runPainPointIntelligence({
        restaurant: restDoc,
        ownerUid: uid,
        idToken: token,
        reviews,
        customerFeedbacks,
        customerSegments,
        menuItems,
      });
      res.json({ painPointIntelligence: summary });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Customer Pain Point AI analysis failed.');
    }
  }
);

contentStudioRouter.put(
  '/restaurants/:restaurantId/content-studio/pain-points/:painPointId/resolve',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const painPointId = Number(req.params.painPointId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const existing = await readStudioDoc<CustomerPainPointRecord>(
        restaurantId,
        uid,
        'customerPainPoints',
        painPointId,
        token
      );
      if (!existing) return res.status(404).json({ error: 'Pain point record not found.' });

      const updated: CustomerPainPointRecord = {
        ...existing,
        resolved: Boolean(req.body?.resolved),
      };
      await writeStudioDoc(restaurantId, uid, 'customerPainPoints', painPointId, updated, token);
      res.json({ painPoint: updated });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to update pain point status.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/content-studio/analyse-menu',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const [restDoc, workspace] = await Promise.all([
        getDoc<Restaurant>(`restaurants/${restaurantId}`, token),
        assembleContentStudioWorkspace({ restaurantId, ownerUid: uid, idToken: token }),
      ]);
      if (!restDoc) return res.status(404).json({ error: 'Restaurant not found.' });

      const enriched = await enrichMenuIntelligenceWithAi({
        restaurant: restDoc,
        ownerUid: uid,
        idToken: token,
        classifiedItems: workspace.menuIntelligence.items,
      });
      res.json({ menuEnrichment: enriched });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Menu Intelligence AI enrichment failed.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/content-studio/daily-campaign/generate',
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
      const [restDoc, workspace, customerSegments] = await Promise.all([
        getDoc<Restaurant>(`restaurants/${restaurantId}`, token),
        assembleContentStudioWorkspace({ restaurantId, ownerUid: uid, idToken: token }),
        queryCollection<any>(rParent, 'customerSegments', ownerFilter, token).catch(() => []),
      ]);
      if (!restDoc) return res.status(404).json({ error: 'Restaurant not found.' });

      const generated = await generateDailyRandomCampaign({
        restaurant: restDoc,
        ownerUid: uid,
        idToken: token,
        campaignDate: req.body?.campaignDate,
        cooldownDays: req.body?.cooldownDays ?? workspace.cooldownDays,
        preferredMenuItemId: req.body?.menuItemId ? Number(req.body.menuItemId) : null,
        preferredObjective: req.body?.objective || null,
        offerDetails: req.body?.offerDetails || '',
        preferredCaptionProvider:
          req.body?.captionProvider === 'openrouter' ||
          req.body?.captionProvider === 'gemini' ||
          req.body?.captionProvider === 'openai'
            ? req.body.captionProvider
            : 'auto',
        autoGeneratePoyoImage: Boolean(req.body?.autoGeneratePoyoImage),
        poyoSelectionMode:
          req.body?.poyoSelectionMode === 'manual' || req.body?.poyoSelectionMode === 'regenerate'
            ? (req.body.poyoSelectionMode as PoyoSelectionMode)
            : 'automatic',
        poyoModelFamily:
          req.body?.poyoModelFamily === 'flux' || req.body?.poyoModelFamily === 'nano_banana'
            ? (req.body.poyoModelFamily as PoyoModelFamily)
            : null,
        menuIntelligenceItems: workspace.menuIntelligence.items,
        dailyCampaignHistory: workspace.dailyCampaignHistory,
        painPoints: workspace.painPointIntelligence.painPoints,
        customerSegments,
        learningBoosts: workspace.learningSummary?.itemPerformanceBoosts || {},
      });

      res.status(201).json({ campaign: generated });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Daily Random Campaign generation failed.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/content-studio/campaigns/:dailyCampaignId/strategy',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const dailyCampaignId = Number(req.params.dailyCampaignId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const [restDoc, workspace, customerSegments] = await Promise.all([
        getDoc<Restaurant>(`restaurants/${restaurantId}`, token),
        assembleContentStudioWorkspace({ restaurantId, ownerUid: uid, idToken: token }),
        queryCollection<any>(rParent, 'customerSegments', ownerFilter, token).catch(() => []),
      ]);
      if (!restDoc) return res.status(404).json({ error: 'Restaurant not found.' });

      const targetCampaign = workspace.dailyCampaignHistory.find((c) => c.id === dailyCampaignId);
      if (!targetCampaign) return res.status(404).json({ error: 'Campaign not found.' });

      const updated = await runCampaignStrategyAgent({
        restaurant: restDoc,
        ownerUid: uid,
        idToken: token,
        dailyCampaign: targetCampaign,
        painPoints: workspace.painPointIntelligence.painPoints,
        customerSegments,
        learningSummary: workspace.learningSummary,
      });

      res.json({ campaign: updated });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Campaign strategy generation failed.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/content-studio/caption',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const [restDoc, workspace] = await Promise.all([
        getDoc<Restaurant>(`restaurants/${restaurantId}`, token),
        assembleContentStudioWorkspace({ restaurantId, ownerUid: uid, idToken: token }),
      ]);
      if (!restDoc) return res.status(404).json({ error: 'Restaurant not found.' });

      const menuItemId = Number(req.body?.menuItemId || workspace.todaysCampaign?.selectedMenuItemId || 0);
      const targetItem = workspace.menuIntelligence.items.find((i) => i.menuItemId === menuItemId);
      if (!targetItem) {
        return res.status(400).json({ error: 'Select a valid menu item from Menu Intelligence.' });
      }

      const result = await runStudioSocialCaptionAgent({
        restaurant: restDoc,
        ownerUid: uid,
        idToken: token,
        menuItem: targetItem,
        channel: req.body?.channel || 'Instagram',
        objective: req.body?.objective || 'Increase footfall',
        tone: req.body?.tone,
        offerDetails: req.body?.offerDetails || '',
        preferredProvider:
          req.body?.captionProvider === 'openrouter' ||
          req.body?.captionProvider === 'gemini' ||
          req.body?.captionProvider === 'openai'
            ? req.body.captionProvider
            : 'auto',
        includeAlternatives: Boolean(req.body?.includeAlternatives),
        painPoints: workspace.painPointIntelligence.painPoints,
      });

      res.json(result);
    } catch (err: any) {
      return handleAiRouteError(res, err, 'AI Caption Studio generation failed.');
    }
  }
);

contentStudioRouter.put(
  '/restaurants/:restaurantId/content-studio/campaigns/:dailyCampaignId',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const dailyCampaignId = Number(req.params.dailyCampaignId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const workspace = await assembleContentStudioWorkspace({
        restaurantId,
        ownerUid: uid,
        idToken: token,
      });
      const existing = workspace.dailyCampaignHistory.find((c) => c.id === dailyCampaignId);
      if (!existing) return res.status(404).json({ error: 'Campaign record not found.' });

      const selectedMenuItem = req.body?.selectedMenuItemId
        ? workspace.menuIntelligence.items.find(
            (i) => i.menuItemId === Number(req.body.selectedMenuItemId)
          )
        : undefined;

      const updated = await updateDailyCampaignDraft({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        existing,
        patch: {
          headline: req.body?.headline,
          tamilCaption: req.body?.tamilCaption,
          englishCaption: req.body?.englishCaption,
          hashtags: req.body?.hashtags,
          cta: req.body?.cta,
          offerDetails: req.body?.offerDetails,
          imagePrompt: req.body?.imagePrompt,
          videoPrompt: req.body?.videoPrompt,
          selectedMenuItem,
          recommendedChannels: req.body?.recommendedChannels,
        },
        painPoints: workspace.painPointIntelligence.painPoints,
      });

      res.json({ campaign: updated });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to update campaign draft.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/content-studio/image',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const [restDoc, workspace, aiConfig] = await Promise.all([
        getDoc<Restaurant>(`restaurants/${restaurantId}`, token),
        assembleContentStudioWorkspace({ restaurantId, ownerUid: uid, idToken: token }),
        getRestaurantAiConfig(restaurantId, uid, token),
      ]);
      if (!restDoc) return res.status(404).json({ error: 'Restaurant not found.' });

      const targetCampaign = req.body?.dailyCampaignId
        ? workspace.dailyCampaignHistory.find((c) => c.id === Number(req.body.dailyCampaignId)) || null
        : workspace.todaysCampaign;

      const refs = Array.isArray(req.body?.referenceImages)
        ? req.body.referenceImages.map((s: any) => String(s || '').trim()).filter(Boolean)
        : [];
      const reqImgProv = req.body?.imageProvider === 'google' ? 'gemini' : req.body?.imageProvider;
      const resolvedImageProvider: 'openrouter' | 'poyo' | 'gemini' =
        refs.length > 0
          ? 'openrouter'
          : reqImgProv === 'openrouter' || reqImgProv === 'poyo' || reqImgProv === 'gemini'
            ? reqImgProv
            : aiConfig.defaultImageProvider;

      const out = await runStudioImageGeneration({
        restaurant: restDoc,
        ownerUid: uid,
        idToken: token,
        dailyCampaign: targetCampaign,
        visualPreset: req.body?.visualPreset || 'Product-focused food visual',
        customPrompt: req.body?.prompt,
        aspectRatio: (req.body?.aspectRatio || '1:1') as SunburstAspectRatio,
        imageProvider: resolvedImageProvider,
        imageModel: typeof req.body?.imageModel === 'string' ? req.body.imageModel.trim() : undefined,
        quality: req.body?.quality as SunburstQuality | undefined,
        outputFormat: req.body?.outputFormat as SunburstOutputFormat | undefined,
        referenceImages: refs,
        selectionMode:
          req.body?.selectionMode === 'manual' || req.body?.selectionMode === 'regenerate'
            ? (req.body.selectionMode as PoyoSelectionMode)
            : 'automatic',
        preferredModelFamily:
          req.body?.preferredModelFamily === 'flux' || req.body?.preferredModelFamily === 'nano_banana'
            ? (req.body.preferredModelFamily as PoyoModelFamily)
            : null,
        previousModelFamily:
          req.body?.previousModelFamily === 'flux' || req.body?.previousModelFamily === 'nano_banana'
            ? (req.body.previousModelFamily as PoyoModelFamily)
            : null,
        switchModelOnRegenerate: Boolean(req.body?.switchModelOnRegenerate),
      });

      res.status(201).json(out);
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Image generation failed.');
    }
  }
);

contentStudioRouter.get(
  '/restaurants/:restaurantId/content-studio/image/:assetId/status',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const assetId = Number(req.params.assetId);
      const dailyCampaignId = req.query.dailyCampaignId ? Number(req.query.dailyCampaignId) : null;
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const out = await refreshStudioPoyoAssetStatus({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        assetId,
        dailyCampaignId,
      });

      res.json(out);
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to check PoYo image task status.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/content-studio/video',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const [restDoc, workspace] = await Promise.all([
        getDoc<Restaurant>(`restaurants/${restaurantId}`, token),
        assembleContentStudioWorkspace({ restaurantId, ownerUid: uid, idToken: token }),
      ]);
      if (!restDoc) return res.status(404).json({ error: 'Restaurant not found.' });

      const targetCampaign = req.body?.dailyCampaignId
        ? workspace.dailyCampaignHistory.find((c) => c.id === Number(req.body.dailyCampaignId)) || null
        : workspace.todaysCampaign;

      const out = await runStudioVideoGeneration({
        restaurant: restDoc,
        ownerUid: uid,
        idToken: token,
        dailyCampaign: targetCampaign,
        videoType: req.body?.videoType || 'Short-form Reels',
        voiceoverLanguage: req.body?.voiceoverLanguage || 'ta',
        topic: req.body?.topic,
      });

      res.json(out);
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Video storyboard generation failed.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/content-studio/campaigns/:dailyCampaignId/workflow',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const dailyCampaignId = Number(req.params.dailyCampaignId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const [existing, integrations] = await Promise.all([
        readStudioDoc<DailyCampaignRecommendationRecord>(
          restaurantId,
          uid,
          'dailyCampaignRecommendations',
          dailyCampaignId,
          token
        ),
        queryCollection<Integration>(rParent, 'integrations', ownerFilter, token).catch(() => []),
      ]);

      if (!existing) return res.status(404).json({ error: 'Campaign not found.' });

      const workflowAction = String(req.body?.action || '');
      const ownerOverrideApplied = Boolean(
        req.body?.overrideComplianceBlock && req.memberRole === 'owner'
      );
      let complianceReport: ComplianceValidationReport | null = null;

      if (workflowAction === 'submit_approval' || workflowAction === 'approve') {
        const linkedAsset = existing.selectedImageAssetId
          ? await getDoc<Record<string, any>>(
              `restaurants/${restaurantId}/assets/${Number(existing.selectedImageAssetId)}`,
              token
            ).catch(() => null)
          : null;

        const combinedCaption = [
          existing.headline,
          existing.tamilCaption,
          existing.englishCaption,
          existing.offerDetails ? `Offer: ${existing.offerDetails}` : '',
        ]
          .filter(Boolean)
          .join('\n\n');

        complianceReport = validateContentCompliance({
          title: existing.headline,
          platform: req.body?.publishChannel || 'Facebook, Instagram, Google Business Profile',
          caption: combinedCaption,
          hashtags: Array.isArray(existing.hashtags) ? existing.hashtags : [],
          cta: existing.cta,
          hasMedia: Boolean(linkedAsset || existing.selectedImageAssetId),
          mediaType: linkedAsset?.type === 'video' ? 'video' : linkedAsset ? 'image' : null,
          mediaFormat: linkedAsset?.outputFormat || null,
          mediaUrl: linkedAsset?.dataUrl || null,
          aspectRatio: linkedAsset?.aspectRatio || null,
        });

        if (complianceReport.status === 'blocked' && !ownerOverrideApplied) {
          void auditLoggingService
            .logPlatformAuditEvent({
              organisationId: req.organisationId ?? null,
              restaurantId,
              ownerUid: restaurant.ownerUid || uid,
              actorUid: 'agent:ComplianceValidatorAgent',
              actorType: 'agent',
              actorEmail: req.user!.email || null,
              category: 'content_approval',
              action: `compliance.studio_intercepted.${workflowAction}`,
              entityType: 'daily_campaign',
              entityId: dailyCampaignId,
              targetLabel: existing.headline || `Campaign #${dailyCampaignId}`,
              outcome: 'blocked',
              outcomeReason: complianceReport.summary,
              metadata: {
                blockersCount: complianceReport.blockersCount,
                warningsCount: complianceReport.warningsCount,
                blockerCodes: complianceReport.issues
                  .filter((i) => i.severity === 'blocker')
                  .map((i) => i.code),
              },
              idToken: token,
            })
            .catch(() => {});

          return res.status(422).json({
            error: complianceReport.summary,
            code: 'COMPLIANCE_VALIDATION_FAILED',
            complianceReport,
          });
        }
      }

      const updated = await transitionStudioCampaignWorkflow({
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        actorEmail: req.user!.email || uid,
        actorRole: req.memberRole || 'viewer',
        idToken: token,
        campaign: existing,
        action: req.body?.action,
        rejectionReason: req.body?.rejectionReason,
        scheduledAt: req.body?.scheduledAt,
        publishChannel: req.body?.publishChannel,
        integrations,
      });

      res.json({
        campaign: updated,
        ...(complianceReport ? { complianceReport } : {}),
      });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Campaign workflow transition failed.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/content-studio/performance',
  requireAuth,
  requireRole(['owner', 'manager', 'operator']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const dailyCampaign = req.body?.dailyCampaignId
        ? await readStudioDoc<DailyCampaignRecommendationRecord>(
            restaurantId,
            uid,
            'dailyCampaignRecommendations',
            Number(req.body.dailyCampaignId),
            token
          )
        : null;

      const record = await recordCampaignPerformanceMetrics({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        dailyCampaign,
        channel: req.body?.channel || dailyCampaign?.publishChannel || 'Instagram',
        reach: req.body?.reach,
        impressions: req.body?.impressions,
        engagement: req.body?.engagement,
        shares: req.body?.shares,
        saves: req.body?.saves,
        clicks: req.body?.clicks,
        profileVisits: req.body?.profileVisits,
        leads: req.body?.leads,
        conversions: req.body?.conversions,
        verifiedAttribution: Boolean(req.body?.verifiedAttribution),
        attributionNote: req.body?.attributionNote,
      });

      res.status(201).json({ performanceRecord: record });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to record campaign performance metrics.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/content-studio/performance/optimise',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const [restDoc, workspace] = await Promise.all([
        getDoc<Restaurant>(`restaurants/${restaurantId}`, token),
        assembleContentStudioWorkspace({ restaurantId, ownerUid: uid, idToken: token }),
      ]);
      if (!restDoc) return res.status(404).json({ error: 'Restaurant not found.' });

      const summary = await runPerformanceOptimisationAgent({
        restaurant: restDoc,
        ownerUid: uid,
        idToken: token,
        performanceRecords: workspace.performanceRecords,
        dailyCampaignHistory: workspace.dailyCampaignHistory,
      });

      res.json({ learningSummary: summary });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Campaign Performance AI optimisation failed.');
    }
  }
);

// ============================================================================
// LOCALBOOST RTCF – UNIFIED GOOGLE SEO + META CONTENT ENGINE ROUTES
// ============================================================================

async function loadRtcfWorkspaceDependencies(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
}) {
  const rParent = `restaurants/${params.restaurantId}`;
  const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: params.ownerUid }];
  const [
    restaurant,
    menuItems,
    keywords,
    reviews,
    customerFeedbacks,
    customerSegments,
    studioWorkspace,
  ] = await Promise.all([
    getDoc<Restaurant>(`restaurants/${params.restaurantId}`, params.idToken),
    queryCollection<MenuItem>(rParent, 'menuItems', ownerFilter, params.idToken).catch(() => []),
    queryCollection<KeywordItem>(rParent, 'keywords', ownerFilter, params.idToken).catch(() => []),
    queryCollection<ReviewItem>(rParent, 'reviews', ownerFilter, params.idToken).catch(() => []),
    queryCollection<CustomerFeedbackRecord>(
      rParent,
      'customerFeedbacks',
      ownerFilter,
      params.idToken
    ).catch(() => []),
    queryCollection<any>(rParent, 'customerSegments', ownerFilter, params.idToken).catch(() => []),
    assembleContentStudioWorkspace({
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      idToken: params.idToken,
    }).catch(() => null),
  ]);

  const availabilityOverrides = new Map<number, { isAvailable?: boolean; isSeasonal?: boolean }>();
  for (const m of studioWorkspace?.menuIntelligence?.items || []) {
    availabilityOverrides.set(Number(m.menuItemId), {
      isAvailable: m.isAvailable,
      isSeasonal: m.isSeasonal,
    });
  }

  return {
    restaurant,
    menuItems,
    keywords,
    reviews,
    customerFeedbacks,
    customerSegments,
    performanceRecords: studioWorkspace?.performanceRecords || [],
    painPoints: (studioWorkspace?.painPointIntelligence?.painPoints ||
      []) as CustomerPainPointRecord[],
    availabilityOverrides,
  };
}

contentStudioRouter.get(
  '/restaurants/:restaurantId/rtcf/workspace',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const deps = await loadRtcfWorkspaceDependencies({
        restaurantId,
        ownerUid: uid,
        idToken: token,
      });
      const snapshot = await assembleRtcfWorkspace({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        menuItems: deps.menuItems,
        availabilityOverrides: deps.availabilityOverrides,
      });

      res.json({
        ...snapshot,
        availableMenuItems: deps.menuItems.map((m) => ({
          id: m.id,
          name: m.name,
          tamilName: m.tamilName || m.name,
          category: m.category || 'Signature',
          priceDisplay: m.price || '',
          isAvailable: deps.availabilityOverrides.has(Number(m.id))
            ? Boolean(deps.availabilityOverrides.get(Number(m.id))?.isAvailable)
            : m.isAvailable !== false,
        })),
      });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to load RTCF Engine workspace.');
    }
  }
);

contentStudioRouter.put(
  '/restaurants/:restaurantId/rtcf/settings',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const settings = await updateRtcfSettings({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        textModel: typeof req.body?.textModel === 'string' ? req.body.textModel : undefined,
        imageModel: typeof req.body?.imageModel === 'string' ? req.body.imageModel : undefined,
        premiumImageModel:
          typeof req.body?.premiumImageModel === 'string'
            ? req.body.premiumImageModel
            : undefined,
        usePremiumSunburstByDefault:
          typeof req.body?.usePremiumSunburstByDefault === 'boolean'
            ? req.body.usePremiumSunburstByDefault
            : undefined,
        defaultSocialAspectRatio: req.body?.defaultSocialAspectRatio as
          | SunburstAspectRatio
          | undefined,
        imageQuality: req.body?.imageQuality as SunburstQuality | undefined,
        imageOutputFormat: req.body?.imageOutputFormat as SunburstOutputFormat | undefined,
        menuRotationDays:
          req.body?.menuRotationDays !== undefined ? Number(req.body.menuRotationDays) : undefined,
        contentHistoryDays:
          req.body?.contentHistoryDays !== undefined
            ? Number(req.body.contentHistoryDays)
            : undefined,
        similarityThresholdPct:
          req.body?.similarityThresholdPct !== undefined
            ? Number(req.body.similarityThresholdPct)
            : undefined,
        maxRegenerationAttempts:
          req.body?.maxRegenerationAttempts !== undefined
            ? Number(req.body.maxRegenerationAttempts)
            : undefined,
        requireLiveModelAvailabilityCheck:
          typeof req.body?.requireLiveModelAvailabilityCheck === 'boolean'
            ? req.body.requireLiveModelAvailabilityCheck
            : undefined,
      });

      res.json({ settings });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to save RTCF configuration.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/rtcf/models/verify',
  requireAuth,
  aiAdminHealthRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const report = await verifyRtcfModels({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        forceRefresh: req.body?.forceRefresh !== false,
        textModel: typeof req.body?.textModel === 'string' ? req.body.textModel : undefined,
        imageModel: typeof req.body?.imageModel === 'string' ? req.body.imageModel : undefined,
        premiumImageModel:
          typeof req.body?.premiumImageModel === 'string'
            ? req.body.premiumImageModel
            : undefined,
      });

      res.json({ availability: report });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'OpenRouter model availability verification failed.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/rtcf/gbp-seo/generate',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const deps = await loadRtcfWorkspaceDependencies({
        restaurantId,
        ownerUid: uid,
        idToken: token,
      });
      if (!deps.restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const preferredMenuItemIds = Array.isArray(req.body?.preferredMenuItemIds)
        ? req.body.preferredMenuItemIds.map((n: any) => Number(n)).filter((n: number) => n > 0)
        : undefined;

      const referenceImages = Array.isArray(req.body?.referenceImages)
        ? req.body.referenceImages.map((s: any) => String(s || '').trim()).filter(Boolean)
        : undefined;
      const scheduledAt =
        typeof req.body?.scheduledAt === 'string' && req.body.scheduledAt.trim()
          ? req.body.scheduledAt.trim()
          : null;

      const result = await runRtcfGoogleSeoDailyWorkflow({
        restaurant: deps.restaurant,
        ownerUid: uid,
        idToken: token,
        menuItems: deps.menuItems,
        availabilityOverrides: deps.availabilityOverrides,
        keywords: deps.keywords,
        reviews: deps.reviews,
        customerFeedbacks: deps.customerFeedbacks,
        customerSegments: deps.customerSegments,
        performanceRecords: deps.performanceRecords,
        painPoints: deps.painPoints,
        preferredMenuItemIds,
        offerDetails: typeof req.body?.offerDetails === 'string' ? req.body.offerDetails : '',
        aspectRatio: req.body?.aspectRatio as SunburstAspectRatio | undefined,
        usePremiumSunburst:
          typeof req.body?.usePremiumSunburst === 'boolean'
            ? req.body.usePremiumSunburst
            : undefined,
        customFocusNote:
          typeof req.body?.customFocusNote === 'string' ? req.body.customFocusNote : undefined,
        referenceImages,
        scheduledAt,
      });

      res.status(201).json(result);
    } catch (err: any) {
      return handleAiRouteError(res, err, 'RTCF Google Business Profile SEO generation failed.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/rtcf/meta/generate',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const deps = await loadRtcfWorkspaceDependencies({
        restaurantId,
        ownerUid: uid,
        idToken: token,
      });
      if (!deps.restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const platform: 'Instagram' | 'Facebook' =
        req.body?.platform === 'Facebook' ? 'Facebook' : 'Instagram';
      const contentCategory = (req.body?.contentCategory || 'daily_campaign') as MetaContentCategory;
      const preferredMenuItemIds = Array.isArray(req.body?.preferredMenuItemIds)
        ? req.body.preferredMenuItemIds.map((n: any) => Number(n)).filter((n: number) => n > 0)
        : undefined;
      const referenceImages = Array.isArray(req.body?.referenceImages)
        ? req.body.referenceImages.map((s: any) => String(s || '').trim()).filter(Boolean)
        : undefined;
      const scheduledAt =
        typeof req.body?.scheduledAt === 'string' && req.body.scheduledAt.trim()
          ? req.body.scheduledAt.trim()
          : null;

      const result = await runRtcfMetaContentEngine({
        restaurant: deps.restaurant,
        ownerUid: uid,
        idToken: token,
        platform,
        contentCategory,
        menuItems: deps.menuItems,
        availabilityOverrides: deps.availabilityOverrides,
        keywords: deps.keywords,
        reviews: deps.reviews,
        customerFeedbacks: deps.customerFeedbacks,
        customerSegments: deps.customerSegments,
        performanceRecords: deps.performanceRecords,
        painPoints: deps.painPoints,
        preferredMenuItemIds,
        offerDetails: typeof req.body?.offerDetails === 'string' ? req.body.offerDetails : '',
        aspectRatio: req.body?.aspectRatio as SunburstAspectRatio | undefined,
        usePremiumSunburst:
          typeof req.body?.usePremiumSunburst === 'boolean'
            ? req.body.usePremiumSunburst
            : undefined,
        customFocusNote:
          typeof req.body?.customFocusNote === 'string' ? req.body.customFocusNote : undefined,
        referenceImages,
        scheduledAt,
      });

      res.status(201).json(result);
    } catch (err: any) {
      return handleAiRouteError(res, err, 'RTCF Meta content generation failed.');
    }
  }
);

contentStudioRouter.put(
  '/restaurants/:restaurantId/rtcf/drafts/:historyId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const historyId = Number(req.params.historyId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const channelGroup: RtcfChannelGroup =
        req.body?.channelGroup === 'meta' ? 'meta' : 'google';
      const deps = await loadRtcfWorkspaceDependencies({
        restaurantId,
        ownerUid: uid,
        idToken: token,
      });

      const updated = await editRtcfDraft({
        restaurantId,
        ownerUid: uid,
        actorRole: req.memberRole || 'viewer',
        idToken: token,
        channelGroup,
        historyId,
        patch: {
          headline: req.body?.headline,
          openingHook: req.body?.openingHook,
          tamilCaption: req.body?.tamilCaption,
          englishCaption: req.body?.englishCaption,
          cta: req.body?.cta,
          hashtags: Array.isArray(req.body?.hashtags) ? req.body.hashtags : undefined,
          keywords: Array.isArray(req.body?.keywords) ? req.body.keywords : undefined,
          reelsScript: req.body?.reelsScript,
          tamilVoiceoverScript: req.body?.tamilVoiceoverScript,
          scheduledAt: req.body?.scheduledAt,
        },
        painPoints: deps.painPoints,
      });

      res.json({ record: updated });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Failed to edit RTCF draft.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/rtcf/drafts/:historyId/regenerate-caption',
  requireAuth,
  requireRole(['owner', 'manager']),
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const historyId = Number(req.params.historyId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const channelGroup: RtcfChannelGroup =
        req.body?.channelGroup === 'meta' ? 'meta' : 'google';
      const deps = await loadRtcfWorkspaceDependencies({
        restaurantId,
        ownerUid: uid,
        idToken: token,
      });
      if (!deps.restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const result = await regenerateRtcfCaption({
        restaurant: deps.restaurant,
        ownerUid: uid,
        actorUid: uid,
        actorEmail: req.user!.email || uid,
        actorRole: req.memberRole || 'viewer',
        idToken: token,
        channelGroup,
        historyId,
        menuItems: deps.menuItems,
        availabilityOverrides: deps.availabilityOverrides,
        keywords: deps.keywords,
        reviews: deps.reviews,
        customerFeedbacks: deps.customerFeedbacks,
        customerSegments: deps.customerSegments,
        performanceRecords: deps.performanceRecords,
        painPoints: deps.painPoints,
        customFocusNote:
          typeof req.body?.customFocusNote === 'string' ? req.body.customFocusNote : undefined,
      });

      res.status(201).json(result);
    } catch (err: any) {
      return handleAiRouteError(res, err, 'RTCF caption regeneration failed.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/rtcf/drafts/:historyId/regenerate-image',
  requireAuth,
  requireRole(['owner', 'manager']),
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const historyId = Number(req.params.historyId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const channelGroup: RtcfChannelGroup =
        req.body?.channelGroup === 'meta' ? 'meta' : 'google';
      const referenceImages = Array.isArray(req.body?.referenceImages)
        ? req.body.referenceImages.map((s: any) => String(s || '').trim()).filter(Boolean)
        : undefined;

      const result = await regenerateRtcfImage({
        restaurantId,
        ownerUid: uid,
        actorRole: req.memberRole || 'viewer',
        idToken: token,
        channelGroup,
        historyId,
        customImagePrompt:
          typeof req.body?.customImagePrompt === 'string' ? req.body.customImagePrompt : undefined,
        usePremiumSunburst:
          typeof req.body?.usePremiumSunburst === 'boolean'
            ? req.body.usePremiumSunburst
            : undefined,
        aspectRatio: req.body?.aspectRatio as SunburstAspectRatio | undefined,
        useCurrentImageAsReference: Boolean(req.body?.useCurrentImageAsReference),
        referenceImages,
      });

      res.status(201).json(result);
    } catch (err: any) {
      return handleAiRouteError(res, err, 'RTCF image regeneration failed.');
    }
  }
);

contentStudioRouter.post(
  '/restaurants/:restaurantId/rtcf/drafts/:historyId/decision',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const historyId = Number(req.params.historyId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const channelGroup: RtcfChannelGroup =
        req.body?.channelGroup === 'meta' ? 'meta' : 'google';
      const action = String(req.body?.action || '').trim();

      if (action === 'regenerate') {
        const col = channelGroup === 'google' ? 'rtcfGoogleHistory' : 'rtcfMetaHistory';
        const existing = await readStudioDoc<RtcfHistoryRecord>(
          restaurantId,
          uid,
          col,
          historyId,
          token
        );
        if (!existing) {
          return res.status(404).json({ error: 'RTCF draft not found.' });
        }
        // Preserve original historical record (never delete) and mark rejected if still awaiting approval
        if (existing.status === 'awaiting_approval') {
          await transitionRtcfDraftDecision({
            restaurantId,
            ownerUid: uid,
            actorUid: uid,
            actorEmail: req.user!.email || uid,
            actorRole: req.memberRole || 'viewer',
            idToken: token,
            channelGroup,
            historyId,
            action: 'reject',
            rejectionReason:
              String(req.body?.rejectionReason || '').trim() ||
              'Owner requested fresh RTCF regeneration (previous record preserved in history).',
          });
        }

        const deps = await loadRtcfWorkspaceDependencies({
          restaurantId,
          ownerUid: uid,
          idToken: token,
        });
        if (!deps.restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

        if (channelGroup === 'google') {
          const regenerated = await runRtcfGoogleSeoDailyWorkflow({
            restaurant: deps.restaurant,
            ownerUid: uid,
            idToken: token,
            menuItems: deps.menuItems,
            availabilityOverrides: deps.availabilityOverrides,
            keywords: deps.keywords,
            reviews: deps.reviews,
            customerFeedbacks: deps.customerFeedbacks,
            customerSegments: deps.customerSegments,
            performanceRecords: deps.performanceRecords,
            painPoints: deps.painPoints,
            offerDetails: existing.offerDetails,
            aspectRatio: existing.aspectRatio,
            usePremiumSunburst: existing.usedPremiumSunburst,
            scheduledAt: existing.scheduledAt ?? null,
            regeneratedFromId: existing.id,
          });
          return res.status(201).json(regenerated);
        }

        const regenerated = await runRtcfMetaContentEngine({
          restaurant: deps.restaurant,
          ownerUid: uid,
          idToken: token,
          platform: existing.channel === 'Facebook' ? 'Facebook' : 'Instagram',
          contentCategory: (existing.contentCategory || 'daily_campaign') as MetaContentCategory,
          menuItems: deps.menuItems,
          availabilityOverrides: deps.availabilityOverrides,
          keywords: deps.keywords,
          reviews: deps.reviews,
          customerFeedbacks: deps.customerFeedbacks,
          customerSegments: deps.customerSegments,
          performanceRecords: deps.performanceRecords,
          painPoints: deps.painPoints,
          offerDetails: existing.offerDetails,
          aspectRatio: existing.aspectRatio,
          usePremiumSunburst: existing.usedPremiumSunburst,
          scheduledAt: existing.scheduledAt ?? null,
          regeneratedFromId: existing.id,
        });
        return res.status(201).json(regenerated);
      }

      if (action !== 'approve' && action !== 'reject' && action !== 'mark_published') {
        return res.status(400).json({
          error: 'Action must be one of approve, reject, regenerate, or mark_published.',
        });
      }

      const updated = await transitionRtcfDraftDecision({
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        actorEmail: req.user!.email || uid,
        actorRole: req.memberRole || 'viewer',
        idToken: token,
        channelGroup,
        historyId,
        action,
        rejectionReason:
          typeof req.body?.rejectionReason === 'string' ? req.body.rejectionReason : undefined,
        publishedPostUrl:
          typeof req.body?.publishedPostUrl === 'string' ? req.body.publishedPostUrl : null,
      });

      res.json({ record: updated });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'RTCF draft decision failed.');
    }
  }
);

