# PBOS SQL & Security Release Gate

Status: **REVIEW ONLY — NO HOSTED SQL EXECUTED**
Baseline `main`: `4221fa2db0554debcd894530bb3732a6e3e5e5dc`

## 1. Security Audit Summary

| Proposal | RLS / Force RLS | Revoke Default | Policy / Scope | Key Findings |
| --- | --- | --- | --- | --- |
| `facility-events.sql` | YES / YES | YES (`public,anon,authenticated,service_role`) | `organization_id='paanagam'`, `outlet_id='branch_valayapatty'` | Append-only owner facility events; verified safe. |
| `access-history.sql` | Existing table (`pbos.section_access`) | Column-scoped `GRANT SELECT(organization_id,outlet_id,section,accessed_at)` | `organization_id='paanagam'`, `outlet_id='branch_valayapatty'` | No actor PII exposed; confirm base table has `FORCE ROW LEVEL SECURITY` before applying. |
| `loyalty-summary.sql` | YES / YES | YES (`public,anon,authenticated,service_role`) | `organization_id='paanagam'`, `outlet_id='branch_valayapatty'` | Past-day IST constraint (`business_day < today IST`), `returning_customers <= customers`, read-only grant to `paanagam_pbos_runtime`, insert-only to `paanagam_pos_runtime`. |
| `whatsapp-inbox.sql` | YES / YES | YES (`public,anon,authenticated,service_role`) | `organization_id='paanagam'`, `outlet_id='branch_valayapatty'` + active `whatsapp_binding` | **Hardened against CHECK NULL semantics**: wraps `jsonb_typeof(body)='object'`, `(body ? 'id')`, `jsonb_typeof(body->'id')='string'`, `(body->>'id') is not null`, and `(body->>'id')=event_id` in `coalesce(..., false)`. Composite PK prevents duplicate event insertion. `whatsapp_inbox_received_at_idx` supports approved retention pruning. |
| `google-owner-broker.sql` | YES / YES | YES (`public,anon,authenticated`) | Fixed owner `paanagamvpt@gmail.com`, `OWNER` / `active`, `paanagam` / `branch_valayapatty` | `SECURITY DEFINER` with `set search_path=''`, HMAC proof deadline `<= 30s`, challenge TTL `300s`, binding TTL `<= 3600s`, atomic `FOR UPDATE` challenge consumption. Keep separate from **PR #126** until Google auth policy acceptance. Do not relax MFA. |

## 2. Pre-Existing Schema & Prerequisite Detection (Read-Only)

Run before applying any proposal:

```sql
select table_schema, table_name
from information_schema.tables
where (table_schema, table_name) in (
  ('pbos','facility_events'),
  ('pbos','section_access'),
  ('pos_pbos_exchange','loyalty_daily'),
  ('pbos','whatsapp_binding'),
  ('pbos','whatsapp_inbox'),
  ('pbos','google_owner_challenges_v1')
);

select relname, relrowsecurity, relforcerowsecurity
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname in ('pbos','pos_pbos_exchange')
  and relname in ('facility_events','section_access','loyalty_daily','whatsapp_binding','whatsapp_inbox');

select rolname from pg_roles where rolname in ('paanagam_pbos_runtime','paanagam_pos_runtime');
```

## 3. Ordered Migration Plan (Requires Explicit Owner/DBA Approval)

1. Take an **encrypted** pre-migration backup (Section 5) and verify restore in a disposable PostgreSQL database.
2. Run pre-existing schema & role prerequisite queries (Section 2).
3. Apply `supabase/operations-proposals/facility-events.sql` (skip creation if table already exists; verify policies/grants match).
4. Confirm `pbos.section_access` has `relrowsecurity=true` and `relforcerowsecurity=true`, then apply `supabase/operations-proposals/access-history.sql`.
5. Apply `supabase/operations-proposals/loyalty-summary.sql` (coordinate with POS owner for `pos_pbos_exchange.loyalty_daily` publishing).
6. Apply `supabase/operations-proposals/whatsapp-inbox.sql` and insert approved `pbos.whatsapp_binding` row with `enabled=false` until webhook smoke verification completes.
7. Keep `supabase/operations-proposals/google-owner-broker.sql` deferred until **PR #126** Google authentication policy acceptance.

## 4. Non-Destructive Rollback Plan (Preserves All Historical Records)

- `facility-events.sql`: Do **not** drop `pbos.facility_events`. Revoke runtime grants (`revoke select,insert on pbos.facility_events from paanagam_pbos_runtime;`) and disable facility route access so all historical observations remain intact.
- `access-history.sql`: `drop policy if exists opening_access_history on pbos.section_access; revoke select(organization_id,outlet_id,section,accessed_at) on pbos.section_access from paanagam_pbos_runtime;`
- `loyalty-summary.sql`: Do **not** drop tables containing authoritative data. Disable `GET /loyalty` and `revoke select on pos_pbos_exchange.loyalty_daily from paanagam_pbos_runtime;`.
- `whatsapp-inbox.sql`: Set `pbos.whatsapp_binding.enabled=false` and disable `PBOS_WHATSAPP_INBOX_ENABLED`. Preserve inbox rows for audit/archive.
- `google-owner-broker.sql`: Revoke `execute` on all `pbos.google_owner_*` / `pbos.verify_google_owner_v1` functions and keep `PBOS_GOOGLE_LOGIN_PREVIEW=0`.

## 5. Encrypted Backup & Isolated Restore Runbook (Free Tools)

> **Important**: `pg_dump -Fc` produces a compressed PostgreSQL custom archive — it is **NOT** encrypted. Encrypt the stream immediately using a free tool (`gpg` AES-256 or `age`).

### Backup & Encrypt
```bash
# Using GPG symmetric AES-256 (passphrase stored in owner password manager, never in repo or shell history)
pg_dump --format=custom --no-owner "$DB_URL" \
  | gpg --symmetric --cipher-algo AES256 --output pbos-backup-YYYYMMDD.dump.gpg

sha256sum pbos-backup-YYYYMMDD.dump.gpg > pbos-backup-YYYYMMDD.dump.gpg.sha256
```

### Verify Checksum, Decrypt & Restore to Isolated Disposable DB
```bash
sha256sum -c pbos-backup-YYYYMMDD.dump.gpg.sha256
gpg --decrypt pbos-backup-YYYYMMDD.dump.gpg \
  | pg_restore --no-owner --exit-on-error --dbname "$DISPOSABLE_LOCAL_DB_URL"
```

### Acceptance Checklist
- [ ] Encrypted backup stored outside git repository; encryption key stored in owner password manager.
- [ ] SHA-256 checksum recorded and verified on the encrypted `.dump.gpg` artifact.
- [ ] Decrypted and restored cleanly into a disposable PostgreSQL instance (never production).
- [ ] Row counts, `relrowsecurity`, `relforcerowsecurity`, and role grants verified on restored instance.
- [ ] Restore runbook signed off by owner before hosted DDL execution.

## 6. Remaining Release Blockers

1. Owner/DBA approval to execute pending SQL proposals on hosted Supabase.
2. Confirm `pbos.section_access` base table RLS/Force-RLS state and runtime roles on hosted DB prior to applying proposals.
3. Separate Google authentication policy acceptance on **PR #126**.
4. Owner approval for Render candidate deployment and `pbos.96degree.co.in` cutover.
