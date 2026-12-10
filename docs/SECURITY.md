# Paanagam Business Intelligence / Localboostanalysis — SECURITY

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Mandatory security policy
Deny by default. Authenticate and authorize server-side, enforce tenant/branch/owner scope from verified identity, never user-supplied roles. Keep private credentials server-only in approved secret stores; never commit .env values or print tokens. Validate input and output schemas, use parameterized SQL and safe Firestore query construction; reject unknown fields where appropriate. Restrict CORS, rate-limit sensitive endpoints, protect sessions, validate uploads, prevent SSRF and replay, verify webhook signatures, and redact logs/errors. Browser checks supplement but never replace backend enforcement.

## Existing evidence
[Security specification](../security_spec.md), [readiness tracker](parity/PBOS_PRODUCTION_READINESS_TRACKER.md), [deployment reference](CLOUD_RUN_PRODUCTION_DEPLOYMENT.md), [POS integration audit](pos_integration_audit.md).

`security_spec.md` describes an older single-owner email gate; current Firestore rules include owner claims and organization/restaurant ownership functions. Existing POS/finance routes and services conflict with target boundary; document and test dependencies before any future retirement. Current production parity unverified.

See [SECURITY_AUDIT.md](SECURITY_AUDIT.md) for required adversarial checks. No security certification is implied.

Firestore REST read caches and in-flight requests are scoped to the resource and a hash of the exact bearer token. Writes invalidate affected entries across bearer scopes. The adapter keeps bounded snapshots in memory and no longer uses the shared temporary-file cache. A quota fallback requires a snapshot from the same bearer scope within 30 seconds of its cache expiry.

Protected requests require Firebase session revocation verification. If the Firebase Admin identity lacks permission or the verification service is unavailable, the API denies access and returns HTTP 503. Check that permission in the target environment before release.

`/api/health/ready` checks the configured Firestore database and the Firebase Auth user lookup needed for revocation verification. It returns HTTP 503 when either read-only Admin SDK probe fails or times out, HTTP 200 with `degraded` when optional AI providers are unconfigured, and HTTP 200 with `ready` when both probes succeed and at least one AI provider is configured. Optional provider configuration is reported separately from live provider availability.
