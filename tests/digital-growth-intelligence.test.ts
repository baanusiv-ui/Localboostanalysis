import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  createInMemoryPbosAdapter,
  PBOS_FIRESTORE_COLLECTIONS as C,
  setPbosPersistenceAdapterForTests,
} from '../src/services/pbos-firestore-store.ts';
import {
  ingestReviewAndAnalyzeSentiment,
  recordBillAndRunWorkflows,
  resetPbosStoreForTests,
  seedInactiveCustomerForTest,
  submitPublicWebsiteOrder,
} from '../src/services/pbos-internal-workflows.ts';
import {
  acknowledgeGrowthAlert,
  buildDigitalGrowthWorkspace,
  getOrCreateGrowthConfig,
  classifyFeedbackMultilingual,
  decideGrowthContentQueueItem,
  generateGrowthCsvReport,
  resolveDateWindow,
  runLiveTechnicalWebsiteAudit,
  updateGrowthConfig,
  validateAuditTargetUrl,
} from '../src/services/digital-growth-engine.ts';
import { requirePbosPermission } from '../src/routes/pbos.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';

function invokeMiddleware(
  mw: ReturnType<typeof requirePbosPermission>,
  reqOverrides: Partial<AuthRequest> & { headers?: Record<string, string>; query?: any; body?: any }
) {
  let statusCode = 200;
  let body: any = null;
  let nextCalled = false;
  const req = {
    headers: {},
    query: {},
    body: {},
    organisationId: 500,
    authorizedOutletIds: ['valayapatty-main'],
    ...reqOverrides,
  } as AuthRequest;
  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
  } as any;
  mw(req, res, () => {
    nextCalled = true;
  });
  return { statusCode, body, nextCalled };
}

test('1. All 19 optimization disciplines present and ASO explicitly deferred', async () => {
  const adapter = createInMemoryPbosAdapter();
  setPbosPersistenceAdapterForTests(adapter);
  resetPbosStoreForTests();

  const ws = await buildDigitalGrowthWorkspace({
    outletId: 'valayapatty-cafe',
    restaurantId: 1,
    dateFilter: { range: 'weekly' },
    adapter,
  });

  assert.equal(ws.overview.disciplinesCount, 19);
  assert.equal(ws.overview.disciplines.length, 19);

  const expectedCodes = [
    'SEO',
    'GEO',
    'AEO',
    'LLMO',
    'LSEO',
    'HYPERLOCAL_SEO',
    'VSO',
    'ENTITY_SEO',
    'TECHNICAL_SEO',
    'MULTILINGUAL_SEO',
    'IMAGE_SEO',
    'SXO',
    'UXO',
    'CRO',
    'SMO',
    'SSO',
    'VIDEO_SEO',
    'ORM',
    'CUSTOMER_RETENTION',
  ];
  const actualCodes: string[] = ws.overview.disciplines.map((d) => d.code);
  for (const code of expectedCodes) {
    assert.ok(actualCodes.includes(code), `Missing discipline ${code}`);
  }
  assert.equal(actualCodes.includes('ASO'), false, 'ASO must not be in active 19 disciplines');
  assert.equal(ws.overview.deferredModules[0]?.code, 'ASO');
  assert.equal(ws.overview.deferredModules[0]?.status, 'deferred');

  setPbosPersistenceAdapterForTests(null);
});

test('2. Date filters (daily, weekly, monthly, custom) resolve accurate windows', () => {
  const daily = resolveDateWindow({ range: 'daily' });
  assert.equal(daily.days, 1);

  const weekly = resolveDateWindow({ range: 'weekly' });
  assert.equal(weekly.days, 7);

  const monthly = resolveDateWindow({ range: 'monthly' });
  assert.equal(monthly.days, 30);

  const custom = resolveDateWindow({
    range: 'custom',
    startDate: '2026-11-01',
    endDate: '2026-11-10',
  });
  assert.equal(custom.range, 'custom');
  assert.equal(custom.days, 10);
  assert.ok(custom.startIso.startsWith('2026-11-01'));
});

