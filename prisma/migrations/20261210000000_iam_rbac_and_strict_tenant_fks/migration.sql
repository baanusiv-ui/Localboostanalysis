-- LocalBoost Platform — Additive Migration: IAM Granular RBAC, Invitations & Strict Restaurant-Scoped Composite FKs
-- Non-destructive migration building on 20261209000000_init_localboost_multitenant.

-- =============================================================================
-- 1. GRANULAR PERMISSION OVERRIDES & ORGANISATION INVITATIONS
-- =============================================================================

CREATE TYPE "PermissionEffect" AS ENUM ('ALLOW', 'DENY');

CREATE TABLE "organisation_member_permissions" (
    "id" SERIAL NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "member_id" INTEGER NOT NULL,
    "permission" VARCHAR(80) NOT NULL,
    "effect" "PermissionEffect" NOT NULL DEFAULT 'ALLOW',
    "granted_by_user_id" INTEGER,
    "reason" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organisation_member_permissions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "organisation_invitations" (
    "id" VARCHAR(64) NOT NULL,
    "organisation_id" INTEGER NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "role" "WorkspaceRole" NOT NULL DEFAULT 'OPERATOR',
    "token_hash" VARCHAR(128) NOT NULL,
    "assigned_outlet_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "invited_by_user_id" INTEGER,
    "accepted_by_user_id" INTEGER,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "accepted_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organisation_invitations_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "audit_logs"
    ADD COLUMN IF NOT EXISTS "actor_user_id" INTEGER;

-- =============================================================================
-- 2. COMPOSITE UNIQUE INDEXES FOR SAME-TENANT & SAME-RESTAURANT FK INTEGRITY
-- =============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS "organisation_members_organisation_id_id_key"
    ON "organisation_members"("organisation_id", "id");

CREATE UNIQUE INDEX IF NOT EXISTS "organisation_member_permissions_org_member_perm_key"
    ON "organisation_member_permissions"("organisation_id", "member_id", "permission");
CREATE INDEX IF NOT EXISTS "organisation_member_permissions_org_member_idx"
    ON "organisation_member_permissions"("organisation_id", "member_id");

CREATE UNIQUE INDEX IF NOT EXISTS "organisation_invitations_token_hash_key"
    ON "organisation_invitations"("token_hash");
CREATE INDEX IF NOT EXISTS "organisation_invitations_org_email_expires_idx"
    ON "organisation_invitations"("organisation_id", "email", "expires_at");

CREATE UNIQUE INDEX IF NOT EXISTS "menu_items_organisation_id_restaurant_id_id_key"
    ON "menu_items"("organisation_id", "restaurant_id", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "campaigns_organisation_id_restaurant_id_id_key"
    ON "campaigns"("organisation_id", "restaurant_id", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "content_items_organisation_id_restaurant_id_id_key"
    ON "content_items"("organisation_id", "restaurant_id", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "assets_organisation_id_restaurant_id_id_key"
    ON "assets"("organisation_id", "restaurant_id", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "approval_requests_organisation_id_restaurant_id_id_key"
    ON "approval_requests"("organisation_id", "restaurant_id", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "consultant_threads_organisation_id_restaurant_id_id_key"
    ON "consultant_threads"("organisation_id", "restaurant_id", "id");

CREATE INDEX IF NOT EXISTS "audit_logs_organisation_id_actor_user_id_created_at_idx"
    ON "audit_logs"("organisation_id", "actor_user_id", "created_at");

-- =============================================================================
-- 3. STRICT COMPOSITE FOREIGN KEY CONSTRAINTS
-- =============================================================================

ALTER TABLE "auth_sessions"
    ADD CONSTRAINT "auth_sessions_replaced_by_session_id_fkey"
    FOREIGN KEY ("replaced_by_session_id") REFERENCES "auth_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "organisation_member_permissions"
    ADD CONSTRAINT "organisation_member_permissions_organisation_id_member_id_fkey"
    FOREIGN KEY ("organisation_id", "member_id") REFERENCES "organisation_members"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "organisation_member_permissions_granted_by_user_id_fkey"
    FOREIGN KEY ("granted_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "organisation_invitations"
    ADD CONSTRAINT "organisation_invitations_organisation_id_fkey"
    FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "organisation_invitations_invited_by_user_id_fkey"
    FOREIGN KEY ("invited_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    ADD CONSTRAINT "organisation_invitations_accepted_by_user_id_fkey"
    FOREIGN KEY ("accepted_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Upgrade child FKs to bind both organisation_id AND restaurant_id to parent tables
ALTER TABLE "content_items"
    DROP CONSTRAINT IF EXISTS "content_items_organisation_id_campaign_id_fkey",
    ADD CONSTRAINT "content_items_organisation_id_restaurant_id_campaign_id_fkey"
        FOREIGN KEY ("organisation_id", "restaurant_id", "campaign_id")
        REFERENCES "campaigns"("organisation_id", "restaurant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "content_items_organisation_id_restaurant_id_selected_asset_id_fkey"
        FOREIGN KEY ("organisation_id", "restaurant_id", "selected_asset_id")
        REFERENCES "assets"("organisation_id", "restaurant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "assets"
    DROP CONSTRAINT IF EXISTS "assets_organisation_id_campaign_id_fkey",
    DROP CONSTRAINT IF EXISTS "assets_organisation_id_content_item_id_fkey",
    ADD CONSTRAINT "assets_organisation_id_restaurant_id_campaign_id_fkey"
        FOREIGN KEY ("organisation_id", "restaurant_id", "campaign_id")
        REFERENCES "campaigns"("organisation_id", "restaurant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "assets_organisation_id_restaurant_id_content_item_id_fkey"
        FOREIGN KEY ("organisation_id", "restaurant_id", "content_item_id")
        REFERENCES "content_items"("organisation_id", "restaurant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "approval_requests"
    DROP CONSTRAINT IF EXISTS "approval_requests_organisation_id_content_item_id_fkey",
    ADD CONSTRAINT "approval_requests_organisation_id_restaurant_id_content_item_id_fkey"
        FOREIGN KEY ("organisation_id", "restaurant_id", "content_item_id")
        REFERENCES "content_items"("organisation_id", "restaurant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "approval_events"
    DROP CONSTRAINT IF EXISTS "approval_events_organisation_id_approval_request_id_fkey",
    DROP CONSTRAINT IF EXISTS "approval_events_organisation_id_content_item_id_fkey",
    ADD CONSTRAINT "approval_events_organisation_id_restaurant_id_approval_request_id_fkey"
        FOREIGN KEY ("organisation_id", "restaurant_id", "approval_request_id")
        REFERENCES "approval_requests"("organisation_id", "restaurant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "approval_events_organisation_id_restaurant_id_content_item_id_fkey"
        FOREIGN KEY ("organisation_id", "restaurant_id", "content_item_id")
        REFERENCES "content_items"("organisation_id", "restaurant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "consultant_messages"
    DROP CONSTRAINT IF EXISTS "consultant_messages_organisation_id_thread_id_fkey",
    ADD CONSTRAINT "consultant_messages_organisation_id_restaurant_id_thread_id_fkey"
        FOREIGN KEY ("organisation_id", "restaurant_id", "thread_id")
        REFERENCES "consultant_threads"("organisation_id", "restaurant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "pos_recipes_bom"
    ADD CONSTRAINT "pos_recipes_bom_organisation_id_restaurant_id_menu_item_id_fkey"
        FOREIGN KEY ("organisation_id", "restaurant_id", "menu_item_id")
        REFERENCES "menu_items"("organisation_id", "restaurant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "audit_logs"
    ADD CONSTRAINT "audit_logs_actor_user_id_fkey"
        FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- =============================================================================
-- 4. ROW-LEVEL SECURITY (RLS) HARDENING FOR IAM & SELF-MEMBERSHIP DISCOVERY
-- =============================================================================

CREATE OR REPLACE FUNCTION current_actor_user_id() RETURNS INTEGER AS $$
  SELECT NULLIF(current_setting('app.current_user_id', true), '')::INTEGER;
$$ LANGUAGE SQL STABLE;

-- Allow authenticated callers to discover ONLY their own memberships during login / /auth/me
-- without weakening organisation-scoped isolation for all other queries.
DROP POLICY IF EXISTS "organisation_members_self_read_policy" ON "organisation_members";
CREATE POLICY "organisation_members_self_read_policy"
    ON "organisation_members"
    FOR SELECT
    USING (user_id = current_actor_user_id());

ALTER TABLE "organisation_member_permissions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organisation_member_permissions" FORCE ROW LEVEL SECURITY;
CREATE POLICY "organisation_member_permissions_tenant_isolation_policy"
    ON "organisation_member_permissions"
    USING (organisation_id = current_tenant_organisation_id())
    WITH CHECK (organisation_id = current_tenant_organisation_id());

ALTER TABLE "organisation_invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organisation_invitations" FORCE ROW LEVEL SECURITY;
CREATE POLICY "organisation_invitations_tenant_isolation_policy"
    ON "organisation_invitations"
    USING (organisation_id = current_tenant_organisation_id())
    WITH CHECK (organisation_id = current_tenant_organisation_id());

CREATE OR REPLACE FUNCTION current_invitation_token_hash() RETURNS TEXT AS $$
  SELECT NULLIF(current_setting('app.current_invitation_token_hash', true), '');
$$ LANGUAGE SQL STABLE;

CREATE POLICY "organisation_invitations_token_lookup_policy"
    ON "organisation_invitations"
    FOR SELECT
    USING (token_hash = current_invitation_token_hash());

ALTER TABLE "auth_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "auth_sessions" FORCE ROW LEVEL SECURITY;
CREATE POLICY "auth_sessions_owner_or_tenant_policy"
    ON "auth_sessions"
    USING (
      user_id = current_actor_user_id()
      OR (organisation_id IS NOT NULL AND organisation_id = current_tenant_organisation_id())
    )
    WITH CHECK (
      user_id = current_actor_user_id()
      OR (organisation_id IS NOT NULL AND organisation_id = current_tenant_organisation_id())
    );
