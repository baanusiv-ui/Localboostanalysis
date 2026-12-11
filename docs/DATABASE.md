# Paanagam Business Intelligence / Localboostanalysis — DATABASE

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Schema sources
`firestore.rules`, `src/db/schema.ts`, `src/db/sql-repository.ts` and `security_spec.md`. Restaurant and organization ownership boundaries are critical; legacy PBOS collections remain. Derive canonical fields from schema and actual persistence, not legacy specs alone.

## Rules
Inspect current schema and writer/readers before proposing fields. Document primary/foreign keys or document paths, indexes, validation, ownership, retention and audit requirements with exact types in feature changes. Add tested non-destructive migrations; do not invent tables or apply production migrations in a docs task. Use synthetic seed data only. Verify rollback and restoration before destructive changes.

## Prisma Multi-Tenant PostgreSQL Schema
- `prisma/schema.prisma`, `prisma/migrations/20261209000000_init_localboost_multitenant/migration.sql`, and additive migration `prisma/migrations/20261210000000_iam_rbac_and_strict_tenant_fks/migration.sql` define PostgreSQL tables for identity & IAM (`users`, `auth_sessions`, `organisations`, `organisation_members`, `organisation_member_permissions`, `organisation_invitations`), restaurant profiles (`restaurants`, `restaurant_locations`, `menu_items`), integrations (`integrations`, `encrypted_credentials`), campaigns/content (`campaigns`, `content_items`, `assets`), approval engine (`approval_requests`, `approval_events`, `external_action_approvals`), audit logs (`audit_logs` with `actor_user_id`), and read-only POS snapshots.
- All tenant-scoped child tables enforce composite foreign keys `(organisation_id, restaurant_id) -> restaurants(organisation_id, id)` and child-to-parent same-restaurant composite FKs (`(organisation_id, restaurant_id, campaign_id|content_item_id|selected_asset_id|approval_request_id|thread_id|menu_item_id)`), plus `(organisation_id, member_id)` on `organisation_member_permissions` and self-referential `replaced_by_session_id` on `auth_sessions`.
- PostgreSQL `FORCE ROW LEVEL SECURITY` policies bind tenant tables to `app.current_organisation_id`, self-membership discovery & `auth_sessions` to `app.current_user_id`, and invitation acceptance lookup to `app.current_invitation_token_hash`.
- Migration scripts: `npm run db:migrate:verify` validates lockfile, naming, SQL structure, and SHA-256 checksums without requiring a database; `npm run db:migrate:status` and `npm run db:migrate:apply` track applied migrations in `_localboost_schema_migrations` with advisory locking and checksum drift detection.

