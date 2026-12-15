# Supabase candidate runtime — PBOS

Official SDK and pg dependencies are pinned with registry integrity lock under supabase-runtime. Install both root and nested locked dependencies; build the independent candidate with `npx --no-install vite build --config vite.supabase-candidate.config.ts`. The output is dist-supabase-candidate and is separate from the existing Firebase build. The entrypoint is `node --import tsx supabase-runtime/launch.mjs` from the repo root; it binds loopback only. Do not expose the candidate on a live PWA origin or reuse the old service worker.

The candidate uses email/password and Google PKCE, invitation token-hash verification, TOTP MFA enrollment/challenge, online getUser plus verified getClaims, and the existing private membership resolver. Public registration is not offered. Only the verified PBOS membership is shown; retained business modules and granular IAM are not yet wired. Browser receives only the project publishable key. Session storage is tab-scoped; never copy access/refresh/provider tokens into logs. The server performs scope validation and rejects public, wrong-app and stale/invalid tokens. The SDK adapters are not a replacement for real session and revocation acceptance.

Required server-only runtime configuration: PAANAGAM_SUPABASE_CANDIDATE=1, SUPABASE_PUBLISHABLE_KEY, PBOS_SUPABASE_DATABASE_URL (dedicated direct project connection with TLS), SUPABASE_DATABASE_CA. Store secrets in an approved secret manager. Do not put them in git, shell history, chat, browser env, build output or logs. No postgres/admin database credentials. Startup requires exact role paanagam_pbos_runtime, no superuser/BYPASSRLS, correct schema and opening scope, no other application schema usage, and broker execution only. Dedicated runtime role provisioning and narrowly scoped resolver/management permissions remain a release gate; existing auth tables are managed by Supabase and must not be altered to bypass access controls.


Fresh start is owner-approved: no historical business-record import. This candidate does not include the whole POS/PBOS business application. Remaining database repository ports, fine-grained permission checks, opening master approval, offline recovery, WhatsApp separation and production acceptance must still pass. No change to Firebase production, cloud traffic, billing, or existing provider credentials.

The candidate now includes a read-only POS daily snapshot panel for verified OWNER MFA sessions. Enable only with POS_PBOS_EXCHANGE_REHEARSAL=1 alongside candidate mode; the API independently checks authorization and exact scope on every read. No live dashboard, producer scheduling or forecast integration is enabled. Missing is not zero. Use the tsx loader for the candidate server to resolve the existing TypeScript contract.

Opening is limited to the existing verified owner with a live TOTP-bound session.
Provision a unique random 32-byte key per app in the deployment secret store as
PBOS_OWNER_BROKER_KEY_HEX (lowercase hex). A privileged provisioning job
must bind the matching bytes to pbos.owner_broker_key.material without logging.
Keep the raw resolver revoked. The server signs only after SDK verification.
Proofs permit a repeated membership check for up to 20 seconds, confer no DML,
and recheck live session and membership every time. The signer is trusted.
Rotate by stopping the candidate, replacing both copies and restarting.
For IPv4 set PBOS_SESSION_POOLER_HOST to the verified Mumbai session pooler
and use the project-qualified runtime username on 5432 with matching trusted CA.
Disable the candidate and revoke broker EXECUTE to roll back. Keep LOGIN disabled
until hosted acceptance. No staff invitations, OAuth or Auth admin secret required.

## Owner candidate

Use render.candidate.yaml with a separate HTTPS origin and the migration branch.
PBOS_RETAINED_CANDIDATE=1 enables the retained section selector, source counts
and last update times. Every source summary read is recorded in pbos.section_access.
This first-stage read model does not populate the provider feeds. It exposes no
credential or customer document fields. POS_PBOS_EXCHANGE_REHEARSAL=1 enables
the separate daily exchange read path. The owner gate also applies to that endpoint.
Published time refers to creation of a revision. An idempotent retry leaves it unchanged.
Disabling both flags returns to isolated sign-in. Do not route a production domain here.
