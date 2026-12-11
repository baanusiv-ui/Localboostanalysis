import test from 'node:test';
import assert from 'node:assert/strict';
import { computeGrowthScorecard } from '../src/services/growth-scorecard.ts';
import {
  createAuditLoggingService,
  sanitizeAuditMetadata,
  type AuditPersistenceDeps,
} from '../src/services/audit-logging-service.ts';

test('computeGrowthScorecard aggregates GBP, Reviews, and SEO with trendline and deep links', () => {
  const result = computeGrowthScorecard({
    googleBusiness: {
      connected: true,
      profileExists: true,
      completenessScore: 90,
      profileViews: 1200,
      directionRequests: 145,
      callClicks: 52,
      lastSyncAt: '2026-06-15T10:00:00.000Z',
    },
    reviews: {
      averageRating: 4.6,
      ratedReviewsCount: 48,
      positiveCount: 44,
      totalInRangeCount: 48,
      pendingReplyDrafts: 1,
      datedReviews: [
        { date: '2026-06-01', rating: 4.0 },
        { date: '2026-06-08', rating: 4.5 },
        { date: '2026-06-15', rating: 5.0 },
      ],
      lastReviewAt: '2026-06-15T09:00:00.000Z',
    },
    seo: {
      audits: [
        { createdAt: '2026-06-01T12:00:00.000Z', overallScore: 68 },
        { createdAt: '2026-06-15T12:00:00.000Z', overallScore: 84 },
      ],
      trackedKeywordsCount: 14,
      avgKeywordOpportunityScore: 76,
    },
    generatedAt: '2026-06-15T12:30:00.000Z',
  });

  assert.equal(result.availableModulesCount, 3);
  assert.equal(result.totalModulesCount, 3);
  assert.equal(result.isPartial, false);
  assert.ok(result.overallScore !== null && result.overallScore >= 80 && result.overallScore <= 100);
  assert.equal(result.band, 'excellent');
  assert.equal(result.trendlineAvailable, true);
  assert.equal(result.trendline.length, 3);
  assert.equal(result.trendDirection, 'up');
  assert.ok(result.trendDelta !== null && result.trendDelta > 0);

  const gbp = result.pillars.find((p) => p.id === 'google_business')!;
  const reviews = result.pillars.find((p) => p.id === 'reviews')!;
  const seo = result.pillars.find((p) => p.id === 'seo')!;

  assert.equal(gbp.targetSection, 'seo_geo');
  assert.equal(gbp.targetSubTab, 'gbp');
  assert.equal(reviews.targetSection, 'reviews');
  assert.equal(reviews.targetSubTab, 'overview');
  assert.equal(seo.targetSection, 'seo_geo');
  assert.equal(seo.targetSubTab, 'digital_growth');
});

test('computeGrowthScorecard handles partial module availability without fabricating missing scores', () => {
  const result = computeGrowthScorecard({
    googleBusiness: {
      connected: false,
      profileExists: false,
      completenessScore: null,
    },
    reviews: {
      averageRating: 4.5,
      ratedReviewsCount: 10,
      positiveCount: 9,
      totalInRangeCount: 10,
      pendingReplyDrafts: 0,
      datedReviews: [{ date: '2026-06-15', rating: 4.5 }],
    },
    seo: {
      audits: [],
      trackedKeywordsCount: 0,
      avgKeywordOpportunityScore: null,
    },
  });

  assert.equal(result.availableModulesCount, 1);
  assert.equal(result.isPartial, true);
  assert.ok(result.overallScore !== null && result.overallScore > 0);
  assert.equal(result.trendlineAvailable, false);
  assert.equal(result.trendDelta, null);
  assert.equal(result.trendDirection, 'unavailable');

  const gbp = result.pillars.find((p) => p.id === 'google_business')!;
  const seo = result.pillars.find((p) => p.id === 'seo')!;
  assert.equal(gbp.available, false);
  assert.equal(gbp.score, null);
  assert.equal(gbp.headlineMetric, 'Data unavailable');
  assert.equal(seo.available, false);
  assert.equal(seo.score, null);
  assert.equal(seo.headlineMetric, 'Data unavailable');
});

test('computeGrowthScorecard returns graceful unavailable state when zero modules have data', () => {
  const result = computeGrowthScorecard({
    googleBusiness: {
      connected: false,
      profileExists: false,
      completenessScore: null,
    },
    reviews: {
      averageRating: null,
      ratedReviewsCount: 0,
      positiveCount: 0,
      totalInRangeCount: 0,
      pendingReplyDrafts: 0,
      datedReviews: [],
    },
    seo: {
      audits: [],
      trackedKeywordsCount: 0,
      avgKeywordOpportunityScore: null,
    },
  });

  assert.equal(result.availableModulesCount, 0);
  assert.equal(result.isPartial, false);
  assert.equal(result.overallScore, null);
  assert.equal(result.band, 'unavailable');
  assert.equal(result.trendlineAvailable, false);
  assert.equal(result.trendline.length, 0);
  assert.equal(result.trendDirection, 'unavailable');
  assert.ok(result.pillars.every((p) => !p.available && p.score === null));
});

test('sanitizeAuditMetadata recursively redacts secret and token fields', () => {
  const cleaned = sanitizeAuditMetadata({
    channel: 'instagram',
    accessToken: 'ya29.secret-token-value',
    nested: {
      apiKey: 'sk-123456',
      password: 'super-secret-password',
      safeField: 'visible',
    },
  });

  assert.equal(cleaned.channel, 'instagram');
  assert.equal(cleaned.accessToken, '[REDACTED]');
  assert.deepEqual(cleaned.nested, {
    apiKey: '[REDACTED]',
    password: '[REDACTED]',
    safeField: 'visible',
  });
});

