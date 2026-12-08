import { Router } from 'express';
import { queryAiRouter } from '../../services/aiRouterService.js';
import { fetchGa4Report } from '../../integrations/ga4.js';
import { calculateCanonicalKpis } from '../../../shared/kpi/kpiEngine.js';
import { salesSummarySchema } from '../../../shared/schemas/firestore.js';
import { resolveIstDateRange } from '../../../shared/utils/dateRange.js';
import { checkAiRouterReadiness } from '../../integrations/aiRouter.js';
import { getFirestoreDb } from '../../integrations/firebaseAdmin.js';
import { checkPosAdapterReadiness, fetchPosSales } from '../../integrations/posAdapter.js';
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

  if (pos.configured) {
    const posRes = await fetchPosSales(resolvedRange.fromDate, resolvedRange.toDate).catch(() => null);
    if (posRes?.ok && posRes.data) {
      dataState = 'ready';
      kpis = posRes.data;
    }
  }

  if (!kpis && getFirestoreDb() && orgId && outletId) {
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

intelligenceRouter.post('/intelligence/analytics/advice', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  let range;
  try {
    range = resolveIstDateRange(req.query);
    if (Date.parse(range.toDate) - Date.parse(range.fromDate) > 92 * 86400000) throw new Error('Range too long');
  } catch {
    res.status(400).json({ error: { code: 'INVALID_DATE_RANGE', message: 'Invalid reporting period.' } });
    return;
  }
  try {
    const reports = await fetchGa4Report(range);
    type Row = { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] };
    const rows = (report: unknown): Row[] => (report as { rows?: Row[] }).rows ?? [];
    const metrics = (row: Row | undefined) => (row?.metricValues ?? []).map(m => Number.isFinite(Number(m.value)) ? Number(m.value) : null);
    const overview = metrics(rows(reports.overview)[0]);
    if ((overview[1] ?? 0) < 30) {
      res.json({ status: 'insufficient_data', answer: null });
      return;
    }
    const events = ['view_menu', 'language_change', 'whatsapp_click', 'directions_click', 'qr_registration', 'campaign_social_click', 'chatbot_engagement', 'view_offers'];
    const channels = ['Direct', 'Organic Search', 'Organic Social', 'Paid Search', 'Paid Social', 'Referral', 'Email', 'Unassigned', 'Organic Video'];
    const select = (report: unknown, allowed: string[]) => rows(report).filter(r => allowed.includes(r.dimensionValues?.[0]?.value ?? '')).map(r => ({ name: r.dimensionValues?.[0]?.value, metrics: metrics(r) }));
    const result = await queryAiRouter('Recommend up to three practical marketing actions for Paanagam Cafe. Cite the supplied counts, distinguish missing rows from zero, avoid causal claims and invented data. Do not recommend spending without evidence.', {
      range, overview: { activeUsers: overview[0], sessions: overview[1], pageViews: overview[2], engagedSessions: overview[3] },
      channels: select(reports.acquisition, channels), events: select(reports.events, events),
      caveat: 'Only allowlisted aggregate rows; incomplete and possibly delayed. No revenue or attribution data.',
    });
    res.json({ status: result.status, answer: result.status === 'ready' ? result.answer : null });
  } catch {
    res.status(503).json({ status: 'unavailable', answer: null });
  }
});
