import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// Identity & Tenancy
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(), // Firebase Auth UID
  email: text('email').notNull(),
  name: text('name').notNull().default('Restaurant Owner'),
  role: text('role').notNull().default('owner'), // 'owner' | 'manager' | 'operator'
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const organisations = pgTable('organisations', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  ownerUid: text('owner_uid').notNull().unique(),
  ownerEmail: text('owner_email').notNull().default(''),
  plan: text('plan').notNull().default('growth_pro'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const organisationMembers = pgTable('organisation_members', {
  id: serial('id').primaryKey(),
  organisationId: integer('organisation_id')
    .references(() => organisations.id, { onDelete: 'cascade' })
    .notNull(),
  userUid: text('user_uid').notNull(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  role: text('role').notNull().default('operator'), // 'owner' | 'manager' | 'operator'
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Restaurant & Brand Profile
export const restaurants = pgTable(
  'restaurants',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull().default(''),
    name: text('name').notNull(),
    cuisineCategories: jsonb('cuisine_categories').$type<string[]>().notNull().default([]),
    services: jsonb('services').$type<string[]>().notNull().default([]),
    brandDescription: text('brand_description').notNull().default(''),
    brandVoice: text('brand_voice').notNull().default('Warm, authentic South Indian hospitality'),
    targetCustomers: text('target_customers').notNull().default('Families, local food enthusiasts, corporate diners'),
    serviceArea: text('service_area').notNull().default(''),
    languages: jsonb('languages').$type<string[]>().notNull().default(['English', 'Tamil']),
    brandColors: jsonb('brand_colors')
      .$type<{ primary: string; secondary: string; accent: string }>()
      .notNull()
      .default({ primary: '#1E293B', secondary: '#F8FAFC', accent: '#1D4ED8' }),
    website: text('website').notNull().default(''),
    logoUrl: text('logo_url').notNull().default(''),
    coverImageUrl: text('cover_image_url').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('restaurants_org_owner_idx').on(table.organisationId, table.ownerUid)]
);

export const restaurantLocations = pgTable('restaurant_locations', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  ownerUid: text('owner_uid').notNull().default(''),
  name: text('name').notNull(),
  address: text('address').notNull(),
  city: text('city').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull().default(''),
  openingHours: jsonb('opening_hours').$type<Record<string, string>>().notNull().default({}),
  isPrimary: boolean('is_primary').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const menuItems = pgTable(
  'menu_items',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull().default(''),
    name: text('name').notNull(),
    tamilName: text('tamil_name').notNull().default(''),
    category: text('category').notNull(),
    price: text('price').notNull(),
    description: text('description').notNull().default(''),
    isSignature: boolean('is_signature').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('menu_items_restaurant_idx').on(table.restaurantId)]
);

// Platform Integrations (zero raw tokens exposed to UI)
export const integrations = pgTable(
  'integrations',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull().default(''),
    provider: text('provider').notNull(), // 'google_business' | 'instagram' | 'facebook' | 'whatsapp' | 'pos'
    accountIdentity: text('account_identity').notNull().default(''),
    status: text('status').notNull().default('disconnected'), // 'connected' | 'disconnected' | 'expired' | 'error'
    readOnlyMode: boolean('read_only_mode').notNull().default(true),
    autoSyncEnabled: boolean('auto_sync_enabled').notNull().default(false),
    permissions: jsonb('permissions').$type<string[]>().notNull().default([]),
    lastSyncAt: timestamp('last_sync_at'),
    lastTransmissionAt: timestamp('last_transmission_at'),
    tokenExpiresAt: timestamp('token_expires_at'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('integrations_rest_provider_uidx').on(table.restaurantId, table.provider)]
);

// Backend-only encrypted OAuth credentials (never returned to client or /workspace)
export const encryptedCredentials = pgTable(
  'encrypted_credentials',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull().default(''),
    provider: text('provider').notNull(),
    encryptedPayload: text('encrypted_payload').notNull(),
    iv: text('iv').notNull(),
    authTag: text('auth_tag').notNull(),
    tokenScope: text('token_scope').notNull().default(''),
    expiresAt: timestamp('expires_at').notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('encrypted_creds_rest_provider_uidx').on(table.restaurantId, table.provider)]
);

// Google Business Intelligence
export const googleProfiles = pgTable('google_profiles', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  ownerUid: text('owner_uid').notNull().default(''),
  isVerifiedSource: boolean('is_verified_source').notNull().default(false),
  placeName: text('place_name').notNull().default(''),
  completenessScore: integer('completeness_score'),
  auditChecks: jsonb('audit_checks')
    .$type<
      Array<{
        key: string;
        label: string;
        status: 'pass' | 'warning' | 'fail' | 'unavailable';
        detail: string;
      }>
    >()
    .notNull()
    .default([]),
  performanceMetrics: jsonb('performance_metrics')
    .$type<{
      profileViews?: number | null;
      directionRequests?: number | null;
      callClicks?: number | null;
      websiteClicks?: number | null;
    }>()
    .notNull()
    .default({}),
  lastAuditAt: timestamp('last_audit_at'),
});

// Google Business Profile Synchronization & Rate-Limit Tracking
export const gbpSyncStates = pgTable(
  'gbp_sync_states',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull().default(''),
    businessProfileId: text('business_profile_id').notNull(),
    accountId: text('account_id').notNull().default(''),
    lastSyncStartedAt: timestamp('last_sync_started_at'),
    lastSuccessfulSyncAt: timestamp('last_successful_sync_at'),
    nextSyncAt: timestamp('next_sync_at'),
    syncStatus: text('sync_status').notNull().default('pending'),
    retryCount: integer('retry_count').notNull().default(0),
    lastError: text('last_error'),
    requestLock: boolean('request_lock').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('gbp_sync_states_rest_profile_uidx').on(table.restaurantId, table.businessProfileId),
  ]
);

// Local SEO Keywords
export const keywords = pgTable('keywords', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  ownerUid: text('owner_uid').notNull().default(''),
  term: text('term').notNull(),
  tamilTerm: text('tamil_term').notNull().default(''),
  groupName: text('group_name').notNull().default('Cuisine & Dish'),
  intent: text('intent').notNull().default('local_discovery'),
  language: text('language').notNull().default('en'),
  opportunityScore: integer('opportunity_score').notNull().default(70),
  competitorRank: text('competitor_rank').notNull().default('Unranked'),
  recommendation: text('recommendation').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Reviews & Sentiment Intelligence
export const reviews = pgTable('reviews', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  ownerUid: text('owner_uid').notNull().default(''),
  authorName: text('author_name').notNull(),
  rating: integer('rating').notNull(),
  source: text('source').notNull().default('Google Business'),
  comment: text('comment').notNull(),
  reviewDate: text('review_date').notNull(),
  sentiment: text('sentiment').notNull().default('positive'),
  topics: jsonb('topics').$type<string[]>().notNull().default([]),
  complaintFlag: boolean('complaint_flag').notNull().default(false),
  replyDraft: text('reply_draft').notNull().default(''),
  replyStatus: text('reply_status').notNull().default('none'),
  approvedByUid: text('approved_by_uid'),
  approvedAt: timestamp('approved_at'),
  publishedAt: timestamp('published_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Competitor Intelligence
export const competitors = pgTable('competitors', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  ownerUid: text('owner_uid').notNull().default(''),
  name: text('name').notNull(),
  location: text('location').notNull(),
  category: text('category').notNull(),
  rating: text('rating').notNull().default('Unavailable'),
  reviewCount: integer('review_count'),
  sentimentSummary: text('sentiment_summary').notNull().default('Pending analysis'),
  verifiedFields: jsonb('verified_fields')
    .$type<{ priceTier?: string; primaryCuisine?: string; deliveryEnabled?: boolean }>()
    .notNull()
    .default({}),
  aiInferredNotes: text('ai_inferred_notes').notNull().default(''),
  lastSnapshotAt: timestamp('last_snapshot_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Campaigns & Content Studio
export const campaigns = pgTable('campaigns', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  ownerUid: text('owner_uid').notNull().default(''),
  title: text('title').notNull(),
  objective: text('objective').notNull(),
  menuItem: text('menu_item').notNull().default(''),
  offerDetails: text('offer_details').notNull().default(''),
  targetAudience: text('target_audience').notNull().default('Local families & foodies'),
  language: text('language').notNull().default('bilingual'),
  tone: text('tone').notNull().default('Warm & Inviting'),
  platform: text('platform').notNull().default('Instagram'),
  campaignDate: text('campaign_date').notNull(),
  status: text('status').notNull().default('planned'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const contentItems = pgTable('content_items', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  campaignId: integer('campaign_id').references(() => campaigns.id, {
    onDelete: 'set null',
  }),
  ownerUid: text('owner_uid').notNull().default(''),
  title: text('title').notNull(),
  platform: text('platform').notNull().default('Instagram'),
  language: text('language').notNull().default('bilingual'),
  caption: text('caption').notNull().default(''),
  hashtags: jsonb('hashtags').$type<string[]>().notNull().default([]),
  cta: text('cta').notNull().default(''),
  imageConcept: text('image_concept').notNull().default(''),
  imagePrompt: text('image_prompt').notNull().default(''),
  videoBrief: jsonb('video_brief')
    .$type<{
      script?: string;
      voiceoverLanguage?: string;
      scenes?: Array<{ sceneNumber: number; visual: string; overlayText: string; durationSec: number }>;
    }>()
    .notNull()
    .default({}),
  selectedAssetId: integer('selected_asset_id'),
  version: integer('version').notNull().default(1),
  approvalStatus: text('approval_status').notNull().default('draft'),
  approvedVersion: integer('approved_version'),
  approvedByUid: text('approved_by_uid'),
  approvedByEmail: text('approved_by_email'),
  approvedAt: timestamp('approved_at'),
  rejectionReason: text('rejection_reason'),
  destinationAccount: text('destination_account').notNull().default(''),
  publishIdempotencyKey: text('publish_idempotency_key'),
  publishedPostUrl: text('published_post_url'),
  publishResult: text('publish_result'),
  publishedAt: timestamp('published_at'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const assets = pgTable('assets', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  campaignId: integer('campaign_id').references(() => campaigns.id, {
    onDelete: 'set null',
  }),
  contentItemId: integer('content_item_id').references(() => contentItems.id, {
    onDelete: 'set null',
  }),
  ownerUid: text('owner_uid').notNull().default(''),
  type: text('type').notNull().default('image'),
  promptUsed: text('prompt_used').notNull(),
  provider: text('provider').notNull().default('gemini-3.1-flash-lite-image'),
  dataUrl: text('data_url').notNull(),
  acceptanceStatus: text('acceptance_status').notNull().default('pending'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Approval Engine Audit Trail
export const approvalEvents = pgTable('approval_events', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  contentItemId: integer('content_item_id')
    .references(() => contentItems.id, { onDelete: 'cascade' })
    .notNull(),
  contentVersion: integer('content_version').notNull(),
  action: text('action').notNull(),
  actorUid: text('actor_uid').notNull(),
  actorEmail: text('actor_email').notNull(),
  details: text('details').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// AI Orchestration & Growth Intelligence
export const aiRuns = pgTable('ai_runs', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  ownerUid: text('owner_uid').notNull().default(''),
  agentName: text('agent_name').notNull(),
  provider: text('provider').notNull().default('google-genai'),
  model: text('model').notNull(),
  promptVersion: text('prompt_version').notNull().default('v1.0'),
  inputSummary: text('input_summary').notNull(),
  outputSummary: text('output_summary').notNull().default(''),
  tokensUsed: integer('tokens_used').notNull().default(0),
  durationMs: integer('duration_ms').notNull().default(0),
  status: text('status').notNull().default('success'),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const growthRecommendations = pgTable('growth_recommendations', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  ownerUid: text('owner_uid').notNull().default(''),
  priority: text('priority').notNull().default('P2'),
  weaknessFlag: boolean('weakness_flag').notNull().default(false),
  category: text('category').notNull(),
  opportunity: text('opportunity').notNull(),
  evidence: text('evidence').notNull(),
  expectedBenefit: text('expected_benefit').notNull(),
  confidence: text('confidence').notNull().default('high'),
  recommendedAction: text('recommended_action').notNull(),
  requiredOwnerAction: text('required_owner_action').notNull(),
  status: text('status').notNull().default('open'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Launch Planner
export const launchPlans = pgTable('launch_plans', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  ownerUid: text('owner_uid').notNull(),
  openingDate: text('opening_date').notNull(),
  softLaunchDate: text('soft_launch_date').notNull(),
  grandOpeningDate: text('grand_opening_date').notNull(),
  totalBudget: numeric('total_budget', { precision: 12, scale: 2 }).notNull().default('0'),
  targetDailyCovers: integer('target_daily_covers').notNull().default(0),
  targetLaunchRevenue: numeric('target_launch_revenue', { precision: 12, scale: 2 }).notNull().default('0'),
  postLaunchActualRevenue: numeric('post_launch_actual_revenue', { precision: 12, scale: 2 }),
  postLaunchActualCovers: integer('post_launch_actual_covers'),
  postLaunchAvgRating: numeric('post_launch_avg_rating', { precision: 3, scale: 2 }),
  postLaunchNotes: text('post_launch_notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const launchTasks = pgTable(
  'launch_tasks',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull(),
    title: text('title').notNull(),
    phase: text('phase').notNull(),
    category: text('category').notNull(),
    ownerName: text('owner_name').notNull(),
    priority: text('priority').notNull().default('medium'),
    status: text('status').notNull().default('todo'),
    dueDate: text('due_date').notNull(),
    reminderAt: text('reminder_at'),
    isDailyTask: boolean('is_daily_task').notNull().default(false),
    notes: text('notes').notNull().default(''),
    sourceModule: text('source_module').notNull().default('launch_planner'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('launch_tasks_rest_phase_status_idx').on(table.restaurantId, table.phase, table.status)]
);

export const launchActivities = pgTable(
  'launch_activities',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull(),
    title: text('title').notNull(),
    channel: text('channel').notNull(),
    activityDate: text('activity_date').notNull(),
    phase: text('phase').notNull(),
    status: text('status').notNull().default('scheduled'),
    estimatedCost: numeric('estimated_cost', { precision: 12, scale: 2 }).notNull().default('0'),
    actualCost: numeric('actual_cost', { precision: 12, scale: 2 }).notNull().default('0'),
    notes: text('notes').notNull().default(''),
    requiresOwnerApproval: boolean('requires_owner_approval').notNull().default(true),
    ownerApprovedAt: timestamp('owner_approved_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('launch_activities_rest_date_idx').on(table.restaurantId, table.activityDate)]
);

export const launchBudgetItems = pgTable('launch_budget_items', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  ownerUid: text('owner_uid').notNull(),
  category: text('category').notNull(),
  itemName: text('item_name').notNull(),
  plannedAmount: numeric('planned_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  actualAmount: numeric('actual_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  vendor: text('vendor').notNull().default(''),
  paymentStatus: text('payment_status').notNull().default('planned'),
  dueDate: text('due_date').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Growth Goals
export const growthGoals = pgTable(
  'growth_goals',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull(),
    metricType: text('metric_type').notNull(),
    title: text('title').notNull(),
    horizon: text('horizon').notNull(),
    periodLabel: text('period_label').notNull(),
    baselineValue: numeric('baseline_value', { precision: 12, scale: 2 }).notNull().default('0'),
    targetValue: numeric('target_value', { precision: 12, scale: 2 }).notNull().default('0'),
    currentValue: numeric('current_value', { precision: 12, scale: 2 }).notNull().default('0'),
    unit: text('unit').notNull(),
    deadline: text('deadline').notNull(),
    status: text('status').notNull().default('on_track'),
    correctiveAction: text('corrective_action').notNull().default(''),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('growth_goals_rest_horizon_idx').on(table.restaurantId, table.horizon)]
);

// Growth Consultant & Owner External Action Approval
export const consultantThreads = pgTable('consultant_threads', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  ownerUid: text('owner_uid').notNull(),
  title: text('title').notNull(),
  language: text('language').notNull().default('bilingual'),
  focusArea: text('focus_area').notNull().default('general'),
  messageCount: integer('message_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const consultantMessages = pgTable(
  'consultant_messages',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    threadId: integer('thread_id')
      .references(() => consultantThreads.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull(),
    role: text('role').notNull(),
    language: text('language').notNull().default('bilingual'),
    content: text('content').notNull(),
    suggestedTasks: jsonb('suggested_tasks').$type<unknown[]>().notNull().default([]),
    proposedExternalActions: jsonb('proposed_external_actions').$type<unknown[]>().notNull().default([]),
    providerUsed: text('provider_used').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('consultant_messages_thread_created_idx').on(table.threadId, table.createdAt)]
);

export const externalActionApprovals = pgTable(
  'external_action_approvals',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull(),
    actionType: text('action_type').notNull(),
    targetSystem: text('target_system').notNull(),
    summary: text('summary').notNull(),
    payloadPreview: text('payload_preview').notNull(),
    status: text('status').notNull().default('pending_owner_approval'),
    requestedByModule: text('requested_by_module').notNull(),
    approvedByEmail: text('approved_by_email'),
    decidedAt: timestamp('decided_at'),
    executionNote: text('execution_note'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('external_action_approvals_rest_status_idx').on(table.restaurantId, table.status)]
);

// Read-Only POS Data Contracts & Intelligence Engine Records
export const posSalesSummaries = pgTable(
  'pos_sales_summaries',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull(),
    periodDate: text('period_date').notNull(),
    periodType: text('period_type').notNull().default('daily'),
    branchName: text('branch_name'),
    grossSales: numeric('gross_sales', { precision: 12, scale: 2 }).notNull().default('0'),
    netSales: numeric('net_sales', { precision: 12, scale: 2 }).notNull().default('0'),
    taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    refundAmount: numeric('refund_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    orderCount: integer('order_count').notNull().default(0),
    avgOrderValue: numeric('avg_order_value', { precision: 12, scale: 2 }).notNull().default('0'),
    dineInOrders: integer('dine_in_orders'),
    takeawayOrders: integer('takeaway_orders'),
    uniqueCustomers: integer('unique_customers'),
    repeatCustomers: integer('repeat_customers'),
    peakHour: text('peak_hour'),
    hourlyOrders: jsonb('hourly_orders').$type<Record<string, number>>().notNull().default({}),
    dedupeKey: text('dedupe_key').notNull(),
    sourceProvider: text('source_provider').notNull().default('paanagam_pos'),
    syncedAt: timestamp('synced_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('pos_sales_rest_dedupe_uidx').on(table.restaurantId, table.dedupeKey),
    index('pos_sales_rest_date_idx').on(table.restaurantId, table.periodDate),
  ]
);

export const posProductStats = pgTable(
  'pos_product_stats',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull(),
    externalId: text('external_id').notNull(),
    itemName: text('item_name').notNull(),
    category: text('category').notNull(),
    branchName: text('branch_name'),
    unitsSold: integer('units_sold').notNull().default(0),
    revenue: numeric('revenue', { precision: 12, scale: 2 }).notNull().default('0'),
    avgUnitPrice: numeric('avg_unit_price', { precision: 12, scale: 2 }).notNull().default('0'),
    periodDate: text('period_date').notNull(),
    dedupeKey: text('dedupe_key').notNull(),
    syncedAt: timestamp('synced_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('pos_product_rest_dedupe_uidx').on(table.restaurantId, table.dedupeKey)]
);

export const posSyncLogs = pgTable(
  'pos_sync_logs',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull(),
    provider: text('provider').notNull(),
    mode: text('mode').notNull(),
    status: text('status').notNull(),
    httpStatus: integer('http_status'),
    latencyMs: integer('latency_ms').notNull().default(0),
    recordsFetched: integer('records_fetched').notNull().default(0),
    recordsImported: integer('records_imported').notNull().default(0),
    duplicatesSkipped: integer('duplicates_skipped').notNull().default(0),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('pos_sync_logs_rest_created_idx').on(table.restaurantId, table.createdAt)]
);

export const posPaymentSummaries = pgTable(
  'pos_payment_summaries',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull(),
    periodDate: text('period_date').notNull(),
    branchName: text('branch_name'),
    cashCollected: numeric('cash_collected', { precision: 12, scale: 2 }).notNull().default('0'),
    upiCollected: numeric('upi_collected', { precision: 12, scale: 2 }).notNull().default('0'),
    cardCollected: numeric('card_collected', { precision: 12, scale: 2 }).notNull().default('0'),
    otherCollected: numeric('other_collected', { precision: 12, scale: 2 }),
    refundsCash: numeric('refunds_cash', { precision: 12, scale: 2 }).notNull().default('0'),
    refundsUpi: numeric('refunds_upi', { precision: 12, scale: 2 }).notNull().default('0'),
    refundsCard: numeric('refunds_card', { precision: 12, scale: 2 }),
    cashDrawerExpected: numeric('cash_drawer_expected', { precision: 12, scale: 2 }),
    cashDrawerActual: numeric('cash_drawer_actual', { precision: 12, scale: 2 }),
    upiSettlementExpected: numeric('upi_settlement_expected', { precision: 12, scale: 2 }),
    upiSettlementActual: numeric('upi_settlement_actual', { precision: 12, scale: 2 }),
    dedupeKey: text('dedupe_key').notNull(),
    syncedAt: timestamp('synced_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('pos_payment_rest_dedupe_uidx').on(table.restaurantId, table.dedupeKey),
    index('pos_payment_rest_date_idx').on(table.restaurantId, table.periodDate),
  ]
);

export const posRecipesBom = pgTable(
  'pos_recipes_bom',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull(),
    externalRecipeId: text('external_recipe_id').notNull(),
    menuItemId: integer('menu_item_id'),
    itemName: text('item_name').notNull(),
    isSubRecipe: boolean('is_sub_recipe').notNull().default(false),
    yieldPct: numeric('yield_pct', { precision: 6, scale: 2 }).notNull().default('100'),
    portionYieldCount: integer('portion_yield_count'),
    ingredients: jsonb('ingredients').$type<unknown[]>().notNull().default([]),
    dedupeKey: text('dedupe_key').notNull(),
    syncedAt: timestamp('synced_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('pos_recipes_rest_dedupe_uidx').on(table.restaurantId, table.dedupeKey)]
);

export const posPurchaseLots = pgTable(
  'pos_purchase_lots',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull(),
    lotId: text('lot_id').notNull(),
    ingredientId: text('ingredient_id').notNull(),
    ingredientName: text('ingredient_name').notNull(),
    branchName: text('branch_name'),
    purchasedAt: text('purchased_at').notNull(),
    quantityPurchased: numeric('quantity_purchased', { precision: 12, scale: 3 }).notNull().default('0'),
    remainingQty: numeric('remaining_qty', { precision: 12, scale: 3 }).notNull().default('0'),
    unit: text('unit').notNull(),
    unitCost: numeric('unit_cost', { precision: 12, scale: 4 }).notNull().default('0'),
    totalCost: numeric('total_cost', { precision: 12, scale: 2 }).notNull().default('0'),
    supplierName: text('supplier_name'),
    expiryDate: text('expiry_date'),
    dedupeKey: text('dedupe_key').notNull(),
    syncedAt: timestamp('synced_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('pos_lots_rest_dedupe_uidx').on(table.restaurantId, table.dedupeKey),
    index('pos_lots_rest_ing_date_idx').on(table.restaurantId, table.ingredientId, table.purchasedAt),
  ]
);

export const posStockMovements = pgTable(
  'pos_stock_movements',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull(),
    movementDate: text('movement_date').notNull(),
    branchName: text('branch_name'),
    movementType: text('movement_type').notNull(),
    ingredientId: text('ingredient_id').notNull(),
    ingredientName: text('ingredient_name').notNull(),
    quantity: numeric('quantity', { precision: 12, scale: 3 }).notNull().default('0'),
    unit: text('unit').notNull(),
    fromLocation: text('from_location'),
    toLocation: text('to_location'),
    expiryDate: text('expiry_date'),
    reason: text('reason'),
    dedupeKey: text('dedupe_key').notNull(),
    syncedAt: timestamp('synced_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('pos_movements_rest_dedupe_uidx').on(table.restaurantId, table.dedupeKey),
    index('pos_movements_rest_date_type_idx').on(
      table.restaurantId,
      table.movementDate,
      table.movementType
    ),
  ]
);

export const posOperatingExpenses = pgTable(
  'pos_operating_expenses',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull(),
    expenseDate: text('expense_date').notNull(),
    branchName: text('branch_name'),
    category: text('category').notNull(),
    recurrence: text('recurrence').notNull().default('daily'),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull().default('0'),
    description: text('description').notNull(),
    vendor: text('vendor'),
    dedupeKey: text('dedupe_key').notNull(),
    syncedAt: timestamp('synced_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('pos_opex_rest_dedupe_uidx').on(table.restaurantId, table.dedupeKey),
    index('pos_opex_rest_date_cat_idx').on(table.restaurantId, table.expenseDate, table.category),
  ]
);

export const intelligenceReports = pgTable(
  'intelligence_reports',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull(),
    language: text('language').notNull().default('bilingual'),
    providerName: text('provider_name').notNull(),
    modelName: text('model_name').notNull(),
    reportingPeriod: text('reporting_period').notNull(),
    dataHealthStatus: text('data_health_status').notNull(),
    dataHealthScore: integer('data_health_score').notNull(),
    confidence: text('confidence').notNull(),
    hallucinationGuardPassed: boolean('hallucination_guard_passed').notNull().default(true),
    hallucinationGuardNotes: jsonb('hallucination_guard_notes').$type<string[]>().notNull().default([]),
    agentOutputs: jsonb('agent_outputs').$type<unknown[]>().notNull().default([]),
    problems: jsonb('problems').$type<unknown[]>().notNull().default([]),
    opportunities: jsonb('opportunities').$type<unknown[]>().notNull().default([]),
    structuredReport: jsonb('structured_report').$type<Record<string, unknown>>().notNull().default({}),
    markdownReport: text('markdown_report').notNull(),
    generatedAt: timestamp('generated_at').defaultNow().notNull(),
  },
  (table) => [index('intelligence_reports_rest_gen_idx').on(table.restaurantId, table.generatedAt)]
);

// Notifications & Audit Logs
export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  type: text('type').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  isRead: boolean('is_read').notNull().default(false),
  targetModule: text('target_module').notNull().default('dashboard'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id').references(() => organisations.id, {
      onDelete: 'set null',
    }),
    tenantOrgRef: text('tenant_org_ref').notNull().default(''),
    restaurantId: integer('restaurant_id'),
    tenantRestaurantRef: text('tenant_restaurant_ref').notNull().default(''),
    ownerUid: text('owner_uid').notNull().default(''),
    actorUid: text('actor_uid').notNull(),
    actorType: text('actor_type').notNull().default('user'), // 'user' | 'agent' | 'system'
    actorEmail: text('actor_email'),
    category: text('category').notNull().default('general'), // 'content_approval' | 'ai_generation' | 'publishing_attempt' | 'governance' | 'general'
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    targetLabel: text('target_label'),
    outcome: text('outcome').notNull().default('success'), // 'success' | 'failure' | 'denied' | 'blocked' | 'queued' | 'pending'
    outcomeReason: text('outcome_reason'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('audit_logs_org_created_idx').on(table.organisationId, table.createdAt),
    index('audit_logs_owner_category_created_idx').on(table.ownerUid, table.category, table.createdAt),
    index('audit_logs_tenant_created_idx').on(table.tenantOrgRef, table.createdAt),
  ]
);

// =============================================================================
// SOCIAL POST INTELLIGENCE, SENTIMENT ANALYSIS & GROWTH ENGINE TABLES
// =============================================================================

export const socialAccounts = pgTable(
  'social_accounts',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    integrationId: integer('integration_id').references(() => integrations.id, {
      onDelete: 'set null',
    }),
    ownerUid: text('owner_uid').notNull().default(''),
    platform: text('platform').notNull(), // 'facebook' | 'instagram' | 'google_business'
    externalAccountId: text('external_account_id').notNull(),
    accountName: text('account_name').notNull(),
    username: text('username'),
    connectionStatus: text('connection_status').notNull().default('connected'), // 'connected' | 'expired' | 'disconnected' | 'error'
    tokenExpiresAt: timestamp('token_expires_at', { withTimezone: true }),
    permissions: jsonb('permissions').$type<string[]>().notNull().default([]),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    lastError: text('last_error'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('social_accounts_rest_plat_ext_uidx').on(
      table.restaurantId,
      table.platform,
      table.externalAccountId
    ),
    index('social_accounts_rest_plat_idx').on(table.restaurantId, table.platform),
  ]
);

export const socialPosts = pgTable(
  'social_posts',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    socialAccountId: integer('social_account_id').references(() => socialAccounts.id, {
      onDelete: 'set null',
    }),
    campaignId: integer('campaign_id').references(() => campaigns.id, {
      onDelete: 'set null',
    }),
    contentItemId: integer('content_item_id').references(() => contentItems.id, {
      onDelete: 'set null',
    }),
    ownerUid: text('owner_uid').notNull().default(''),
    platform: text('platform').notNull(), // 'facebook' | 'instagram' | 'google_business'
    externalPostId: text('external_post_id').notNull(),
    accountName: text('account_name').notNull().default(''),
    postType: text('post_type').notNull().default('Image'), // 'Image' | 'Reel' | 'Video' | 'Carousel' | 'Google Update'
    caption: text('caption').notNull().default(''),
    mediaUrl: text('media_url'),
    thumbnailUrl: text('thumbnail_url'),
    permalinkUrl: text('permalink_url'),
    publishingStatus: text('publishing_status').notNull().default('published'),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull(),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }).defaultNow().notNull(),
    menuTags: jsonb('menu_tags').$type<string[]>().notNull().default([]),
    rawMetadata: jsonb('raw_metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('social_posts_rest_plat_ext_uidx').on(
      table.restaurantId,
      table.platform,
      table.externalPostId
    ),
    index('social_posts_rest_pub_idx').on(table.restaurantId, table.publishedAt),
    index('social_posts_rest_camp_idx').on(table.restaurantId, table.campaignId),
  ]
);

export const socialPostMetrics = pgTable(
  'social_post_metrics',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    socialPostId: integer('social_post_id')
      .references(() => socialPosts.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull().default(''),
    platform: text('platform').notNull(),
    likes: integer('likes'),
    comments: integer('comments'),
    shares: integer('shares'),
    reach: integer('reach'),
    impressions: integer('impressions'),
    views: integer('views'),
    saves: integer('saves'),
    engagement: integer('engagement'),
    engagementRate: numeric('engagement_rate', { precision: 8, scale: 3 }),
    profileVisits: integer('profile_visits'),
    linkClicks: integer('link_clicks'),
    ctaClicks: integer('cta_clicks'),
    organicReach: integer('organic_reach'),
    paidReach: integer('paid_reach'),
    organicImpressions: integer('organic_impressions'),
    paidImpressions: integer('paid_impressions'),
    unsupportedMetrics: jsonb('unsupported_metrics').$type<string[]>().notNull().default([]),
    missingPermissions: jsonb('missing_permissions').$type<string[]>().notNull().default([]),
    gbpProfilePerformance: jsonb('gbp_profile_performance')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    snapshotAt: timestamp('snapshot_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('social_post_metrics_post_snap_idx').on(table.socialPostId, table.snapshotAt),
    index('social_post_metrics_rest_snap_idx').on(table.restaurantId, table.snapshotAt),
  ]
);

export const socialComments = pgTable(
  'social_comments',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    socialPostId: integer('social_post_id').references(() => socialPosts.id, {
      onDelete: 'cascade',
    }),
    ownerUid: text('owner_uid').notNull().default(''),
    platform: text('platform').notNull(), // 'facebook' | 'instagram' | 'google_business'
    externalCommentId: text('external_comment_id').notNull(),
    parentCommentId: text('parent_comment_id'),
    authorName: text('author_name').notNull().default('Guest'),
    message: text('message').notNull(),
    contentHash: text('content_hash').notNull(),
    detectedLanguage: text('detected_language').notNull().default('en'), // 'en' | 'ta' | 'tanglish' | 'mixed'
    commentedAt: timestamp('commented_at', { withTimezone: true }).notNull(),
    replyStatus: text('reply_status').notNull().default('unreplied'), // 'unreplied' | 'draft_ready' | 'approved' | 'published' | 'publish_failed'
    publishedReplyText: text('published_reply_text'),
    publishedReplyExternalId: text('published_reply_external_id'),
    repliedAt: timestamp('replied_at', { withTimezone: true }),
    rawMetadata: jsonb('raw_metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('social_comments_rest_plat_ext_uidx').on(
      table.restaurantId,
      table.platform,
      table.externalCommentId
    ),
    index('social_comments_rest_post_idx').on(table.restaurantId, table.socialPostId),
  ]
);

export const socialReviews = pgTable(
  'social_reviews',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    reviewId: integer('review_id').references(() => reviews.id, {
      onDelete: 'set null',
    }),
    socialAccountId: integer('social_account_id').references(() => socialAccounts.id, {
      onDelete: 'set null',
    }),
    ownerUid: text('owner_uid').notNull().default(''),
    platform: text('platform').notNull().default('google_business'),
    externalReviewId: text('external_review_id').notNull(),
    authorName: text('author_name').notNull().default('Google Guest'),
    rating: integer('rating').notNull(),
    comment: text('comment').notNull(),
    contentHash: text('content_hash').notNull(),
    detectedLanguage: text('detected_language').notNull().default('en'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }).notNull(),
    replyStatus: text('reply_status').notNull().default('unreplied'),
    ownerReplyText: text('owner_reply_text'),
    ownerRepliedAt: timestamp('owner_replied_at', { withTimezone: true }),
    rawMetadata: jsonb('raw_metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('social_reviews_rest_plat_ext_uidx').on(
      table.restaurantId,
      table.platform,
      table.externalReviewId
    ),
    index('social_reviews_rest_rev_idx').on(table.restaurantId, table.reviewedAt),
  ]
);

export const sentimentAnalysis = pgTable(
  'sentiment_analysis',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    socialCommentId: integer('social_comment_id').references(() => socialComments.id, {
      onDelete: 'cascade',
    }),
    socialReviewId: integer('social_review_id').references(() => socialReviews.id, {
      onDelete: 'cascade',
    }),
    ownerUid: text('owner_uid').notNull().default(''),
    targetType: text('target_type').notNull(), // 'comment' | 'review'
    contentHash: text('content_hash').notNull(),
    sentiment: text('sentiment').notNull(), // 'Positive' | 'Negative' | 'Neutral' | 'Mixed'
    sentimentScore: integer('sentiment_score').notNull().default(0), // -100 to 100
    detectedLanguage: text('detected_language').notNull().default('en'), // 'en' | 'ta' | 'tanglish' | 'mixed'
    sarcasmDetected: boolean('sarcasm_detected').notNull().default(false),
    intents: jsonb('intents').$type<string[]>().notNull().default([]),
    mentionedProducts: jsonb('mentioned_products').$type<string[]>().notNull().default([]),
    requestedMenuItems: jsonb('requested_menu_items').$type<string[]>().notNull().default([]),
    complaintCategory: text('complaint_category'),
    escalationRequired: boolean('escalation_required').notNull().default(false),
    summary: text('summary').notNull().default(''),
    provider: text('provider').notNull().default('openrouter'),
    model: text('model').notNull().default(''),
    analyzedAt: timestamp('analyzed_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('sentiment_analysis_rest_hash_idx').on(table.restaurantId, table.contentHash),
    index('sentiment_analysis_comment_idx').on(table.socialCommentId),
    index('sentiment_analysis_review_idx').on(table.socialReviewId),
  ]
);

export const aiReplyDrafts = pgTable(
  'ai_reply_drafts',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    socialCommentId: integer('social_comment_id').references(() => socialComments.id, {
      onDelete: 'cascade',
    }),
    socialReviewId: integer('social_review_id').references(() => socialReviews.id, {
      onDelete: 'cascade',
    }),
    ownerUid: text('owner_uid').notNull().default(''),
    targetType: text('target_type').notNull(), // 'comment' | 'review'
    platform: text('platform').notNull(),
    version: integer('version').notNull().default(1),
    customerLanguage: text('customer_language').notNull().default('en'),
    selectedTone: text('selected_tone').notNull().default('Warm and personal'), // 'Friendly' | 'Professional' | 'Warm and personal'
    friendlyDraft: text('friendly_draft').notNull().default(''),
    professionalDraft: text('professional_draft').notNull().default(''),
    warmPersonalDraft: text('warm_personal_draft').notNull().default(''),
    activeDraftText: text('active_draft_text').notNull().default(''),
    escalationWarning: text('escalation_warning'),
    status: text('status').notNull().default('draft'), // 'draft' | 'previewed' | 'approved' | 'published' | 'rejected' | 'publish_failed'
    approvedVersion: integer('approved_version'),
    approvedByUid: text('approved_by_uid'),
    approvedByEmail: text('approved_by_email'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    provider: text('provider').notNull().default('openrouter'),
    model: text('model').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('ai_reply_drafts_rest_status_idx').on(table.restaurantId, table.status),
    index('ai_reply_drafts_comment_idx').on(table.socialCommentId),
    index('ai_reply_drafts_review_idx').on(table.socialReviewId),
  ]
);

export const replyPublicationLogs = pgTable(
  'reply_publication_logs',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    draftId: integer('draft_id').references(() => aiReplyDrafts.id, {
      onDelete: 'set null',
    }),
    socialCommentId: integer('social_comment_id').references(() => socialComments.id, {
      onDelete: 'set null',
    }),
    socialReviewId: integer('social_review_id').references(() => socialReviews.id, {
      onDelete: 'set null',
    }),
    ownerUid: text('owner_uid').notNull().default(''),
    platform: text('platform').notNull(),
    action: text('action').notNull(), // 'approved' | 'published' | 'verified' | 'publish_failed' | 'duplicate_blocked'
    publishedText: text('published_text').notNull().default(''),
    externalReplyId: text('external_reply_id'),
    httpStatus: integer('http_status'),
    verified: boolean('verified').notNull().default(false),
    retryCount: integer('retry_count').notNull().default(0),
    errorMessage: text('error_message'),
    actorUid: text('actor_uid').notNull().default(''),
    actorEmail: text('actor_email'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('reply_pub_logs_rest_created_idx').on(table.restaurantId, table.createdAt)]
);

export const growthInsights = pgTable(
  'growth_insights',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull().default(''),
    insightType: text('insight_type').notNull(), // 'best_post' | 'lowest_post' | 'best_timing' | 'format_winner' | 'food_category' | 'offer_response' | 'customer_objection' | 'competitor_opportunity' | 'campaign_learning'
    title: text('title').notNull(),
    supportingData: jsonb('supporting_data').$type<Record<string, unknown>>().notNull().default({}),
    measuredFacts: jsonb('measured_facts').$type<string[]>().notNull().default([]),
    aiPredictions: jsonb('ai_predictions').$type<string[]>().notNull().default([]),
    reason: text('reason').notNull(),
    expectedOutcome: text('expected_outcome').notNull(),
    priority: text('priority').notNull().default('P2'), // 'P1' | 'P2' | 'P3'
    recommendedAction: text('recommended_action').notNull(),
    relatedCampaignSuggestion: jsonb('related_campaign_suggestion')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    confidence: text('confidence').notNull().default('medium'),
    status: text('status').notNull().default('open'), // 'open' | 'converted_to_campaign' | 'dismissed'
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('growth_insights_rest_created_idx').on(table.restaurantId, table.createdAt)]
);

export const campaignInsights = pgTable(
  'campaign_insights',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    campaignId: integer('campaign_id').references(() => campaigns.id, {
      onDelete: 'set null',
    }),
    sourceInsightId: integer('source_insight_id').references(() => growthInsights.id, {
      onDelete: 'set null',
    }),
    ownerUid: text('owner_uid').notNull().default(''),
    campaignType: text('campaign_type').notNull().default('Signature product promotion'),
    title: text('title').notNull(),
    objective: text('objective').notNull(),
    targetAudience: text('target_audience').notNull().default(''),
    productOrService: text('product_or_service').notNull().default(''),
    platform: text('platform').notNull().default('Instagram'),
    durationDays: integer('duration_days').notNull().default(7),
    contentFormat: text('content_format').notNull().default('Reel'),
    tamilFirstCaption: text('tamil_first_caption').notNull().default(''),
    englishCaption: text('english_caption').notNull().default(''),
    imageBrief: text('image_brief').notNull().default(''),
    cta: text('cta').notNull().default(''),
    recommendedSchedule: jsonb('recommended_schedule')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    kpiTargets: jsonb('kpi_targets').$type<Record<string, unknown>>().notNull().default({}),
    budgetSuggestion: text('budget_suggestion').notNull().default('Organic-first'),
    approvalStatus: text('approval_status').notNull().default('draft'), // 'draft' | 'scheduled' | 'approved' | 'published' | 'completed'
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('campaign_insights_rest_created_idx').on(table.restaurantId, table.createdAt)]
);

export const campaignPerformance = pgTable(
  'campaign_performance',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    campaignId: integer('campaign_id').references(() => campaigns.id, {
      onDelete: 'set null',
    }),
    campaignInsightId: integer('campaign_insight_id').references(() => campaignInsights.id, {
      onDelete: 'set null',
    }),
    ownerUid: text('owner_uid').notNull().default(''),
    linkedSocialPostIds: jsonb('linked_social_post_ids').$type<number[]>().notNull().default([]),
    actualMetrics: jsonb('actual_metrics').$type<Record<string, unknown>>().notNull().default({}),
    targetMetrics: jsonb('target_metrics').$type<Record<string, unknown>>().notNull().default({}),
    kpiComparison: jsonb('kpi_comparison').$type<Record<string, unknown>>().notNull().default({}),
    commentSentimentSummary: jsonb('comment_sentiment_summary')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    winningContentNotes: jsonb('winning_content_notes').$type<string[]>().notNull().default([]),
    underperformingNotes: jsonb('underperforming_notes').$type<string[]>().notNull().default([]),
    learningSummary: text('learning_summary').notNull().default(''),
    fedBackToGrowth: boolean('fed_back_to_growth').notNull().default(false),
    evaluatedAt: timestamp('evaluated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('campaign_perf_rest_eval_idx').on(table.restaurantId, table.evaluatedAt)]
);

export const analyticsSyncLogs = pgTable(
  'analytics_sync_logs',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid').notNull().default(''),
    platform: text('platform').notNull(), // 'facebook' | 'instagram' | 'google_business' | 'all'
    status: text('status').notNull(), // 'success' | 'partial' | 'token_expired' | 'rate_limited' | 'error'
    postsFetched: integer('posts_fetched').notNull().default(0),
    postsUpserted: integer('posts_upserted').notNull().default(0),
    commentsFetched: integer('comments_fetched').notNull().default(0),
    reviewsFetched: integer('reviews_fetched').notNull().default(0),
    metricsSnapshotsSaved: integer('metrics_snapshots_saved').notNull().default(0),
    rateLimited: boolean('rate_limited').notNull().default(false),
    tokenExpired: boolean('token_expired').notNull().default(false),
    errorMessage: text('error_message'),
    durationMs: integer('duration_ms').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('analytics_sync_logs_rest_created_idx').on(table.restaurantId, table.createdAt)]
);

// Drizzle ORM Relations
export const usersRelations = relations(users, ({ many }) => ({
  organisations: many(organisations),
}));

export const organisationsRelations = relations(organisations, ({ many }) => ({
  members: many(organisationMembers),
  restaurants: many(restaurants),
  auditLogs: many(auditLogs),
}));

export const restaurantsRelations = relations(restaurants, ({ one, many }) => ({
  organisation: one(organisations, {
    fields: [restaurants.organisationId],
    references: [organisations.id],
  }),
  locations: many(restaurantLocations),
  menuItems: many(menuItems),
  integrations: many(integrations),
  launchPlan: one(launchPlans, {
    fields: [restaurants.id],
    references: [launchPlans.restaurantId],
  }),
  launchTasks: many(launchTasks),
  launchActivities: many(launchActivities),
  launchBudgetItems: many(launchBudgetItems),
  growthGoals: many(growthGoals),
  posSalesSummaries: many(posSalesSummaries),
  posProductStats: many(posProductStats),
  posPaymentSummaries: many(posPaymentSummaries),
  posRecipesBom: many(posRecipesBom),
  posPurchaseLots: many(posPurchaseLots),
  posStockMovements: many(posStockMovements),
  posOperatingExpenses: many(posOperatingExpenses),
  intelligenceReports: many(intelligenceReports),
  posSyncLogs: many(posSyncLogs),
  consultantThreads: many(consultantThreads),
  consultantMessages: many(consultantMessages),
  externalActionApprovals: many(externalActionApprovals),
  socialAccounts: many(socialAccounts),
  socialPosts: many(socialPosts),
  socialPostMetrics: many(socialPostMetrics),
  socialComments: many(socialComments),
  socialReviews: many(socialReviews),
  sentimentAnalysis: many(sentimentAnalysis),
  aiReplyDrafts: many(aiReplyDrafts),
  replyPublicationLogs: many(replyPublicationLogs),
  growthInsights: many(growthInsights),
  campaignInsights: many(campaignInsights),
  campaignPerformance: many(campaignPerformance),
  analyticsSyncLogs: many(analyticsSyncLogs),
}));

export const consultantThreadsRelations = relations(consultantThreads, ({ one, many }) => ({
  restaurant: one(restaurants, {
    fields: [consultantThreads.restaurantId],
    references: [restaurants.id],
  }),
  messages: many(consultantMessages),
}));

export const consultantMessagesRelations = relations(consultantMessages, ({ one }) => ({
  thread: one(consultantThreads, {
    fields: [consultantMessages.threadId],
    references: [consultantThreads.id],
  }),
  restaurant: one(restaurants, {
    fields: [consultantMessages.restaurantId],
    references: [restaurants.id],
  }),
}));

