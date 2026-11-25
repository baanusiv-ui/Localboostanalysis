import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { deriveSeoChecklistItems } from '../src/components/SeoChecklist.tsx';
import type { WorkspaceData } from '../src/lib/api.ts';

function buildWorkspaceFixture(overrides?: Partial<WorkspaceData>): WorkspaceData {
  return {
    restaurant: {
      id: 1,
      organisationId: 1,
      name: 'Paanagam',
      cuisineCategories: [],
      services: [],
      brandDescription: '',
      brandVoice: '',
      targetCustomers: '',
      serviceArea: 'Chennai',
      languages: ['en', 'ta'],
      brandColors: { primary: '#1e293b', secondary: '#0f172a', accent: '#10b981' },
      website: '',
      logoUrl: '',
      coverImageUrl: '',
    },
    locations: [],
    menuItems: [],
    integrations: [],
    googleProfile: null,
    gbpSyncState: null,
    keywords: [],
    reviews: [],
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
      growthScore: 0,
      launchReadinessScore: 0,
      growthBreakdown: {
        profileFoundation: { score: 0, max: 25 },
        googleHealth: { score: null, max: 25, unavailable: true },
        reviewHealth: { score: null, max: 25, avgRating: null },
        channelExecution: { score: 0, max: 25 },
      },
      avgRating: null,
      totalReviews: 0,
      pendingApprovals: 0,
      publishedPosts: 0,
      activeCampaigns: 0,
    },
    ...overrides,
  };
}

