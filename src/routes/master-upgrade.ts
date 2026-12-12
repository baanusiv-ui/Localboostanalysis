import { deduplicatePosSummaries } from '../lib/posSummaryDedup.ts';
import { Router, type Response } from 'express';
import {
  requireAuth,
  requireRole,
  verifyRestaurantTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import { getDoc, nextNumericId, patchDoc, queryCollection, setDoc } from '../db/firestore-rest.ts';
import { decryptCredential } from '../lib/crypto.ts';
import {
  NAMAKKAL_MARKET_META_CONFIG,
  PAANAGAM_WHATSAPP_CONFIG,
  resolveWhatsappGraphApiVersion,
  resolveWhatsappPhoneId,
} from '../config/metaWhatsappConfig.ts';
import {
  buildRestoreDiffPreview,
  collectTenantSnapshotFromFirestore,
  createEncryptedFirestoreBackup,
  createFirestoreRestoreAdapter,
  DEFAULT_RETENTION_POLICY,
  decryptAndVerifyBackupEnvelope,
  downloadGoogleDriveBackupFile,
  executeSafeTestDataCleanup,
  executeStagedRestore,
  listBackupManifests,
  listGoogleDriveBackupFiles,
  scanTestDataForRestaurant,
  stripSensitiveFields,
  type BackupRetentionPolicy,
  type EncryptedBackupEnvelope,
} from '../services/encrypted-backup-service.ts';
import {
  enqueuePublishingJob,
  getMasterSchedulerHeartbeat,
  inspectConnectedServices,
  listPublishingJobs,
  runSafeSelfRepair,
  runSystemHealthDiagnostics,
} from '../services/self-healing-service.ts';
import {
  generatePaanagamDailyBriefing,
  PAANAGAM_GEMINI_IMAGE_MODEL,
  PAANAGAM_GEMINI_TEXT_MODEL,
} from '../services/paanagam-gemini-intelligence.ts';
import {
  discoverAIRouterModelsDetailed,
  getAIRouterBaseUrl,
  probeAIRouterConnection,
  resolveAIRouterApiKey,
} from '../services/airouter-provider.ts';
import {
  getRestaurantAiConfig,
  healthCheck as runAiHealthCheck,
  updateRestaurantAiConfig,
  type AiProviderName,
} from '../services/ai-provider.ts';
import { getInMemoryHubTelemetryState } from '../services/hub-telemetry-service.ts';
import {
  approveProposalForPublish,
  assertProposalOwnerApprovedForPublish,
  createNewMenuProposalRecord,
  dispatchProposalToSop,
  generateGeminiNewMenuProposals,
  getNewMenuProposal,
  listNewMenuProposals,
  markProposalPublished,
  recordSopBomVerification,
  updateTrialPerformance,
} from '../services/new-menu-lab-service.ts';
import { computeGrowthScorecard } from '../services/growth-scorecard.ts';
import {
  auditLoggingService,
  type AuditActorType,
  type AuditCategory,
  type AuditOutcome,
} from '../services/audit-logging-service.ts';
import {
  PBOS_FIRESTORE_COLLECTIONS,
  resolvePbosPersistenceAdapter,
} from '../services/pbos-firestore-store.ts';

export const masterUpgradeRouter = Router();

export interface AppPreferencesDoc {
  id: 'default';
  restaurantId: number;
  ownerUid: string;
  theme: 'light' | 'dark';
  aiLanguage: 'bilingual' | 'tamil' | 'english';
  openingDateIso: string | null;
  backupScheduleIst: string; // e.g. '02:00'
  autoBackupEnabled: boolean;
  retentionPolicy: BackupRetentionPolicy;
  updatedAt: string;
}

const DEFAULT_PREFERENCES = (restaurantId: number, ownerUid: string): AppPreferencesDoc => ({
  id: 'default',
  restaurantId,
  ownerUid,
  theme: 'light',
  aiLanguage: 'bilingual',
  openingDateIso: null,
  backupScheduleIst: '02:00',
  autoBackupEnabled: true,
  retentionPolicy: { ...DEFAULT_RETENTION_POLICY },
  updatedAt: new Date().toISOString(),
});

async function verifyMasterOwner(
  req: AuthRequest,
  res: Response
): Promise<{
  restaurantId: number;
  organisationId: number;
  restaurant: Record<string, any>;
  ownerUid: string;
  ownerEmail: string;
  idToken: string;
} | null> {
  const restaurantId = Number(req.params.restaurantId);
  if (!Number.isFinite(restaurantId) || restaurantId <= 0) {
    res.status(400).json({ error: 'Invalid restaurantId.' });
    return null;
  }
  const uid = req.user?.uid;
  const token = req.idToken;
  if (!uid || !token || !req.organisationId) {
    res.status(401).json({ error: 'Authentication required.' });
    return null;
  }
  if (req.memberRole !== 'owner' && req.memberRole !== 'administrator') {
    res.status(403).json({ error: 'Owner or administrator authorization required.' });
    return null;
  }
  const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId, token);
  if (!restaurant || restaurant.ownerUid !== uid) {
    res.status(403).json({ error: 'Restaurant ownership verification failed.' });
    return null;
  }
  return {
    restaurantId,
    organisationId: req.organisationId,
    restaurant,
    ownerUid: uid,
    ownerEmail: req.user?.email || '',
    idToken: token,
  };
}

function resolveDateRangeWindow(
  rangeParam: string,
  fromParam?: string,
  toParam?: string
): { rangeKey: string; label: string; startMs: number; endMs: number; days: number } {
  const now = new Date();
  const endMs = toParam && !Number.isNaN(Date.parse(toParam)) ? Date.parse(toParam) : now.getTime();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  switch (rangeParam) {
    case 'today':
      return { rangeKey: 'today', label: 'Today', startMs: startOfToday, endMs: now.getTime(), days: 1 };
    case 'yesterday':
      return {
        rangeKey: 'yesterday',
        label: 'Yesterday',
        startMs: startOfToday - 24 * 60 * 60 * 1000,
        endMs: startOfToday - 1,
        days: 1,
      };
    case '7d':
      return {
        rangeKey: '7d',
        label: 'Last 7 Days',
        startMs: now.getTime() - 7 * 24 * 60 * 60 * 1000,
        endMs: now.getTime(),
        days: 7,
      };
    case '90d':
      return {
        rangeKey: '90d',
        label: 'Last 90 Days',
        startMs: now.getTime() - 90 * 24 * 60 * 60 * 1000,
        endMs: now.getTime(),
        days: 90,
      };
    case 'custom': {
      const startMs =
        fromParam && !Number.isNaN(Date.parse(fromParam))
          ? Date.parse(fromParam)
          : endMs - 30 * 24 * 60 * 60 * 1000;
      const days = Math.max(1, Math.ceil((endMs - startMs) / (24 * 60 * 60 * 1000)));
      return { rangeKey: 'custom', label: `Custom (${days}d)`, startMs, endMs, days };
    }
    case '30d':
    default:
      return {
        rangeKey: '30d',
        label: 'Last 30 Days',
        startMs: now.getTime() - 30 * 24 * 60 * 60 * 1000,
        endMs: now.getTime(),
        days: 30,
      };
  }
}

function getDocTimestampMs(doc: Record<string, any>): number | null {
  const candidates = [
    doc.createdAt,
    doc.reviewedAt,
    doc.publishedAt,
    doc.scheduledAtIst,
    doc.timestamp,
    doc.updatedAt,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) {
      const parsed = Date.parse(c);
      if (!Number.isNaN(parsed)) return parsed;
    }
  }
  return null;
}

function extractDriveHeader(req: AuthRequest): string | null {
  const raw = req.header('x-google-drive-token') || '';
  const trimmed = raw.trim();
  return trimmed.length > 20 ? trimmed : null;
}

