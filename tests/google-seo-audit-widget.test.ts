import assert from 'node:assert/strict';
import test from 'node:test';
import { deriveGoogleSeoAuditSummary } from '../src/components/GoogleSeoAuditWidget.tsx';
import type { WorkspaceData } from '../src/lib/api.ts';

function makeBaseWorkspace(overrides?: Partial<WorkspaceData>): WorkspaceData {
  return {
    restaurant: {
      id: 1,
      organisationId: 1,
      name: 'Paanagam (பானகம்)',
      cuisineCategories: ['South Indian'],
      services: ['Dine-in'],
      brandDescription: 'Heritage beverage cafe',
      brandVoice: 'Warm',
      targetCustomers: 'Families',
      serviceArea: 'Namakkal',
      languages: ['ta', 'en'],
      brandColors: { primary: '#1e3a8a', secondary: '#059669', accent: '#d97706' },
      website: 'https://96degree.co.in',
      logoUrl: '',
      coverImageUrl: '',
    },
    locations: [],
    menuItems: [],
    integrations: [],
    googleProfile: {
      id: 10,
      restaurantId: 1,
      isVerifiedSource: true,
      placeName: 'Paanagam (பானகம்)',
      completenessScore: 60,
      auditChecks: [
        { key: 'connection', label: 'Google Business Profile Identity', status: 'pass', detail: 'Verified' },
        { key: 'website', label: 'Website & Phone Number Consistency', status: 'warning', detail: 'Phone missing on Maps.' },
        { key: 'hours', label: 'Opening Hours on Google Profile', status: 'fail', detail: 'Weekly opening hours are missing.' },
      ],
      performanceMetrics: {},
      lastAuditAt: '2026-11-20T10:00:00.000Z',
    },
    keywords: [
      {
        id: 1,
        restaurantId: 1,
        term: 'best traditional drinks namakkal',
        tamilTerm: 'நாமக்கல் பாரம்பரிய பானம்',
        groupName: 'Local Discovery',
        intent: 'commercial',
        language: 'bilingual',
        opportunityScore: 91,
        competitorRank: 'Unranked',
        recommendation: 'Add keyword to GBP description and weekly menu posts.',
      },
    ],
    reviews: [
      {
        id: 1,
        restaurantId: 1,
        authorName: 'Karthik',
        rating: 2,
        source: 'google',
        comment: 'Waiting time was long.',
        reviewDate: '2026-11-18',
        sentiment: 'negative',
        topics: ['Waiting Time'],
        complaintFlag: true,
        replyDraft: '',
        replyStatus: 'none',
        approvedAt: null,
        publishedAt: null,
      },
    ],
    competitors: [],
    campaigns: [],
    contentItems: [],
    assets: [],
    approvalEvents: [],
    recommendations: [],
    notifications: [],
    aiRuns: [],
    auditLogs: [],
    launchPlan: null,
    launchTasks: [],
    launchActivities: [],
    launchBudgetItems: [],
    growthGoals: [],
    posSalesSummaries: [],
    posProductStats: [],
    posSyncLogs: [],
    consultantThreads: [],
    consultantMessages: [],
    externalActionApprovals: [],
    metrics: {
      growthScore: 70,
      launchReadinessScore: 80,
      growthBreakdown: {
        profileFoundation: { score: 22, max: 30 },
        googleHealth: { score: 15, max: 25, unavailable: false },
        reviewHealth: { score: 15, max: 20, avgRating: 4.6 },
        channelExecution: { score: 18, max: 25 },
      },
      avgRating: 4.6,
      totalReviews: 12,
      pendingApprovals: 0,
      publishedPosts: 0,
      activeCampaigns: 0,
    },
    ...overrides,
  };
}

test('ranks Critical failed checks first, then High warnings & urgent reviews, strictly capped at top 3', () => {
  const ws = makeBaseWorkspace();
  const summary = deriveGoogleSeoAuditSummary(ws);

  assert.equal(summary.score, 60);
  assert.equal(summary.scoreBand, 'Moderate');
  assert.equal(summary.passedChecks, 1);
  assert.equal(summary.warningChecks, 1);
  assert.equal(summary.failedChecks, 1);
  assert.equal(summary.urgentTasks.length, 3);

  // #1 must be the Critical failing audit check
  assert.equal(summary.urgentTasks[0].urgency, 'Critical');
  assert.equal(summary.urgentTasks[0].title, 'Opening Hours on Google Profile');
  assert.equal(summary.urgentTasks[0].targetModule, 'profile');

  // #2 must be the High warning audit check
  assert.equal(summary.urgentTasks[1].urgency, 'High');
  assert.equal(summary.urgentTasks[1].title, 'Website & Phone Number Consistency');

  // #3 must be the High urgent negative review reply task
  assert.equal(summary.urgentTasks[2].id, 'seo-unreplied-reviews');
  assert.equal(summary.urgentTasks[2].targetModule, 'reviews');
});

test('returns Strong band with 0 urgent tasks when score is 100 and all checks pass', () => {
  const ws = makeBaseWorkspace({
    googleProfile: {
      id: 10,
      restaurantId: 1,
      isVerifiedSource: true,
      placeName: 'Paanagam',
      completenessScore: 100,
      auditChecks: [
        { key: 'connection', label: 'Identity', status: 'pass', detail: 'OK' },
        { key: 'hours', label: 'Hours', status: 'pass', detail: 'OK' },
      ],
      performanceMetrics: {},
      lastAuditAt: '2026-11-20T10:00:00.000Z',
    },
    keywords: [],
    reviews: [],
  });

  const summary = deriveGoogleSeoAuditSummary(ws);
  assert.equal(summary.score, 100);
  assert.equal(summary.scoreBand, 'Strong');
  assert.equal(summary.issueCount, 0);
  assert.equal(summary.urgentTasks.length, 0);
});

test('handles unaudited workspace gracefully with Not Audited band', () => {
  const ws = makeBaseWorkspace({
    googleProfile: null,
    keywords: [],
    reviews: [],
  });

  const summary = deriveGoogleSeoAuditSummary(ws);
  assert.equal(summary.score, null);
  assert.equal(summary.scoreBand, 'Not Audited');
  assert.equal(summary.totalChecks, 0);
  assert.equal(summary.urgentTasks.length, 0);
});
