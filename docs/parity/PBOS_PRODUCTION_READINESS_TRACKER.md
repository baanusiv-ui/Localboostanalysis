# PBOS production readiness tracker

G0: PARTIAL — branch reconciliation pending.
G1: PARTIAL — implementation and fresh CI verification incomplete.

| Requirement | Status | GitHub Actions Run URL / Commit SHA |
|---|---|---|
| CI triggers and summary | CODE_READY_PENDING_CI | 8df26e7 |
| Exact electronic tender accumulation | CODE_READY_PENDING_CI | b32cda1 |
| Accountant permissions and membership | CODE_READY_PENDING_CI | b7796a2 / 9435d58 |
| Protected API organisation guard | CODE_READY_PENDING_CI | 7c5cd40 |
| Odd-paise inclusive GST and role tests | CODE_READY_PENDING_CI | 637cb56 |
| CGST/SGST persisted invariant | PARTIAL | Pending |
| Gateway fees and organisation-scoped persistence | PARTIAL | Pending |
| Blind shift close and petty cash integration | PARTIAL | Pending |
| Full Firestore organisation isolation | PARTIAL | Pending |
| PR #2 CI evidence | BLOCKED | Run URL pending; commit pending verification |

PR #2 is a main-to-development reconciliation PR. Development pushes do not synchronize its head.
No production deployment or live financial records modified.

## CI regression repair

Legacy owner/administrator fixtures now carry verified organisation and outlet scope; negative owner isolation assertions retained. Fix commit: `aa0e59c1870058bd732add98b16942f0b191090b`. CI pending; no passing result verified. [PR #1 checks](https://github.com/baanusiv-ui/Localboostanalysis/pull/1/checks).

## P0–P2 evidence review

Repository regression report dated 2026-11-29 records 357 Node, 45 Vitest, 5 Firestore, 12 UI and 3 startup tests passing (422 total), plus successful web build after frozen-source packaging retry. Source digest `86ed5db5835dff8a0899a03401b0ed77eb7edddb1ba26fba913e88e9ba637cb8`. This is recorded evidence, not a fresh run or proof of current HEAD parity. Typecheck and current-head CI remain unverified. Production readiness remains false.

P0: verify current source digest, tenant isolation and typecheck. P1: consolidate growth disciplines, optional Make provider, independent website API boundary. P2: navigation and native packaging acceptance. No production deployment or merge authorized.
