import { Router } from 'express';
import type { HealthResponse, ReadinessResponse } from '../../../shared/types/index.js';
import { checkFirebaseAdminReadiness } from '../../integrations/firebaseAdmin.js';
import { checkAiRouterReadiness } from '../../integrations/aiRouter.js';
import { checkMakeEu2Readiness } from '../../integrations/makeEu2.js';

export const healthRouter = Router();

healthRouter.get('/health', (req, res) => {
  const payload: HealthResponse = {
    status: 'ok',
    service: 'paanagam-intelligence-api',
    version: '0.1.0',
    phase: '01',
    timestamp: new Date().toISOString(),
    correlationId: req.correlationId,
  };
  res.status(200).json(payload);
});

healthRouter.get('/readiness', (req, res) => {
  const firebaseAdmin = checkFirebaseAdminReadiness();
  const aiRouter = checkAiRouterReadiness();
  const makeEu2 = checkMakeEu2Readiness();

  const allConnected =
    firebaseAdmin.status === 'connected' &&
    aiRouter.status === 'connected' &&
    makeEu2.status === 'connected';

  const payload: ReadinessResponse = {
    status: allConnected ? 'ready' : 'degraded',
    service: 'paanagam-intelligence-api',
    phase: '01',
    timestamp: new Date().toISOString(),
    correlationId: req.correlationId,
    dependencies: {
      firebaseAdmin,
      aiRouter,
      makeEu2,
    },
  };

  res.status(allConnected ? 200 : 503).json(payload);
});
