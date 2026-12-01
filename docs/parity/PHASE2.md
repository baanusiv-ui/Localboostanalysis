# Phase 2 implementation checkpoints

This continues `c25bd2d` on `pbos-full-module-parity` and Draft PR #1. No production deployment,
data migration, real provider message or paid service activation was performed.

## First checkpoint: original POS production adapter and receipt prerequisites

Original source pinned at `baanusiv-ui/paanagam-ai-pos@c29e923a4c6134b9fddd0bfacb7490b06ecf0606`:
`src/engines/*`, `src/types/domain.ts`, `src/utils/*`, `src/components/PosBillingModule.tsx`, and the
bank reconciliation component from `src/components/FinanceModules.tsx`.

Production copies are under `src/domain/pos`; test fixtures and seed records are not imported.
The original billing component is adapted under `src/components/pos`, with a typed API hook instead
of the original global context. This is component-local remote data loading, not a second global store.

The canonical adapter preserves original integer paise GST-inclusive/exclusive calculations,
rounding, discounts, sizes, modifier prices, split tender details, receipt text and PDF generation.
Server catalog values own pricing; overpayments must be reduced to applied tenders before posting.
Receipt numbering keeps legacy `PG/…` behavior and uses original-style `PNG-…` numbers for commercial
checkouts, backed by durable outlet/year counters. The original hardcoded November date is corrected.
Long PDF invoices now paginate. Physical printer and Tamil PDF font acceptance are not claimed.

Held carts, full-bill commercial refunds and credit notes, printer configuration, statement credits and
exact UPI/card settlements have typed services/repositories and protected APIs. Refund posting requires
financial permission. Costs, cost history and aggregate workflow totals are redacted from cashier APIs.
Inventory allocations preserve consumed lots and costs; FIFO uses receipt date, FEFO expiry date, and
expired stock is quarantined. Missing BOM inventory fails. Draft recipes cannot drive checkout.
Unconfigured costing is explicitly marked incomplete, not certified as a zero-cost product.

Sale journals, GST entries, stock movements, bill/idempotency records and counter/KOT records commit in
the billing transaction. Refund journals, GST credit, stock disposition and analytics commit together.
Bank matching posts clearing-to-bank entries once and checks actual electronic tenders. Fees, partial
settlements and historical non-commercial records still need further adapters. No bank balance is inferred.

Receipt intents now commit with confirmed payment. Dispatch follows commit immediately; a recurring
worker recovers known-safe pending/retry work under transactional claims. Expired sending leases and
ambiguous timeouts become acceptance-uncertain and are never blindly resent. Provider acceptance,
delivery and read evidence are distinct. Signed webhook delivery evidence is stored before HTTP 200;
early evidence is replayed after acceptance persistence. Existing retry records are retained and safely
backfilled, with unknown historical acceptance requiring reconciliation. Exactly-once external delivery
is not claimed. Closed WhatsApp service windows still require an approved template configuration;
the previous unconditional service-window bypass was removed.

Wiring:

```text
Original POS UI -> encrypted outbox -> authenticated PBOS API -> authoritative paise pricing
 -> single Firestore transaction: pbosBills + orders/KOT + tenders + journals/GST + stock allocations
    + held-cart disposition + receipt counter + receipt dispatch intent + analytics
 -> individual durable acknowledgment -> remove only acknowledged device record
 -> claimed receipt dispatch -> accepted / uncertain / retry / permanent failure
 -> signed provider evidence -> delivered / read

Original bank matching UI -> statement import -> exact tender reconciliation
 -> atomic settlement journal + unique bill/statement match
```

## Coverage and unfinished work

The 59-feature matrix is updated through `phase2-updates.json`. A feature is not marked complete merely
because its backend or component exists. Original held-bill behavior has unit/concurrency and actual
UI-to-API-to-Firestore evidence. Commercial checkout, refunds, accounting, bank reconciliation, receipt
hardware, offline migration and durable receipts remain partial at the broader feature level.

Batch B now adds durable cashier-bound shifts, voucher submission/approval, approved petty expense
journals, fixed-float replenishment transfers, immutable daily-expense projections and blind cash
variance journals. Its interface is under the existing Staff / Shift Closing route. Cashier responses
omit opening floats and expected totals; only that cashier can submit a blind count. Assigning another
cashier requires verified active organisation/outlet membership. Pending vouchers/payments block closing.
Closing and checkout share an explicit write to the shift ledger revision, and configured cashiers
cannot collect outside an open shift. The real emulator race test exposed a query-phantom defect when
both operations only read the active pointer; sale, voucher, approval and open-shift refund writes now
serialize against the closing record. Native Firestore shift updates also use explicit update-time
preconditions with bounded transactional re-read on failed preconditions. Both actual UI/emulator
cases pass, including simultaneous checkout/closing. No fake terminal or cashier identity is created.