// ============================================================================
// 1. Master Dashboard Overview & Live Telemetry
// ============================================================================
masterUpgradeRouter.get(
  '/restaurants/:restaurantId/master/dashboard',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const range = resolveDateRangeWindow(
        String(req.query.range || '30d'),
        typeof req.query.from === 'string' ? req.query.from : undefined,
        typeof req.query.to === 'string' ? req.query.to : undefined
      );

      const driveToken = extractDriveHeader(req);
      const pbosAdapter = resolvePbosPersistenceAdapter(ctx.idToken);
      const [
        preferencesDoc,
        reviews,
        responderReviews,
        responderReplies,
        campaigns,
        whatsappMessages,
        menuItems,
        publishingJobs,
        backups,
        services,
        googleProfiles,
        seoKeywords,
        growthAudits,
        posSalesSummariesRaw,
        pbosOrdersRaw,
      ] = await Promise.all([
        getDoc<AppPreferencesDoc>(
          `restaurants/${ctx.restaurantId}/appPreferences/default`,
          ctx.idToken
        ).catch(() => null),
        queryCollection<Record<string, any>>(`restaurants/${ctx.restaurantId}`, 'reviews', [], ctx.idToken).catch(() => []),
        queryCollection<Record<string, any>>(`restaurants/${ctx.restaurantId}`, 'reviewResponderReviews', [], ctx.idToken).catch(() => []),
        queryCollection<Record<string, any>>(`restaurants/${ctx.restaurantId}`, 'reviewResponderReplies', [], ctx.idToken).catch(() => []),
        queryCollection<Record<string, any>>(`restaurants/${ctx.restaurantId}`, 'campaigns', [], ctx.idToken).catch(() => []),
        queryCollection<Record<string, any>>(`restaurants/${ctx.restaurantId}`, 'whatsappMessages', [], ctx.idToken).catch(() => []),
        queryCollection<Record<string, any>>(`restaurants/${ctx.restaurantId}`, 'menuItems', [], ctx.idToken).catch(() => []),
        listPublishingJobs(ctx.restaurantId, ctx.idToken),
        listBackupManifests(ctx.restaurantId, ctx.idToken),
        inspectConnectedServices({
          restaurantId: ctx.restaurantId,
          organisationId: ctx.organisationId,
          idToken: ctx.idToken,
          googleDriveConnected: Boolean(driveToken),
        }),
        queryCollection<Record<string, any>>(`restaurants/${ctx.restaurantId}`, 'googleProfiles', [], ctx.idToken).catch(() => []),
        queryCollection<Record<string, any>>(`restaurants/${ctx.restaurantId}`, 'keywords', [], ctx.idToken).catch(() => []),
        pbosAdapter
          .queryDocs<Record<string, any>>(PBOS_FIRESTORE_COLLECTIONS.growthAudits)
          .catch(() => []),
        queryCollection<Record<string, any>>(
          `restaurants/${ctx.restaurantId}`,
          'posSalesSummaries',
          [],
          ctx.idToken
        ).catch(() => []),
        pbosAdapter
          .queryDocs<Record<string, any>>(PBOS_FIRESTORE_COLLECTIONS.orders)
          .catch(() => []),
      ]);

      const posTelemetry = getInMemoryHubTelemetryState(ctx.restaurantId);
      const latestPosMetrics = posTelemetry?.latestUpdate?.metrics as Record<string, any> | undefined;
      const openRecommendations = await queryCollection<Record<string, any>>(
        `restaurants/${ctx.restaurantId}`,
        'recommendations',
        [],
        ctx.idToken
      ).catch(() => []);
      const prefs = preferencesDoc || DEFAULT_PREFERENCES(ctx.restaurantId, ctx.ownerUid);

      // Merge reviews safely without double-counting
      const combinedReviews = [
        ...reviews.map((r) => ({
          id: String(r.id || r.externalId || ''),
          rating: Number(r.rating || r.starRating || 0),
          source: String(r.source || 'google'),
          text: String(r.comment || r.reviewText || r.text || ''),
          author: String(r.reviewerName || r.authorName || 'Guest'),
          createdAt: String(r.reviewedAt || r.createdAt || ''),
        })),
        ...responderReviews.map((r) => ({
          id: String(r.id || r.externalReviewId || ''),
          rating: Number(r.starRating || r.rating || 0),
          source: String(r.source || 'google'),
          text: String(r.reviewText || ''),
          author: String(r.reviewerName || 'Guest'),
          createdAt: String(r.reviewedAt || r.createdAt || ''),
        })),
      ];

      const inRangeReviews = combinedReviews.filter((r) => {
        const ts = r.createdAt ? Date.parse(r.createdAt) : NaN;
        if (Number.isNaN(ts)) return true;
        return ts >= range.startMs && ts <= range.endMs;
      });

      const ratedReviews = combinedReviews.filter((r) => r.rating > 0);
      const avgRating =
        ratedReviews.length > 0
          ? Number(
              (ratedReviews.reduce((acc, r) => acc + r.rating, 0) / ratedReviews.length).toFixed(2)
            )
          : null;

      const positiveCount = inRangeReviews.filter((r) => r.rating >= 4).length;
      const neutralCount = inRangeReviews.filter((r) => r.rating === 3).length;
      const negativeCount = inRangeReviews.filter((r) => r.rating > 0 && r.rating <= 2).length;

      const pendingReplyDrafts = responderReplies.filter(
        (rep) => rep.status === 'pending_approval' || rep.status === 'manual_paste_required'
      ).length;

      const inRangeCampaigns = campaigns.filter((c) => {
        const ts = getDocTimestampMs(c);
        return ts === null || (ts >= range.startMs && ts <= range.endMs);
      });
      const publishedCampaigns = inRangeCampaigns.filter(
        (c) => String(c.status || '').toLowerCase() === 'published'
      ).length;

      const inRangeWhatsapp = whatsappMessages.filter((m) => {
        const ts = getDocTimestampMs(m);
        return ts === null || (ts >= range.startMs && ts <= range.endMs);
      });
      const unreadWhatsapp = inRangeWhatsapp.filter(
        (m) => m.direction === 'inbound' && !m.repliedAt
      ).length;

      // Build daily trend buckets strictly from verified timestamps (never fabricated)
      const dayBuckets = new Map<
        string,
        { date: string; reviews: number; campaigns: number; whatsapp: number }
      >();
      const bucketDays = Math.min(range.days, 30);
      for (let i = bucketDays - 1; i >= 0; i--) {
        const d = new Date(range.endMs - i * 24 * 60 * 60 * 1000);
        const key = d.toISOString().slice(0, 10);
        dayBuckets.set(key, { date: key, reviews: 0, campaigns: 0, whatsapp: 0 });
      }
      for (const r of inRangeReviews) {
        const key = r.createdAt ? r.createdAt.slice(0, 10) : '';
        const b = dayBuckets.get(key);
        if (b) b.reviews++;
      }
      for (const c of inRangeCampaigns) {
        const ts = getDocTimestampMs(c);
        const key = ts ? new Date(ts).toISOString().slice(0, 10) : '';
        const b = dayBuckets.get(key);
        if (b) b.campaigns++;
      }
      for (const m of inRangeWhatsapp) {
        const ts = getDocTimestampMs(m);
        const key = ts ? new Date(ts).toISOString().slice(0, 10) : '';
        const b = dayBuckets.get(key);
        if (b) b.whatsapp++;
      }

      const gbpSvc = services.find((s) => s.provider === 'google_business_profile');
      const fbSvc = services.find((s) => s.provider === 'meta_facebook');
      const igSvc = services.find((s) => s.provider === 'meta_instagram');
      const waSvc = services.find((s) => s.provider === 'whatsapp_cloud_api');

      const completenessFields = [
        ctx.restaurant.name,
        ctx.restaurant.address,
        ctx.restaurant.phone,
        ctx.restaurant.cuisine || ctx.restaurant.category,
        ctx.restaurant.openingHours,
        ctx.restaurant.googleMapsUrl,
        gbpSvc?.state === 'CONNECTED',
        fbSvc?.state === 'CONNECTED',
      ];
      const completenessScore = Math.round(
        (completenessFields.filter(Boolean).length / completenessFields.length) * 100
      );

      const latestReview = [...combinedReviews]
        .filter((r) => r.text)
        .sort((a, b) => Date.parse(b.createdAt || '0') - Date.parse(a.createdAt || '0'))[0] || null;

      const verifiedBackups = backups.filter((b) => b.verified);
      const latestBackup = verifiedBackups[0] || null;

      let openingCountdownDays: number | null = null;
      if (prefs.openingDateIso) {
        const diffMs = Date.parse(prefs.openingDateIso) - Date.now();
        if (!Number.isNaN(diffMs)) {
          openingCountdownDays = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
        }
      }

      const primaryGoogleProfile = googleProfiles[0] || null;
      const gbpProfileCompleteness =
        typeof primaryGoogleProfile?.completenessScore === 'number'
          ? primaryGoogleProfile.completenessScore
          : completenessScore;

      const parsedKeywordScores = seoKeywords
        .map((k) => Number(k.opportunityScore))
        .filter((n) => Number.isFinite(n) && n > 0);
      const avgKeywordOpportunityScore =
        parsedKeywordScores.length > 0
          ? parsedKeywordScores.reduce((a, b) => a + b, 0) / parsedKeywordScores.length
          : null;

      const normalizedAudits = growthAudits
        .map((row) => {
          const d = row.data || {};
          const rawScore =
            typeof d.overallScore === 'number'
              ? d.overallScore
              : typeof d.scores?.overall === 'number'
                ? d.scores.overall
                : typeof d.seoScore === 'number'
                  ? d.seoScore
                  : null;
          return {
            createdAt: String(d.createdAt || d.auditedAt || d.updatedAt || ''),
            overallScore: rawScore,
            technicalScore:
              typeof d.scores?.technicalSeo === 'number' ? d.scores.technicalSeo : null,
          };
        })
        .filter((a) => a.overallScore !== null);

      const growthScorecard = computeGrowthScorecard({
        googleBusiness: {
          connected: gbpSvc?.state === 'CONNECTED',
          profileExists: Boolean(primaryGoogleProfile || ctx.restaurant.googleMapsUrl),
          completenessScore:
            gbpSvc?.state === 'CONNECTED' || primaryGoogleProfile ? gbpProfileCompleteness : null,
          profileViews: gbpSvc?.state === 'CONNECTED' ? (ctx.restaurant.gbpViews ?? null) : null,
          directionRequests:
            gbpSvc?.state === 'CONNECTED' ? (ctx.restaurant.gbpDirections ?? null) : null,
          callClicks: gbpSvc?.state === 'CONNECTED' ? (ctx.restaurant.gbpCalls ?? null) : null,
          lastSyncAt:
            primaryGoogleProfile?.lastAuditAt ||
            gbpSvc?.lastVerifiedAt ||
            null,
        },
        reviews: {
          averageRating: avgRating,
          ratedReviewsCount: ratedReviews.length,
          positiveCount,
          totalInRangeCount: inRangeReviews.length,
          pendingReplyDrafts,
          datedReviews: inRangeReviews
            .filter((r) => r.rating > 0 && r.createdAt)
            .map((r) => ({ date: r.createdAt, rating: r.rating })),
          lastReviewAt: latestReview?.createdAt || null,
        },
        seo: {
          audits: normalizedAudits,
          trackedKeywordsCount: seoKeywords.length,
          avgKeywordOpportunityScore,
        },
      });

      res.json({
        generatedAt: new Date().toISOString(),
        range,
        preferences: prefs,
        openingCountdownDays,
        growthScorecard,
        placeCard: {
          restaurantId: ctx.restaurantId,
          name: String(ctx.restaurant.name || 'Paanagam Café'),
          logoUrl: '/src/assets/images/restaurant_brand_mark_1794876830447.jpg',
          address: String(ctx.restaurant.address || ctx.restaurant.city || 'Address not set'),
          city: String(ctx.restaurant.city || ''),
          category: String(ctx.restaurant.cuisine || ctx.restaurant.category || 'South Indian Café & Traditional Beverages'),
          phone: String(ctx.restaurant.phone || ''),
          openingHours: String(ctx.restaurant.openingHours || 'Not set'),
          googleMapsUrl: String(ctx.restaurant.googleMapsUrl || ''),
          facebookUrl: String(ctx.restaurant.facebookUrl || ''),
          instagramUrl: String(ctx.restaurant.instagramUrl || ''),
          whatsappConnected: waSvc?.state === 'CONNECTED',
          googleConnected: gbpSvc?.state === 'CONNECTED',
          googleRating: avgRating,
          googleReviewCount: ratedReviews.length > 0 ? ratedReviews.length : null,
          latestReview: latestReview
            ? {
                author: latestReview.author,
                rating: latestReview.rating,
                source: latestReview.source,
                text: latestReview.text.slice(0, 180),
                createdAt: latestReview.createdAt,
              }
            : null,
          completenessScore,
          visibilityMetrics: {
            profileViews: gbpSvc?.state === 'CONNECTED' ? (ctx.restaurant.gbpViews ?? null) : null,
            directionRequests: gbpSvc?.state === 'CONNECTED' ? (ctx.restaurant.gbpDirections ?? null) : null,
            callClicks: gbpSvc?.state === 'CONNECTED' ? (ctx.restaurant.gbpCalls ?? null) : null,
            statusLabel: gbpSvc?.state === 'CONNECTED' ? 'Awaiting Sync' : 'Not Available',
          },
        },
        kpis: {
          googleRating: avgRating,
          totalReviews: combinedReviews.length,
          reviewsInRange: inRangeReviews.length,
          pendingReplyDrafts,
          publishedCampaigns,
          scheduledPosts: publishingJobs.filter((j) => j.status === 'scheduled' || j.status === 'queued').length,
          whatsappConversations: inRangeWhatsapp.length,
          unreadWhatsapp,
          menuItemsCount: menuItems.length,
          connectedServicesCount: services.filter((s) => s.state === 'CONNECTED').length,
          totalServicesCount: services.length,
          verifiedBackupsCount: verifiedBackups.length,
          lastBackupAt: latestBackup?.createdAt || null,
        },
        sentimentBreakdown: [
          { name: 'Positive (4-5★)', value: positiveCount, fill: '#2E7D5B' },
          { name: 'Neutral (3★)', value: neutralCount, fill: '#D6A437' },
          { name: 'Negative (1-2★)', value: negativeCount, fill: '#C66A32' },
        ],
        channelComparison: [
          {
            channel: 'Google Business',
            status: gbpSvc?.state || 'DISCONNECTED',
            activity: inRangeReviews.filter((r) => r.source.toLowerCase().includes('google')).length,
          },
          {
            channel: 'Facebook',
            status: fbSvc?.state || 'DISCONNECTED',
            activity: inRangeReviews.filter((r) => r.source.toLowerCase().includes('facebook') || r.source.toLowerCase().includes('meta')).length,
          },
          {
            channel: 'Instagram',
            status: igSvc?.state || 'DISCONNECTED',
            activity: inRangeCampaigns.filter((c) => String(c.channel || '').toLowerCase().includes('insta')).length,
          },
          {
            channel: 'WhatsApp',
            status: waSvc?.state || 'DISCONNECTED',
            activity: inRangeWhatsapp.length,
          },
        ],
        dailyTrendSeries: Array.from(dayBuckets.values()),
        posSalesSummaries: (() => {
          const byDate = new Map<
            string,
            {
              id: number;
              restaurantId: number;
              periodDate: string;
              periodType: 'daily';
              orderCount: number;
              grossSales: number;
              netSales: number;
              avgOrderValue: number;
              dedupeKey: string;
              sourceProvider: string;
              syncedAt: string;
            }
          >();
          let syntheticId = 1;
          const nowIso = new Date().toISOString();

          for (const raw of deduplicatePosSummaries(posSalesSummariesRaw)) {
            const periodDate = String(raw.periodDate || raw.date || '').trim().slice(0, 10);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(periodDate)) continue;
            const orderCount = Math.max(0, Math.round(Number(raw.orderCount || 0)));
            const grossSales = Math.max(0, Number(raw.grossSales || 0));
            const netRaw = Number(raw.netSales);
            const netSales = Math.max(0, raw.netSales != null && Number.isFinite(netRaw) && netRaw >= 0 ? netRaw : grossSales);
            if (orderCount === 0 && netSales === 0) continue;
            const prev = byDate.get(periodDate);
            const mergedOrders = (prev?.orderCount || 0) + orderCount;
            const mergedGross = (prev?.grossSales || 0) + grossSales;
            const mergedNet = (prev?.netSales || 0) + netSales;
            const parsedId = Number(raw.id);
            byDate.set(periodDate, {
              id: Number.isFinite(parsedId) && parsedId > 0 ? parsedId : syntheticId++,
              restaurantId: ctx.restaurantId,
              periodDate,
              periodType: 'daily',
              orderCount: mergedOrders,
              grossSales: Math.round(mergedGross * 100) / 100,
              netSales: Math.round(mergedNet * 100) / 100,
              avgOrderValue:
                mergedOrders > 0 ? Math.round((mergedNet / mergedOrders) * 100) / 100 : 0,
              dedupeKey: String(raw.dedupeKey || `pos:${ctx.restaurantId}:${periodDate}`),
              sourceProvider: String(raw.sourceProvider || 'paanagam_pos'),
              syncedAt: String(raw.syncedAt || raw.updatedAt || nowIso),
            });
          }

          // Backfill any dates present in PBOS orders that are not yet in posSalesSummaries
          const pbosByDate = new Map<string, { orders: number; gross: number; net: number }>();
          for (const ordDoc of pbosOrdersRaw) {
            const ord = (ordDoc?.data ?? ordDoc) as Record<string, any>;
            const status = String(ord.status || '').toLowerCase();
            if (status === 'cancelled' || status === 'void' || status === 'refunded') continue;
            const tsRaw = String(ord.createdAt || ord.orderDate || ord.updatedAt || '');
            const ts = Date.parse(tsRaw);
            if (!Number.isFinite(ts)) continue;
            const istDay = new Date(ts + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
            if (byDate.has(istDay)) continue;
            const total = Math.max(
              0,
              Number(ord.grandTotal ?? ord.totalAmount ?? ord.total ?? ord.netTotal ?? 0)
            );
            const entry = pbosByDate.get(istDay) || { orders: 0, gross: 0, net: 0 };
            entry.orders += 1;
            entry.gross += total;
            entry.net += total;
            pbosByDate.set(istDay, entry);
          }
          for (const [periodDate, agg] of pbosByDate.entries()) {
            byDate.set(periodDate, {
              id: syntheticId++,
              restaurantId: ctx.restaurantId,
              periodDate,
              periodType: 'daily',
              orderCount: agg.orders,
              grossSales: Math.round(agg.gross * 100) / 100,
              netSales: Math.round(agg.net * 100) / 100,
              avgOrderValue:
                agg.orders > 0 ? Math.round((agg.net / agg.orders) * 100) / 100 : 0,
              dedupeKey: `pbos:${ctx.restaurantId}:${periodDate}`,
              sourceProvider: 'pbos_orders',
              syncedAt: nowIso,
            });
          }

          // Include live in-memory POS telemetry for today if not yet persisted
          if (latestPosMetrics) {
            const todayIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000)
              .toISOString()
              .slice(0, 10);
            const liveOrders = Math.max(
              0,
              Math.round(Number(latestPosMetrics.totalOrders ?? latestPosMetrics.orderCount ?? 0))
            );
            const liveSales = Math.max(
              0,
              Number(latestPosMetrics.netSalesInr ?? latestPosMetrics.totalSales ?? 0)
            );
            if (!byDate.has(todayIst) && (liveOrders > 0 || liveSales > 0)) {
              byDate.set(todayIst, {
                id: syntheticId++,
                restaurantId: ctx.restaurantId,
                periodDate: todayIst,
                periodType: 'daily',
                orderCount: liveOrders,
                grossSales: Math.round(liveSales * 100) / 100,
                netSales: Math.round(liveSales * 100) / 100,
                avgOrderValue:
                  liveOrders > 0 ? Math.round((liveSales / liveOrders) * 100) / 100 : 0,
                dedupeKey: `live:${ctx.restaurantId}:${todayIst}`,
                sourceProvider: 'paanagam_pos_live',
                syncedAt: posTelemetry?.lastUpdatedIso || nowIso,
              });
            }
          }

          return Array.from(byDate.values()).sort((a, b) =>
            a.periodDate.localeCompare(b.periodDate)
          );
        })(),
        services,
        posPerformance: latestPosMetrics
          ? {
              available: true,
              source: 'paanagam_pos',
              lastUpdatedAt: posTelemetry?.lastUpdatedIso || null,
              todaySalesInr:
                typeof latestPosMetrics.netSalesInr === 'number'
                  ? latestPosMetrics.netSalesInr
                  : typeof latestPosMetrics.totalSales === 'number'
                    ? latestPosMetrics.totalSales
                    : null,
              todayProfitInr:
                typeof latestPosMetrics.netProfitInr === 'number'
                  ? latestPosMetrics.netProfitInr
                  : typeof latestPosMetrics.netProfit === 'number'
                    ? latestPosMetrics.netProfit
                    : typeof latestPosMetrics.netSalesInr === 'number' &&
                        typeof latestPosMetrics.grossMarginPercent === 'number'
                      ? Math.round((latestPosMetrics.netSalesInr * latestPosMetrics.grossMarginPercent) / 100)
                      : null,
              todayExpensesInr:
                typeof latestPosMetrics.totalExpensesInr === 'number'
                  ? latestPosMetrics.totalExpensesInr
                  : typeof latestPosMetrics.totalExpenses === 'number'
                    ? latestPosMetrics.totalExpenses
                    : null,
              ordersCount:
                typeof latestPosMetrics.totalOrders === 'number'
                  ? latestPosMetrics.totalOrders
                  : typeof latestPosMetrics.orderCount === 'number'
                    ? latestPosMetrics.orderCount
                    : null,
              averageBillInr:
                typeof latestPosMetrics.averageOrderValueInr === 'number'
                  ? latestPosMetrics.averageOrderValueInr
                  : typeof latestPosMetrics.avgOrderValue === 'number'
                    ? latestPosMetrics.avgOrderValue
                    : null,
              foodCostPct:
                typeof latestPosMetrics.foodCostPercent === 'number'
                  ? latestPosMetrics.foodCostPercent
                  : typeof latestPosMetrics.foodCostPct === 'number'
                    ? latestPosMetrics.foodCostPct
                    : null,
              wastageInr:
                typeof latestPosMetrics.wastageValueInr === 'number'
                  ? latestPosMetrics.wastageValueInr
                  : typeof latestPosMetrics.wastageValue === 'number'
                    ? latestPosMetrics.wastageValue
                    : null,
              inventoryAlertsCount:
                typeof latestPosMetrics.inventoryAlertsCount === 'number'
                  ? latestPosMetrics.inventoryAlertsCount
                  : null,
              paymentReconciliationNote:
                typeof latestPosMetrics.paymentReconciliationNote === 'string'
                  ? latestPosMetrics.paymentReconciliationNote
                  : null,
              dailyTargetInr:
                typeof latestPosMetrics.dailyTargetInr === 'number'
                  ? latestPosMetrics.dailyTargetInr
                  : 25000,
            }
          : {
              available: false,
              source: 'paanagam_pos',
              lastUpdatedAt: null,
              todaySalesInr: null,
              todayProfitInr: null,
              todayExpensesInr: null,
              ordersCount: null,
              averageBillInr: null,
              foodCostPct: null,
              wastageInr: null,
              inventoryAlertsCount: null,
              paymentReconciliationNote: null,
              dailyTargetInr: 25000,
            },
        aiRecommendations: openRecommendations
          .filter((r) => String(r.status || 'open') === 'open')
          .slice(0, 4)
          .map((r) => {
            const priority = String(r.priority || 'P2');
            const category = String(r.category || 'Operations');
            const text = String(r.recommendedAction || r.opportunity || '').trim();
            return text ? `[${priority} · ${category}] ${text}` : '';
          })
          .filter(Boolean),
        growthOpportunity: {
          title: latestPosMetrics && (latestPosMetrics.netSalesInr || latestPosMetrics.totalSales || 0) > 0 
            ? 'Verified POS Sales Momentum & Menu Mix Expansion' 
            : avgRating !== null && avgRating >= 4.5 
              ? 'High Customer Sentiment & Local SEO Conversion' 
              : 'WhatsApp Ordering & Automated Win-Back Campaigns',
          category: 'Revenue Acceleration',
          impact: latestPosMetrics && (latestPosMetrics.netSalesInr || latestPosMetrics.totalSales || 0) > 0 ? 'High (POS Verified)' : 'Medium (Engagement)',
          summary: latestPosMetrics && (latestPosMetrics.netSalesInr || latestPosMetrics.totalSales || 0) > 0
            ? `Active POS sales recorded with average order value. Expand high-margin beverage specials during peak evening hours.`
            : 'Leverage 4-star+ guest sentiment and WhatsApp ordering to drive repeat weekend orders and capture local Valayapatty footfall.',
          actionLabel: 'Launch Campaign in Studio',
          targetModule: 'marketing',
          targetSubTab: 'meta_social',
        },
        freshness: {
          dashboardComputedAt: new Date().toISOString(),
          scheduler: getMasterSchedulerHeartbeat(),
          gbpLastSyncAt: gbpSvc?.lastSyncedAt || null,
          metaLastSyncAt: fbSvc?.lastSyncedAt || null,
          whatsappLastSyncAt: waSvc?.lastSyncedAt || null,
          posLastSyncAt: posTelemetry?.lastUpdatedIso || null,
        },
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to load Paanagam Intelligence dashboard.' });
    }
  }
);

