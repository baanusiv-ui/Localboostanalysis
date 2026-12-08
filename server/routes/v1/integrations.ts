import crypto from 'node:crypto';
import { Router } from 'express';
import { checkAiRouterReadiness } from '../../integrations/aiRouter.js';
import { checkFirebaseAdminReadiness } from '../../integrations/firebaseAdmin.js';
import { checkGa4Readiness } from '../../integrations/ga4.js';
import { checkGoogleBusinessReadiness } from '../../integrations/googleBusiness.js';
import { checkMakeEu2Readiness } from '../../integrations/makeEu2.js';
import { performPosHandshake } from '../../integrations/posAdapter.js';
import { requireOwnerAuth } from '../../middleware/auth.js';

export type IntegrationLiveStatus =
  | 'connected'
  | 'degraded'
  | 'not_configured'
  | 'disconnected'
  | 'checking'
  | 'on_hold'
  | 'excluded';

export interface IntegrationStatusRecord {
  id: string;
  name: string;
  configured: boolean;
  status: IntegrationLiveStatus;
  lastVerifiedAt: string;
  lastSyncedAt: string | null;
  latencyMs: number | null;
  diagnostic: string;
  recommendedAction: string | null;
}

export const integrationsStatusRouter = Router();

integrationsStatusRouter.use('/intelligence/integrations', requireOwnerAuth);

