# Paanagam Business Intelligence / Localboostanalysis — INTEGRATIONS

> Updated 2026-12-09 for dual-app Meta & WhatsApp Cloud configuration. Descriptions match inspected source (`src/config/metaWhatsappConfig.ts`, `src/lib/whatsapp.ts`, `src/services/whatsapp-cloud-webhook.ts`, `server.ts`).

## Boundaries
Exactly three product repositories: `baanusiv-ui/paanagam-ai-pos`, `baanusiv-ui/Paanagam-website-v2`, `baanusiv-ui/Localboostanalysis`. No new standalone Intelligence application. Preserve existing data, integrations and behavior outside the approved scope.

Owner intelligence, growth, marketing, CRM, reviews, analytics, AI recommendations, native automations and approved POS/website integration. Target boundary excludes duplicate operational POS, finance, inventory/FIFO, recipe/SOP and staff modules. Legacy implementation remains in this tree; removal is separate scoped work, not part of documentation adoption.

`server.ts` mounts `/api/v1` CRM, content, social, data intelligence, reviews and public website routers; `/api/v1/pbos` growth and marketing routers; `/api/public/pbos` public projections; `/integration/localboost/v1` integration router. Inspect middleware and handler schemas before modifying any endpoint.

## Dual Meta Application Separation (Strict Isolation)
Two independent Meta applications are configured with separate secrets, tokens, and diagnostic endpoints (`src/config/metaWhatsappConfig.ts`):

1. **App 1 — Namakkal Market — Meta (Facebook, Instagram, Ads & Analytics)**
   - `META_APP_ID` / `VITE_META_APP_ID`: `29188659877407279`
   - `META_CONFIG_ID` (Facebook Login for Business): `1445505124333564`
   - `META_BUSINESS_ID`: `5650861795028175`
   - `FACEBOOK_PAGE_ID`: `1317192611485832` (`நாமக்கல் உழவர் சந்தை`)
   - `INSTAGRAM_BUSINESS_ACCOUNT_ID`: `17841407419997469` (`@namakkal_ulavar_santhai`)
   - `META_SYSTEM_USER_ID`: `61596452710184`
   - Server-side secrets: `META_APP_SECRET`, `META_ACCESS_TOKEN`
   - Auto-discovers authorized Ad Account ID via `/me/adaccounts` and `${META_BUSINESS_ID}/owned_ad_accounts`.

2. **App 2 — Paanagam Messaging — WhatsApp Business Cloud API**
   - `WHATSAPP_META_APP_ID`: `2778182889262054`
   - `WHATSAPP_BUSINESS_PORTFOLIO_ID`: `1220162205109484`
   - `WHATSAPP_BUSINESS_ACCOUNT_ID` / `WHATSAPP_WABA_ID`: `1153607770460877`
   - `WHATSAPP_PHONE_NUMBER_ID`: `1538899789298059`
   - `WHATSAPP_DISPLAY_NUMBER`: `+91 94887 13616`
   - `WHATSAPP_SYSTEM_USER_ID`: `61597050691112`
   - `WHATSAPP_GRAPH_API_VERSION`: `v27.0` (`verifyWhatsappGraphApiVersionCompatibility` checks live Graph compatibility)
   - Server-side secrets: `WHATSAPP_META_APP_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
   - **Isolation invariant**: `resolveWhatsappAppSecret` and WhatsApp HMAC verification never fall back to `META_APP_SECRET`. Obsolete asset IDs (`1141437475556104`, `1712639070205380`, `102421852745880`, `2120765425218505`, `659350459843324`, `779454168588200`, `1353107624562971`) are actively blocked in config resolvers, webhook ingestion, and `MetaIdentityGuard`.

## WhatsApp Webhook Forwarding Contract & Deduplication
- **Preserved Meta Callback**: `https://96degree.co.in/api/webhooks/whatsapp` (App `2778182889262054`; subscribed fields: `messages`, `message_template_status_update`, `message_template_quality_update`). Localboost must not overwrite or disable the website webhook or POS (`https://paanagampos-1000670241728.asia-southeast1.run.app/api/webhooks/whatsapp`).
- **Topology**: `Meta -> Paanagam Website webhook -> authorized routing to Localboost (<stable-production-url>/api/webhooks/whatsapp) and POS`.
- **Auth modes accepted by `verifyLocalboostWhatsappWebhookRequest`**:
  1. Preserved `X-Hub-Signature-256` verified strictly against `WHATSAPP_META_APP_SECRET`.
  2. Authenticated Website internal forwarding (`x-paanagam-app: website`, `x-paanagam-token`, `x-paanagam-timestamp`, `x-paanagam-nonce`, `x-paanagam-signature` backed by `PAANAGAM_WEBSITE_SIGNING_KEY` and durable anti-replay nonce storage).
