# Paanagam Business Intelligence / Localboostanalysis — INTEGRATIONS

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Boundaries
Exactly three product repositories: `baanusiv-ui/paanagam-ai-pos`, `baanusiv-ui/Paanagam-website-v2`, `baanusiv-ui/Localboostanalysis`. No new standalone Intelligence application. Preserve existing data, integrations and behavior outside the approved scope.

Owner intelligence, growth, marketing, CRM, reviews, analytics, AI recommendations, Make automations and approved POS/website integration. Target boundary excludes duplicate operational POS, finance, inventory/FIFO, recipe/SOP and staff modules. Legacy implementation remains in this tree; removal is separate scoped work, not part of documentation adoption.

`server.ts` mounts `/api/v1` CRM, content, social, data intelligence, reviews and public website routers; `/api/v1/pbos` growth, Make and marketing routers; `/api/public/pbos` public projections; `/integration/localboost/v1` integration router. Inspect middleware and handler schemas before modifying any endpoint.

Use explicit provider configuration, server-side secrets, signed or authenticated transport, replay prevention, durable idempotency and auditable delivery status. Validate actual configured endpoints, consent and approvals before live requests; do not create new external services or send real messages in testing. [Security specification](../security_spec.md), [readiness tracker](parity/PBOS_PRODUCTION_READINESS_TRACKER.md), [deployment reference](CLOUD_RUN_PRODUCTION_DEPLOYMENT.md), [POS integration audit](pos_integration_audit.md).
