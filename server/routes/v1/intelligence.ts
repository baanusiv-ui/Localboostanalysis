import { Router } from 'express';
import { checkAiRouterReadiness } from '../../integrations/aiRouter.js';
import { checkPosAdapterReadiness } from '../../integrations/posAdapter.js';
import { checkWebsiteAdapterReadiness } from '../../integrations/websiteAdapter.js';
import { requireOwnerAuth } from '../../middleware/auth.js';

export const intelligenceRouter = Router();

intelligenceRouter.use('/intelligence', requireOwnerAuth);

intelligenceRouter.get('/intelligence/executive', (req, res) => {
  const range = String(req.query['range'] ?? 'daily');
  const pos = checkPosAdapterReadiness();
  const website = checkWebsiteAdapterReadiness();
  const aiRouter = checkAiRouterReadiness();

  res.status(200).json({
    range,
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
    dataState: pos.status === 'connected' ? 'ready' : 'disconnected',
    sources: {
      pos,
      website,
      aiRouter,
    },
    kpis: null,
    comparisons: null,
    alerts: [],
    aiDailyBriefing: null,
    correlationId: req.correlationId,
  });
});

intelligenceRouter.get('/intelligence/sales', (req, res) => {
  const range = String(req.query['range'] ?? 'daily');
  const pos = checkPosAdapterReadiness();

  res.status(200).json({
    range,
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
    dataState: pos.status === 'connected' ? 'ready' : 'disconnected',
    source: pos,
    hourlySales: [],
    peakHours: [],
    categorySales: [],
    channelSplit: {
      dineInPaise: null,
      takeawayPaise: null,
    },
    paymentMethods: [],
    topProducts: [],
    slowProducts: [],
    discountsAndRefunds: {
      discountsPaise: null,
      refundsPaise: null,
    },
    breakEvenRevenuePaise: null,
    correlationId: req.correlationId,
  });
});
