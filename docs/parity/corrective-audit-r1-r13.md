# Corrective audit R1–R13
Baseline main fac2fd4; development 94aef3e.
R3 cash-only change allocation patched in legacy engine; R5 sale and COGS event dates patched; R6 fabricated YoY bases removed. Tests added for R5/R6. CI and active caller verification pending. R1/R2/R4/R7–R13 remain open. No production certification. No historical migration.

Inventory patch: R10 valid expiry first; R11 positive finite consumption guard (fractional quantities retained); R13 stable allocation IDs (not persistence-level replay protection); R9 outlet-scoped historical fallback. Shortfall costing, BOM mutation validation, canonical caller verification and ROI/ROE remain open. Targeted FIFO tests added; CI pending.

R4: canonical refundCommercialBill already uses deterministic credit note, journal and event keys for full refunds. Legacy full cancellation journal IDs now deterministic too; regression test asserts stable IDs and balance. Partial refund amounts, cumulative caps and multiple tenders remain open. CI pending.

R1: legacy sale journal now posts unpaid credit/partial balances to customer receivables 1100 and rejects underpaid PAID status. Tests cover credit and partial tender. Canonical credit authorization, settlement and refund receivable reversal remain open; CI pending. R2 unchanged pending liability/discount policy verification.

R2: legacy journal now fails closed on LOYALTY tender rather than inventing cash; regression test added. Existing discount calculation unchanged. Active caller compatibility, atomic points debit and refund restoration remain unverified. CI pending; not a complete R2 resolution.

R7: canonical GET /finance/ledger uses getFinanceLedger, validates balanced scoped journals, filters IST business dates, reconciles GST and COGS, suppresses incomplete profitability. Corrected interest classification: account 6750 excluded from EBITDA and deducted from net profit, exposed as interestExpensePaise. UI compatibility and regression execution pending; legacy callers still require verification.

R8: canonical approved SLM/WDV schedule retained. Reject completed schedules with unexplained remaining depreciable balance; retain existing zero-charge final true-up exception. Added focused regression cases. Historical period-gap provenance and legacy caller migration remain open. CI pending.

R12: legacy POS allocates net discounts using cumulative integer proportional rounding and recalculates discounted line GST at each applicable rate. Invoice tax equals sum of line tax. No-discount behavior retained. Added mixed-rate and full-discount tests. Canonical register/journal integration and downstream line-total consumers require verification; CI pending.

CI incident 46365002759 (acb7b02): node regression failed (1 of 393) because original POS parity fixture compares pre-discount line totals against new allocated discounted lines. Typecheck, build, vitest, firestore, ui and startup passed. Updated canonical parity test: retain exact original equality when no discount; test line-tax and invoice arithmetic invariants when discounted. Pending green CI verification.

R9/R11/R13 closure increment: reject duplicate scoped lot IDs and corrupt quantity/cost; prevent same-ID cross-outlet mutation; validate historical fallback cost/date. Added Node regression. Existing shortfall return contract retained; caller enforcement and recipe validation remain pending. CI pending.

R11 increment: recipe costing rejects nonpositive/nonfinite yield and ingredient quantities and invalid prep/cook loss percentages; fractional quantities preserved. Regression added; CI and active BOM caller coverage pending.

R9/R11 canonical checkout inspection: deductFifoFromBatch already throws INSUFFICIENT_STOCK on positive remainder. Added explicit positive finite BOM quantity guard before inventory lookup/conversion, with atomic rejection regression. CI pending; no change to actual stock valuation.

R13 increment: canonical finance ledger exposes explicitly labelled nonannualised period return on closing posted equity and loan balances, with reconciled after-interest profit and null unavailable ratios. Historical journals checked for balance. Regression added. UI migration, unclosed earnings/average equity policy and CI remain pending.

