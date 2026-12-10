import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { validateMigrationsDirectory } from '../scripts/prisma-migrate.mjs';

const SCHEMA_PATH = path.resolve(process.cwd(), 'prisma/schema.prisma');
const INIT_MIGRATION_PATH = path.resolve(
  process.cwd(),
  'prisma/migrations/20261209000000_init_localboost_multitenant/migration.sql'
);
const IAM_MIGRATION_PATH = path.resolve(
  process.cwd(),
  'prisma/migrations/20261210000000_iam_rbac_and_strict_tenant_fks/migration.sql'
);

test('Prisma schema defines all required LocalBoost multi-tenant models, IAM tables, and strict composite FKs', () => {
  const schema = fs.readFileSync(SCHEMA_PATH, 'utf8');

  assert.match(schema, /provider\s*=\s*"postgresql"/);

  const requiredModels = [
    'User',
    'AuthSession',
    'Organisation',
    'OrganisationMember',
    'OrganisationMemberPermission',
    'OrganisationInvitation',
    'Restaurant',
    'RestaurantLocation',
    'MenuItem',
    'Integration',
    'EncryptedCredential',
    'Campaign',
    'ContentItem',
    'Asset',
    'ApprovalRequest',
    'ApprovalEvent',
    'ExternalActionApproval',
    'AuditLog',
  ];

  for (const model of requiredModels) {
    assert.match(
      schema,
      new RegExp(`model\\s+${model}\\s*\\{`),
      `Missing Prisma model ${model}`
    );
  }

  // PermissionEffect enum for granular allow/deny overrides
  const effectEnumMatch = schema.match(/enum\s+PermissionEffect\s*\{([\s\S]*?)\}/);
  assert.ok(effectEnumMatch, 'Missing PermissionEffect enum');
  assert.match(effectEnumMatch[1], /\bALLOW\b/);
  assert.match(effectEnumMatch[1], /\bDENY\b/);

  // ApprovalStatus enum must cover all 7 approval engine states
  const approvalEnumMatch = schema.match(/enum\s+ApprovalStatus\s*\{([\s\S]*?)\}/);
  assert.ok(approvalEnumMatch, 'Missing ApprovalStatus enum');
  for (const status of [
    'DRAFT',
    'READY_FOR_REVIEW',
    'PENDING',
    'APPROVED',
    'REJECTED',
    'PUBLISHING',
    'PUBLISHED',
  ]) {
    assert.match(approvalEnumMatch[1], new RegExp(`\\b${status}\\b`));
  }

  // Composite unique keys for same-tenant and same-restaurant composite FKs
  assert.match(schema, /@@unique\(\[organisationId,\s*id\]\)/);
  assert.match(schema, /@@unique\(\[organisationId,\s*restaurantId,\s*id\]\)/);
  assert.match(
    schema,
    /fields:\s*\[organisationId,\s*restaurantId\],\s*references:\s*\[organisationId,\s*id\]/
  );
  assert.match(
    schema,
    /fields:\s*\[organisationId,\s*memberId\],\s*references:\s*\[organisationId,\s*id\]/
  );
  assert.match(
    schema,
    /fields:\s*\[organisationId,\s*restaurantId,\s*campaignId\],\s*references:\s*\[organisationId,\s*restaurantId,\s*id\]/
  );
  assert.match(
    schema,
    /fields:\s*\[organisationId,\s*restaurantId,\s*contentItemId\],\s*references:\s*\[organisationId,\s*restaurantId,\s*id\]/
  );
  assert.match(
    schema,
    /fields:\s*\[organisationId,\s*restaurantId,\s*menuItemId\],\s*references:\s*\[organisationId,\s*restaurantId,\s*id\]/
  );
  assert.match(schema, /replacedBySession\s+AuthSession\?/);
  assert.match(schema, /actorUserId\s+Int\?\s+@map\("actor_user_id"\)/);
});

test('Initial PostgreSQL migration creates composite tenant FKs and Row-Level Security policies', () => {
  assert.ok(fs.existsSync(INIT_MIGRATION_PATH), 'Initial SQL migration file must exist');
  const sql = fs.readFileSync(INIT_MIGRATION_PATH, 'utf8');

  for (const table of [
    'users',
    'auth_sessions',
    'organisations',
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
    'audit_logs',
  ]) {
    assert.match(
      sql,
      new RegExp(`CREATE TABLE "${table}"`),
      `Migration missing CREATE TABLE "${table}"`
    );
  }

  // Verify composite FK enforcement and PostgreSQL RLS tenant isolation
  assert.match(
    sql,
    /FOREIGN KEY \("organisation_id", "restaurant_id"\) REFERENCES "restaurants"\("organisation_id", "id"\)/
  );
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /FORCE ROW LEVEL SECURITY/);
  assert.match(sql, /current_setting\('app\.current_organisation_id', true\)/);
});

test('Additive IAM migration enforces granular RBAC tables, same-restaurant composite FKs, and actor RLS policies', () => {
  assert.ok(fs.existsSync(IAM_MIGRATION_PATH), 'Additive IAM SQL migration file must exist');
  const sql = fs.readFileSync(IAM_MIGRATION_PATH, 'utf8');

  assert.match(sql, /CREATE TYPE "PermissionEffect" AS ENUM \('ALLOW', 'DENY'\)/);
  assert.match(sql, /CREATE TABLE "organisation_member_permissions"/);
  assert.match(sql, /CREATE TABLE "organisation_invitations"/);
  assert.match(
    sql,
    /FOREIGN KEY \("organisation_id", "member_id"\) REFERENCES "organisation_members"\("organisation_id", "id"\)/
  );
  assert.match(
    sql,
    /FOREIGN KEY \("organisation_id", "restaurant_id", "campaign_id"\)[\s\S]*REFERENCES "campaigns"\("organisation_id", "restaurant_id", "id"\)/
  );
  assert.match(
    sql,
    /FOREIGN KEY \("organisation_id", "restaurant_id", "content_item_id"\)[\s\S]*REFERENCES "content_items"\("organisation_id", "restaurant_id", "id"\)/
  );
  assert.match(
    sql,
    /FOREIGN KEY \("organisation_id", "restaurant_id", "menu_item_id"\)[\s\S]*REFERENCES "menu_items"\("organisation_id", "restaurant_id", "id"\)/
  );
  assert.match(sql, /current_setting\('app\.current_user_id', true\)/);
  assert.match(sql, /current_setting\('app\.current_invitation_token_hash', true\)/);
  assert.match(sql, /CREATE POLICY "organisation_members_self_read_policy"/);
  assert.match(sql, /CREATE POLICY "organisation_member_permissions_tenant_isolation_policy"/);
  assert.match(sql, /CREATE POLICY "organisation_invitations_token_lookup_policy"/);
  assert.match(sql, /CREATE POLICY "auth_sessions_owner_or_tenant_policy"/);
});

test('Migration runner validates prisma/migrations ordering, lockfile, and SHA-256 checksums', () => {
  const result = validateMigrationsDirectory();
  assert.equal(result.valid, true, `Migration validation errors: ${result.errors.join('; ')}`);
  assert.equal(result.migrations.length, 2);
  assert.equal(result.migrations[0].name, '20261209000000_init_localboost_multitenant');
  assert.equal(result.migrations[1].name, '20261210000000_iam_rbac_and_strict_tenant_fks');
  for (const m of result.migrations) {
    assert.match(m.checksum, /^[a-f0-9]{64}$/);
  }
});
