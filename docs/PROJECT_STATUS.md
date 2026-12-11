# Paanagam Business Intelligence / Localboostanalysis — PROJECT STATUS

> Updated 2026-12-09. Inspected main codebase and runtime configuration in the workspace. Descriptions reflect local verification only and do not certify live Cloud Run production deployment until GCP deployment and live Meta secrets are applied.

## Verified locally
- Google Business Profile OAuth2 client alignment (`316335710412-5gok8aj36uca0g106smka2g7kiu9f9m9.apps.googleusercontent.com`), stable production callback resolver (`/api/auth/google/callback`), multi-location selection (`POST /google/select-location`), hours/photos/menus sync & owner-approved hours update (`POST /google/profile/update`), and API quota telemetry (`GET /google/quota-status`) verified alongside existing GMB reviews, AI reply drafts, GBP posts, and competitor intelligence modules.
- Dual Meta & WhatsApp isolation config (`src/config/metaWhatsappConfig.ts`), `.env.example`, backend webhook/auth guards (`src/lib/whatsapp.ts`, `src/services/whatsapp-cloud-webhook.ts`, `src/services/whatsapp-service.ts`, `server.ts`), separated frontend panels (`MetaConnectionsModule`, `WhatsAppStatusCard`, `OneClickChannelConnections`), and automated regression suites updated and aligned.
- Preserved active Meta webhook URL (`https://96degree.co.in/api/webhooks/whatsapp`), POS webhook URL (`https://paanagampos-1000670241728.asia-southeast1.run.app/api/webhooks/whatsapp`), and permanent legal URLs (`https://96degree.co.in/privacy-policy.html`, `https://96degree.co.in/data-deletion.html`, `https://96degree.co.in/api/meta/data-deletion`) without modifying external repositories.

## Open production blockers & issues
- **Cloud Run & GitHub CI deployment**: `git`, `gh`, and `gcloud` CLIs are not present in this sandbox container, so pushing validated commits to `main`, checking GitHub Actions CI, and deploying the stable Cloud Run service in GCP project `628429809448` (`asia-east1`) remain pending execution from an authorized workstation or CI runner.
- **Server-side production secrets & stable URL**: Live production secrets (`GOOGLE_CLIENT_SECRET`, `META_APP_SECRET`, `META_ACCESS_TOKEN`, `WHATSAPP_META_APP_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `CREDENTIAL_ENCRYPTION_KEY`) and stable Cloud Run `APP_URL` / `PRODUCTION_APP_URL` / `META_REDIRECT_URI` / `WHATSAPP_WEBHOOK_URL` must be bound in Cloud Run Secret Manager / environment configuration before live GBP OAuth grants, Graph API calls, and OAuth callbacks can be certified end-to-end.
- Legacy POS/finance modules remain in this tree per `AGENTS.md`; removal is separate scoped work.

## Existing references
[Security specification](../security_spec.md), [readiness tracker](parity/PBOS_PRODUCTION_READINESS_TRACKER.md), [deployment reference](CLOUD_RUN_PRODUCTION_DEPLOYMENT.md), [POS integration audit](pos_integration_audit.md).
