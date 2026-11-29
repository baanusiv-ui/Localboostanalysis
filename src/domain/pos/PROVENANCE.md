# Production original POS engines

Engines, domain interfaces and pure formatting utilities originate from
`baanusiv-ui/paanagam-ai-pos@c29e923a4c6134b9fddd0bfacb7490b06ecf0606`.
No seed data, Firebase bootstrap, global context or offline persistence implementation is included.
Canonical adapters validate authoritative catalog input and apply the original deterministic engines.
`src/components/pos/OriginalPosBilling.tsx` preserves the original component with an explicit typed
API binding in place of the global context. Business-record persistence uses the existing PBOS adapter.
Phase 2 shift accounting extends the chart with verified cash overages (4900) and administrative
expenses (6700); the original arithmetic engines remain unchanged. Blind counts and imprest math
use the original shift engine with canonical transaction and permission boundaries.
Zero-total promotion invoices post inventory COGS independently of monetary revenue; their returns
restore inventory or move cost to wastage. Positive-price arithmetic continues through the original
pricing engine and the integrated exact-money corrections.
`OriginalFinanceAccounting.tsx` adapts `src/components/FinanceModules.tsx`; `OriginalDailyExpenses.tsx`
adapts `src/components/OperationsModules.tsx`. Typed API bindings replace the global context. The P&L
uses scoped posted journals, recorded GST and immutable costing evidence; depreciation comes from posted
entries. Source investment forecast defaults are outside these adapted components. Exports and report
periods use the original POS IST calendar while retaining recorded timestamps.
# Capital and fixed assets checkpoint

`src/components/pos/OriginalInvestmentAssets.tsx` adapts `src/components/FinanceModules.tsx::InvestmentAssetsModule` from the pinned original POS source. Register cards and fields are retained with typed props instead of `useBusinessOS`. The source annual-profit floor and estimated ROI/ROE/payback cards are omitted. Canonical bank-funded capital, loan and acquisition postings live in `pbos-capital-service.ts`; QR symbols encode the scoped immutable asset identity. Ownership and interest terms remain null until a future approved contract workflow; no estimated terms are asserted.
# Canonical capital actions

`pbos-capital-service.ts::postCapitalAction` adds explicit authorized principal recovery, monthly depreciation and zero-proceeds retirement adapters to the restored register. These are new durable canonical accounting operations, not copied global-context mutations or source profit estimates. The original acquisition and QR identity are preserved; action history and journals are appended atomically. Source SLM/WDV forecast calculations remain separate from approved posted charges.
# Approved schedule arithmetic

`src/domain/pos/utils/assetDepreciation.ts` adapts original `src/engines/accountingEngine.ts::buildProfitAndLoss` annual-then-monthly SLM/WDV rounding. Tests import the preserved actual original engine, with no seed-data import into production. Integer BigInt arithmetic, an explicit approved WDV rate/residual, carrying-value limits and final-life true-up make the rule durable and reviewable. An approved schedule produces a quote; only a separately authorized charge creates a journal.
# Rental deposits and referenced interest

The original `InvestmentRecord::RENTAL_DEPOSIT` type is wired to canonical bank-funded deposit assets and actual refunds through the restored register. Canonical loan-interest actions are explicit referenced expenses; the source's interest-rate metadata is not used to fabricate payments. New chart accounts 1400/6750 support these postings. Existing source repositories and archived original tests remain unchanged.
# Agreement field restoration

Original `InvestmentRecord::ownershipPercent` and `interestRatePercent` now receive explicit authorized agreement values from `pbos-capital-terms-service.ts`. Missing values remain null; immutable `pbosCapitalTerms` revisions retain the reference and approver. Source display fields are restored without reinstating estimated ROI floors or synthesizing interest payments. Approval changes metadata only; canonical journals are unaffected.
