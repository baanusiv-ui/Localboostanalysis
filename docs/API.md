# Paanagam Business Intelligence / Localboostanalysis — API

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Route inventory (not exhaustive)
`server.ts` mounts `/api/v1` CRM, content, social, data intelligence, reviews and public website routers; `/api/v1/pbos` growth, Make and marketing routers; `/api/public/pbos` public projections; `/integration/localboost/v1` integration router. Inspect middleware and handler schemas before modifying any endpoint.

## Contract rule
For each changed endpoint record method/path, auth and role/ownership, path/query/body types, response and errors, data writes, rate limits, idempotency, retry and tests. Treat handlers and integration tests as existing contract evidence. No undocumented breaking changes, inferred schemas or real external requests during tests.

## Google Business Profile content writer (added 2026-12-09)
Source: `src/routes/gbp-profile.ts`, `src/services/gbp-profile-updater.ts`. Tests: `tests/gbp-profile-updater.test.ts`.

| Method and path (under `/api/v1`) | Purpose | Writes to Google |
| --- | --- | --- |
| `GET /restaurants/:restaurantId/gbp-profile/suggestion` | Suggested pre-opening description and default hours (05:00–20:00) | No |
| `POST /restaurants/:restaurantId/gbp-profile/preview` | Validate `{ description?, hours? }`; returns payload and update mask | No |
| `POST /restaurants/:restaurantId/gbp-profile/apply` | Same body plus `"confirm": true`; PATCHes `locations/{id}` with `updateMask=profile.description,regularHours` | Only when `GBP_PROFILE_WRITES_ENABLED=true`; otherwise `simulated` |

- **Auth:** `requireAuth`, owner role, and restaurant ownership verified server-side. Unknown body fields are ignored.
- **Validation (422):** description at most 750 characters; no links, HTML or offers (offers belong in Google Posts); embargoed terms (pani puri, all spellings) rejected until 2026-12-27 IST; hours are 24h `HH:MM` with opening before closing.
- **Errors:** 400 missing `confirm`; 409 Google not connected or no location; 422 validation; 502 Google rejected the update (token redacted from the message).
- **Credentials:** the stored encrypted Google credential for the restaurant; the refresh token is exchanged for a fresh access token per apply. Uses `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
- **Audit:** each apply (success or failure) is logged as `gbp_profile_update` through the audit logging service.
- **Not covered yet:** profile categories, attributes and menu; a workspace-vault OAuth client override.
