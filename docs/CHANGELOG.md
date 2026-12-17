# Paanagam Business Intelligence / Localboostanalysis — CHANGELOG

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## 2026-12-09 — Google Business Profile Production Integration
- Configured `GOOGLE_CLIENT_ID` / `VITE_GOOGLE_CLIENT_ID` (`316335710412-5gok8aj36uca0g106smka2g7kiu9f9m9.apps.googleusercontent.com`) and enforced stable production Cloud Run callback resolution (`/api/auth/google/callback`, rejecting revision-specific `*---*.run.app` and dev/preview hosts in production when `PRODUCTION_APP_URL` / `CUSTOM_DOMAIN_URL` / stable `APP_URL` is set).
- Extended GBP sync (`server.ts`, `src/lib/api.ts`) to capture `regularHours`, `specialHours`, photos (`v4/media`), and menus (`v4/foodMenus`) with API quota & cache telemetry (`GET /google/quota-status`, `GbpSyncManager.getQuotaAndCacheTelemetry()`).
- Added persisted multi-location selection (`POST /google/select-location`), owner-approved hours publishing (`POST /google/profile/update` requiring `ownerApproved === true`), and unified Connect / Reconnect / Test Connection / Switch Location controls across `SmartGmbConnectionPanel`, `MasterConnectedServicesModule`, and `VisibilityAndReputation`.
- Preserved Namakkal Market Meta (`29188659877407279`) and Paanagam Messaging WhatsApp (`2778182889262054`) configurations unmodified.

## 2026-12-09 — Dual Meta & WhatsApp Production Configuration
- Added centralized dual-app isolation module `src/config/metaWhatsappConfig.ts` separating Namakkal Market Meta (`29188659877407279`, Business Login Config `1445505124333564`, Business `5650861795028175`, FB `1317192611485832`, IG `17841407419997469`) from Paanagam Messaging WhatsApp (`2778182889262054`, Portfolio `1220162205109484`, WABA `1153607770460877`, Phone `1538899789298059`, `+91 94887 13616`, Graph `v27.0`).
- Blocked obsolete Meta/WhatsApp IDs (`1141437475556104`, `1712639070205380`, `102421852745880`, `2120765425218505`, `659350459843324`, `779454168588200`, `1353107624562971`) across backend resolvers, webhook guards, seed migration, frontend cards, and tests.
- Enforced strict cross-app secret isolation (`resolveWhatsappAppSecret` never reads `META_APP_SECRET`), added Graph API `v27.0` compatibility probe, Ad Account auto-discovery, dual-app `/api/meta/data-deletion` `signed_request` verification, and Website -> Localboost `/api/webhooks/whatsapp` forwarding support preserving `https://96degree.co.in/api/webhooks/whatsapp`.
- Separated frontend dashboards into distinct Namakkal Market — Meta (`MetaConnectionsModule`) and Paanagam Messaging — WhatsApp (`WhatsAppStatusCard`, `OneClickChannelConnections`) panels.

## 2026-12-17 — Executive Dashboard upgrade (branch `claude/pbos-executive-dashboard`)
- Added `src/lib/executiveDashboard.ts` (IST business day, INR, period comparison, health score, alerts, POS/source states) and `src/components/executive/ExecutiveOverview.tsx` (mobile-first, light/dark), mounted on the `overview` sub-tab of `MasterDashboardModule`.
- Added `not_connected` to `DataState` and `DataStateChip`. Missing figures render as "Not available", never zero.
- `/master/dashboard` now passes `hourlyOrders` through on `posSalesSummaries` (additive; only when every batch reports them). No new service, no writes, no Firebase additions.
- Removed from the overview as duplicates: the legacy "POS Sales Intelligence" block, the source chip list, and the AI Recommendations / Priority Alerts grid (superseded by the new equivalents; the Alerts sub-tab is unchanged). Growth scorecard moved into a disclosure.
- Backend dependencies not available in the current payload (documented, not invented): Instagram/Facebook reach and engagement, Google Business Profile time series, campaign-to-sale conversion attribution, unique customers (not additive across batches), an explicit POS connection record (POS state is derived from exchange rows).
- Tests: `npm run test:executive`.

