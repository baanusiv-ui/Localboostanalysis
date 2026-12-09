# Paanagam Business Intelligence / Localboostanalysis — DATABASE

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Schema sources
`firestore.rules`, `src/db/schema.ts`, `src/db/sql-repository.ts` and `security_spec.md`. Restaurant and organization ownership boundaries are critical; legacy PBOS collections remain. Derive canonical fields from schema and actual persistence, not legacy specs alone.

## Rules
Inspect current schema and writer/readers before proposing fields. Document primary/foreign keys or document paths, indexes, validation, ownership, retention and audit requirements with exact types in feature changes. Add tested non-destructive migrations; do not invent tables or apply production migrations in a docs task. Use synthetic seed data only. Verify rollback and restoration before destructive changes.
