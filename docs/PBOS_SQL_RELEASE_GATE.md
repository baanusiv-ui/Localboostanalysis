# PBOS SQL & Security Release Gate

Status: **REVIEW ONLY — NO HOSTED SQL EXECUTED**
Baseline `main`: `4221fa2db0554debcd894530bb3732a6e3e5e5dc`

## 1. Security Audit Summary

| Proposal | RLS / Force RLS | Revoke Default | Policy / Scope | Key Findings |
| --- | --- | --- | --- | --- |
| `facility-events.sql` | YES / YES | YES (`public,anon,authenticated,service_role`) | `organization_id='paanagam'`, `outlet_id='branch_valayapatty'` | Append-only owner facility events; verified safe. |
| `access-history.sql` | Existing table (`pbos.section_access`) | Column-scoped `GRANT SELECT(organization_id,outlet_id,section,accessed_at)` | `organization_id='paanagam'`, `outlet_id='branch_valayapatty'` | No actor PII exposed; confirm base table has `FORCE ROW LEVEL SECURITY` before applying. |
| `loyalty-summary.sql` | YES / YES | YES (`public,anon,authenticated,service_role`) | `organization_id='paanagam'`, `outlet_id='branch_valayapatty'` | Past-day IST constraint (`business_day < today IST`), `returning_customers <= customers`, read-only grant to `paanagam_pbos_runtime`, insert-only to `paanagam_pos_runtime`. |
| `whatsapp-inbox.sql` | YES / YES | YES (`public,anon,authenticated,service_role`) | `organization_id='paanagam'`, `outlet_id='branch_valayapatty'` + active `whatsapp_binding` | **Hardened in this PR**: strict `event_id` regex (`^[A-Za-z0-9._:-]{1,128}$`), `jsonb_typeof(body->'id') = 'string'`, composite PK for duplicate-event rejection, and `whatsapp_inbox_received_at_idx` for approved retention pruning. |
| `google-owner-broker.sql` | YES / YES | YES (`public,anon,authenticated`) | Fixed owner `paanagamvpt@gmail.com`, `OWNER` / `active`, `paanagam` / `branch_valayapatty` | `SECURITY DEFINER` with `set search_path=''`, HMAC proof deadline `<= 30s`, challenge TTL `300s`, binding TTL `<= 3600s`, atomic `FOR UPDATE` challenge consumption. Keep separate from **PR #126** until Google auth policy acceptance. Do not relax MFA. |

## 2. Ordered Migration Plan (Requires Explicit Owner/DBA Approval)

1. Take an encrypted pre-migration backup (`pg_dump --format=custom --no-owner`) and verify restore in a disposable database.
2. Apply `supabase/operations-proposals/facility-events.sql`.
3. Verify `pbos.section_access` has `relrowsecurity=true` and `relforcerowsecurity=true`, then apply `supabase/operations-proposals/access-history.sql`.
4. Apply `supabase/operations-proposals/loyalty-summary.sql` (coordinate with POS owner for `pos_pbos_exchange.loyalty_daily` publishing).
5. Apply `supabase/operations-proposals/whatsapp-inbox.sql` and insert approved `pbos.whatsapp_binding` row with `enabled=false` until webhook smoke verification completes.
6. Keep `supabase/operations-proposals/google-owner-broker.sql` deferred until **PR #126** Google authentication policy acceptance.

## 3. Rollback Plan

- `access-history.sql`: `drop policy if exists opening_access_history on pbos.section_access; revoke select(organization_id,outlet_id,section,accessed_at) on pbos.section_access from paanagam_pbos_runtime;`
- `loyalty-summary.sql`: `drop table if exists pos_pbos_exchange.loyalty_daily;` (only if no authoritative records exist; otherwise revoke grants and disable `GET /loyalty`).
- `whatsapp-inbox.sql`: Set `pbos.whatsapp_binding.enabled=false` and disable `PBOS_WHATSAPP_INBOX_ENABLED`; drop tables only after archival.
- `google-owner-broker.sql`: Revoke `execute` on all `pbos.google_owner_*` / `pbos.verify_google_owner_v1` functions and keep `PBOS_GOOGLE_LOGIN_PREVIEW=0`.

## 4. Encrypted Backup & Isolated Restore Checklist

- [ ] Backup created with `pg_dump -Fc` and encrypted at rest (no plaintext dump committed or uploaded).
- [ ] SHA-256 checksum recorded alongside backup artifact.
- [ ] Restored into an isolated, disposable PostgreSQL instance (never production).
- [ ] Row counts and RLS policies verified on restored instance.
- [ ] Restore runbook signed off by owner before hosted DDL execution.

## 5. Remaining Release Blockers

1. Owner/DBA approval to execute pending SQL proposals on hosted Supabase.
2. Confirm `pbos.section_access` base table RLS/Force-RLS state on hosted DB prior to `access-history.sql`.
3. Separate Google authentication policy acceptance on **PR #126**.
4. Owner approval for Render candidate deployment and `pbos.96degree.co.in` cutover.
