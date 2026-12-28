# Paanagam Business Intelligence / Localboostanalysis — SECURITY

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Mandatory security policy
Deny by default. Authenticate and authorize server-side, enforce tenant/branch/owner scope from verified identity, never user-supplied roles. Keep private credentials server-only in approved secret stores; never commit .env values or print tokens. Validate input and output schemas, use parameterized SQL and safe Firestore query construction; reject unknown fields where appropriate. Restrict CORS, rate-limit sensitive endpoints, protect sessions, validate uploads, prevent SSRF and replay, verify webhook signatures, and redact logs/errors. Browser checks supplement but never replace backend enforcement.

## Existing evidence
[Security specification](../security_spec.md), [readiness tracker](parity/PBOS_PRODUCTION_READINESS_TRACKER.md), [deployment reference](CLOUD_RUN_PRODUCTION_DEPLOYMENT.md), [POS integration audit](pos_integration_audit.md).

`security_spec.md` describes an older single-owner email gate; current Firestore rules include owner claims and organization/restaurant ownership functions. Existing POS/finance routes and services conflict with target boundary; document and test dependencies before any future retirement. Current production parity unverified.

See [SECURITY_AUDIT.md](SECURITY_AUDIT.md) for required adversarial checks. No security certification is implied.

## PBOS owner sign-in update

The approved single-factor policy supersedes prior mandatory owner MFA for PBOS. A compromised owner password can now grant access to all PBOS owner features. Require the signed Supabase password or OAuth session, confirmed account and live scoped owner decision on every protected request. Never accept singleFactorVerified from request fields. The flag comes only from the separate PBOS owner lookup. The broker proof expires within 20 seconds and binds the actual assurance level. Authenticator enrollment and the existing AAL2 broker remain available. To withdraw AAL1 access, revoke execute on pbos.verify_single_factor_owner(uuid,uuid,bigint,bytea) from paanagam_pbos_runtime. Do not change POS grants.