// ============================================================================
// 2. Preferences (Theme, AI, Opening Date, Backup Retention)
// ============================================================================
masterUpgradeRouter.get(
  '/restaurants/:restaurantId/master/preferences',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const forceRefresh = req.query.refreshModels === '1' || req.query.refreshModels === 'true';
      const [existing, services, aiConfig, airouterDiscovery] = await Promise.all([
        getDoc<AppPreferencesDoc>(
          `restaurants/${ctx.restaurantId}/appPreferences/default`,
          ctx.idToken
        ).catch(() => null),
        inspectConnectedServices({
          restaurantId: ctx.restaurantId,
          organisationId: ctx.organisationId,
          idToken: ctx.idToken,
        }).catch(() => []),
        getRestaurantAiConfig(ctx.restaurantId, ctx.ownerUid, ctx.idToken).catch(() => null),
        discoverAIRouterModelsDetailed(undefined, forceRefresh),
      ]);

      const geminiSvc = services.find((s) => s.provider === 'gemini_ai') || null;
      const activePrimary = aiConfig?.primaryProvider || (resolveAIRouterApiKey() ? 'airouter' : 'gemini');
      const resolvedAirouterModel =
        (aiConfig?.airouterModel || '').trim() || airouterDiscovery.models[0]?.id || '';
      const activeTextModel =
        activePrimary === 'airouter'
          ? resolvedAirouterModel || 'Select model from /v1/models'
          : activePrimary === 'openrouter'
            ? aiConfig?.openrouterModel || 'openrouter/free'
            : activePrimary === 'openai'
              ? aiConfig?.openaiModel || 'gpt-4o-mini'
              : aiConfig?.geminiModel || PAANAGAM_GEMINI_TEXT_MODEL;

      const airouterCanonicalState =
        airouterDiscovery.keyStatus === 'connected'
          ? 'CONNECTED_VERIFIED'
          : airouterDiscovery.keyStatus === 'invalid'
            ? 'DEGRADED'
            : 'NOT_CONFIGURED';

      res.json({
        preferences: existing || DEFAULT_PREFERENCES(ctx.restaurantId, ctx.ownerUid),
        aiEngine: {
          primaryProvider: activePrimary,
          textModel: activeTextModel,
          imageModel: aiConfig?.geminiImageModel || PAANAGAM_GEMINI_IMAGE_MODEL,
          serverSideOnly: true,
          baseUrl: getAIRouterBaseUrl(),
          airouterKeyStatus: airouterDiscovery.keyStatus,
          airouterModel: resolvedAirouterModel,
          availableAIRouterModels: airouterDiscovery.models,
          airouterFetchedAt: airouterDiscovery.fetchedAt,
          airouterError: airouterDiscovery.error,
          canonicalState:
            activePrimary === 'airouter'
              ? airouterCanonicalState
              : geminiSvc?.canonicalState || 'UNKNOWN',
          operationalHealth:
            activePrimary === 'airouter'
              ? airouterDiscovery.keyStatus === 'connected'
                ? 'Healthy'
                : airouterDiscovery.keyStatus === 'invalid'
                  ? 'Authentication Failed'
                  : 'Missing API Key'
              : geminiSvc?.operationalHealth || 'Action Required',
          healthMessage:
            activePrimary === 'airouter'
              ? airouterDiscovery.keyStatus === 'connected'
                ? `AIRouter connected (${airouterDiscovery.models.length} text models available).`
                : airouterDiscovery.error || 'AIROUTER_API_KEY is not configured on the server.'
              : geminiSvc?.healthMessage || 'Checking AI engine status.',
          quotaExhausted: activePrimary === 'gemini' ? Boolean(geminiSvc?.metadata?.quotaExhausted) : false,
          geminiQuotaExhausted: Boolean(geminiSvc?.metadata?.quotaExhausted),
          lastSuccessfulAiRequestAt: (geminiSvc?.metadata?.lastSuccessfulAiRequestAt as string | null) || null,
          recentFailureCount: Number(geminiSvc?.metadata?.recentFailureCount || 0),
          lastError:
            activePrimary === 'airouter'
              ? airouterDiscovery.error || null
              : geminiSvc?.lastError || null,
        },
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to load preferences.' });
    }
  }
);

