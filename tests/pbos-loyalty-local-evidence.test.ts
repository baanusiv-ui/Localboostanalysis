import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('missing loyalty and competitor evidence is not reported as zero', () => {
  const loyalty = readFileSync('src/components/modules/EcosystemConnectionsModule.tsx', 'utf8');
  assert.ok(loyalty.includes('Loyalty data unavailable.'));
  assert.ok(loyalty.includes("loyaltyData?.preservedAccountsCount ?? '—'"));
  assert.ok(!loyalty.includes('redemptionConversionRatePct ?? 0'));
  const competitor = readFileSync('src/components/modules/CompetitorInsightsModule.tsx', 'utf8');
  assert.ok(competitor.includes("benchmark?.summary.unmatchedPopularOfferingsCount ?? '—'"));
  assert.ok(!competitor.includes('point.userSearchViews ?? 0'));
});

test('GBP combined totals require both values and technical audit does not invent sitemap counts', () => {
  const gbp = readFileSync('src/components/modules/VisibilityAndReputation.tsx', 'utf8');
  assert.ok(gbp.includes('websiteClicks30d !== null && callClicks30d !== null'));
  assert.ok(gbp.includes('searchViews30d !== null && mapsViews30d !== null'));
  assert.ok(gbp.includes("pt.directionRequests ?? 'Unavailable'"));
  const growth = readFileSync('src/components/growth/DigitalGrowthDashboard.tsx', 'utf8');
  assert.ok(growth.includes('Present (URL count unavailable)'));
});
