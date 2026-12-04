import { Router } from 'express';
import {
  APPROVED_GROWTH_DISCIPLINES,
  type DisciplineReport,
} from '../../../shared/growth/digitalGrowthEngine.js';
import { resolveIstDateRange } from '../../../shared/utils/dateRange.js';
import { checkAiRouterReadiness } from '../../integrations/aiRouter.js';
import { checkGa4Readiness } from '../../integrations/ga4.js';
import { checkGoogleBusinessReadiness } from '../../integrations/googleBusiness.js';
import { checkMetaReadiness } from '../../integrations/meta.js';
import { checkWebsiteAdapterReadiness } from '../../integrations/websiteAdapter.js';
import { requireOwnerAuth } from '../../middleware/auth.js';

export const growthRouter = Router();

growthRouter.use('/intelligence/digital-growth', requireOwnerAuth);

growthRouter.get('/intelligence/digital-growth', (req, res) => {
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

  const gbp = checkGoogleBusinessReadiness();
  const ga4 = checkGa4Readiness();
  const meta = checkMetaReadiness();
  const website = checkWebsiteAdapterReadiness();
  const aiRouter = checkAiRouterReadiness();

  const disciplines: DisciplineReport[] = APPROVED_GROWTH_DISCIPLINES.map((d) => ({
    code: d.code,
    name: d.name,
    tab: d.tab,
    status: 'disconnected',
    score: null,
    previousPeriodDelta: null,
    sourceAttribution: '96degree.co.in / GBP / GA4 / Meta',
    issues: [],
    recommendations: [],
    checklist: [],
    lastSyncedAt: null,
    dataCompletenessPercent: 0,
  }));

  res.status(200).json({
    range: resolvedRange,
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
    dataState: 'disconnected',
    compositeScore: null,
    sources: { gbp, ga4, meta, website, aiRouter },
    localQueries: [
      'வளையப்பட்டியில் நல்ல காபி',
      'நாமக்கல் பில்டர் காபி',
      'Best coffee near Valayapatty',
      'Karupatti coffee near Namakkal',
    ],
    disciplines,
    correlationId: req.correlationId,
  });
});