masterUpgradeRouter.put(
  '/restaurants/:restaurantId/master/preferences',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const existing =
        (await getDoc<AppPreferencesDoc>(
          `restaurants/${ctx.restaurantId}/appPreferences/default`,
          ctx.idToken
        ).catch(() => null)) || DEFAULT_PREFERENCES(ctx.restaurantId, ctx.ownerUid);

      const theme = req.body?.theme === 'dark' ? 'dark' : req.body?.theme === 'light' ? 'light' : existing.theme;
      const aiLanguage = ['bilingual', 'tamil', 'english'].includes(req.body?.aiLanguage)
        ? req.body.aiLanguage
        : existing.aiLanguage;
      const openingDateIso =
        req.body?.openingDateIso === null
          ? null
          : typeof req.body?.openingDateIso === 'string' && req.body.openingDateIso.trim()
            ? req.body.openingDateIso.trim()
            : existing.openingDateIso;
      const backupScheduleIst =
        typeof req.body?.backupScheduleIst === 'string' && /^\d{2}:\d{2}$/.test(req.body.backupScheduleIst)
          ? req.body.backupScheduleIst
          : existing.backupScheduleIst;
      const autoBackupEnabled =
        typeof req.body?.autoBackupEnabled === 'boolean'
          ? req.body.autoBackupEnabled
          : existing.autoBackupEnabled;

      const rawRet = req.body?.retentionPolicy;
      const retentionPolicy: BackupRetentionPolicy = {
        dailyCount: Math.max(1, Math.min(30, Number(rawRet?.dailyCount ?? existing.retentionPolicy.dailyCount) || 7)),
        weeklyCount: Math.max(1, Math.min(24, Number(rawRet?.weeklyCount ?? existing.retentionPolicy.weeklyCount) || 4)),
        monthlyCount: Math.max(1, Math.min(36, Number(rawRet?.monthlyCount ?? existing.retentionPolicy.monthlyCount) || 12)),
      };

      const nextPrefs: AppPreferencesDoc = {
        id: 'default',
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        theme,
        aiLanguage,
        openingDateIso,
        backupScheduleIst,
        autoBackupEnabled,
        retentionPolicy,
        updatedAt: new Date().toISOString(),
      };

      await setDoc(
        `restaurants/${ctx.restaurantId}/appPreferences/default`,
        nextPrefs,
        ctx.idToken
      );

      const requestedProvider =
        typeof req.body?.primaryProvider === 'string'
          ? req.body.primaryProvider.trim().toLowerCase()
          : undefined;
      const requestedModel =
        typeof req.body?.airouterModel === 'string' ? req.body.airouterModel.trim() : undefined;

      if (requestedProvider || requestedModel !== undefined) {
        const validProvider =
          requestedProvider === 'airouter' ||
          requestedProvider === 'gemini' ||
          requestedProvider === 'openrouter' ||
          requestedProvider === 'openai'
            ? (requestedProvider as AiProviderName)
            : undefined;
        await updateRestaurantAiConfig({
          restaurantId: ctx.restaurantId,
          ownerUid: ctx.ownerUid,
          idToken: ctx.idToken,
          primaryProvider: validProvider,
          airouterModel: requestedModel,
          approveProductionOverwrite: true,
        });
      }

      res.json({ preferences: nextPrefs });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to save preferences.' });
    }
  }
);

