-- LocalBoost Platform — Initial Multi-Tenant PostgreSQL Migration
-- Enforces strict organisation-level & restaurant-level tenant isolation via
-- composite foreign keys and PostgreSQL Row-Level Security (RLS).

-- =============================================================================
-- ENUMS
-- =============================================================================

CREATE TYPE "WorkspaceRole" AS ENUM ('OWNER', 'MANAGER', 'OPERATOR', 'VIEWER');
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'INVITED', 'SUSPENDED');
CREATE TYPE "IntegrationProvider" AS ENUM ('GOOGLE_BUSINESS', 'INSTAGRAM', 'FACEBOOK', 'WHATSAPP', 'POS', 'WEBSITE', 'MAKE');
CREATE TYPE "IntegrationStatus" AS ENUM ('CONNECTED', 'DISCONNECTED', 'EXPIRED', 'ERROR');
CREATE TYPE "ApprovalStatus" AS ENUM ('DRAFT', 'READY_FOR_REVIEW', 'PENDING', 'APPROVED', 'REJECTED', 'PUBLISHING', 'PUBLISHED');
CREATE TYPE "CampaignStatus" AS ENUM ('PLANNED', 'ACTIVE', 'PAUSED', 'COMPLETED', 'ARCHIVED');

-- =============================================================================
-- IDENTITY, SESSIONS & ORGANISATIONS
-- =============================================================================

CREATE TABLE "users" (
    "id" SERIAL NOT NULL,
    "uid" VARCHAR(128) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "password_hash" VARCHAR(512),
    "name" VARCHAR(160) NOT NULL DEFAULT 'Restaurant Owner',
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "organisations" (
    "id" SERIAL NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "owner_user_id" INTEGER,
    "owner_uid" VARCHAR(128) NOT NULL,
    "owner_email" VARCHAR(254) NOT NULL,
    "plan" VARCHAR(40) NOT NULL DEFAULT 'growth_pro',
    "status" VARCHAR(32) NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organisations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "auth_sessions" (
    "id" VARCHAR(64) NOT NULL,
    "user_id" INTEGER NOT NULL,
    "organisation_id" INTEGER,
    "family_id" VARCHAR(64) NOT NULL,
    "refresh_token_hash" VARCHAR(128) NOT NULL,
    "user_agent" VARCHAR(400),
    "ip_address" VARCHAR(64),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "replaced_by_session_id" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "organisation_members" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "user_uid" VARCHAR(128) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "display_name" VARCHAR(160) NOT NULL,
    "role" "WorkspaceRole" NOT NULL DEFAULT 'OPERATOR',
    "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "assigned_outlet_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "invited_by_user_id" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organisation_members_pkey" PRIMARY KEY ("id")
);

-- =============================================================================
-- RESTAURANT PROFILES
-- =============================================================================

CREATE TABLE "restaurants" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "cuisine_categories" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "services" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "brand_description" TEXT NOT NULL DEFAULT '',
    "brand_voice" VARCHAR(240) NOT NULL DEFAULT 'Warm, authentic hospitality',
    "target_customers" VARCHAR(240) NOT NULL DEFAULT '',
    "service_area" VARCHAR(200) NOT NULL DEFAULT '',
    "languages" TEXT[] NOT NULL DEFAULT ARRAY['English', 'Tamil']::TEXT[],
    "brand_colors" JSONB NOT NULL DEFAULT '{"primary":"#1E293B","secondary":"#F8FAFC","accent":"#1D4ED8"}',
    "website" VARCHAR(300) NOT NULL DEFAULT '',
    "logo_url" VARCHAR(500) NOT NULL DEFAULT '',
    "cover_image_url" VARCHAR(500) NOT NULL DEFAULT '',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "restaurants_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "restaurant_locations" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "address" VARCHAR(400) NOT NULL,
    "city" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(40) NOT NULL,
    "email" VARCHAR(254) NOT NULL DEFAULT '',
    "opening_hours" JSONB NOT NULL DEFAULT '{}',
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "restaurant_locations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "menu_items" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "sku" VARCHAR(80) NOT NULL DEFAULT '',
    "name" VARCHAR(160) NOT NULL,
    "tamil_name" VARCHAR(160) NOT NULL DEFAULT '',
    "category" VARCHAR(100) NOT NULL,
    "price" VARCHAR(40) NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "is_signature" BOOLEAN NOT NULL DEFAULT false,
    "is_available" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "menu_items_pkey" PRIMARY KEY ("id")
);

-- =============================================================================
-- INTEGRATIONS & ENCRYPTED CREDENTIALS
-- =============================================================================

CREATE TABLE "integrations" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "provider" "IntegrationProvider" NOT NULL,
    "account_identity" VARCHAR(240) NOT NULL DEFAULT '',
    "status" "IntegrationStatus" NOT NULL DEFAULT 'DISCONNECTED',
    "read_only_mode" BOOLEAN NOT NULL DEFAULT true,
    "auto_sync_enabled" BOOLEAN NOT NULL DEFAULT false,
    "permissions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "last_sync_at" TIMESTAMPTZ(6),
    "last_transmission_at" TIMESTAMPTZ(6),
    "token_expires_at" TIMESTAMPTZ(6),
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "integrations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "encrypted_credentials" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "provider" "IntegrationProvider" NOT NULL,
    "encrypted_payload" TEXT NOT NULL,
    "iv" VARCHAR(64) NOT NULL,
    "auth_tag" VARCHAR(64) NOT NULL,
    "key_version" INTEGER NOT NULL DEFAULT 1,
    "token_scope" VARCHAR(240) NOT NULL DEFAULT '',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "encrypted_credentials_pkey" PRIMARY KEY ("id")
);

