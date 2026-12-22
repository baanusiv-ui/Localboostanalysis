# Paanagam Business Intelligence / Localboostanalysis — RECOVERY

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Restore and rollback
Identify last known-good commit and actual deployed revision. Record incident impact, preserve audit records and stop unsafe retries; avoid destructive rollback. Test database backup restoration in an isolated environment using approved access and synthetic or properly protected data. Preserve durable encryption keys and idempotency records. Verify tenant permissions, data invariants and public health after recovery. Actual backup schedule, retention, RPO and RTO remain to be verified; no backup was performed.

`docs/CLOUD_RUN_PRODUCTION_DEPLOYMENT.md` is a legacy reference with readiness constraints; inspect actual active hosting and CI workflows before deployment. Existing `.github/workflows/pbos-validation.yml`, `pbos-emulator-ci.yml`, and `security-secrets.yml` remain unchanged.

## Facilities archive

Under Settings & Connections a verified owner can export all manual facilities observations, up to 1,000 records. Larger requests fail without emitting a partial file. The request is recorded in section_access. The archive excludes actor IDs, POS, WhatsApp and authentication data. Free text can be sensitive. The browser encrypts the file with AES-256-GCM and a fresh 16-byte salt and 12-byte IV using PBKDF2-SHA256 (600,000 iterations). Keep the recovery phrase separately. Verify the downloaded file locally and compare its date and record count. Verification authenticates archive contents, without changing any records. Restore requires a separate recovery process. This format is distinct from legacy restaurant backups.

The 30-day access summary requires separate approval of the scoped read policy proposal. It reports section requests and latest access only. A backup request does not prove a successful download.
