# Paanagam Ecosystem — Standalone Google Cloud Run Production Deployment Guide

Current PBOS parity work is not production-ready. This legacy deployment reference
does not authorize deployment or creation of separate applications. Complete the
canonical parity and operational acceptance gates in docs/parity before cutover.

Production credential encryption and decryption require a durable server-only
`CREDENTIAL_ENCRYPTION_KEY` (or `CREDENTIAL_VAULT_SECRET`). There is no production
local-file or temporary-key fallback. Preserve the exact existing secret across
restarts and upgrades. If migrating credentials previously encrypted with a local
`.vault_key`, securely provision that same value through the approved secret
store before access; do not print, commit or replace it with a newly generated key.
This is configuration guidance, not a live migration performed by this change.

## Why Standalone Cloud Run Deployment Is Required

AI Studio development (`ais-dev-*.run.app`) and shared preview (`ais-pre-*.run.app`) URLs sit behind an interactive browser cookie gate (`HTTP 302 -> /__cookie_check.html`). Backend-to-backend requests without browser cookies cannot pass that proxy.

Deploying each of the four existing apps to standalone Google Cloud Run (`--allow-unauthenticated` at the Google ingress layer while preserving HMAC-SHA256, `X-Paanagam-Token`, replay nonces, and Firebase Auth inside the Express app) removes the browser cookie gate without weakening application security.

## Authoritative Firebase Projects & Databases (Reused — Do NOT Create New Projects)

| Application | Identity | Firebase / GCP Project ID | Firestore Database ID |
| --- | --- | --- | --- |
| Paanagam Intelligence | `paanagam-intelligence` | `gen-lang-client-0958063085` | `ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7` |
| Paanagam POS | `paanagam-pos` (`paanagam-ai-pos`) | `cryptic-form-279508` | `ai-studio-fe1fa3f9-6c42-491a-9794-17c6c0726ae3` |
| Paanagam Website | `paanagam-website` | `gen-lang-client-0158762190` | `ai-studio-cf7da1e1-7700-40d2-bc10-3afa6ecc57e6` |
| Paanagam SOP | `paanagam-sop` | `gen-lang-client-0812588564` | `(default)` |

## Billing Requirement & Cost Estimate (Scale-to-Zero)

- **Billing Prerequisite**: Google Cloud requires a billing account to be linked to each GCP project before activating Cloud Run (`run.googleapis.com`), Cloud Build (`cloudbuild.googleapis.com`), and Artifact Registry (`artifactregistry.googleapis.com`). No billing or paid services were enabled automatically.
- **Scale-to-Zero Configuration**: `min-instances=0`, `max-instances=5`, `512Mi` RAM, `1` vCPU, `--cpu-throttling` (CPU allocated only during request handling).
- **Estimated Monthly Hosting Cost (Single Café Ecosystem)**:
  - **Google Cloud Run Always Free Tier (per billing account / month)**: 2,000,000 requests, 180,000 vCPU-seconds, 360,000 GiB-seconds.
  - **Typical Paanagam Café volume** (~10k–60k requests/month across all 4 apps): **$0.00 / month** within Cloud Run free tier.
  - **Artifact Registry & Cloud Build**: First 0.5 GB container storage and 120 build-minutes/day are free; prune old images periodically to stay at **$0.00 / month** (or < $0.10/GB/month if keeping multiple older images).
  - **Cold-Start Handling**: Outbound cross-app delivery in `src/services/data-routing-engine.ts` automatically retries transient `502`/`503`/`504`/timeout responses up to 3 attempts with fresh nonces and identical `idempotencyKey`, avoiding paid `min-instances=1`.

## Step-by-Step Deployment (Run from Google Cloud Shell or Admin Workstation)

### 1. Deploy Paanagam Intelligence

```bash
chmod +x scripts/deploy-cloudrun.sh
./scripts/deploy-cloudrun.sh
```

The script automatically checks billing status first (stopping if unlinked), deploys `paanagam-intelligence` with `--min-instances=0 --allow-unauthenticated`, sets `PRODUCTION_APP_URL` and `PAANAGAM_INTELLIGENCE_URL` to the actual deployed HTTPS URL, and runs `scripts/verify-production-endpoint.mjs`.

### 2. Bind Server Secrets via Google Secret Manager (Never Hardcode)

Configure these server-only environment variables / Secret Manager bindings on `paanagam-intelligence`:
- `GEMINI_API_KEY`
- `CREDENTIAL_ENCRYPTION_KEY`
- `PAANAGAM_POS_SIGNING_KEY`
- `PAANAGAM_WEBSITE_SIGNING_KEY`
- `PAANAGAM_WEBSITE_SERVICE_TOKEN`
- `PAANAGAM_SOP_SIGNING_KEY`
- `GOOGLE_CLIENT_SECRET`
- `META_APP_SECRET`
- `WHATSAPP_ACCESS_TOKEN`

### 3. Deploy POS, Website, and SOP & Point to Live Intelligence URL

On each spoke app's Cloud Run deployment (`min-instances=0`, `--allow-unauthenticated`):
- Set `PRODUCTION_APP_URL` to that spoke's actual deployed Cloud Run HTTPS URL (or custom domain such as `https://96degree.co.in` for Website).
- Set `PAANAGAM_INTELLIGENCE_URL` to Intelligence's actual deployed Cloud Run HTTPS URL.
- Set the matching app-scoped signing key (`PAANAGAM_POS_SIGNING_KEY`, `PAANAGAM_WEBSITE_SIGNING_KEY` + `PAANAGAM_WEBSITE_SERVICE_TOKEN`, or `PAANAGAM_SOP_SIGNING_KEY`).

### 4. Website Persistence Migration Checklist (Requirement 15)

Because Cloud Run container filesystems are ephemeral across scale-to-zero restarts, verify inside the separate `paanagam-website` repository (`gen-lang-client-0158762190` / `ai-studio-cf7da1e1-7700-40d2-bc10-3afa6ecc57e6`) before cutover:
1. Export any existing SQLite rows (`orders`, `integration_outbox`, `catalogue_cache`) to a timestamped backup.
2. Migrate and upsert all `orders` and pending `integration_outbox` entries into Firestore database `ai-studio-cf7da1e1-7700-40d2-bc10-3afa6ecc57e6` using deterministic document IDs (`orderId` / `idempotencyKey`) to prevent duplicates.
3. Reconcile record counts before switching Website runtime writes exclusively to Firestore, then verify survival across a full Cloud Run container restart.

## Independent Verification Command (Zero Browser Cookies)

```bash
node scripts/verify-production-endpoint.mjs https://<ACTUAL_CLOUD_RUN_URL>
```

To include signed registration, heartbeat, and synthetic event acknowledgment verification:

```bash
VERIFY_APP_KEY=pos \
VERIFY_SIGNING_KEY="<YOUR_POS_SIGNING_KEY>" \
VERIFY_REGISTER_URL="https://<ACTUAL_POS_URL>" \
node scripts/verify-production-endpoint.mjs https://<ACTUAL_CLOUD_RUN_URL>
```