test('3. Zero-fabrication invariants: disconnected Search Console/Bing return null, unconfirmed requests never counted as revenue, RFM & opt-in enforced', async () => {
  const adapter = createInMemoryPbosAdapter();
  setPbosPersistenceAdapterForTests(adapter);
  resetPbosStoreForTests();

  // Submit 1 public website order request (not yet confirmed paid bill)
  await submitPublicWebsiteOrder({
    outletId: 'valayapatty-main',
    customerName: 'Karthik',
    customerPhone: '+919876543210',
    serviceMode: 'pickup',
    items: [{ sku: 'PG-001', qty: 2 }],
    adapter,
  });

  // Confirm 1 POS bill
  const billRes = await recordBillAndRunWorkflows({
    outletId: 'valayapatty-main',
    sourceChannel: 'pos_counter',
    paymentMode: 'upi',
    paymentStatus: 'confirmed',
    items: [{ sku: 'PG-002', qty: 2 }],
    customerPhone: '+919111111111',
    customerName: 'Meena',
    whatsappOptIn: true,
    adapter,
  });

  // Seed 1 inactive non-opted-in customer (total customers = 2 < 3 -> insufficient RFM)
  await seedInactiveCustomerForTest({
    outletId: 'valayapatty-main',
    customerName: 'Ramesh',
    customerPhone: '+919222222222',
    daysAgo: 30,
    lifetimeSpendInr: 450,
    whatsappOptIn: false,
    adapter,
  });

  const ws = await buildDigitalGrowthWorkspace({
    outletId: 'valayapatty-main',
    restaurantId: 1,
    dateFilter: { range: 'weekly' },
    adapter,
  });

  // Search Console & Bing disconnected -> strictly null metrics
  assert.equal(ws.searchIntelligence.googleSearchConsole.connected, false);
  assert.equal(ws.searchIntelligence.googleSearchConsole.status, 'disconnected');
  assert.equal(ws.searchIntelligence.googleSearchConsole.impressions, null);
  assert.equal(ws.searchIntelligence.googleSearchConsole.clicks, null);
  assert.equal(ws.searchIntelligence.bingWebmaster.impressions, null);

  // Strict separation: 1 web request vs 1 confirmed bill
  assert.equal(ws.conversionIntelligence.enquiriesAndRequests.websiteOrderRequests, 1);
  assert.equal(ws.conversionIntelligence.confirmedConversions.confirmedBillsCount, 1);
  assert.equal(
    ws.conversionIntelligence.confirmedConversions.confirmedRevenueInr,
    billRes.bill.grandTotalInr
  );

  // RFM requires >= 3 customers with order history
  assert.equal(ws.customerRetention.hasSufficientRfmData, false);

  // Opt-in enforcement: Ramesh (whatsappOptIn: false) must NOT be birthday eligible
  const ramesh = ws.customerRetention.customers.find((c) => c.customerName === 'Ramesh');
  assert.ok(ramesh);
  assert.equal(ramesh.whatsappOptIn, false);
  assert.equal(ramesh.birthdayOfferEligible, false);

  setPbosPersistenceAdapterForTests(null);
});

test('4. Multilingual feedback classifier detects Tamil, English, Tanglish & urgent complaints', async () => {
  const urgentTamil = classifyFeedbackMultilingual(
    'கடையில் சுத்தம் இல்லை, காபி ஆறிப்போய் இருந்தது, waste',
    1
  );
  assert.equal(urgentTamil.language, 'ta');
  assert.equal(urgentTamil.isUrgent, true);
  assert.ok(urgentTamil.categories.includes('urgent'));
  assert.ok(urgentTamil.categories.includes('cleanliness'));
  assert.ok(urgentTamil.categories.includes('food_quality'));

  const tanglish = classifyFeedbackMultilingual(
    'Filter coffee semma taste, price romba reasonable anna',
    5
  );
  assert.equal(tanglish.language, 'tanglish');
  assert.ok(tanglish.categories.includes('positive'));
  assert.ok(tanglish.categories.includes('pricing'));
  assert.ok(tanglish.categories.includes('food_quality'));

  const adapter = createInMemoryPbosAdapter();
  setPbosPersistenceAdapterForTests(adapter);
  resetPbosStoreForTests();

  await ingestReviewAndAnalyzeSentiment({
    outletId: 'valayapatty-main',
    authorName: 'Senthil',
    rating: 2,
    reviewText: 'Wait time was very slow and table cleanliness needs improvement',
    useGemini: false,
    adapter,
  });

  const ws = await buildDigitalGrowthWorkspace({
    outletId: 'valayapatty-main',
    restaurantId: 1,
    dateFilter: { range: 'weekly' },
    adapter,
  });

  assert.equal(ws.reputationSentiment.totalReviews, 1);
  assert.ok(ws.reputationSentiment.categoryCounts.service >= 1);
  assert.ok(ws.reputationSentiment.categoryCounts.cleanliness >= 1);

  setPbosPersistenceAdapterForTests(null);
});

