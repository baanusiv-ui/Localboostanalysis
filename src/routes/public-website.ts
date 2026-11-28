import { Router, type Request, type Response } from 'express';
import { queryCollection, setDoc } from '../db/firestore-rest.ts';
import { requireAuth, requireRole, verifyRestaurantTenant, type AuthRequest } from '../middleware/auth.ts';
import {
  buildPublicSnapshot,
  buildValayapattyJsonLd,
  CANONICAL_DOMAIN,
  generateRobotsTxt,
  generateSitemapXml,
  getActivePublicValayapattySnapshot,
  HOMEPAGE_CANONICAL_URL,
  OFFICIAL_VALAYAPATTY_IDENTITY,
  PUBLIC_LANDING_ASSETS,
  renderValayapattyLandingHtml,
  sanitizePublicMenuItems,
  setActivePublicValayapattySnapshot,
  VERIFIED_CANONICAL_PUBLIC_MENU,
  type VerifiedGeoCoordinates,
} from '../services/public-landing-service.ts';
import {
  listEcosystemRecords,
  type EcosystemImportRecord,
} from '../services/ecosystem-federation-service.ts';
import {
  DATA_DELETION_PATH,
  PRIVACY_POLICY_PATH,
  renderDataDeletionHtml,
  renderPrivacyPolicyHtml,
} from '../services/public-legal-pages.ts';

/**
 * Mounted at root (`/`) BEFORE Vite middleware / SPA catch-all so search engines
 * and AI crawlers (Googlebot, OAI-SearchBot, PerplexityBot, ChatGPT-User) receive
 * pre-rendered semantic HTML5, robots.txt, and sitemap.xml with zero JavaScript blockers.
 */
export const publicCrawlerRouter = Router();

publicCrawlerRouter.get('/robots.txt', (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(generateRobotsTxt(CANONICAL_DOMAIN));
});

publicCrawlerRouter.get('/sitemap.xml', (_req: Request, res: Response) => {
  const snapshot = getActivePublicValayapattySnapshot();
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=1800');
  res.send(generateSitemapXml(snapshot, CANONICAL_DOMAIN));
});

const handleValayapattyHtml = (_req: Request, res: Response) => {
  const snapshot = getActivePublicValayapattySnapshot();
  const html = renderValayapattyLandingHtml(snapshot);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.setHeader('X-Robots-Tag', 'index, follow');
  res.send(html);
};

publicCrawlerRouter.get('/valayapatty-cafe', handleValayapattyHtml);
publicCrawlerRouter.get('/valayapatty-cafe/', handleValayapattyHtml);

const handlePrivacyPolicyHtml = (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('X-Robots-Tag', 'index, follow');
  res.send(renderPrivacyPolicyHtml());
};

const handleDataDeletionHtml = (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('X-Robots-Tag', 'index, follow');
  res.send(renderDataDeletionHtml());
};

publicCrawlerRouter.get(PRIVACY_POLICY_PATH, handlePrivacyPolicyHtml);
publicCrawlerRouter.get(`${PRIVACY_POLICY_PATH}/`, handlePrivacyPolicyHtml);
publicCrawlerRouter.get(DATA_DELETION_PATH, handleDataDeletionHtml);
publicCrawlerRouter.get(`${DATA_DELETION_PATH}/`, handleDataDeletionHtml);

/**
 * Mounted under `/api/v1` for safe public JSON consumption and authenticated Firebase sync.
 */
export const publicWebsiteApiRouter = Router();

// Strictly read-only public endpoint — exposes ONLY approved public profile, menu, FAQs, and JSON-LD
publicWebsiteApiRouter.get('/public/valayapatty-cafe', (_req: Request, res: Response) => {
  const snapshot = getActivePublicValayapattySnapshot();
  const jsonLd = buildValayapattyJsonLd(snapshot);
  res.setHeader('Cache-Control', 'public, max-age=120');
  res.json({
    ok: true,
    canonicalUrl: snapshot.profile.canonicalUrl,
    homepageUrl: HOMEPAGE_CANONICAL_URL,
    assets: PUBLIC_LANDING_ASSETS,
    profile: snapshot.profile,
    priceRangeDisplay: snapshot.priceRangeDisplay,
    items: snapshot.items,
    faqs: snapshot.faqs,
    jsonLd,
    jsonLdString: JSON.stringify(jsonLd, null, 2),
    syncedAt: snapshot.syncedAt,
    syncSource: snapshot.syncSource,
    snapshotHash: snapshot.snapshotHash,
    crawlerEndpoints: {
      landingPage: '/valayapatty-cafe',
      robotsTxt: '/robots.txt',
      sitemapXml: '/sitemap.xml',
      canonicalUrl: snapshot.profile.canonicalUrl,
    },
    integrityChecks: {
      aggregateRatingOmitted: true,
      reviewSchemaOmitted: true,
      internalSopAndBomStripped: true,
      geoCoordinatesVerified: snapshot.profile.geoCoordinates.verified,
    },
  });
});