masterUpgradeRouter.post(
  '/restaurants/:restaurantId/master/ai/test-connection',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const aiConfig = await getRestaurantAiConfig(ctx.restaurantId, ctx.ownerUid, ctx.idToken).catch(
        () => null
      );
      const requestedProvider =
        typeof req.body?.provider === 'string'
          ? req.body.provider.trim().toLowerCase()
          : aiConfig?.primaryProvider || (resolveAIRouterApiKey() ? 'airouter' : 'gemini');
      const modelOverride =
        typeof req.body?.model === 'string' ? req.body.model.trim() : undefined;

      if (requestedProvider === 'airouter') {
        const probe = await probeAIRouterConnection(modelOverride || aiConfig?.airouterModel);
        return res.json({
          ok: probe.ok,
          provider: 'airouter',
          baseUrl: probe.baseUrl,
          keyStatus: probe.keyStatus,
          statusCode: probe.statusCode,
          model: probe.model,
          latencyMs: probe.latencyMs,
          modelsCount: probe.models.length,
          models: probe.models,
          message: probe.message,
          error: probe.error,
          checkedAt: new Date().toISOString(),
        });
      }

      const hc = await runAiHealthCheck(
        requestedProvider as AiProviderName,
        ctx.restaurantId,
        ctx.ownerUid,
        ctx.idToken,
        modelOverride
      );
      const item = hc.results[requestedProvider as AiProviderName];
      return res.json({
        ok: item?.status === 'healthy',
        provider: requestedProvider,
        baseUrl: requestedProvider === 'gemini' ? 'https://generativelanguage.googleapis.com' : '',
        keyStatus: item?.keyStatus === 'configured' ? 'connected' : 'missing',
        statusCode: item?.status === 'healthy' ? 200 : null,
        model: item?.model || null,
        latencyMs: item?.latencyMs ?? null,
        modelsCount: 0,
        models: [],
        message: item?.message || 'Checked provider connection.',
        error: item?.error || null,
        checkedAt: hc.checkedAt,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to test AI connection.' });
    }
  }
);

// ============================================================================
// 3. Gemini AI Daily Briefing (Tamil + English, Cached, Sandboxed)
// ============================================================================
masterUpgradeRouter.post(
  '/restaurants/:restaurantId/master/ai/daily-briefing',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const bypassCache = req.body?.bypassCache === true;
      const rangeLabel = String(req.body?.rangeLabel || 'Last 30 Days');

      const [reviews, responderReviews, responderReplies, campaigns, whatsappMessages, menuItems, publishingJobs, services] =
        await Promise.all([
          queryCollection<Record<string, any>>(`restaurants/${ctx.restaurantId}`, 'reviews', [], ctx.idToken).catch(() => []),
          queryCollection<Record<string, any>>(`restaurants/${ctx.restaurantId}`, 'reviewResponderReviews', [], ctx.idToken).catch(() => []),
          queryCollection<Record<string, any>>(`restaurants/${ctx.restaurantId}`, 'reviewResponderReplies', [], ctx.idToken).catch(() => []),
          queryCollection<Record<string, any>>(`restaurants/${ctx.restaurantId}`, 'campaigns', [], ctx.idToken).catch(() => []),
          queryCollection<Record<string, any>>(`restaurants/${ctx.restaurantId}`, 'whatsappMessages', [], ctx.idToken).catch(() => []),
          queryCollection<Record<string, any>>(`restaurants/${ctx.restaurantId}`, 'menuItems', [], ctx.idToken).catch(() => []),
          listPublishingJobs(ctx.restaurantId, ctx.idToken),
          inspectConnectedServices({
            restaurantId: ctx.restaurantId,
            idToken: ctx.idToken,
            googleDriveConnected: Boolean(extractDriveHeader(req)),
          }),
        ]);

      const allReviews = [
        ...reviews.map((r) => ({
          rating: Number(r.rating || r.starRating || 0),
          source: String(r.source || 'google'),
          text: String(r.comment || r.reviewText || ''),
        })),
        ...responderReviews.map((r) => ({
          rating: Number(r.starRating || r.rating || 0),
          source: String(r.source || 'google'),
          text: String(r.reviewText || ''),
        })),
      ];
      const rated = allReviews.filter((r) => r.rating > 0);
      const googleRating =
        rated.length > 0
          ? Number((rated.reduce((s, r) => s + r.rating, 0) / rated.length).toFixed(2))
          : null;

      const briefing = await generatePaanagamDailyBriefing(
        {
          restaurantName: String(ctx.restaurant.name || 'Paanagam Café'),
          city: String(ctx.restaurant.city || 'Tamil Nadu'),
          rangeLabel,
          googleRating,
          googleReviewCount: rated.length > 0 ? rated.length : null,
          totalReviewsSynced: allReviews.length,
          positiveReviews: allReviews.filter((r) => r.rating >= 4).length,
          neutralReviews: allReviews.filter((r) => r.rating === 3).length,
          negativeReviews: allReviews.filter((r) => r.rating > 0 && r.rating <= 2).length,
          pendingReplyDrafts: responderReplies.filter(
            (rep) => rep.status === 'pending_approval' || rep.status === 'manual_paste_required'
          ).length,
          publishedCampaigns: campaigns.filter((c) => String(c.status || '').toLowerCase() === 'published').length,
          scheduledJobs: publishingJobs.filter((j) => j.status === 'scheduled' || j.status === 'queued').length,
          whatsappMessagesCount: whatsappMessages.length,
          unreadWhatsappCount: whatsappMessages.filter((m) => m.direction === 'inbound' && !m.repliedAt).length,
          menuItemCount: menuItems.length,
          connectedProviders: services.filter((s) => s.state === 'CONNECTED').map((s) => s.label),
          disconnectedProviders: services.filter((s) => s.state !== 'CONNECTED').map((s) => s.label),
          recentReviewExcerpts: allReviews.filter((r) => r.text).slice(0, 6),
        },
        { bypassCache }
      );

      await auditLoggingService.logAiGeneration({
        organisationId: ctx.organisationId,
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        actorUid: ctx.ownerUid,
        agentName: 'paanagam-daily-briefing',
        provider: 'gemini',
        model: briefing.modelUsed || PAANAGAM_GEMINI_TEXT_MODEL,
        moduleId: 'daily_briefing',
        targetId: `${ctx.restaurantId}:${rangeLabel}`,
        targetLabel: `Daily Briefing (${rangeLabel})`,
        outcome: 'success',
        metadata: { cached: Boolean(briefing.cached), rangeLabel },
        idToken: ctx.idToken,
      });

      res.json({ briefing });
    } catch (error: any) {
      await auditLoggingService.logAiGeneration({
        organisationId: req.organisationId ?? null,
        restaurantId: Number(req.params.restaurantId) || null,
        ownerUid: req.user?.uid || 'unknown',
        actorUid: req.user?.uid || 'unknown',
        agentName: 'paanagam-daily-briefing',
        provider: 'gemini',
        model: PAANAGAM_GEMINI_TEXT_MODEL,
        moduleId: 'daily_briefing',
        targetId: `${req.params.restaurantId}:daily_briefing`,
        targetLabel: 'Daily Briefing',
        outcome: 'failure',
        outcomeReason: error?.message || 'Failed to generate AI Daily Briefing.',
        idToken: req.idToken,
      });
      res.status(500).json({ error: error?.message || 'Failed to generate AI Daily Briefing.' });
    }
  }
);

// ============================================================================
// 4. Single Authoritative Connection Registry & Self-Healing Diagnostics
// ============================================================================
const handleAuthoritativeConnectionsGet = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await verifyMasterOwner(req, res);
    if (!ctx) return;

    const driveToken = extractDriveHeader(req);
    const providerGroupFilter =
      typeof req.query.group === 'string' && ['google', 'meta', 'whatsapp', 'ai'].includes(req.query.group)
        ? req.query.group
        : null;

    const allServices = await inspectConnectedServices({
      restaurantId: ctx.restaurantId,
      organisationId: ctx.organisationId,
      idToken: ctx.idToken,
      googleDriveConnected: Boolean(driveToken),
      googleDriveEmail: typeof req.query.driveEmail === 'string' ? req.query.driveEmail : null,
    });

    const services = providerGroupFilter
      ? allServices.filter((s) => s.providerGroup === providerGroupFilter)
      : allServices;

    res.json({
      checkedAt: new Date().toISOString(),
      authoritative: true,
      services,
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Failed to inspect authoritative connection registry.' });
  }
};

masterUpgradeRouter.get(
  '/restaurants/:restaurantId/master/connections',
  requireAuth,
  requireRole(['owner']),
  handleAuthoritativeConnectionsGet
);
masterUpgradeRouter.get(
  '/restaurants/:restaurantId/master/connection-registry',
  requireAuth,
  requireRole(['owner']),
  handleAuthoritativeConnectionsGet
);
masterUpgradeRouter.get(
  '/restaurants/:restaurantId/master/connected-services',
  requireAuth,
  requireRole(['owner']),
  handleAuthoritativeConnectionsGet
);

