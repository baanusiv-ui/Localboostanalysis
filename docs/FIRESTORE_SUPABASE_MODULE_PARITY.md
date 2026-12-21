# PBOS Firestore-era → Supabase workspace parity

Source comparison at main 0596efd: legacy `src/config/navigation.ts`, `src/config/routeRegistry.ts`, `src/routes/compliance-facilities.ts`, versus candidate `src/services/section-names.mjs`, `RetainedSections.tsx` and the hosted runtime. This is source/route parity, not a live Firestore export or data migration.

| Legacy workspace | Supabase coverage before this PR | Proposed action |
|---|---|---|
| Executive Dashboard | POS aggregate dashboard; not all legacy analytics/connection health | Retain; verify actual sources |
| Business Intelligence | Scoped business view; missing menu lab, CCTV/vision, workforce and energy facilities | Manual equipment and staff records; SmartConnect remains separate, no surveillance or automated penalties |
| Sales Intelligence | Scoped read-only POS analytics | Retain |
| Website Management | Missing navigation and live storefront tools | Restore source-coverage entry; dedicated website owns writes; verified menu/status adapter still needed |
| Customers & Loyalty | No CRM, consent, loyalty or win-back workflow | Restore source-coverage entry; privacy-safe consent and reward import/adapter still needed |
| Marketing Intelligence | Social and content source coverage; manual GBP/Meta reports | Retain; studio, publishing approvals, calendar execution and scheduler require native adapters |
| Competitor Intelligence | Scoped competitor view | Retain; verify data |
| AI Business Advisor | Record coverage; not all advisor execution | Retain; verify AI and recommendation source |
| Digital Growth Intelligence | Split across Growth, Search, Local, Conversion and Reputation | Retain; review responder and live provider workflows require verified adapters |
| Automation Centre | Missing navigation, workflow execution and retries | Restore source-coverage entry; do not claim active schedules or enable retries |
| Reports & Alerts | Source coverage; equipment, housekeeping, licences and audit workflow absent | Add dedicated equipment, staff/housekeeping and compliance workspaces with manual observations |
| Settings & Connections | Owner MFA and Google/Meta evidence; other administration partial | Retain; role management, backups, audit log and PBOS WhatsApp native wiring need separate verification |

Hosted read-only count at the comparison time: the scoped intelligence_documents query returned 7 rows in pbosSeoGeoReports only. This count is not a complete database inventory; other schemas and sources are separate. No Firestore collection contents were copied or verified.

## Operational restoration
The facility-events proposal is append-only, scoped to Paanagam/Valayapatty, RLS forced, no public access, no POS grants. Existing legacy collections were pbosFacilitiesEquipment, pbosFacilitiesEbReadings, pbosFacilitiesGasWater, pbosFacilitiesCompliance, pbosFacilitiesCctv. The new model records manual equipment/maintenance, energy readings, opening/closing checks, housekeeping tasks, team duty, and licence/inspection observations. It is not a full asset register, staff roster, recurrence scheduler, smart-meter integration, legal compliance certification, or task state machine. A completion is a new observation; historical entries remain intact. No staff identifiers, biometric monitoring, payroll, POS stock or finance duplication. No live sensor readings are fabricated.

## Activation gates
Facility SQL was applied with owner authorization as hosted migration 20261221140115_pbos_facility_events and registered byte-for-byte in the canonical ledger. CI replays it once in the disposable PostgreSQL fixture. Post-application verification found 28 hosted migrations, 7 preserved intelligence documents, an empty facility store, forced RLS, scoped PBOS read/append, and no POS or public access. Hosted authenticated UI acceptance remains required. Reconcile legacy records with explicit tenant mapping and consent before import; no blind migration or Firebase reconnection. Verify owner MFA, hosted read/write, append-only audit, RLS and no cross-outlet access. Verify SmartConnect local gateway separately. Do not claim source coverage is full functional parity. No paid upgrades.