describe('deriveSeoChecklistItems', () => {
  it('flags all local SEO growth steps as incomplete for an empty workspace with truthful evidence', () => {
    const items = deriveSeoChecklistItems(buildWorkspaceFixture());
    assert.equal(items.length, 11);

    for (const item of items) {
      assert.equal(item.autoCompleted, false, `Expected ${item.id} to be incomplete`);
      assert.ok(item.title.length > 0);
      assert.ok(item.description.length > 0);
      assert.ok(item.evidence.length > 0);
      assert.ok(item.actionLabel.length > 0);
    }

    const categories = new Set(items.map((i) => i.category));
    assert.deepEqual(
      Array.from(categories).sort(),
      ['Citations & Tracking', 'Google Business', 'Local Keywords', 'Reviews']
    );
  });

  it('auto-verifies steps accurately when real workspace signals are populated', () => {
    const populated = buildWorkspaceFixture({
      restaurant: {
        id: 1,
        organisationId: 1,
        name: 'Paanagam',
        cuisineCategories: ['Traditional Drinks', 'South Indian Refreshments'],
        services: ['Dine-in', 'Takeaway'],
        brandDescription:
          'Authentic South Indian traditional beverages, jaggery paanagam, and artisanal snacks crafted fresh daily in Chennai.',
        brandVoice: 'Warm and heritage-led',
        targetCustomers: 'Families and local food lovers',
        serviceArea: 'Chennai',
        languages: ['en', 'ta'],
        brandColors: { primary: '#1e293b', secondary: '#0f172a', accent: '#10b981' },
        website: 'https://paanagam.in',
        logoUrl: 'https://paanagam.in/logo.png',
        coverImageUrl: 'https://paanagam.in/cover.png',
      },
      locations: [
        {
          id: 10,
          restaurantId: 1,
          name: 'Mylapore Flagship',
          address: '14 North Mada St',
          city: 'Chennai',
          phone: '+91 78717 97171',
          email: 'hello@paanagam.in',
          openingHours: {
            Mon: '9:00 AM - 10:00 PM',
            Tue: '9:00 AM - 10:00 PM',
            Wed: '9:00 AM - 10:00 PM',
            Thu: '9:00 AM - 10:00 PM',
            Fri: '9:00 AM - 10:00 PM',
            Sat: '9:00 AM - 10:00 PM',
            Sun: '9:00 AM - 10:00 PM',
          },
          isPrimary: true,
        },
      ],
      googleProfile: {
        id: 1,
        restaurantId: 1,
        isVerifiedSource: true,
        placeName: 'Paanagam Mylapore',
        completenessScore: 92,
        auditChecks: [],
        performanceMetrics: {},
        lastAuditAt: '2026-11-22T06:00:00.000Z',
      },
      integrations: [
        {
          id: 1,
          restaurantId: 1,
          provider: 'google_business',
          accountIdentity: 'owner@paanagam.in',
          status: 'connected',
          permissions: [],
          lastSyncAt: '2026-11-22T06:00:00.000Z',
          tokenExpiresAt: null,
        },
        {
          id: 2,
          restaurantId: 1,
          provider: 'instagram',
          accountIdentity: '@paanagam.in',
          status: 'connected',
          permissions: [],
          lastSyncAt: '2026-11-22T06:00:00.000Z',
          tokenExpiresAt: null,
        },
      ],
      keywords: [
        {
          id: 1,
          restaurantId: 1,
          term: 'paanagam near me',
          tamilTerm: 'பானகம் சென்னை',
          groupName: 'Core',
          intent: 'local',
          language: 'bilingual',
          opportunityScore: 88,
          competitorRank: '#2',
          recommendation: 'Add to GBP description',
        },
        {
          id: 2,
          restaurantId: 1,
          term: 'jaggery drinks chennai',
          tamilTerm: '',
          groupName: 'Core',
          intent: 'local',
          language: 'en',
          opportunityScore: 82,
          competitorRank: '#3',
          recommendation: 'Highlight in menu',
        },
        {
          id: 3,
          restaurantId: 1,
          term: 'traditional drinks mylapore',
          tamilTerm: '',
          groupName: 'Location',
          intent: 'local',
          language: 'en',
          opportunityScore: 79,
          competitorRank: '#1',
          recommendation: 'Post weekly',
        },
        {
          id: 4,
          restaurantId: 1,
          term: 'summer coolant chennai',
          tamilTerm: '',
          groupName: 'Seasonal',
          intent: 'discovery',
          language: 'en',
          opportunityScore: 75,
          competitorRank: '#4',
          recommendation: 'Run seasonal offer',
        },
        {
          id: 5,
          restaurantId: 1,
          term: 'herbal drinks tamil nadu',
          tamilTerm: '',
          groupName: 'Regional',
          intent: 'discovery',
          language: 'en',
          opportunityScore: 70,
          competitorRank: '#5',
          recommendation: 'Feature in reels',
        },
      ],
      menuItems: [1, 2, 3, 4, 5].map((id) => ({
        id,
        restaurantId: 1,
        name: `Signature Drink ${id}`,
        tamilName: `பானம் ${id}`,
        category: 'Beverages',
        price: '₹80',
        description: 'Freshly prepared palm jaggery drink infused with dry ginger and cardamom.',
        isSignature: true,
      })),
      contentItems: [
        {
          id: 1,
          restaurantId: 1,
          campaignId: null,
          title: 'Festive Paanagam Special',
          platform: 'Google Business Profile',
          language: 'bilingual',
          caption: 'Celebrate with fresh palm jaggery paanagam.',
          hashtags: ['#paanagam'],
          cta: 'Visit today',
          imageConcept: 'Copper cup',
          imagePrompt: 'Copper cup paanagam',
          videoBrief: {},
          selectedAssetId: null,
          version: 1,
          approvalStatus: 'published',
          approvedVersion: 1,
          approvedByEmail: 'owner@paanagam.in',
          approvedAt: '2026-11-20T10:00:00.000Z',
          rejectionReason: null,
          destinationAccount: 'Paanagam Mylapore',
          publishedPostUrl: 'https://maps.google.com',
          publishResult: 'ok',
          publishedAt: '2026-11-20T10:05:00.000Z',
          updatedAt: '2026-11-20T10:05:00.000Z',
        },
      ],
      reviews: [
        {
          id: 1,
          restaurantId: 1,
          authorName: 'Karthik',
          rating: 5,
          source: 'google_business',
          comment: 'Authentic taste!',
          reviewDate: '2026-11-21',
          sentiment: 'positive',
          topics: ['Taste'],
          complaintFlag: false,
          replyDraft: 'Thank you Karthik!',
          replyStatus: 'published',
          approvedAt: '2026-11-21T12:00:00.000Z',
          publishedAt: '2026-11-21T12:05:00.000Z',
        },
      ],
      competitors: [
        {
          id: 1,
          restaurantId: 1,
          name: 'Mylapore Cafe',
          location: 'Mylapore',
          category: 'Cafe',
          rating: '4.4',
          reviewCount: 320,
          sentimentSummary: 'Positive',
          verifiedFields: {},
          aiInferredNotes: '',
          lastSnapshotAt: '2026-11-20T00:00:00.000Z',
        },
        {
          id: 2,
          restaurantId: 1,
          name: 'Madras Coolbar',
          location: 'Alwarpet',
          category: 'Beverages',
          rating: '4.2',
          reviewCount: 210,
          sentimentSummary: 'Positive',
          verifiedFields: {},
          aiInferredNotes: '',
          lastSnapshotAt: '2026-11-20T00:00:00.000Z',
        },
      ],
    });

    const items = deriveSeoChecklistItems(populated);
    assert.equal(items.length, 11);
    for (const item of items) {
      assert.equal(item.autoCompleted, true, `Expected ${item.id} to be auto-completed`);
    }
  });

  it('detects open unreplied low-rating reviews accurately', () => {
    const workspace = buildWorkspaceFixture({
      reviews: [
        {
          id: 1,
          restaurantId: 1,
          authorName: 'Arun',
          rating: 5,
          source: 'google_business',
          comment: 'Great drinks',
          reviewDate: '2026-11-20',
          sentiment: 'positive',
          topics: ['Taste'],
          complaintFlag: false,
          replyDraft: 'Thank you!',
          replyStatus: 'published',
          approvedAt: '2026-11-20T10:00:00.000Z',
          publishedAt: '2026-11-20T10:05:00.000Z',
        },
        {
          id: 2,
          restaurantId: 1,
          authorName: 'Meena',
          rating: 2,
          source: 'google_business',
          comment: 'Long wait time',
          reviewDate: '2026-11-21',
          sentiment: 'negative',
          topics: ['Waiting Time'],
          complaintFlag: true,
          replyDraft: '',
          replyStatus: 'none',
          approvedAt: null,
          publishedAt: null,
        },
      ],
    });

    const items = deriveSeoChecklistItems(workspace);
    const reviewVelocity = items.find((i) => i.id === 'review-response-velocity');
    const complaintResolution = items.find((i) => i.id === 'complaint-resolution');

    assert.ok(reviewVelocity);
    assert.equal(reviewVelocity.autoCompleted, false);
    assert.match(reviewVelocity.evidence, /1\/2 replied \(50%\)/);

    assert.ok(complaintResolution);
    assert.equal(complaintResolution.autoCompleted, false);
    assert.match(complaintResolution.evidence, /1 low-rating or complaint review/);
  });
});
