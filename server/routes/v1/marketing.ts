import { Router } from 'express';
import { daysUntilOpeningIst } from '../../../shared/marketing/marketingEngine.js';
import { resolveIstDateRange } from '../../../shared/utils/dateRange.js';
import { checkAiRouterReadiness } from '../../integrations/aiRouter.js';
import { checkGa4Readiness } from '../../integrations/ga4.js';
import { checkGoogleBusinessReadiness } from '../../integrations/googleBusiness.js';
import { checkMetaReadiness, fetchMetaSocial } from '../../integrations/meta.js';
import { checkWebsiteAdapterReadiness } from '../../integrations/websiteAdapter.js';
import { checkWhatsAppReadiness } from '../../integrations/whatsapp.js';
import { requireOwnerAuth } from '../../middleware/auth.js';

export const marketingRouter = Router();

marketingRouter.use('/intelligence/marketing', requireOwnerAuth);
marketingRouter.use('/intelligence/competitors', requireOwnerAuth);

marketingRouter.get('/intelligence/marketing', async (req, res) => {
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

  const social = await fetchMetaSocial(resolvedRange);
  const baseMeta = checkMetaReadiness();
  const meta = social.facebook.status.status === 'connected' && social.instagram.status.status === 'connected'
    ? { status: 'connected' as const, configured: true, details: 'Facebook and Instagram API reads succeeded.' }
    : baseMeta;
  const ga4 = checkGa4Readiness();
  const website = checkWebsiteAdapterReadiness();
  const whatsapp = checkWhatsAppReadiness();
  const aiRouter = checkAiRouterReadiness();

  res.status(200).json({
    range: resolvedRange,
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
    dataState: meta.status === 'connected' ? 'ready' : 'disconnected',
    openingCountdownDays: daysUntilOpeningIst(),
    sources: { meta, ga4, website, whatsapp, aiRouter },
    social,
    overview: {
      totalReach: null,
      engagementRatePercent: null,
      spendPaise: null,
      cpaPaise: null,
      roas: null,
      roiPercent: null,
    },
    campaigns: [],
    contentCalendar: [],
    qrCampaigns: [],
    aiRecommendations: [],
    correlationId: req.correlationId,
  });
});

marketingRouter.get('/intelligence/competitors', (req, res) => {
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
  const aiRouter = checkAiRouterReadiness();

  res.status(200).json({
    range: resolvedRange,
    corridor: 'Valayapatty, Namakkal & Trichy Road',
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
    dataState: gbp.status === 'connected' ? 'ready' : 'disconnected',
    sources: { gbp, aiRouter },
    competitors: [],
    pricingComparison: [],
    reviewsAndSentiment: [],
    opportunities: [],
    alerts: [],
    correlationId: req.correlationId,
  });
});