masterUpgradeRouter.post(
  '/restaurants/:restaurantId/master/connections/:provider/test',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const provider = String(req.params.provider || '');
      const driveToken = extractDriveHeader(req);

      if (provider === 'google_drive_backup') {
        if (!driveToken) {
          return res.json({
            provider,
            ok: false,
            state: 'DISCONNECTED',
            message: 'No active Google Drive session token. Click Connect Google Drive to authorize backup uploads.',
          });
        }
        const files = await listGoogleDriveBackupFiles(driveToken);
        return res.json({
          provider,
          ok: true,
          state: 'CONNECTED',
          message: `Google Drive folder "Paanagam Intelligence Backups" verified (${files.length} backup file(s) found).`,
        });
      }

      if (provider === 'whatsapp_cloud_api') {
        const [waRows, waCred] = await Promise.all([
          queryCollection<Record<string, any>>(
            `restaurants/${ctx.restaurantId}`,
            'integrations',
            [{ field: 'provider', op: 'EQUAL', value: 'whatsapp' }],
            ctx.idToken
          ).catch(() => []),
          getDoc<Record<string, any>>(`restaurants/${ctx.restaurantId}/credentials/whatsapp`, ctx.idToken).catch(
            () => null
          ),
        ]);
        const waInt = waRows[0] || null;
        let waToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
        let phoneNumberId = resolveWhatsappPhoneId(waInt?.metadata?.phoneNumberId);
        if (waCred?.encryptedPayload && waCred?.iv && waCred?.authTag) {
          try {
            const dec = decryptCredential<{ accessToken?: string; phoneNumberId?: string | null }>(
              waCred.encryptedPayload,
              waCred.iv,
              waCred.authTag
            );
            if (dec.accessToken) waToken = dec.accessToken.trim();
            if (dec.phoneNumberId) phoneNumberId = resolveWhatsappPhoneId(dec.phoneNumberId);
          } catch {
            // Fall back to server env WHATSAPP_ACCESS_TOKEN if configured
          }
        }
        if (!waToken) {
          return res.json({
            provider,
            ok: false,
            state: 'DISCONNECTED',
            message: 'WhatsApp Cloud API access token missing. Configure System User token in Communication → WhatsApp.',
          });
        }
        const graphVer = resolveWhatsappGraphApiVersion();
        const probeRes = await fetch(
          `https://graph.facebook.com/${graphVer}/${encodeURIComponent(phoneNumberId)}?fields=id,display_phone_number,verified_name,quality_rating&access_token=${encodeURIComponent(waToken)}`,
          { method: 'GET', signal: AbortSignal.timeout(8000) }
        );
        const probeJson: any = await probeRes.json().catch(() => ({}));
        if (probeRes.ok && probeJson?.id) {
          const nowIso = new Date().toISOString();
          const verifiedDisplay = String(probeJson.display_phone_number || PAANAGAM_WHATSAPP_CONFIG.displayNumber);
          const verifiedName = String(probeJson.verified_name || 'Paanagam');
          const quality = String(probeJson.quality_rating || 'GREEN');
          if (waInt?.id) {
            await patchDoc(
              `restaurants/${ctx.restaurantId}/integrations/${waInt.id}`,
              {
                status: 'connected',
                lastSyncAt: nowIso,
                metadata: {
                  ...(waInt.metadata || {}),
                  phoneNumberId,
                  displayPhoneNumber: verifiedDisplay,
                  verifiedBusinessName: verifiedName,
                  qualityRating: quality,
                  hasVaultToken: true,
                  lastVerifiedAt: nowIso,
                  lastError: null,
                },
                updatedAt: nowIso,
              },
              ctx.idToken
            ).catch(() => {});
          }
          return res.json({
            provider,
            ok: true,
            state: 'CONNECTED',
            message: `WhatsApp Cloud API verified live (${verifiedDisplay} · ${verifiedName}, Quality: ${quality}).`,
          });
        }
        const errMsg = String(probeJson?.error?.message || `Graph API HTTP ${probeRes.status}`);
        return res.json({
          provider,
          ok: false,
          state: 'ACTION_REQUIRED',
          message: `WhatsApp verification failed: ${errMsg}`,
        });
      }

      if (provider === 'meta_facebook' || provider === 'meta_instagram') {
        const [allInts, metaCred] = await Promise.all([
          queryCollection<Record<string, any>>(
            `restaurants/${ctx.restaurantId}`,
            'integrations',
            [],
            ctx.idToken
          ).catch(() => []),
          getDoc<Record<string, any>>(`restaurants/${ctx.restaurantId}/credentials/meta`, ctx.idToken).catch(
            () => null
          ),
        ]);
        const fbInt = allInts.find((i) => i.provider === 'facebook') || null;
        const igInt = allInts.find((i) => i.provider === 'instagram') || null;
        let dec: Record<string, any> = {};
        if (metaCred?.encryptedPayload && metaCred?.iv && metaCred?.authTag) {
          try {
            dec = decryptCredential<Record<string, any>>(metaCred.encryptedPayload, metaCred.iv, metaCred.authTag);
          } catch {
            dec = {};
          }
        }
        const tokenToUse =
          provider === 'meta_facebook'
            ? String(dec.pageAccessToken || dec.accessToken || process.env.META_ACCESS_TOKEN || '').trim()
            : String(dec.accessToken || dec.pageAccessToken || process.env.META_ACCESS_TOKEN || '').trim();
        const targetId =
          provider === 'meta_facebook'
            ? String(fbInt?.metadata?.facebookPageId || fbInt?.metadata?.pageId || dec.pageId || '').trim()
            : String(
                igInt?.metadata?.instagramBusinessId ||
                  igInt?.metadata?.instagramAccountId ||
                  dec.instagramBusinessId ||
                  ''
              ).trim();

        if (!tokenToUse || !targetId) {
          return res.json({
            provider,
            ok: false,
            state: 'DISCONNECTED',
            message:
              provider === 'meta_facebook'
                ? 'Facebook Page ID or Meta OAuth token missing. Authorize in Connectivity → Meta.'
                : 'Instagram Business Account ID or Meta OAuth token missing. Link IG Page in Connectivity → Meta.',
          });
        }
        const fields = provider === 'meta_facebook' ? 'id,name,followers_count' : 'id,username,followers_count';
        const probeRes = await fetch(
          `https://graph.facebook.com/${NAMAKKAL_MARKET_META_CONFIG.graphApiVersion}/${encodeURIComponent(targetId)}?fields=${fields}&access_token=${encodeURIComponent(tokenToUse)}`,
          { method: 'GET', signal: AbortSignal.timeout(8000) }
        );
        const probeJson: any = await probeRes.json().catch(() => ({}));
        if (probeRes.ok && probeJson?.id) {
          const nowIso = new Date().toISOString();
          const targetInt = provider === 'meta_facebook' ? fbInt : igInt;
          if (targetInt?.id) {
            await patchDoc(
              `restaurants/${ctx.restaurantId}/integrations/${targetInt.id}`,
              {
                status: 'connected',
                lastSyncAt: nowIso,
                metadata: {
                  ...(targetInt.metadata || {}),
                  lastVerifiedAt: nowIso,
                  lastError: null,
                },
                updatedAt: nowIso,
              },
              ctx.idToken
            ).catch(() => {});
          }
          return res.json({
            provider,
            ok: true,
            state: 'CONNECTED',
            message:
              provider === 'meta_facebook'
                ? `Facebook Page "${probeJson.name || targetId}" verified live (ID ${probeJson.id}).`
                : `Instagram Business "${probeJson.username ? `@${probeJson.username}` : targetId}" verified live (ID ${probeJson.id}).`,
          });
        }
        const errMsg = String(probeJson?.error?.message || `Graph API HTTP ${probeRes.status}`);
        return res.json({
          provider,
          ok: false,
          state: Number(probeJson?.error?.code) === 190 ? 'EXPIRED' : 'ACTION_REQUIRED',
          message: `Meta verification failed: ${errMsg}`,
        });
      }

      const services = await inspectConnectedServices({
        restaurantId: ctx.restaurantId,
        idToken: ctx.idToken,
        googleDriveConnected: Boolean(driveToken),
      });
      const match = services.find((s) => s.provider === provider);
      if (!match) {
        return res.status(404).json({ error: `Unknown integration provider "${provider}".` });
      }
      res.json({
        provider,
        ok: match.state === 'CONNECTED',
        state: match.state,
        message: match.healthMessage,
      });
    } catch (error: any) {
      res.status(500).json({
        ok: false,
        state: 'DEGRADED',
        message: error?.message || 'Connection test failed.',
      });
    }
  }
);

masterUpgradeRouter.get(
  '/restaurants/:restaurantId/master/health',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const report = await runSystemHealthDiagnostics({
        restaurantId: ctx.restaurantId,
        organisationId: ctx.organisationId,
        idToken: ctx.idToken,
        googleDriveConnected: Boolean(extractDriveHeader(req)),
      });

      await setDoc(
        `restaurants/${ctx.restaurantId}/systemHealthSnapshots/latest`,
        {
          id: 'latest',
          restaurantId: ctx.restaurantId,
          ownerUid: ctx.ownerUid,
          overallStatus: report.overallStatus,
          deadLetterCount: report.deadLetterCount,
          queuedJobsCount: report.queuedJobsCount,
          checkedAt: report.checkedAt,
        },
        ctx.idToken
      ).catch(() => {});

      res.json({ health: report });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to run system health diagnostics.' });
    }
  }
);

masterUpgradeRouter.post(
  '/restaurants/:restaurantId/master/health/repair',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const repair = await runSafeSelfRepair({
        restaurantId: ctx.restaurantId,
        organisationId: ctx.organisationId,
        ownerUid: ctx.ownerUid,
        idToken: ctx.idToken,
        googleDriveConnected: Boolean(extractDriveHeader(req)),
      });
      res.json({ repair });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Safe repair failed.' });
    }
  }
);

// ============================================================================
// 5. Durable Publishing Jobs (Asia/Kolkata, Idempotent)
// ============================================================================
masterUpgradeRouter.get(
  '/restaurants/:restaurantId/master/publishing-jobs',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;
      const jobs = await listPublishingJobs(ctx.restaurantId, ctx.idToken);
      res.json({ jobs, timezone: 'Asia/Kolkata' });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to list publishing jobs.' });
    }
  }
);

masterUpgradeRouter.post(
  '/restaurants/:restaurantId/master/publishing-jobs',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const channel = req.body?.channel;
      const validChannels = ['facebook', 'instagram', 'google_business_profile', 'whatsapp'];
      if (!validChannels.includes(channel)) {
        return res.status(400).json({ error: 'Invalid channel.' });
      }
      const title = String(req.body?.title || '').trim();
      const caption = String(req.body?.caption || '').trim();
      const scheduledAtIst = String(req.body?.scheduledAtIst || '').trim();
      if (!title || !caption || !scheduledAtIst || Number.isNaN(Date.parse(scheduledAtIst))) {
        return res.status(400).json({ error: 'title, caption, and valid scheduledAtIst are required.' });
      }

      const result = await enqueuePublishingJob({
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        idToken: ctx.idToken,
        channel,
        title,
        caption,
        scheduledAtIst,
      });

      await auditLoggingService.logPublishingAttempt({
        organisationId: ctx.organisationId,
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        actorUid: ctx.ownerUid,
        actorEmail: req.user?.email || null,
        channel,
        entityType: 'publishing_job',
        entityId: result.job?.id || title,
        targetLabel: title,
        outcome: 'queued',
        metadata: { scheduledAtIst, deduplicated: Boolean(result.deduplicated) },
        idToken: ctx.idToken,
      });

      res.status(result.deduplicated ? 200 : 201).json(result);
    } catch (error: any) {
      await auditLoggingService.logPublishingAttempt({
        organisationId: req.organisationId ?? null,
        restaurantId: Number(req.params.restaurantId) || null,
        ownerUid: req.user?.uid || 'unknown',
        actorUid: req.user?.uid || 'unknown',
        actorEmail: req.user?.email || null,
        channel: String(req.body?.channel || 'unknown'),
        entityType: 'publishing_job',
        entityId: String(req.body?.title || 'unknown'),
        outcome: 'failure',
        outcomeReason: error?.message || 'Failed to schedule publishing job.',
        idToken: req.idToken,
      });
      res.status(500).json({ error: error?.message || 'Failed to schedule publishing job.' });
    }
  }
);

