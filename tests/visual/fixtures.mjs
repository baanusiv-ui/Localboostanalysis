// Synthetic test data for UI review only. Not Paanagam business data.
export const me = {
  user: { uid: 'preview-owner', email: 'owner@preview.invalid', name: 'Preview Owner', role: 'owner' },
  organisation: { id: 1, name: 'Paanagam (preview)', plan: 'preview' },
  restaurants: [{ id: 1, organisationId: 1, name: 'Paanagam Café (test data)', cuisineCategories: [], services: [], brandDescription: '', brandVoice: '', targetCustomers: '', serviceArea: '', languages: ['en', 'ta'], brandColors: { primary: '#3B261C', secondary: '#D6A437', accent: '#C66A32' }, website: '', logoUrl: '', coverImageUrl: '' }],
  members: [],
};
export const workspace = {
  restaurant: me.restaurants[0], locations: [], menuItems: [], integrations: [], googleProfile: null, keywords: [], reviews: [], competitors: [], campaigns: [], contentItems: [], assets: [], approvalEvents: [], recommendations: [], notifications: [], aiRuns: [], auditLogs: [], launchPlan: null, launchTasks: [], launchActivities: [], launchBudgetItems: [], growthGoals: [], posSalesSummaries: [], posProductStats: [], posSyncLogs: [], consultantThreads: [], consultantMessages: [], externalActionApprovals: [],
  metrics: { growthScore: 0, launchReadinessScore: 0, growthBreakdown: { profileFoundation: { score: 0, max: 25 }, googleHealth: { score: null, max: 25, unavailable: true }, reviewHealth: { score: null, max: 25, avgRating: null }, channelExecution: { score: 0, max: 25 } }, avgRating: null, totalReviews: 0, pendingApprovals: 0, publishedPosts: 0, activeCampaigns: 0 },
};
export const gmbStatus = { state: 'DISCONNECTED', connected: false, message: 'Google is not connected.', error: null, canRetry: true, autoRefreshed: false, accountName: null, locationName: null, locationTitle: null, accountEmail: null, checkedAt: '2026-12-13T10:00:00Z' };

const days = Array.from({ length: 14 }, (_, i) => `2026-12-${String(i === 0 ? 1 : i + 1).padStart(2, '0')}`);
export const dashboard = {
  generatedAt: '2026-12-13T10:00:00Z', range: { rangeKey: '30d', label: 'Last 30 Days', days: 30 }, openingCountdownDays: null,
  placeCard: { restaurantId: 1, name: 'Paanagam Café (test data)', logoUrl: '/icon.svg', address: 'Test address', city: 'Namakkal', category: 'Café', phone: '', openingHours: 'Not reported', googleMapsUrl: '', facebookUrl: '', instagramUrl: '', whatsappConnected: true, googleConnected: false, googleRating: null, googleReviewCount: null, latestReview: null, completenessScore: 40, visibilityMetrics: { profileViews: null, directionRequests: null, callClicks: null, statusLabel: 'Not connected' } },
  posPerformance: { available: false, source: 'preview', lastUpdatedAt: null, todaySalesInr: null, todayProfitInr: null, todayExpensesInr: null, ordersCount: null, averageBillInr: null, foodCostPct: null, wastageInr: null, inventoryAlertsCount: null, paymentReconciliationNote: null },
  kpis: { googleRating: null, totalReviews: 24, reviewsInRange: 9, pendingReplyDrafts: 2, publishedCampaigns: 1, scheduledPosts: 3, whatsappConversations: 11, unreadWhatsapp: 2, menuItemsCount: 0, connectedServicesCount: 1, totalServicesCount: 4, verifiedBackupsCount: 0, lastBackupAt: null },
  sentimentBreakdown: [{ name: 'Positive reviews', value: 6, fill: '#1E8E5A' }, { name: 'Neutral reviews', value: 2, fill: '#D6A437' }, { name: 'Negative reviews', value: 1, fill: '#B42318' }],
  channelComparison: [{ channel: 'Google', status: 'ok', activity: 9 }, { channel: 'WhatsApp', status: 'ok', activity: 11 }, { channel: 'Facebook', status: 'none', activity: 0 }],
  dailyTrendSeries: days.map((date, i) => ({ date, reviews: i % 3, campaigns: i % 7 === 0 ? 1 : 0, whatsapp: (i * 3) % 5 })),
  services: [
    { provider: 'google_business_profile', label: 'Google Business Profile', state: 'NOT_CONFIGURED', canonicalState: 'NOT_CONFIGURED', healthMessage: 'Not connected yet.' },
    { provider: 'meta_facebook', label: 'Facebook Page', state: 'TOKEN_EXPIRED', canonicalState: 'TOKEN_EXPIRED', healthMessage: 'Sign in again to resume insights.' },
    { provider: 'whatsapp_cloud_api', label: 'PBOS WhatsApp', state: 'CONNECTED', canonicalState: 'CONNECTED_VERIFIED', healthMessage: 'Verified.' },
  ],
  freshness: { dashboardComputedAt: '2026-12-13T10:00:00Z', gbpLastSyncAt: null, metaLastSyncAt: null, whatsappLastSyncAt: null },
};
