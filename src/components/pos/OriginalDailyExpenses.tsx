// Adapted from paanagam-ai-pos/src/components/OperationsModules.tsx; no global context or seed imports.
import React, { useState, useRef } from 'react';
import type { DailyExpense } from '../../domain/pos/types/domain';
import { formatINR, istBusinessDateKey } from '../../domain/pos/utils/formatters';
import { rupeesToPaise } from '../../services/pbos-exact-money';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';
export interface ExpenseBindings { dailyExpenses: Array<DailyExpense & { businessDate?: string }>; disabled?: boolean; addDailyExpense(input: Pick<DailyExpense,'category'|'payee'|'description'|'amountPaise'>): Promise<boolean> }
export const OriginalDailyExpenses: React.FC<{ bindings: ExpenseBindings }> = ({ bindings }) => {
  const { dailyExpenses, addDailyExpense } = bindings;
  const [category, setCategory] = useState<DailyExpense['category']>('ELECTRICITY');
  const [payee, setPayee] = useState('');
  const [description, setDescription] = useState('');
  const [amountRupees, setAmountRupees] = useState('');

  const [posting, setPosting] = useState(false);
  const [localError, setLocalError] = useState('');
  const pending = useRef(false);
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault(); if (pending.current) return;
    pending.current = true; setPosting(true); setLocalError('');
    try {
      const amountPaise = rupeesToPaise(amountRupees);
      if (!payee.trim() || !description.trim() || amountPaise <= 0) throw new Error('Enter payee, description and a positive amount.');
      if (!await addDailyExpense({ category, payee: payee.trim(), description: description.trim(), amountPaise })) return;
      setPayee(''); setDescription(''); setAmountRupees('');
    } catch (e: any) { setLocalError(e.message); }
    finally { pending.current = false; setPosting(false); }
  };
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold">Daily Operating Expenses</h1>
        <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2]">
          Auto-posts balanced General Ledger entries · Excludes inventory purchases & petty cash replenishment transfers
        </p>
      </div>

      {localError && <p role="alert">{localError}</p>}<form
        onSubmit={handleSubmit}
        className="p-4 rounded-xl bg-white dark:bg-[#1D1716] border border-[#E6DDD0] dark:border-[#2E2422] grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
      >
        <div>
          <label className="block text-xs text-[#6B5D57] mb-1">Category</label>
          <select
            aria-label="Expense category" disabled={posting || bindings.disabled} value={category}
            onChange={(e) => setCategory(e.target.value as DailyExpense['category'])}
            className="w-full rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-[#FAF6F0] dark:bg-[#261E1D] px-2.5 py-2 text-xs"
          >
            <option value="ELECTRICITY">Electricity</option>
            <option value="RENT">Rent</option>
            <option value="SALARIES">Salaries</option>
            <option value="GAS">Commercial LPG</option>
            <option value="HOUSEKEEPING">Housekeeping</option>
            <option value="MARKETING">Marketing</option>
            <option value="REPAIRS">Repairs & Maintenance</option>
            <option value="ADMIN">Admin</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-[#6B5D57] mb-1">Payee</label>
          <input
            aria-label="Expense payee" disabled={posting || bindings.disabled} value={payee}
            onChange={(e) => setPayee(e.target.value)}
            className="w-full rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-[#FAF6F0] dark:bg-[#261E1D] px-2.5 py-2 text-xs"
          />
        </div>
        <div>
          <label className="block text-xs text-[#6B5D57] mb-1">Description</label>
          <input
            aria-label="Expense description" disabled={posting || bindings.disabled} value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-[#FAF6F0] dark:bg-[#261E1D] px-2.5 py-2 text-xs"
          />
        </div>
        <div>
          <label className="block text-xs text-[#6B5D57] mb-1">Amount (₹)</label>
          <input
            type="number"
            min={0.01} step={0.01}
            aria-label="Expense amount in rupees" disabled={posting || bindings.disabled} value={amountRupees}
            onChange={(e) => setAmountRupees(e.target.value)}
            className="w-full rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-[#FAF6F0] dark:bg-[#261E1D] px-2.5 py-2 text-xs font-mono-tabular"
          />
        </div>
        <button
          type="submit" disabled={posting || bindings.disabled}
          className="py-2 px-4 rounded-lg bg-[#3478C9] text-white text-xs font-semibold"
        >
          Post Expense
        </button>
      </form>

      <div className="p-5 rounded-xl bg-white dark:bg-[#1D1716] border border-[#E6DDD0] dark:border-[#2E2422] overflow-x-auto">
        <ResponsiveTableContainer ariaLabel="Daily expenses">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#E6DDD0] dark:border-[#2E2422] text-left text-xs text-[#6B5D57]">
              <th className="py-2">Business Date</th>
              <th className="py-2">Category</th>
              <th className="py-2">Description</th>
              <th className="py-2">Payee</th>
              <th className="py-2">Approved By</th>
              <th className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E6DDD0]/60 dark:divide-[#2E2422]">
            {dailyExpenses.map((e) => (
              <tr key={e.id}>
                <td className="py-2.5 text-xs">{e.businessDate || istBusinessDateKey(e.createdAt)}</td>
                <td className="py-2.5 text-xs font-semibold">{e.category}</td>
                <td className="py-2.5 text-xs">{e.description}</td>
                <td className="py-2.5 text-xs">{e.payee}</td>
                <td className="py-2.5 text-xs text-[#6B5D57]">{e.approvedBy}</td>
                <td className="py-2.5 text-right font-mono-tabular font-semibold">
                  {formatINR(e.amountPaise)}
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
