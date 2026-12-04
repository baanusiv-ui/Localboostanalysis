import { Router } from 'express';
import { REPORT_TYPES, escapeCsvCell } from '../../../shared/automation/automationEngine.js';
import { resolveIstDateRange } from '../../../shared/utils/dateRange.js';
import { checkMakeEu2Readiness } from '../../integrations/makeEu2.js';
import { requireOwnerAuth } from '../../middleware/auth.js';

export const automationRouter = Router();

automationRouter.use('/intelligence/automations', requireOwnerAuth);
automationRouter.use('/intelligence/reports', requireOwnerAuth);
automationRouter.use('/intelligence/alerts', requireOwnerAuth);

automationRouter.get('/intelligence/automations', (req, res) => {
  const makeEu2 = checkMakeEu2Readiness();

  res.status(200).json({
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
    dataState: makeEu2.status === 'connected' ? 'ready' : 'disconnected',
    source: makeEu2,
    timezone: 'Asia/Kolkata',
    scenarios: [],
    executionHistory: [],
    failedJobs: [],
    openingDayCampaign: {
      targetSendDateIst: '2026-12-22',
      openingDateIst: '2026-12-27',
      humanApproved: false,
      status: 'pending_approval',
    },
    correlationId: req.correlationId,
  });
});

automationRouter.get('/intelligence/reports', (req, res) => {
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

  res.status(200).json({
    range: resolvedRange,
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
    availableReportTypes: REPORT_TYPES,
    reports: [],
    correlationId: req.correlationId,
  });
});

automationRouter.get('/intelligence/reports/:reportType/export.csv', (req, res) => {
  const reportType = String(req.params['reportType'] ?? '');
  if (!(REPORT_TYPES as readonly string[]).includes(reportType)) {
    res.status(400).json({
      error: {
        code: 'INVALID_REPORT_TYPE',
        message: `Unsupported report type: ${reportType}`,
        correlationId: req.correlationId,
      },
    });
    return;
  }

  const header = ['reportType', 'metric', 'value', 'unit', 'provenance', 'orgId', 'outletId', 'generatedAt']
    .map(escapeCsvCell)
    .join(',');
  const row = [
    reportType,
    'data_completeness',
    '0',
    'percent',
    'awaiting_live_source',
    req.owner?.orgId ?? '',
    req.owner?.outletId ?? '',
    new Date().toISOString(),
  ]
    .map(escapeCsvCell)
    .join(',');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${reportType}.csv"`);
  res.status(200).send(`${header}\n${row}\n`);
});

automationRouter.get('/intelligence/alerts', (req, res) => {
  res.status(200).json({
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
    unreadCount: 0,
    alerts: [],
    correlationId: req.correlationId,
  });
});