test('5. Human approval gate enforces pending_human_approval and requires explicit decision', async () => {
  const adapter = createInMemoryPbosAdapter();
  setPbosPersistenceAdapterForTests(adapter);

  const draft = {
    id: 'gc_test_1',
    outletId: 'valayapatty-cafe',
    kind: 'social_post' as const,
    channel: 'instagram' as const,
    language: 'bilingual' as const,
    title: 'Morning 5 AM Filter Coffee',
    captionOrBody: 'வளையப்பட்டி திருச்சி சாலையில் காலை 5 மணி பில்டர் காபி!',
    hashtags: ['#PaanagamCafe', '#Valayapatty'],
    approvalStatus: 'pending_human_approval' as const,
    requiresHumanApproval: true as const,
    approvedByUid: null,
    approvedAt: null,
    rejectionReason: null,
    generatedByModel: 'gemini-4-hydrogen',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  await adapter.setDoc(C.growthContentQueue, draft.id, draft);

  const approved = await decideGrowthContentQueueItem({
    outletId: 'valayapatty-cafe',
    itemId: draft.id,
    decision: 'approve',
    actorUid: 'owner_uid_1',
    adapter,
  });
  assert.equal(approved.approvalStatus, 'approved_ready');
  assert.equal(approved.approvedByUid, 'owner_uid_1');

  const rejected = await decideGrowthContentQueueItem({
    outletId: 'valayapatty-cafe',
    itemId: draft.id,
    decision: 'reject',
    actorUid: 'owner_uid_1',
    rejectionReason: 'Needs updated festival date',
    adapter,
  });
  assert.equal(rejected.approvalStatus, 'rejected');
  assert.equal(rejected.rejectionReason, 'Needs updated festival date');

  setPbosPersistenceAdapterForTests(null);
});

test('6. SSRF guard blocks internal IPs and live HTTP technical audit inspects real HTML, JSON-LD & broken links', async () => {
  // Without test override, localhost and private metadata IPs MUST be blocked
  delete process.env.PBOS_ALLOW_LOCALHOST_AUDIT_FOR_TESTS;
  assert.equal(validateAuditTargetUrl('http://127.0.0.1:3000').valid, false);
  assert.equal(validateAuditTargetUrl('http://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(validateAuditTargetUrl('http://10.0.0.5/admin').valid, false);
  assert.equal(validateAuditTargetUrl('https://96degree.co.in/valayapatty-cafe').valid, true);

  // Spin up temporary HTTP test server to exercise live fetch parsing end-to-end
  const server = http.createServer((req, res) => {
    if (req.url === '/robots.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('User-agent: *\nAllow: /\nSitemap: /sitemap.xml\n');
      return;
    }
    if (req.url === '/sitemap.xml') {
      res.writeHead(200, { 'Content-Type': 'application/xml' });
      res.end('<urlset><url><loc>https://96degree.co.in/valayapatty-cafe</loc></url></urlset>');
      return;
    }
    if (req.url === '/broken-menu-page') {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'x-content-type-options': 'nosniff',
    });
    res.end(`<!doctype html>
<html lang="en">
  <head>
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Paanagam Café Valayapatty | Authentic South Indian Filter Coffee & Snacks</title>
    <meta name="description" content="Visit Paanagam Café at 3/15 Trichy Road, Valayapatty, Namakkal 637020 for filter coffee, karupatti coffee, and evening snacks from 5 AM to 8 PM." />
    <link rel="canonical" href="https://96degree.co.in/valayapatty-cafe" />
    <script type="application/ld+json">
      {"@context":"https://schema.org","@type":"CafeOrCoffeeShop","name":"Paanagam Café"}
    </script>
  </head>
  <body>
    <h1>பானகம் கஃபே வளையப்பட்டி — Paanagam Café Valayapatty Namakkal</h1>
    <p>Address: 3/15 Trichy Road, Valayapatty, Namakkal, Tamil Nadu 637020. Call +91 7871797171. அதிகாலை 5 மணி முதல் இரவு 8 மணி வரை சுத்தமான பில்டர் காபி.</p>
    <img src="/coffee.jpg" />
    <a href="/broken-menu-page">Broken Menu</a>
  </body>
</html>`);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  try {
    process.env.PBOS_ALLOW_LOCALHOST_AUDIT_FOR_TESTS = '1';
    const adapter = createInMemoryPbosAdapter();
    setPbosPersistenceAdapterForTests(adapter);

    const targetUrl = `http://127.0.0.1:${port}/valayapatty-cafe`;
    await updateGrowthConfig({
      outletId: 'valayapatty-cafe',
      patch: { publicWebsiteUrl: targetUrl },
      actorUid: 'owner_test',
      adapter,
    });

    const report = await runLiveTechnicalWebsiteAudit({
      outletId: 'valayapatty-cafe',
      targetUrl,
      adapter,
    });

    assert.equal(report.reachable, true);
    assert.equal(report.httpStatus, 200);
    assert.equal(report.summary.robotsTxtPresent, true);
    assert.equal(report.summary.sitemapXmlPresent, true);
    assert.equal(report.summary.sitemapUrlCount, 1);
    assert.ok(report.summary.jsonLdTypes.includes('CafeOrCoffeeShop'));
    assert.ok(report.summary.tamilCharactersDetected > 20);
    assert.equal(report.summary.imagesMissingAlt, 1);
    assert.equal(report.summary.brokenLinks.length, 1);
    assert.equal(report.summary.brokenLinks[0]?.status, 404);
    assert.ok(report.websitePatchSuggestions.length >= 1);
    assert.ok(report.aiStudioPrompts.length >= 1);

    // Export CSV test
    const ws = await buildDigitalGrowthWorkspace({
      outletId: 'valayapatty-cafe',
      dateFilter: { range: 'weekly' },
      adapter,
    });
    const csv = generateGrowthCsvReport(ws);
    assert.ok(csv.includes('DISCIPLINE,SEO,'));
    assert.ok(csv.includes('DISCIPLINE,CUSTOMER_RETENTION,'));
  } finally {
    delete process.env.PBOS_ALLOW_LOCALHOST_AUDIT_FOR_TESTS;
    setPbosPersistenceAdapterForTests(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('7. Growth RBAC denies customer & cashier, fails closed without outlet membership, allows viewer read-only, and allows marketing_staff/owner manage', () => {
  const readMw = requirePbosPermission('seo_geo:read');
  const manageMw = requirePbosPermission('seo_geo:manage');

  assert.equal(
    invokeMiddleware(readMw, { memberRole: 'customer', assignedOutletIds: ['valayapatty-main'] }).statusCode,
    403
  );
  assert.equal(
    invokeMiddleware(readMw, { memberRole: 'cashier', assignedOutletIds: ['valayapatty-main'] }).statusCode,
    403
  );
  // Fail-closed outlet isolation: viewer with empty assignedOutletIds MUST be denied 403
  assert.equal(
    invokeMiddleware(readMw, { memberRole: 'viewer', assignedOutletIds: [] }).statusCode,
    403
  );
  assert.equal(
    invokeMiddleware(readMw, { memberRole: 'viewer', assignedOutletIds: ['valayapatty-main'] }).nextCalled,
    true
  );
  assert.equal(
    invokeMiddleware(manageMw, { memberRole: 'viewer', assignedOutletIds: ['valayapatty-main'] }).statusCode,
    403
  );
  assert.equal(
    invokeMiddleware(manageMw, { memberRole: 'marketing_staff', assignedOutletIds: ['valayapatty-main'] }).nextCalled,
    true
  );
  assert.equal(invokeMiddleware(manageMw, { memberRole: 'owner' }).nextCalled, true);
  assert.equal(invokeMiddleware(manageMw, { memberRole: 'owner', authorizedOutletIds: [] }).statusCode, 403);
  assert.equal(invokeMiddleware(readMw, { memberRole: 'viewer', assignedOutletIds: ['valayapatty-main'], authorizedOutletIds: [] }).statusCode, 403);
  assert.equal(invokeMiddleware(manageMw, { memberRole: 'marketing_staff', assignedOutletIds: ['valayapatty-main'], authorizedOutletIds: ['other-outlet'] }).statusCode, 403);
});

test('Growth property edits preserve cleared fields and never grant provider authorization', async () => {
  const adapter = createInMemoryPbosAdapter();
  const outletId = 'valayapatty-main';
  await updateGrowthConfig({ outletId, actorUid: 'fixture-owner', adapter, patch: {
    publicWebsiteUrl: 'https://example.org/audit', searchConsoleSiteUrl: 'sc-domain:example.org',
    bingSiteUrl: '', googleSearchConsoleConnected: true, bingWebmasterConnected: true,
  } });
  const config = await getOrCreateGrowthConfig({ outletId, adapter });
  assert.equal(config.searchConsoleSiteUrl, 'sc-domain:example.org');
  assert.equal(config.bingSiteUrl, '');
  assert.equal(config.googleSearchConsoleConnected, false);
  assert.equal(config.bingWebmasterConnected, false);
  for (const value of ['javascript:alert(1)', 'https://user:pass@example.org', 'sc-domain:-bad.example.org']) {
    await assert.rejects(updateGrowthConfig({ outletId, actorUid: 'fixture-owner', adapter, patch: { searchConsoleSiteUrl: value } }), /Invalid search property address/);
  }
  assert.deepEqual(await getOrCreateGrowthConfig({ outletId, adapter }), config);
  const workspace = await buildDigitalGrowthWorkspace({ outletId, restaurantId: 1, adapter });
  assert.equal(workspace.searchIntelligence.googleSearchConsole.connected, false);
  assert.equal(workspace.searchIntelligence.googleSearchConsole.impressions, null);
  assert.equal(workspace.searchIntelligence.bingWebmaster.connected, false);
});

test('Growth alert acknowledgement persists for exact scoped evidence and rejects cross-tenant reuse', async () => {
  const adapter = createInMemoryPbosAdapter();
  const fixture = { outletId: 'valayapatty-main', organisationId: 12, restaurantId: 1, ownerUid: 'fixture-owner', adapter };
  const first = await buildDigitalGrowthWorkspace(fixture);
  const alert = first.alerts.find(a => a.discipline === 'SEO');
  assert.ok(alert && !alert.acknowledged && alert.evidenceKey);
  const request = { ...fixture, alertId: alert.id, actorUid: 'fixture-owner', expectedEvidenceKey: alert.evidenceKey };
  assert.equal(await acknowledgeGrowthAlert({ ...request, outletId: 'other-outlet' }), null);
  const [updated, retry] = await Promise.all([acknowledgeGrowthAlert(request), acknowledgeGrowthAlert(request)]);
  assert.ok(updated?.acknowledged);
  assert.deepEqual(updated, retry);
  assert.deepEqual((await buildDigitalGrowthWorkspace(fixture)).alerts.find(a => a.id === alert.id), updated);
  assert.equal((await buildDigitalGrowthWorkspace({ ...fixture, organisationId: 13 })).alerts.find(a => a.id === alert.id)?.acknowledged, false);
  assert.equal((await buildDigitalGrowthWorkspace({ ...fixture, restaurantId: 2 })).alerts.find(a => a.id === alert.id)?.acknowledged, false);
  await updateGrowthConfig({ outletId: fixture.outletId, actorUid: fixture.ownerUid, adapter, patch: { searchConsoleSiteUrl: 'sc-domain:changed.example.org' } });
  const changed = (await buildDigitalGrowthWorkspace(fixture)).alerts.find(a => a.id === alert.id);
  assert.ok(changed?.evidenceKey && !changed.acknowledged);
  assert.equal(await acknowledgeGrowthAlert(request), null);
  assert.ok((await acknowledgeGrowthAlert({ ...request, expectedEvidenceKey: changed.evidenceKey }))?.acknowledged);
});

test('Growth first-time persistence uses scoped query and conditional create, never missing document GET', async () => {
  const baseAdapter = createInMemoryPbosAdapter();
  const adapter = { ...baseAdapter,
    async getDoc<T = Record<string, any>>(collection: string, id: string): Promise<T | null> {
      if (collection === C.growthConfig || collection === C.growthAlerts) throw new Error('fixture missing-document GET forbidden');
      return baseAdapter.getDoc<T>(collection, id);
    },
    async runTransaction<T>(fn: Parameters<typeof baseAdapter.runTransaction<T>>[0]): Promise<T> {
      return baseAdapter.runTransaction(tx => fn({ ...tx,
        async get<D = Record<string, any>>(collection: string, id: string): Promise<D | null> {
          if (collection === C.growthConfig || collection === C.growthAlerts) throw new Error('fixture missing-document transaction GET forbidden');
          return tx.get<D>(collection, id);
        },
      }));
    },
  };
  const fixture = { outletId: 'valayapatty-main', organisationId: 12, restaurantId: 1, ownerUid: 'fixture-owner', adapter };
  const initial = await getOrCreateGrowthConfig(fixture);
  assert.equal(initial.googleSearchConsoleConnected, false);
  await updateGrowthConfig({ ...fixture, actorUid: fixture.ownerUid, patch: { searchConsoleSiteUrl: 'sc-domain:example.org' } });
  const alert = (await buildDigitalGrowthWorkspace(fixture)).alerts.find(a => a.discipline === 'SEO');
  assert.ok(alert?.evidenceKey);
  assert.ok((await acknowledgeGrowthAlert({ ...fixture, actorUid: fixture.ownerUid, alertId: alert.id, expectedEvidenceKey: alert.evidenceKey }))?.acknowledged);
  assert.equal((await baseAdapter.queryDocs(C.growthAlerts)).length, 1);
});
