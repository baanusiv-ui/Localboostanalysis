# Retired Make data cleanup (PBOS only)

The owner removed Make from scope. This utility is deliberately not run by startup, deployment or CI.

1. Merge and deploy the reviewed retirement change, verify all old revisions and scheduler writers are stopped, and confirm the retired endpoints return 410. Do not start this purge while any writer can recreate the data.
2. Use an authorized Google Cloud identity for the named PBOS project/database only. Run `node scripts/purge-retired-make.mjs` to obtain counts and a digest. This does not print document values, document IDs or credentials. Check that the counts are expected.
3. To apply the exact unchanged deletion and field-removal plan, set `PBOS_RETIRED_WRITERS_STOPPED=yes` and run `node scripts/purge-retired-make.mjs --apply --plan-sha256=<digest>`. Changed documents fail their write preconditions. A failure in a later batch can leave earlier batches committed; rerun the read-only inventory before proceeding.
4. Rerun the read-only scan and verify zero candidates, and separately resolve any manual-review counts. Check old runtime environment variables and secret bindings independently.

The script handles the three dedicated Make collections, precisely identified Make idempotency keys and legacy Make-only growth recommendations/queue items. For supported native Growth content records it removes only the four retired fields: `makeJobId`, `lastDryRunJobId`, `lastDryRunAt`, `dailyBatchIstDate`. Native content, publication IDs, approvals and unrelated fields remain unchanged. Unknown record types are counted for manual review, never modified. The plan digest binds each operation type, exact field names and document version; all writes use last-update-time preconditions. Check both delete and field-update counts before apply. It does not delete entire shared marketing, delivery, audit or credential collections. Those require record provenance verification before deletion. It does not rewrite Git history, remove backups, revoke external credentials, or contact Make. Nested documents block the apply step.

Do not use this script against the separate POS project. Do not delete native Meta, GBP, WhatsApp, website or unrelated business data.
