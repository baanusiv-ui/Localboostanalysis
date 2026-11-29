import React, { useState } from 'react';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';
import type { BankAccount, BankTransaction } from '../../domain/pos/types/domain';
import { formatINR } from '../../domain/pos/utils/formatters';
export interface BankBindings { bankAccounts: BankAccount[]; bankTransactions: BankTransaction[]; matchBankTransaction(id: string, references: string): Promise<void>; }
export const OriginalBankReconciliation: React.FC<{ bindings: BankBindings }> = ({ bindings }) => {
  const { bankAccounts, bankTransactions, matchBankTransaction } = bindings;
  const [refInputs, setRefInputs] = useState<Record<string, string>>({});

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold">Bank Reconciliation</h1>
        <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2]">
          UTR & settlement matching · Manual approval required for uncertain matches
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {bankAccounts.map((b) => (
          <div key={b.id} className="p-4 rounded-xl bg-white dark:bg-[#1D1716] border border-[#E6DDD0] dark:border-[#2E2422]">
            <p className="text-xs text-[#6B5D57]">{b.bankName} ({b.accountMasked})</p>
            <p className="text-2xl font-bold font-mono-tabular mt-1">{Number.isSafeInteger(b.balancePaise) ? formatINR(b.balancePaise) : 'Statement balance not imported'}</p>
          </div>
        ))}
      </div>

      <div className="p-5 rounded-xl bg-white dark:bg-[#1D1716] border border-[#E6DDD0] dark:border-[#2E2422] overflow-x-auto">
        <ResponsiveTableContainer>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#E6DDD0] dark:border-[#2E2422] text-left text-xs text-[#6B5D57]">
              <th className="py-2">Date & UTR</th>
              <th className="py-2">Description</th>
              <th className="py-2 text-right">Amount</th>
              <th className="py-2">Status</th>
              <th className="py-2">Ledger Match</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E6DDD0]/60 dark:divide-[#2E2422]">
            {bankTransactions.map((tx) => (
              <tr key={tx.id}>
                <td className="py-2.5 text-xs font-mono-tabular">
                  {tx.date} · {tx.utr}
                </td>
                <td className="py-2.5 text-xs">{tx.description}</td>
                <td className="py-2.5 text-right font-mono-tabular text-xs font-semibold">
                  {tx.direction === 'CREDIT' ? '+' : '-'}
                  {formatINR(tx.amountPaise)}
                </td>
                <td className="py-2.5 text-xs font-semibold">{tx.status}</td>
                <td className="py-2.5 text-xs">
                  {tx.status === 'MATCHED' ? (
                    <span className="font-mono-tabular">{tx.matchedLedgerRef}</span>
                  ) : (
                    <div className="flex gap-1.5">
                      <input
                        placeholder="Ledger Ref"
                        value={refInputs[tx.id] ?? ''}
                        onChange={(e) =>
                          setRefInputs((prev) => ({ ...prev, [tx.id]: e.target.value }))
                        }
                        className="rounded border border-[#E6DDD0] dark:border-[#2E2422] bg-[#FAF6F0] dark:bg-[#261E1D] px-2 py-1 text-xs font-mono-tabular w-32"
                      />
                      <button
                        onClick={() =>
                          matchBankTransaction(tx.id, refInputs[tx.id] || '')
                        }
                        className="px-2.5 py-1 rounded bg-[#1E4D3B] text-white text-xs font-semibold"
                      >
                        Approve Match
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </ResponsiveTableContainer>
      </div>
    </div>
  );
};