R1 increment: added deterministic balanced receivable settlement posting primitive, exact positive paise and outstanding cap, cash/bank/digital debit and account 1100 credit. Tests added. Not exposed to checkout or API; atomic persistence, customer authorization, drawer attribution and refund integration remain pending. CI pending.

R1 increment: internal digital receivable settlement transaction uses canonical bill, journal and idempotency collections, hashed document IDs, owner/accountant scope and approved customer credit marker. Atomic balance update and replay regression added. Not routed or enabled; credit origination, source journal reconciliation, provider verification, cash/bank attribution and refund integration remain pending. CI pending.

R1 reconciliation increment: verify original journal balance and positive valid legs, reconcile outstanding to original receivable less scoped prior settlement records, require matching prior journal credit. Added mismatch regression. Service remains internal; payment proof and canonical credit origination not yet implemented. CI pending.

R1 Phase 4 increment: internal credit quote reuses canonical commercial pricing, exact integer paise tender sum, positive unpaid balance and cumulative exposure limit. Regression covers partial payment, limit boundary, overpayment and unchanged confirmed checkout guard. Not wired into checkout; authorization and exposure persistence, credit invoice and refund handling remain pending. CI pending.

R1 Phase 5 increment: internal owner/accountant credit policy in existing POS settings, scoped hashed key, transactional exposure check against canonical bills and policy write concurrency fence. In-memory competing origination regression added. Not exposed to API or canonical checkout; customer master identity verification, journal-backed exposure audit and real Firestore concurrency test remain pending. CI pending.

R1 Phase 6 increment: canonical confirmBillPayment rejects credit/partial states or explicit credit authorization/outstanding markers before any writes; regression verifies unchanged bills and no journal/GST creation. Existing pending checkout remains unchanged absent credit markers. Credit origination still disabled; full integration pending. CI pending.

R1 Phase 7 increment: internal unpaid counter credit checkout invokes transactional exposure guard and canonical invoice journal/GST/FIFO, records credit marker and outstanding, releases order without payment receipt. Uses pending outer state for compatibility, CREDIT commercial state; settlement recognizes this combination. Scope rejection regression added. No public route enabled. Ledger/analytics recognition, successful end-to-end fixture, payment proof, refunds and settled state transitions remain blockers. CI pending.

R1 Phase 8 increment: added canonical in-memory credit origination/settlement regression using existing commercial fixture, verifies GST, receivable journal, order release, receipt suppression, replay, exposure cap and settlement replay. Phase 7 CI verified green run 46379327165. New test CI pending; provider evidence, analytics/ledger coverage and refunds remain open.

R1 Phase 9 increment: canonical ledger coverage recognizes explicit unpaid credit invoice only with scoped balanced original receivable journal; missing or invalid credit posting counts as incomplete coverage. Added recognition regression. Phase 8 CI still running at patch time; Phase 9 CI pending. Analytics, GST label semantics, closing receivables reconciliation and provider evidence remain pending.

R1 Phase 10 increment: replay now reconciles original and prior settlements before returning; exact two-leg digital settlement validation; atomic collected total and settled timestamp. Ledger exposes period posted revenue, digital credit collections and current recorded credit outstanding separately. Outer pending/CREDIT state retained intentionally to avoid duplicate recognition; explicit settlement status remains authoritative. Current outstanding not yet reconciled against all historical journals; provider proof, UI, refunds and emulator tests pending. CI pending.

R1 Phase 11 increment: scoped all-history account 1100 reconciliation ties original credit invoices to settlement idempotency records and exact journals, rejects duplicate identities, orphan postings and balance mismatches; outstanding and collection metrics fail closed, revenue withheld when profitability coverage fails. Regression added. Phase 10 CI verified green 46383753835. Phase 11 CI pending. Unsupported legacy/manual 1100 postings require reconciliation; no automatic repair. Bank proof, refund path, UI and real emulator concurrency remain open.

