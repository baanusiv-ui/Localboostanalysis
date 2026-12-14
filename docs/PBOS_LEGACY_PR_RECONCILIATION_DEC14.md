# Legacy PR reconciliation — 2026-12-14

Baseline: `216db55e6447368c1b3c76ad9f9d39e9851e9497` (protected merge of PR #61). This is a source-only reconciliation; no cloud operations, deployment, credential changes or production checks.

## Scope and evidence

Compared each of the five open PR heads against baseline using commit ancestry, the changed-file inventory and full recursive blob maps. Exact matches establish byte equality, not semantic equivalence for divergent files. The counts are relative to the merge base (GitHub compare), not a count of all differences between branch tips.

| PR | Archived head | Identical changed paths | Changed/absent paths requiring disposition |
|---|---|---:|---:|
| #7 | `3dc241cdff554f590720e03023fd606a63d49cc8` | 4 | 36 |
| #8 | `428e1ec877b6d7235982a3add0432820a1facccc` | 9 | 46 |
| #9 | `78d3632c8e87b1590dc0966cb126b018c51eaec3` | 4 | 21 |
| #14 | `e9ff8c025d4053a2dc61c915fdd1d97fe9834383` | 6 | 19 |
| #43 | `283f2c87b7034b6f412e4442ff356093cbc73e5d` | 0 | 7 |

## Selected dispositions

- #7: exact Firestore REST implementation, cache tests, auth-boundary tests and federation tests retained. The old WebsiteAdminOverviewModule is a navigation shortcut to communications/campaigns, not a native website migration; do not restore it over the current website manager and dedicated connections routes. Old identity-contract documentation is historical, not fresh security clearance. Other divergent changes need targeted semantic review.
- #8: exact GrowthPropertySettings, RBAC, readiness tests and other shared paths retained. The old historical-regression profile asserts a nonblocking historical UI phase, which conflicts with the current mandatory-phase runner and deliberate retirement of standalone POS UI. Do not restore old workflow, secret exceptions, dependency pins, rules or readiness claims. Remove the byte-identical duplicated Growth properties acceptance case from the omnibus UI test; retain the dedicated existing suite unchanged. Other divergent code remains for targeted review.
- #9: SubTabNav, primitives, dialog accessibility hook and UI primitive tests match baseline. Alias coverage is already recovered in navigation-route-coverage.test.ts. Add the missing grouped-tab acceptance assertion to the current UI suite; keep the three active bottom tabs and More, not historical counts or layout. Other divergent files are not automatically equivalent.
- #14: signed export service, contract, panel and their tests already match. The panel is mounted in Settings; add synthetic UI tests for explicit read-only verification, unavailable/configuration states and no reconciliation claims. The historical POS UI suite targets retired routes; do not restore it or the old gate documentation. Other divergent paths need targeted review.
- #43: explicitly conflicting shared-sender proposal is not compatible with independent PBOS and POS WhatsApp identities. Preserve the original branch/history, do not import its common sender configuration, routing policy or tests asserting shared mode. Current dual-app tests already cover identity, HMAC, obsolete assets, Graph compatibility, replay and signature checks. Remaining live WhatsApp readiness work stays in the current direct release gate. No assertion of live isolation is made here.

## Release limits

This PR contains documentation and synthetic tests only. No full semantic equivalence claim, no automatic legacy branch closure, no force push, no branch deletion. Remaining divergent files in #7, #8, #9 and #14 must be reviewed before final closure. Keep all required CI and the current Firestore rules blob unchanged. No production promotion.

## Follow-up conflict recovery

PR #70 merged through protected main. #43 closed as a superseded shared-sender proposal, not merged; its original branch is retained. Follow-up recovery of #7/#9 restores own-property legacy alias lookup and a route-level role gate using the current canonical registry, with synthetic acceptance checks. It preserves the present owner-only AI visibility, management-only facilities routes and existing section permission matrix rather than restoring the older route tables or role contracts. The rest of the legacy divergent files remain for semantic review; do not use ancestry-only merges as proof of functionality.
