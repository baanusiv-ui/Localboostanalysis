# Paanagam Cloud shared migration ledger

Canonical version-controlled copy of the 12 migrations already applied to Paanagam Cloud (dmazzhiyljwxwthkzsuv) through 20261215022436. Both POS and PBOS use this ledger. Do not maintain divergent migration histories. SQL was recovered from the database migration ledger, not inferred from application models. It includes private schemas, fresh-start scopes and disabled runtime roles. No credentials or business records are included.

These migrations are already applied; do not replay them against the existing project. Rehearse restore/rebuild in a separately authorized isolated target. Do not automatically apply from CI. Supabase-managed Auth schemas and extension prerequisites must be provided by that target. Runtime roles remain NOLOGIN. Real authentication, narrow runtime grants, business module conversion and owner acceptance remain outstanding. Future database changes must update this shared ledger and verify source/live history parity before release.

## Applied migration order

- 20261215004425: create_private_pos_and_pbos_schemas
- 20261215005029: auth_memberships_deny_by_default
- 20261215005151: private_auth_session_and_mfa_guard
- 20261215010147: private_firestore_snapshot_staging
- 20261215011457: pbos_scoped_intelligence_repository
- 20261215014939: pos_checkout_candidate_document_store
- 20261215015349: fix_pos_candidate_document_id_constraint
- 20261215020039: owner_approved_fresh_start_opening_scopes
- 20261215020639: pos_private_staff_invitation_workflow
- 20261215021919: isolated_disabled_pos_pbos_runtime_roles
- 20261215022205: harden_application_scope_and_invitation_integrity
- 20261215022436: pos_audited_staff_revocation

- 20261215023247: restricted_pos_pbos_candidate_exchange (13th applied migration; candidate exchange only)

- 20261215031050: candidate_hourly_sales_reconciliation (14th applied migration; optional hourly candidate aggregates)

- 20261218230951: candidate_economics_exchange (applied; optional reconciled economics extension, non-authoritative only)

Note: this repository's replay ledger is a partial record of hosted history; other POS/auth migrations also exist in the hosted migration ledger. Do not treat replay success as full hosted schema parity.

## Shared schema replay gate
The disposable PostgreSQL 17 CI replays the entire canonical ledger with synthetic Auth schema prerequisites and exercises both actual private membership resolvers, scope constraints, MFA, banned/deleted/unverified users, expired and removed sessions, and application-local revocation. It asserts that app runtime roles still cannot log in or read Auth tables or invoke the private resolvers. No hosted Auth state, runtime credentials, production grants or real users are used. Passing the replay is not a hosted Auth acceptance or an authorization to enable runtime logins.