masterUpgradeRouter.post(
  '/restaurants/:restaurantId/master/publishing-jobs/:jobId/retry',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;
      const jobId = String(req.params.jobId || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const existing = await getDoc<Record<string, any>>(
        `restaurants/${ctx.restaurantId}/publishingJobs/${jobId}`,
        ctx.idToken
      );
      if (!existing) {
        return res.status(404).json({ error: 'Publishing job not found.' });
      }
      const updated = {
        ...existing,
        status: 'retrying',
        nextRetryAt: new Date(Date.now() + 60_000).toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await setDoc(
        `restaurants/${ctx.restaurantId}/publishingJobs/${jobId}`,
        updated,
        ctx.idToken
      );

      await auditLoggingService.logPublishingAttempt({
        organisationId: ctx.organisationId,
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        actorUid: ctx.ownerUid,
        actorEmail: req.user?.email || null,
        channel: String(existing.channel || 'unknown'),
        entityType: 'publishing_job',
        entityId: jobId,
        targetLabel: String(existing.title || jobId),
        outcome: 'queued',
        outcomeReason: 'Manual retry requested by owner',
        idToken: ctx.idToken,
      });

      res.json({ job: updated });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to retry publishing job.' });
    }
  }
);

// Owner-scoped Accountability Audit Log Query (PostgreSQL audit_logs with graceful fallback)
masterUpgradeRouter.get(
  '/restaurants/:restaurantId/audit-logs',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const allowedCategories = new Set<AuditCategory>([
        'content_approval',
        'ai_generation',
        'publishing_attempt',
        'governance',
        'general',
      ]);
      const allowedOutcomes = new Set<AuditOutcome>([
        'success',
        'failure',
        'denied',
        'blocked',
        'queued',
        'pending',
      ]);
      const allowedActorTypes = new Set<AuditActorType>(['user', 'agent', 'system']);

      const rawCat = typeof req.query.category === 'string' ? req.query.category : undefined;
      const rawOut = typeof req.query.outcome === 'string' ? req.query.outcome : undefined;
      const rawActor = typeof req.query.actorType === 'string' ? req.query.actorType : undefined;
      const rawLimit = Number(req.query.limit || 50);

      const result = await auditLoggingService.queryAuditLogs({
        ownerUid: ctx.ownerUid,
        organisationId: ctx.organisationId,
        restaurantId: ctx.restaurantId,
        category: rawCat && allowedCategories.has(rawCat as AuditCategory) ? (rawCat as AuditCategory) : undefined,
        outcome: rawOut && allowedOutcomes.has(rawOut as AuditOutcome) ? (rawOut as AuditOutcome) : undefined,
        actorType: rawActor && allowedActorTypes.has(rawActor as AuditActorType) ? (rawActor as AuditActorType) : undefined,
        limit: Number.isFinite(rawLimit) ? rawLimit : 50,
        idToken: ctx.idToken,
      });

      res.json({
        ok: true,
        count: result.logs.length,
        logs: result.logs,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to query audit logs.' });
    }
  }
);

// ============================================================================
// 6. AES-256-GCM Encrypted Backup & 11-Step Staged Restore
// ============================================================================
masterUpgradeRouter.get(
  '/restaurants/:restaurantId/master/backups',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const manifests = await listBackupManifests(ctx.restaurantId, ctx.idToken);
      const driveToken = extractDriveHeader(req);
      let driveFiles: Array<{ id: string; name: string; createdTime: string; size: number }> = [];
      let driveError: string | null = null;

      if (driveToken) {
        try {
          driveFiles = await listGoogleDriveBackupFiles(driveToken);
        } catch (err: any) {
          driveError = err?.message || 'Unable to list Google Drive backups.';
        }
      }

      res.json({
        manifests,
        driveConnected: Boolean(driveToken),
        driveFiles,
        driveError,
        retentionPolicy: DEFAULT_RETENTION_POLICY,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to list encrypted backups.' });
    }
  }
);

masterUpgradeRouter.post(
  '/restaurants/:restaurantId/master/backups/create',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const passphrase = String(req.body?.passphrase || '');
      if (passphrase.length < 10) {
        return res.status(400).json({
          error: 'Recovery passphrase must be at least 10 characters long and is never stored on the server.',
        });
      }

      const tier = ['daily', 'weekly', 'monthly', 'manual'].includes(req.body?.tier)
        ? req.body.tier
        : 'manual';
      const uploadToDrive = req.body?.uploadToDrive === true;
      const driveToken = uploadToDrive ? extractDriveHeader(req) : null;

      const { envelope, manifest, prunedCount } = await createEncryptedFirestoreBackup({
        restaurantId: ctx.restaurantId,
        restaurantName: String(ctx.restaurant.name || 'Paanagam Café'),
        ownerUid: ctx.ownerUid,
        idToken: ctx.idToken,
        passphrase,
        tier,
        googleDriveAccessToken: driveToken,
        notes: typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 200) : '',
      });

      res.status(201).json({
        manifest,
        envelope,
        prunedCount,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Encrypted backup creation failed.' });
    }
  }
);

masterUpgradeRouter.post(
  '/restaurants/:restaurantId/master/backups/restore/preview',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const passphrase = String(req.body?.passphrase || '');
      if (passphrase.length < 10) {
        return res.status(400).json({ error: 'Recovery passphrase is required (minimum 10 characters).' });
      }

      let envelope: EncryptedBackupEnvelope | null = req.body?.envelope || null;
      const driveFileId = typeof req.body?.driveFileId === 'string' ? req.body.driveFileId.trim() : '';
      if (!envelope && driveFileId) {
        const driveToken = extractDriveHeader(req);
        if (!driveToken) {
          return res.status(400).json({ error: 'Google Drive session required to load backup from Drive.' });
        }
        envelope = await downloadGoogleDriveBackupFile(driveToken, driveFileId);
      }

      if (!envelope) {
        return res.status(400).json({ error: 'Provide either an uploaded backup envelope or a Google Drive file ID.' });
      }

      const { payload } = decryptAndVerifyBackupEnvelope(envelope, passphrase);
      const current = await collectTenantSnapshotFromFirestore(ctx.restaurantId, ctx.idToken);
      const preview = buildRestoreDiffPreview(envelope, payload, current.collections);

      res.json({ preview, envelope });
    } catch (error: any) {
      res.status(400).json({ error: error?.message || 'Backup decryption or verification failed.' });
    }
  }
);

masterUpgradeRouter.post(
  '/restaurants/:restaurantId/master/backups/restore/apply',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const passphrase = String(req.body?.passphrase || '');
      const mode = req.body?.mode === 'full_replace' ? 'full_replace' : 'merge';
      const confirmFullReplace = req.body?.confirmFullReplace === true;
      let envelope: EncryptedBackupEnvelope | null = req.body?.envelope || null;

      if (!envelope && typeof req.body?.driveFileId === 'string' && req.body.driveFileId.trim()) {
        const driveToken = extractDriveHeader(req);
        if (!driveToken) {
          return res.status(400).json({ error: 'Google Drive session required to restore from Drive.' });
        }
        envelope = await downloadGoogleDriveBackupFile(driveToken, req.body.driveFileId.trim());
      }

      if (!envelope) {
        return res.status(400).json({ error: 'Encrypted backup envelope is required.' });
      }

      const adapter = createFirestoreRestoreAdapter({
        restaurantId: ctx.restaurantId,
        restaurantName: String(ctx.restaurant.name || 'Paanagam Café'),
        ownerUid: ctx.ownerUid,
        idToken: ctx.idToken,
        passphrase,
      });

      const report = await executeStagedRestore({
        envelope,
        passphrase,
        mode,
        confirmFullReplace,
        adapter,
      });

      res.json({ report });
    } catch (error: any) {
      res.status(400).json({ error: error?.message || 'Restore failed.' });
    }
  }
);

// ============================================================================
// 7. Safe Provenance-Only Test-Data Audit & Cleanup
// ============================================================================
masterUpgradeRouter.get(
  '/restaurants/:restaurantId/master/test-data/preview',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const preview = await scanTestDataForRestaurant(ctx.restaurantId, ctx.idToken);
      res.json({ preview });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Test-data preview scan failed.' });
    }
  }
);

masterUpgradeRouter.post(
  '/restaurants/:restaurantId/master/test-data/cleanup',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const passphrase = String(req.body?.passphrase || '');
      const confirmCleanup = req.body?.confirmCleanup === true;
      if (passphrase.length < 10) {
        return res.status(400).json({
          error: 'Provide a recovery passphrase (10+ characters) for the mandatory pre-cleanup encrypted safety backup.',
        });
      }

      const report = await executeSafeTestDataCleanup({
        restaurantId: ctx.restaurantId,
        restaurantName: String(ctx.restaurant.name || 'Paanagam Café'),
        ownerUid: ctx.ownerUid,
        idToken: ctx.idToken,
        passphrase,
        confirmCleanup,
      });

      res.json({ report });
    } catch (error: any) {
      res.status(400).json({ error: error?.message || 'Safe test-data cleanup failed.' });
    }
  }
);

// ============================================================================
// 8. Reports & Sanitized Exports (paanagam-intelligence-* filenames, zero secrets)
// ============================================================================
masterUpgradeRouter.get(
  '/restaurants/:restaurantId/master/reports',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const period = String(req.query.period || 'monthly');
      const format = String(req.query.format || 'json').toLowerCase();
      const rangeKey =
        period === 'daily'
          ? 'today'
          : period === 'weekly'
            ? '7d'
            : period === 'custom'
              ? 'custom'
              : '30d';
      const range = resolveDateRangeWindow(
        rangeKey,
        typeof req.query.from === 'string' ? req.query.from : undefined,
        typeof req.query.to === 'string' ? req.query.to : undefined
      );

      const snapshot = await collectTenantSnapshotFromFirestore(ctx.restaurantId, ctx.idToken);
      const sanitizedProfile = stripSensitiveFields(snapshot.restaurantProfile || {});
      const dateStamp = new Date().toISOString().slice(0, 10);
      const exportFilename = `paanagam-intelligence-${period}-report-${dateStamp}.${format === 'csv' ? 'csv' : 'json'}`;

      const reportPayload = {
        application: 'Paanagam Intelligence',
        period,
        range,
        generatedAt: new Date().toISOString(),
        restaurant: {
          id: ctx.restaurantId,
          name: String(sanitizedProfile.name || 'Paanagam Café'),
          city: String(sanitizedProfile.city || ''),
          address: String(sanitizedProfile.address || ''),
        },
        recordCounts: snapshot.recordCounts,
        totalRecords: snapshot.totalRecords,
        exportFilename,
        credentialsIncluded: false,
      };

      if (format === 'csv') {
        const rows = [
          ['Collection', 'Record Count', 'Period', 'Generated At'].join(','),
          ...Object.entries(snapshot.recordCounts).map(([col, count]) =>
            [col, String(count), period, reportPayload.generatedAt].join(',')
          ),
        ];
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${exportFilename}"`);
        return res.send(rows.join('\n'));
      }

      res.json({ report: reportPayload });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to generate report.' });
    }
  }
);

