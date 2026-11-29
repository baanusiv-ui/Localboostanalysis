import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  DollarSign,
  FileCheck,
  FileText,
  IndianRupee,
  MessageCircle,
  PlusCircle,
  Receipt,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { apiRequest, type WorkspaceRole } from '../../lib/api';
import { canViewRestrictedFinancials } from '../../lib/pbos-rbac';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

interface OperationsModuleProps {
  userRole: WorkspaceRole;
  outletId?: string;
  subTab?: string;
  onNavigateSubTab?: (tab: string) => void;
}

export function OperationsModule({
  userRole,
  outletId = 'valayapatty-main',
  subTab = 'shift_closing',
  onNavigateSubTab,
}: OperationsModuleProps) {
  const [activeTab, setActiveTab] = useState(subTab);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Active Shift State
  const [activeShift, setActiveShift] = useState<any>(null);
  const [shiftsHistory, setShiftsHistory] = useState<any[]>([]);

  // Blind Closing Denomination inputs
  const [c500, setC500] = useState('');
  const [c200, setC200] = useState('');
  const [c100, setC100] = useState('');
  const [c50, setC50] = useState('');
  const [c20, setC20] = useState('');
  const [c10, setC10] = useState('');
  const [c5, setC5] = useState('');
  const [c2, setC2] = useState('');
  const [c1, setC1] = useState('');
  const [countedPettyInr, setCountedPettyInr] = useState('');
  const [lastClosingResponse, setLastClosingResponse] = useState<any>(null);

  // Petty Cash State
  const [pettyExpenses, setPettyExpenses] = useState<any[]>([]);
  const [showPettyModal, setShowPettyModal] = useState(false);
  const [pettyCategory, setPettyCategory] = useState('Milk & Perishables');
  const [pettyPayee, setPettyPayee] = useState('');
  const [pettyDesc, setPettyDesc] = useState('');
  const [pettyAmountInr, setPettyAmountInr] = useState('');

  // Daily Expenses State
  const [dailyExpenses, setDailyExpenses] = useState<any[]>([]);
  const [showDailyExpenseModal, setShowDailyExpenseModal] = useState(false);
  const [expCategory, setExpCategory] = useState<string>('HOUSEKEEPING');
  const [expPayee, setExpPayee] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expAmountInr, setExpAmountInr] = useState('');
  const [expPaymentAccount, setExpPaymentAccount] = useState<'1010' | '1030' | '2200'>('1010');

  const canSeeFinance = canViewRestrictedFinancials(userRole);

  useEffect(() => {
    if (subTab) setActiveTab(subTab);
  }, [subTab]);

  const loadOperationalData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [activeShiftRes, shiftsRes, pettyRes, dailyRes] = await Promise.all([
        apiRequest<any>(`/api/v1/pbos/shifts/active?outletId=${encodeURIComponent(outletId)}`).catch(() => ({ shift: null })),
        apiRequest<any>(`/api/v1/pbos/shifts?outletId=${encodeURIComponent(outletId)}`).catch(() => ({ shifts: [] })),
        apiRequest<any>(`/api/v1/pbos/finance/petty-cash?outletId=${encodeURIComponent(outletId)}`).catch(() => ({ expenses: [] })),
        canSeeFinance
          ? apiRequest<any>(`/api/v1/pbos/finance/daily-expenses?outletId=${encodeURIComponent(outletId)}`).catch(() => ({ expenses: [] }))
          : Promise.resolve({ expenses: [] }),
      ]);

      setActiveShift(activeShiftRes.shift);
      setShiftsHistory(shiftsRes.shifts || []);
      setPettyExpenses(pettyRes.expenses || []);
      setDailyExpenses(dailyRes.expenses || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load operational data.');
    } finally {
      setLoading(false);
    }
  }, [outletId, canSeeFinance]);

  useEffect(() => {
    void loadOperationalData();
  }, [loadOperationalData]);

  // Denominations Total Calculation
  const totalCountedCashInr =
    (parseInt(c500 || '0', 10) * 500) +
    (parseInt(c200 || '0', 10) * 200) +
    (parseInt(c100 || '0', 10) * 100) +
    (parseInt(c50 || '0', 10) * 50) +
    (parseInt(c20 || '0', 10) * 20) +
    (parseInt(c10 || '0', 10) * 10) +
    (parseInt(c5 || '0', 10) * 5) +
    (parseInt(c2 || '0', 10) * 2) +
    (parseInt(c1 || '0', 10) * 1);

  // Blind Shift Closing Submit
  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShift?.id) {
      setError('No active open shift found.');
      return;
    }
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const denominations = {
        c500: parseInt(c500 || '0', 10),
        c200: parseInt(c200 || '0', 10),
        c100: parseInt(c100 || '0', 10),
        c50: parseInt(c50 || '0', 10),
        c20: parseInt(c20 || '0', 10),
        c10: parseInt(c10 || '0', 10),
        c5: parseInt(c5 || '0', 10),
        c2: parseInt(c2 || '0', 10),
        c1: parseInt(c1 || '0', 10),
      };

      const countedPettyCashPaise = Math.round((parseFloat(countedPettyInr) || 0) * 100);

      const res = await apiRequest<any>('/api/v1/pbos/shifts/close', {
        method: 'POST',
        headers: { 'X-Outlet-Id': outletId },
        body: JSON.stringify({
          shiftId: activeShift.id,
          denominations,
          countedPettyCashPaise,
        }),
      });

      setLastClosingResponse(res);
      setNotice(res.message || 'Shift closed successfully.');
      setC500(''); setC200(''); setC100(''); setC50(''); setC20(''); setC10(''); setC5(''); setC2(''); setC1('');
      setCountedPettyInr('');
      await loadOperationalData();
    } catch (err: any) {
      setError(err?.message || 'Failed to close shift.');
    } finally {
      setLoading(false);
    }
  };

  // Create Petty Cash Voucher
  const handleCreatePettyVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountInr = parseFloat(pettyAmountInr);
    if (!amountInr || amountInr <= 0) {
      setError('Enter a valid voucher amount.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await apiRequest('/api/v1/pbos/finance/petty-cash', {
        method: 'POST',
        headers: { 'X-Outlet-Id': outletId },
        body: JSON.stringify({
          outletId,
          shiftId: activeShift?.id || 'UNASSIGNED',
          category: pettyCategory,
          payee: pettyPayee.trim() || 'Vendor',
          description: pettyDesc.trim(),
          amountPaise: Math.round(amountInr * 100),
        }),
      });
      setNotice(`Petty cash voucher of ₹${amountInr.toFixed(2)} submitted for approval.`);
      setShowPettyModal(false);
      setPettyPayee('');
      setPettyDesc('');
      setPettyAmountInr('');
      await loadOperationalData();
    } catch (err: any) {
      setError(err?.message || 'Failed to record petty cash voucher.');
    } finally {
      setLoading(false);
    }
  };

  // Decide Petty Cash Voucher (Manager/Owner)
  const handleDecidePetty = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    setLoading(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/pbos/finance/petty-cash/${encodeURIComponent(id)}/decide`, {
        method: 'POST',
        headers: { 'X-Outlet-Id': outletId },
        body: JSON.stringify({ decision }),
      });
      setNotice(`Voucher ${decision.toLowerCase()} successfully.`);
      await loadOperationalData();
    } catch (err: any) {
      setError(err?.message || 'Failed to decide voucher.');
    } finally {
      setLoading(false);
    }
  };

  // Record Daily Expense (Manager/Owner)
  const handleCreateDailyExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountInr = parseFloat(expAmountInr);
    if (!amountInr || amountInr <= 0) {
      setError('Enter a valid daily expense amount.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await apiRequest('/api/v1/pbos/finance/daily-expenses', {
        method: 'POST',
        headers: { 'X-Outlet-Id': outletId },
        body: JSON.stringify({
          outletId,
          category: expCategory,
          description: expDesc.trim(),
          payee: expPayee.trim() || 'Payee',
          amountPaise: Math.round(amountInr * 100),
          paymentAccountCode: expPaymentAccount,
        }),
      });
      setNotice(`Operating expense of ₹${amountInr.toFixed(2)} recorded with balanced journal entry.`);
      setShowDailyExpenseModal(false);
      setExpDesc('');
      setExpPayee('');
      setExpAmountInr('');
      await loadOperationalData();
    } catch (err: any) {
      setError(err?.message || 'Failed to record daily expense.');
    } finally {
      setLoading(false);
    }
  };

  const formatPaise = (paise?: number) => {
    const val = (paise ?? 0) / 100;
    return `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#E8DEC8] dark:border-[#3E2B21] pb-4">
        <div>
          <h2 className="text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7] flex items-center gap-2">
            <UserCheck className="w-5 h-5 text-[#8B65C6]" />
            Staff & Store Operations
          </h2>
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
            Blind shift closing, fixed petty cash imprest float, daily expense register, and WhatsApp shift reports
          </p>
        </div>

        <button
          onClick={() => void loadOperationalData()}
          disabled={loading}
          className="p-1.5 self-start md:self-center bg-[#3E2723] text-[#FFF8E7] rounded-lg hover:bg-[#4F3528] disabled:opacity-50 cursor-pointer"
          title="Refresh Operational State"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Notices */}
      {error && (
        <div className="rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-green-300 dark:border-green-900 bg-green-50 dark:bg-green-950/40 p-3 text-xs text-green-800 dark:text-green-200">
          {notice}
        </div>
      )}

      {/* Navigation Subtabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
        {[
          { id: 'shift_closing', label: 'Blind Shift Closing', icon: Banknote },
          { id: 'petty_cash', label: 'Petty Cash Vouchers', icon: Receipt },
          { id: 'daily_expenses', label: 'Daily Expenses Register', icon: DollarSign },
          { id: 'shift_reconciliation', label: 'Shift Reconciliation & WhatsApp', icon: MessageCircle },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => {
                setActiveTab(tab.id);
                if (onNavigateSubTab) onNavigateSubTab(tab.id);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? 'bg-[#8B65C6] text-white shadow-sm'
                  : 'bg-white dark:bg-[#2C1C14] text-[#6B5142] dark:text-[#D4C2AD] hover:bg-slate-100 dark:hover:bg-[#3E2723]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* SUBTAB 1: BLIND SHIFT CLOSING */}
      {activeTab === 'shift_closing' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4">
              <span className="text-[11px] uppercase tracking-wider text-[#6B5142] dark:text-[#D4C2AD] block">
                Active Shift ID
              </span>
              <span className="text-sm font-mono font-bold text-[#3E2723] dark:text-[#FFF8E7] block mt-1">
                {activeShift?.id || 'NO ACTIVE SHIFT'}
              </span>
              <span className="text-[10px] text-green-600 dark:text-green-400 mt-1 block">
                Status: {activeShift?.status || 'UNKNOWN'}
              </span>
            </div>

            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4">
              <span className="text-[11px] uppercase tracking-wider text-[#6B5142] dark:text-[#D4C2AD] block">
                Cashier Terminal
              </span>
              <span className="text-sm font-semibold text-[#3E2723] dark:text-[#FFF8E7] block mt-1">
                {activeShift?.cashierName || 'Cashier'}
              </span>
              <span className="text-[10px] text-slate-500 mt-1 block">
                Opened: {activeShift?.openedAt ? new Date(activeShift.openedAt).toLocaleTimeString() : '-'}
              </span>
            </div>

            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4">
              <span className="text-[11px] uppercase tracking-wider text-[#6B5142] dark:text-[#D4C2AD] block">
                Counting Policy
              </span>
              <span className="text-xs font-semibold text-[#8B65C6] block mt-1">
                Strict Blind Cash Handover
              </span>
              <span className="text-[10px] text-slate-500 mt-1 block">
                Expected balances withheld; enter physical notes independently
              </span>
            </div>
          </div>

          {/* Blind Counting Form */}
          <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5">
            <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7] mb-3 flex items-center gap-2">
              <Coins className="w-4 h-4 text-[#8B65C6]" />
              Physical Currency Denomination Counting (Blind Submission)
            </h3>

            <form onSubmit={handleCloseShift} className="space-y-4">
              <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-9 gap-3">
                {[
                  { label: '₹500', val: c500, set: setC500 },
                  { label: '₹200', val: c200, set: setC200 },
                  { label: '₹100', val: c100, set: setC100 },
                  { label: '₹50', val: c50, set: setC50 },
                  { label: '₹20', val: c20, set: setC20 },
                  { label: '₹10', val: c10, set: setC10 },
                  { label: '₹5', val: c5, set: setC5 },
                  { label: '₹2', val: c2, set: setC2 },
                  { label: '₹1', val: c1, set: setC1 },
                ].map((note) => (
                  <div key={note.label} className="bg-slate-50 dark:bg-[#2C1C14] p-2.5 rounded-lg border border-slate-200 dark:border-[#3E2B21] text-center">
                    <label className="text-[11px] font-bold text-[#3E2723] dark:text-[#FFF8E7] block mb-1">{note.label}</label>
                    <input
                      type="number"
                      min="0"
                      value={note.val}
                      onChange={(e) => note.set(e.target.value)}
                      placeholder="0"
                      className="w-full text-center text-xs py-1 border rounded bg-white dark:bg-[#1E140F] font-mono"
                    />
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div className="p-3 bg-purple-50 dark:bg-purple-950/30 rounded-lg border border-purple-200 dark:border-purple-900">
                  <span className="text-xs text-purple-900 dark:text-purple-200 font-medium block">
                    Calculated Physical Cash Drawer Total:
                  </span>
                  <span className="text-lg font-bold text-purple-900 dark:text-purple-200">
                    ₹{totalCountedCashInr.toLocaleString('en-IN')}
                  </span>
                </div>

                <div className="p-3 bg-slate-50 dark:bg-[#2C1C14] rounded-lg border border-slate-200 dark:border-[#3E2B21]">
                  <label className="text-xs font-medium text-[#3E2723] dark:text-[#FFF8E7] block mb-1">
                    Counted Physical Petty Cash Box Balance (INR):
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={countedPettyInr}
                    onChange={(e) => setCountedPettyInr(e.target.value)}
                    placeholder="e.g. 1750.00"
                    className="w-full text-xs px-3 py-1.5 border rounded bg-white dark:bg-[#1E140F]"
                  />
                  <span className="text-[10px] text-slate-500 mt-1 block">
                    Standard Imprest Float: ₹2,000 (Target replenishment will transfer from drawer cash)
                  </span>
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={loading || !activeShift}
                  className="px-5 py-2 rounded-lg bg-[#8B65C6] text-white text-xs font-semibold hover:bg-[#7A54B5] disabled:opacity-50 cursor-pointer"
                >
                  Confirm Blind Shift Close & Compute Variance
                </button>
              </div>
            </form>
          </div>

          {/* Cashier / Manager Closing Summary Feedback */}
          {lastClosingResponse && (
            <div className="rounded-xl border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 p-5 space-y-3">
              <h4 className="text-sm font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Shift Closed Successfully — Audit Summary
              </h4>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 block">Counted Drawer Cash:</span>
                  <span className="font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                    {formatPaise(lastClosingResponse.cashierView?.countedSalesCashPaise)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Cash Variance:</span>
                  <span className={`font-bold ${(lastClosingResponse.cashierView?.cashVariancePaise || 0) < 0 ? 'text-red-600' : 'text-green-600'}`}>
                    {(lastClosingResponse.cashierView?.cashVariancePaise || 0) >= 0 ? '+' : ''}
                    {formatPaise(lastClosingResponse.cashierView?.cashVariancePaise)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Counted Petty Cash:</span>
                  <span className="font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                    {formatPaise(lastClosingResponse.cashierView?.countedPettyCashPaise)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Petty Float Replenished:</span>
                  <span className="font-bold text-blue-600">
                    {formatPaise(lastClosingResponse.cashierView?.replenishmentPaise)}
                  </span>
                </div>
              </div>

              {canSeeFinance && lastClosingResponse.managementReport && (
                <div className="mt-4 pt-3 border-t border-emerald-200 dark:border-emerald-900">
                  <span className="text-xs font-semibold text-emerald-900 dark:text-emerald-200 block mb-1">
                    Management Detailed Audit (Expected Figures):
                  </span>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                    <div>Opening Drawer Float: {formatPaise(lastClosingResponse.managementReport.openingCashPaise)}</div>
                    <div>Cash Sales Total: {formatPaise(lastClosingResponse.managementReport.cashSalesPaise)}</div>
                    <div>Expected Cash Balance: {formatPaise(lastClosingResponse.managementReport.expectedSalesCashPaise)}</div>
                    <div>Total Invoices: {lastClosingResponse.managementReport.totalBillsCount}</div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: PETTY CASH VOUCHERS */}
      {activeTab === 'petty_cash' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                Petty Cash Expense Vouchers (Imprest Float: ₹2,000)
              </h3>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                Cashier voucher entry, receipt verification, and manager approval
              </p>
            </div>
            <button
              onClick={() => setShowPettyModal(true)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#8B65C6] text-white flex items-center gap-1.5 cursor-pointer"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              New Expense Voucher
            </button>
          </div>

          <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5">
            <ResponsiveTableContainer>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-[#2C1C14] text-[#6B5142] dark:text-[#D4C2AD]">
                  <tr>
                    <th className="py-2 px-3 text-left">Voucher #</th>
                    <th className="py-2 px-3 text-left">Date</th>
                    <th className="py-2 px-3 text-left">Category</th>
                    <th className="py-2 px-3 text-left">Payee / Vendor</th>
                    <th className="py-2 px-3 text-left">Description</th>
                    <th className="py-2 px-3 text-right">Amount (INR)</th>
                    <th className="py-2 px-3 text-center">Status</th>
                    {canSeeFinance && <th className="py-2 px-3 text-center">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#3E2B21]">
                  {pettyExpenses.map((p: any) => (
                    <tr key={p.id}>
                      <td className="py-2 px-3 font-mono font-medium">{p.voucherNumber || p.id}</td>
                      <td className="py-2 px-3">{(p.createdAt || '').slice(0, 10)}</td>
                      <td className="py-2 px-3">{p.category}</td>
                      <td className="py-2 px-3">{p.payee}</td>
                      <td className="py-2 px-3 max-w-xs truncate">{p.description}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold">{formatPaise(p.amountPaise)}</td>
                      <td className="py-2 px-3 text-center">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          p.approvalStatus === 'APPROVED' ? 'bg-green-100 text-green-800' :
                          p.approvalStatus === 'REJECTED' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'
                        }`}>
                          {p.approvalStatus}
                        </span>
                      </td>
                      {canSeeFinance && (
                        <td className="py-2 px-3 text-center">
                          {p.approvalStatus === 'PENDING' && (
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                onClick={() => void handleDecidePetty(p.id, 'APPROVED')}
                                className="px-2 py-0.5 rounded bg-green-600 text-white text-[10px] font-medium cursor-pointer"
                              >
                                Approve
                              </button>
                              <button
                                onClick={() => void handleDecidePetty(p.id, 'REJECTED')}
                                className="px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-medium cursor-pointer"
                              >
                                Reject
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                  {pettyExpenses.length === 0 && (
                    <tr>
                      <td colSpan={canSeeFinance ? 8 : 7} className="py-4 text-center text-slate-500">
                        No petty cash vouchers recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          </div>

          {/* New Petty Voucher Modal */}
          {showPettyModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
              <div className="bg-white dark:bg-[#221712] rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] p-6 max-w-md w-full space-y-4">
                <h4 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                  Create Petty Cash Expense Voucher
                </h4>
                <form onSubmit={handleCreatePettyVoucher} className="space-y-3 text-xs">
                  <div>
                    <label className="block mb-1 font-medium">Category</label>
                    <input
                      type="text"
                      required
                      value={pettyCategory}
                      onChange={(e) => setPettyCategory(e.target.value)}
                      className="w-full px-3 py-2 border rounded-lg bg-slate-50 dark:bg-[#2C1C14]"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Payee / Vendor Name</label>
                    <input
                      type="text"
                      required
                      value={pettyPayee}
                      onChange={(e) => setPettyPayee(e.target.value)}
                      placeholder="e.g. Local Dairy / Market vendor"
                      className="w-full px-3 py-2 border rounded-lg bg-slate-50 dark:bg-[#2C1C14]"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Description & Purpose</label>
                    <input
                      type="text"
                      required
                      value={pettyDesc}
                      onChange={(e) => setPettyDesc(e.target.value)}
                      placeholder="e.g. Fresh ginger & lemons emergency purchase"
                      className="w-full px-3 py-2 border rounded-lg bg-slate-50 dark:bg-[#2C1C14]"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Amount (INR)</label>
                    <input
                      type="number"
                      required
                      min="1"
                      step="any"
                      value={pettyAmountInr}
                      onChange={(e) => setPettyAmountInr(e.target.value)}
                      placeholder="e.g. 250.00"
                      className="w-full px-3 py-2 border rounded-lg bg-slate-50 dark:bg-[#2C1C14]"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-3">
                    <button
                      type="button"
                      onClick={() => setShowPettyModal(false)}
                      className="px-3 py-1.5 rounded-lg border text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className="px-4 py-1.5 rounded-lg bg-[#8B65C6] text-white font-medium cursor-pointer"
                    >
                      Submit Voucher
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: DAILY OPERATING EXPENSES */}
      {activeTab === 'daily_expenses' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                Daily Operating Expenses Register
              </h3>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                Salaries, rent, electricity, marketing, and utilities (balanced double-entry journal)
              </p>
            </div>
            {canSeeFinance && (
              <button
                onClick={() => setShowDailyExpenseModal(true)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#3E2723] text-white flex items-center gap-1.5 cursor-pointer"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                Record Operating Expense
              </button>
            )}
          </div>

          <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5">
            <ResponsiveTableContainer>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-[#2C1C14] text-[#6B5142] dark:text-[#D4C2AD]">
                  <tr>
                    <th className="py-2 px-3 text-left">Date</th>
                    <th className="py-2 px-3 text-left">Category</th>
                    <th className="py-2 px-3 text-left">Payee</th>
                    <th className="py-2 px-3 text-left">Description</th>
                    <th className="py-2 px-3 text-right">Amount (INR)</th>
                    <th className="py-2 px-3 text-left">Approved By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#3E2B21]">
                  {dailyExpenses.map((exp: any) => (
                    <tr key={exp.id}>
                      <td className="py-2 px-3">{(exp.createdAt || '').slice(0, 10)}</td>
                      <td className="py-2 px-3 font-semibold text-slate-700 dark:text-slate-300">{exp.category}</td>
                      <td className="py-2 px-3">{exp.payee}</td>
                      <td className="py-2 px-3 max-w-xs truncate">{exp.description}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-red-600 dark:text-red-400">
                        {formatPaise(exp.amountPaise)}
                      </td>
                      <td className="py-2 px-3 text-slate-500">{exp.approvedBy}</td>
                    </tr>
                  ))}
                  {dailyExpenses.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-4 text-center text-slate-500">
                        No daily operating expenses registered yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          </div>

          {/* New Daily Expense Modal */}
          {showDailyExpenseModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
              <div className="bg-white dark:bg-[#221712] rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] p-6 max-w-md w-full space-y-4">
                <h4 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                  Record Daily Operating Expense
                </h4>
                <form onSubmit={handleCreateDailyExpense} className="space-y-3 text-xs">
                  <div>
                    <label className="block mb-1 font-medium">Expense Category</label>
                    <select
                      value={expCategory}
                      onChange={(e) => setExpCategory(e.target.value)}
                      className="w-full px-3 py-2 border rounded-lg bg-slate-50 dark:bg-[#2C1C14]"
                    >
                      <option value="SALARIES">Salaries & Wages (6100)</option>
                      <option value="RENT">Rent & Premises (6200)</option>
                      <option value="ELECTRICITY">Electricity, Gas & Water (6300)</option>
                      <option value="HOUSEKEEPING">Housekeeping & Maintenance (6400)</option>
                      <option value="REPAIRS">Repairs & Maintenance (6400)</option>
                      <option value="MARKETING">Marketing & Commissions (6500)</option>
                      <option value="ADMIN">Administrative Licences (6400)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Payee / Recipient</label>
                    <input
                      type="text"
                      required
                      value={expPayee}
                      onChange={(e) => setExpPayee(e.target.value)}
                      placeholder="e.g. Landlord / TNEB Electricity Board"
                      className="w-full px-3 py-2 border rounded-lg bg-slate-50 dark:bg-[#2C1C14]"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Description</label>
                    <input
                      type="text"
                      required
                      value={expDesc}
                      onChange={(e) => setExpDesc(e.target.value)}
                      placeholder="e.g. October monthly electricity bill"
                      className="w-full px-3 py-2 border rounded-lg bg-slate-50 dark:bg-[#2C1C14]"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Amount (INR)</label>
                    <input
                      type="number"
                      required
                      min="1"
                      step="any"
                      value={expAmountInr}
                      onChange={(e) => setExpAmountInr(e.target.value)}
                      placeholder="e.g. 4500.00"
                      className="w-full px-3 py-2 border rounded-lg bg-slate-50 dark:bg-[#2C1C14]"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Payment Account</label>
                    <select
                      value={expPaymentAccount}
                      onChange={(e) => setExpPaymentAccount(e.target.value as any)}
                      className="w-full px-3 py-2 border rounded-lg bg-slate-50 dark:bg-[#2C1C14]"
                    >
                      <option value="1010">Cash in Hand Sales Drawer (1010)</option>
                      <option value="1030">HDFC Business Bank Account (1030)</option>
                      <option value="2200">Accounts Payable Supplier Credit (2200)</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-3">
                    <button
                      type="button"
                      onClick={() => setShowDailyExpenseModal(false)}
                      className="px-3 py-1.5 rounded-lg border text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className="px-4 py-1.5 rounded-lg bg-[#3E2723] text-white font-medium cursor-pointer"
                    >
                      Post Balanced Journal
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 4: SHIFT RECONCILIATION */}
      {activeTab === 'shift_reconciliation' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
            <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7]">
              Shift Reconciliation Audit & Closed Shifts History
            </h3>
            <ResponsiveTableContainer>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-[#2C1C14] text-[#6B5142] dark:text-[#D4C2AD]">
                  <tr>
                    <th className="py-2 px-3 text-left">Shift ID</th>
                    <th className="py-2 px-3 text-left">Cashier</th>
                    <th className="py-2 px-3 text-left">Opened</th>
                    <th className="py-2 px-3 text-left">Closed</th>
                    <th className="py-2 px-3 text-right">Opening Float</th>
                    <th className="py-2 px-3 text-right">Counted Cash</th>
                    <th className="py-2 px-3 text-right">Cash Variance</th>
                    <th className="py-2 px-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#3E2B21]">
                  {shiftsHistory.map((s: any) => (
                    <tr key={s.id}>
                      <td className="py-2 px-3 font-mono font-medium">{s.id}</td>
                      <td className="py-2 px-3">{s.cashierName}</td>
                      <td className="py-2 px-3 text-slate-500">{(s.openedAt || '').slice(0, 16)}</td>
                      <td className="py-2 px-3 text-slate-500">{(s.closedAt || '-').slice(0, 16)}</td>
                      <td className="py-2 px-3 text-right font-mono">{formatPaise(s.openingCashPaise)}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold">
                        {s.countedSalesCashPaise !== undefined ? formatPaise(s.countedSalesCashPaise) : '-'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold">
                        {s.cashVariancePaise !== undefined ? (
                          <span className={s.cashVariancePaise < 0 ? 'text-red-600' : 'text-green-600'}>
                            {s.cashVariancePaise >= 0 ? '+' : ''}{formatPaise(s.cashVariancePaise)}
                          </span>
                        ) : '-'}
                      </td>
                      <td className="py-2 px-3 text-center">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          s.status === 'CLOSED' ? 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200' : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {s.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {shiftsHistory.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-4 text-center text-slate-500">
                        No shift history records available.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          </div>
        </div>
      )}
    </div>
  );
}