// Authenticated owner-only Firebase sync: pulls approved active menu items from Intelligence/POS
// Firestore collections, strips all internal SOP/BOM/costing fields, persists the sanitized
// public snapshot in Firestore, and updates the live `/valayapatty-cafe` page.
publicWebsiteApiRouter.post(
  '/restaurants/:restaurantId/geo-seo/sync-public-landing',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      if (!Number.isInteger(restaurantId) || restaurantId <= 0) {
        return res.status(400).json({ error: 'Invalid restaurantId.' });
      }
      const allowed = await verifyRestaurantTenant(
        restaurantId,
        Number(req.organisationId || 0),
        req.idToken
      );
      if (!allowed) {
        return res.status(403).json({ error: 'Forbidden: restaurant ownership verification failed.' });
      }

      const ownerUid = req.user!.uid;
      const idToken = req.idToken!;

      // Pull approved menu items from Firestore & active POS federation imports
      const [firestoreMenu, imports] = await Promise.all([
        queryCollection<Record<string, unknown>>(
          `restaurants/${restaurantId}`,
          'menuItems',
          [{ field: 'ownerUid', op: 'EQUAL', value: ownerUid }],
          idToken
        ).catch(() => []),
        listEcosystemRecords<EcosystemImportRecord>(
          restaurantId,
          ownerUid,
          idToken,
          'import_record'
        ).catch(() => []),
      ]);

      const posImportedMenu = imports
        .filter((i) => i.sourceProjectId === 'paanagam-ai-pos' && i.activationStatus === 'active')
        .map((i) => ({ ...i.data, id: i.sourceRecordId, name: i.title }));

      // Merge live POS/Firestore items first, then verified canonical baseline for missing core items
      const combinedSanitized = sanitizePublicMenuItems([
        ...posImportedMenu,
        ...firestoreMenu,
        ...VERIFIED_CANONICAL_PUBLIC_MENU.map((m) => ({ ...m })),
      ]);

      // Optional owner-confirmed GeoCoordinates (never guessed)
      let geoCoordinates: VerifiedGeoCoordinates =
        getActivePublicValayapattySnapshot().profile.geoCoordinates;

      if (req.body?.clearGeoCoordinates === true) {
        geoCoordinates = { ...OFFICIAL_VALAYAPATTY_IDENTITY.geoCoordinates };
      } else if (
        req.body?.ownerConfirmedCoordinates === true ||
        (req.body?.verifiedGeoCoordinates && typeof req.body.verifiedGeoCoordinates === 'object')
      ) {
        const rawLat = req.body?.verifiedGeoCoordinates?.latitude ?? req.body?.latitude;
        const rawLng = req.body?.verifiedGeoCoordinates?.longitude ?? req.body?.longitude;
        const lat = Number(rawLat);
        const lng = Number(rawLng);
        if (
          !Number.isFinite(lat) ||
          !Number.isFinite(lng) ||
          lat < -90 ||
          lat > 90 ||
          lng < -180 ||
          lng > 180
        ) {
          return res.status(400).json({ error: 'Invalid numeric latitude/longitude coordinates.' });
        }
        geoCoordinates = {
          verified: true,
          latitude: Number(lat.toFixed(6)),
          longitude: Number(lng.toFixed(6)),
          verifiedBy: req.user?.email || ownerUid,
          verifiedAt: new Date().toISOString(),
          statusLabel: 'Owner-Verified GeoCoordinates Published',
        };
      }

      const snapshot = buildPublicSnapshot({
        items: combinedSanitized,
        syncSource:
          posImportedMenu.length > 0 || firestoreMenu.length > 0
            ? 'firebase_pos_sync'
            : 'verified_canonical_baseline',
        geoCoordinates,
      });

      setActivePublicValayapattySnapshot(snapshot);

      // Persist sanitized public website snapshot into owner's Firestore ecosystemRecords
      let persistedToFirestore = true;
      await setDoc(
        `restaurants/${restaurantId}/ecosystemRecords/public_valayapatty_snapshot`,
        {
          id: 'public_valayapatty_snapshot',
          restaurantId,
          ownerUid,
          recordType: 'public_website_snapshot',
          canonicalUrl: snapshot.profile.canonicalUrl,
          priceRangeDisplay: snapshot.priceRangeDisplay,
          itemCount: snapshot.items.length,
          faqCount: snapshot.faqs.length,
          syncSource: snapshot.syncSource,
          snapshotHash: snapshot.snapshotHash,
          geoCoordinatesVerified: snapshot.profile.geoCoordinates.verified,
          geoLatitude: snapshot.profile.geoCoordinates.latitude,
          geoLongitude: snapshot.profile.geoCoordinates.longitude,
          publicItems: snapshot.items,
          syncedAt: snapshot.syncedAt,
          updatedAt: snapshot.syncedAt,
        },
        idToken
      ).catch((err) => {
        persistedToFirestore = false;
        console.warn('[Public Landing Firestore Snapshot Warning]', err?.message || err);
      });

      res.json({
        ok: true,
        snapshot,
        syncedMenuCount: snapshot.items.length,
        persistedToFirestore,
        jsonLd: buildValayapattyJsonLd(snapshot),
        message: `Synced ${snapshot.items.length} approved public menu item(s) and ${snapshot.faqs.length} bilingual FAQs to /valayapatty-cafe.`,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to sync public Valayapatty landing page.' });
    }
  }
);