-- =============================================================================
-- CAMPAIGNS, CONTENT STUDIO & APPROVAL ENGINE
-- =============================================================================

CREATE TABLE "campaigns" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "title" VARCHAR(240) NOT NULL,
    "objective" VARCHAR(240) NOT NULL,
    "menu_item" VARCHAR(160) NOT NULL DEFAULT '',
    "offer_details" TEXT NOT NULL DEFAULT '',
    "target_audience" VARCHAR(240) NOT NULL DEFAULT 'Local families & foodies',
    "language" VARCHAR(24) NOT NULL DEFAULT 'bilingual',
    "tone" VARCHAR(80) NOT NULL DEFAULT 'Warm & Inviting',
    "platform" VARCHAR(40) NOT NULL DEFAULT 'Instagram',
    "campaign_date" VARCHAR(40) NOT NULL,
    "status" "CampaignStatus" NOT NULL DEFAULT 'PLANNED',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "content_items" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "campaign_id" INTEGER,
    "owner_uid" VARCHAR(128) NOT NULL,
    "title" VARCHAR(240) NOT NULL,
    "platform" VARCHAR(40) NOT NULL DEFAULT 'Instagram',
    "language" VARCHAR(24) NOT NULL DEFAULT 'bilingual',
    "caption" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL DEFAULT '',
    "hashtags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "cta" VARCHAR(240) NOT NULL DEFAULT '',
    "media_url" VARCHAR(500),
    "image_concept" TEXT NOT NULL DEFAULT '',
    "image_prompt" TEXT NOT NULL DEFAULT '',
    "video_brief" JSONB NOT NULL DEFAULT '{}',
    "selected_asset_id" INTEGER,
    "version" INTEGER NOT NULL DEFAULT 1,
    "approval_status" "ApprovalStatus" NOT NULL DEFAULT 'DRAFT',
    "approval_invalidated" BOOLEAN NOT NULL DEFAULT false,
    "approved_version" INTEGER,
    "approved_by_user_id" INTEGER,
    "approved_by_uid" VARCHAR(128),
    "approved_by_email" VARCHAR(254),
    "approved_at" TIMESTAMPTZ(6),
    "rejection_reason" TEXT,
    "destination_account" VARCHAR(200) NOT NULL DEFAULT '',
    "publish_idempotency_key" VARCHAR(128),
    "published_post_url" VARCHAR(500),
    "publish_result" TEXT,
    "published_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "assets" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "campaign_id" INTEGER,
    "content_item_id" INTEGER,
    "owner_uid" VARCHAR(128) NOT NULL,
    "type" VARCHAR(32) NOT NULL DEFAULT 'image',
    "prompt_used" TEXT NOT NULL,
    "provider" VARCHAR(80) NOT NULL DEFAULT 'gemini',
    "data_url" TEXT NOT NULL,
    "acceptance_status" VARCHAR(32) NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "approval_requests" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "content_item_id" INTEGER,
    "entity_type" VARCHAR(80) NOT NULL DEFAULT 'content_item',
    "entity_id" VARCHAR(128) NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'DRAFT',
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "approved_version" INTEGER,
    "approval_invalidated" BOOLEAN NOT NULL DEFAULT false,
    "material_snapshot_hash" VARCHAR(128) NOT NULL DEFAULT '',
    "submitted_by_user_id" INTEGER,
    "submitted_by_uid" VARCHAR(128),
    "decided_by_user_id" INTEGER,
    "decided_by_uid" VARCHAR(128),
    "decided_by_email" VARCHAR(254),
    "decided_at" TIMESTAMPTZ(6),
    "rejection_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "approval_events" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "approval_request_id" INTEGER,
    "content_item_id" INTEGER,
    "content_version" INTEGER NOT NULL DEFAULT 1,
    "from_status" "ApprovalStatus",
    "to_status" "ApprovalStatus" NOT NULL,
    "action" VARCHAR(80) NOT NULL,
    "actor_user_id" INTEGER,
    "actor_uid" VARCHAR(128) NOT NULL,
    "actor_email" VARCHAR(254) NOT NULL DEFAULT '',
    "actor_role" "WorkspaceRole",
    "reason" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "external_action_approvals" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "action_type" VARCHAR(100) NOT NULL,
    "target_system" VARCHAR(100) NOT NULL,
    "summary" VARCHAR(500) NOT NULL,
    "payload_preview" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "requested_by_module" VARCHAR(80) NOT NULL,
    "approved_by_email" VARCHAR(254),
    "decided_at" TIMESTAMPTZ(6),
    "execution_note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "external_action_approvals_pkey" PRIMARY KEY ("id")
);