## 2026-12-18 — Executive Dashboard on the standalone Supabase candidate (PR #90)
- `ExecutiveOverview` is now served by the Supabase candidate: `src/supabase-candidate.tsx` -> `RetainedSections.tsx` (default "Executive Dashboard" section) -> new `SupabaseExecutiveDashboard`. It renders only for a verified OWNER session at `aal2` (Supabase auth, owner MFA and membership are enforced by the existing `/api/candidate/session` and exchange router); every request carries the Supabase access token.
- Data comes only from the approved read-only POS exchange (`GET /api/candidate/pos-exchange/daily`), one IST day per request, mapped by `src/lib/executivePosExchange.ts` (paise to INR, bills to orders, hourly bills to Hourly transactions). Candidate snapshots are non-authoritative; the dashboard says so. Missing snapshots and failed reads stay missing, never zero. No new backend service, route or repository.
- Offered periods: Today, 7 and 30 days (90 days would need about 180 requests; a range read is a documented dependency).
- Not adapted in the candidate, shown as Not connected / not available: Google Business Profile, Instagram, Facebook, WhatsApp, reviews and sentiment, marketing counts, AI recommendations, alerts feed.
- The Executive Dashboard runtime has no Firebase, Firestore or legacy API import (`PosSalesSummary` now lives in `executiveDashboard.ts`; `ExecutiveOverview` counts accept null). The legacy `MasterDashboardModule` path is unchanged for other consumers.
- Tests: `tests/executive-dashboard-supabase.test.ts` (real exchange router, MFA/role/outlet denial, missing vs failed days), `tests/executive-dashboard-supabase-graph.test.ts` (esbuild graph guard), `tests/ui/supabase-executive-dashboard.test.tsx`.

## 2026-12-18 — Executive Dashboard corrections (PR #90)
- CI fix: `ExecutiveOverview` now wraps its daily-sales table in the existing `ResponsiveTableContainer` (`tests/responsive-table-scroll.test.ts` unchanged).
- Calculations: N-day periods are the N most recent completed IST days; Today is provisional and never compared. Comparisons need a POS row for every day in both periods, otherwise deltas are withheld with a coverage note. Rows with invalid or future dates, bad numbers, or missing/invalid/future `syncedAt` are excluded and disclosed. Unique customers are no longer shown. Hourly data is labelled "Hourly transactions" (footfall is Not connected), validated (no duplicate hours, integer counts, sum <= orders) and flagged complete only when it reconciles with order counts. The health score needs >= 2 business pillars, >= 5 rated reviews and verified, comparable sales.
- Freshness: `parseSyncTimestamp` rejects invalid or future (> 5 min skew) timestamps; POS state derives from sales rows only, so fresh telemetry can no longer validate stale sales.
- Outlet isolation: `MasterDashboardModule` withholds data not loaded for the current outlet; loading hides figures; a failed refresh downgrades Verified to Stale with a banner.
- Navigation/RBAC: drill-downs target direct registry routes (no retired modules) and are hidden when `canAccessPbosRoute` denies. Single period control (page toolbar). AI insights are badged "AI-generated"; alerts and actions are labelled rule-based.
- `/master/dashboard` remains read-only; it now validates dates, hourly keys and batch timestamps.
- Outstanding dependencies: Meta reach/engagement, GBP historical metrics, campaign-to-sale attribution, unique customer counts, camera/door-counter footfall, an explicit POS connection record, and zero-order rows for closed days (without them 30/90-day comparisons are always withheld).

## 2026-12-09 — Production cache recovery & Executive Dashboard 7-day demand forecast
- Hardened `vite.config.ts` Workbox settings (`skipWaiting`, `clientsClaim`, `cleanupOutdatedCaches`, expanded `navigateFallbackDenylist` for `/assets/`, `/auth/`, `/webhook`) and `server.ts` production static headers (`no-store` on HTML/SW/manifest, `404` on missing `/assets/*` chunks).
- Added shared `src/lib/bundleRecovery.ts` stale-chunk & Service Worker cache recovery wired into `src/main.tsx` and `src/components/ErrorBoundary.tsx`.
- Added verified `posSalesSummaries` aggregation (from `posSalesSummaries`, completed PBOS orders, and live POS telemetry) to `/api/v1/restaurants/:restaurantId/master/dashboard` and mounted the Recharts `DemandForecastChart` on the Executive Dashboard (`MasterDashboardModule`).

## 2026-12-09 — Blueprint baseline
Documentation-only addition based on inspected main and the supplied Vibe Coding Blueprint. Existing docs, application source, workflows, database rules, migrations and secrets preserved. No tests or live deployment verified by this documentation entry. Record future change summaries with commit, validation, and migration/rollback notes.
