import { Router } from 'express';
import { resolveIstDateRange } from '../../../shared/utils/dateRange.js';
import { checkAiRouterReadiness } from '../../integrations/aiRouter.js';
import { checkPosAdapterReadiness } from '../../integrations/posAdapter.js';
import { checkSopAdapterReadiness } from '../../integrations/sopAdapter.js';
import { requireOwnerAuth } from '../../middleware/auth.js';

export const operationsRouter = Router();

operationsRouter.use('/intelligence/recipes-sop', requireOwnerAuth);
operationsRouter.use('/intelligence/staff-operations', requireOwnerAuth);

operationsRouter.get('/intelligence/recipes-sop', (req, res) => {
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

  const sop = checkSopAdapterReadiness();
  const pos = checkPosAdapterReadiness();

  res.status(200).json({
    range: resolvedRange,
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
    dataState: sop.status === 'connected' ? 'ready' : 'disconnected',
    sources: { sop, pos },
    recipes: [],
    sopCompliancePercent: null,
    checklists: [],
    foodSafetyAlerts: [],
    deviations: [],
    correlationId: req.correlationId,
  });
});

operationsRouter.get('/intelligence/staff-operations', (req, res) => {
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
    attendanceSummary: null,
    salesPerLabourHourPaise: null,
    labourCostPercent: null,
    peakHourStaffingRecommendations: [],
    incidents: [],
    aiOperationsBriefing: null,
    correlationId: req.correlationId,
  });
});