-- =============================================================================
-- LAUNCH PLANNER, GROWTH GOALS, INTELLIGENCE & AUDIT LOGS
-- =============================================================================

CREATE TABLE "launch_plans" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "opening_date" VARCHAR(40) NOT NULL,
    "soft_launch_date" VARCHAR(40) NOT NULL,
    "grand_opening_date" VARCHAR(40) NOT NULL,
    "total_budget" DECIMAL(12,2) NOT NULL,
    "target_daily_covers" INTEGER NOT NULL DEFAULT 0,
    "target_launch_revenue" DECIMAL(12,2) NOT NULL,
    "post_launch_actual_revenue" DECIMAL(12,2),
    "post_launch_actual_covers" INTEGER,
    "post_launch_avg_rating" DECIMAL(3,2),
    "post_launch_notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "launch_plans_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "launch_tasks" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "title" VARCHAR(240) NOT NULL,
    "phase" VARCHAR(32) NOT NULL,
    "category" VARCHAR(100) NOT NULL,
    "owner_name" VARCHAR(120) NOT NULL,
    "priority" VARCHAR(16) NOT NULL,
    "status" VARCHAR(24) NOT NULL,
    "due_date" VARCHAR(40) NOT NULL,
    "reminder_at" VARCHAR(64),
    "is_daily_task" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT NOT NULL DEFAULT '',
    "source_module" VARCHAR(80) NOT NULL DEFAULT 'launch_planner',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "launch_tasks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "launch_activities" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "title" VARCHAR(240) NOT NULL,
    "channel" VARCHAR(100) NOT NULL,
    "activity_date" VARCHAR(40) NOT NULL,
    "phase" VARCHAR(32) NOT NULL,
    "status" VARCHAR(24) NOT NULL,
    "estimated_cost" DECIMAL(12,2) NOT NULL,
    "actual_cost" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',
    "requires_owner_approval" BOOLEAN NOT NULL DEFAULT true,
    "owner_approved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "launch_activities_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "launch_budget_items" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "category" VARCHAR(100) NOT NULL,
    "item_name" VARCHAR(200) NOT NULL,
    "planned_amount" DECIMAL(12,2) NOT NULL,
    "actual_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "vendor" VARCHAR(160) NOT NULL DEFAULT '',
    "payment_status" VARCHAR(24) NOT NULL,
    "due_date" VARCHAR(40) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "launch_budget_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "growth_goals" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "metric_type" VARCHAR(60) NOT NULL,
    "title" VARCHAR(240) NOT NULL,
    "horizon" VARCHAR(20) NOT NULL,
    "period_label" VARCHAR(40) NOT NULL,
    "baseline_value" DECIMAL(12,2) NOT NULL,
    "target_value" DECIMAL(12,2) NOT NULL,
    "current_value" DECIMAL(12,2) NOT NULL,
    "unit" VARCHAR(24) NOT NULL,
    "deadline" VARCHAR(40) NOT NULL,
    "status" VARCHAR(24) NOT NULL,
    "corrective_action" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "growth_goals_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "recommendations" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "priority" VARCHAR(8) NOT NULL DEFAULT 'P2',
    "weakness_flag" BOOLEAN NOT NULL DEFAULT false,
    "category" VARCHAR(100) NOT NULL,
    "opportunity" TEXT NOT NULL,
    "evidence" TEXT NOT NULL,
    "expected_benefit" TEXT NOT NULL,
    "confidence" VARCHAR(16) NOT NULL,
    "recommended_action" TEXT NOT NULL,
    "required_owner_action" TEXT NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'open',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recommendations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "competitor_benchmarks" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "location" VARCHAR(160) NOT NULL,
    "category" VARCHAR(120) NOT NULL,
    "rating" VARCHAR(24) NOT NULL,
    "review_count" INTEGER,
    "sentiment_summary" TEXT NOT NULL DEFAULT '',
    "last_snapshot_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "competitor_benchmarks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "consultant_threads" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "title" VARCHAR(240) NOT NULL,
    "language" VARCHAR(20) NOT NULL DEFAULT 'bilingual',
    "focus_area" VARCHAR(80) NOT NULL,
    "message_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consultant_threads_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "consultant_messages" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "thread_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "role" VARCHAR(16) NOT NULL,
    "language" VARCHAR(20) NOT NULL,
    "content" TEXT NOT NULL,
    "suggested_tasks" JSONB NOT NULL DEFAULT '[]',
    "proposed_external_actions" JSONB NOT NULL DEFAULT '[]',
    "provider_used" VARCHAR(80) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consultant_messages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pos_sales_summaries" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "period_date" VARCHAR(40) NOT NULL,
    "period_type" VARCHAR(16) NOT NULL,
    "gross_sales" DECIMAL(12,2) NOT NULL,
    "net_sales" DECIMAL(12,2) NOT NULL,
    "tax_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "order_count" INTEGER NOT NULL,
    "avg_order_value" DECIMAL(12,2) NOT NULL,
    "dine_in_orders" INTEGER,
    "takeaway_orders" INTEGER,
    "unique_customers" INTEGER,
    "repeat_customers" INTEGER,
    "peak_hour" VARCHAR(40),
    "hourly_orders" JSONB NOT NULL DEFAULT '{}',
    "dedupe_key" VARCHAR(64) NOT NULL,
    "source_provider" VARCHAR(80) NOT NULL,
    "synced_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_sales_summaries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pos_product_stats" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "external_id" VARCHAR(120) NOT NULL,
    "item_name" VARCHAR(160) NOT NULL,
    "category" VARCHAR(100) NOT NULL,
    "units_sold" INTEGER NOT NULL,
    "revenue" DECIMAL(12,2) NOT NULL,
    "avg_unit_price" DECIMAL(12,2) NOT NULL,
    "period_date" VARCHAR(40) NOT NULL,
    "dedupe_key" VARCHAR(64) NOT NULL,
    "synced_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_product_stats_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pos_sync_logs" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "provider" VARCHAR(80) NOT NULL,
    "mode" VARCHAR(40) NOT NULL,
    "status" VARCHAR(24) NOT NULL,
    "http_status" INTEGER,
    "latency_ms" INTEGER NOT NULL DEFAULT 0,
    "records_fetched" INTEGER NOT NULL DEFAULT 0,
    "records_imported" INTEGER NOT NULL DEFAULT 0,
    "duplicates_skipped" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_sync_logs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pos_payment_summaries" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "period_date" VARCHAR(40) NOT NULL,
    "branch_name" VARCHAR(120),
    "cash_collected" DECIMAL(12,2) NOT NULL,
    "upi_collected" DECIMAL(12,2) NOT NULL,
    "card_collected" DECIMAL(12,2) NOT NULL,
    "other_collected" DECIMAL(12,2),
    "refunds_cash" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "refunds_upi" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "refunds_card" DECIMAL(12,2),
    "cash_drawer_expected" DECIMAL(12,2),
    "cash_drawer_actual" DECIMAL(12,2),
    "upi_settlement_expected" DECIMAL(12,2),
    "upi_settlement_actual" DECIMAL(12,2),
    "dedupe_key" VARCHAR(160) NOT NULL,
    "synced_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_payment_summaries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pos_recipes_bom" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "external_recipe_id" VARCHAR(120) NOT NULL,
    "menu_item_id" INTEGER,
    "item_name" VARCHAR(160) NOT NULL,
    "is_sub_recipe" BOOLEAN NOT NULL DEFAULT false,
    "yield_pct" DECIMAL(6,2) NOT NULL DEFAULT 100,
    "portion_yield_count" INTEGER,
    "ingredients" JSONB NOT NULL DEFAULT '[]',
    "dedupe_key" VARCHAR(160) NOT NULL,
    "synced_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_recipes_bom_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pos_purchase_lots" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "lot_id" VARCHAR(120) NOT NULL,
    "ingredient_id" VARCHAR(120) NOT NULL,
    "ingredient_name" VARCHAR(160) NOT NULL,
    "branch_name" VARCHAR(120),
    "purchased_at" VARCHAR(40) NOT NULL,
    "quantity_purchased" DECIMAL(12,3) NOT NULL,
    "remaining_qty" DECIMAL(12,3) NOT NULL,
    "unit" VARCHAR(40) NOT NULL,
    "unit_cost" DECIMAL(12,4) NOT NULL,
    "total_cost" DECIMAL(12,2) NOT NULL,
    "supplier_name" VARCHAR(160),
    "expiry_date" VARCHAR(40),
    "dedupe_key" VARCHAR(160) NOT NULL,
    "synced_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_purchase_lots_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pos_stock_movements" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "movement_date" VARCHAR(40) NOT NULL,
    "branch_name" VARCHAR(120),
    "movement_type" VARCHAR(32) NOT NULL,
    "ingredient_id" VARCHAR(120) NOT NULL,
    "ingredient_name" VARCHAR(160) NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unit" VARCHAR(40) NOT NULL,
    "from_location" VARCHAR(120),
    "to_location" VARCHAR(120),
    "expiry_date" VARCHAR(40),
    "reason" VARCHAR(300),
    "dedupe_key" VARCHAR(160) NOT NULL,
    "synced_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_stock_movements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pos_operating_expenses" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "expense_date" VARCHAR(40) NOT NULL,
    "branch_name" VARCHAR(120),
    "category" VARCHAR(40) NOT NULL,
    "recurrence" VARCHAR(32) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "description" VARCHAR(400) NOT NULL,
    "vendor" VARCHAR(160),
    "dedupe_key" VARCHAR(160) NOT NULL,
    "synced_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_operating_expenses_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "intelligence_reports" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "owner_uid" VARCHAR(128) NOT NULL,
    "language" VARCHAR(20) NOT NULL,
    "provider_name" VARCHAR(80) NOT NULL,
    "model_name" VARCHAR(120) NOT NULL,
    "reporting_period" VARCHAR(80) NOT NULL,
    "data_health_status" VARCHAR(24) NOT NULL,
    "data_health_score" INTEGER NOT NULL,
    "confidence" VARCHAR(16) NOT NULL,
    "hallucination_guard_passed" BOOLEAN NOT NULL DEFAULT true,
    "hallucination_guard_notes" JSONB NOT NULL DEFAULT '[]',
    "agent_outputs" JSONB NOT NULL DEFAULT '[]',
    "problems" JSONB NOT NULL DEFAULT '[]',
    "opportunities" JSONB NOT NULL DEFAULT '[]',
    "structured_report" JSONB NOT NULL,
    "markdown_report" TEXT NOT NULL,
    "generated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "intelligence_reports_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit_logs" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "restaurant_id" INTEGER,
    "owner_uid" VARCHAR(128) NOT NULL,
    "actor_uid" VARCHAR(128) NOT NULL,
    "actor_type" VARCHAR(24) NOT NULL DEFAULT 'user',
    "actor_email" VARCHAR(254),
    "category" VARCHAR(60) NOT NULL DEFAULT 'general',
    "action" VARCHAR(120) NOT NULL,
    "entity_type" VARCHAR(80) NOT NULL,
    "entity_id" VARCHAR(128) NOT NULL,
    "target_label" VARCHAR(240),
    "outcome" VARCHAR(32) NOT NULL DEFAULT 'success',
    "outcome_reason" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- =============================================================================
