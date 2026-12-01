# PBOS parity audit and integrity changes

This branch is an incomplete parity implementation and is **not production ready**. No production
database, source repository, authentication record, message provider or social account was changed.
No deployment or live migration was executed. `main` remains at the verified baseline
`b46791aaba2acb0b2c04ed65d32ed55013fefd26`.

## Evidence and feature matrix

- `feature-parity-matrix.csv` contains 59 requested feature rows with original paths, master evidence,
  route, API, collection, permissions, wiring, test coverage, missing behavior and priority.
- `source-inventory.json` indexes 589 tracked files across all five repositories, including static
  exports, literal collections, SQLite table declarations, localStorage keys and route declarations.
  This is a discovery index, not a claim that every function was semantically audited or UI-tested.
- `website-comparison.json` compares Git blobs for shared website paths. All shared paths except
  `server.ts` are identical. Preserve the `baanusiv-ui` server version: it adds signed Meta deletion
  callbacks and a request-status endpoint. Both versions still use SQLite; neither is a canonical
  Firestore migration implementation.
- `jothy-website-tree.json` records the connected-account tree. Its different `server.ts` was fetched
  through that account; shared content was inspected from the identical first-website blobs.
  SQLite database/WAL binaries were not opened, copied into the master, or modified.

Reproduce inventory from the read-only source checkouts with `node scripts/audit-pbos-sources.mjs`.
Rebuild the matrix with `node scripts/build-pbos-parity-matrix.mjs`. Preserve source commit pins.

## Changes implemented

1. Replaced new plaintext offline captures with an IndexedDB AES-GCM outbox. Web Crypto provisions
   a random non-extractable key for each signed-in user/outlet on a device. Associated data binds
   ciphertext to the scope and stable bill key. Two tabs cannot overwrite the key or another bill.
2. Capture is committed before any billing request and before clearing the cart. Requests interrupted
   after a durable server commit retain the same key for replay. Only individually acknowledged
   submitted keys with bill IDs are removed; partial failures and records added by another tab remain.
3. Permanent per-item failures are retained for review and excluded from ordinary sync. Storage,
   decryption and missing-key errors surface instead of returning an empty successful queue.
4. Counter payment is explicitly pending unless the cashier marks it received; WhatsApp opt-in is
   unchecked by default. Offline replay preserves pending/confirmed state. Refunded bills cannot be
   re-confirmed. Cross-outlet reuse of a bill key returns a conflict rather than another outlet's bill.
5. Counter and offline HTTP APIs accept only SKU/quantity; pricing/tax overrides are not trusted from
   browser payloads. Invalid fractional quantities/prices use permanent validation errors. Missing BOM
   inventory fails instead of allowing the sale to silently bypass stock deduction.
6. Admin Firestore adapter stages writes until all reads finish. REST reads are uncached and carry the
   commit's transaction selector. No operational fixtures are auto-seeded by production adapters.
7. Top-level canonical Firestore collections deny direct client reads/writes. They are served through
   verified API roles and outlets using Admin SDK IAM. Deploying this rules change requires Admin SDK
   credentials; legacy `PBOS_PREFER_REST_AUTH=1` cannot be used with these rules. Rules were tested locally,
   not deployed. Other legacy restaurant namespaces retain existing rules and need further audit.
8. Removed the server recovery-vault hardcoded and general-credential secret fallbacks. A dedicated
   32+ character configured key is mandatory for that server helper. Browser keys are separate.
9. Migration backups discover all root collections and fail on subcollection enumeration errors.
   Unknown mappings block before operational writes. Failure to read existing target data no longer
   turns into an empty target. Production live runs require approval tied to a specific backup checksum;
   resume must match source, mode and approved backup. SOP source repository configuration is corrected.
10. Preserved five original POS engine test files and their test-only dependencies under
    `tests/original-pos`, with a fail-closed Firebase boundary. Fixed an existing default Admin app
    bootstrap error exposed when a named app already exists. Removed revenue-bearing workflow summary
    strings from non-financial overview responses.

