# Historical resource identifier review — PBOS

Reviewed 14 December 2026 in the context of the consolidated retired-provider cleanup.

- Scanner: Gitleaks 8.24.2, `generic-api-key`, historical commit `283f2c87b7034b6f412e4442ff356093cbc73e5d`, `docs/PBOS_WHATSAPP_DIRECT_RELEASE_GATE.md`, line 80.
- The complete historical line was inspected without emitting values. Its only three inline code values are a project resource ID (prefix `pr_`), an authentication-configuration resource ID (prefix `ac_`), and a connected-account resource ID (prefix `ca_`). Each is 15 characters long. The line expressly states these identifiers are not live credentials and separately requires securely provisioned API-key and SDK-user configuration. No bearer token, API-key value, webhook secret, or connection URL occurs in that line.
- Provider documentation distinguishes the project resource ID from the API key, and the auth-config and connected-account IDs from the credentials used to access them:
  - https://docs.composio.dev/reference/api-reference/projects/getOrgOwnerProjectByNanoId
  - https://docs.composio.dev/reference/api-reference/auth-configs
  - https://docs.composio.dev/docs/authentication/manually-authenticating
  - https://docs.composio.dev/reference/v3/authentication
- Disposition: false positive on resource identification metadata, not a credential-exposure waiver. Add only the exact commit/path/rule/line fingerprint to the existing Gitleaks ignore file. Keep current-source and full-history scans, all rules, and all other findings unchanged. Do not print the identifiers or relax the integration's runtime authorization.
- This review does not verify account ownership, resource existence, WhatsApp readiness, token custody, or any production integration. The separate WhatsApp branch and cloud configuration were not changed. No live requests or messages were sent.

CI must rerun both secret scans and the full regression before merge. Any new finding remains a blocker.
