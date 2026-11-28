import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import {
  buildPublicSnapshot,
  buildValayapattyJsonLd,
  CANONICAL_DOMAIN,
  generateRobotsTxt,
  generateSitemapXml,
  renderValayapattyLandingHtml,
  sanitizePublicMenuItems,
  VALAYAPATTY_CANONICAL_URL,
} from '../src/services/public-landing-service.ts';
import { publicCrawlerRouter, publicWebsiteApiRouter } from '../src/routes/public-website.ts';

async function withTestServer<T>(fn: (baseUrl: string) => Promise<T>): Promise<T> {
  const app = express();
  app.use(express.json());
  app.use('/api/v1', publicWebsiteApiRouter);
  app.use('/', publicCrawlerRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    return await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('sanitizePublicMenuItems strips SOP/BOM/costing fields and excludes inactive items', () => {
  const rawPosAndSopItems = [
    {
      id: 'sop-101',
      name: 'Traditional Filter Coffee',
      tamilName: 'பாரம்பரிய பில்டர் காபி',
      sellingPrice: 20,
      status: 'active',
      category: 'Coffee',
      ingredients: [{ name: 'Chicory Blend', qtyGrams: 18, costInr: 4.5 }],
      wastagePercent: 5,
      packagingCost: 2.5,
      targetFoodCostPercent: 28,
      historicalCost: 6.2,
      prepStepsEn: 'Internal secret prep steps',
      ccpNotesEn: 'Boil at 94C',
    },
    {
      id: 'sop-draft',
      name: 'Internal Test Drink',
      sellingPrice: 55,
      status: 'draft',
      available: false,
    },
  ];

  const sanitized = sanitizePublicMenuItems(rawPosAndSopItems);
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].name, 'Traditional Filter Coffee');
  assert.equal(sanitized[0].priceInr, 20);
  assert.equal(sanitized[0].priceDisplay, '₹20');

  const serialized = JSON.stringify(sanitized[0]);
  assert.equal(serialized.includes('ingredients'), false);
  assert.equal(serialized.includes('wastagePercent'), false);
  assert.equal(serialized.includes('packagingCost'), false);
  assert.equal(serialized.includes('targetFoodCostPercent'), false);
  assert.equal(serialized.includes('historicalCost'), false);
  assert.equal(serialized.includes('prepStepsEn'), false);
  assert.equal(serialized.includes('ccpNotesEn'), false);
});

test('JSON-LD includes CafeOrCoffeeShop, Menu, BreadcrumbList, FAQPage and omits ratings/reviews/unverified geo', () => {
  const snapshot = buildPublicSnapshot({});
  const jsonLd = buildValayapattyJsonLd(snapshot) as { '@context': string; '@graph': Array<Record<string, any>> };

  assert.equal(jsonLd['@context'], 'https://schema.org');
  assert(Array.isArray(jsonLd['@graph']));

  const cafeNode = jsonLd['@graph'].find((n) =>
    Array.isArray(n['@type'])
      ? n['@type'].includes('CafeOrCoffeeShop')
      : n['@type'] === 'CafeOrCoffeeShop'
  );
  const breadcrumbNode = jsonLd['@graph'].find((n) => n['@type'] === 'BreadcrumbList');
  const faqNode = jsonLd['@graph'].find((n) => n['@type'] === 'FAQPage');

  assert(cafeNode, 'CafeOrCoffeeShop node must exist');
  assert(breadcrumbNode, 'BreadcrumbList node must exist');
  assert(faqNode, 'FAQPage node must exist');

  // Strict data integrity rules
  assert.equal('aggregateRating' in cafeNode, false, 'aggregateRating must be omitted');
  assert.equal('review' in cafeNode, false, 'review must be omitted');
  assert.equal('geo' in cafeNode, false, 'unverified GeoCoordinates must be omitted');

  // Verified NAP & Hours
  assert.equal(cafeNode.telephone, '+91 7871797171');
  assert.equal(cafeNode.address.streetAddress, '3/15 Trichy Road, Valayapatty');
  assert.equal(cafeNode.address.addressLocality, 'Namakkal');
  assert.equal(cafeNode.address.postalCode, '637020');
  assert.equal(cafeNode.openingHoursSpecification[0].opens, '05:00');
  assert.equal(cafeNode.openingHoursSpecification[0].closes, '20:00');

  // All 8 bilingual FAQs present
  assert.equal(faqNode.mainEntity.length, 8);
});