Firebase documents that emulator transaction behavior differs from production:
https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production
This evidence is local operational acceptance, not production transaction certification.

Wiring: `CanonicalShiftModule` → `/api/v1/pbos/pos/shifts` / `petty-expenses` →
`pbos-shift-accounting.ts` → canonical `pbos_cashier_shifts` (including the existing organisation-scoped
active pointer), `pbosPettyExpenses`, `pbos_petty_cash_entries`, `pbosDailyExpenses`, `pbosJournalEntries`
and durable `pbosInternalEvents`. Expense approval is a debit
to administrative expense and credit to petty cash; replenishment is debit petty / credit drawer.
Shortages debit variance expense; overages credit verified overage income. No second expense is posted
when an approved voucher enters the daily-expense projection at close.

Remote commits through `c2013c4` were integrated rather than overwritten. Their exact-money engine,
scaled inventory value conservation, tenant guards, accountant permissions and scoped finance APIs
are retained. Both shift APIs now adapt the same physical collection and pointer, with compatibility
projections for existing records. Direct finance transfers/expenses reconcile with original-engine
voucher arithmetic; vouchers link to posted petty entries without duplicate expense journals.
New encrypted captures include the organisation supplied by the verified workspace API. Existing
cross-tenant or unverified captures remain rejected and retained. A committed capture can still receive
its duplicate acknowledgment after shift closing; it cannot create a new sale outside the open shift.
The original bank matching component sends the scoped tender/fee batch contract and accepts canonical
invoice numbers. The new integration tests cover these paths; they do not certify all legacy tenant data.

A further accounting checkpoint fixes fully discounted invoices. Their original paise pricing result
can be zero while their consumed inventory still has a real cost. The sale and later-confirmation paths
now post that COGS journal independently of monetary revenue. A pre-preparation return restores the
historical lot value and reverses COGS; a prepared return transfers COGS to wastage. The zero-value refund
creates its credit note and inventory/accounting disposition without introducing a cash payment leg.
Four new lifecycle cases exercise both confirmation timings and both stock dispositions. The expanded
targeted suite passes 47 tests, existing PBOS regression passes 31, and type checking passes; full broad
regression and remaining feature acceptance remain unfinished.

The next Batch B checkpoint restores the actual original accounting and daily expense components.
Finance now exposes `accounting_ledger` and `daily_expenses` within the existing 14 sections (45 configured
routes). `CanonicalAccountingModule` binds them to protected `/api/v1/pbos/finance/ledger`, `/expenses`
and `/bank-accounts` APIs through `pbos-ledger-service.ts` and the existing canonical Firestore adapter.
No source global context or test seed is imported.

Wiring: original expense form → verified organisation/role/outlet → atomic `pbosDailyExpenses` +
`pbosJournalEntries` + audit event. Drawer-funded expenses also write the shared shift revision and
reduce its closing expectation; bank expenses require an existing scoped account reference. Masked
bank registration creates metadata, with no fabricated balance or connectivity indicator. Normal retries
reuse the same expense key, conflicting retries fail, and insufficient drawer funds are rejected.

The original ledger, trial balance, chart layout and P&L presentation now read actual scoped postings.
P&L is null when costing, invoice/register matching, unposted sales/returns or COGS reconciliation is
incomplete. Malformed monetary journals or GST records fail reconciliation. Prepared returns retain
their recorded stock loss. Depreciation is read from posted entries. CSV retains integer paise, escapes
spreadsheet formulas and includes IST business dates alongside original journal dates. Historical
unscoped records remain outside the report pending verified migration. Sale/confirmation/refund journal
dates share the corresponding durable invoice/credit-note timestamp.

Manual expense records and petty projections link to their posting journals; projection dates do not
overwrite original voucher timestamps or count replenishment as an operating expense. Timestamp period
filters use the original POS IST calendar, including records crossing midnight UTC/IST.

Acceptance includes the original expense UI and original accounting UI through verified HTTP and the
demo Firestore emulator, period-specific posted profit, cashier denial, and concurrent drawer expense/
closing without partial expense journals. Bank approval policy is preserved; the controlled positive
UI fixture is an accountant. Daily expense functional parity is complete; historical migration and
payroll-generated postings remain separate acceptance work. The matrix now has 2 COMPLETE features
and 57 incomplete features, not production readiness.

