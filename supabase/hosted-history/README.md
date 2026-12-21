# Hosted migration history reconciliation — 21 December 2026

The production Supabase project has 27 recorded migrations. The existing executable replay directory `../migrations/` has 25. The two exact already-applied SQL statements archived here account for the remaining two hosted entries. These files are historical evidence only, not pending deployment instructions.

| Hosted version | Name | SHA-256 of original SQL |
| --- | --- | --- |
| 20261217151028 | owner_inventory_direct_purchase | 4a4050981c685db0a8e5d2e8a51d4954d21335aff289510478adcf458c1dae37 |
| 20261220192647 | pos_backup_scoped_exchange_read | c29fc419a0d3e8f5ab6ab089e48f1c46663bf8f763555239ae79551f4344c753 |

Source: Supabase migration history, retrieved read-only. No business records or credentials included. Do not replay either against the existing production database.

## Replay gap

The inventory migration references finance tables and the owner broker; the backup migration expects an already-provisioned least-privilege backup role and existing exchange RLS. Before promoting these files into the executable replay directory, recover and review the missing provisioning prerequisites, reproduce them using disposable synthetic fixtures, and verify permissions, row isolation and all required CI. Do not provision production credentials in CI or relax existing assertions to make replay pass.

## Pending release

POS PR #72 adds two separate proposed migrations (desktop ledger and trial review). They are not included in the already-applied 27-version history. Review and register through the shared ledger before authorized application. Backup run 50755894202 succeeded; no live schema changes or production deploy were performed by this reconciliation.