## Missing module list

Missing operational adaptations include held bills; returns/refunds and credit notes; original receipt
printer/PDF configuration; petty cash; daily expenses; supplier register; full procurement; physical
stock audit; cost history; double-entry journals; investment/capital; fixed assets/QR; bank matching;
enterprise CSV; module pinning; employees/attendance/payroll; SOP training sign-offs; maintenance;
housekeeping; compliance/licences; branches/franchises; complete original SOP screens, batch/yield,
food safety and inspector; privacy/deletion callback persistence; and the complete guided migration UI.

The Workforce & Facilities and Governance & Integration grouped sub-tabs have not been restored.
The existing 14 sections are preserved. No placeholder screens or empty grouped tabs were added.

CCTV, workforce productivity and energy telemetry additionally require real authorized gateways and
records. Original workforce source hardcodes productivity values and claims NVR bookmark synchronization
from ordinary sales; those claims must not be imported as live facts. Preserve protected equipment
cutoff exemptions, excluded private areas, access logs, retention controls and human review.

## Logical mismatches and remaining P0 security/data findings

- **Billing arithmetic:** original POS uses integer paise, tax-inclusive prices, detailed split tenders,
  size/modifier pricing and GL effects. Master bills use a simpler INR subtotal plus GST model. Restoring
  original screens without reconciling these contracts would change commercial totals.
- **FIFO versus FEFO:** master `deductFifoFromBatch` sorts expiry date. True receipt-date FIFO, expired-lot
  blocking, historical allocations and returns/wastage reversal need original engine adaptation.
- **Separate specialty ledger:** Falooda repository still stores transactions separately. Adapt its
  complete original modifiers/KOT to canonical bills; do not migrate its totals as a second sales ledger.
- **Receipt crash/timeout:** there is still a commit-to-dispatch crash gap. A stable local key alone does
  not prove provider-side deduplication. Durable dispatch intent, transactional worker claims, uncertain
  acceptance reconciliation and webhook mapping must be implemented before automatic receipts are
  certified. Existing retries can race. Do not claim exactly-once delivery from the passing mock tests.
- **Global menu scope:** catalog IDs are shared SKUs and website availability can be updated globally
  from one outlet. Add scoped canonical catalog IDs or an explicit shared-product/outlet-availability
  model before multi-outlet rollout. Organisation ownership also needs explicit canonical modelling.
- **Legacy analytics:** Intelligence legacy restaurant datasets coexist with `pbos*` records. Inventory
  and reconcile consumers before removing external POS/Website/SOP handshakes. No handshakes were removed.
- **Migration:** current normalization adds IDs/outlets but does not adapt full original schemas or
  paise/INR semantics. Backups remain single Firestore documents, with a 1 MiB risk, and are not complete
  encrypted archives. Subcollection reading is recursive, writing is only one nested level and rollback
  only deletes parents. Rollback lacks compare-and-swap protection for subsequent legitimate edits.
  Approval identity is verified at the route but still needs a durable approval audit and full review UI.
- **Source completeness:** dynamic Firestore paths, missing-parent subcollections, auth identities,
  Storage/media, source browser pending transactions, SQLite WAL-consistent snapshots and consent
  records need dedicated adapters. Static collection literals cannot prove a complete live inventory.
- **Offline legacy records:** the previous plaintext key is detected and preserved for administrator
  review. It is not silently attributed to the current user. A reviewed encrypted import and blocked-bill
  repair UI remain required. Browser storage eviction/site clearing or device loss is not protected by
  IndexedDB encryption. Non-extractable keys do not protect against compromised same-origin code.
- **Legacy API permissions:** focused PBOS checks and direct-client denial are tested; every other legacy
  API and route has not received full end-to-end role/outlet certification. Production secret storage,
  webhook scopes, API rate limits and all external credential paths need further audit.

## Wiring

Current billing path:

