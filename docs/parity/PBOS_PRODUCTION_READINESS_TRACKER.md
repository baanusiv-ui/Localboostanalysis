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