-- UNIQUE CONSTRAINTS & INDEXES
-- =============================================================================

CREATE UNIQUE INDEX "users_uid_key" ON "users"("uid");
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE INDEX "users_email_is_active_idx" ON "users"("email", "is_active");

CREATE UNIQUE INDEX "auth_sessions_refresh_token_hash_key" ON "auth_sessions"("refresh_token_hash");
CREATE INDEX "auth_sessions_user_id_revoked_at_expires_at_idx" ON "auth_sessions"("user_id", "revoked_at", "expires_at");
CREATE INDEX "auth_sessions_family_id_idx" ON "auth_sessions"("family_id");
CREATE INDEX "auth_sessions_organisation_id_idx" ON "auth_sessions"("organisation_id");

CREATE UNIQUE INDEX "organisations_slug_key" ON "organisations"("slug");
CREATE INDEX "organisations_owner_uid_idx" ON "organisations"("owner_uid");
CREATE INDEX "organisations_owner_user_id_idx" ON "organisations"("owner_user_id");

CREATE UNIQUE INDEX "organisation_members_organisation_id_user_id_key" ON "organisation_members"("organisation_id", "user_id");
CREATE UNIQUE INDEX "organisation_members_organisation_id_email_key" ON "organisation_members"("organisation_id", "email");
CREATE INDEX "organisation_members_user_id_status_idx" ON "organisation_members"("user_id", "status");
CREATE INDEX "organisation_members_organisation_id_role_status_idx" ON "organisation_members"("organisation_id", "role", "status");

