# Paanagam Business Intelligence / Localboostanalysis — TESTING

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Commands and tools
`npm ci`, `npm run lint` (TypeScript), `npm test` (Auth and Firestore emulator full regression), `npm run build`; focused scripts `test:pbos`, `test:scheduler`, `test:offline`, `test:emulator`, `test:ui` as relevant. Do not drop legacy coverage to make tests green.

## Coverage priorities
Authorized owner → scoped dashboard → validated analytics → recommendations → approval → marketing action → audited outcome. POS/website projection → verify tenant/source → ingest idempotently → show freshness and unavailable states.

Test valid and invalid inputs, unauthenticated and forbidden requests, cross-tenant access, provider failure, replay/concurrent duplicate events, and recovery. Add focused regression tests for fixes. Do not use production credentials or send real messages during tests.

## Release gate
Report commands, exit status, test counts, commit SHA and CI link. Mark skipped/unrun checks explicitly; do not equate historical green CI with current HEAD.

Reports & Alerts reads a seven-day IST sales window and prior comparison from the scoped POS exchange. CSV files preserve missing days as blank values. Alerts are shown in-app only.