test('HTML renderer escapes script breakouts and outputs semantic crawler-ready HTML', () => {
  const maliciousItems = sanitizePublicMenuItems([
    {
      id: 'xss-check',
      name: 'Filter Coffee </script><script>alert(1)</script>',
      sellingPrice: 20,
      status: 'active',
    },
  ]);
  const snapshot = buildPublicSnapshot({ items: maliciousItems });
  const html = renderValayapattyLandingHtml(snapshot);

  assert.equal(html.includes('<script>alert(1)</script>'), false, 'raw script tag must be escaped');
  assert(html.includes('<h1'), 'must include semantic h1');
  assert(html.includes('<address'), 'must include semantic address');
  assert(html.includes('<dl'), 'must include semantic dl');
  assert(html.includes('<article'), 'must include semantic article');
  assert(html.includes('application/ld+json'), 'must include JSON-LD in head');
  assert(html.includes(VALAYAPATTY_CANONICAL_URL), 'must include canonical URL');
  assert(html.includes('27.12.2026'), 'must include planned opening date');
  assert(html.includes('05:00–20:00'), 'must include verified opening hours');
  assert(html.includes('+91 7871797171'), 'must include verified phone');
});

test('robots.txt and sitemap.xml follow crawler policy and canonical 96degree.co.in URLs', () => {
  const robots = generateRobotsTxt(CANONICAL_DOMAIN);
  for (const bot of ['Googlebot', 'OAI-SearchBot', 'PerplexityBot', 'ChatGPT-User', 'Google-Extended']) {
    assert(robots.includes(`User-agent: ${bot}`), `robots.txt must allow ${bot}`);
  }
  for (const blocked of ['/admin', '/pos', '/api', '/billing', '/settings']) {
    assert(robots.includes(`Disallow: ${blocked}`), `robots.txt must block ${blocked}`);
  }
  assert(robots.includes(`Sitemap: ${CANONICAL_DOMAIN}/sitemap.xml`));

  const sitemap = generateSitemapXml(buildPublicSnapshot({}), CANONICAL_DOMAIN);
  assert(sitemap.includes(`<loc>${CANONICAL_DOMAIN}/</loc>`));
  assert(sitemap.includes(`<loc>${VALAYAPATTY_CANONICAL_URL}</loc>`));
});

test('Express routes serve /valayapatty-cafe, /robots.txt, /sitemap.xml, public JSON, and enforce auth on sync', async () => {
  await withTestServer(async (baseUrl) => {
    const htmlRes = await fetch(`${baseUrl}/valayapatty-cafe`);
    assert.equal(htmlRes.status, 200);
    assert(htmlRes.headers.get('content-type')?.includes('text/html'));
    const html = await htmlRes.text();
    assert(html.includes('Paanagam Café'));
    assert(html.includes('பானகம்'));
    assert(html.includes('Traditional Filter Coffee'));

    const robotsRes = await fetch(`${baseUrl}/robots.txt`);
    assert.equal(robotsRes.status, 200);
    assert(robotsRes.headers.get('content-type')?.includes('text/plain'));

    const sitemapRes = await fetch(`${baseUrl}/sitemap.xml`);
    assert.equal(sitemapRes.status, 200);
    assert(sitemapRes.headers.get('content-type')?.includes('application/xml'));

    const apiRes = await fetch(`${baseUrl}/api/v1/public/valayapatty-cafe`);
    assert.equal(apiRes.status, 200);
    const data = (await apiRes.json()) as any;
    assert.equal(data.ok, true);
    assert.equal(data.canonicalUrl, VALAYAPATTY_CANONICAL_URL);
    assert.equal(data.faqs.length, 8);
    assert.equal(data.integrityChecks.aggregateRatingOmitted, true);
    assert.equal(data.integrityChecks.reviewSchemaOmitted, true);
    assert.equal(data.integrityChecks.internalSopAndBomStripped, true);

    // Sync endpoint must reject unauthenticated callers
    const unauthSyncRes = await fetch(`${baseUrl}/api/v1/restaurants/1/geo-seo/sync-public-landing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(unauthSyncRes.status, 401);
  });
});
