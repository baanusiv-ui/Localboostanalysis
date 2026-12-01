// Adapted from paanagam-ai-pos/src/components/FinanceModules.tsx; original layout, canonical bindings.
import React, { useMemo, useState, useEffect } from 'react';
import { computeTrialBalance, DEFAULT_CHART_OF_ACCOUNTS as SOURCE_CHART } from '../../domain/pos/engines/accountingEngine';
import { formatINR, istBusinessDateKey } from '../../domain/pos/utils/formatters';
import type { JournalEntry } from '../../domain/pos/types/domain';
import type { LedgerProfitLoss } from '../../services/pbos-ledger-service';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';
const DEFAULT_CHART_OF_ACCOUNTS = SOURCE_CHART.map(a => a.code === '1030' ? { ...a, name: 'Business Bank Accounts' } : a);
export interface AccountingBindings { journalEntries: JournalEntry[]; pnl: LedgerProfitLoss | null; profitabilityAvailable: boolean }
export const OriginalFinanceAccountingModule: React.FC<{ bindings: AccountingBindings }> = ({ bindings }) => {
  const { journalEntries, pnl, profitabilityAvailable } = bindings;
  const [tab, setTab] = useState<'PNL' | 'TRIAL' | 'LEDGER' | 'COA'>(profitabilityAvailable ? 'PNL' : 'TRIAL');

  useEffect(() => { if (!profitabilityAvailable) setTab(current => current === 'PNL' ? 'TRIAL' : current); }, [profitabilityAvailable]);
  const trial = useMemo(() => computeTrialBalance(journalEntries), [journalEntries]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Double-Entry Accounting & Profit & Loss</h1>
          <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2]">
            Deterministic paise arithmetic · Trial Balance Verified:{' '}
            {trial.balanced ? 'Balanced (Debits = Credits)' : 'Out of Balance'}
          </p>
        </div>
        <div className="flex gap-1 p-1 rounded-lg bg-[#F3ECE1] dark:bg-[#261E1D]">
          {(
            [
              { id: 'PNL', label: 'Profit & Loss' },
              { id: 'TRIAL', label: 'Trial Balance' },
              { id: 'LEDGER', label: 'General Ledger' },
              { id: 'COA', label: 'Chart of Accounts' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              disabled={t.id === 'PNL' && !profitabilityAvailable}
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                tab === t.id ? 'bg-white dark:bg-[#1D1716] text-[#3478C9] dark:text-[#EAB344] shadow-sm' : ''
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'PNL' && profitabilityAvailable && pnl && (
        <div className="p-6 rounded-xl bg-white dark:bg-[#1D1716] border border-[#E6DDD0] dark:border-[#2E2422] max-w-3xl space-y-3 text-sm">
          <h2 className="text-base font-bold pb-2 border-b border-[#E6DDD0] dark:border-[#2E2422]">
            Income Statement (P&L) — Excl. Petty Cash Replenishment Transfers
          </h2>
          <div className="flex justify-between">
            <span>Billed Sales (Incl. GST)</span>
            <span className="font-mono-tabular">{formatINR(pnl.grossSalesPaise)}</span>
          </div>
          <div className="flex justify-between text-[#6B5D57]">
            <span>Discounts already included</span>
            <span className="font-mono-tabular">{formatINR(pnl.discountsPaise)}</span>
          </div>
          <div className="flex justify-between text-[#6B5D57]">
            <span>GST on billed sales</span>
            <span className="font-mono-tabular">-{formatINR(pnl.gstCollectedPaise)}</span>
          </div>
          <div className="flex justify-between font-semibold pt-2 border-t border-[#E6DDD0]/60">
            <span>Net Revenue (Excl. GST)</span>
            <span className="font-mono-tabular">{formatINR(pnl.netSalesExclGstPaise)}</span>
          </div>
          <div className="flex justify-between text-[#6B5D57]">
            <span>Less: Posted Cost of Goods & Stock Losses</span>
            <span className="font-mono-tabular">-{formatINR(pnl.cogsPaise)}</span>
          </div>
          <div className="flex justify-between font-semibold text-[#1E4D3B] dark:text-[#6EE7B7] pt-2 border-t border-[#E6DDD0]/60">
            <span>Gross Profit ({pnl.grossMarginPct === null ? "—" : `${pnl.grossMarginPct}%`})</span>
            <span className="font-mono-tabular">{formatINR(pnl.grossProfitPaise)}</span>
          </div>
          <div className="flex justify-between text-[#6B5D57]">
            <span>Less: Operating Expenses</span>
            <span className="font-mono-tabular">-{formatINR(pnl.operatingExpensesPaise)}</span>
          </div>
          <div className="flex justify-between font-semibold">
            <span>Other Recorded Income</span>
            <span className="font-mono-tabular">{formatINR(pnl.otherIncomePaise)}</span>
          </div>
          <div className="flex justify-between font-semibold">
            <span>EBITDA</span>
            <span className="font-mono-tabular">{formatINR(pnl.ebitdaPaise)}</span>
          </div>
          <div className="flex justify-between text-[#6B5D57]">
            <span>Less: Posted Depreciation</span>
            <span className="font-mono-tabular">-{formatINR(pnl.monthlyDepreciationPaise)}</span>
          </div>
          <div className="flex justify-between text-base font-bold pt-2 border-t border-[#E6DDD0] dark:border-[#2E2422]">
            <span>Posted Net Result ({pnl.netMarginPct === null ? "—" : `${pnl.netMarginPct}%`})</span>
            <span className="font-mono-tabular">{formatINR(pnl.netProfitPaise)}</span>
          </div>
        </div>
      )}

      {tab === 'TRIAL' && (
        <div className="p-5 rounded-xl bg-white dark:bg-[#1D1716] border border-[#E6DDD0] dark:border-[#2E2422] overflow-x-auto">
          <ResponsiveTableContainer ariaLabel="Trial balance">
        <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E6DDD0] dark:border-[#2E2422] text-left text-xs text-[#6B5D57]">
                <th className="py-2">Code</th>
                <th className="py-2">Account</th>
                <th className="py-2 text-right">Debit</th>
                <th className="py-2 text-right">Credit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6DDD0]/60 dark:divide-[#2E2422]">
              {trial.rows.map((r) => (
                <tr key={r.code}>
                  <td className="py-2 font-mono-tabular text-xs">{r.code}</td>
                  <td className="py-2 text-xs">{r.name}</td>
                  <td className="py-2 text-right font-mono-tabular text-xs">
                    {formatINR(r.debitPaise)}
                  </td>
                  <td className="py-2 text-right font-mono-tabular text-xs">
                    {formatINR(r.creditPaise)}
                  </td>
                </tr>
              ))}
              <tr className="font-bold border-t-2 border-[#3478C9]">
                <td className="py-2.5" colSpan={2}>
                  Total ({trial.balanced ? 'Balanced' : 'Mismatch'})
                </td>
                <td className="py-2.5 text-right font-mono-tabular">
                  {formatINR(trial.totalDebitPaise)}
                </td>
                <td className="py-2.5 text-right font-mono-tabular">
                  {formatINR(trial.totalCreditPaise)}
                </td>
              </tr>
            </tbody>
          </table>
        </ResponsiveTableContainer>
        </div>
      )}

      {tab === 'LEDGER' && (
        <div className="space-y-3">
          {journalEntries.map((je) => (
            <div
              key={je.id}
              className="p-4 rounded-xl bg-white dark:bg-[#1D1716] border border-[#E6DDD0] dark:border-[#2E2422] text-xs space-y-2"
            >
              <div className="flex justify-between font-semibold">
                <span>
                  {istBusinessDateKey(je.date)} · {je.referenceId} · {je.narration}
                </span>
                <span className="font-mono-tabular">Posted by {je.postedBy}</span>
              </div>
              {je.lines.map((l, idx) => (
                <div key={idx} className="flex justify-between text-[#6B5D57] dark:text-[#B6A9A2]">
                  <span>
                    {l.accountCode} {l.accountName}
                  </span>
                  <span className="font-mono-tabular">
                    Dr {formatINR(l.debitPaise)} / Cr {formatINR(l.creditPaise)}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {tab === 'COA' && (
        <div className="p-5 rounded-xl bg-white dark:bg-[#1D1716] border border-[#E6DDD0] dark:border-[#2E2422] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {DEFAULT_CHART_OF_ACCOUNTS.map((acc) => (
            <div
              key={acc.code}
              className="p-3 rounded-lg bg-[#FAF6F0] dark:bg-[#261E1D] text-xs flex justify-between"
            >
              <span>
                <strong className="font-mono-tabular">{acc.code}</strong> · {acc.name}
              </span>
              <span className="text-[#6B5D57]">{acc.type}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
