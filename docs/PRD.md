# Paanagam Business Intelligence / Localboostanalysis — PRD

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Product and users
Owner intelligence, growth, marketing, CRM, reviews, analytics, AI recommendations, native automations and approved POS/website integration. Target boundary excludes duplicate operational POS, finance, inventory/FIFO, recipe/SOP and staff modules. Legacy implementation remains in this tree; removal is separate scoped work, not part of documentation adoption.

Owner and authorized intelligence/marketing operators.

## User story and acceptance
Authorized owner → scoped dashboard → validated analytics → recommendations → approval → marketing action → audited outcome. POS/website projection → verify tenant/source → ingest idempotently → show freshness and unavailable states.

Success: critical journeys complete with correct authorization, accurate results, visible failures and no duplicate side effects. Quantitative targets are not yet approved.

## Non-goals
Exactly three product repositories: `baanusiv-ui/paanagam-ai-pos`, `baanusiv-ui/Paanagam-website-v2`, `baanusiv-ui/Localboostanalysis`. No new standalone Intelligence application. Preserve existing data, integrations and behavior outside the approved scope. No new stack, production migration or destructive cleanup without explicit scope. Document unresolved requirements instead of inventing them.
