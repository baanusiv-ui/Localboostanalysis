import { Router } from 'express';
import { REPORT_TYPES } from '../../../shared/automation/automationEngine.js';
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

automationRouter.get('/intelligence/alerts', (req, res) => {
  res.status(200).json({
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
    unreadCount: 0,
    alerts: [],
    correlationId: req.correlationId,
  });
});
