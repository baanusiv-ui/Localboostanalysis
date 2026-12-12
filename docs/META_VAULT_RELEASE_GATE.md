# Meta credential record release gate

The committed legacy `data/meta-persistent-connection.json` contains encrypted credential material. It must not be used as a distribution mechanism. The production Docker build excludes `data` via `.dockerignore`, and the final image copies selected runtime directories, not `data`. Current Meta connection registry reads tenant-scoped `credentials/meta_graph`; server-side `META_ACCESS_TOKEN` is an existing fallback. Neither source inspection nor a passing CI run proves which credential is active in the deployed service.

## Candidate cleanup (draft PR only)

Remove the legacy record from the candidate source tree; do not modify the running service, token, encryption secret, Firebase settings, or production traffic. The prior immutable source revision `36ea6252a62a24411f43e2b405931df8171a40ac` remains available for authorized recovery investigation. Do not copy the encrypted material or decrypt it in CI. This is not a Git-history purge or a token rotation.

## Blocking production acceptance

- In the authorized existing runtime, identify the owner tenant and whether its Meta credential is resolved from the encrypted tenant vault or an approved server-side secret binding. Report source/status only, never values.
- Confirm the durable vault encryption secret is configured and matches the stored record; do not print, export, replace or rotate it during this check.
- Run authenticated read-only Meta diagnostics to verify the configured Facebook Page and Instagram business identity and required scopes. Do not publish, message, reconnect, refresh a non-expiring token, or alter subscriptions.
- Confirm PBOS WhatsApp and POS WhatsApp remain separate. Do not change either callback or sender.
- Build and test the candidate without the legacy file. Require full application regression and security review. Keep PR draft and production traffic unchanged if any result is unverified.
- Separately resolve reachable-history findings with explicit authorization and a credential incident/rotation plan. Firebase findings are deferred by owner instruction. Do not bypass the scanner.

Do not claim the production vault migration is complete until these checks pass.
