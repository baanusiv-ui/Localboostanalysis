#!/usr/bin/env bash
# Owner-operated one-time bridge. Never logs or persists the browser key.
set -euo pipefail
set +x
PROJECT=gen-lang-client-0958063085
KEY_RESOURCE=324b8943-23a2-44be-97dc-cf7078b0cb11
REPO=baanusiv-ui/Localboostanalysis
ENVIRONMENT=pbos-candidate
SECRET=PBOS_CANDIDATE_BROWSER_KEY_V2
command -v gcloud >/dev/null
command -v gh >/dev/null
command -v python3 >/dev/null
gh auth status --hostname github.com >/dev/null 2>&1 || { echo "GitHub CLI authentication required for the approved owner account."; exit 1; }
# Confirm the numeric repository identity and existing environment, never create it implicitly.
test "$(gh api "repos/$REPO" --jq .id)" = 1466735985
test "$(gh api "repos/$REPO/environments/$ENVIRONMENT" --jq .name)" = "$ENVIRONMENT"
# Validate the metadata on exactly the reviewed V2 resource, without listing other keys.
gcloud services api-keys describe "$KEY_RESOURCE" --project="$PROJECT" --format=json |
python3 -c '
import json, sys
data=json.load(sys.stdin)
expected="projects/135557955895/locations/global/keys/324b8943-23a2-44be-97dc-cf7078b0cb11"
assert data.get("name")==expected, "Unexpected key resource"
r=data.get("restrictions", {})
refs=r.get("browserKeyRestrictions", {}).get("allowedReferrers", [])
assert refs and all(isinstance(x,str) and x.startswith("https://") and "*" not in x.split("/")[2] for x in refs), "Browser restrictions missing or broad"
targets={x.get("service") for x in r.get("apiTargets", [])}
assert targets=={"identitytoolkit.googleapis.com","securetoken.googleapis.com","firestore.googleapis.com","firebaseinstallations.googleapis.com"}, "Unexpected API allowlist"
print("Exact restricted V2 key metadata verified.")
'
# Capture only in memory, check shape without printing it, then pipe over the authenticated GitHub CLI.
VALUE="$(gcloud services api-keys get-key-string "$KEY_RESOURCE" --project="$PROJECT" --format='value(keyString)')"
trap 'unset VALUE' EXIT
[[ "$VALUE" =~ ^AIza[0-9A-Za-z_-]{35}$ ]] || { echo "Unexpected browser key format; stopped."; exit 1; }
printf '%s' "$VALUE" | gh secret set "$SECRET" --repo "$REPO" --env "$ENVIRONMENT" >/dev/null
unset VALUE
gh secret list --repo "$REPO" --env "$ENVIRONMENT" --json name --jq '.[].name' | grep -Fxq "$SECRET"
echo "PBOS candidate browser configuration saved and secret name verified. No key printed."
