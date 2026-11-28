#!/usr/bin/env bash
# Paanagam Intelligence — Standalone Google Cloud Run Production Deployment Script
# Reuses existing Firebase project (gen-lang-client-0958063085) & Firestore DB
# (ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7).
# Enforces scale-to-zero (min-instances=0) and STOPS before enabling billing automatically.

set -euo pipefail

PROJECT_ID="${GCP_PROJECT_ID:-gen-lang-client-0958063085}"
REGION="${GCP_REGION:-asia-south1}"
SERVICE_NAME="${CLOUD_RUN_SERVICE:-paanagam-intelligence}"

if ! command -v gcloud >/dev/null 2>&1; then
  echo "ERROR: gcloud CLI is not installed in this environment."
  echo "Install Google Cloud SDK or run this script from Google Cloud Shell."
  exit 1
fi

echo "==> Checking Google Cloud billing status for project: ${PROJECT_ID}"
BILLING_ENABLED="$(gcloud beta billing projects describe "${PROJECT_ID}" --format='value(billingEnabled)' 2>/dev/null || echo 'UNKNOWN')"
if [ "${BILLING_ENABLED}" != "True" ]; then
  echo "STOPPED: Billing is not confirmed enabled on project ${PROJECT_ID} (status: ${BILLING_ENABLED})."
  echo "Google Cloud Run requires an active billing account (even within the Always Free tier)."
  echo "Administrator approval is required before linking a billing account."
  echo "Link billing in Google Cloud Console -> Billing -> Project ${PROJECT_ID}, then re-run this script."
  exit 2
fi

echo "==> Deploying ${SERVICE_NAME} to Cloud Run (${REGION}) with scale-to-zero (min-instances=0)..."
gcloud run deploy "${SERVICE_NAME}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --source="." \
  --allow-unauthenticated \
  --port=8080 \
  --min-instances=0 \
  --max-instances=5 \
  --memory=512Mi \
  --cpu=1 \
  --cpu-throttling \
  --timeout=60 \
  --set-env-vars="NODE_ENV=production,AI_ENVIRONMENT=production,SINGLE_USER_EMAIL=psivakumar1974@gmail.com,PAANAGAM_WEBSITE_URL=https://96degree.co.in"

DEPLOYED_URL="$(gcloud run services describe "${SERVICE_NAME}" --project="${PROJECT_ID}" --region="${REGION}" --format='value(status.url)')"
echo "==> Deployed URL: ${DEPLOYED_URL}"

echo "==> Updating PRODUCTION_APP_URL and PAANAGAM_INTELLIGENCE_URL to actual deployed HTTPS URL..."
gcloud run services update "${SERVICE_NAME}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --update-env-vars="PRODUCTION_APP_URL=${DEPLOYED_URL},PAANAGAM_INTELLIGENCE_URL=${DEPLOYED_URL}"

echo "==> Running independent zero-cookie backend verification..."
node scripts/verify-production-endpoint.mjs "${DEPLOYED_URL}"

echo ""
echo "SUCCESS: Paanagam Intelligence deployed at ${DEPLOYED_URL}"
echo "Next steps:"
echo "  1. Bind secrets in Cloud Run (Secret Manager) without hardcoding:"
echo "     GEMINI_API_KEY, CREDENTIAL_ENCRYPTION_KEY, PAANAGAM_POS_SIGNING_KEY,"
echo "     PAANAGAM_WEBSITE_SIGNING_KEY, PAANAGAM_WEBSITE_SERVICE_TOKEN, PAANAGAM_SOP_SIGNING_KEY,"
echo "     GOOGLE_CLIENT_SECRET, META_APP_SECRET, WHATSAPP_ACCESS_TOKEN"
echo "  2. Set PAANAGAM_INTELLIGENCE_URL=${DEPLOYED_URL} on POS, Website, and SOP production services."
