# WACRM component reuse — Paanagam
The supplied wacrm-main archive identifies version 0.8.0, MIT (Copyright 2026 Arnas Donauskas; see `third_party/wacrm/LICENSE`). Audit source only; do not run its installer, 72 database migrations, Next.js dashboard, independent auth, paid AI services or webhook registration.

| Archive capability | Existing Paanagam authority | Reuse / remaining validation |
|---|---|---|
| Message lifecycle and provider callback monotonicity | PBOS inbox and POS receipt delivery | Adapt status ladder; no downgrade or retry from terminal delivery and no uncorrelated status mutation. Candidate tests only. |
| Contacts, deduplication, tags / conversations | Existing PBOS CRM and signed inbox projection | Preserve tenant and exact E.164 identity; assess tag/filter and contact linking without creating a new CRM store. |
| Broadcast, templates, automation, AI reply assistant | Existing PBOS approvals, consent and messaging controls | Reuse local planning only. No automated message, provider setup or campaign schedule activation in this patch. |
| Purchase/receipt history | POS authoritative sale / receipt ledger | PBOS read-only aggregate exchange; no independent sale/receipt or marketing consent inferred from purchase consent. |
| Webhook and account scope | Existing PBOS callback and established signed POS status relay | No subscription/callback change; actual shared routing and provider delivery must be acceptance-tested with controlled owner-authorized evidence. |
| Credential encryption and team authentication | Existing app credentials and Google owner authorization | Retain existing encrypted storage and permissions; do not copy secrets or install archive authentication. |

This first source slice uses WACRM's monotonic status helper in PBOS legacy and persistent inbox projection. The existing inbound/draft flow, provider IDs, tenant boundaries, approval and send switches remain intact. Conflicting replicas keep verified read/delivered evidence instead of stale failure. A missing or ambiguous receipt correlation cannot trigger a duplicate send. POS uses a separate minimized receipt ledger review contract, not a new CRM dashboard. Existing legacy WACRM widget proxy is **not** configured or activated by this work. Its lead-to-send behavior must be reviewed before any future replacement.