## Business scope correction — counter-only café
Owner explicitly excludes credit sales and invoicing workflows. R1 credit origination is disabled at canonical checkout even for approved policies. Existing historical records and internal reconciliation code retained for compatibility; no new credit workflow activation. Replace credit success regression with rejection and paid counter regression. Reprioritize immediate payment, pending payment confirmation, split tenders, GST retail receipts, shift cash and refunds. Credit expansion phases cancelled; CI pending.

Counter R1 increment: shared exact applied-tender validation for checkout and pending confirmation, bigint sum before legacy engine, reject malformed arrays, pending overpayment, fractional/overflow tenders and unknown confirmation states. Regression added. Held/cancel/offline/UI and physical cash received/change still require active-path audit. Pending stock allocation is currently performed at capture; reservation/release semantics not yet changed. CI pending.

Counter R1 cancellation increment: internal atomic cancellation of scoped unpaid/unprepared counter bills with no payment reference or applied tender, exact original allocation release, deterministic movement, terminal cancelled state, held cart reopening when linked, regression for cancellation/replay/confirmation rejection. CI pending. No API/UI wiring yet; stock availability refresh, shift/analytics refresh, nonempty allocation and held recovery integration tests remain open. No automatic cancellation of uncertain payments.

Counter cancellation follow-up: prior CI 46394547329 green; atomic analytics refresh, original open shift revision and held-cart recheckout regression. Catalog availability recomputation and actual lot fixture, API/UI authorization still pending. CI pending.

Counter cancellation integration increment: previous CI 46397559167 green. Added protected billing:create cancellation endpoint with explicit counter roles and cost redaction, recompute affected catalog availability from scoped inventory dependencies, exact FIFO value and concurrent cancellation regression. UI wiring and endpoint authorization integration tests still pending; availability uses existing affectedSkus dependency metadata and does not independently calculate recipe yield. CI pending.

Counter UI increment: previous CI 46398458867 green. Scoped minimal unpaid counter bill projection, cashier cancellation panel and confirmation, in-flight lock, workspace refresh after success, HTTP denial regression for accountant and foreign outlet. Existing cart retained; held list refreshes. UI end-to-end successful cancellation test still pending; CI pending.

Counter cash increment: exact decimal parsing, cash received vs applied tender separation, cash-only change display, split UPI cap and underpayment rejection, pure regression tests. Cash received/change not persisted separately yet; server continues exact applied tender enforcement. Successful cancellation UI E2E remains pending. CI pending.

Counter cash audit increment: previous CI 46399912672 green. Optional confirmed cash received amount carried in encrypted checkout payload, server derives applied cash/change, persists audit atomically on bill, rejects changed received amount on replay. Legacy payloads remain supported. Regression for audit and duplicate bill/GST. Full offline recovery E2E, cancellation UI success, credit UI removal and general request fingerprint still pending. CI pending.

Consolidated POS remediation increment: baseline baf34a4 CI 46400749389 green. Canonical checkout fingerprint stored on new idempotency records, rejects altered payment/cart/actor payload while permitting online-to-offline transport replay. Actual inventory duplicate regression added. Historical records without fingerprint remain compatible. Remaining partial refund, atomic loyalty redemption, full cancellation UI acceptance, physical receipt delivery and broader offline/shift acceptance not certified. CI pending.

Offline regression evidence correction: two old fixtures expected duplicate acknowledgments for conflicting payloads (changed cash/UPI and quantity; omitted confirmed payment state). Exact replay fixtures now preserve original payment and cart data, with explicit conflict rejection assertion. Fingerprint enforcement unchanged. CI pending; remaining consolidated POS work not certified.

Scope decision: owner excludes KOT from POS acceptance; preserve existing historical kitchen fields and compatibility, no new KOT development. Confirmed checkout acknowledgments now require matching organisation, cashier, paid commercial sale and confirmed bill; offline confirmed replay cannot acknowledge cancelled/refunded/pending bills. CI pending. Partial refunds, loyalty redemption and other acceptance remain outstanding.