- **Duplicate Suppression**: Respects `websiteAutoReplySent` (prevents duplicate auto-replies when Website already answered) and `receiptHandledByPos` (prevents duplicate receipt dispatches), plus bounded `wamid` deduplication and delivery reconciliation into `pbosReceiptOutbox`.

## Permanent Legal URLs (Both Meta Apps)
- Privacy Policy: `https://96degree.co.in/privacy-policy.html`
- Data Deletion Instructions: `https://96degree.co.in/data-deletion.html`
- Data Deletion Callback: `https://96degree.co.in/api/meta/data-deletion` (Localboost also implements `POST /api/meta/data-deletion` verifying `signed_request` against both `META_APP_SECRET` and `WHATSAPP_META_APP_SECRET`).

## Google Business Profile Integration (`src/lib/google-oauth.ts`, `src/services/gbp-sync-manager.ts`, `server.ts`)
- **OAuth Client Configuration**: `GOOGLE_CLIENT_ID` / `VITE_GOOGLE_CLIENT_ID` configured to `316335710412-5gok8aj36uca0g106smka2g7kiu9f9m9.apps.googleusercontent.com`; `GOOGLE_CLIENT_SECRET` stored strictly server-side (never bundled into client assets or returned in public status JSON).
- **Callback & Origin Guard**: Uses `/api/auth/google/callback` with CSRF single-use state (`createGoogleOAuthState` / `consumeGoogleOAuthState`), AES-256-GCM encrypted refresh token storage in Firestore `restaurants/{id}/credentials/google_business`, proactive token refresh, and production hostname normalization (`isProductionStableOrigin`, `isRevisionSpecificCloudRunHost`) preferring `PRODUCTION_APP_URL` / stable `APP_URL` over dev/preview/revision `*---*.run.app` origins.
- **Data Synchronization & Owner Controls**: Discovers GBP accounts/locations, persists active storefront selection (`POST /google/select-location`), syncs regular/special hours, photos (`v4/media`), menus (`v4/foodMenus`), Search/Maps performance insights, reviews + AI reply drafts, and GBP local posts with strict hourly scheduler quota protection and explicit `ownerApproved: true` gate for publishing profile hours (`POST /google/profile/update`).

Use explicit provider configuration, server-side secrets, signed or authenticated transport, replay prevention, durable idempotency and auditable delivery status. Validate actual configured endpoints, consent and approvals before live requests; do not create new external services or send real messages in testing. [Security specification](../security_spec.md), [readiness tracker](parity/PBOS_PRODUCTION_READINESS_TRACKER.md), [deployment reference](CLOUD_RUN_PRODUCTION_DEPLOYMENT.md), [POS integration audit](pos_integration_audit.md).

## Executive Dashboard — outstanding data dependencies (2026-12-18)
Not shown because the data does not exist in the current payload (never estimated): Meta (Instagram/Facebook) reach and engagement; Google Business Profile historical metrics; campaign-to-sale attribution; unique customer counts (not additive across days or batches); camera- or door-counter-based footfall; an explicit POS connection record (POS state is derived from exchange rows); zero-order rows for closed days (required for 30/90-day period comparisons).

### Executive Dashboard — missing Supabase data adapters (2026-12-18)
The Supabase candidate only exposes the read-only POS daily exchange (`/api/candidate/pos-exchange/daily`) and per-collection record counts. Still needed before the dashboard can show these (none are estimated; each renders Not connected / not available): Google Business Profile profile and history; Instagram/Facebook reach and engagement; WhatsApp conversation counts; reviews, ratings and sentiment; campaign and scheduled-post counts; AI Advisor recommendations; an alerts feed; campaign-to-sale attribution; unique customers; camera/door-counter footfall; a POS range read (30/90-day periods currently cost one request per day, so 90 days is not offered); a POS connection record; zero-order rows for closed days.

### Owner WhatsApp workspace (Supabase Customers)
Use Check latest inbox. Filters count conversations in the signed sample and retain the full sampled thread. Review the relevant message first. Only eligible replies show the editor. Draft with AI needs an already available browser LanguageModel and uses a fixed topic only. Tamil and English templates and manual typing work without it. Review reply previews the text. Approve and send invokes the existing service endpoint. Never retry unknown outcomes.
POS coverage and storefront availability are aggregate checks. Website registrations use separate admin authentication. Never join on masked digits.