Batch B still needs all channel-ledger consolidation, capital,
assets, complete shift handover/reopening/report consumers and historical source compatibility. Batches C–K are not complete. Workforce,
facilities, governance, full SOP/Website restoration, migration archives/UI and Intelligence projections
remain implementation work rather than external blockers.

Actual hardware and any provider template approval or authorised live acceptance are genuine external
prerequisites. Missing template-mapping code and device adapters remain implementation work. No fictitious
readings, employees, camera events or bank balances are introduced.

The full suite with local sockets was rerun in test mode: 265 passed and 9 failed in that run. Eight
failures correspond to existing AI/federation/integration defects; one imported-table regression was found
and fixed without weakening its test. Focused navigation/responsiveness now passes. Full final regression
and each remaining baseline defect remain tracked; this checkpoint is not production-ready acceptance.

## G0/G1 cloud verification checkpoint

| Gate | Status | GitHub Actions Run URL / Commit SHA |
|---|---|---|
| G0 | PARTIAL — source comparison complete, branch reconciliation pending | [PR #2](https://github.com/baanusiv-ui/Localboostanalysis/pull/2) |
| G1 | PARTIAL — pricing patch and CI committed; RBAC, bank and shift integration outstanding | [Actions](https://github.com/baanusiv-ui/Localboostanalysis/actions) / 813954c62b70e16429433f688429ef300cba69af |

No fresh passing CI evidence has been verified. No production deployment authorized.
# Batch B capital and fixed asset checkpoint

The original `FinanceModules.tsx::InvestmentAssetsModule` register is now exposed at `finance / capital_assets` through `CanonicalCapitalModule` and typed `OriginalInvestmentAssets` props. There is no second application store. `GET /api/v1/pbos/finance/capital` reads only verified organisation/outlet records. `POST` on the same route requires owner/accountant authorization and atomically creates the investment or asset, journal, idempotency record and audit event.

Owner/partner contributions debit bank account 1030 and credit equity 3000. Business loan receipts credit liability 2300. Asset acquisition debits 1500 and credits 1030; acquisition amounts are recorded capitalized costs without invented input-GST credits. Bank reference metadata must already belong to this outlet. These are accounting records, not transfers or claims of live bank balances. Cash drawer funding and rental deposits are not silently routed through this bank-only workflow.

Records use integer paise, validated calendar dates, immutable operation keys and payload fingerprints. A key cannot change between capital and asset posting types. A new asset starts with zero accumulated depreciation, an explicit useful-life/method selection, optional actual warranty and a durable scoped QR identity rendered as an actual SVG QR symbol. The original assumed annual-profit floor is removed; ownership/interest terms are null rather than invented values. No source seed data is copied.

These two feature rows move from MISSING to PARTIAL. Total parity remains **2 COMPLETE / 57 incomplete**. Drawings, loan repayments, contractual terms, verified investment-return analytics, approved depreciation schedules/postings, custody/disposal/maintenance integration, scan-to-record workflow and physical label acceptance remain unfinished implementation. Historical opening balances require reviewed migration. This is not full Batch B completion or production readiness.
# Batch B capital recovery and asset posting checkpoint

`POST /api/v1/pbos/finance/capital/actions` now handles owner/accountant-approved loan principal repayments, capital returns, explicit monthly depreciation amounts and zero-proceeds asset retirement. It atomically appends `pbosCapitalActions`, the balanced journal and durable audit event while updating the original register's recovered principal or accumulated depreciation. Acquisition amounts, dates, QR identities and original acquisition journals remain intact. Read access returns the scoped action history through the existing capital-register API and original register UI.

Repayments debit loan 2300 or equity 3000 and credit bank 1030. They cannot exceed the unrecovered original principal. Depreciation debits 6600 and credits accumulated depreciation 1590, cannot exceed the book value, and has one approved posting per asset/month. A zero-proceeds retirement debits accumulated depreciation and any remaining book loss (6800), credits acquisition cost (1500), and prevents later depreciation or retirement. This is not a taxable sale/disposal workflow. Amounts require an explicit authorized approval reason; original estimated depreciation is never silently posted. Automated approved SLM/WDV schedules remain unfinished.

The Admin Firestore adapter now applies the existing durable update-time compare-and-swap protection to investment and asset records as well as shifts. Native emulator races verify that two different repayment requests cannot over-recover a loan and that two different monthly depreciation requests cannot both post. Failed preconditions commit no partial journals and are retried with fresh state. Dates cannot precede acquisition or a later posted action; altered operation retries conflict. The UI uses stable retry keys, has loading/error/success states and includes approved posting history. Taxable asset sales, interest payments, rental deposits, contractual terms, custody/maintenance/scanner workflows and reviewed historical migration remain unfinished implementation.
# Batch B approved depreciation schedules

`POST /api/v1/pbos/finance/capital/schedules` now freezes an owner/accountant-approved SLM/WDV schedule on the scoped asset. It records effective month, residual paise, original useful life/method, explicit WDV annual basis-point rate, approver, timestamp and arithmetic-rule version. Schedule approval creates an audit event and no financial journal. Amendments are rejected until a reviewed supersession workflow is implemented. Concurrent schedule approvals cannot overwrite one another.

`assetDepreciation.ts` preserves original `FinanceModules` accounting-engine annual-then-monthly rounding using BigInt, including parity tests against the actual source engine at an explicit 15% WDV rate. Residual value is protected; approved final-life true-up conserves remaining paise. A normal monthly amount that rounds to zero waits for the final useful-life charge rather than creating a zero-value journal. These safeguards are explicit canonical schedule terms, not an assertion of statutory depreciation policy.

The register calculates the next charge from actual posted depreciation. Its separate approval button posts through the existing atomic action/journal transaction. A scheduled asset cannot use an altered amount or skip its next scheduled month; future schedule charges are blocked using the IST current month. Quotes are calculated at read time, with no duplicate raw analytics store and no forecast posted automatically. The original manual approval workflow remains available for unscheduled assets. Source acquisition dates and journal references remain intact. Schedule changes, taxable disposals, contractual investment terms, custody/scanner integration and full historical/operational acceptance remain unfinished.
# Batch B refundable deposits and actual loan interest

The capital register's existing API and original UI now support `RENTAL_DEPOSIT` acquisition and `DEPOSIT_REFUND` actions. A refundable deposit debits asset account 1400 and credits registered bank account 1030; an actual refund reverses those accounts. Refunds cannot exceed the remaining deposit, including concurrent requests. Neither transaction is sales income or rent expense. Forfeitures or deductions require their own reviewed expense/write-off workflow; they are not fabricated as refunds.

`LOAN_INTEREST_PAYMENT` debits expense 6750 and credits bank 1030, preserving the original loan principal and recovered-principal fields. An actual payment/voucher reference is required and stored normalized for case-insensitive duplicate prevention per loan. The operation key still protects retries, while the reference marker also protects different keys for the same referenced interest. No rate-derived interest or external bank transfer is invented. All postings use the existing owner/accountant, verified organisation/outlet, calendar-date and bank-reference controls.

Action revisions now advance even when a payment leaves principal unchanged, so the existing update-time CAS protects interest-reference races as well as refunds. Original action fingerprints are unchanged for existing posting types, preserving previously committed retry contracts. The former invalid-kind test now uses an unknown kind because rental deposits are deliberately supported and have dedicated positive/negative accounting tests. No existing assertion was removed or skipped.
# Batch B versioned agreement records

`POST /api/v1/pbos/finance/capital/terms` records owner/accountant-approved agreement references and original ownership/nominal-interest fields. Equity records accept an explicit agreement share, loans accept an explicit nominal rate (including a genuine zero rate), and rental deposits accept an agreement reference without invented share/rate fields. Basis-point inputs have explicit integer precision. Values describe this agreement record; they are not consolidated enterprise ownership or calculated interest due.

An expected revision and operation fingerprint prevent stale overwrites and altered retries. `pbosCapitalTerms` retains each immutable revision, verified approver and timestamp, while the original investment record exposes its current approved values. Terms approval generates an audit event and no financial journal, payment or estimated return. Retrying an earlier approved operation returns its historical receipt without overwriting a newer revision. Existing acquisition, principal recovery and accounting references are preserved.

The original investment register displays actual approved source fields and agreement references; the canonical wrapper provides approval/history/loading/error/success flows. Native emulator concurrency covers two editors on one revision and a terms edit racing a loan repayment, using the existing investment update-time CAS. Cashiers cannot approve terms, and foreign funding records are denied. Verified investment-return reporting, consolidated ownership administration, deposit forfeitures, taxable asset sales, full channel posting/payroll and remaining B–K operational acceptance remain unfinished implementation, not external authorization blockers.

## Production hardening checkpoint — 2026-11-29

All 408 discovered tests and production startup checks passed: Node 345, original/certification Vitest 45, native Firestore 5, UI/API/Firestore 10, production startup 3. The isolated production frontend build also passed. Named PBOS (31), offline (6), original POS (37), emulator (5), lint and build checks passed separately. These counts overlap; they are not additive. See readiness-results.json and full-regression/results.json for source hash, phases and scope. The 16 historical failures are individually classified in readiness-baseline-investigation.json. No tests were deleted or skipped.

The complete runner discovers all suites, supplies controlled provider fixtures, rejects external test networking, uses demo Firebase Auth/Firestore, and confines fixture writes to isolated workspaces. CI invokes this runner and uploads evidence. This is local evidence, not a claim that remote CI ran.

Fixed SOP approval bypass and protected local field imports, tenant message claiming, false identity-only integration connectivity, provider-family model/configuration reporting, membership schema drift and legacy v1 API compatibility. WhatsApp evidence remains immutable while legitimate delivery/read metadata updates work. Canonical financial tests and native transaction tests remain intact.

Fixed production npm start by loading tsx, promoted tsx to runtime dependencies and aligned Docker with Node 24. The local non-root production image built successfully; with network disabled it served health and branded frontend (200) and rejected unauthenticated finance (401). No image was pushed or deployed. This smoke does not verify live database connectivity.

Parity remains 2 complete / 57 incomplete. Remaining feature implementation is distinct from authorized hardware/provider acceptance. The legacy message queue is still in-memory; durable verified channel ownership remains unfinished. Production vault secret provisioning and fail-closed handling also remain required; an unavailable local fallback key must not silently endanger credential recovery. PBOS is not production-ready.

### Credential recovery safety follow-up

`src/lib/crypto.ts` now refuses production encryption and decryption without a configured durable credential secret; development fallback remains available. Three independent-process tests cover missing-key encryption denial, missing-key decryption denial and restart recovery with the same configured secret. These tests also passed on Node 24 in a network-disabled container using read-only source mounts. Existing financial suites passed 73/73 on the production Node 24 runtime. These are additional overlapping runtime checks, not additional original feature completion. `.env.example` and the legacy deployment reference describe secret continuity; no actual secret was generated, changed or provisioned.

Final full rerun after credential safety changes: 411 passed (348 Node, 45 original/certification, 5 native Firestore, 10 UI/API/Firestore, 3 production startup); zero failures/skips. Isolated production build and lint passed. Latest source hash and phase durations are recorded in full-regression/results.json. Durable secret provisioning remains an external configuration requirement; fail-closed implementation is complete.

## Refund-aware drawer reconciliation checkpoint

Batch B continues the original refund and shift adapters. Previously any refunded bill blocked closing, and removing that guard alone would incorrectly discard its original cash tenders. The shared transaction reader in src/services/pbos-shift-drawer.ts now computes opening cash + original cash tenders - attributed cash refunds - drawer expenses - drawer-funded petty transfers with integer paise. Digital refunds preserve original cash receipts; cash refunds record drawerAttributionVersion and cashShiftId on the existing pbosCreditNotes document in the same durable transaction as the refund journal, GST reversal, inventory disposition and bill state. No parallel cash ledger is created.

Cash refunds require the original active, scoped open shift and sufficient recorded drawer funds. Refunds and closing touch the same shift revision, retaining native CAS conflict protection. Closed historical counts remain immutable. Cashier projections still hide opening/expected balances. Original refund UI remains in place with an accessible bill selector; the finance tab no longer overrides a selected ledger tab when profit coverage changes.

Endpoints: POST /api/v1/pbos/pos/refunds, POST /api/v1/pbos/pos/shifts/close, POST /api/v1/pbos/finance/expenses. Collections: pbosCreditNotes, pbosBills, pbosJournalEntries, pbosGstRegisters, pbosStockMovements, pbosInventory, pbos_cashier_shifts, pbosDailyExpenses and pbos_petty_cash_entries. Original source adapters remain traced to paanagam-ai-pos at the committed source revision above.

Remaining: cross-shift/later-day cash refunds, unlinked historical drawer funding, legacy credit-note attribution migration, all-channel consolidation and loyalty reversal. Legacy unverified attribution is blocked. No live data was migrated, no cash or external messages were sent, and no deployment occurred. This does not complete the entire Returns and refunds or Shift closing feature rows.

Verification: 422 full tests/startup checks passed (357 Node, 45 original/certification, 5 native Firestore, 12 UI/API/Firestore, 3 startup). Lint passed. The first production build exceeded the original 240-second deadline; the exact same frozen snapshot then built and passed startup with a larger bounded packaging budget. Both attempts are retained in full-regression/results.json. The runner now permits up to 10 minutes for production build; financial/test assertions are unchanged. Focused checks: 19 ledger/refund, 12 native UI, 25 Node 24 finance tests (overlapping counts). See refund-drawer-results.json.
