# G1 Phase 2 — PBOS Finance & Accounting Consolidation

## Overview
Phase 2 consolidates multi-channel billing, shift-bound cash and petty-cash imprest accounting, double-entry General Ledger, financial statements, bank reconciliation, statutory GST reporting, and CSV exports into the unified **Paanagam Business OS (PBOS)** platform.

## 1. Canonical Multi-Channel Transaction Ledger
- **Channels Unified**: `pos_counter`, `falooda_pos`, `website`, and `whatsapp` orders all commit atomically into `pbosBills`, `pbosJournalEntries`, and `pbosGstRegisters` inside `src/services/pbos-internal-workflows.ts` (`recordBillAndRunWorkflows`).
- **Falooda POS Auto-Mirror**: Confirmed orders on `POST /restaurants/:restaurantId/falooda/orders` (`src/routes/falooda-pos.ts`) preserve the specialty UI and repository while automatically mirroring into the canonical ledger under idempotency key `falooda:{orderId}`.
- **Integer-Paise Arithmetic**: All prices, GST splits (5% inclusive / CGST 2.5% + SGST 2.5%), split tenders (`CASH`, `UPI`, `CARD`, `ONLINE`), discounts, and refunds execute strictly in integer paise.
- **Duplicate Suppression & Atomic Refunds**: Deterministic idempotency locks in `pbosIdempotency` prevent duplicate sales, stock deductions, or GL journals; refunds post credit notes in `pbosCreditNotes` and negative entries (`kind: 'credit_note'`) in `pbosGstRegisters`.

## 2. Shift Accounting & Blind Cashier Closing (`src/services/pbos-shift-service.ts`)
- **Active Shift Assignment**: `recordBillAndRunWorkflows` resolves active `OPEN` shifts from `pbosShifts` (or creates a default shift via `getOrCreateActiveShift`) so `bill.shiftId` and `commercialSale.shiftId` are never empty.
- **Blind Closing & Denomination Counting**: Cashiers enter physical INR note/coin counts (`normalizeDenominations` supports both numeric keys and `c500..c1` keys) and counted petty cash without seeing expected drawer balances or sales totals (`toCashierShiftView`). Variance is revealed strictly after closing.
- **Duplicate Close Guard**: Closing an already `CLOSED` shift returns HTTP `409` (`SHIFT_ALREADY_CLOSED`).
- **WhatsApp Management Report**: `formatWhatsAppShiftClosingReport` generates an itemized shift-closing summary persisted to `pbosInternalEvents`.

## 3. Petty Cash Imprest & Daily Operating Expenses (`src/services/pbos-finance-service.ts`)
- **Fixed Float Model**: Outlet petty cash imprest defaults to `₹2,000.00` (200,000 paise).
- **Voucher Approval & Ledger Posting**:
  - Cashiers submit vouchers to `pbosPettyCashExpenses` (`PENDING`).
  - Authorized managers/owners approve via `POST /api/v1/pbos/finance/petty-cash/:id/decide`, posting Debit `6400` (Operating Expense) / Credit `1020` (Petty Cash Imprest Float).
- **Replenishment Without Double Counting**: During shift closing, eligible approved petty cash expenses trigger an internal transfer journal (Debit `1020` / Credit `1010` Cash in Hand Sales Drawer), keeping operating expense recognition strictly single-counted.
- **Daily Expenses**: Categorized operating expenses (`RENT`, `SALARIES`, `UTILITIES`, `MAINTENANCE`, `MARKETING`, `HOUSEKEEPING`) post balanced journals into `pbosDailyExpenses` and `pbosJournalEntries`.

## 4. Complete Finance Module & Reconciliation
- **Financial Statements (`getFinancialStatements`)**: Real-time **Trial Balance** (`totalDebitPaise === totalCreditPaise`), **Profit & Loss**, **Balance Sheet** (`totalAssetsPaise === totalLiabilitiesPaise + totalEquityPaise`), and **Cash Flow**.
- **Investments & Capital**: `OWNER_CAPITAL`, `PARTNER_CAPITAL`, `BUSINESS_LOAN`, and `RENTAL_DEPOSIT` entries in `pbosInvestments` with balanced GL postings.
- **Bank Reconciliation (`src/services/pbos-bank-reconciliation.ts`)**:
  - Bank account management (`pbosBankAccounts`) and CSV statement parsing (`parseBankStatementCsv`).
  - Payment gateway fee deduction on match (`Debit 1030 Net + Debit 6500 Fee = Credit 1040 Gross Clearing`).
  - Audit-safe reversible unmatching (`revertBankMatch`) requiring a mandatory `reversalReason` and posting full reversal journals.
- **GST Compliance & CSV Exports**: Date-filtered **GSTR-1**, **GSTR-3B**, **HSN 2106** summaries (with symmetric credit note sign deduction), and CSV downloads (`gstr1`, `trial_balance`, `general_ledger`, `expenses`).

## 5. UI Navigation, RBAC & Firestore Security
- **Navigation (`src/config/navigation.ts`, `src/config/routeRegistry.ts`, `src/App.tsx`)**: Organized `billing` (6 subtabs), `staff_operations` (5 subtabs via `OperationsModule.tsx`), and `finance` (8 subtabs via `FinanceModule.tsx`).
- **Firestore Security (`firestore.rules`, `firebase-blueprint.json`)**: All `pbos*` collections including `pbosShifts`, `pbosPettyCashExpenses`, `pbosDailyExpenses`, `pbosInvestments`, and `pbosAccounts` strictly deny direct client SDK reads/writes (`allow read, write: if false;`) and require server-side RBAC checks (`src/lib/pbos-rbac.ts`).
