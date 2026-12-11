export interface Restaurant {
  id: number;
  organisationId: number;
  name: string;
  cuisineCategories: string[];
  services: string[];
  brandDescription: string;
  brandVoice: string;
  targetCustomers: string;
  serviceArea: string;
  languages: string[];
  brandColors: { primary: string; secondary: string; accent: string };
  website: string;
  logoUrl: string;
  coverImageUrl: string;
}

export interface RestaurantLocation {
  id: number;
  restaurantId: number;
  name: string;
  address: string;
  city: string;
  phone: string;
  email: string;
  openingHours: Record<string, string>;
  isPrimary: boolean;
}

export interface MenuItem {
  id: number;
  restaurantId: number;
  name: string;
  tamilName: string;
  category: string;
  price: string;
  description: string;
  isSignature: boolean;
  isAvailable?: boolean;
  isSeasonal?: boolean;
  createdAt?: string;
}

export interface GoogleApiErrorEntry {
  id: string;
  timestamp: string;
  stage: string;
  httpStatus: number | null;
  code: string;
  message: string;
  remediation: string;
}

export interface GoogleDiagnosticProbe {
  id: string;
  label: string;
  endpoint: string;
  status: 'pass' | 'warning' | 'fail' | 'skipped';
  httpStatus: number | null;
  detail: string;
  errorCode?: string | null;
  remediation?: string | null;
}

export interface GoogleApiQuotaTelemetry {
  totalOutboundRequests: number;
  minSpacingMs: number;
  rateLimitCooldownMs: number;
  maxRetries: number;
  inFlightCount: number;
  cachedProfilesCount: number;
  schedulerRunning: boolean;
  activeCooldowns: Array<{
    service: string;
    cooldownUntil: string;
    remainingSeconds: number;
  }>;
  lastRequestAtByService: Record<string, string>;
}

export interface GoogleDiagnosticsReport {
  checkedAt: string;
  connectionState: 'connected_oauth' | 'manual_audit_only' | 'expired' | 'error' | 'disconnected';
  integrationStatus: string;
  accountIdentity: string;
  googleEmail: string | null;
  oauthClientId?: string | null;
  vault: {
    present: boolean;
    integrity: 'verified' | 'missing' | 'corrupted';
    storageMode: string;
    updatedAt: string | null;
  };
  tokenExpiry: {
    expiresAt: string | null;
    remainingSeconds: number | null;
    status: 'healthy' | 'warning' | 'expired' | 'none';
    warningMessage: string | null;
  };
  scopes: {
    required: string[];
    granted: string[];
    hasBusinessManage: boolean;
  };
  liveProbes: GoogleDiagnosticProbe[];
  apiErrors: GoogleApiErrorEntry[];
  quotaTelemetry?: GoogleApiQuotaTelemetry | null;
}

export type GmbConnectionState =
  | 'CONNECTED'
  | 'NOT_CONNECTED'
  | 'TOKEN_EXPIRED'
  | 'API_ERROR'
  | 'DISCONNECTED';

export interface GmbConnectionStatusResponse {
  state: GmbConnectionState;
  connected: boolean;
  message: string;
  error: string | null;
  canRetry: boolean;
  autoRefreshed: boolean;
  accountName: string | null;
  locationName: string | null;
  locationTitle: string | null;
  accountEmail: string | null;
  checkedAt: string;
  checks?: {
    oauthConfigured: boolean;
    oauthValid: boolean;
    accessTokenValid: boolean;
    refreshTokenAvailable: boolean;
    tokenRefreshAttempted: boolean;
    tokenRefreshSucceeded: boolean;
    apiAccessible: boolean;
    accountLocationVerified: boolean;
  };
  oauthConfig?: {
    configured: boolean;
    hasClientId: boolean;
    hasClientSecret: boolean;
    clientId: string | null;
    clientIdMasked: string | null;
    frontendUrl: string;
    backendApiUrl: string;
    oauthCallbackPath: string;
    redirectUri: string;
    isProductionStableOrigin?: boolean;
    stableProductionRedirectUri?: string | null;
    authorizedJavaScriptOrigins: string[];
    authorizedRedirectUris: string[];
    scopes: string[];
  };
  quotaTelemetry?: GoogleApiQuotaTelemetry | null;
}

export interface FetchedGoogleMapsPlace {
  sourceUrl: string;
  resolvedUrl: string;
  placeName: string;
  englishName?: string | null;
  category: string | null;
  formattedAddress: string;
  streetAddress: string;
  city: string;
  postalCode: string;
  plusCode: string | null;
  coordinates: { lat: number; lng: number } | null;
  website: string | null;
  websiteTitle: string | null;
  websiteDescription: string | null;
  websitePhone: string | null;
  mapsPhone: string | null;
  openingStatus: string | null;
  hasRegularHours: boolean;
  rating: number | null;
  reviewCount: number | null;
  photoCountText: string | null;
  placeId: string | null;
  featureId: string | null;
  kgMid: string | null;
  timeZone: string | null;
  completenessGaps: string[];
  fetchedAt: string;
}

export interface PosDiscoveredMenuItem {
  externalId: string;
  name: string;
  category: string;
  price: string;
  description: string;
}

export interface Integration {
  id: number;
  restaurantId: number;
  provider: 'google_business' | 'instagram' | 'facebook' | 'whatsapp' | 'pos' | string;
  accountIdentity: string;
  status: 'connected' | 'disconnected' | 'expired' | 'error';
  permissions: string[];
  lastSyncAt: string | null;
  tokenExpiresAt: string | null;
  metadata?: {
    googleAccountName?: string;
    googleEmail?: string;
    oauthClientId?: string;
    mapsShortUrl?: string;
    placeId?: string;
    featureId?: string;
    plusCode?: string;
    coordinates?: { lat: number; lng: number } | null;
    fetchedMapsPlace?: FetchedGoogleMapsPlace;
    locationsCount?: number;
    locations?: Array<{ index: number; name: string; title: string }>;
    selectedLocationIndex?: number;
    selectedLocationName?: string;
    storageMode?: string;
    lastOAuthExchangeAt?: string;
    apiNotice?: string | null;
    apiErrors?: GoogleApiErrorEntry[];
    // POS Read-Only Integration fields
    posProvider?: string;
    posProviderLabel?: string;
    baseUrl?: string;
    menuEndpoint?: string;
    ordersEndpoint?: string;
    salesEndpoint?: string;
    authType?: 'bearer' | 'api_key_header' | 'basic';
    headerName?: string;
    outletId?: string;
    keyHint?: string;
    readOnlyMode?: boolean;
    autoSyncEnabled?: boolean;
    lastHttpStatus?: number | null;
    lastLatencyMs?: number | null;
    lastTransmissionAt?: string | null;
    lastErrorAt?: string | null;
    lastErrorMessage?: string | null;
    discoveredMenuCount?: number;
    importedMenuCount?: number;
    ordersCount?: number | null;
    duplicatesSkippedTotal?: number;
    syncedMenuPreview?: PosDiscoveredMenuItem[];
    // Meta Business Suite (Facebook, Instagram & WhatsApp) fields
    metaId?: string;
    metaAppId?: string;
    metaIdConfigured?: boolean;
    facebookPageId?: string | null;
    facebookPageName?: string | null;
    instagramBusinessId?: string | null;
    instagramHandle?: string | null;
    wabaId?: string | null;
    phoneNumberId?: string | null;
    displayPhoneNumber?: string | null;
    verifiedBusinessName?: string | null;
    qualityRating?: string | null;
    webhookVerifyToken?: string | null;
    defaultTestRecipient?: string | null;
    hasVaultToken?: boolean;
    [key: string]: unknown;
  };
}

export interface WhatsAppHealthTelemetry {
  phoneNumberId: string;
  displayPhoneNumber: string;
  webhookVerified: boolean;
  lastWebhookVerifiedAt: string | null;
  webhookSubscribed: boolean;
  webhookFields: string[];
  lastWebhookEventAt: string | null;
  lastIncomingMessageAt: string | null;
  lastOutgoingMessageAt: string | null;
  webhookSignatureValidCount: number;
  webhookSignatureRejectedCount: number;
  apiErrors: Array<{
    id: string;
    at: string;
    operation: string;
    httpStatus: number | null;
    code?: string | number | null;
    message: string;
  }>;
  deliveryStats: {
    received: number;
    sent: number;
    delivered: number;
    read: number;
    failed: number;
    sandboxQueued: number;
  };
}

export interface WhatsAppDiagnosticsReport {
  checkedAt: string;
  status: string;
  accountIdentity: string;
  displayPhoneNumber: string;
  phoneNumberId: string;
  wabaId: string;
  whatsappMetaAppId?: string;
  businessPortfolioId?: string;
  systemUserId?: string;
  graphApiVersion?: string;
  graphVersionCompatibility?: {
    compatible: boolean;
    version: string;
    status: number;
    detail: string;
  };
  verifiedBusinessName: string;
  qualityRating: string;
  webhookVerifyToken: string;
  devWebhookUrl: string;
  sharedWebhookUrl: string;
  preservedWebsiteWebhookUrl?: string;
  posWebhookUrl?: string;
  legacyDevWebhookUrl?: string;
  legacySharedWebhookUrl?: string;
  metaAppSecretConfigured?: boolean;
  crossAppSecretIsolationValid?: boolean;
  campaignReadiness?: {
    ready: boolean;
    approvedTemplateCount: number;
    qualityRating: string;
    tokenValid: boolean;
    webhookReady: boolean;
    issues?: string[];
  };
  legalUrls?: {
    privacyPolicy: string;
    dataDeletionInstructions: string;
    dataDeletionCallback: string;
  };
  health?: WhatsAppHealthTelemetry;
  vault: {
    present: boolean;
    integrity: 'verified' | 'missing' | 'corrupted';
    storageMode: string;
    updatedAt: string | null;
  };
  templates: Array<{
    name: string;
    status: string;
    language: string;
    category: string;
  }>;
  liveProbes: Array<{
    id: string;
    label: string;
    endpoint: string;
    status: 'pass' | 'warning' | 'fail' | 'skipped';
    httpStatus: number | null;
    detail: string;
  }>;
}

export interface WhatsAppHealthPanelResponse {
  connectionStatus: string;
  whatsappMetaAppId?: string;
  businessPortfolioId?: string;
  wabaId?: string;
  phoneNumberId: string;
  displayPhoneNumber: string;
  graphApiVersion?: string;
  hasAccessTokenVaulted: boolean;
  metaAppSecretConfigured: boolean;
  crossAppSecretIsolationValid?: boolean;
  autoReplyEnabled: boolean;
  approvedTemplatesCount?: number;
  campaignReady?: boolean;
  webhookUrls: {
    primaryShared: string;
    primaryDev: string;
    preservedWebsite?: string;
    posForwardTarget?: string;
    legacyShared: string;
    legacyDev: string;
  };
  webhookVerifyToken: string;
  health: WhatsAppHealthTelemetry;
  unreadTotal: number;
  escalatedTotal: number;
  deadLettersCount: number;
  deadLetters: Array<{
    id: string;
    kind: string;
    createdAt: string;
    retryCount: number;
    lastError: string;
    status: string;
  }>;
}

export interface MetaDiagnosticsReport {
  checkedAt: string;
  configuredMetaId: string;
  metaConfigId?: string;
  metaBusinessId?: string;
  metaSystemUserId?: string;
  hasAppSecret: boolean;
  redirectUri: string;
  facebookStatus: string;
  facebookIdentity: string;
  instagramStatus: string;
  instagramIdentity: string;
  adAccountId?: string | null;
  adAccounts?: Array<{
    id: string;
    accountId: string;
    name?: string;
    currency?: string;
    accountStatus?: number;
  }>;
  grantedScopes?: string[];
  legalUrls?: {
    privacyPolicy: string;
    dataDeletionInstructions: string;
    dataDeletionCallback: string;
  };
  vault: {
    present: boolean;
    integrity: 'verified' | 'missing' | 'corrupted';
    storageMode: string;
    expiresAt: string | null;
    updatedAt: string | null;
  };
  liveProbes: Array<{
    id: string;
    label: string;
    endpoint: string;
    status: 'pass' | 'warning' | 'fail' | 'skipped';
    httpStatus: number | null;
    detail: string;
  }>;
}

export interface DailyViewsTrendPoint {
  date: string;
  searchViews: number;
  mapsViews: number;
  directionRequests?: number;
  callClicks?: number;
  websiteClicks?: number;
}

export interface GoogleProfileHoursPeriod {
  openDay: string;
  openTime: string;
  closeDay: string;
  closeTime: string;
}

export interface GoogleProfileSpecialHourPeriod {
  startDate: string;
  endDate: string;
  closed: boolean;
  openTime: string | null;
  closeTime: string | null;
}

export interface GoogleProfilePhoto {
  name: string;
  mediaFormat: string;
  category: string;
  googleUrl: string | null;
  thumbnailUrl: string | null;
  description: string | null;
  createTime: string | null;
}

export interface GoogleProfileMenuSection {
  sectionName: string;
  description: string | null;
  items: Array<{
    name: string;
    description: string | null;
    price: string | null;
    calories: string | null;
  }>;
}

export interface GoogleProfileDetails {
  accountName: string | null;
  locationName: string | null;
  title: string | null;
  description: string | null;
  primaryCategory: string | null;
  additionalCategories: string[];
  address: string | null;
  primaryPhone: string | null;
  websiteUri: string | null;
  openInfoStatus: string | null;
  regularHours: GoogleProfileHoursPeriod[];
  specialHours: GoogleProfileSpecialHourPeriod[];
  photos: GoogleProfilePhoto[];
  menus: GoogleProfileMenuSection[];
  syncedAt: string | null;
  apiNote?: string | null;
}

export interface GoogleProfile {
  id: number;
  restaurantId: number;
  isVerifiedSource: boolean;
  placeName: string;
  completenessScore: number | null;
  auditChecks: Array<{
    key: string;
    label: string;
    status: 'pass' | 'warning' | 'fail' | 'unavailable';
    detail: string;
  }>;
  performanceMetrics: {
    dataSource?: 'google_performance_api' | 'unavailable' | null;
    syncedAt?: string | null;
    locationResource?: string | null;
    apiError?: string | null;
    dateRangeStart?: string | null;
    dateRangeEnd?: string | null;
    profileViews?: number | null;
    searchViewsTotal?: number | null;
    mapsViewsTotal?: number | null;
    directionRequests?: number | null;
    callClicks?: number | null;
    websiteClicks?: number | null;
    dailyViewsTrend?: DailyViewsTrendPoint[];
  };
  profileDetails?: GoogleProfileDetails | null;
  lastAuditAt: string | null;
}

export interface GbpSyncStatusSnapshot {
  business_profile_id: string;
  account_id: string;
  last_sync_started_at: string | null;
  last_successful_sync_at: string | null;
  next_sync_at: string | null;
  last_successful_sync_ist: string | null;
  next_sync_ist: string | null;
  sync_status: 'synced' | 'pending' | 'rate_limited' | 'failed';
  status_label: 'Synced' | 'Pending' | 'Rate Limited' | 'Failed';
  retry_count: number;
  max_retries: number;
  last_error: string | null;
  quota_notice: string | null;
  request_lock: boolean;
  token_expired: boolean;
  paused_reason: string | null;
  timezone: 'Asia/Kolkata';
  sync_interval_minutes: number;
  rate_limit_cooldown_minutes: number;
  policy: 'hourly_scheduler_only';
  manual_override_allowed: false;
  scheduler_running: boolean;
  has_cached_performance: boolean;
  cached_performance: GoogleProfile['performanceMetrics'] | null;
  created_at: string;
  updated_at: string;
}

export interface Keyword {
  id: number;
  restaurantId: number;
  term: string;
  tamilTerm: string;
  groupName: string;
  intent: string;
  language: string;
  opportunityScore: number;
  competitorRank: string;
  recommendation: string;
}

export type KeywordItem = Keyword;

export type ReviewWorkflowStatus =
  | 'new'
  | 'analysed'
  | 'needs_attention'
  | 'draft_ready'
  | 'awaiting_approval'
  | 'approved'
  | 'replied'
  | 'reply_failed'
  | 'archived';

export type ReviewTopicCategory =
  | 'Food'
  | 'Taste'
  | 'Price'
  | 'Service'
  | 'Staff'
  | 'Hygiene'
  | 'Ambience'
  | 'Waiting Time'
  | 'Delivery'
  | 'Other';

export type ReviewLanguageCode = 'en' | 'ta' | 'bilingual' | 'tanglish';

export type FeedbackCategoryKey =
  | 'taste'
  | 'quality'
  | 'pricing'
  | 'hygiene'
  | 'staff_behaviour'
  | 'waiting_time'
  | 'ambience'
  | 'service';

export type FeedbackIntentType =
  | 'complaint'
  | 'appreciation'
  | 'suggestion'
  | 'purchase_intent'
  | 'general';

export type SeriousAlertType = 'hygiene' | 'food_safety' | 'staff_misconduct';

export type ReviewFeedbackKind = 'review' | 'recommendation' | 'comment' | 'mention';

export interface ReviewItem {
  id: number;
  restaurantId: number;
  authorName: string;
  rating: number;
  source: string;
  comment: string;
  reviewDate: string;
  sentiment: 'positive' | 'neutral' | 'negative' | string;
  topics: string[];
  complaintFlag: boolean;
  replyDraft: string;
  replyStatus: 'none' | 'draft' | 'approved' | 'published';
  approvedAt: string | null;
  publishedAt: string | null;
  sourceReviewId?: string | null;
  locationName?: string | null;
  workflowStatus?: ReviewWorkflowStatus;
  language?: ReviewLanguageCode;
  feedbackKind?: ReviewFeedbackKind;
  externalPostId?: string | null;
  permalink?: string | null;
  sourceDeleted?: boolean;
  originalCommentHash?: string | null;
  archivedAt?: string | null;
  updatedAt?: string | null;
  createdAt?: string;
}

