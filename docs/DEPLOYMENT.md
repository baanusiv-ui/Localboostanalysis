# Paanagam Business Intelligence / Localboostanalysis — DEPLOYMENT

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Existing release process
`docs/CLOUD_RUN_PRODUCTION_DEPLOYMENT.md` is a legacy reference with readiness constraints; inspect actual active hosting and CI workflows before deployment. Existing `.github/workflows/pbos-validation.yml`, `pbos-emulator-ci.yml`, and `security-secrets.yml` remain unchanged.

## Gates
Use current-head CI/security evidence, configuration validation and reversible release plan. Preserve DNS, account ownership and secret values. Do not enable paid plans or change live credentials without explicit approval. Verify live health and critical read-only routes after approved releases; record SHA, revision, timestamps and rollback target. Never infer a live deployment from a repository commit.