async function checkMetaAsset(
  id: string,
  name: string,
  assetId: string,
  fields: string,
  token: string,
  appSecret: string,
): Promise<IntegrationStatusRecord> {
  const now = new Date().toISOString();
  if (!token || !assetId) {
    return {
      id,
      name,
      configured: false,
      status: 'not_configured',
      lastVerifiedAt: now,
      lastSyncedAt: null,
      latencyMs: null,
      diagnostic: 'Meta access token or asset ID is not configured.',
      recommendedAction: 'Set META_ACCESS_TOKEN and asset ID in environment variables.',
    };
  }

  const start = Date.now();
  try {
    const proof = appSecret
      ? `&appsecret_proof=${crypto.createHmac('sha256', appSecret).update(token).digest('hex')}`
      : '';
    const version = (process.env['META_GRAPH_API_VERSION'] ?? 'v21.0').trim();
    const url = `https://graph.facebook.com/${version}/${assetId}?fields=${fields}${proof}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    });
    const latencyMs = Date.now() - start;

    if (!res.ok) {
      return {
        id,
        name,
        configured: true,
        status: 'degraded',
        lastVerifiedAt: now,
        lastSyncedAt: null,
        latencyMs,
        diagnostic: `Meta Graph API returned HTTP ${res.status}.`,
        recommendedAction: 'Verify token permissions and asset assignment in Meta Business Settings.',
      };
    }

    return {
      id,
      name,
      configured: true,
      status: 'connected',
      lastVerifiedAt: now,
      lastSyncedAt: now,
      latencyMs,
      diagnostic: 'Authenticated Graph API verification succeeded.',
      recommendedAction: null,
    };
  } catch (err) {
    return {
      id,
      name,
      configured: true,
      status: 'disconnected',
      lastVerifiedAt: now,
      lastSyncedAt: null,
      latencyMs: Date.now() - start,
      diagnostic: err instanceof Error ? err.message : 'Meta Graph API request failed.',
      recommendedAction: 'Check network connectivity and Meta Graph API status.',
    };
  }
}

integrationsStatusRouter.get('/intelligence/integrations/status', async (req, res) => {
  const now = new Date().toISOString();
  const fb = checkFirebaseAdminReadiness();
  const aiRouter = checkAiRouterReadiness();
  const makeEu2 = checkMakeEu2Readiness();
  const gbp = checkGoogleBusinessReadiness();
  const ga4 = checkGa4Readiness();

  const posStart = Date.now();
  const posRes = await performPosHandshake().catch(() => ({
    ok: false,
    status: 503,
    error: 'POS handshake failed.',
  }));
  const posLatency = Date.now() - posStart;

  const metaToken = (process.env['META_ACCESS_TOKEN'] ?? '').trim();
  const metaSecret = (process.env['META_APP_SECRET'] ?? '').trim();
  const metaBizId = (process.env['META_BUSINESS_ID'] ?? '1220162205109484').trim();
  const fbPageId = (process.env['META_FACEBOOK_PAGE_ID'] ?? '1461618607026081').trim();
  const igUserId = (process.env['META_INSTAGRAM_USER_ID'] ?? '17841447844527005').trim();

  const [metaBiz, fbPage, igAccount] = await Promise.all([
    checkMetaAsset('meta_business', 'Meta Business Portfolio', metaBizId, 'id,name', metaToken, metaSecret),
    checkMetaAsset('facebook_page', 'Facebook Page', fbPageId, 'id,name,followers_count', metaToken, metaSecret),
    checkMetaAsset('instagram', 'Instagram (@paanagam.cafe)', igUserId, 'id,username,followers_count,media_count', metaToken, metaSecret),
  ]);

  const integrations: IntegrationStatusRecord[] = [
    {
      id: 'firebase',
      name: 'Firebase (Auth & Firestore)',
      configured: fb.configured,
      status: fb.status === 'connected' ? 'connected' : fb.configured ? 'degraded' : 'not_configured',
      lastVerifiedAt: now,
      lastSyncedAt: fb.status === 'connected' ? now : null,
      latencyMs: null,
      diagnostic: fb.details,
      recommendedAction: fb.status === 'connected' ? null : 'Configure Firebase Admin credentials.',
    },
    {
      id: 'pos',
      name: 'Paanagam AI POS (Read-Only)',
      configured: Boolean((process.env['POS_API_BASE_URL'] ?? '').trim() && (process.env['INTELLIGENCE_HMAC_SECRET'] ?? '').trim()),
      status: posRes.ok ? 'connected' : posRes.status === 503 ? 'not_configured' : 'disconnected',
      lastVerifiedAt: now,
      lastSyncedAt: posRes.ok ? now : null,
      latencyMs: posLatency,
      diagnostic: posRes.ok ? 'Authenticated read-only POS handshake succeeded.' : (posRes.error ?? 'POS handshake failed.'),
      recommendedAction: posRes.ok ? null : 'Verify POS_API_BASE_URL and INTELLIGENCE_HMAC_SECRET.',
    },
    metaBiz,
    fbPage,
    igAccount,
    {
      id: 'meta_ads',
      name: 'Meta Ads',
      configured: false,
      status: 'on_hold',
      lastVerifiedAt: now,
      lastSyncedAt: null,
      latencyMs: null,
      diagnostic: 'Intentionally on hold per approved scope.',
      recommendedAction: null,
    },
    {
      id: 'whatsapp',
      name: 'WhatsApp Business',
      configured: false,
      status: 'on_hold',
      lastVerifiedAt: now,
      lastSyncedAt: null,
      latencyMs: null,
      diagnostic: 'Intentionally on hold per approved scope.',
      recommendedAction: null,
    },
    {
      id: 'website',
      name: 'Paanagam Website (96degree.co.in)',
      configured: false,
      status: 'excluded',
      lastVerifiedAt: now,
      lastSyncedAt: null,
      latencyMs: null,
      diagnostic: 'Excluded from current scope.',
      recommendedAction: null,
    },
    {
      id: 'gbp',
      name: 'Google Business Profile',
      configured: gbp.configured,
      status: gbp.configured ? 'degraded' : 'not_configured',
      lastVerifiedAt: now,
      lastSyncedAt: null,
      latencyMs: null,
      diagnostic: gbp.details,
      recommendedAction: 'Complete OAuth token grant.',
    },
    {
      id: 'ga4',
      name: 'Google Analytics 4',
      configured: ga4.configured,
      status: ga4.configured ? 'degraded' : 'not_configured',
      lastVerifiedAt: now,
      lastSyncedAt: null,
      latencyMs: null,
      diagnostic: ga4.details,
      recommendedAction: 'Set GA4_PROPERTY_ID.',
    },
    {
      id: 'airouter',
      name: 'AIRouter',
      configured: aiRouter.configured,
      status: aiRouter.configured ? 'degraded' : 'not_configured',
      lastVerifiedAt: now,
      lastSyncedAt: null,
      latencyMs: null,
      diagnostic: aiRouter.details,
      recommendedAction: 'Set AIROUTER_API_KEY and AIROUTER_BASE_URL.',
    },
    {
      id: 'make_eu2',
      name: 'Make EU2',
      configured: makeEu2.configured,
      status: makeEu2.configured ? 'degraded' : 'not_configured',
      lastVerifiedAt: now,
      lastSyncedAt: null,
      latencyMs: null,
      diagnostic: makeEu2.details,
      recommendedAction: 'Set MAKE_EU2_WEBHOOK_URL.',
    },
  ];

  res.status(200).json({
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
    checkedAt: now,
    integrations,
    correlationId: req.correlationId,
  });
});
