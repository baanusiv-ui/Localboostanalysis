import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWhatsappInboxChartMetrics,
  buildWhatsappMessageRecord,
  classifyWhatsappMessageSentiment,
} from '../src/lib/whatsapp.ts';

test('classifyWhatsappMessageSentiment respects AI suggestion sentiment and handles Tamil/English heuristics', () => {
  assert.equal(classifyWhatsappMessageSentiment('Neutral text', 'positive'), 'positive');
  assert.equal(classifyWhatsappMessageSentiment('Neutral text', 'negative'), 'negative');
  assert.equal(classifyWhatsappMessageSentiment('Food was delicious, nandri!'), 'positive');
  assert.equal(classifyWhatsappMessageSentiment('Very late delivery and cold food'), 'negative');
  assert.equal(classifyWhatsappMessageSentiment('சூப்பர் சுவை நன்றி'), 'positive');
  assert.equal(classifyWhatsappMessageSentiment('Do you have parking available?'), 'neutral');
});

test('buildWhatsappInboxChartMetrics computes daily volume, sentiment trends, and response times accurately', () => {
  const nowMs = Date.parse('2026-11-22T12:00:00.000Z');
  const day1 = '2026-11-20';
  const day2 = '2026-11-22';

  const messages = [
    // Day 1: Customer A positive inbound + outbound reply 4 minutes later
    buildWhatsappMessageRecord({
      id: 1,
      restaurantId: 101,
      ownerUid: 'owner_1',
      customerPhone: '919840011111',
      customerName: 'Anitha',
      direction: 'inbound',
      body: 'Superb filter coffee and tasty tiffin, thank you!',
      wamid: 'wamid.in_1',
      deliveryMode: 'meta_webhook',
      status: 'received',
      createdAt: `${day1}T10:00:00.000Z`,
    }),
    buildWhatsappMessageRecord({
      id: 2,
      restaurantId: 101,
      ownerUid: 'owner_1',
      customerPhone: '919840011111',
      customerName: 'Anitha',
      direction: 'outbound',
      body: 'Nandri Anitha! Glad you enjoyed your visit.',
      wamid: 'wamid.out_1',
      deliveryMode: 'meta_cloud_api',
      status: 'delivered',
      createdAt: `${day1}T10:04:00.000Z`,
    }),
    // Day 2: Customer B negative inbound + outbound reply 20 minutes later (outside 15m SLA)
    buildWhatsappMessageRecord({
      id: 3,
      restaurantId: 101,
      ownerUid: 'owner_1',
      customerPhone: '919840022222',
      customerName: 'Karthik',
      direction: 'inbound',
      body: 'Parcel had a missing item and late delivery',
      wamid: 'wamid.in_2',
      deliveryMode: 'meta_webhook',
      status: 'received',
      createdAt: `${day2}T09:00:00.000Z`,
    }),
    buildWhatsappMessageRecord({
      id: 4,
      restaurantId: 101,
      ownerUid: 'owner_1',
      customerPhone: '919840022222',
      customerName: 'Karthik',
      direction: 'outbound',
      body: 'We sincerely apologize and will replace the item right away.',
      wamid: 'wamid.out_2',
      deliveryMode: 'meta_cloud_api',
      status: 'sent',
      createdAt: `${day2}T09:20:00.000Z`,
    }),
    // Day 2: Customer C neutral inquiry + auto-reply 1 minute later
    buildWhatsappMessageRecord({
      id: 5,
      restaurantId: 101,
      ownerUid: 'owner_1',
      customerPhone: '919840033333',
      customerName: 'Suresh',
      direction: 'inbound',
      body: 'What are your dinner timings tonight?',
      wamid: 'wamid.in_3',
      deliveryMode: 'meta_webhook',
      status: 'received',
      createdAt: `${day2}T11:00:00.000Z`,
    }),
    buildWhatsappMessageRecord({
      id: 6,
      restaurantId: 101,
      ownerUid: 'owner_1',
      customerPhone: '919840033333',
      customerName: 'Suresh',
      direction: 'outbound',
      body: 'We are open until 10:30 PM tonight!',
      wamid: 'wamid.auto_3',
      deliveryMode: 'meta_cloud_api',
      status: 'delivered',
      createdAt: `${day2}T11:01:00.000Z`,
    }),
    // Simulated probe message that must be excluded
    buildWhatsappMessageRecord({
      id: 7,
      restaurantId: 101,
      ownerUid: 'owner_1',
      customerPhone: '919000000000',
      customerName: 'Automated Probe',
      direction: 'inbound',
      body: 'Probe test',
      wamid: 'wamid.probe_ignore',
      deliveryMode: 'simulated_inbound',
      status: 'received',
      createdAt: `${day2}T11:30:00.000Z`,
    }),
  ];

  const result = buildWhatsappInboxChartMetrics({
    restaurantId: 101,
    messages,
    days: 7,
    nowMs,
  });

  assert.equal(result.dailySeries.length, 7);
  assert.equal(result.volumeSummary.totalInbound, 3);
  assert.equal(result.volumeSummary.totalOutbound, 3);
  assert.equal(result.volumeSummary.totalVolume, 6);
  assert.equal(result.volumeSummary.totalTriggered, 1);
  assert.equal(result.volumeSummary.peakDay?.date, day2);
  assert.equal(result.volumeSummary.peakDay?.totalVolume, 4);

  // Sentiment totals: 1 positive, 1 neutral, 1 negative -> avg score 50
  assert.equal(result.sentimentSummary.positiveCount, 1);
  assert.equal(result.sentimentSummary.neutralCount, 1);
  assert.equal(result.sentimentSummary.negativeCount, 1);
  assert.equal(result.sentimentSummary.avgSentimentScore, 50);

  // Response times: [1m, 4m, 20m] -> avg = 8.3m, median = 4m, fastest = 1m, SLA <=15m = 2/3 (67%)
  assert.equal(result.responseTimeSummary.repliedCount, 3);
  assert.equal(result.responseTimeSummary.avgMinutes, 8.3);
  assert.equal(result.responseTimeSummary.medianMinutes, 4);
  assert.equal(result.responseTimeSummary.fastestMinutes, 1);
  assert.equal(result.responseTimeSummary.responseRatePct, 100);
  assert.equal(result.responseTimeSummary.slaWithin15mPct, 67);

  const day1Point = result.dailySeries.find((d) => d.date === day1);
  assert.ok(day1Point);
  assert.equal(day1Point.sentimentScore, 100);
  assert.equal(day1Point.avgResponseMinutes, 4);

  const day2Point = result.dailySeries.find((d) => d.date === day2);
  assert.ok(day2Point);
  assert.equal(day2Point.negativeCount, 1);
  assert.equal(day2Point.neutralCount, 1);
  assert.equal(day2Point.sentimentScore, 25);
  assert.equal(day2Point.avgResponseMinutes, 10.5);
  assert.equal(day2Point.withinSlaCount, 1);
});
