import { Router } from 'express';
import { resolveIstDateRange } from '../../../shared/utils/dateRange.js';
import { checkAiRouterReadiness } from '../../integrations/aiRouter.js';
import { checkPosAdapterReadiness } from '../../integrations/posAdapter.js';
import { requireOwnerAuth } from '../../middleware/auth.js';

export const inventoryRouter = Router();

inventoryRouter.use('/intelligence/inventory', requireOwnerAuth);

inventoryRouter.get('/intelligence/inventory', (req, res) => {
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
  const aiRouter = checkAiRouterReadiness();

  res.status(200).json({
    range: resolvedRange,
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
    dataState: pos.status === 'connected' ? 'ready' : 'disconnected',
    sources: { pos, aiRouter },
    masterIngredients: [],
    lowStockAlerts: [],
    outOfStockAlerts: [],
    reorderRecommendations: [],
    fifoValuationPaise: null,
    supplierPurchases: [],
    wastageSummary: null,
    aiRecommendations: [],
    correlationId: req.correlationId,
  });
});