// ============================================================================
// 8. New Menu Lab (Built-in Gemini -> SOP BOM -> Trial -> Owner Approval Gate)
// ============================================================================
masterUpgradeRouter.get(
  '/restaurants/:restaurantId/master/new-menu-lab',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      if (!Number.isFinite(restaurantId) || restaurantId <= 0) {
        return res.status(400).json({ error: 'Invalid restaurantId.' });
      }
      if (!req.user?.uid || !req.idToken || !req.organisationId) {
        return res.status(401).json({ error: 'Authentication required.' });
      }
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId, req.idToken);
      if (!restaurant) {
        return res.status(403).json({ error: 'Restaurant access denied.' });
      }

      const menuItems = await queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'menuItems',
        [],
        req.idToken
      ).catch(() => []);
      const posTelemetry = getInMemoryHubTelemetryState(restaurantId);

      res.json({
        checkedAt: new Date().toISOString(),
        posDataAvailable: Boolean(posTelemetry?.latestUpdate),
        posLastReceivedAt: posTelemetry?.lastUpdatedIso || null,
        existingMenuCount: menuItems.length,
        proposals: listNewMenuProposals(restaurantId),
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to load New Menu Lab.' });
    }
  }
);

masterUpgradeRouter.post(
  '/restaurants/:restaurantId/master/new-menu-lab/propose-ai',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const [menuItems, reviews] = await Promise.all([
        queryCollection<Record<string, any>>(`restaurants/${ctx.restaurantId}`, 'menuItems', [], ctx.idToken).catch(() => []),
        queryCollection<Record<string, any>>(`restaurants/${ctx.restaurantId}`, 'reviews', [], ctx.idToken).catch(() => []),
      ]);

      const result = await generateGeminiNewMenuProposals({
        restaurantId: ctx.restaurantId,
        restaurantName: String(ctx.restaurant.name || 'Paanagam Café'),
        city: String(ctx.restaurant.city || 'Tamil Nadu'),
        existingMenuItems: menuItems.map((m) => ({
          name: String(m.name || ''),
          tamilName: m.tamilName ? String(m.tamilName) : undefined,
          category: m.category ? String(m.category) : undefined,
          price: m.price ? String(m.price) : undefined,
        })),
        recentReviewSnippets: reviews
          .map((r) => String(r.comment || r.reviewText || '').trim())
          .filter(Boolean)
          .slice(0, 8),
        focusGoal: typeof req.body?.focusGoal === 'string' ? req.body.focusGoal.trim() : undefined,
      });

      res.status(result.ok ? 200 : result.quotaExhausted ? 429 : 503).json(result);
    } catch (error: any) {
      res.status(500).json({ ok: false, error: error?.message || 'Gemini menu proposal generation failed.' });
    }
  }
);

masterUpgradeRouter.post(
  '/restaurants/:restaurantId/master/new-menu-lab/proposals',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const name = String(req.body?.name || '').trim();
      const conceptSummary = String(req.body?.conceptSummary || '').trim();
      if (!name || !conceptSummary) {
        return res.status(400).json({ error: 'Dish name and concept summary are required.' });
      }

      const posTelemetry = getInMemoryHubTelemetryState(ctx.restaurantId);
      const proposal = createNewMenuProposalRecord({
        restaurantId: ctx.restaurantId,
        name,
        tamilName: typeof req.body?.tamilName === 'string' ? req.body.tamilName : '',
        category: typeof req.body?.category === 'string' ? req.body.category : 'Heritage Specialty',
        conceptSummary,
        localDemandRationale:
          typeof req.body?.localDemandRationale === 'string' ? req.body.localDemandRationale : '',
        proposedSellingPriceInr: req.body?.proposedSellingPriceInr ? Number(req.body.proposedSellingPriceInr) : null,
        targetFoodCostPct: req.body?.targetFoodCostPct ? Number(req.body.targetFoodCostPct) : null,
        suggestedIngredients: Array.isArray(req.body?.suggestedIngredients)
          ? req.body.suggestedIngredients
          : [],
        source: 'owner_manual',
        groundedInPosData: Boolean(posTelemetry?.latestUpdate),
      });

      res.status(201).json({ ok: true, proposal });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to create menu proposal.' });
    }
  }
);

masterUpgradeRouter.post(
  '/restaurants/:restaurantId/master/new-menu-lab/proposals/:proposalId/send-to-sop',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const outcome = await dispatchProposalToSop({
        restaurantId: ctx.restaurantId,
        proposalId: String(req.params.proposalId || ''),
      });
      if (!outcome.proposal) {
        return res.status(404).json({ error: outcome.dispatchMessage });
      }
      res.json(outcome);
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to dispatch recipe proposal to SOP.' });
    }
  }
);

masterUpgradeRouter.post(
  '/restaurants/:restaurantId/master/new-menu-lab/proposals/:proposalId/bom',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const batchYieldPortions = Number(req.body?.batchYieldPortions);
      const verifiedUnitCostInr = Number(req.body?.verifiedUnitCostInr);
      if (!Number.isFinite(batchYieldPortions) || batchYieldPortions <= 0 || !Number.isFinite(verifiedUnitCostInr) || verifiedUnitCostInr < 0) {
        return res.status(400).json({ error: 'Valid batchYieldPortions (>0) and verifiedUnitCostInr (>=0) are required.' });
      }

      const updated = recordSopBomVerification({
        restaurantId: ctx.restaurantId,
        proposalId: String(req.params.proposalId || ''),
        sopReferenceId: typeof req.body?.sopReferenceId === 'string' ? req.body.sopReferenceId : null,
        batchYieldPortions,
        verifiedUnitCostInr,
        prepTimeMinutes: req.body?.prepTimeMinutes ? Number(req.body.prepTimeMinutes) : null,
        sopNotes: typeof req.body?.sopNotes === 'string' ? req.body.sopNotes : null,
      });
      if (!updated) {
        return res.status(404).json({ error: 'Menu proposal not found.' });
      }
      res.json({ ok: true, proposal: updated });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to record SOP BOM verification.' });
    }
  }
);

masterUpgradeRouter.post(
  '/restaurants/:restaurantId/master/new-menu-lab/proposals/:proposalId/trial',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const status = ['not_started', 'active_trial', 'completed'].includes(req.body?.status)
        ? req.body.status
        : 'active_trial';

      const updated = updateTrialPerformance({
        restaurantId: ctx.restaurantId,
        proposalId: String(req.params.proposalId || ''),
        status,
        trialSellingPriceInr:
          req.body?.trialSellingPriceInr !== undefined ? Number(req.body.trialSellingPriceInr) || null : undefined,
        ordersServed: req.body?.ordersServed !== undefined ? Number(req.body.ordersServed) : undefined,
        revenueInr: req.body?.revenueInr !== undefined ? Number(req.body.revenueInr) : undefined,
        repeatOrderRatePct:
          req.body?.repeatOrderRatePct !== undefined ? Number(req.body.repeatOrderRatePct) : undefined,
        guestFeedbackSummary:
          typeof req.body?.guestFeedbackSummary === 'string' ? req.body.guestFeedbackSummary : undefined,
      });
      if (!updated) {
        return res.status(404).json({ error: 'Menu proposal not found.' });
      }
      res.json({ ok: true, proposal: updated });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to update trial performance.' });
    }
  }
);

masterUpgradeRouter.post(
  '/restaurants/:restaurantId/master/new-menu-lab/proposals/:proposalId/approve',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const outcome = approveProposalForPublish({
        restaurantId: ctx.restaurantId,
        proposalId: String(req.params.proposalId || ''),
        actorRole: req.memberRole || 'operator',
        actorUid: ctx.ownerUid,
        actorEmail: ctx.ownerEmail,
        ownerConfirmed: req.body?.ownerConfirmed === true,
        approvedSellingPriceInr: Number(req.body?.approvedSellingPriceInr),
        approvalNote: typeof req.body?.approvalNote === 'string' ? req.body.approvalNote : null,
      });
      if (!outcome.ok) {
        return res.status(outcome.statusCode).json({ ok: false, error: outcome.error });
      }
      res.json({ ok: true, proposal: outcome.proposal });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to approve menu proposal.' });
    }
  }
);

masterUpgradeRouter.post(
  '/restaurants/:restaurantId/master/new-menu-lab/proposals/:proposalId/publish',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyMasterOwner(req, res);
      if (!ctx) return;

      const proposal = getNewMenuProposal(ctx.restaurantId, String(req.params.proposalId || ''));
      const gate = assertProposalOwnerApprovedForPublish(proposal, req.memberRole || 'operator');
      if (!gate.allowed || !proposal) {
        return res.status(gate.statusCode).json({ ok: false, error: gate.error });
      }

      // Publish approved dish into restaurants/{id}/menuItems matching strict firestore.rules schema
      const id = nextNumericId();
      const now = new Date().toISOString();
      const sellingPrice = proposal.ownerApproval.approvedSellingPriceInr || proposal.proposedSellingPriceInr || 0;
      const menuDoc = {
        id,
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        name: proposal.name.slice(0, 160),
        tamilName: (proposal.tamilName || '').slice(0, 200),
        category: (proposal.category || 'Specialty').slice(0, 100),
        price: `₹${Math.round(sellingPrice)}`,
        description: proposal.conceptSummary.slice(0, 1000),
        isSignature: false,
        createdAt: now,
      };
      await setDoc(`restaurants/${ctx.restaurantId}/menuItems/${id}`, menuDoc, ctx.idToken);
      const published = markProposalPublished(ctx.restaurantId, proposal.id);

      res.json({ ok: true, menuItem: menuDoc, proposal: published });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to publish approved menu item.' });
    }
  }
);