CREATE UNIQUE INDEX "restaurants_organisation_id_id_key" ON "restaurants"("organisation_id", "id");
CREATE UNIQUE INDEX "restaurants_organisation_id_slug_key" ON "restaurants"("organisation_id", "slug");
CREATE INDEX "restaurants_organisation_id_owner_uid_idx" ON "restaurants"("organisation_id", "owner_uid");

CREATE INDEX "restaurant_locations_organisation_id_restaurant_id_idx" ON "restaurant_locations"("organisation_id", "restaurant_id");
CREATE INDEX "menu_items_organisation_id_restaurant_id_category_idx" ON "menu_items"("organisation_id", "restaurant_id", "category");

CREATE UNIQUE INDEX "integrations_organisation_id_restaurant_id_provider_key" ON "integrations"("organisation_id", "restaurant_id", "provider");
CREATE INDEX "integrations_organisation_id_status_idx" ON "integrations"("organisation_id", "status");

CREATE UNIQUE INDEX "encrypted_credentials_organisation_id_restaurant_id_provider_key" ON "encrypted_credentials"("organisation_id", "restaurant_id", "provider");
CREATE INDEX "encrypted_credentials_organisation_id_expires_at_idx" ON "encrypted_credentials"("organisation_id", "expires_at");

CREATE UNIQUE INDEX "campaigns_organisation_id_id_key" ON "campaigns"("organisation_id", "id");
CREATE INDEX "campaigns_organisation_id_restaurant_id_status_idx" ON "campaigns"("organisation_id", "restaurant_id", "status");

