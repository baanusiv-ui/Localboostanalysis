# SmartConnect source recovery — inactive

This proposal is recovered from historical PR #112 for protected-main review. The candidate launcher does not mount this proposed router or start polling. The existing CCTV workspace reads approved aggregate evidence. This proposal does not publish that evidence or authorize a new connection. Keep all device traffic on the verified private network. No schema or credentials are provisioned by this merge.

# CCTV & SmartConnect

When explicitly mounted after review, the retained Supabase launcher may support POST /api/candidate/smartconnect/sync and GET /api/candidate/smartconnect/summary. The existing /api/v1/pbos/smartconnect prefix is also accepted. Both require the scoped owner's Supabase AAL2 bearer session. Never distribute owner tokens to unattended agents. Unattended operation uses the pull contract below.

Send the existing flat adapter snapshot with an ISO timestamp including timezone in generatedAt or lastSyncedAt and a stable x-idempotency-key. Use HH:00 outlet hours. Retries must preserve content. Conflicting reuse returns 409. Only aggregates are retained. Camera error text is reduced to a flag. Peak defaults to the earliest reported hour with the greatest positive entry count. Totals remain unknown if missing. Connected snapshots older than five minutes display as stale. The panel refreshes every 30 seconds.

Storage requires separate approval of supabase/operations-proposals/smartconnect.sql. Until provisioned, database errors return 503. Verify an authorized fixture round trip and restart in isolation before rollout. Confirm agent payload, scope, cadence and retention with the operator. No camera, Windows or POS changes.

## Unattended client and storage approval

The existing adapter defines a pull from GET /api/v1/smart-wifi/pbos/sync-payload. PBOS sends the dedicated device bearer secret and x-pbos-device-id and x-pbos-tenant-id headers. No owner token or browser is involved. Device credentials have no dashboard access. Owner POST remains MFA-only. An inbound agent push is outside this contract.

The pull defaults off. Require a verified, operator-controlled HTTPS origin reachable from Render, an independently issued device secret, and the existing agent's outletId and generatedAt fields. Never make a private CCTV host publicly reachable for this feature. Server settings are PBOS_SMARTCONNECT_ORIGIN, PBOS_SMARTCONNECT_DEVICE_ID, PBOS_SMARTCONNECT_DEVICE_SECRET, PBOS_SMARTCONNECT_TENANT and PBOS_SMARTCONNECT_OUTLET. Check tenant and outlet against the opening scope. Only set PBOS_SMARTCONNECT_PULL=1 after owner approval and a controlled test. Polling is serial at 60 seconds after completion while Render is awake. No samples are manufactured when sleeping. Disable the flag and revoke the device credential to stop collection.

Storage review covers the single new table, index, forced RLS and two policies in supabase/operations-proposals/smartconnect.sql. Apply only after independent approval and confirming the table does not already exist. Check append-only permissions, duplicate rejection and cross-outlet denial first. Device rows have a scoped device identity and no owner actor. Owner rows have no device ID. Expected maximum at one new observation per minute is 1,440 rows per outlet per day. Confirm retention, free storage capacity and credential rotation before enabling. No automatic deletion. Disable polling on rollback and retain the table for review.
