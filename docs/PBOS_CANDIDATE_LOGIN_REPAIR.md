# One-time candidate V2 login repair

This workflow is manual, fixed to the V2 candidate and the previously identified V2 browser key resource, and requires an exact confirmation input. It makes no deployment or database changes. It preserves existing referrers and API targets; Firebase authorized domains are read then appended. Do not make concurrent console edits during execution. API key ETag protects the key update; Identity Platform domain list updates do not have an equivalent concurrency guard. A partial success can be safely retried after inspection.

## Administrator authorization (one-time, separate from audit)

The already working pbos-github-audit identity stays read-only. Do not reuse its pool for the write identity. This role has project-level key/config get and update permissions, not field-level IAM enforcement; the fixed workflow limits actual operations. The project grant expires automatically after 30 minutes. Do not grant Owner/Editor or key-string retrieval. Before creating resources verify the names are unused; if they already exist inspect them rather than replacing them.

Run only after the PR has passed CI and merged:

```bash
(
set -euo pipefail
PROJECT=gen-lang-client-0958063085
NUMBER=135557955895
POOL=pbos-login-repair
SA=pbos-login-repair
EMAIL="$SA@$PROJECT.iam.gserviceaccount.com"
gcloud iam workload-identity-pools create "$POOL" --project="$PROJECT" --location=global --display-name="PBOS temporary login repair"
gcloud iam workload-identity-pools providers create-oidc github-main \
  --project="$PROJECT" --location=global --workload-identity-pool="$POOL" \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
  --attribute-condition="assertion.repository_owner_id=='332356229' && assertion.repository_id=='1466735985' && assertion.ref=='refs/heads/main' && assertion.event_name=='workflow_dispatch' && assertion.workflow_ref=='baanusiv-ui/Localboostanalysis/.github/workflows/pbos-candidate-login-repair.yml@refs/heads/main'"
gcloud iam service-accounts create "$SA" --project="$PROJECT" --display-name="PBOS temporary login repair"
gcloud iam service-accounts add-iam-policy-binding "$EMAIL" --project="$PROJECT" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository_id/1466735985"
gcloud iam roles create pbosCandidateLoginRepair --project="$PROJECT" --title="PBOS temporary login repair" --stage=GA \
  --permissions=apikeys.keys.get,apikeys.keys.update,serviceusage.operations.get,firebaseauth.configs.get,firebaseauth.configs.update
EXPIRY=$(date -u -d '+30 minutes' +%Y-%m-%dT%H:%M:%SZ)
gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$EMAIL" \
  --role="projects/$PROJECT/roles/pbosCandidateLoginRepair" \
  --condition="expression=request.time < timestamp('$EXPIRY'),title=pbos-temporary-login-repair"
echo "TEMPORARY REPAIR ACCESS AUTHORIZED UNTIL $EXPIRY"
)
```

Dispatch the workflow on main with confirmation AUTHORIZE-CANDIDATE-V2. Verify both messages and then owner login in browser. Expiry ends the role grant; for immediate revocation remove the exact conditional binding or disable the dedicated repair service account. Do not reuse the role for deployment; no POS permissions are involved. Do not print token or unfiltered API responses.

References: https://docs.cloud.google.com/api-keys/docs/access-control and https://docs.cloud.google.com/identity-platform/docs/reference/rest/v2/projects/updateConfig