CREATE UNIQUE INDEX "content_items_organisation_id_id_key" ON "content_items"("organisation_id", "id");
CREATE UNIQUE INDEX "content_items_organisation_id_restaurant_id_publish_idempotency_key_key" ON "content_items"("organisation_id", "restaurant_id", "publish_idempotency_key");
CREATE INDEX "content_items_organisation_id_restaurant_id_approval_status_idx" ON "content_items"("organisation_id", "restaurant_id", "approval_status");

CREATE INDEX "assets_organisation_id_restaurant_id_content_item_id_idx" ON "assets"("organisation_id", "restaurant_id", "content_item_id");

CREATE UNIQUE INDEX "approval_requests_organisation_id_id_key" ON "approval_requests"("organisation_id", "id");
CREATE UNIQUE INDEX "approval_requests_organisation_id_restaurant_id_entity_type_entity_id_key" ON "approval_requests"("organisation_id", "restaurant_id", "entity_type", "entity_id");
CREATE INDEX "approval_requests_organisation_id_restaurant_id_status_idx" ON "approval_requests"("organisation_id", "restaurant_id", "status");

CREATE INDEX "approval_events_organisation_id_restaurant_id_created_at_idx" ON "approval_events"("organisation_id", "restaurant_id", "created_at");
CREATE INDEX "approval_events_organisation_id_approval_request_id_created_at_idx" ON "approval_events"("organisation_id", "approval_request_id", "created_at");

CREATE INDEX "external_action_approvals_organisation_id_restaurant_id_status_idx" ON "external_action_approvals"("organisation_id", "restaurant_id", "status");

CREATE UNIQUE INDEX "launch_plans_restaurant_id_key" ON "launch_plans"("restaurant_id");
CREATE UNIQUE INDEX "launch_plans_organisation_id_restaurant_id_key" ON "launch_plans"("organisation_id", "restaurant_id");
CREATE INDEX "launch_tasks_organisation_id_restaurant_id_phase_status_idx" ON "launch_tasks"("organisation_id", "restaurant_id", "phase", "status");
CREATE INDEX "launch_activities_organisation_id_restaurant_id_activity_date_idx" ON "launch_activities"("organisation_id", "restaurant_id", "activity_date");
CREATE INDEX "launch_budget_items_organisation_id_restaurant_id_idx" ON "launch_budget_items"("organisation_id", "restaurant_id");
CREATE INDEX "growth_goals_organisation_id_restaurant_id_horizon_idx" ON "growth_goals"("organisation_id", "restaurant_id", "horizon");
CREATE INDEX "recommendations_organisation_id_restaurant_id_status_idx" ON "recommendations"("organisation_id", "restaurant_id", "status");
CREATE INDEX "competitor_benchmarks_organisation_id_restaurant_id_idx" ON "competitor_benchmarks"("organisation_id", "restaurant_id");

CREATE UNIQUE INDEX "consultant_threads_organisation_id_id_key" ON "consultant_threads"("organisation_id", "id");
CREATE INDEX "consultant_threads_organisation_id_restaurant_id_idx" ON "consultant_threads"("organisation_id", "restaurant_id");
CREATE INDEX "consultant_messages_organisation_id_thread_id_created_at_idx" ON "consultant_messages"("organisation_id", "thread_id", "created_at");