export interface ReviewSourceItem {
  id: number;
  restaurantId: number;
  platform: 'google_business' | 'facebook' | 'instagram' | 'localboost_qr';
  displayName: string;
  connectionStatus: 'Connected' | 'Expired' | 'Error' | 'Not Connected';
  accountIdentity?: string | null;
  syncCursor?: string | null;
  lastSyncAt?: string | null;
  lastError?: string | null;
  totalSynced: number;
  autoAnalyse: boolean;
  defaultReplyLanguage: ReviewLanguageCode | 'match_customer';
  updatedAt: string;
}

export interface ReviewAnalysisItem {
  id: number;
  restaurantId: number;
  reviewId: number;
  sentiment: 'Positive' | 'Neutral' | 'Negative';
  sentimentScore?: number;
  confidenceScore?: number;
  mainTopic: ReviewTopicCategory;
  secondaryTopics: string[];
  categories?: FeedbackCategoryKey[];
  intentType?: FeedbackIntentType;
  isComplaint?: boolean;
  isAppreciation?: boolean;
  isSuggestion?: boolean;
  hasPurchaseIntent?: boolean;
  mentionedProducts?: string[];
  seriousAlertFlag?: boolean;
  seriousAlertType?: SeriousAlertType | null;
  seriousAlertReason?: string | null;
  requiresAdminApproval?: boolean;
  summary: string;
  customerComplaint: string | null;
  positiveFeedback: string | null;
  urgency: 'low' | 'medium' | 'high' | 'critical';
  operationalImprovement: string | null;
  suggestedOwnerAction: string | null;
  detectedLanguage: ReviewLanguageCode;
  recurringPatternKey: string | null;
  modelName: string;
  analysedAt: string;
}

export interface ReviewResponseItem {
  id: number;
  restaurantId: number;
  reviewId: number;
  version: number;
  language: ReviewLanguageCode;
  draftText: string;
  destinationPlatform: string;
  status: 'draft_ready' | 'awaiting_approval' | 'approved' | 'rejected' | 'published' | 'publish_failed';
  approvedVersion: number | null;
  approvedDestination: string | null;
  approvedByUid: string | null;
  approvedByEmail: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  providerPublishId: string | null;
  providerResponse: string | null;
  publishedAt: string | null;
  updatedAt: string;
}

export interface ReviewResponseApprovalItem {
  id: number;
  restaurantId: number;
  reviewId: number;
  responseId: number;
  responseVersion: number;
  destinationPlatform: string;
  action:
    | 'approved'
    | 'rejected'
    | 'invalidated_by_edit'
    | 'published'
    | 'publish_failed'
    | 'manual_copy_marked'
    | 'auto_published';
  actorUid: string;
  actorEmail: string | null;
  notes: string | null;
  createdAt: string;
}

export type ReviewResponseTemplateCategory =
  | 'positive'
  | 'neutral'
  | 'negative'
  | 'apology'
  | 'service_recovery'
  | 'general';

