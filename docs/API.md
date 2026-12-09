# Paanagam Business Intelligence / Localboostanalysis — API

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Route inventory (not exhaustive)
`server.ts` mounts `/api/v1` CRM, content, social, data intelligence, reviews and public website routers; `/api/v1/pbos` growth, Make and marketing routers; `/api/public/pbos` public projections; `/integration/localboost/v1` integration router. Inspect middleware and handler schemas before modifying any endpoint.

## Contract rule
For each changed endpoint record method/path, auth and role/ownership, path/query/body types, response and errors, data writes, rate limits, idempotency, retry and tests. Treat handlers and integration tests as existing contract evidence. No undocumented breaking changes, inferred schemas or real external requests during tests.
