# Firebase to Supabase migration foundation

Baseline: `bd6dcd89e4dd816ece1fd6bb1e8ce65f75ab1897`. Target: existing Paanagam Cloud project `dmazzhiyljwxwthkzsuv`, private `pbos` schema in Mumbai. One PostgreSQL database, two schemas; project-wide administrators remain privileged, so this is logical isolation, not separate physical databases. No live cutover or billing upgrade in this branch.

## Governing clean-start decision — 2026-12-15

The owner confirmed that Firebase contains no historical database data to retain and authorized proceeding without historical business-record import. This supersedes any export/import or historical reconciliation requirement below **for the empty opening baseline only**. No historical business record has been imported. Do not delete Firebase, rotate existing keys, or assume Firebase Auth, integration credentials, Storage, scheduled jobs, external providers, pending outboxes or existing SQL data are empty. Inspect those independently before retiring old writers. Do not copy credentials or automatically assign owner access.

Paanagam Cloud now has a private pbos.opening_scope record for the provisional organization key `paanagam`, internal outlet key `branch_valayapatty`, and existing public slug `valayapatty-namakkal`. The record remains pending and is not authorization or a live release. Confirm the identifier mapping against each application's existing runtime RBAC before using it. Start with zero historic balances, no fixture products, stock, bills, customer records, or fictitious opening journals. Enter only separately approved master data and actual measured opening stock or purchases, after authenticated owner provisioning. Preserve existing app roles, independent POS/PBOS WhatsApp, public menu and export contracts, and the full CI/device acceptance gates. Historical export is no longer a release blocker for the approved fresh opening. Source decommissioning and production traffic remain separate decisions.

## Actual dependency mapping

- Preserve the existing Prisma schema and Drizzle/Postgres paths; reconcile their overlapping models and actual SQL data before consolidation. Do not infer that existing Postgres data is empty.
- Replace `src/services/pbos-firestore-store.ts` through its PbosPersistenceAdapter contract; cover transaction semantics, typed timestamps, IDs, tenant scope, conflict and idempotency behavior. Replace `src/db/firestore-rest.ts` and Firebase Admin dependency after parity tests.
- Replace `src/lib/firebase.ts` native sign-in with Supabase Auth; preserve Google Business Profile and Google Drive OAuth independently of authentication, including scopes and token renewal.
- Keep Fastify IAM and granular membership/RBAC with deny precedence; map verified Firebase identities to explicit Supabase UUIDs without merging accounts by email alone.
- Retain the approved intelligence/navigation scope, integration registry, encrypted credentials and offline queues. Do not restore retired POS/finance/stock/recipe/staff UI modules. Retain legacy source archives until separately reviewed.
- POS analytics must use allowlisted, read-only contract; PBOS WhatsApp credentials and outbox remain separate. No direct writes to POS sales, stock or finance.

## Required migration order

1. Run `node scripts/firebase-dependency-inventory.mjs` against a pinned commit and retain the report privately. Review dynamic imports, CI, lockfiles, archived code, browser bundle, server bundle and deployment settings; pattern matching is not proof of absence.
2. Inventory actual source documents/subcollections, Firebase Auth identities, any Storage objects, scheduled jobs, environment variable names and integration dependencies. Use approved keyless source access; do not print secrets, export password material into chat or commit private snapshots. Capture IDs, types, timestamps, counts and canonical hashes; reconcile source state at a fixed snapshot. Distinguish source authentication from Google service OAuth.
3. Implement versioned relational migrations inside the private application schema, with tenant/outlet foreign keys, RLS and explicit narrowly scoped roles. No shared service_role key in clients, no public grants, no cross-app unrestricted credentials. Keep PBOS and POS separate even though they share auth infrastructure; use explicit application membership and outlet mapping. Do not expose raw archive tables or integration credentials through Data API.
4. Implement and test SQL adapter and native Supabase Auth, then switch only isolated test builds. Preserve offline queue schema and replay semantics. Firebase sessions cannot simply be treated as Supabase sessions; use reviewed identity mapping and reauthentication. Storage and notification replacements only where verified in inventory.
5. Dry-run export/import and reconcile row counts, document identity map, data hashes, money, lot quantities, references and auth mapping. No real customer messages, no synthetic production sales. Verify anonymous denial, cross-app denial, cross-tenant denial, atomic transactions and rollback. No migration of unreviewed credentials.
6. Run full CI, device/browser acceptance and end-to-end integration tests. Confirm backup/restore on target and budget. Free plan does not automatically provide equivalent production backup/PITR guarantees.
7. Cut over only after approved release gates: stop old writers, drain pending outboxes without duplicate dispatch, capture final delta, verify totals, switch explicit target and maintain rollback snapshot. Never dual-write uncoordinated ledgers. Retain Firebase resources and original keys through rollback acceptance. Remove runtime SDKs, workflows and active configuration only after all required functionality and dependency closure are verified; archive retention is separate.

## Reference guides

- https://supabase.com/kb/guides/migrate-from-firestore-data
- https://supabase.com/kb/guides/migrate-from-firebase-auth
- https://supabase.com/docs/guides/database/postgres/row-level-security

This foundation is an inventory and migration specification, not a completed application port. No production data, OAuth credentials, database grants or traffic have been changed.