```text
PBOS checkout -> encrypted device outbox (user + outlet + stable key)
             -> authenticated PBOS API -> verified membership/role/outlet
             -> billing validation -> Firestore transaction
                    -> bill + payment state + inventory + analytics + loyalty + idempotency
             <- durable bill/per-item acknowledgment -> remove only acknowledged device records
             -> post-commit receipt dispatch -> provider acceptance record -> delivery webhook (audit incomplete)
```

Current source adaptation boundary:

```text
Original POS components/context + engines -- pending canonical state adapter --> PBOS API
Original SOP components/local records     -- pending schema/import adapter --> pbosRecipes/Sops + production
Website SQLite + WAL + auth + consent     -- pending consistent export/adapter --> canonical collections
Legacy Intelligence datasets            -- pending projection reconciliation --> canonical transaction analytics
Falooda transaction repository          -- pending billing adapter ----------> pbosBills (one sales ledger)
```

## Validation

The independently rerun unchanged baseline has **232 pass / 16 fail out of 248 tests**, 7 suites,
in this sandbox. Thus a clean reported 68-test baseline was not reproduced. Failures include denied
localhost sockets (`EACCES`), AI provider/model configuration and existing federation/SOP assertions.
Source files were not edited in the detached baseline worktree. The installed dependency set was shared
with the working branch; this is not a historical locked-dependency reproduction (baseline has bun.lock,
no npm lock). Raw local logs are ignored by git; summarized results below are reviewable.

Focused results after changes:

- `npm run test:pbos`: 31 passed, covering original PBOS tests plus billing recovery/discovery gates.
- `npm run test:offline`: 6 passed, including concurrent tabs, reopen, corruption, partial acknowledgment,
  non-extractable keys, cross-user/outlet listing isolation and aborted storage writes.
- `npm run test:original-pos`: 37 passed in five original source files. These preserve reference business
  logic, not integration parity; seed fixtures are test-only.
- `npm run test:emulator`: 4 passed using only `demo-pbos-parity` at `127.0.0.1:8085`, including actual
  Firestore billing, read-before-write behavior, concurrency, pending confirmation, rollback and rules.
- `npm run lint`: passed; `npm run build`: passed (existing large bundle warnings).

The broader working run returned 246 pass / 16 fail out of 262 tests. All 16 failure names match
the unchanged baseline. That broad run preceded the last two focused billing tests; the final focused
run includes them. Structured results and exact failure names are in `test-results.json`.

One old offline fixture now explicitly marks its payment confirmed; missing offline payment states
remain pending. No assertion was removed. New tests do not certify physical browser restart, printers,
payment providers, live receipt acceptance/delivery or every UI action through downstream automation.

## Production readiness and next work

**Do not merge/deploy as full parity or execute live migration.** The branch delivers tested integrity
repairs and source evidence, not the full requested restoration. Finish original state/schema adapters,
single sales-ledger integration, double-entry and money semantics, receipt outbox, multi-outlet catalog,
complete migration UI/adapters/rollback, and UI-to-Firestore acceptance tests. Hardware connections and
production administrator approval are external prerequisites; most missing modules are unfinished
implementation, not external blockers. No additional paid service was enabled.

Production hardening evidence (2026-11-29): see [readiness-results.json](readiness-results.json), [baseline failure investigation](readiness-baseline-investigation.json), and [full regression phases](full-regression/results.json). All 408 checks passed locally; Node 24 network-isolated image smoke passed. Parity remains 2/59 complete; production readiness is not established.

Final credential-safety follow-up: all 411 discovered tests/startup checks passed locally, with zero failures or skips; lint and production build passed. Production vault operations now require a durable configured key. Additional network-isolated Node 24 checks passed: 73 financial and 3 credential recovery tests. See readiness-results.json for exact scope.

Refund/drawer checkpoint: see [refund-drawer-results.json](refund-drawer-results.json). All 422 checks passed on the frozen finance snapshot after an explicitly recorded build-timeout packaging retry; no test was removed or skipped. Cross-shift cash refund funding and historical attribution remain incomplete.
