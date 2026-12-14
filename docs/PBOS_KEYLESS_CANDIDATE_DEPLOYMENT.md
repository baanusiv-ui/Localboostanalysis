# PBOS zero-traffic candidate release (separate keyless identity)

This is a manual, explicitly approved candidate workflow, not a deployment on push and never a traffic promotion. Existing main CI, source retirement audit and security checks must pass on the exact selected SHA. The workflow builds before obtaining a cloud access token and uses the existing service's approved latest ready template. It changes the app image, revision name, dedicated runtime identity, candidate-mode environment setting and addition of a zero-percent tag. Existing traffic is pinned to the observed revisions. It refuses an unexpected live revision, unexpected template revision, unsettled traffic, changed service etag, existing candidate tag, other project's image, unreviewed container topology or nonzero minimum instances. It verifies the post-update traffic and template; a failed post-check requires operator review, not automatic rollback.

Candidate mode suppresses the startup self-registration and schedulers, WhatsApp inbox worker, and website monitor. The tagged URL may still expose normal application endpoints under existing access policy; do not send messages or mutate records during acceptance. A tagged revision is not a fully isolated test database. No IAM policies, secret bindings, DNS, Firebase records, existing browser-key restrictions, POS or external accounts are changed by this workflow. The workflow does not prove provider connectivity or safely authorize production promotion.

## One-time authorized administrator setup

Use the existing PBOS project only. Do not modify the audit identity or its workload pool. Inspect existing names before creation. If a resource already exists verify its policy rather than overwrite it. In GitHub, create the `pbos-candidate` environment with main-only deployment protection and a manual approval gate where supported; put the already approved restricted V2 Firebase browser configuration value into environment secret `PBOS_CANDIDATE_BROWSER_KEY_V2` through the secure UI. Do not paste the value into chat, logs, repository files or commands. A browser configuration key is not a service account credential. Candidate browser login may need separate reviewed referrer and Firebase authorized domain changes. No account key file is required.

### Alternate: owner-operated secure transfer

If the GitHub environment secret remains empty, use the authenticated Google Cloud Shell and GitHub CLI with the approved administrator account. From a checkout of this reviewed repository run `bash scripts/configure-pbos-candidate-browser-key.sh`. It checks the exact repository and environment, the exact V2 resource and restricted four-service allowlist, retrieves only that browser key into shell memory, pipes it directly into the GitHub environment secret, and verifies the saved secret name. It neither grants IAM nor prints, commits or persists the key. An existing environment and authorized owner CLI sessions are prerequisites. If key restrictions differ from the approved profile, stop for review. Do not grant the deployment identity API-key read access as a workaround.

Create a separate pool `pbos-candidate-deploy`, provider `github-main`, and service account `pbos-candidate-deploy@gen-lang-client-0958063085.iam.gserviceaccount.com` in project `gen-lang-client-0958063085` (project number 135557955895). The OIDC issuer is `https://token.actions.githubusercontent.com`. Map `google.subject=assertion.sub,attribute.repository_id=assertion.repository_id`. Require this exact trust condition:

```
assertion.repository_owner_id=='332356229' && assertion.repository_id=='1466735985' && assertion.ref=='refs/heads/main' && assertion.event_name=='workflow_dispatch' && assertion.workflow_ref=='baanusiv-ui/Localboostanalysis/.github/workflows/pbos-candidate-deployment.yml@refs/heads/main' && assertion.sub=='repo:baanusiv-ui/Localboostanalysis:environment:pbos-candidate'
```

Grant `roles/iam.workloadIdentityUser` on that dedicated service account to `principalSet://iam.googleapis.com/projects/135557955895/locations/global/workloadIdentityPools/pbos-candidate-deploy/attribute.repository_id/1466735985`. Grant `roles/run.developer` **on the existing service paanagaminteligence in asia-east1 only**, `roles/artifactregistry.writer` **on the exact existing image repository only**, and `roles/iam.serviceAccountUser` **on the dedicated pbos-production-runtime service account only**. Inspect the latest ready service template and image metadata privately to identify these resources; do not print full environment values. Do not grant project-wide Owner, Editor, service-account key creation, Secret Manager access, Firebase data access or access to the POS project. Prefer time-limited role grants where operationally feasible. Cloud Run update permission is capable of changing traffic; the reviewed workflow constrains its use but IAM does not inherently enforce zero traffic. The administrator must explicitly accept this scope and maintain the ability to revoke it.

References:
- https://docs.cloud.google.com/run/docs/deploying
- https://docs.cloud.google.com/run/docs/reference/rest/v2/projects.locations.services/patch
- https://docs.cloud.google.com/run/docs/rollouts-rollbacks-traffic-migration

## Preflight and deployment modes

After independent environment approval and successful exact-main checks, use auth-only to verify the deployer's Cloud Run read access without a build, registry push or service update. Use build-only to validate the exact image build with the approved environment key. That mode does not run the cloud authentication action or upload the built image.

The deploy mode pins pbos-production-runtime and the pbos-images/pbos image. When the serving revision uses the Cloud SQL sidecar, the approved source template must preserve its pinned image, arguments, environment, startup probe, socket mounts and app dependency. The current single-container candidate is ineligible while the live revision requires that sidecar. Before authorizing a deployment, independently verify startup and database connectivity under the dedicated account in isolation. Complete the versioned secret binding review before selecting the template.

## Trigger after merge and main CI

Run the existing read-only Google Cloud connection check to get the current 100% revision and latest ready revision. In Actions select PBOS keyless candidate deployment, branch main, mode deploy, exact current main SHA, both exact revision names and confirmation `AUTHORIZE-PBOS-ZERO-TRAFFIC-CANDIDATE`. Review and approve environment deployment if configured. The workflow pushes a uniquely tagged image to the existing repository and deploys by digest. It may consume GitHub runner minutes, Cloud Run startup and Artifact Registry storage quota; no billing setup, new registry, or paid plan upgrade is performed.

Verify the returned tag with public read-only health, readiness, retired endpoints and unauthorized boundaries; then owner login, provider diagnostics and read-only POS handshake. Do not send messages or write business records. Keep the original 100% revision and existing tags. Promotion must be an independent approved procedure using a reviewed production-mode revision (candidate mode must not silently disable production workers). Do not delete retired records until all old writers are stopped. Record failure evidence without exposing configuration or credentials.

## Security scanner resource identifier review

Run 49193580738 flagged the historical assignment on line 6 of the transfer script at commit 1939b9a9b447c612256f52e4a3bef2f5ca8beebc as generic-api-key. The exact reviewed value is the UUID of the already approved Browser Key V2 resource, not a key string, token or credential. It matches the resource referenced by the existing candidate login-repair workflow and Firebase browser-key disposition. The script obtains the actual key string only through the separately authorized owner session and never stores it in source. Rename the variable to RESOURCE_ID to accurately describe its meaning. Because security scans all reachable history, record only the exact historical fingerprint in .gitleaksignore; no scanner rules, current source checks, paths, wildcard exceptions or existing findings are changed. New occurrences must still pass normal scans.
