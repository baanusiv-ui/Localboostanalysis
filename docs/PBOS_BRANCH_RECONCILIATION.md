# PBOS branch reconciliation (13 December 2026)

Baseline 6b2cabedc3d477f07c4a49248d63060d163ff7bb. PR #21 merged. First increment: recover named Firestore CLI configuration, loopback-only named database test, local Auth refresh and expiration checks and browser-only connectivity probe from fix/pbos-named-firebase-config. Current browser-key removal and scanner settings are preserved; do not replace current security tests with older versions. CLI default targets PBOS; always specify the demo project in emulator runs and obtain separate approval before deploying rules. No Firebase rules deployment is performed by these workflows.

Other divergent branch histories require semantic review rather than wholesale merge: feature/gbp-profile-writer, fix/pbos-wiring-consolidation, pbos-claude-uiux-reviewed-dec12, pbos-fastify-fallback-hardening, pbos-integration-validation, pbos-ios-uiux-refinement, pbos-phase4-handover, pbos-pos-signed-export, pbos-security-remediation-dec11. Do not reintroduce retired operational POS/finance workflows, permissive auth or historical credentials. No ancestry-only merge is claimed as feature reconciliation.

## Explicit conflict resolutions

- Named Firebase branch: recover CLI targeting and named emulator checks, retain current stronger recursive key-exposure tests, preserve current synthetic test config and blank browser key fallback; incorporate the browser-only probe and local token renewal/expiry coverage. Do not copy dated deployment claims or retired key-fallback instructions from the branch. The release gate still requires live owner-session renewal and authorized reads before cutover.
- Fastify fallback branch: app.ts is byte-identical to main; server.ts becomes byte-identical after normalizing main's typed readiness-query variable to the branch's equivalent inline query object. Preserve the main version. Include both reviewed branch heads as merge parents; the full-history scanner must run with these ancestors before promotion.