test('AuditLoggingService writes content approvals, AI generations, and publishing attempts to PostgreSQL store', async () => {
  const pgRows: Array<any> = [];
  let seq = 100;

  const mockDeps: AuditPersistenceDeps = {
    async insertPostgresRow(row) {
      seq += 1;
      const createdAt = new Date('2026-06-15T12:00:00.000Z');
      pgRows.push({ id: seq, createdAt, ...row });
      return { id: seq, createdAt };
    },
    async queryPostgresRows(filter) {
      return pgRows
        .filter((row) => {
          if (row.ownerUid !== filter.ownerUid) return false;
          if (filter.category && row.category !== filter.category) return false;
          if (filter.outcome && row.outcome !== filter.outcome) return false;
          if (filter.actorType && row.actorType !== filter.actorType) return false;
          return true;
        })
        .slice(0, filter.limit);
    },
    async mirrorFirestoreRow() {},
    async queryFirestoreRows() {
      return [];
    },
  };

  const service = createAuditLoggingService(mockDeps);

  // 64-bit Firestore org ID must be preserved in tenantOrgRef while int4 organisationId stays null
  const approval = await service.logContentApproval({
    organisationId: 179488029412901,
    restaurantId: 42,
    ownerUid: 'owner-uid-1',
    actorUid: 'owner-uid-1',
    actorEmail: 'owner@paanagam.in',
    decision: 'approved',
    entityType: 'content_item',
    entityId: 9001,
    targetLabel: 'Instagram Reel v2',
    reason: 'Approved for dinner push',
    metadata: { secretToken: 'must-redact', version: 2 },
  });

  assert.equal(approval.persistedToPostgres, true);
  assert.equal(approval.organisationId, null);
  assert.equal(approval.tenantOrgRef, '179488029412901');
  assert.equal(approval.category, 'content_approval');
  assert.equal(approval.outcome, 'success');
  assert.equal(approval.metadata.secretToken, '[REDACTED]');

  const aiEvent = await service.logAiGeneration({
    organisationId: 12,
    restaurantId: 42,
    ownerUid: 'owner-uid-1',
    actorUid: 'owner-uid-1',
    agentName: 'MasterDailyBriefingAgent',
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    moduleId: 'master_dashboard',
    targetId: 'req-abc-123',
    outcome: 'success',
    tokensUsed: 640,
    durationMs: 1120,
  });

  assert.equal(aiEvent.persistedToPostgres, true);
  assert.equal(aiEvent.organisationId, 12);
  assert.equal(aiEvent.actorType, 'agent');
  assert.equal(aiEvent.category, 'ai_generation');
  assert.ok(aiEvent.actorUid.includes('agent:MasterDailyBriefingAgent'));

  const publishBlocked = await service.logPublishingAttempt({
    organisationId: 12,
    restaurantId: 42,
    ownerUid: 'owner-uid-1',
    actorUid: 'manager-uid-2',
    actorEmail: 'manager@paanagam.in',
    channel: 'instagram',
    entityType: 'content_item',
    entityId: 9001,
    outcome: 'blocked',
    outcomeReason: 'Unapproved draft cannot be published.',
  });

  assert.equal(publishBlocked.category, 'publishing_attempt');
  assert.equal(publishBlocked.action, 'publish.instagram.blocked');
  assert.equal(publishBlocked.outcome, 'blocked');

  const filtered = await service.queryAuditLogs({
    ownerUid: 'owner-uid-1',
    category: 'ai_generation',
    actorType: 'agent',
    limit: 20,
  });

  assert.equal(filtered.source, 'postgresql');
  assert.equal(filtered.logs.length, 1);
  assert.equal(filtered.logs[0].entityId, 'req-abc-123');
  assert.equal(filtered.logs[0].outcome, 'success');
});

test('AuditLoggingService gracefully falls back to Firestore mirror when PostgreSQL is unavailable', async () => {
  const firestoreRows: Array<Record<string, any>> = [];

  const service = createAuditLoggingService({
    async insertPostgresRow() {
      throw new Error('PostgreSQL socket unavailable');
    },
    async queryPostgresRows() {
      throw new Error('PostgreSQL socket unavailable');
    },
    async mirrorFirestoreRow({ payload }) {
      firestoreRows.push(payload);
    },
    async queryFirestoreRows() {
      return firestoreRows;
    },
  });

  const record = await service.logPublishingAttempt({
    organisationId: 179488029412901,
    restaurantId: 7,
    ownerUid: 'owner-uid-fallback',
    actorUid: 'owner-uid-fallback',
    channel: 'google_business',
    entityId: 501,
    outcome: 'failure',
    outcomeReason: 'GBP token expired',
    idToken: 'valid-firebase-jwt',
  });

  assert.equal(record.persistedToPostgres, false);
  assert.equal(record.persistedToFirestore, true);

  const queried = await service.queryAuditLogs({
    ownerUid: 'owner-uid-fallback',
    organisationId: 179488029412901,
    category: 'publishing_attempt',
    outcome: 'failure',
    idToken: 'valid-firebase-jwt',
  });

  assert.equal(queried.source, 'firestore_fallback');
  assert.equal(queried.logs.length, 1);
  assert.equal(queried.logs[0].entityId, '501');
  assert.equal(queried.logs[0].outcome, 'failure');
});
