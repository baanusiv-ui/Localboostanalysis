# CCTV & SmartConnect

The retained Supabase launcher supports POST /api/candidate/smartconnect/sync and GET /api/candidate/smartconnect/summary. The existing /api/v1/pbos/smartconnect prefix is also accepted. Both require the scoped owner's Supabase AAL2 bearer session. Never distribute owner tokens to unattended agents. Unattended delivery requires a separately verified agent authorization contract.

Send the existing flat adapter snapshot with an ISO timestamp including timezone in generatedAt or lastSyncedAt and a stable x-idempotency-key. Use HH:00 outlet hours. Retries must preserve content. Conflicting reuse returns 409. Only aggregates are retained. Camera error text is reduced to a flag. Peak defaults to the earliest reported hour with the greatest positive entry count. Totals remain unknown if missing. Connected snapshots older than five minutes display as stale. The panel refreshes every 30 seconds.

Storage requires separate approval of supabase/operations-proposals/smartconnect.sql. Until provisioned, database errors return 503. Verify an authorized fixture round trip and restart in isolation before rollout. Confirm agent payload, scope, cadence and retention with the operator. No camera, Windows or POS changes.
