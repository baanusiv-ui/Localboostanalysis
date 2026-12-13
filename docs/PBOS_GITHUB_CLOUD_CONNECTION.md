# PBOS keyless Google Cloud connection

This PR adds a manual, read-only connectivity probe, not an automated deployment. It cannot fix Firebase browser referrers or authorize domains. Do not add long-lived service-account JSON keys or grant Owner/Editor. POS uses a different project and identity.

## Existing setup first
A Google Cloud administrator should inspect global workload identity pools and providers in project gen-lang-client-0958063085, and any existing GitHub federation service account. Reuse an existing appropriately scoped identity if its issuer, attribute mapping, condition and service-account binding have been verified. Set the non-secret repository variables PBOS_GCP_WIF_PROVIDER and PBOS_GCP_AUDIT_SA to the verified resource names if different from the defaults. No repository secrets are necessary.

## Proposed new setup if none exists
The following commands are for an authorized administrator only. They create a new identity restricted to the exact numeric GitHub owner and repository, main branch, manual event and workflow path. Inspect existing resources first; if any named resource exists, stop and verify rather than overwriting it. Enable required APIs only if approved. These commands change IAM, not deployment traffic.

```bash
PROJECT=gen-lang-client-0958063085
NUMBER=135557955895
POOL=pbos-github
PROVIDER=github-main
SA=pbos-github-audit
EMAIL="$SA@$PROJECT.iam.gserviceaccount.com"

gcloud iam workload-identity-pools list --project="$PROJECT" --location=global
gcloud iam service-accounts list --project="$PROJECT" --filter="email=$EMAIL"
# Review output and stop if an appropriate connection already exists.
```

For a new connection, after review:

```bash
set -e
gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com --project="$PROJECT"
gcloud iam workload-identity-pools create "$POOL" --project="$PROJECT" --location=global --display-name="PBOS GitHub"
gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" \
  --project="$PROJECT" --location=global --workload-identity-pool="$POOL" \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
  --attribute-condition="assertion.repository_owner_id=='332356229' && assertion.repository_id=='1466735985' && assertion.ref=='refs/heads/main' && assertion.event_name=='workflow_dispatch' && assertion.workflow_ref=='baanusiv-ui/Localboostanalysis/.github/workflows/pbos-gcp-connection.yml@refs/heads/main'"
gcloud iam service-accounts create "$SA" --project="$PROJECT" --display-name="PBOS GitHub read-only audit"
gcloud iam service-accounts add-iam-policy-binding "$EMAIL" --project="$PROJECT" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository_id/1466735985"
gcloud run services add-iam-policy-binding paanagaminteligence --project="$PROJECT" --region=asia-east1 \
  --member="serviceAccount:$EMAIL" --role=roles/run.viewer
```

If interrupted, inspect actual state before retrying. Do not broaden the provider trust condition. The probe reads only selected Cloud Run metadata; the IAM viewer role may permit reading additional service configuration, so do not share unfiltered API responses. No Secret Manager, Firebase data, API key administration, deployment write, or traffic permission is granted.

## Verification
After PR review/merge and Google Cloud authorization, manually dispatch PBOS Google Cloud connection check on main. The log must show successful authentication plus the latest ready revision and traffic distribution. A failed probe is not proof of a missing provider: check trust, IAM and API enablement. Never print tokens.

Future deployment access requires a separate approved service account and workflow, with scoped permissions, explicit production promotion approval and an independently verified rollback procedure. Cloud Run update permission can alter traffic; a workflow guard alone is not an IAM isolation boundary.

Reference: https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines
