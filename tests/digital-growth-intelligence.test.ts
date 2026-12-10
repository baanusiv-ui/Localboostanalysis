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
  classifyFeedbackMultilingual,
  decideGrowthContentQueueItem,
  generateGrowthCsvReport,
  getOrCreateGrowthConfig,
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

  const expectedTabs = {
    SEO: 'search_intelligence',
    GEO: 'ai_visibility',
    AEO: 'ai_visibility',
    LLMO: 'ai_visibility',
    LSEO: 'local_intelligence',
    HYPERLOCAL_SEO: 'local_intelligence',
    VSO: 'voice_search',
    ENTITY_SEO: 'ai_visibility',
    TECHNICAL_SEO: 'technical_audit',
    MULTILINGUAL_SEO: 'technical_audit',
    IMAGE_SEO: 'technical_audit',
    SXO: 'conversion_intelligence',
    UXO: 'conversion_intelligence',
    CRO: 'conversion_intelligence',
    SMO: 'social_content',
    SSO: 'social_content',
    VIDEO_SEO: 'social_content',
    ORM: 'reputation_sentiment',
    CUSTOMER_RETENTION: 'customer_retention',
  };
  const actualCodes: string[] = ws.overview.disciplines.map((d) => d.code);
  for (const [code, tab] of Object.entries(expectedTabs)) {
    const discipline = ws.overview.disciplines.find((item) => item.code === code);
    assert.ok(discipline, `Missing discipline ${code}`);
    assert.equal(discipline.targetSubTab, tab, `${code} action destination`);
    assert.ok(discipline.primaryAction.trim(), `${code} lacks a recommendation`);
    assert.ok(discipline.observedMetricLabel.trim(), `${code} lacks a data availability label`);
    assert.ok(discipline.evidence, `${code} lacks source attribution`);
    assert.ok(discipline.evidence.source.trim(), `${code} has an empty source label`);
    assert.equal(discipline.evidence.observedAt, null, `${code} has no dated source in this empty workspace`);
  }
  assert.equal(actualCodes.includes('ASO'), false, 'ASO must not be in active 19 disciplines');
  assert.equal(ws.overview.deferredModules[0]?.code, 'ASO');
  assert.equal(ws.overview.deferredModules[0]?.status, 'deferred');

  setPbosPersistenceAdapterForTests(null);
});

test('Growth property edits validate, persist per outlet and never authorize search metrics', async () => {
  const adapter = createInMemoryPbosAdapter();
  const outletId = 'valayapatty-main';
  await updateGrowthConfig({
    outletId,
    actorUid: 'test-owner',
    adapter,
    patch: {
      publicWebsiteUrl: 'https://example.org/audit',
      searchConsoleSiteUrl: 'sc-domain:example.org',
      bingSiteUrl: '',
      googleSearchConsoleConnected: true,
      bingWebmasterConnected: true,
    },
  });
  const config = await getOrCreateGrowthConfig({ outletId, adapter });
  assert.equal(config.searchConsoleSiteUrl, 'sc-domain:example.org');
  assert.equal(config.bingSiteUrl, '');
  assert.notEqual((await getOrCreateGrowthConfig({ outletId: 'other-outlet', adapter })).searchConsoleSiteUrl, config.searchConsoleSiteUrl);
  await assert.rejects(updateGrowthConfig({
    outletId, actorUid: 'test-owner', adapter,
    patch: { searchConsoleSiteUrl: 'javascript:alert(1)' },
  }), /Invalid search property address/);
  assert.deepEqual(await getOrCreateGrowthConfig({ outletId, adapter }), config);

  const workspace = await buildDigitalGrowthWorkspace({ outletId, restaurantId: 1, adapter });
  assert.equal(workspace.searchIntelligence.googleSearchConsole.connected, false);
  assert.equal(workspace.searchIntelligence.googleSearchConsole.impressions, null);
  assert.equal(workspace.searchIntelligence.bingWebmaster.connected, false);
  assert.equal(workspace.overview.disciplines.find(({ code }) => code === 'SEO')?.dataSourceKind, 'insufficient_data');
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

test('Growth alert acknowledgements survive reload and are scoped to the outlet', async () => {
  const adapter = createInMemoryPbosAdapter();
  const outletId = 'valayapatty-main';
  const fixture = { outletId, organisationId: 12, restaurantId: 1, adapter };
  const first = await buildDigitalGrowthWorkspace(fixture);
  const searchAlert = first.alerts.find((alert) => alert.discipline === 'SEO');
  assert.ok(searchAlert);
  assert.equal(searchAlert.acknowledged, false);
  const acknowledgement = { ...fixture, alertId: searchAlert.id, actorUid: 'test-owner' };
  assert.equal(await acknowledgeGrowthAlert({ ...acknowledgement, outletId: 'different-outlet' }), null);
  const [updated, retry] = await Promise.all([
    acknowledgeGrowthAlert(acknowledgement),
    acknowledgeGrowthAlert({ ...acknowledgement, actorUid: 'other-test-owner' }),
  ]);
  assert.deepEqual(updated, retry);
  assert.ok(['test-owner', 'other-test-owner'].includes(updated?.acknowledgedByUid ?? ''));
  assert.equal(updated?.acknowledged, true);
  assert.deepEqual((await buildDigitalGrowthWorkspace(fixture)).alerts.find((alert) => alert.id === searchAlert.id), updated);
  const otherOrganisation = await buildDigitalGrowthWorkspace({ ...fixture, organisationId: 13 });
  assert.equal(otherOrganisation.alerts.find((alert) => alert.id === searchAlert.id)?.acknowledged, false);
  assert.deepEqual(await acknowledgeGrowthAlert(acknowledgement), updated);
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
    assert.equal(ws.overview.disciplines.find((item) => item.code === 'IMAGE_SEO')?.evidence?.observedAt, report.auditedAt);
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