CREATE UNIQUE INDEX "pos_sales_summaries_organisation_id_restaurant_id_dedupe_key_key" ON "pos_sales_summaries"("organisation_id", "restaurant_id", "dedupe_key");
CREATE INDEX "pos_sales_summaries_organisation_id_restaurant_id_period_date_idx" ON "pos_sales_summaries"("organisation_id", "restaurant_id", "period_date");
CREATE UNIQUE INDEX "pos_product_stats_organisation_id_restaurant_id_dedupe_key_key" ON "pos_product_stats"("organisation_id", "restaurant_id", "dedupe_key");
CREATE INDEX "pos_sync_logs_organisation_id_restaurant_id_created_at_idx" ON "pos_sync_logs"("organisation_id", "restaurant_id", "created_at");
CREATE UNIQUE INDEX "pos_payment_summaries_organisation_id_restaurant_id_dedupe_key_key" ON "pos_payment_summaries"("organisation_id", "restaurant_id", "dedupe_key");
CREATE INDEX "pos_payment_summaries_organisation_id_restaurant_id_period_date_idx" ON "pos_payment_summaries"("organisation_id", "restaurant_id", "period_date");
CREATE UNIQUE INDEX "pos_recipes_bom_organisation_id_restaurant_id_dedupe_key_key" ON "pos_recipes_bom"("organisation_id", "restaurant_id", "dedupe_key");
CREATE UNIQUE INDEX "pos_purchase_lots_organisation_id_restaurant_id_dedupe_key_key" ON "pos_purchase_lots"("organisation_id", "restaurant_id", "dedupe_key");
CREATE INDEX "pos_purchase_lots_organisation_id_restaurant_id_ingredient_id_purchased_at_idx" ON "pos_purchase_lots"("organisation_id", "restaurant_id", "ingredient_id", "purchased_at");
CREATE UNIQUE INDEX "pos_stock_movements_organisation_id_restaurant_id_dedupe_key_key" ON "pos_stock_movements"("organisation_id", "restaurant_id", "dedupe_key");
CREATE INDEX "pos_stock_movements_organisation_id_restaurant_id_movement_date_movement_type_idx" ON "pos_stock_movements"("organisation_id", "restaurant_id", "movement_date", "movement_type");
CREATE UNIQUE INDEX "pos_operating_expenses_organisation_id_restaurant_id_dedupe_key_key" ON "pos_operating_expenses"("organisation_id", "restaurant_id", "dedupe_key");
CREATE INDEX "pos_operating_expenses_organisation_id_restaurant_id_expense_date_category_idx" ON "pos_operating_expenses"("organisation_id", "restaurant_id", "expense_date", "category");
CREATE INDEX "intelligence_reports_organisation_id_restaurant_id_generated_at_idx" ON "intelligence_reports"("organisation_id", "restaurant_id", "generated_at");
CREATE INDEX "audit_logs_organisation_id_created_at_idx" ON "audit_logs"("organisation_id", "created_at");
CREATE INDEX "audit_logs_organisation_id_category_created_at_idx" ON "audit_logs"("organisation_id", "category", "created_at");

-- =============================================================================
-- TENANT-ISOLATED COMPOSITE FOREIGN KEYS
-- =============================================================================

