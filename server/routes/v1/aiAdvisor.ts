import { Router } from 'express';
import { APPROVED_AI_CAPABILITIES } from '../../../shared/ai/aiAdvisorEngine.js';
import { checkAiRouterReadiness } from '../../integrations/aiRouter.js';
import { requireOwnerAuth } from '../../middleware/auth.js';
import { queryAiRouter } from '../../services/aiRouterService.js';
import {
  askGeminiAdvisor,
  checkGeminiReadiness,
  generateGeminiDailyBriefing,
} from '../../services/geminiAdvisorService.js';

export const aiAdvisorRouter = Router();

aiAdvisorRouter.use('/intelligence/ai-advisor', requireOwnerAuth);

aiAdvisorRouter.get('/intelligence/ai-advisor', (req, res) => {
  const aiRouter = checkAiRouterReadiness();

  res.status(200).json({
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
    dataState: aiRouter.status === 'connected' ? 'ready' : 'disconnected',
    source: aiRouter,
    capabilities: APPROVED_AI_CAPABILITIES,
    dailyBriefing: null,
    recommendations: [],
    actionCentre: [],
    correlationId: req.correlationId,
  });
});

aiAdvisorRouter.post('/intelligence/ai-advisor/ask', async (req, res) => {
  const question = String((req.body as { question?: string })?.question ?? '').trim();
  if (!question) {
    res.status(400).json({
      error: {
        code: 'INVALID_QUESTION',
        message: 'Question is required.',
        correlationId: req.correlationId,
      },
    });
    return;
  }

  const result = await queryAiRouter(question, {
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
  });

  if (result.status !== 'ready') {
    res.status(503).json({
      error: {
        code: 'AI_UNAVAILABLE',
        message: result.reason ?? 'AIRouter is not configured.',
        correlationId: req.correlationId,
      },
    });
    return;
  }

  res.status(200).json({
    ...result,
    correlationId: req.correlationId,
  });
});

aiAdvisorRouter.post('/intelligence/ai-advisor/gemini-ask', async (req, res) => {
  const question = String((req.body as { question?: string })?.question ?? '').trim();
  if (!question) {
    res.status(400).json({
      error: {
        code: 'INVALID_QUESTION',
        message: 'Question is required.',
        correlationId: req.correlationId,
      },
    });
    return;
  }

  const result = await askGeminiAdvisor(question, {
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
  });

  if (result.status !== 'ready') {
    res.status(503).json({
      error: {
        code: 'GEMINI_UNAVAILABLE',
        message: result.reason ?? 'Gemini API is not configured.',
        correlationId: req.correlationId,
      },
    });
    return;
  }

  res.status(200).json({
    ...result,
    correlationId: req.correlationId,
  });
});

aiAdvisorRouter.post('/intelligence/ai-advisor/gemini-briefing', async (req, res) => {
  const gemini = checkGeminiReadiness();
  if (!gemini.configured) {
    res.status(503).json({
      error: {
        code: 'GEMINI_UNAVAILABLE',
        message: gemini.details,
        correlationId: req.correlationId,
      },
    });
    return;
  }

  const result = await generateGeminiDailyBriefing({
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
    ...(typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : {}),
  });

  if (result.status !== 'ready') {
    res.status(503).json({
      error: {
        code: 'GEMINI_UNAVAILABLE',
        message: result.reason ?? 'Gemini API failed to generate briefing.',
        correlationId: req.correlationId,
      },
    });
    return;
  }

  res.status(200).json({
    ...result,
    correlationId: req.correlationId,
  });
});
