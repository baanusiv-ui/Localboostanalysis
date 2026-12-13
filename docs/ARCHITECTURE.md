# Paanagam Business Intelligence / Localboostanalysis — ARCHITECTURE

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Observed stack
React, Vite, TypeScript, Express (`server.ts`), Firebase/Firestore, PostgreSQL/Drizzle (`src/db`); `src/routes` and `src/services` contain domain integrations.

## Boundaries
Owner intelligence, growth, marketing, CRM, reviews, analytics, AI recommendations, native automations and approved POS/website integration. Target boundary excludes duplicate operational POS, finance, inventory/FIFO, recipe/SOP and staff modules. Legacy implementation remains in this tree; removal is separate scoped work, not part of documentation adoption.

Exactly three product repositories: `baanusiv-ui/paanagam-ai-pos`, `baanusiv-ui/Paanagam-website-v2`, `baanusiv-ui/Localboostanalysis`. No new standalone Intelligence application. Preserve existing data, integrations and behavior outside the approved scope.

## Logical flow
UI → validated API/service → authorized persistence or external integration → sanitized response. Verify auth at server boundaries and ownership at data access. Public surfaces consume allowlisted projections only. Use existing service abstractions; no new direct privileged client access.

## Failure behavior
Fail closed on auth/configuration errors; show unavailable or stale data explicitly; bound retries and preserve idempotency. Record decisions and tradeoffs before changing interfaces.

[Security specification](../security_spec.md), [readiness tracker](parity/PBOS_PRODUCTION_READINESS_TRACKER.md), [deployment reference](CLOUD_RUN_PRODUCTION_DEPLOYMENT.md), [POS integration audit](pos_integration_audit.md).
