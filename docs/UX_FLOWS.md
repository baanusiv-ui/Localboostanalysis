# Paanagam Business Intelligence / Localboostanalysis — UX FLOWS

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Content drafting

Content Studio is available under Social & Content Intelligence. Owner drafts are temporary and can be downloaded as UTF-8 text. Publishing is disabled.

## Critical journeys
Authorized owner → scoped dashboard → validated analytics → recommendations → approval → marketing action → audited outcome. POS/website projection → verify tenant/source → ingest idempotently → show freshness and unavailable states.

## States and acceptance
Every flow must specify loading, empty, success, validation error, forbidden, timeout and retry behavior where relevant. Keep interrupted work recoverable; avoid duplicate side effects. Exact screens and UI actions must be verified against components before edits.

## Energy Intelligence

Equipment Intelligence groups manual kWh readings by item and zone within the latest 100 equipment observations. A decrease prompts verification. Meter identity, interval and tariffs are unverified, so totals, savings and bills are unavailable.
