import { Router } from 'express';
import { resolveIstDateRange } from '../../../shared/utils/dateRange.js';
import { checkAiRouterReadiness } from '../../integrations/aiRouter.js';
import { checkPosAdapterReadiness } from '../../integrations/posAdapter.js';
import { requireOwnerAuth } from '../../middleware/auth.js';

export const financeRouter = Router();

financeRouter.use('/intelligence/finance', requireOwnerAuth);

financeRouter.get('/intelligence/finance', (req, res) => {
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
    provenance: {
      authoritativeSource: 'baanusiv-ui/paanagam-ai-pos',
      posStatus: pos.status,
      aiRouterStatus: aiRouter.status,
      expensesComplete: false,
      lastSyncedAt: null,
    },
    summary: {
      grossSalesPaise: null,
      netSalesPaise: null,
      cogsPaise: null,
      grossProfitPaise: null,
      grossMarginPercent: null,
      operatingExpensesPaise: null,
      netOperatingProfitPaise: null,
      fixedCostsPaise: null,
      variableCostsPaise: null,
      breakEvenRevenuePaise: null,
    },
    expenseCategories: [],
    cashFlow: null,
    cashUpiReconciliation: null,
    bankSettlement: null,
    shiftReconciliation: [],
    supplierPurchases: [],
    pettyCash: null,
    productContributionMargins: [],
    profitTrends: [],
    previousPeriodComparison: null,
    budgetVsActual: [],
    anomalies: [],
    aiRecommendations: [],
    alerts: [],
    correlationId: req.correlationId,
  });
});