export interface ReviewResponseTemplateItem {
  id: number;
  restaurantId: number;
  title: string;
  category: ReviewResponseTemplateCategory;
  language: 'en' | 'ta' | 'bilingual';
  body: string;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewSyncLogItem {
  id: number;
  restaurantId: number;
  platform: string;
  status: 'success' | 'error' | 'unavailable';
  fetchedCount: number;
  importedCount: number;
  updatedCount: number;
  duplicatesSkipped: number;
  errorMessage: string | null;
  createdAt: string;
}

export interface SentimentTrendPeriodPoint {
  period: string;
  label: string;
  positive: number;
  neutral: number;
  negative: number;
  total: number;
  positivePct: number;
  negativePct: number;
  netSentimentScore: number;
}

export interface TopicSentimentTrendSummary {
  topicKey: string;
  label: string;
  sourceTopics: string[];
  totalMentions: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  positivePct: number;
  negativePct: number;
  netSentimentScore: number;
  previousNegativePct: number | null;
  recentNegativePct: number | null;
  negativeDeltaPct: number | null;
  trendDirection: 'improving' | 'declining' | 'stable' | 'insufficient_data';
  timeline: SentimentTrendPeriodPoint[];
}

export interface NegativeSentimentTrendAlert {
  id: string;
  topicKey: string;
  topicLabel: string;
  severity: 'critical' | 'warning';
  title: string;
  summary: string;
  recentNegativeCount: number;
  recentNegativePct: number;
  previousNegativePct: number | null;
  deltaPct: number | null;
  recommendedAction: string;
  sampleReviewIds: number[];
}

export interface ReviewSentimentTrendsReport {
  granularity: 'day' | 'week' | 'month';
  totalAnalysedReviews: number;
  overallTimeline: SentimentTrendPeriodPoint[];
  dailyTimeline?: SentimentTrendPeriodPoint[];
  weeklyTimeline?: SentimentTrendPeriodPoint[];
  monthlyTimeline?: SentimentTrendPeriodPoint[];
  topics: TopicSentimentTrendSummary[];
  negativeTrendAlerts: NegativeSentimentTrendAlert[];
}

export interface CategorySentimentStat {
  category: FeedbackCategoryKey;
  label: string;
  total: number;
  positive: number;
  neutral: number;
  negative: number;
  satisfactionScore: number;
}

export interface ProductSentimentStat {
  productName: string;
  totalMentions: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  satisfactionScore: number;
  avgRating: number | null;
  topPraiseQuote: string | null;
  topComplaintQuote: string | null;
}

export interface SeriousComplaintAlertItem {
  reviewId: number;
  authorName: string;
  source: string;
  rating: number;
  reviewDate: string;
  alertType: SeriousAlertType;
  severity: 'critical' | 'high';
  reason: string;
  excerpt: string;
  hasCorrectiveAction: boolean;
}

export interface RecurringComplaintCluster {
  clusterKey: string;
  category: FeedbackCategoryKey;
  categoryLabel: string;
  count: number;
  platforms: string[];
  latestDate: string;
  reviewIds: number[];
  sampleQuotes: string[];
  recommendedOperationalFix: string;
}

export interface CampaignRecommendationFromFeedback {
  id: string;
  productName: string;
  title: string;
  tamilHeadline: string;
  rationale: string;
  positiveMentions: number;
  sampleGuestQuote: string;
  suggestedChannels: string[];
}

export interface OperationalImprovementSuggestion {
  id: string;
  category: FeedbackCategoryKey;
  categoryLabel: string;
  priority: 'critical' | 'high' | 'medium';
  issueSummary: string;
  complaintCount: number;
  recommendedAction: string;
  suggestedOwnerRole: string;
}

export interface CustomerExperienceIntelligence {
  overallSentimentScore: number | null;
  averageConfidenceScore: number | null;
  googleRatingTrend: Array<{ date: string; avgRating: number; count: number }>;
  platformSatisfaction: Array<{
    source: string;
    total: number;
    avgRating: number | null;
    sentimentScore: number | null;
    positivePct: number;
    negativePct: number;
    pendingReplies: number;
    completedReplies: number;
  }>;
  replyPipeline: {
    pendingCount: number;
    draftReadyCount: number;
    awaitingApprovalCount: number;
    approvedReadyCount: number;
    completedCount: number;
    failedCount: number;
  };
  intentBreakdown: {
    complaints: number;
    appreciation: number;
    suggestions: number;
    purchaseIntent: number;
  };
  languageBreakdown: {
    en: number;
    ta: number;
    tanglish: number;
    bilingual: number;
  };
  categoryBreakdown: CategorySentimentStat[];
  productSatisfaction: ProductSentimentStat[];
  seriousAlerts: SeriousComplaintAlertItem[];
  recurringComplaints: RecurringComplaintCluster[];
  campaignRecommendations: CampaignRecommendationFromFeedback[];
  operationalSuggestions: OperationalImprovementSuggestion[];
}

export interface CorrectiveActionItem {
  id: number;
  restaurantId: number;
  title: string;
  description: string;
  category: FeedbackCategoryKey | 'food_safety' | 'general';
  alertType: SeriousAlertType | null;
  severity: 'critical' | 'high' | 'medium' | 'low';
  assignee: string;
  dueDate: string;
  status: 'open' | 'in_progress' | 'resolved';
  linkedReviewIds: number[];
  resolutionNotes: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewExperienceSettings {
  id: number;
  restaurantId: number;
  autoReplyLowRiskPositive: boolean;
  autoReplyMinRating: number;
  autoAnalyseOnSync: boolean;
  scheduledSyncEnabled: boolean;
  syncIntervalMinutes: number;
  defaultReplyLanguage: ReviewLanguageCode | 'match_customer';
  alertOnHygieneFoodSafety: boolean;
  alertOnStaffMisconduct: boolean;
  recurringComplaintThreshold: number;
  updatedAt: string;
}

export interface PlatformConnectionDiagnostic {
  platform: 'google_business' | 'facebook' | 'instagram';
  label: string;
  status: 'connected' | 'expired' | 'error' | 'not_connected';
  accountIdentity: string | null;
  tokenType: string | null;
  tokenExpiresAt: string | null;
  canSyncReviews: boolean;
  canPublishReplies: boolean;
  replyCapabilityNote: string;
  missingPermissions: string[];
  lastSyncAt: string | null;
  lastError: string | null;
  webhookSupported: boolean;
  webhookEndpoint: string | null;
}

export interface CustomerExperienceReport {
  period: 'daily' | 'weekly';
  generatedAt: string;
  restaurantName: string;
  windowStart: string;
  windowEnd: string;
  totalFeedback: number;
  overallSentimentScore: number | null;
  averageRating: number | null;
  googleAverageRating: number | null;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  pendingRepliesCount: number;
  completedRepliesCount: number;
  seriousAlertsCount: number;
  seriousAlerts: SeriousComplaintAlertItem[];
  recurringComplaints: RecurringComplaintCluster[];
  topProducts: ProductSentimentStat[];
  correctiveActionsSummary: {
    open: number;
    inProgress: number;
    resolvedInPeriod: number;
    overdue: number;
  };
  campaignRecommendations: CampaignRecommendationFromFeedback[];
  operationalSuggestions: OperationalImprovementSuggestion[];
  digestEnglish: string;
  digestTamil: string;
}

export interface ReviewsOverviewMetrics {
  totalReviews: number;
  averageRating: number | null;
  ratingDistribution: Array<{ star: number; count: number; pct: number }>;
  sentimentBreakdown: {
    positiveCount: number;
    neutralCount: number;
    negativeCount: number;
    positivePct: number;
    neutralPct: number;
    negativePct: number;
  };
  unansweredCount: number;
  needsAttentionCount: number;
  repliedCount: number;
  responseCompletionRatePct: number | null;
  ratingTrend: Array<{ date: string; avgRating: number; count: number }>;
  sourcePerformance: Array<{
    source: string;
    total: number;
    avgRating: number | null;
    repliedCount: number;
    responseRatePct: number | null;
  }>;
  recurringPatterns: Array<{
    patternKey: string;
    topic: string;
    sentiment: 'Positive' | 'Neutral' | 'Negative';
    count: number;
    sampleSummary: string;
  }>;
  sentimentTrends?: ReviewSentimentTrendsReport;
  customerExperience?: CustomerExperienceIntelligence;
}


export interface CustomerRecord {
  id: number;
  restaurantId: number;
  fullName: string;
  phone: string | null;
  normalizedPhone: string | null;
  email: string | null;
  normalizedEmail: string | null;
  preferredLanguage: 'en' | 'ta' | 'bilingual';
  source: 'qr_signup' | 'manual' | 'authorized_import' | 'pos_linked' | 'referral' | 'feedback_form';
  posCustomerRef: string | null;
  birthday: string | null;
  anniversary: string | null;
  dietaryPreferences: string[];
  favouriteItems: string[];
  tags: string[];
  notes: string | null;
  visitsCount: number;
  totalSpend: number;
  avgOrderValue: number;
  lastVisitAt: string | null;
  firstVisitAt: string | null;
  status: 'active' | 'inactive' | 'erased';
  erasedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerConsentRecord {
  id: number;
  restaurantId: number;
  customerId: number;
  channel: 'whatsapp' | 'sms' | 'email';
  granted: boolean;
  source: string;
  policyVersion: string;
  action: 'opt_in' | 'withdrawn';
  recordedByUid: string | null;
  createdAt: string;
}

export interface CommunicationPreferenceRecord {
  id: number;
  restaurantId: number;
  customerId: number;
  whatsappOptIn: boolean;
  smsOptIn: boolean;
  emailOptIn: boolean;
  doNotContact: boolean;
  preferredLanguage: 'en' | 'ta' | 'bilingual';
  updatedAt: string;
}

export interface CustomerEventRecord {
  id: number;
  restaurantId: number;
  customerId: number | null;
  posCustomerRef: string | null;
  externalTransactionId: string;
  eventType: 'pos_order' | 'qr_visit' | 'redemption' | 'referral' | 'feedback' | 'refund' | 'cancelled';
  eventDate: string;
  locationName: string | null;
  items: Array<{ name: string; qty: number; price: number }>;
  totalAmount: number;
  status: 'confirmed' | 'refunded' | 'cancelled';
  dedupeKey: string;
  createdAt: string;
}

export interface CustomerSegmentRecord {
  id: number;
  restaurantId: number;
  name: string;
  slug: string;
  description: string | null;
  segmentType: 'system_dynamic' | 'custom_dynamic' | 'manual';
  rules: Record<string, any>;
  memberCount: number;
  updatedAt: string;
}

export interface LoyaltyAccountRecord {
  id: number;
  restaurantId: number;
  customerId: number;
  pointsBalance: number;
  lifetimeEarned: number;
  lifetimeRedeemed: number;
  lifetimeExpired: number;
  tier: string;
  updatedAt: string;
}

export interface LoyaltyTransactionRecord {
  id: number;
  restaurantId: number;
  customerId: number;
  loyaltyAccountId: number;
  txType: 'earn' | 'redeem' | 'adjust' | 'expire' | 'referral_bonus';
  pointsDelta: number;
  balanceAfter: number;
  reason: string;
  rewardId: number | null;
  expiresAt: string | null;
  referenceId: string | null;
  actorUid: string | null;
  createdAt: string;
}

export interface LoyaltyRewardRecord {
  id: number;
  restaurantId: number;
  title: string;
  tamilTitle: string;
  pointsCost: number;
  description: string;
  active: boolean;
  createdAt: string;
}

export interface MembershipPlanRecord {
  id: number;
  restaurantId: number;
  name: string;
  price: number;
  durationDays: number;
  benefits: string[];
  active: boolean;
  createdAt: string;
}

export interface CustomerMembershipRecord {
  id: number;
  restaurantId: number;
  customerId: number;
  planId: number;
  planName: string;
  status: 'active' | 'expired' | 'cancelled';
  startsAt: string;
  endsAt: string;
  createdAt: string;
}

export interface ReferralRecord {
  id: number;
  restaurantId: number;
  referrerCustomerId: number;
  referredCustomerId: number;
  referralCode: string;
  status: 'pending' | 'completed' | 'rewarded' | 'rejected';
  referrerPoints: number;
  referredPoints: number;
  rewardedAt: string | null;
  createdAt: string;
}

export interface CrmCampaignRecord {
  id: number;
  restaurantId: number;
  name: string;
  channel: 'whatsapp' | 'sms' | 'email';
  segmentId: number | null;
  language: 'en' | 'ta' | 'bilingual';
  messageBody: string;
  scheduledAt: string | null;
  version: number;
  status: 'draft' | 'awaiting_approval' | 'approved' | 'rejected' | 'sent' | 'send_failed';
  approvedVersion: number | null;
  approvedByUid: string | null;
  approvedByEmail: string | null;
  approvedAt: string | null;
  eligibleCount: number;
  sentCount: number;
  failedCount: number;
  lastSendError: string | null;
  updatedAt: string;
}

export interface CustomerJourneyRecord {
  id: number;
  restaurantId: number;
  name: string;
  triggerType: 'new_signup' | 'post_visit_feedback' | 'winback_30d' | 'loyal_milestone' | 'birthday' | 'referral_reward';
  channel: 'whatsapp' | 'sms' | 'email';
  templateCopy: string;
  active: boolean;
  requireOwnerApproval: boolean;
  updatedAt: string;
}

export interface JourneyExecutionRecord {
  id: number;
  restaurantId: number;
  journeyId: number;
  customerId: number;
  status: 'prepared_recommendation' | 'awaiting_owner_approval' | 'approved' | 'dismissed' | 'sent' | 'blocked_no_consent';
  recommendedMessage: string;
  createdAt: string;
}

export interface CustomerMessageRecord {
  id: number;
  restaurantId: number;
  customerId: number;
  campaignId: number | null;
  channel: 'whatsapp' | 'sms' | 'email';
  body: string;
  status: 'sent' | 'failed' | 'blocked_no_consent' | 'blocked_provider_unconfigured';
  providerMessageId: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface CustomerFeedbackRecord {
  id: number;
  restaurantId: number;
  customerId: number | null;
  guestName: string;
  rating: number;
  category: string;
  comment: string;
  source: 'qr_form' | 'kiosk' | 'staff_logged';
  resolutionStatus: 'open' | 'in_review' | 'resolved';
  linkedReviewId: number | null;
  createdAt: string;
}

export interface CustomerActivityRecord {
  id: number;
  restaurantId: number;
  customerId: number;
  activityType: string;
  summary: string;
  metadata: Record<string, any>;
  createdAt: string;
}

export interface CustomerImportAuditRecord {
  id: number;
  restaurantId: number;
  operationType: 'customer_import' | 'pos_customer_sync' | 'data_export' | 'data_erasure';
  actorUid: string;
  recordsProcessed: number;
  recordsLinked: number;
  anonymousSkipped: number;
  duplicatesSkipped: number;
  details: string | null;
  createdAt: string;
}

export interface QrAcquisitionFormRecord {
  id: number;
  restaurantId: number;
  title: string;
  formType: 'customer_signup' | 'feedback' | 'loyalty_join';
  locationName: string | null;
  policyVersion: string;
  active: boolean;
  submissionsCount: number;
  createdAt: string;
  publicUrl?: string;
  signature?: string;
}

export interface CompetitorVerifiedFields {
  priceTier?: string;
  primaryCuisine?: string;
  deliveryEnabled?: boolean;
  dineInEnabled?: boolean;
  website?: string;
  googleMapsUrl?: string;
  openingHoursSummary?: string;
  profileCompletenessNotes?: string;
  topPraisedThemes?: string[];
  commonComplaints?: string[];
  recentReviewHighlights?: string[];
  ownerResponseBehavior?: string;
  popularOfferings?: string[];
  signatureSpecials?: string[];
  instagramHandle?: string;
  instagramFollowers?: number | null;
  facebookPage?: string;
  facebookFollowers?: number | null;
  postingFrequency?: string;
  topContentFormats?: string[];
  socialEngagementNotes?: string;
}

export interface CompetitorItem {
  id: number;
  restaurantId: number;
  name: string;
  location: string;
  category: string;
  rating: string;
  reviewCount: number | null;
  sentimentSummary: string;
  verifiedFields: CompetitorVerifiedFields;
  aiInferredNotes: string;
  lastSnapshotAt: string;
}

export type CompetitorAnalysisFocus =
  | 'comprehensive'
  | 'strategies'
  | 'popular_offerings'
  | 'market_gaps'
  | 'social_and_reviews';

export interface CompetitorBenchmarkEntry {
  id: number;
  name: string;
  location: string;
  category: string;
  ratingNumeric: number | null;
  ratingDisplay: string;
  reviewCount: number | null;
  priceTier: string | null;
  instagramHandle: string | null;
  instagramFollowers: number | null;
  facebookPage: string | null;
  facebookFollowers: number | null;
  totalSocialFollowers: number | null;
  postingFrequency: string | null;
  popularOfferingsCount: number;
  popularOfferings: string[];
  praisedThemes: string[];
  commonComplaints: string[];
  signalCoverage: {
    hasProfile: boolean;
    hasReviews: boolean;
    hasSocial: boolean;
    hasOfferings: boolean;
    scorePct: number;
  };
  missingSignals: string[];
  lastSnapshotAt: string | null;
}

export interface OfferingComparisonEntry {
  offering: string;
  competitorCount: number;
  competitors: string[];
  userMenuMatch: 'exact_or_strong' | 'partial' | 'not_on_menu';
  matchedMenuItems: string[];
}

export interface CompetitorVisibilitySeriesMeta {
  key: 'user' | 'comp0' | 'comp1' | 'comp2';
  id: number | null;
  name: string;
  isUserRestaurant: boolean;
  isCoffeeShopMatch: boolean;
  category: string;
  location: string;
  ratingNumeric: number | null;
  reviewCount: number | null;
  avgVisibilityScore: number;
  latestVisibilityScore: number;
  trendDeltaPct: number | null;
  dataSource: 'google_performance_api' | 'verified_profile_index' | 'tracked_competitor_index';
  observed30dViewsTotal: number | null;
}

export interface LocalVisibilityTrendPoint {
  date: string;
  label: string;
  userScore: number;
  userObservedViews: number | null;
  userSearchViews: number | null;
  userMapsViews: number | null;
  comp0Score: number | null;
  comp1Score: number | null;
  comp2Score: number | null;
}

export interface LocalVisibilityTrend30d {
  windowDays: 30;
  startDate: string;
  endDate: string;
  hasObservedGbpSeries: boolean;
  coffeeShopMatchCount: number;
  methodologyNote: string;
  series: CompetitorVisibilitySeriesMeta[];
  points: LocalVisibilityTrendPoint[];
}

export interface CompetitorBenchmarkSnapshot {
  generatedAt: string;
  restaurant: {
    id: number;
    name: string;
    serviceArea: string;
    cuisineCategories: string[];
    ratingNumeric: number | null;
    reviewCount: number | null;
    menuItemsCount: number;
    signatureItems: string[];
    googleBusinessConnected: boolean;
    instagramConnected: boolean;
    facebookConnected: boolean;
    instagramHandle: string | null;
    trackedKeywords: string[];
    ownReviewAvgRating: number | null;
    ownReviewCount: number;
    ownPositiveReviewPct: number | null;
    ownNegativeThemes: string[];
  };
  summary: {
    trackedCompetitorsCount: number;
    competitorsWithRatingCount: number;
    competitorsWithReviewsCount: number;
    competitorsWithSocialCount: number;
    competitorsWithOfferingsCount: number;
    avgCompetitorRating: number | null;
    maxCompetitorRating: number | null;
    ratingGapVsAvg: number | null;
    avgCompetitorReviews: number | null;
    maxCompetitorReviews: number | null;
    reviewVolumeGapVsAvg: number | null;
    avgCompetitorSocialFollowers: number | null;
    overallSignalCoveragePct: number;
    unmatchedPopularOfferingsCount: number;
  };
  competitors: CompetitorBenchmarkEntry[];
  offeringComparison: OfferingComparisonEntry[];
  chartData: Array<{
    name: string;
    isUserRestaurant: boolean;
    rating: number | null;
    reviewCount: number | null;
    socialFollowers: number | null;
  }>;
  visibilityTrend30d: LocalVisibilityTrend30d;
  missingDataSummary: string[];
}

export interface CompetitorStrategyItem {
  competitor_name: string;
  channel: 'profile' | 'reviews' | 'social' | 'offerings';
  strategy_title: string;
  summary: string;
  why_it_works: string;
  evidence: string;
}

export interface CompetitorPopularOfferingItem {
  offering_name: string;
  competitors_featuring: string[];
  demand_signal: string;
  user_menu_status: 'already_offered' | 'opportunity_gap' | 'upgrade_candidate';
  recommendation_note: string;
}

export interface CompetitorMarketGapItem {
  gap_title: string;
  category: 'menu' | 'service' | 'local_seo' | 'social_content' | 'pricing' | 'experience';
  opportunity_summary: string;
  customer_evidence: string;
  estimated_effort: 'low' | 'medium' | 'high';
  strategic_upside: string;
}

export interface CompetitorActionRecommendation {
  id: string;
  priority: 'high' | 'medium' | 'low';
  category: string;
  title: string;
  action: string;
  evidence: string;
  expected_impact: string;
  target_channel:
    | 'google_business'
    | 'menu'
    | 'social_media'
    | 'reviews'
    | 'operations'
    | 'campaigns';
  confidence: 'high' | 'medium' | 'low';
}

export interface CompetitorInsightsReport {
  analysis_date: string;
  focus_area: CompetitorAnalysisFocus;
  competitors_analyzed_count: number;
  competitor_names: string[];
  data_coverage: {
    profiles_analyzed: number;
    reviews_analyzed: number;
    social_profiles_analyzed: number;
    offerings_analyzed: number;
    missing_data_notes: string[];
  };
  executive_summary: string;
  competitive_positioning: {
    overall_standing: string;
    rating_position: string;
    review_volume_position: string;
    social_presence_position: string;
    key_differentiators: string[];
  };
  successful_strategies: CompetitorStrategyItem[];
  popular_offerings: CompetitorPopularOfferingItem[];
  market_gaps: CompetitorMarketGapItem[];
  actionable_recommendations: CompetitorActionRecommendation[];
}

export interface CompetitorInsightsEnvelope {
  id: string;
  restaurantId: number;
  focusArea: CompetitorAnalysisFocus;
  selectedCompetitorIds: number[];
  createdAt: string;
  dataFingerprint: string;
  report: CompetitorInsightsReport;
  execution: {
    requestId: string;
    model: string;
    fallbackUsed: boolean;
    fallbackReason: string | null;
    attemptCount: number;
    cached: boolean;
    durationMs: number;
    promptTokens: number | null;
    completionTokens: number | null;
    totalTokens: number | null;
    estimatedCostUsd: number;
  };
}

export interface QueuedCompetitorRecommendation {
  recId: string;
  restaurantId: number;
  reportId: string;
  title: string;
  category: string;
  targetChannel: string;
  approvalId: number;
  draftContentItemId: number | null;
  queuedAt: string;
  autonomousExecutionBlocked: true;
}

export interface CompetitorInsightsOverviewResponse {
  benchmark: CompetitorBenchmarkSnapshot;
  latestReport: CompetitorInsightsEnvelope | null;
  history: CompetitorInsightsEnvelope[];
  queuedRecommendations: QueuedCompetitorRecommendation[];
  modelConfig: {
    primaryModel: string;
    fallbackModel: string;
    apiKeyConfigured: boolean;
  };
}

export interface CampaignItem {
  id: number;
  restaurantId: number;
  title: string;
  objective: string;
  menuItem: string;
  offerDetails: string;
  targetAudience: string;
  language: string;
  tone: string;
  platform: string;
  campaignDate: string;
  status: string;
}

export type CompliancePlatform = 'facebook' | 'instagram' | 'google_business';
export type ComplianceSeverity = 'blocker' | 'warning';
export type ComplianceOverallStatus = 'passed' | 'warnings' | 'blocked';

export interface ComplianceIssue {
  id: string;
  code: string;
  platform: CompliancePlatform;
  platformLabel: string;
  severity: ComplianceSeverity;
  field: 'caption' | 'hashtags' | 'media' | 'cta' | 'url' | 'policy';
  title: string;
  message: string;
  recommendation: string;
  apiConstraint: string;
}

export interface PlatformComplianceMetrics {
  characterCount: number;
  characterLimit: number;
  hashtagCount: number;
  hashtagLimit: number | null;
  mentionCount: number;
  hasMedia: boolean;
  mediaFormat: string | null;
  aspectRatio: string | null;
}

export interface PlatformComplianceResult {
  platform: CompliancePlatform;
  platformLabel: string;
  status: ComplianceOverallStatus;
  blockersCount: number;
  warningsCount: number;
  passedChecksCount: number;
  metrics: PlatformComplianceMetrics;
  issues: ComplianceIssue[];
}

export interface ComplianceValidationReport {
  agentName: 'ComplianceValidatorAgent';
  checkedAt: string;
  status: ComplianceOverallStatus;
  canEnterApprovalCentre: boolean;
  evaluatedPlatforms: CompliancePlatform[];
  blockersCount: number;
  warningsCount: number;
  passedChecksCount: number;
  summary: string;
  platformResults: PlatformComplianceResult[];
  issues: ComplianceIssue[];
}

export interface ContentItem {
  id: number;
  restaurantId: number;
  campaignId: number | null;
  title: string;
  platform: string;
  language: string;
  caption: string;
  hashtags: string[];
  cta: string;
  imageConcept: string;
  imagePrompt: string;
  videoBrief: {
    script?: string;
    voiceoverLanguage?: string;
    scenes?: Array<{ sceneNumber: number; visual: string; overlayText: string; durationSec: number }>;
  };
  selectedAssetId: number | null;
  version: number;
  approvalStatus:
    | 'draft'
    | 'ready_for_review'
    | 'pending_approval'
    | 'approved'
    | 'rejected'
    | 'publishing'
    | 'published'
    | 'failed'
    | 'cancelled';
  approvedVersion: number | null;
  approvedByEmail: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  destinationAccount: string;
  publishedPostUrl: string | null;
  publishResult: string | null;
  publishedAt: string | null;
  updatedAt: string;
  complianceReport?: ComplianceValidationReport;
}

export interface AssetItem {
  id: number;
  restaurantId: number;
  campaignId: number | null;
  contentItemId: number | null;
  type: 'image' | 'video';
  promptUsed: string;
  provider: string;
  dataUrl: string;
  acceptanceStatus: 'pending' | 'accepted' | 'rejected';
  poyoTaskId?: string | null;
  modelFamily?: 'nano_banana' | 'flux' | 'gpt_image_2_6_sunburst' | string | null;
  modelDisplayName?: string | null;
  modelId?: string | null;
  selectionMode?: 'automatic' | 'manual' | 'regenerate' | null;
  selectionReason?: string | null;
  generationStatus?: 'submitting' | 'not_started' | 'processing' | 'completed' | 'failed';
  generationTimeMs?: number | null;
  aspectRatio?: string | null;
  quality?: string | null;
  outputFormat?: string | null;
  referenceImageCount?: number | null;
  estimatedCostUsd?: number | null;
  errorMessage?: string | null;
  createdAt: string;
}

export interface ApprovalEvent {
  id: number;
  contentItemId: number;
  contentVersion: number;
  action: string;
  actorEmail: string;
  details: string;
  createdAt: string;
}

export interface GrowthRecommendation {
  id: number;
  priority?: 'P1' | 'P2' | 'P3';
  weaknessFlag?: boolean;
  category: string;
  opportunity: string;
  evidence: string;
  expectedBenefit: string;
  confidence: string;
  recommendedAction: string;
  requiredOwnerAction: string;
  status: 'open' | 'accepted' | 'dismissed';
}

export type Recommendation = GrowthRecommendation;

export interface DailyTrend30dPoint {
  date: string;
  label: string;
  netRevenue: number;
  grossRevenue: number;
  orderCount: number;
  uniqueCustomers: number;
  repeatCustomers: number;
  customerAcquisition: number;
}

export interface IntelligenceTrend30dResponse {
  restaurantId: number;
  windowStartDate: string;
  windowEndDate: string;
  days: number;
  activeDaysCount: number;
  total30dNetRevenue: number;
  total30dCustomerAcquisition: number;
  avgDailyNetRevenue: number;
  avgDailyCustomerAcquisition: number;
  points: DailyTrend30dPoint[];
  fetchedAt: string;
}

export interface MtdIntelligenceSummary {
  restaurantId: number;
  monthKey: string;
  monthLabel: string;
  previousMonthKey: string;
  daysElapsedInMonth: number;
  daysInMonth: number;
  posConnected: boolean;
  mtdRecordsCount: number;
  revenue: {
    mtdNetRevenue: number;
    mtdGrossRevenue: number;
    mtdDiscounts: number;
    mtdOrderCount: number;
    mtdAvgOrderValue: number;
    dailyRunRate: number;
    projectedMonthEnd: number;
    previousMonthNetRevenue: number;
    momChangePct: number | null;
    goalTarget: number | null;
    goalPeriodLabel: string | null;
    goalProgressPct: number | null;
  };
  customerAcquisition: {
    mtdNewCustomers: number;
    mtdUniqueCustomers: number;
    mtdRepeatCustomers: number;
    mtdRetentionPct: number | null;
    dailyNewCustomerRate: number;
    previousMonthNewCustomers: number;
    momChangePct: number | null;
    goalTarget: number | null;
    goalPeriodLabel: string | null;
    goalProgressPct: number | null;
  };
  trend30Days?: DailyTrend30dPoint[];
  fetchedAt: string;
}

export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  targetModule: string;
  createdAt: string;
}

export interface AiRun {
  id: number;
  agentName: string;
  provider: string;
  model: string;
  promptVersion: string;
  inputSummary: string;
  outputSummary: string;
  tokensUsed: number;
  durationMs: number;
  status: string;
  errorMessage: string | null;
  createdAt: string;
}

export interface AuditLog {
  id: number;
  actorUid: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export type WorkspaceRole =
  | 'owner'
  | 'administrator'
  | 'manager'
  | 'cashier'
  | 'kitchen_staff'
  | 'marketing_staff'
  | 'customer'
  | 'operator'
  | 'viewer';
export type InvitableMemberRole =
  | 'administrator'
  | 'manager'
  | 'cashier'
  | 'kitchen_staff'
  | 'marketing_staff'
  | 'customer'
  | 'operator'
  | 'viewer';

export interface OrgMember {
  id: number;
  userUid: string;
  email: string;
  displayName: string;
  role: WorkspaceRole;
  outletId?: string;
  status: string;
}

// =============================================================================
// Five Core Modules Types (LocalBoost Native)
// =============================================================================

export interface LaunchPlan {
  id: number;
  restaurantId: number;
  openingDate: string;
  softLaunchDate: string;
  grandOpeningDate: string;
  totalBudget: number;
  targetDailyCovers?: number;
  targetLaunchRevenue?: number;
  postLaunchActualRevenue?: number | null;
  postLaunchActualCovers?: number | null;
  postLaunchAvgRating?: number | null;
  postLaunchNotes?: string;
  createdAt?: string;
  updatedAt: string;
}

export interface LaunchTask {
  id: number;
  restaurantId: number;
  title: string;
  phase: 'pre_launch' | 'soft_launch' | 'grand_opening' | 'post_launch';
  category: string;
  ownerName?: string;
  priority: 'high' | 'medium' | 'low';
  status: 'todo' | 'in_progress' | 'completed' | 'blocked';
  dueDate: string;
  reminderAt?: string | null;
  isDailyTask: boolean;
  notes?: string;
  sourceModule?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LaunchActivity {
  id: number;
  restaurantId: number;
  title: string;
  channel: string;
  activityDate: string;
  phase: 'pre_launch' | 'soft_launch' | 'grand_opening' | 'post_launch';
  status: 'scheduled' | 'in_progress' | 'approved' | 'completed';
  estimatedCost: number;
  actualCost: number;
  notes?: string;
  requiresOwnerApproval: boolean;
  ownerApprovedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LaunchBudgetItem {
  id: number;
  restaurantId: number;
  category: string;
  itemName: string;
  plannedAmount: number;
  actualAmount: number;
  vendor?: string;
  paymentStatus: 'planned' | 'committed' | 'paid';
  dueDate?: string;
  createdAt: string;
  updatedAt: string;
}

export type GrowthGoalMetricType =
  | 'revenue_growth'
  | 'customer_acquisition'
  | 'customer_retention'
  | 'average_order_value'
  | 'order_volume'
  | 'repeat_customer_pct'
  | 'review_growth';

export interface GrowthGoal {
  id: number;
  restaurantId: number;
  metricType: GrowthGoalMetricType;
  title: string;
  horizon: 'monthly' | 'quarterly';
  periodLabel: string;
  baselineValue: number;
  targetValue: number;
  currentValue: number;
  unit: string;
  deadline?: string;
  status: 'on_track' | 'at_risk' | 'achieved' | 'off_track';
  correctiveAction?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type DataVerificationStatus =
  | 'VERIFIED'
  | 'ESTIMATED'
  | 'INCOMPLETE'
  | 'STALE'
  | 'UNKNOWN';

export interface PosPaymentSummaryRecord {
  id: number;
  restaurantId: number;
  periodDate: string;
  branchName?: string | null;
  cashCollected: number;
  upiCollected: number;
  cardCollected: number;
  otherCollected?: number | null;
  refundsCash: number;
  refundsUpi: number;
  refundsCard?: number | null;
  cashDrawerExpected?: number | null;
  cashDrawerActual?: number | null;
  upiSettlementExpected?: number | null;
  upiSettlementActual?: number | null;
  dedupeKey: string;
  syncedAt: string;
}

export interface RecipeIngredientLine {
  ingredientId: string;
  ingredientName: string;
  subRecipeId?: string | null;
  qtyPerPortion: number;
  unit: string;
  prepLossPct?: number;
}

export interface PosRecipeBomRecord {
  id: number;
  restaurantId: number;
  externalRecipeId: string;
  menuItemId?: number | null;
  itemName: string;
  isSubRecipe: boolean;
  yieldPct: number;
  portionYieldCount?: number | null;
  ingredients: RecipeIngredientLine[];
  dedupeKey: string;
  syncedAt: string;
}

export interface PosPurchaseLotRecord {
  id: number;
  restaurantId: number;
  lotId: string;
  ingredientId: string;
  ingredientName: string;
  branchName?: string | null;
  purchasedAt: string;
  quantityPurchased: number;
  remainingQty: number;
  unit: string;
  unitCost: number;
  totalCost: number;
  supplierName?: string | null;
  expiryDate?: string | null;
  dedupeKey: string;
  syncedAt: string;
}

export interface PosStockMovementRecord {
  id: number;
  restaurantId: number;
  movementDate: string;
  branchName?: string | null;
  movementType:
    | 'store_balance'
    | 'kitchen_balance'
    | 'transfer'
    | 'production_batch'
    | 'consumption'
    | 'wastage';
  ingredientId: string;
  ingredientName: string;
  quantity: number;
  unit: string;
  fromLocation?: string | null;
  toLocation?: string | null;
  expiryDate?: string | null;
  reason?: string | null;
  dedupeKey: string;
  syncedAt: string;
}

export interface PosOperatingExpenseRecord {
  id: number;
  restaurantId: number;
  expenseDate: string;
  branchName?: string | null;
  category:
    | 'labour'
    | 'rent'
    | 'electricity'
    | 'lpg_gas'
    | 'maintenance'
    | 'marketing'
    | 'other';
  recurrence: 'daily' | 'recurring' | 'monthly' | 'one_time';
  amount: number;
  description: string;
  vendor?: string | null;
  dedupeKey: string;
  syncedAt: string;
}

export interface KpiCardSnapshot {
  id:
    | 'net_sales'
    | 'orders'
    | 'avg_order_value'
    | 'food_cost_pct'
    | 'gross_contribution'
    | 'operating_expenses'
    | 'net_operating_profit'
    | 'data_health';
  label: string;
  tamilLabel: string;
  valueDisplay: string;
  numericValue: number | null;
  previousPeriodComparison: string;
  trend: 'up' | 'down' | 'flat' | 'unknown';
  status: DataVerificationStatus;
  confidence: 'high' | 'medium' | 'low';
  dataSource: string;
  reportingPeriod: string;
  explanation: string;
}

export interface AnalysisSectionSnapshot {
  id:
    | 'business_performance'
    | 'financial_health'
    | 'menu_performance'
    | 'food_cost'
    | 'inventory_health'
    | 'expense_analysis'
    | 'growth_opportunities'
    | 'ai_consultant';
  title: string;
  tamilTitle: string;
  currentValue: string;
  previousPeriodComparison: string;
  trend: 'up' | 'down' | 'flat' | 'unknown';
  dataSource: string;
  reportingPeriod: string;
  confidence: 'high' | 'medium' | 'low';
  status: DataVerificationStatus;
  explanation: string;
  recommendedAction: string;
  details: Record<string, any>;
}

export interface MenuEngineeringItem {
  itemId: string | number;
  itemName: string;
  tamilName?: string;
  category: string;
  menuPrice: number | null;
  ingredientCost: number | null;
  costSource?: 'FIFO_RECIPE_BOM' | 'EXPLICIT_ITEM_COST' | 'UNKNOWN';
  contributionMargin: number | null;
  unitsSold: number | null;
  salesSource?: 'VERIFIED_POS_STATS' | 'UNKNOWN';
  totalRevenue: number | null;
  totalContribution: number | null;
  popularityCategory: 'high' | 'low' | 'unknown';
  profitabilityCategory: 'high' | 'low' | 'unknown';
  matrixClassification: 'Star' | 'Plowhorse' | 'Puzzle' | 'Dog' | 'Unknown';
  dataStatus?: DataVerificationStatus;
  strategicAdvice: string;
}

export interface MenuEngineeringMatrix {
  restaurantId: number;
  windowDays: number;
  analysisDate: string;
  nextQuarterReviewDate: string;
  totalItemsAnalyzed: number;
  classifiedItemsCount?: number;
  unknownItemsCount?: number;
  avgContributionMargin: number | null;
  avgPopularityUnits: number | null;
  counts: {
    stars: number;
    plowhorses: number;
    puzzles: number;
    dogs: number;
    unknown?: number;
  };
  items: MenuEngineeringItem[];
  fetchedAt: string;
}

export interface UnifiedIntelligenceSuite {
  restaurantId: number;
  restaurantName: string;
  generatedAt: string;
  reportingPeriod: string;
  branchFilter: string;
  dataHealth: {
    overallStatus: DataVerificationStatus;
    score: number;
    confidence: 'high' | 'medium' | 'low';
    reportingPeriod: string;
    posConnected: boolean;
    posLastSyncAt: string | null;
    isPosStale: boolean;
    staleHours: number | null;
    duplicateRecordsDetected: number;
    domainCoverage: Record<string, { count: number; status: DataVerificationStatus }>;
    missingSources: string[];
    warnings: string[];
  };
  kpiCards: KpiCardSnapshot[];
  sections: AnalysisSectionSnapshot[];
  business: Record<string, any>;
  financial: Record<string, any>;
  menu: {
    matrix: MenuEngineeringMatrix;
    combos: Array<{ pair: string[]; rationale: string }>;
    cannibalisationAlerts: string[];
    salesMixByCategory: Array<{ category: string; units: number; revenue: number; sharePct: number }>;
  };
  foodCost: Record<string, any>;
  inventory: Record<string, any>;
  expenses: Record<string, any>;
  growth: Record<string, any>;
}

export interface UnifiedAiReportDocument {
  id: number;
  restaurantId: number;
  language: 'en' | 'ta' | 'bilingual';
  providerName: string;
  modelName: string;
  generatedAt: string;
  reportingPeriod: string;
  dataHealthStatus: DataVerificationStatus;
  dataHealthScore: number;
  confidence: 'high' | 'medium' | 'low';
  hallucinationGuardPassed: boolean;
  hallucinationGuardNotes: string[];
  agentOutputs: Array<{
    agentId: string;
    agentName: string;
    responsibility: string;
    dataSourcesRequired: string[];
    calculationsSummary: string;
    outputSchema: string[];
    status: DataVerificationStatus;
    confidence: 'high' | 'medium' | 'low';
    headlineMetric: string;
    findings: Array<Record<string, any>>;
  }>;
  problems: Array<{
    rank: number;
    agentName: string;
    title: string;
    reason: string;
    urgency: 'high' | 'medium' | 'low';
    confidence: 'high' | 'medium' | 'low';
    effort: 'low' | 'medium' | 'high';
    recommendedAction: string;
  }>;
  opportunities: Array<{
    rank: number;
    agentName: string;
    title: string;
    reason: string;
    urgency: 'high' | 'medium' | 'low';
    confidence: 'high' | 'medium' | 'low';
    effort: 'low' | 'medium' | 'high';
    recommendedAction: string;
  }>;
  structuredReport: {
    businessStatus: string;
    keyFindings: string[];
    financialRisks: string[];
    growthOpportunities: string[];
    menuRecommendations: string[];
    operationalRecommendations: string[];
    actionPlan: {
      today: string[];
      thisWeek: string[];
      thisMonth: string[];
    };
    expectedImpact: {
      supportedByVerifiedData: boolean;
      summary: string;
    };
  };
  markdownReport: string;
}

export interface PosApiContractsResponse {
  systemOfRecord: string;
  accessMode: string;
  securityPolicy: string[];
  documentedExistingResources: Array<{
    resource: string;
    method: string;
    path: string;
    status: string;
    purpose: string;
  }>;
  additionalOperationalContracts: Array<{
    resource: string;
    method: string;
    path: string;
    requiredQueryParams: string[];
    responseSchema: Record<string, string>;
    accountingRule: string;
  }>;
}

export interface PosSalesSummary {
  id: number;
  restaurantId: number;
  periodDate: string;
  periodType: 'daily' | 'weekly' | 'monthly';
  grossSales: number;
  netSales: number;
  taxAmount?: number;
  discountAmount?: number;
  orderCount: number;
  avgOrderValue: number;
  dineInOrders?: number | null;
  takeawayOrders?: number | null;
  uniqueCustomers?: number | null;
  repeatCustomers?: number | null;
  peakHour?: string | null;
  hourlyOrders?: Record<string, number>;
  dedupeKey: string;
  sourceProvider: string;
  syncedAt: string;
}

export interface PosProductStat {
  id: number;
  restaurantId: number;
  externalId: string;
  itemName: string;
  category: string;
  unitsSold: number;
  revenue: number;
  avgUnitPrice: number;
  periodDate: string;
  dedupeKey: string;
  syncedAt: string;
}

export interface PosSyncLog {
  id: number;
  restaurantId: number;
  provider: string;
  mode: 'read_only_api' | 'read_only_import' | 'connection_probe';
  status: 'success' | 'partial' | 'error';
  httpStatus?: number | null;
  latencyMs?: number | null;
  recordsFetched: number;
  recordsImported: number;
  duplicatesSkipped: number;
  errorMessage?: string | null;
  createdAt: string;
}

export interface ConsultantSuggestedTask {
  title: string;
  phase: 'pre_launch' | 'soft_launch' | 'grand_opening' | 'post_launch';
  category: string;
  priority: 'high' | 'medium' | 'low';
  dueDaysFromNow: number;
}

export interface ConsultantExternalActionProposal {
  actionType: string;
  targetSystem: string;
  summary: string;
  payloadPreview: string;
}

export interface ConsultantThread {
  id: number;
  restaurantId: number;
  title: string;
  language: 'en' | 'ta' | 'bilingual';
  focusArea: string;
  messageCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ConsultantMessage {
  id: number;
  restaurantId: number;
  threadId: number;
  role: 'user' | 'assistant';
  content: string;
  language: 'en' | 'ta' | 'bilingual';
  providerName?: string;
  modelName?: string;
  suggestedTasks?: ConsultantSuggestedTask[];
  proposedExternalActions?: ConsultantExternalActionProposal[];
  createdAt: string;
}

export interface ExternalActionApproval {
  id: number;
  restaurantId: number;
  actionType: string;
  targetSystem: string;
  summary: string;
  payloadPreview: string;
  status: 'pending_owner_approval' | 'approved' | 'rejected';
  requestedByModule: string;
  approvedByEmail?: string | null;
  decidedAt?: string | null;
  executionNote?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceData {
  restaurant: Restaurant;
  locations: RestaurantLocation[];
  menuItems: MenuItem[];
  integrations: Integration[];
  googleProfile: GoogleProfile | null;
  gbpSyncState?: GbpSyncStatusSnapshot | null;
  keywords: Keyword[];
  reviews: ReviewItem[];
  competitors: CompetitorItem[];
  campaigns: CampaignItem[];
  contentItems: ContentItem[];
  assets: AssetItem[];
  approvalEvents: ApprovalEvent[];
  recommendations: GrowthRecommendation[];
  notifications: NotificationItem[];
  aiRuns: AiRun[];
  auditLogs: AuditLog[];
  // Five Native Modules Workspace Collections
  launchPlan: LaunchPlan | null;
  launchTasks: LaunchTask[];
  launchActivities: LaunchActivity[];
  launchBudgetItems: LaunchBudgetItem[];
  launchReadinessScore?: number;
  growthGoals: GrowthGoal[];
  posSalesSummaries: PosSalesSummary[];
  posProductStats: PosProductStat[];
  posPaymentSummaries?: PosPaymentSummaryRecord[];
  posRecipesBom?: PosRecipeBomRecord[];
  posPurchaseLots?: PosPurchaseLotRecord[];
  posStockMovements?: PosStockMovementRecord[];
  posOperatingExpenses?: PosOperatingExpenseRecord[];
  intelligenceReports?: UnifiedAiReportDocument[];
  intelligenceSuite?: UnifiedIntelligenceSuite;
  posSyncLogs: PosSyncLog[];
  consultantThreads: ConsultantThread[];
  consultantMessages: ConsultantMessage[];
  externalActionApprovals: ExternalActionApproval[];
  aiProviderInfo?: {
    provider: string;
    model: string;
    alternateProvider?: string;
    alternateModel?: string;
    fallbackEnabled?: boolean;
    architecture: 'provider-independent';
  };
  metrics: {
    growthScore: number;
    launchReadinessScore: number;
    growthBreakdown: {
      profileFoundation: { score: number; max: number };
      googleHealth: { score: number | null; max: number; unavailable: boolean };
      reviewHealth: { score: number | null; max: number; avgRating: number | null };
      channelExecution: { score: number; max: number };
    };
    avgRating: number | null;
    totalReviews: number;
    pendingApprovals: number;
    publishedPosts: number;
    activeCampaigns: number;
  };
}

// ============================================================================
// Central AI Provider Administration Contracts
// ============================================================================

export type AiTaskType =
  | 'caption_generation'
  | 'tamil_english_content'
  | 'review_analysis'
  | 'feedback_intelligence'
  | 'pain_point_identification'
  | 'daily_random_campaign'
  | 'menu_campaign_generation'
  | 'competitor_analysis'
  | 'business_intelligence'
  | 'financial_intelligence';

export interface AiTaskCatalogItem {
  code: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J';
  taskType: AiTaskType;
  label: string;
  description: string;
  recommendedOpenRouterModel: string;
}

export interface OpenRouterModelOption {
  id: string;
  label: string;
  providerFamily?: string;
  tier: 'free' | 'cost-effective' | 'fast' | 'balanced' | 'reasoning' | 'multilingual' | 'image';
  isFree?: boolean;
  modality?: 'text' | 'image' | 'multimodal';
  contextLength?: number | null;
  inRatePer1M?: number;
  outRatePer1M?: number;
}

export interface FreeModelStatusInfo {
  isFreeModel: boolean;
  activeModel: string;
  status:
    | 'active'
    | 'rate_limited'
    | 'quota_exhausted'
    | 'unavailable'
    | 'unconfigured'
    | 'paid_override';
  label: string;
  detail: string;
  lastErrorCode: string | null;
  paidFallbackBlocked: boolean;
}

export interface AiProviderHealthItem {
  provider: 'airouter' | 'openrouter' | 'gemini' | 'openai';
  configured: boolean;
  keyStatus: 'configured' | 'missing' | 'connected' | 'invalid';
  maskedKey?: string;
  model: string;
  isFreeModel?: boolean;
  status: 'healthy' | 'degraded' | 'unavailable' | 'unconfigured';
  errorCode?: string | null;
  latencyMs: number | null;
  checkedAt: string;
  message: string;
}

export interface AIRouterModelOption {
  id: string;
  label: string;
  ownedBy?: string;
}

export interface AiAdminStateResponse {
  config: {
    id: number;
    restaurantId: number;
    primaryProvider: 'airouter' | 'openrouter' | 'gemini' | 'openai';
    alternateProvider: 'airouter' | 'openrouter' | 'gemini' | 'openai' | 'none';
    airouterModel?: string;
    openrouterModel: string;
    geminiModel: string;
    geminiImageModel: string;
    openaiModel: string;
    fallbackEnabled: boolean;
    approvePaidFallback?: boolean;
    defaultImageProvider?: 'openrouter' | 'poyo' | 'gemini';
    defaultImageModel?: string;
    imageFallbackEnabled?: boolean;
    imageFallbackProvider?: 'openrouter' | 'poyo' | 'gemini' | 'none';
    taskRouting?: Record<AiTaskType, string>;
    environment?: 'local' | 'production';
    updatedByUid: string | null;
    updatedAt: string;
  };
  freeModelStatus?: FreeModelStatusInfo;
  imageProvider?: {
    provider: 'poyo';
    configured: boolean;
    independentOfTextAi: boolean;
    nanoBananaModelId: string;
    fluxModelId: string;
    defaultImageProvider?: 'openrouter' | 'poyo' | 'gemini';
    sunburstModelId?: string;
    sunburstDisplayName?: string;
    sunburstConfigured?: boolean;
    sunburstEndpoint?: string;
  };
  environmentProfile?: {
    environment: 'local' | 'production';
    airouterBaseUrl?: string;
    openrouterBaseUrl: string;
    openrouterSiteUrl: string;
    openrouterAppName: string;
    maxRetries: number;
    requestTimeoutMs: number;
    temperature: number;
    maxTokens: number;
    logLevel: string;
  };
  providers: {
    airouter?: {
      configured: boolean;
      keyStatus?: 'connected' | 'missing' | 'invalid';
      defaultModel: string;
      keyEnvVar: string;
      maskedKey?: string;
      keySource?: string;
      baseUrl?: string;
      modelsCount?: number;
      error?: string | null;
    };
    openrouter: {
      configured: boolean;
      defaultModel: string;
      imageModel?: string;
      isFreeModel?: boolean;
      keyEnvVar: string;
      maskedKey?: string;
      keySource?: string;
      baseUrl?: string;
      siteUrl?: string;
      appName?: string;
    };
    gemini: {
      configured: boolean;
      defaultModel: string;
      imageModel?: string;
      keyEnvVar: string;
      maskedKey?: string;
      keySource?: string;
    };
    openai: {
      configured: boolean;
      defaultModel: string;
      keyEnvVar: string;
      maskedKey?: string;
      keySource?: string;
    };
  };
  availableAIRouterModels?: AIRouterModelOption[];
  airouterMeta?: {
    keyStatus: 'connected' | 'missing' | 'invalid';
    baseUrl: string;
    fetchedAt: string;
    totalDiscovered: number;
    error: string | null;
  };
  health: {
    checkedAt: string;
    primaryProvider: 'airouter' | 'openrouter' | 'gemini' | 'openai';
    alternateProvider: 'airouter' | 'openrouter' | 'gemini' | 'openai' | 'none';
    fallbackEnabled: boolean;
    freeModelStatus?: FreeModelStatusInfo;
    providers: {
      airouter?: AiProviderHealthItem;
      openrouter?: AiProviderHealthItem;
      gemini: AiProviderHealthItem;
      openai: AiProviderHealthItem;
    };
  } | null;
  telemetry: {
    totalCalls: number;
    requestCount?: number;
    successCalls: number;
    failedCalls: number;
    fallbackCalls: number;
    imageGenerationCount?: number;
    avgLatencyMs?: number;
    totalTokens: number;
    estimatedTotalCostUsd: number;
    lastSuccessfulRequest?: {
      createdAt: string;
      provider: string;
      model: string;
      agentName: string;
      durationMs: number;
      tokensUsed: number;
    } | null;
    lastError?: {
      createdAt: string;
      provider: string;
      model: string;
      agentName: string;
      errorMessage: string;
    } | null;
    errorHistory?: Array<{
      requestId: string;
      provider: string;
      model: string;
      agentName: string;
      errorCode?: string | null;
      errorMessage: string;
      createdAt: string;
    }>;
    fallbackHistory?: Array<{
      requestId: string;
      provider: string;
      model: string;
      agentName: string;
      status: string;
      fallbackReason: string;
      createdAt: string;
    }>;
    byProvider: Record<string, { calls: number; tokens: number; errors: number; avgLatencyMs: number }>;
    byModule: Record<string, { calls: number; tokens: number; fallbacks: number }>;
    recentRuns: Array<{
      id: number;
      requestId: string;
      moduleId: string;
      agentName: string;
      provider: string;
      model: string;
      promptVersion: string;
      tokensUsed: number;
      estimatedCostUsd: number | null;
      durationMs: number;
      fallbackUsed: boolean;
      fallbackReason: string | null;
      status: 'success' | 'error';
      errorMessage: string | null;
      createdAt: string;
    }>;
  };
  taskCatalog?: AiTaskCatalogItem[];
  availableOpenRouterModels?: OpenRouterModelOption[];
  discoveredModels?: OpenRouterModelOption[];
  catalogueMeta?: {
    source: string;
    fetchedAt: string;
    totalDiscovered: number;
    error: string | null;
  };
  prompts: Array<{
    promptId: string;
    moduleId: string;
    agentName: string;
    version: string;
    outputSchemaSummary: string;
  }>;
  rtcfConfig?: RtcfSettingsRecord;
}

export interface CrmAiInsightsResponse {
  executiveSummary: string;
  segments: Array<{ segmentName: string; insight: string; recommendedOffer: string }>;
  churnRisks: string[];
  repeatVisitDrivers: string[];
  clvOpportunities: string[];
  recommendedCampaigns: Array<{
    title: string;
    channel: string;
    targetSegment: string;
    tamilHook: string;
    englishMessage: string;
    approvalRequired: boolean;
  }>;
  approvalRequired: boolean;
  provider: string;
  model: string;
  fallbackTriggered: boolean;
  generatedAt: string;
}

// ============================================================================
// Intelligent Content Studio Contracts
// ============================================================================

export type ContentStudioCampaignStatus =
  | 'Draft'
  | 'AI Analysis Complete'
  | 'Content Generated'
  | 'Awaiting Approval'
  | 'Approved'
  | 'Scheduled'
  | 'Published'
  | 'Failed'
  | 'Rejected';

export type MenuIntelligenceBucket =
  | 'Best Sellers'
  | 'High Margin'
  | 'Low Sales'
  | 'New Items'
  | 'Frequently Requested'
  | 'Seasonal Items'
  | 'Under-promoted Items'
  | 'Customer Favourites';

export type DailyCampaignObjective =
  | 'Increase footfall'
  | 'Promote best-selling items'
  | 'Promote under-marketed items'
  | 'Introduce menu items'
  | 'Increase repeat visits'
  | 'Improve customer engagement'
  | 'Promote combos'
  | 'Improve awareness'
  | 'Encourage customer feedback'
  | 'Promote seasonal offers';

export interface MarketingDataSourceStatus {
  sourceKey: string;
  label: string;
  connected: boolean;
  dataAvailable: boolean;
  recordCount: number | null;
  lastUpdatedAt: string | null;
  detail: string;
}

export interface MarketingIntelligenceSnapshot {
  restaurantId: number;
  generatedAt: string;
  intelligenceScore: number;
  scoreExplanation: string;
  sources: MarketingDataSourceStatus[];
  overallSentiment: {
    dataAvailable: boolean;
    label: 'Positive' | 'Mixed' | 'Neutral' | 'Negative' | 'Unavailable';
    avgRating: number | null;
    totalReviews: number;
    totalFeedbacks: number;
    positivePct: number | null;
    neutralPct: number | null;
    negativePct: number | null;
  };
  positiveFeedbackTrends: string[];
  negativeFeedbackTrends: string[];
  frequentlyMentionedMenuItems: Array<{
    menuItemId: number | null;
    name: string;
    mentions: number;
    positiveMentions: number;
    negativeMentions: number;
  }>;
  customerExpectations: string[];
  emergingComplaints: string[];
  customerPreferences: string[];
  unmetCustomerNeeds: string[];
  marketingOpportunities: string[];
  repeatCustomerSummary: {
    dataAvailable: boolean;
    totalCustomers: number | null;
    repeatCustomers: number | null;
    repeatRatePct: number | null;
  };
  posSalesSummary: {
    dataAvailable: boolean;
    totalNetSales: number | null;
    totalOrders: number | null;
    avgOrderValue: number | null;
  };
}

export interface CustomerFeedbackAnalysisRecord {
  id: number;
  restaurantId: number;
  overallSentiment: 'Positive' | 'Mixed' | 'Neutral' | 'Negative';
  executiveSummary: string;
  positiveThemes: Array<{
    dimension: string;
    frequency: number;
    trend: 'rising' | 'stable' | 'declining';
    summary: string;
    supportingIds: number[];
  }>;
  negativeThemes: Array<{
    dimension: string;
    frequency: number;
    severity: 'low' | 'medium' | 'high' | 'critical';
    trend: 'rising' | 'stable' | 'declining';
    summary: string;
    supportingIds: number[];
  }>;
  customerIntent: {
    appreciates: string[];
    expects: string[];
    dislikes: string[];
    repeatVisitDrivers: string[];
    purchaseBlockers: string[];
  };
  recurringComplaints: string[];
  businessImprovements: string[];
  marketingOpportunities: string[];
  reviewsAnalysedCount: number;
  feedbacksAnalysedCount: number;
  provider: string;
  model: string;
  fallbackUsed: boolean;
  analysedAt: string;
}

export interface CustomerPainPointRecord {
  id: number;
  restaurantId: number;
  title: string;
  category: string;
  description: string;
  supportingReviewIds: number[];
  supportingFeedbackIds: number[];
  evidenceQuotes: string[];
  occurrenceCount: number;
  affectedSegment: string;
  businessImpact: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  operationalImprovement: string;
  promotionalOpportunity: string;
  suggestedCampaignMessage: string;
  blockedClaims: string[];
  resolved: boolean;
  analysedAt: string;
}

export interface PainPointIntelligenceSummary {
  painPoints: CustomerPainPointRecord[];
  topExpectations: string[];
  topPreferences: string[];
  topPurchaseMotivations: string[];
  frequentlyRequestedItems: string[];
  dissatisfiedProducts: string[];
  priceSensitivitySummary: string | null;
  serviceConcernsSummary: string | null;
  lastAnalysedAt: string | null;
}

export interface MenuIntelligenceItemRecord {
  id: number;
  restaurantId: number;
  menuItemId: number;
  name: string;
  tamilName: string;
  category: string;
  sellingPrice: number | null;
  priceDisplay: string;
  isAvailable: boolean;
  isSeasonal: boolean;
  isSignature: boolean;
  salesQuantity: number | null;
  salesRevenue: number | null;
  salesDataAvailable: boolean;
  salesTrend: 'rising' | 'stable' | 'declining' | 'unavailable';
  grossMarginAmount: number | null;
  grossMarginPct: number | null;
  marginVerified: boolean;
  reviewMentions: number;
  positiveMentions: number;
  negativeMentions: number;
  customerFeedbackSummary: string;
  popularityScore: number;
  buckets: MenuIntelligenceBucket[];
  promotionCount30d: number;
  lastPromotedAt: string | null;
  inCooldown: boolean;
  recommendedAngle: string;
  bestChannel: string;
  eligibleForPromotion: boolean;
  updatedAt: string;
}

export interface DailyCampaignRecommendationRecord {
  id: number;
  restaurantId: number;
  campaignId: number | null;
  contentItemId: number | null;
  campaignDate: string;
  objective: DailyCampaignObjective | string;
  targetSegment: string;
  customerInsight: string;
  painPointOrOpportunity: string;
  selectedMenuItemId: number;
  selectedMenuItemName: string;
  selectedMenuItemTamilName: string;
  selectedMenuItemPrice: string;
  selectionReason: string;
  marketingAngle: string;
  headline: string;
  tamilCaption: string;
  englishCaption: string;
  hashtags: string[];
  cta: string;
  offerDetails: string;
  visualStyle: string;
  imagePrompt: string;
  videoPrompt: string;
  recommendedChannels: string[];
  selectedImageAssetId: number | null;
  selectedVideoBrief: {
    videoType?: string;
    script?: string;
    voiceoverLanguage?: string;
    renderProviderStatus?: string;
    scenes?: Array<{ sceneNumber: number; visual: string; overlayText: string; durationSec: number }>;
  } | null;
  strategyPlan: {
    strategyTitle?: string;
    positioningStatement?: string;
    messagingPillars?: string[];
    channelPlan?: Array<{ channel: string; format: string; postingWindow: string; rationale: string }>;
    operationalGuardrails?: string[];
    kpiTargets?: string[];
  } | null;
  status: ContentStudioCampaignStatus;
  version: number;
  approvedVersion: number | null;
  approvedByEmail: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  scheduledAt: string | null;
  publishedAt: string | null;
  publishedPostUrl: string | null;
  publishChannel: string | null;
  publishNote: string | null;
  antiDeceptionPassed: boolean;
  cooldownDaysApplied: number;
  requestedCaptionProvider?: 'auto' | 'openrouter' | 'gemini' | 'openai' | 'airouter' | string;
  provider: string;
  model: string;
  fallbackUsed: boolean;
  poyoImageMeta?: {
    poyoTaskId: string;
    modelFamily: 'nano_banana' | 'flux';
    modelDisplayName: 'Nano Banana' | 'FLUX';
    modelId: string;
    selectionMode: 'automatic' | 'manual' | 'regenerate';
    selectionReason: string;
    status: 'submitting' | 'not_started' | 'processing' | 'completed' | 'failed';
    outputUrl: string | null;
    generationTimeMs: number;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignPerformanceRecord {
  id: number;
  restaurantId: number;
  dailyCampaignId: number | null;
  campaignId: number | null;
  contentItemId: number | null;
  menuItemId: number | null;
  menuItemName: string;
  marketingAngle: string;
  channel: 'Instagram' | 'Facebook' | 'WhatsApp' | 'Google Business' | string;
  targetSegment: string;
  metricsAvailable: boolean;
  reach: number | null;
  impressions: number | null;
  engagement: number | null;
  shares: number | null;
  saves: number | null;
  clicks: number | null;
  profileVisits: number | null;
  leads: number | null;
  conversions: number | null;
  verifiedAttribution: boolean;
  attributionNote: string;
  recordedAt: string;
}

export interface CampaignLearningSummary {
  analysedAt: string | null;
  learningSummary: string;
  bestPerformingMenuItems: string[];
  bestCampaignAngles: string[];
  bestCaptionStyles: string[];
  bestChannels: string[];
  responsiveSegments: string[];
  nextRecommendations: string[];
  itemPerformanceBoosts: Record<number, number>;
}

export interface ContentStudioWorkspaceResponse {
  restaurantId: number;
  cooldownDays: number;
  marketingIntelligence: MarketingIntelligenceSnapshot;
  latestFeedbackAnalysis: CustomerFeedbackAnalysisRecord | null;
  painPointIntelligence: PainPointIntelligenceSummary;
  menuIntelligence: {
    items: MenuIntelligenceItemRecord[];
    bucketCounts: Record<MenuIntelligenceBucket, number>;
    portfolioSummary: string | null;
    comboOpportunities: Array<{ items: string[]; rationale: string; targetSegment: string }>;
  };
  todaysCampaign: DailyCampaignRecommendationRecord | null;
  dailyCampaignHistory: DailyCampaignRecommendationRecord[];
  performanceRecords: CampaignPerformanceRecord[];
  learningSummary: CampaignLearningSummary | null;
  aiAnalysisHistory: Array<{
    id: number;
    agentName: string;
    provider: string;
    model: string;
    fallbackUsed: boolean;
    summary: string;
    createdAt: string;
  }>;
  videoRenderCapability: {
    scriptAndStoryboardAvailable: boolean;
    directVideoFileRenderAvailable: boolean;
    disclosure: string;
  };
  poyoImageIntelligence?: {
    provider: 'poyo';
    configured: boolean;
    baseUrl: string;
    keyEnvVar: 'POYO_API_KEY';
    models: Record<
      'nano_banana' | 'flux',
      {
        family: 'nano_banana' | 'flux';
        displayName: 'Nano Banana' | 'FLUX';
        modelId: string;
        description: string;
      }
    >;
  };
}

// ============================================================================
// Standalone Android & Windows PC Two-Way Sync & Device Management Contracts
// ============================================================================

export type StandalonePlatform = 'android' | 'windows';

export interface RegisteredDeviceRecord {
  id: number;
  deviceId: string;
  restaurantId: number;
  organisationId: number;
  ownerUid: string;
  registeredByUid: string;
  registeredByEmail: string;
  role: 'owner' | 'manager' | 'operator';
  platform: StandalonePlatform;
  deviceName: string;
  osVersion: string;
  appVersion: string;
  localDbEngine: 'room_sqlcipher' | 'microsoft_data_sqlite_dpapi';
  status: 'active' | 'revoked';
  deviceTokenPreview: string;
  lastSyncSeq: number;
  lastSyncAt: string | null;
  lastIpAddress?: string | null;
  revokedAt?: string | null;
  revokedByEmail?: string | null;
  revocationReason?: string | null;
  registeredAt: string;
  updatedAt: string;
}

export type SyncOperationType = 'CREATE' | 'UPDATE' | 'DELETE';

export interface SyncMutationItem {
  idempotencyKey: string;
  entityType: string;
  entityId: string | number;
  operation: SyncOperationType;
  baseVersion: number;
  clientUpdatedAt: string;
  payload: Record<string, any>;
}

export interface SyncPushRequest {
  deviceId: string;
  deviceToken?: string;
  platform: StandalonePlatform;
  mutations: SyncMutationItem[];
}

export type SyncMutationOutcomeStatus =
  | 'APPLIED'
  | 'IDEMPOTENT_REPLAY'
  | 'FIELD_MERGED'
  | 'CONFLICT_SERVER_WON'
  | 'IMMUTABLE_REJECTED'
  | 'VALIDATION_REJECTED';

export interface SyncPushMutationResult {
  idempotencyKey: string;
  entityType: string;
  entityId: string;
  operation: SyncOperationType;
  status: SyncMutationOutcomeStatus;
  syncVersion: number;
  syncSeq: number;
  canonicalRecord: Record<string, any> | null;
  conflictId?: number | null;
  errorCode?: string | null;
  message: string;
}

export interface SyncPushResponse {
  restaurantId: number;
  deviceId: string;
  currentSeq: number;
  processedCount: number;
  appliedCount: number;
  mergedCount: number;
  conflictCount: number;
  rejectedCount: number;
  idempotentReplayCount: number;
  results: SyncPushMutationResult[];
  syncedAt: string;
}

export interface SyncChangelogEntry {
  id: number;
  seq: number;
  restaurantId: number;
  entityType: string;
  entityId: string;
  operation: SyncOperationType;
  syncVersion: number;
  sourceDeviceId: string;
  sourcePlatform: StandalonePlatform | 'server' | 'web';
  actorUid: string;
  record: Record<string, any> | null;
  changedAt: string;
}

export interface SyncPullResponse {
  restaurantId: number;
  deviceId: string;
  sinceSeq: number;
  currentSeq: number;
  hasMore: boolean;
  changes: SyncChangelogEntry[];
  pulledAt: string;
}

export interface SyncConflictRecord {
  id: number;
  restaurantId: number;
  entityType: string;
  entityId: string;
  deviceId: string;
  platform: StandalonePlatform;
  actorUid: string;
  idempotencyKey: string;
  baseVersion: number;
  serverVersion: number;
  conflictingFields: string[];
  clientPayload: Record<string, any>;
  serverPayload: Record<string, any>;
  resolutionStrategy: 'SERVER_AUTHORITATIVE' | 'FIELD_MERGE' | 'OWNER_OVERRIDE';
  status: 'unresolved' | 'resolved_keep_server' | 'resolved_apply_client';
  resolvedByEmail: string | null;
  resolvedAt: string | null;
  resolutionNotes: string | null;
  createdAt: string;
}

export interface SyncStatusSummaryResponse {
  restaurantId: number;
  currentSeq: number;
  totalEntitiesTracked: number;
  totalChangelogEntries: number;
  unresolvedConflictsCount: number;
  activeDevicesCount: number;
  revokedDevicesCount: number;
  devices: RegisteredDeviceRecord[];
  conflicts: SyncConflictRecord[];
  recentChanges: SyncChangelogEntry[];
  immutableEntityTypes: string[];
  approvalGatedEntityTypes: string[];
  serverTimestamp: string;
}

export interface WhatsappAutoReplyRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  title: string;
  category:
    | 'reservations'
    | 'hours_location'
    | 'menu_specials'
    | 'takeaway_delivery'
    | 'catering'
    | 'support'
    | 'custom';
  matchType: 'keywords' | 'contains_all' | 'exact' | 'fallback';
  keywords: string[];
  replyBody: string;
  language: 'en' | 'ta' | 'bilingual';
  priority: number;
  active: boolean;
  requireManualReview: boolean;
  triggerCount: number;
  lastTriggeredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WhatsappAutoReplySettings {
  enabled: boolean;
  cooldownMinutes: number;
  fallbackEnabled: boolean;
}

export interface WhatsappAutoReplyTriggerEvent {
  id: string | number;
  ruleId: number | null;
  ruleTitle: string;
  category: string;
  customerPhone: string;
  customerName: string;
  deliveryMode: string;
  timestamp: string;
}

export interface WhatsappAutoReplyAnalytics {
  restaurantId: number;
  engineEnabled: boolean;
  totalTriggers: number;
  activeRulesCount: number;
  totalRulesCount: number;
  inboundMessagesCount: number;
  triggersPerRule: Array<{
    ruleId: number;
    ruleTitle: string;
    category: string;
    categoryLabel: string;
    triggerCount: number;
    active: boolean;
    lastTriggeredAt: string | null;
  }>;
  commonTopics: Array<{
    category: string;
    topic: string;
    inboundCount: number;
    triggeredCount: number;
  }>;
  dailyVolume: Array<{
    date: string;
    label: string;
    triggeredCount: number;
    inboundCount: number;
  }>;
  recentTriggers: WhatsappAutoReplyTriggerEvent[];
  generatedAt: string;
}

// ============================================================================
// LocalBoost RTCF – Unified Google SEO + Meta Content Engine Contracts
// ============================================================================

export type RtcfChannelGroup = 'google' | 'meta';
export type RtcfPublishChannel = 'Google Business' | 'Instagram' | 'Facebook';
export type RtcfDraftStatus =
  | 'awaiting_approval'
  | 'approved'
  | 'rejected'
  | 'published'
  | 'regenerated';

export type MetaContentCategory =
  | 'daily_campaign'
  | 'food_spotlight'
  | 'menu_combination'
  | 'customer_engagement'
  | 'seasonal_promotion'
  | 'educational_food'
  | 'behind_the_scenes'
  | 'reels_caption_hook'
  | 'tamil_voiceover_script';

export interface RtcfPromptEnvelope {
  role: string;
  task: string;
  context: string;
  format: string;
}

export interface RtcfSettingsRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  textModel: string;
  imageModel: string;
  premiumImageModel: string;
  usePremiumSunburstByDefault: boolean;
  defaultSocialAspectRatio: string;
  imageQuality: string;
  imageOutputFormat: string;
  menuRotationDays: number;
  contentHistoryDays: number;
  similarityThresholdPct: number;
  maxRegenerationAttempts: number;
  gbpLanguages: 'tamil_first_english';
  requireOwnerApproval: true;
  strictNonSubstitution: true;
  requireLiveModelAvailabilityCheck: boolean;
  updatedAt: string;
}

export interface RtcfModelAvailabilityReport {
  checkedAt: string;
  baseUrl: string;
  openrouterKeyConfigured: boolean;
  strictNonSubstitution: true;
  catalogueSource: 'live_openrouter' | 'curated_cache';
  catalogueError: string | null;
  totalCatalogModels: number;
  allRequestedAvailable: boolean;
  models: Array<{
    modelId: string;
    role: 'text' | 'image' | 'premium_image';
    validSyntax: boolean;
    available: boolean;
    foundInLiveCatalogue: boolean;
    catalogueSource: 'live_openrouter' | 'curated_cache';
    providerFamily: string;
    modality: string;
    message: string;
  }>;
}

export interface RtcfSimilarityAudit {
  channelGroup: RtcfChannelGroup;
  historyWindowDays: number;
  comparedRecordsCount: number;
  thresholdPct: number;
  maxSimilarityPct: number;
  overallScorePct: number;
  passed: boolean;
  exactDuplicateDetected: boolean;
  exactDuplicateFields: Array<'caption' | 'headline'>;
  matchedRecordId: number | null;
  matchedRecordHeadline: string | null;
  breakdown: {
    caption: number;
    headline: number;
    openingHook: number;
    keywords: number;
    menuCombination: number;
    imageConcept: number;
    campaignTheme: number;
    ctaWording: number;
  };
  warnings: string[];
}

export interface RtcfWorkflowStep {
  step: number;
  name: string;
  status: 'completed' | 'warning';
  summary: string;
}

export interface RtcfCampaignBriefRecord {
  id: number;
  restaurantId: number;
  channelGroup: RtcfChannelGroup;
  channel: RtcfPublishChannel;
  contentCategory: string;
  brandIdentity: string;
  menuItems: Array<{
    id: number;
    name: string;
    tamilName: string;
    category: string;
    priceDisplay: string;
  }>;
  menuCombinationKey: string;
  campaignTheme: string;
  keyMessageAngle: string;
  visualMood: string;
  ctaDirection: string;
  audienceFocus: string;
  offerDetails: string;
  blockedClaims: string[];
  seoSignals: string[];
  avoidedAngles: string[];
  createdAt: string;
}

export interface RtcfUsageMetrics {
  textModel: string;
  imageModel: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  imageGenerationsCount: number;
  reusedExistingImage: boolean;
  textCostUsd: number | null;
  imageCostUsd: number | null;
  totalCostUsd: number | null;
  generationStatus: 'succeeded' | 'failed' | 'reused_existing_image';
  failureReason: string | null;
  campaignId: number | null;
}

export interface RtcfUsagePeriodSummary {
  periodLabel: string;
  textCalls: number;
  imageGenerations: number;
  reusedImageCount: number;
  failedCalls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface RtcfUsageEventRecord {
  id: number;
  createdAt: string;
  campaignId: number | null;
  channel: string;
  modality: 'text' | 'image';
  model: string;
  tokensUsed: number;
  imageGenerations: number;
  costUsd: number | null;
  status: 'succeeded' | 'failed' | 'reused_existing_image';
  failureReason: string | null;
}

export interface RtcfHistoryRecord {
  id: number;
  restaurantId: number;
  channelGroup: RtcfChannelGroup;
  channel: RtcfPublishChannel;
  contentCategory: string;
  status: RtcfDraftStatus;
  campaignId: number | null;
  contentItemId: number | null;
  assetId: number | null;
  briefId: number | null;
  menuItemIds: number[];
  menuCombinationKey: string;
  menuItemNames: string[];
  headline: string;
  openingHook: string;
  tamilCaption: string;
  englishCaption: string;
  reelsScript: string | null;
  tamilVoiceoverScript: string | null;
  cta: string;
  hashtags: string[];
  keywords: string[];
  imageConcept: string;
  imagePrompt: string;
  campaignTheme: string;
  visualStyle: string;
  imageUrl: string | null;
  aspectRatio: string;
  imageQuality: string;
  imageOutputFormat: string;
  textProvider: 'openrouter';
  textModelUsed: string;
  imageProvider: 'openrouter';
  imageModelUsed: string;
  usedPremiumSunburst: boolean;
  rtcfEnvelope: RtcfPromptEnvelope;
  imagePromptRtcfEnvelope: RtcfPromptEnvelope | null;
  sharedBrief: RtcfCampaignBriefRecord | null;
  workflowSteps: RtcfWorkflowStep[];
  similarityAudit: RtcfSimilarityAudit;
  attemptNumber: number;
  maxAttempts: number;
  regeneratedFromId: number | null;
  seoSignals: string[];
  offerDetails: string;
  scheduledAt?: string | null;
  usage?: RtcfUsageMetrics;
  version: number;
  approvedVersion: number | null;
  approvedByEmail: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  publishedAt: string | null;
  publishedPostUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RtcfWorkspaceResponse {
  settings: RtcfSettingsRecord;
  googleHistory: RtcfHistoryRecord[];
  metaHistory: RtcfHistoryRecord[];
  recentBriefs: RtcfCampaignBriefRecord[];
  menuRotation: {
    rotationDays: number;
    googleLockedMenuItemIds: number[];
    metaLockedMenuItemIds: number[];
    availableMenuCount: number;
    freshGoogleMenuCount: number;
    freshMetaMenuCount: number;
  };
  categories: Array<{
    id: MetaContentCategory;
    label: string;
    description: string;
    includesReelsScript: boolean;
    includesTamilVoiceover: boolean;
  }>;
  metrics: {
    googleTotal: number;
    googleAwaitingApproval: number;
    googleApproved: number;
    googlePublished: number;
    googleRejected: number;
    googleRegenerated: number;
    metaTotal: number;
    metaAwaitingApproval: number;
    metaApproved: number;
    metaPublished: number;
    metaRejected: number;
    metaRegenerated: number;
  };
  usageSummary?: {
    daily: RtcfUsagePeriodSummary;
    monthly: RtcfUsagePeriodSummary;
    recentEvents: RtcfUsageEventRecord[];
  };
  availableMenuItems: Array<{
    id: number;
    name: string;
    tamilName: string;
    category: string;
    priceDisplay: string;
    isAvailable: boolean;
  }>;
}

export type DataIntelSourceKey =
  | 'ga4'
  | 'gbp'
  | 'meta'
  | 'reviews'
  | 'internal'
  | 'competitors';

export type DataIntelDatePreset = '7d' | '30d' | '90d' | 'mom' | 'custom';

export type DataIntelModuleType =
  | 'comprehensive'
  | 'executive'
  | 'marketing'
  | 'google_seo'
  | 'customer'
  | 'restaurant_growth'
  | 'competitor';

export type DataIntelScheduleCadence = 'daily' | 'weekly' | 'monthly';

export interface DataIntelSourceStatus {
  source: DataIntelSourceKey;
  label: string;
  connected: boolean;
  status: 'connected' | 'partial' | 'not_connected' | 'pending_permission' | 'api_error';
  lastSyncedAt: string | null;
  freshness: 'fresh' | 'stale' | 'unavailable';
  recordCount: number;
  dateRange: string;
  missingPermissions: string[];
  notes: string[];
}

export interface DeterministicDataIntelligencePayload {
  restaurantId: number;
  restaurantName: string;
  currency: string;
  generatedAt: string;
  dateWindow: {
    preset: DataIntelDatePreset;
    startDate: string;
    endDate: string;
    priorStartDate: string;
    priorEndDate: string;
    dayCount: number;
    label: string;
    priorLabel: string;
  };
  selectedSources: DataIntelSourceKey[];
  dataFingerprint: string;
  sources: Record<DataIntelSourceKey, DataIntelSourceStatus>;
  dataQuality: {
    status: 'verified' | 'partial' | 'limited';
    connectedSourcesCount: number;
    totalRequestedSources: number;
    missingData: string[];
    pendingPermissions: string[];
    freshnessSummary: string;
  };
  kpis: {
    overallGrowthScore: number | null;
    overallGrowthScoreComponents: Array<{ domain: string; score: number; weight: number }>;
    websiteTrafficUsers: number | null;
    websiteTrafficDeltaPct: number | null;
    gbpTotalInteractions: number | null;
    gbpViews: number | null;
    metaTotalReach: number | null;
    metaReachDeltaPct: number | null;
    customerSentimentPositivePct: number | null;
    customerAverageRating: number | null;
    campaignEffectivenessScore: number | null;
    campaignPublishRatePct: number | null;
  };
  ga4: {
    connected: boolean;
    propertyId: string | null;
    status: DataIntelSourceStatus['status'];
    lastSyncedAt: string | null;
    searchConsoleConnected: false;
    searchConsoleNote: string;
    current: {
      totalUsers: number | null;
      sessions: number | null;
      organicSessions: number | null;
      engagementRatePct: number | null;
      conversions: number | null;
    };
    deltas: {
      usersPct: number | null;
      sessionsPct: number | null;
      organicSessionsPct: number | null;
      engagementRatePts: number | null;
      conversionsPct: number | null;
    };
    landingPages: Array<{
      path: string;
      sessions: number;
      users: number;
      engagementRatePct: number | null;
      conversions: number;
    }>;
    trafficSources: Array<{
      channel: string;
      sessions: number;
      users: number;
      conversions: number;
    }>;
    missingPermissions: string[];
    error: string | null;
  };
  gbp: {
    connected: boolean;
    verifiedSource: boolean;
    placeName: string | null;
    status: DataIntelSourceStatus['status'];
    lastSyncedAt: string | null;
    completenessScore: number | null;
    averageRating: number | null;
    totalReviews: number;
    current: {
      searchViews: number | null;
      mapsViews: number | null;
      totalViews: number | null;
      websiteClicks: number | null;
      calls: number | null;
      directionRequests: number | null;
      totalInteractions: number | null;
    };
    deltas: {
      viewsPct: number | null;
      interactionsPct: number | null;
    };
    missingAuditChecks: string[];
    notes: string[];
  };
  meta: {
    connected: boolean;
    status: DataIntelSourceStatus['status'];
    lastSyncedAt: string | null;
    facebookPageName: string | null;
    instagramHandle: string | null;
    facebook: {
      connected: boolean;
      reach: number | null;
      impressions: number | null;
      engagement: number | null;
      followers: number | null;
      linkClicks: number | null;
      reachDeltaPct: number | null;
    };
    instagram: {
      connected: boolean;
      reach: number | null;
      impressions: number | null;
      engagement: number | null;
      followers: number | null;
      profileVisits: number | null;
      linkClicks: number | null;
      reachDeltaPct: number | null;
    };
    topPosts: Array<{
      id: string;
      platform: 'facebook' | 'instagram';
      excerpt: string;
      publishedAt: string;
      likes: number;
      comments: number;
      engagement: number;
      mediaType: string;
    }>;
    missingPermissions: string[];
    error: string | null;
  };
  reviews: {
    totalReviews: number;
    periodReviewCount: number;
    priorPeriodReviewCount: number;
    averageRating: number | null;
    periodAverageRating: number | null;
    ratingDelta: number | null;
    sentimentBreakdown: {
      positive: number;
      neutral: number;
      negative: number;
      positivePct: number | null;
      negativePct: number | null;
    };
    complaintCount: number;
    complaintRatePct: number | null;
    replyRatePct: number | null;
    unrepliedCount: number;
    topComplaints: Array<{ topic: string; count: number; sharePct: number }>;
    topPositiveThemes: Array<{ topic: string; count: number; sharePct: number }>;
    serviceIssueCount: number;
    foodQualityIssueCount: number;
  };
  internal: {
    campaignsTotal: number;
    activeCampaigns: number;
    contentPublishedCount: number;
    contentDraftOrPendingCount: number;
    marketingSpendTotal: number | null;
    campaignRoi: {
      available: boolean;
      spend: number | null;
      measuredConversions: number | null;
      measuredRevenue: number | null;
      costPerConversion: number | null;
      roas: number | null;
      note: string;
    };
    menuPerformance: {
      posConnected: boolean;
      verifiedSalesAvailable: boolean;
      cannotInferSalesFromTraffic: true;
      totalNetSales: number | null;
      totalOrders: number | null;
      avgOrderValue: number | null;
      topSellingItems: Array<{
        itemName: string;
        category: string;
        unitsSold: number;
        revenue: number;
      }>;
      menuCatalogCount: number;
      note: string;
    };
    bestPublishingTimeAnalysis: {
      sufficientHistory: boolean;
      minimumRequiredPosts: number;
      measuredPostsCount: number;
      topSlots: Array<{ dayOfWeek: string; hourSlot: string; postCount: number; avgEngagement: number | null }>;
      note: string;
    };
    crmAggregates: {
      authorized: boolean;
      piiExcluded: true;
      totalCustomers: number;
      optedInCustomers: number;
      repeatCustomers: number;
      repeatRatePct: number | null;
    };
  };
  competitors: {
    verifiedCount: number;
    competitors: Array<{
      name: string;
      location: string;
      category: string;
      rating: number | null;
      reviewCount: number | null;
      sentimentSummary: string | null;
      lastSnapshotAt: string | null;
    }>;
    ratingComparison: {
      restaurantRating: number | null;
      competitorAverageRating: number | null;
      ratingGap: number | null;
    };
    note: string;
  };
  charts: {
    dailyTrend: Array<{
      date: string;
      ga4Users: number | null;
      ga4OrganicSessions: number | null;
      gbpViews: number | null;
      gbpInteractions: number | null;
      metaReach: number | null;
    }>;
    channelComparison: Array<{
      channel: string;
      reachOrUsers: number | null;
      engagementsOrClicks: number | null;
      status: string;
    }>;
    sentimentTrend: Array<{
      period: string;
      positive: number;
      neutral: number;
      negative: number;
    }>;
  };
}

export interface GeminiRecommendationItem {
  id?: string;
  priority: 'high' | 'medium' | 'low';
  category: string;
  finding: string;
  evidence: string;
  recommended_action: string;
  expected_impact: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface GeminiAnalysisOutput {
  analysis_date: string;
  period: string;
  data_sources: string[];
  data_quality: {
    status: string;
    missing_data: string[];
    freshness: string;
  };
  executive_summary: string;
  key_findings: string[];
  growth_opportunities: string[];
  risks: string[];
  recommendations: GeminiRecommendationItem[];
  forecast: {
    available: boolean;
    assumptions: string[];
    prediction: string;
  };
}

export interface GeminiAnalysisEnvelope {
  id: string;
  restaurantId: number;
  module: DataIntelModuleType;
  createdAt: string;
  scheduleCadence: DataIntelScheduleCadence | null;
  periodKey: string | null;
  dataFingerprint: string;
  result: GeminiAnalysisOutput;
  execution: {
    requestId: string;
    model: string;
    fallbackUsed: boolean;
    fallbackReason: string | null;
    attemptCount: number;
    cached: boolean;
    durationMs: number;
    promptTokens: number | null;
    completionTokens: number | null;
    totalTokens: number | null;
    estimatedCostUsd: number;
    module: DataIntelModuleType;
    scheduleCadence: DataIntelScheduleCadence | null;
    periodKey: string | null;
  };
}

export interface GeminiAnalystAnswer {
  id: string;
  restaurantId: number;
  question: string;
  period: string;
  dataSourcesUsed: string[];
  createdAt: string;
  answer: string;
  directMetricsCited: string[];
  evidence: string[];
  dataGaps: string[];
  recommendedActions: Array<{
    priority: 'high' | 'medium' | 'low';
    category: string;
    action: string;
    evidence: string;
    expectedImpact: string;
  }>;
  followUpQuestions: string[];
  execution: GeminiAnalysisEnvelope['execution'];
}

export interface RecommendationOutcomeRecord {
  recId: string;
  restaurantId: number;
  reportId: string;
  category: string;
  finding: string;
  recommendedAction: string;
  evidence: string;
  status: 'open' | 'queued_for_approval' | 'outcome_measured';
  approvalId: number | null;
  draftContentItemId: number | null;
  autonomousExecutionBlocked: true;
  createdAt: string;
  updatedAt: string;
  latestOutcome: {
    measuredAt: string;
    summary: string;
  } | null;
}

export interface ScheduleRunLedgerEntry {
  key: string;
  restaurantId: number;
  cadence: DataIntelScheduleCadence;
  periodKey: string;
  reportId: string;
  ranAt: string;
  status: 'completed' | 'failed';
  errorMessage: string | null;
}

export interface MetaPersistentConnectionSummary {
  connected: boolean;
  tokenValidityStatus: 'ACTIVE' | 'REFRESHED' | 'EXPIRING_SOON';
  tokenType: 'SYSTEM_USER_NON_EXPIRING' | 'LONG_LIVED_60D_AUTO_REFRESH';
  tokenSource:
    | 'secret_manager_env'
    | 'firestore_encrypted_vault'
    | 'hub_system_user_vault';
  nonExpiring: boolean;
  expiresAt: string | null;
  daysUntilExpiry: number | null;
  lastRefreshedAt: string;
  lastHealthCheckAt: string;
  metaAppId: string;
  metaBusinessId: string;
  facebookPageId: string;
  facebookPageName: string;
  instagramBusinessId: string;
  instagramHandle: string;
  verifiedScopes: string[];
  missingScopes: string[];
  autoReconnectEnabled: boolean;
  healthLogs: Array<{
    timestamp: string;
    status: 'ACTIVE' | 'REFRESHED' | 'EXPIRING_SOON';
    event: string;
  }>;
}

export interface UnifiedCustomerFeedbackItem {
  id: number;
  restaurantId: number;
  ownerUid: string;
  dedupeKey: string;
  sourceChannel:
    | 'google_business'
    | 'facebook_page'
    | 'instagram'
    | 'website_inquiry'
    | 'whatsapp_gateway';
  sourceDisplayName: string;
  feedbackKind:
    | 'review'
    | 'recommendation'
    | 'comment'
    | 'visitor_post'
    | 'mention'
    | 'post_order_rating'
    | 'whatsapp_feedback';
  externalId: string;
  authorName: string;
  comment: string;
  detectedLanguage: 'en' | 'ta' | 'bilingual';
  rating: number;
  sentiment: 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE' | 'URGENT_COMPLAINT';
  operationalTopicTags: string[];
  complaintFlag: boolean;
  unreplied: boolean;
  replyStatus:
    | 'unreplied'
    | 'draft_ready'
    | 'pending_owner_approval'
    | 'approved'
    | 'posted';
  requiresOwnerApproval: boolean;
  suggestedReplyTamil: string;
  suggestedReplyEnglish: string;
  combinedBilingualReplyDraft: string;
  approvedByEmail: string | null;
  approvedAt: string | null;
  postedAt: string | null;
  feedbackDate: string;
  analyzedByModel: string;
  createdAt: string;
  updatedAt: string;
}

export interface DataIntelligenceOverviewResponse {
  deterministic: DeterministicDataIntelligencePayload;
  metaPersistentConnection?: MetaPersistentConnectionSummary | null;
  unifiedFeedback?: {
    records: UnifiedCustomerFeedbackItem[];
    channelBreakdown: Record<string, number>;
    topicBreakdown: Array<{
      tag: string;
      totalCount: number;
      positiveCount: number;
      complaintCount: number;
    }>;
  } | null;
  latestReport: GeminiAnalysisEnvelope | null;
  recentReports: GeminiAnalysisEnvelope[];
  recentQuestions: GeminiAnalystAnswer[];
  recommendationOutcomes: RecommendationOutcomeRecord[];
  schedules: ScheduleRunLedgerEntry[];
  presetPrompts: Array<{
    id: string;
    label: string;
    question: string;
    sources: DataIntelSourceKey[];
  }>;
  modelConfig: {
    primaryModel: string;
    fallbackModel: string;
    apiKeyConfigured: boolean;
    cacheTtlMinutes: number;
  };
}

let inMemoryToken: string | null = null;
let activeOrganisationIdHeader: number | null = null;
let tokenRefresherFn: ((forceRefresh?: boolean) => Promise<string | null>) | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export async function getFreshAuthToken(): Promise<string | null> {
  if (tokenRefresherFn) {
    try {
      const fresh = await tokenRefresherFn(false);
      if (fresh) {
        inMemoryToken = fresh;
        return fresh;
      }
    } catch {
      // fall back to inMemoryToken
    }
  }
  return inMemoryToken;
}

export function setTokenRefresher(
  fn: ((forceRefresh?: boolean) => Promise<string | null>) | null
) {
  tokenRefresherFn = fn;
}

export function setActiveOrganisationHeader(orgId: number | null) {
  activeOrganisationIdHeader = orgId;
}

export class ApiRequestError extends Error {
  status: number;
  code?: string;
  data?: any;

  constructor(message: string, status: number, code?: string, data?: any) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  if (tokenRefresherFn) {
    try {
      const fresh = await tokenRefresherFn(false);
      if (fresh) {
        inMemoryToken = fresh;
      }
    } catch {
      // Fall back to existing inMemoryToken if refresh fails transiently
    }
  }

  if (!inMemoryToken) {
    throw new ApiRequestError('Authentication session required. Please sign in again.', 401, 'AUTH_REQUIRED');
  }

  const executeFetch = async (bearer: string) => {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${bearer}`,
    };
    if (activeOrganisationIdHeader !== null) {
      headers['X-Organisation-Id'] = String(activeOrganisationIdHeader);
    }

    return fetch(path, {
      credentials: options.credentials ?? 'include',
      cache: options.cache ?? 'no-store',
      ...options,
      headers: {
        ...headers,
        ...(options.headers || {}),
      },
    });
  };

  const isProxyAuthRedirect = (response: Response): boolean =>
    Boolean(response.redirected && /\/__cookie_check\.html|\/_aistudio/i.test(response.url || ''));

  const parseResponseBody = async (
    response: Response
  ): Promise<{ data: any; nonJson: boolean; proxyWarmupIntercept: boolean }> => {
    if (response.status === 204) return { data: {}, nonJson: false, proxyWarmupIntercept: false };
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const text = await response.text().catch(() => '');
    const proxyWarmupIntercept = /<title>\s*Starting Server\.\.\.\s*<\/title>/i.test(text);
    if (!text.trim()) {
      return { data: {}, nonJson: contentType.includes('text/html'), proxyWarmupIntercept: false };
    }
    if (contentType.includes('text/html') || /^\s*<!doctype\s+html|^\s*<html/i.test(text)) {
      return { data: {}, nonJson: true, proxyWarmupIntercept };
    }
    try {
      return { data: JSON.parse(text), nonJson: false, proxyWarmupIntercept: false };
    } catch {
      return { data: {}, nonJson: true, proxyWarmupIntercept };
    }
  };

  let res = await executeFetch(inMemoryToken);
  let parsed = await parseResponseBody(res);
  let data: any = parsed.data;

  // Retry read-only requests briefly when the preview/Cloud Run backend returns a transient warm-up HTML page
  const method = String(options.method || 'GET').toUpperCase();
  if (
    (method === 'GET' || method === 'HEAD') &&
    res.ok &&
    parsed.nonJson &&
    !isProxyAuthRedirect(res)
  ) {
    for (const delayMs of [900, 1800]) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      res = await executeFetch(inMemoryToken);
      parsed = await parseResponseBody(res);
      data = parsed.data;
      if (!res.ok || !parsed.nonJson || isProxyAuthRedirect(res)) {
        break;
      }
    }
  }

  // Automatically force-refresh the Firebase ID token once on session 401 expiry
  const isUpstreamMetaError = data?.code === 'META_CLOUD_API_AUTH_ERROR';
  if (res.status === 401 && !isUpstreamMetaError && tokenRefresherFn) {
    try {
      const forcedToken = await tokenRefresherFn(true);
      if (forcedToken) {
        inMemoryToken = forcedToken;
        res = await executeFetch(forcedToken);
        parsed = await parseResponseBody(res);
        data = parsed.data;
      }
    } catch {
      // Preserve original response error handling below
    }
  }

  if (!res.ok) {
    const errorCode = typeof data?.code === 'string' ? data.code : undefined;
    const rawMsg =
      (typeof data?.error === 'string' && data.error.trim()) ||
      (typeof data?.message === 'string' && data.message.trim()) ||
      '';
    const message =
      res.status === 401 && (!rawMsg || /^authentication error$/i.test(rawMsg))
        ? 'Your sign-in session expired. Please refresh the page or sign in again.'
        : rawMsg || `Request failed (${res.status})`;
    throw new ApiRequestError(message, res.status, errorCode, data);
  }

  if (parsed.nonJson) {
    if (isProxyAuthRedirect(res)) {
      throw new ApiRequestError(
        'Preview session cookie expired or was blocked by the browser. Reload the page (or open in a new tab) to reconnect.',
        503,
        'PROXY_SESSION_EXPIRED'
      );
    }
    if (parsed.proxyWarmupIntercept) {
      throw new ApiRequestError(
        'Backend session verification is temporarily unavailable (HTTP 503). Verify server-side Firebase Admin IAM permissions for this project and retry.',
        503,
        'PREVIEW_BACKEND_503'
      );
    }
    throw new ApiRequestError(
      'The backend service returned a temporary non-JSON response. Please refresh or reload the page in a moment.',
      503,
      'NON_JSON_RESPONSE'
    );
  }
  return data as T;
}

export async function apiDownloadFile(
  path: string,
  fallbackFilename: string
): Promise<{ filename: string; sha256: string | null }> {
  if (tokenRefresherFn) {
    try {
      const fresh = await tokenRefresherFn(false);
      if (fresh) {
        inMemoryToken = fresh;
      }
    } catch {
      // Fall back to existing inMemoryToken
    }
  }

  if (!inMemoryToken) {
    throw new ApiRequestError('Authentication session required. Please sign in again.', 401, 'AUTH_REQUIRED');
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${inMemoryToken}`,
  };
  if (activeOrganisationIdHeader !== null) {
    headers['X-Organisation-Id'] = String(activeOrganisationIdHeader);
  }

  const res = await fetch(path, { method: 'GET', headers });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new ApiRequestError(
      (errBody as any)?.error || `Export failed with HTTP ${res.status}`,
      res.status,
      (errBody as any)?.code
    );
  }

  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/i);
  const filename = (match?.[1] || fallbackFilename).replace(/[^a-zA-Z0-9._-]/g, '_');
  const sha256 = res.headers.get('x-audit-sha256');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
  return { filename, sha256 };
}

// ============================================================================
// Social Post Intelligence, Sentiment Analysis & Growth Engine Contracts
// ============================================================================

export type SocialPlatformId = 'facebook' | 'instagram' | 'google_business';
export type SocialPostTypeLabel = 'Image' | 'Reel' | 'Video' | 'Carousel' | 'Google Update';
export type SocialSentimentCategory = 'Positive' | 'Negative' | 'Neutral' | 'Mixed';
export type SocialDetectedLanguage = 'en' | 'ta' | 'tanglish' | 'mixed';
export type SocialReplyTone = 'Friendly' | 'Professional' | 'Warm and personal';

export const SOCIAL_CAMPAIGN_TYPES = [
  'Signature product promotion',
  'Seasonal/festival campaign',
  'Slow-day traffic booster',
  'New item launch',
  'Repeat customer campaign',
  'Combo offer campaign',
  'Review generation campaign',
  'Local awareness campaign',
] as const;

export type SocialCampaignTypeLabel = (typeof SOCIAL_CAMPAIGN_TYPES)[number];

export interface SocialAccountStatusItem {
  platform: SocialPlatformId;
  accountName: string;
  username: string | null;
  externalAccountId: string | null;
  connectionStatus: 'connected' | 'expired' | 'disconnected';
  hasActiveOAuthToken: boolean;
  reconnectWarning: string | null;
  tokenExpiresAt: string | null;
  lastSyncedAt: string | null;
  lastSyncedIst: string | null;
  lastError: string | null;
}

export interface SocialGbpProfilePerformance {
  calls: number | null;
  websiteClicks: number | null;
  directionRequests: number | null;
  searchImpressions: number | null;
  mapsImpressions: number | null;
  totalProfileViews: number | null;
}

export interface SocialPostMetricsItem {
  id: number;
  restaurantId: number;
  socialPostId: number;
  platform: SocialPlatformId;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  reach: number | null;
  impressions: number | null;
  views: number | null;
  saves: number | null;
  engagement: number | null;
  engagementRate: number | null;
  profileVisits: number | null;
  linkClicks: number | null;
  ctaClicks: number | null;
  organicReach: number | null;
  paidReach: number | null;
  organicImpressions: number | null;
  paidImpressions: number | null;
  unsupportedMetrics: string[];
  missingPermissions: string[];
  gbpProfilePerformance?: SocialGbpProfilePerformance | null;
  snapshotAt: string;
}

export interface SocialPostSummaryItem {
  id: number;
  restaurantId: number;
  platform: SocialPlatformId;
  externalPostId: string;
  accountName: string;
  postType: SocialPostTypeLabel;
  caption: string;
  mediaUrl: string | null;
  thumbnailUrl: string | null;
  permalinkUrl: string | null;
  publishingStatus: string;
  publishedAt: string;
  publishedAtIst: string | null;
  lastSyncedAt: string;
  lastSyncedAtIst: string | null;
  campaignId: number | null;
  menuTags: string[];
  contentType?: SocialPostContentTag | null;
  contentTags?: SocialPostContentTag[];
  contentTagSource?: 'gemini_ai' | 'manual' | null;
  contentTagConfidence?: number | null;
  latestMetrics: SocialPostMetricsItem | null;
  previousMetrics: SocialPostMetricsItem | null;
  commentCountStored: number;
  sentimentSummary: {
    analyzed: number;
    positive: number;
    negative: number;
  };
  engagementAlert?: SocialEngagementAlertItem | null;
}

export type SocialPostContentTag =
  | 'Promo'
  | 'Behind-the-scenes'
  | 'Community'
  | 'Menu Showcase'
  | 'Seasonal & Festival'
  | 'Customer Proof'
  | 'Announcement';

export interface SocialPostReplySuggestionItem {
  label: string;
  tone: 'Friendly' | 'Warm and personal' | 'Professional';
  replyText: string;
  whyItWorks: string;
  callToAction: string;
}

export interface SocialPostReplySuggestionsResponse {
  postId: number;
  commentId: number | null;
  restaurantName: string;
  detectedLanguage: 'en' | 'ta' | 'tanglish' | 'mixed';
  engagementGoal: string;
  escalationWarning: string | null;
  suggestions: SocialPostReplySuggestionItem[];
  execution: {
    model: string;
    fallbackUsed: boolean;
    durationMs: number;
  };
}

export interface SocialPostTagClassificationResponse {
  classifiedCount: number;
  skippedCachedCount: number;
  tags: Array<{
    postId: number;
    contentType: SocialPostContentTag;
    contentTags: SocialPostContentTag[];
    confidence: number;
    rationale: string;
  }>;
  execution: {
    model: string;
    fallbackUsed: boolean;
    durationMs: number;
  } | null;
}

export interface SocialEngagementAlertItem {
  id: string;
  postId: number;
  externalPostId: string;
  platform: SocialPlatformId;
  accountName: string;
  postType: SocialPostTypeLabel;
  contentType: SocialPostContentTag | null;
  contentTags: SocialPostContentTag[];
  captionExcerpt: string;
  publishedAt: string;
  publishedAtIst: string | null;
  alertType: 'high' | 'low';
  severity: 'critical' | 'warning';
  engagementRate: number;
  baselineAvgEngagementRate: number;
  deltaPp: number;
  deltaPctVsAvg: number | null;
  zScore: number | null;
  reach: number | null;
  engagement: number | null;
  headline: string;
  recommendedAction: string;
}

export interface SocialEngagementAlertsSummary {
  windowDays: number;
  thresholdPct: number;
  baselineAvgEngagementRate: number | null;
  baselineStdDev: number | null;
  sampleSize: number;
  highCount: number;
  lowCount: number;
  totalAlerts: number;
  availableContentTypes: SocialPostContentTag[];
  alerts: SocialEngagementAlertItem[];
}

export interface SocialSyncLogItem {
  id: number;
  platform: SocialPlatformId | 'all';
  status: 'success' | 'partial' | 'token_expired' | 'rate_limited' | 'error';
  postsFetched: number;
  postsUpserted: number;
  commentsFetched: number;
  reviewsFetched: number;
  metricsSnapshotsSaved: number;
  rateLimited: boolean;
  tokenExpired: boolean;
  errorMessage: string | null;
  durationMs: number;
  createdAt: string;
  createdAtIst: string | null;
}

export interface SocialOverviewResponse {
  timezone: string;
  accounts: SocialAccountStatusItem[];
  gbpProfilePerformance: SocialGbpProfilePerformance | null;
  summary: {
    totalPosts: number;
    facebookPosts: number;
    instagramPosts: number;
    googlePosts: number;
    totalCommentsAndReviews: number;
    unrepliedCount: number;
    totalReach: number | null;
    totalImpressions: number | null;
    totalEngagement: number | null;
    avgEngagementRatePct: number | null;
    totalSaves: number | null;
  };
  engagementAlerts?: SocialEngagementAlertsSummary;
  posts: SocialPostSummaryItem[];
  syncLogs: SocialSyncLogItem[];
}

export interface SocialPostKpiSparklinePoint {
  snapshotAt: string;
  labelIst: string | null;
  value: number | null;
}

export interface SocialPostKpiCard {
  key: string;
  label: string;
  description: string;
  value: number | null;
  previousValue: number | null;
  deltaAbs?: number | null;
  deltaPct: number | null;
  comparisonDirection?: 'up' | 'down' | 'flat' | 'none';
  comparisonLabel?: string | null;
  previousSnapshotAt?: string | null;
  previousSnapshotIst?: string | null;
  supported: boolean;
  unit: 'count' | 'pct';
  windowDays?: number;
  sparkline7d?: SocialPostKpiSparklinePoint[];
  sparkline30d?: SocialPostKpiSparklinePoint[];
}

export interface SocialSentimentAnalysisItem {
  id: number;
  targetType: 'comment' | 'review';
  targetId: number;
  platform: SocialPlatformId;
  sentiment: SocialSentimentCategory;
  sentimentScore: number;
  detectedLanguage: SocialDetectedLanguage;
  sarcasmDetected: boolean;
  intents: string[];
  mentionedProducts: string[];
  requestedMenuItems: string[];
  complaintCategory: string | null;
  escalationRequired: boolean;
  summary: string;
  provider: string;
  model: string;
  analyzedAt: string;
}

export interface SocialAiReplyDraftItem {
  id: number;
  targetType: 'comment' | 'review';
  targetId: number;
  platform: SocialPlatformId;
  version: number;
  customerLanguage: SocialDetectedLanguage;
  selectedTone: SocialReplyTone;
  friendlyDraft: string;
  professionalDraft: string;
  warmPersonalDraft: string;
  activeDraftText: string;
  escalationWarning: string | null;
  status: 'unreplied' | 'draft' | 'previewed' | 'approved' | 'published' | 'rejected' | 'publish_failed';
  approvedVersion: number | null;
  approvedByEmail: string | null;
  approvedAt: string | null;
  provider: string;
  model: string;
  updatedAt: string;
}

export interface SocialCommentInboxItem {
  id: number;
  socialPostId: number | null;
  platform: SocialPlatformId;
  externalCommentId: string;
  authorName: string;
  message: string;
  detectedLanguage: SocialDetectedLanguage;
  commentedAt: string;
  commentedAtIst: string | null;
  replyStatus: 'unreplied' | 'draft' | 'previewed' | 'approved' | 'published' | 'rejected' | 'publish_failed';
  publishedReplyText: string | null;
  publishedReplyExternalId: string | null;
  repliedAt: string | null;
  rating?: number | null;
  targetType: 'comment' | 'review';
  postCaptionExcerpt?: string | null;
  postCampaignId?: number | null;
  sentiment: SocialSentimentAnalysisItem | null;
  replyDraft: SocialAiReplyDraftItem | null;
}

export interface SocialPostDetailResponse {
  post: SocialPostSummaryItem;
  platformApiSource?: string;
  engagementAlert?: SocialEngagementAlertItem | null;
  comparisonMeta?: {
    hasPreviousPeriod: boolean;
    latestSnapshotAt: string | null;
    latestSnapshotIst: string | null;
    previousSnapshotAt: string | null;
    previousSnapshotIst: string | null;
    totalSnapshots: number;
    windowSnapshots30d: number;
  };
  kpiCards: SocialPostKpiCard[];
  engagementBreakdown?: Array<{
    key: string;
    label: string;
    value: number | null;
    sharePct: number | null;
    supported: boolean;
  }>;
  organicVsPaid: {
    available: boolean;
    organicReach: number | null;
    paidReach: number | null;
    organicImpressions: number | null;
    paidImpressions: number | null;
  };
  gbpProfilePerformance: SocialGbpProfilePerformance | null;
  missingPermissions: string[];
  trendSeries: Array<{
    snapshotAt: string;
    labelIst: string | null;
    reach: number | null;
    impressions: number | null;
    engagement: number | null;
    engagementRate?: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
    saves: number | null;
    profileVisits?: number | null;
    linkClicks?: number | null;
  }>;
  comments: SocialCommentInboxItem[];
}

export interface SocialSentimentDashboardResponse {
  summary: {
    totalAnalyzed: number;
    totalCommentsAndReviews: number;
    unanalyzedCount: number;
    escalationsCount: number;
    sarcasmDetectedCount: number;
    counts: Record<SocialSentimentCategory, number>;
    percentages: {
      positivePct: number | null;
      negativePct: number | null;
      neutralPct: number | null;
      mixedPct: number | null;
    };
    topComplaints: Array<{ category: string; count: number }>;
    mostAppreciatedProducts: Array<{ product: string; positiveCount: number; totalMentions: number }>;
    requestedMenuItems: Array<{ item: string; count: number }>;
  };
  charts: {
    byPlatform: Array<{ platform: string; Positive: number; Negative: number; Neutral: number; Mixed: number }>;
    byDate: Array<{ date: string; Positive: number; Negative: number; Neutral: number; Mixed: number }>;
    bySentiment: Array<{ category: SocialSentimentCategory; count: number; pct: number | null }>;
    byProduct: Array<{ product: string; positiveCount: number; totalMentions: number }>;
  };
  items: SocialCommentInboxItem[];
}

export interface SocialGrowthInsightItem {
  id: number;
  insightType: string;
  title: string;
  supportingData: Record<string, unknown>;
  measuredFacts: string[];
  aiPredictions: string[];
  reason: string;
  expectedOutcome: string;
  priority: 'P1' | 'P2' | 'P3';
  recommendedAction: string;
  relatedCampaignSuggestion: {
    campaignType: SocialCampaignTypeLabel;
    title: string;
    objective: string;
    platform: string;
    contentFormat: string;
    productOrService: string;
  };
  confidence: 'high' | 'medium' | 'low';
  status: 'open' | 'converted_to_campaign' | 'dismissed';
  createdAt: string;
  createdAtIst?: string | null;
}

export interface SocialReplyPublicationLogItem {
  id: number;
  draftId: number | null;
  targetType: 'comment' | 'review';
  targetId: number;
  platform: SocialPlatformId;
  action: 'approved' | 'edited' | 'published' | 'verified' | 'publish_failed' | 'duplicate_blocked';
  publishedText: string;
  externalReplyId: string | null;
  httpStatus: number | null;
  verified: boolean;
  retryCount: number;
  errorMessage: string | null;
  actorEmail: string | null;
  createdAt: string;
}

export interface SocialCampaignInsightDraft {
  id: number;
  restaurantId: number;
  campaignId: number | null;
  contentItemId: number | null;
  sourceInsightId: number | null;
  campaignType: SocialCampaignTypeLabel;
  title: string;
  objective: string;
  targetAudience: string;
  productOrService: string;
  platform: string;
  durationDays: number;
  contentFormat: string;
  tamilFirstCaption: string;
  englishCaption: string;
  imageBrief: string;
  cta: string;
  recommendedSchedule: {
    bestDays: string[];
    bestTimeIst: string;
    postingCadence: string;
    scheduledStartDate?: string | null;
  };
  kpiTargets: {
    targetReach: number | null;
    targetEngagementRatePct: number | null;
    targetComments: number | null;
    targetPositiveSentimentPct: number | null;
  };
  budgetSuggestion: string;
  approvalStatus: 'draft' | 'scheduled' | 'approved' | 'published' | 'completed';
  createdAt: string;
  updatedAt: string;
}

export interface SocialCampaignPerformanceItem {
  id: number;
  campaignId: number | null;
  campaignInsightId: number | null;
  linkedSocialPostIds: number[];
  actualMetrics: {
    postsCount: number;
    totalReach: number | null;
    totalImpressions: number | null;
    totalEngagement: number | null;
    avgEngagementRatePct: number | null;
    totalComments: number;
    totalShares: number | null;
    totalSaves: number | null;
  };
  targetMetrics: SocialCampaignInsightDraft['kpiTargets'];
  kpiComparison: {
    reachAchievementPct: number | null;
    engagementRateDeltaPts: number | null;
    commentsAchievementPct: number | null;
    sentimentAchievementPts: number | null;
    overallStatus: 'exceeded' | 'on_track' | 'underperformed' | 'insufficient_data';
  };
  commentSentimentSummary: {
    totalComments: number;
    positivePct: number | null;
    negativePct: number | null;
    neutralPct: number | null;
    mixedPct: number | null;
    topThemes: string[];
  };
  winningContentNotes: string[];
  underperformingNotes: string[];
  learningSummary: string;
  fedBackToGrowth: boolean;
  evaluatedAt: string;
}

export interface SocialGrowthIntelligenceResponse {
  analytics: {
    postsCount: number;
    commentsCount: number;
    analyzedCount: number;
    bestPosts: Array<{
      id: number;
      platform: SocialPlatformId;
      postType: SocialPostTypeLabel;
      caption: string;
      publishedAtIst: string | null;
      reach: number | null;
      engagement: number | null;
      engagementRate: number | null;
    }>;
    lowestPosts: Array<{
      id: number;
      platform: SocialPlatformId;
      postType: SocialPostTypeLabel;
      caption: string;
      publishedAtIst: string | null;
      reach: number | null;
      engagement: number | null;
      engagementRate: number | null;
    }>;
    timing: {
      bestDays: Array<{ day: string; postsCount: number; avgEngagement: number; avgReach: number | null }>;
      bestHours: Array<{ hour: number; labelIst: string; postsCount: number; avgEngagement: number }>;
    };
    formatPerformance: Array<{ format: string; postsCount: number; avgEngagement: number; avgEngagementRatePct: number | null }>;
    sentimentSummary: SocialSentimentDashboardResponse['summary'];
  };
  insights: SocialGrowthInsightItem[];
  campaignPerformanceLearnings: SocialCampaignPerformanceItem[];
  publicationLogs: SocialReplyPublicationLogItem[];
}

export interface SocialCampaignPlannerResponse {
  campaignSuggestions: SocialGrowthInsightItem[];
  campaignDrafts: SocialCampaignInsightDraft[];
  campaignPerformance: SocialCampaignPerformanceItem[];
  availablePosts: Array<{
    id: number;
    platform: SocialPlatformId;
    postType: SocialPostTypeLabel;
    caption: string;
    publishedAtIst: string | null;
    campaignId: number | null;
  }>;
}

export type FinancialWindowKey = '7d' | '30d' | '90d' | 'ytd';
export type DaypartName = 'Breakfast' | 'Lunch' | 'Snacks' | 'Dinner';

export interface FinancialWaterfallStep {
  id: 'gross_revenue' | 'gst_statutory' | 'ingredients_cogs' | 'kitchen_floor_staff' | 'aggregator_fees';
  label: string;
  sublabel: string;
  amount: number | null;
  pctOfGross: number | null;
  isDeduction: boolean;
  verified: boolean;
  missingReason?: string;
}

export interface DaypartHourlyBucket {
  slot: string;
  hour: number;
  daypart: DaypartName;
  orders: number;
  revenue: number;
  isPeak: boolean;
}

export interface BomIngredientCostDetail {
  ingredientName: string;
  quantityPerPortion: number;
  unit: string;
  prepLossPct: number;
  fifoUnitCost: number | null;
  lineCost: number | null;
  stockStatus: 'verified' | 'missing_lot';
}

export interface FinancialMenuEngineeringRow {
  itemId: string | number;
  itemName: string;
  tamilName?: string;
  recipeCode: string;
  category: string;
  initials: string;
  classification: 'Star' | 'Plowhorse' | 'Puzzle' | 'Dog' | 'Unknown';
  unitsSold: number | null;
  sellingPrice: number | null;
  ingredientCost: number | null;
  foodCostPct: number | null;
  grossRevenue: number | null;
  marginContribution: number | null;
  costSource: 'FIFO_RECIPE_BOM' | 'EXPLICIT_ITEM_COST' | 'UNKNOWN';
  bomSummary: string;
  bomIngredients: BomIngredientCostDetail[];
  strategicAdvice: string;
}

export interface FinancialLedgerRow {
  periodDate: string;
  grossSales: number;
  netSales: number;
  taxAmount: number;
  discountAmount: number;
  orderCount: number;
  avgOrderValue: number;
  dineInOrders: number | null;
  deliveryOrders: number | null;
  takeawayOrders: number | null;
  sourceProvider: string;
  syncedAt: string;
}

export interface PosFinancialSummaryResponse {
  restaurantId: number;
  restaurantName: string;
  currency: 'INR';
  window: FinancialWindowKey;
  windowLabel: string;
  dateRange: { startDate: string; endDate: string; days: number };
  fiscalPeriodLabel: string;
  generatedAt: string;
  posStatus: {
    connected: boolean;
    statusLabel: 'Revenue Pulse' | 'POS Disconnected';
    lastSyncAt: string | null;
    provider: string | null;
    reconciliationPct: number | null;
    mode: 'read_only_get';
  };
  channelAttribution: {
    dineInPct: number | null;
    deliveryPct: number | null;
    takeawayPct: number | null;
    dineInOrders: number | null;
    deliveryOrders: number | null;
    takeawayOrders: number | null;
    totalOrders: number;
    verified: boolean;
  };
  kpis: {
    totalGrossSales: {
      value: number | null;
      netSales: number | null;
      taxAmount: number | null;
      deltaPct: number | null;
      priorGrossSales: number | null;
      verified: boolean;
    };
    foodBeverageCost: {
      pct: number | null;
      totalCogs: number | null;
      targetPct: number;
      variancePct: number | null;
      verified: boolean;
      missingReason: string | null;
    };
    avgTicketSize: {
      value: number | null;
      deltaPct: number | null;
      priorAov: number | null;
      orderCount: number;
      verified: boolean;
    };
    storeContributionMargin: {
      pct: number | null;
      netProfitAmount: number | null;
      ebitdaPct: number | null;
      verified: boolean;
      missingReason: string | null;
    };
  };
  daypartAnalytics: {
    buckets: DaypartHourlyBucket[];
    hasHourlyData: boolean;
    busiestWindow: { label: string; revenue: number; orders: number } | null;
    topCategoryRevenue: { category: string; revenue: number; sharePct: number } | null;
    kotSla: { avgPrepMinutes: number | null; label: string | null; verified: boolean };
  };
  marginWaterfall: {
    windowTag: string;
    steps: FinancialWaterfallStep[];
    ebitda: {
      amount: number | null;
      marginPct: number | null;
      verified: boolean;
      missingSources: string[];
    };
  };
  menuEngineering: {
    starCount: number;
    categories: string[];
    topVelocityShare: {
      count: number;
      sharePct: number | null;
      verified: boolean;
    };
    rows: FinancialMenuEngineeringRow[];
  };
  ledgerRows: FinancialLedgerRow[];
  lastFiscalClose: {
    id: number;
    periodLabel: string;
    window: string;
    closedAt: string;
    closedByUid: string;
    grossSales: number | null;
  } | null;
  dataSourcesStatus: {
    posSalesCount: number;
    productStatsCount: number;
    recipesBomCount: number;
    purchaseLotsCount: number;
    operatingExpensesCount: number;
  };
}

export interface CostOptimizationPlanResponse {
  generatedAt: string;
  window: FinancialWindowKey;
  windowLabel: string;
  provider: string;
  model: string;
  plan: {
    executiveSummary: string;
    dataCompletenessNote: string;
    priorityActions: Array<{
      title: string;
      category: 'COGS & Recipes' | 'Pricing & Menu Mix' | 'Channel & Aggregator' | 'Labour & OpEx' | 'Data Hygiene';
      priority: 'P1' | 'P2' | 'P3';
      estimatedImpact: string;
      groundedEvidence: string;
      actionSteps: string[];
    }>;
  };
}

export interface FiscalPeriodCloseResponse {
  closed: boolean;
  closeRecordId: number;
  fiscalPeriodLabel: string;
  window: FinancialWindowKey;
  closedAt: string;
  closedByRole: string;
  snapshot: {
    grossSales: number | null;
    netSales: number | null;
    foodCostPct: number | null;
    ebitdaAmount: number | null;
    orderCount: number;
  };
}

export interface PosRecipeBomAnalysisResponse {
  restaurantId: number;
  window: FinancialWindowKey;
  windowLabel: string;
  fetchedAt: string;
  item: FinancialMenuEngineeringRow & {
    unitMargin: number | null;
    targetFoodCostPct: number;
  };
}



