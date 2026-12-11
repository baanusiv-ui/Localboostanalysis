# Paanagam Business Intelligence / Localboostanalysis — DATA PRIVACY

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Data handling
Collect minimum necessary customer/staff data; restrict access by verified identity and purpose; mask identifiers in logs and exports. Keep consent and opt-outs for marketing, honor approved retention/deletion and avoid deleting required records without review. Use synthetic test data and encrypted transport. Exact retention periods and jurisdictional obligations require owner/legal review; do not invent them.

`firestore.rules`, `src/db/schema.ts`, `src/db/sql-repository.ts` and `security_spec.md`. Restaurant and organization ownership boundaries are critical; legacy PBOS collections remain. Derive canonical fields from schema and actual persistence, not legacy specs alone.