ALTER TABLE "organisations"
    ADD CONSTRAINT "organisations_owner_user_id_fkey"
    FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "auth_sessions"
    ADD CONSTRAINT "auth_sessions_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "auth_sessions_organisation_id_fkey"
    FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "organisation_members"
    ADD CONSTRAINT "organisation_members_organisation_id_fkey"
    FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "organisation_members_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "organisation_members_invited_by_user_id_fkey"
    FOREIGN KEY ("invited_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "restaurants"
    ADD CONSTRAINT "restaurants_organisation_id_fkey"
    FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "restaurant_locations"
    ADD CONSTRAINT "restaurant_locations_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "menu_items"
    ADD CONSTRAINT "menu_items_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "integrations"
    ADD CONSTRAINT "integrations_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "encrypted_credentials"
    ADD CONSTRAINT "encrypted_credentials_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "campaigns"
    ADD CONSTRAINT "campaigns_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "content_items"
    ADD CONSTRAINT "content_items_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "content_items_organisation_id_campaign_id_fkey"
    FOREIGN KEY ("organisation_id", "campaign_id") REFERENCES "campaigns"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "content_items_approved_by_user_id_fkey"
    FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "assets"
    ADD CONSTRAINT "assets_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "assets_organisation_id_campaign_id_fkey"
    FOREIGN KEY ("organisation_id", "campaign_id") REFERENCES "campaigns"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "assets_organisation_id_content_item_id_fkey"
    FOREIGN KEY ("organisation_id", "content_item_id") REFERENCES "content_items"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "approval_requests"
    ADD CONSTRAINT "approval_requests_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "approval_requests_organisation_id_content_item_id_fkey"
    FOREIGN KEY ("organisation_id", "content_item_id") REFERENCES "content_items"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "approval_requests_submitted_by_user_id_fkey"
    FOREIGN KEY ("submitted_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    ADD CONSTRAINT "approval_requests_decided_by_user_id_fkey"
    FOREIGN KEY ("decided_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "approval_events"
    ADD CONSTRAINT "approval_events_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "approval_events_organisation_id_approval_request_id_fkey"
    FOREIGN KEY ("organisation_id", "approval_request_id") REFERENCES "approval_requests"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "approval_events_organisation_id_content_item_id_fkey"
    FOREIGN KEY ("organisation_id", "content_item_id") REFERENCES "content_items"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "approval_events_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "external_action_approvals"
    ADD CONSTRAINT "external_action_approvals_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "launch_plans"
    ADD CONSTRAINT "launch_plans_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "launch_tasks"
    ADD CONSTRAINT "launch_tasks_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "launch_activities"
    ADD CONSTRAINT "launch_activities_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "launch_budget_items"
    ADD CONSTRAINT "launch_budget_items_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "growth_goals"
    ADD CONSTRAINT "growth_goals_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "recommendations"
    ADD CONSTRAINT "recommendations_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "competitor_benchmarks"
    ADD CONSTRAINT "competitor_benchmarks_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "consultant_threads"
    ADD CONSTRAINT "consultant_threads_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "consultant_messages"
    ADD CONSTRAINT "consultant_messages_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "consultant_messages_organisation_id_thread_id_fkey"
    FOREIGN KEY ("organisation_id", "thread_id") REFERENCES "consultant_threads"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "pos_sales_summaries"
    ADD CONSTRAINT "pos_sales_summaries_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "pos_product_stats"
    ADD CONSTRAINT "pos_product_stats_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "pos_sync_logs"
    ADD CONSTRAINT "pos_sync_logs_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "pos_payment_summaries"
    ADD CONSTRAINT "pos_payment_summaries_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "pos_recipes_bom"
    ADD CONSTRAINT "pos_recipes_bom_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "pos_purchase_lots"
    ADD CONSTRAINT "pos_purchase_lots_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "pos_stock_movements"
    ADD CONSTRAINT "pos_stock_movements_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "pos_operating_expenses"
    ADD CONSTRAINT "pos_operating_expenses_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "intelligence_reports"
    ADD CONSTRAINT "intelligence_reports_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "audit_logs"
    ADD CONSTRAINT "audit_logs_organisation_id_fkey"
    FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "audit_logs_organisation_id_restaurant_id_fkey"
    FOREIGN KEY ("organisation_id", "restaurant_id") REFERENCES "restaurants"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =============================================================================
-- POSTGRESQL ROW-LEVEL SECURITY (RLS) FOR MULTI-TENANT ISOLATION
-- Callers set `SET LOCAL app.current_organisation_id = '<org_id>';` per transaction.
-- =============================================================================

CREATE OR REPLACE FUNCTION current_tenant_organisation_id() RETURNS INTEGER AS $$
  SELECT NULLIF(current_setting('app.current_organisation_id', true), '')::INTEGER;
$$ LANGUAGE SQL STABLE;

DO $$
DECLARE
  tenant_table TEXT;
  tenant_tables TEXT[] := ARRAY[
    'organisation_members',
    'restaurants',
    'restaurant_locations',
    'menu_items',
    'integrations',
    'encrypted_credentials',
    'campaigns',
    'content_items',
    'assets',
    'approval_requests',
    'approval_events',
    'external_action_approvals',
    'launch_plans',
    'launch_tasks',
    'launch_activities',
    'launch_budget_items',
    'growth_goals',
    'recommendations',
    'competitor_benchmarks',
    'consultant_threads',
    'consultant_messages',
    'pos_sales_summaries',
    'pos_product_stats',
    'pos_sync_logs',
    'pos_payment_summaries',
    'pos_recipes_bom',
    'pos_purchase_lots',
    'pos_stock_movements',
    'pos_operating_expenses',
    'intelligence_reports',
    'audit_logs'
  ];
BEGIN
  FOREACH tenant_table IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (organisation_id = current_tenant_organisation_id()) WITH CHECK (organisation_id = current_tenant_organisation_id())',
      tenant_table || '_tenant_isolation_policy',
      tenant_table
    );
  END LOOP;
END
$$;
