import { Router } from 'express';
import { resolveIstDateRange } from '../../../shared/utils/dateRange.js';
import { checkAiRouterReadiness } from '../../integrations/aiRouter.js';
import { checkPosAdapterReadiness } from '../../integrations/posAdapter.js';
import { checkWebsiteAdapterReadiness } from '../../integrations/websiteAdapter.js';
import { requireOwnerAuth } from '../../middleware/auth.js';

export const customersRouter = Router();

customersRouter.use('/intelligence/customers', requireOwnerAuth);

customersRouter.get('/intelligence/customers', (req, res) => {
  let resolvedRange;
  try {
    resolvedRange = resolveIstDateRange(req.query);
  } catch (err) {
    res.status(400).json({
      error: {
        code: 'INVALID_DATE_RANGE',
        message: err instanceof Error ? err.message : 'Invalid date range.',
        correlationId: req.correlationId,
      },
    });
    return;
  }

  const pos = checkPosAdapterReadiness();
  const website = checkWebsiteAdapterReadiness();
  const aiRouter = checkAiRouterReadiness();

  res.status(200).json({
    range: resolvedRange,
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
    dataState: pos.status === 'connected' ? 'ready' : 'disconnected',
    sources: { pos, website, aiRouter },
    overview: {
      totalCustomers: null,
      newCustomers: null,
      returningCustomers: null,
      repeatPurchaseRatePercent: null,
      averageClvPaise: null,
      averageSpendPaise: null,
      averageFrequency: null,
    },
    rfmSegments: [],
    loyaltySummary: null,
    inactiveCustomers: [],
    retentionTrends: [],
    winBackCampaigns: [],
    aiRecommendations: [],
    correlationId: req.correlationId,
  });
});
