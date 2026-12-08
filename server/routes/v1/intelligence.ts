import { Router } from 'express';
import { fetchGa4Report } from '../../integrations/ga4.js';
import { calculateCanonicalKpis } from '../../../shared/kpi/kpiEngine.js';
import { salesSummarySchema } from '../../../shared/schemas/firestore.js';
import { resolveIstDateRange } from '../../../shared/utils/dateRange.js';
import { checkAiRouterReadiness } from '../../integrations/aiRouter.js';
import { getFirestoreDb } from '../../integrations/firebaseAdmin.js';
import { checkPosAdapterReadiness } from '../../integrations/posAdapter.js';
import { checkWebsiteAdapterReadiness } from '../../integrations/websiteAdapter.js';
import { requireOwnerAuth } from '../../middleware/auth.js';
import { OutletScopedRepository } from '../../repositories/baseRepository.js';

export const intelligenceRouter = Router();
const salesRepo = new OutletScopedRepository('sales_daily', salesSummarySchema);

intelligenceRouter.use('/intelligence', requireOwnerAuth);

intelligenceRouter.get('/intelligence/executive', async (req, res) => {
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

  const orgId = req.owner?.orgId ?? '';
  const outletId = req.owner?.outletId ?? '';

  let kpis = null;
  let dataState: 'ready' | 'disconnected' | 'insufficient_data' = 'disconnected';

  if (getFirestoreDb() && orgId && outletId) {
    const summary = await salesRepo.getById(orgId, outletId, resolvedRange.toDate);
    if (summary) {
      kpis = calculateCanonicalKpis({
        grossSalesPaise: summary.grossSalesPaise,
        discountsPaise: summary.discountsPaise,
        refundsPaise: summary.refundsPaise,
        cogsPaise: null,
        operatingExpensesPaise: null,
        fixedCostsPaise: null,
        variableCostsPaise: null,
        expensesComplete: false,
        transactionCount: summary.transactionCount,
        averageInventoryValuePaise: null,
        closingStockUnits: null,
        avgDailyUsageUnits: null,
        wastageUnits: null,
        totalUsedOrSoldUnits: null,
        totalCustomers: null,
        returningCustomers: null,
        repeatPurchases: null,
        marketingClicks: null,
        marketingConversions: null,
      });
      dataState = 'ready';
    } else {
      dataState = 'insufficient_data';
    }
  }

  res.status(200).json({
    range: resolvedRange,
    orgId,
    outletId,
    dataState,
    sources: { pos, website, aiRouter },
    kpis,
    alerts: [],
    aiDailyBriefing: null,
    correlationId: req.correlationId,
  });
});

intelligenceRouter.get('/intelligence/sales', async (req, res) => {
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
  res.status(200).json({
    range: resolvedRange,
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
    dataState: pos.status === 'connected' ? 'ready' : 'disconnected',
    source: pos,
    hourlySales: [],
    peakHours: [],
    categorySales: [],
    channelSplit: { dineInPaise: null, takeawayPaise: null },
    paymentMethods: [],
    topProducts: [],
    slowProducts: [],
    discountsAndRefunds: { discountsPaise: null, refundsPaise: null },
    breakEvenRevenuePaise: null,
    correlationId: req.correlationId,
  });
});

intelligenceRouter.get('/intelligence/analytics', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  let range;
  try {
    range = resolveIstDateRange(req.query);
    if (Date.parse(range.toDate) - Date.parse(range.fromDate) > 92 * 86400000) throw new Error('Range too long');
  } catch {
    res.status(400).json({ error: { code: 'INVALID_DATE_RANGE', message: 'Select a valid range of at most 93 days.', correlationId: req.correlationId } });
    return;
  }
  try {
    const reports = await fetchGa4Report(range);
    res.json({ range, dataState: 'ready', reports, correlationId: req.correlationId });
  } catch {
    res.status(503).json({ range, dataState: 'disconnected', error: { code: 'GA4_UNAVAILABLE', message: 'Analytics reporting is unavailable. Check server configuration and property access.', correlationId: req.correlationId } });
  }
});
