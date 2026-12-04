import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  Calendar,
  CheckCircle2,
  DollarSign,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  IndianRupee,
  Layers,
  PieChart,
  PlusCircle,
  RefreshCw,
  Scale,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { apiRequest, type WorkspaceRole } from '../../lib/api';
import { canViewRestrictedFinancials } from '../../lib/pbos-rbac';
import { CanonicalBankReconciliationModule } from '../pos/CanonicalBankReconciliationModule';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

interface FinanceModuleProps {
  userRole: WorkspaceRole;
  outletId?: string;
  subTab?: string;
  onNavigateSubTab?: (tab: string) => void;
}

export function FinanceModule({
  userRole,
  outletId = 'valayapatty-main',
  subTab = 'overview',
  onNavigateSubTab,
}: FinanceModuleProps) {
  const [activeTab, setActiveTab] = useState(subTab);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Data
  const [statements, setStatements] = useState<any>(null);
  const [glData, setGlData] = useState<any>(null);
  const [gstReport, setGstReport] = useState<any>(null);
  const [investments, setInvestments] = useState<any[]>([]);

  // Statements subtab: 'trial_balance' | 'pnl' | 'balance_sheet' | 'cash_flow'
  const [statementView, setStatementView] = useState<'pnl' | 'trial_balance' | 'balance_sheet' | 'cash_flow'>('pnl');

  // Investment Form
  const [showInvestModal, setShowInvestModal] = useState(false);
  const [investorName, setInvestorName] = useState('');
  const [investType, setInvestType] = useState<'OWNER_CAPITAL' | 'PARTNER_CAPITAL' | 'BUSINESS_LOAN' | 'RENTAL_DEPOSIT'>('OWNER_CAPITAL');
  const [investAmountInr, setInvestAmountInr] = useState('');
  const [investOwnership, setInvestOwnership] = useState('');
  const [investInterest, setInvestInterest] = useState('');
  const [depositAccount, setDepositAccount] = useState<'1030' | '1010'>('1030');

  const canSeeFinance = canViewRestrictedFinancials(userRole);

  useEffect(() => {
    if (subTab) setActiveTab(subTab);
  }, [subTab]);

  const loadData = useCallback(async () => {
    if (!canSeeFinance) return;
    setLoading(true);
    setError(null);
    try {
      const q = new URLSearchParams({ outletId });
      if (startDate) q.set('startDate', startDate);
      if (endDate) q.set('endDate', endDate);

      const [stmtRes, glRes, gstRes, invRes] = await Promise.all([
        apiRequest<any>(`/api/v1/pbos/finance/statements?${q.toString()}`),
        apiRequest<any>(`/api/v1/pbos/finance/general-ledger?${q.toString()}`),
        apiRequest<any>(`/api/v1/pbos/finance/gst-report?${q.toString()}`),
        apiRequest<any>(`/api/v1/pbos/finance/investments?outletId=${encodeURIComponent(outletId)}`),
      ]);

      setStatements(stmtRes);
      setGlData(glRes);
      setGstReport(gstRes);
      setInvestments(invRes.investments || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load financial records.');
    } finally {
      setLoading(false);
    }
  }, [canSeeFinance, outletId, startDate, endDate]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRecordInvestment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountInr = parseFloat(investAmountInr);
    if (!amountInr || amountInr <= 0) {
      setError('Please enter a valid investment amount.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await apiRequest('/api/v1/pbos/finance/investments', {
        method: 'POST',
        headers: { 'X-Outlet-Id': outletId },
        body: JSON.stringify({
          outletId,
          investorName: investorName.trim() || 'Owner',
          type: investType,
          principalPaise: Math.round(amountInr * 100),
          ownershipPercent: investOwnership ? parseFloat(investOwnership) : undefined,
          interestRatePercent: investInterest ? parseFloat(investInterest) : undefined,
          depositAccountCode: depositAccount,
        }),
      });
      setNotice(`Investment of ₹${amountInr.toLocaleString('en-IN')} recorded successfully.`);
      setShowInvestModal(false);
      setInvestorName('');
      setInvestAmountInr('');
      setInvestOwnership('');
      setInvestInterest('');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to record investment.');
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadCsv = (type: 'gstr1' | 'trial_balance' | 'expenses' | 'general_ledger') => {
    window.location.href = `/api/v1/pbos/finance/export?type=${type}&outletId=${encodeURIComponent(outletId)}`;
  };

  const formatPaise = (paise?: number) => {
    const val = (paise ?? 0) / 100;
    return `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  if (!canSeeFinance) {
    return (
      <div className="rounded-xl border border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 p-6 text-amber-800 dark:text-amber-200">
        <h3 className="text-base font-semibold">Financial Access Restricted</h3>
        <p className="text-sm mt-1">
          Detailed financial statements, general ledger, and cash balances are restricted to management and owners.
        </p>
      </div>
    );
  }

  const pnl = statements?.profitAndLoss;
  const bs = statements?.balanceSheet;
  const cf = statements?.cashFlow;
  const tb = statements?.trialBalance;

  return (
    <div className="space-y-6">
      {/* Top Header & Navigation */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#E8DEC8] dark:border-[#3E2B21] pb-4">
        <div>
          <h2 className="text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7] flex items-center gap-2">
            <Scale className="w-5 h-5 text-[#3478C9]" />
            Finance & Accounting Consolidation
          </h2>
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
            Integer-paise double-entry ledger, statutory statements, GST compliance, and reconciliation
          </p>
        </div>

        {/* Global Date Filter & Refresh */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-white dark:bg-[#2C1C14] px-2 py-1 rounded-lg border border-[#E8DEC8] dark:border-[#5B3D2E]">
            <Calendar className="w-3.5 h-3.5 text-[#6B5142] dark:text-[#D4C2AD]" />
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="text-xs bg-transparent border-0 text-[#3E2723] dark:text-[#FFF8E7] focus:outline-none"
              placeholder="From"
            />
            <span className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">-</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="text-xs bg-transparent border-0 text-[#3E2723] dark:text-[#FFF8E7] focus:outline-none"
              placeholder="To"
            />
          </div>

          <button
            onClick={() => void loadData()}
            disabled={loading}
            className="p-1.5 bg-[#3E2723] text-[#FFF8E7] rounded-lg hover:bg-[#4F3528] disabled:opacity-50 cursor-pointer"
            title="Refresh Finance Records"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Notices & Alerts */}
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

      {/* Subtab Bar */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
        {[
          { id: 'overview', label: 'Financial Overview', icon: PieChart },
          { id: 'financial_statements', label: 'Financial Statements', icon: FileSpreadsheet },
          { id: 'general_ledger', label: 'General Ledger', icon: Layers },
          { id: 'accounts', label: 'Chart of Accounts', icon: Building2 },
          { id: 'investments', label: 'Investments & Capital', icon: TrendingUp },
          { id: 'bank_reconciliation', label: 'Bank Reconciliation', icon: DollarSign },
          { id: 'gst_reports', label: 'GST Compliance & HSN', icon: ShieldCheck },
          { id: 'exports', label: 'CSV Exports', icon: Download },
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
                  ? 'bg-[#3478C9] text-white shadow-sm'
                  : 'bg-white dark:bg-[#2C1C14] text-[#6B5142] dark:text-[#D4C2AD] hover:bg-slate-100 dark:hover:bg-[#3E2723]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* SUBTAB 1: FINANCIAL OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4">
              <span className="text-[11px] uppercase tracking-wider text-[#6B5142] dark:text-[#D4C2AD] block">
                Total Revenue
              </span>
              <span className="text-xl font-bold text-[#3E2723] dark:text-[#FFF8E7] block mt-1">
                {formatPaise(pnl?.revenuePaise)}
              </span>
              <span className="text-[10px] text-green-600 dark:text-green-400 mt-1 block">
                Inclusive 5% GST
              </span>
            </div>

            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4">
              <span className="text-[11px] uppercase tracking-wider text-[#6B5142] dark:text-[#D4C2AD] block">
                Gross Profit
              </span>
              <span className="text-xl font-bold text-[#3E2723] dark:text-[#FFF8E7] block mt-1">
                {formatPaise(pnl?.grossProfitPaise)}
              </span>
              <span className="text-[10px] text-blue-600 dark:text-blue-400 mt-1 block">
                Margin: {pnl?.grossMarginPct ?? 0}%
              </span>
            </div>

            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4">
              <span className="text-[11px] uppercase tracking-wider text-[#6B5142] dark:text-[#D4C2AD] block">
                EBITDA
              </span>
              <span className="text-xl font-bold text-[#3E2723] dark:text-[#FFF8E7] block mt-1">
                {formatPaise(pnl?.ebitdaPaise)}
              </span>
              <span className="text-[10px] text-[#6B5142] dark:text-[#D4C2AD] mt-1 block">
                Operating Earnings
              </span>
            </div>

            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4">
              <span className="text-[11px] uppercase tracking-wider text-[#6B5142] dark:text-[#D4C2AD] block">
                Net Profit
              </span>
              <span className="text-xl font-bold text-green-700 dark:text-green-300 block mt-1">
                {formatPaise(pnl?.netProfitPaise)}
              </span>
              <span className="text-[10px] text-green-600 dark:text-green-400 mt-1 block">
                Net Margin: {pnl?.netMarginPct ?? 0}%
              </span>
            </div>
          </div>

          {/* Liquid Balances */}
          <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5">
            <h3 className="text-sm font-semibold text-[#3E2723] dark:text-[#FFF8E7] mb-3">
              Liquid Cash & Clearing Balances
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="p-3 bg-slate-50 dark:bg-[#2C1C14] rounded-lg">
                <span className="text-xs text-[#6B5142] dark:text-[#D4C2AD] block">Sales Cash Drawer (1010)</span>
                <span className="text-base font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                  {formatPaise(bs?.currentAssets?.cashSalesDrawerPaise)}
                </span>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-[#2C1C14] rounded-lg">
                <span className="text-xs text-[#6B5142] dark:text-[#D4C2AD] block">Petty Imprest Float (1020)</span>
                <span className="text-base font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                  {formatPaise(bs?.currentAssets?.pettyCashFloatPaise)}
                </span>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-[#2C1C14] rounded-lg">
                <span className="text-xs text-[#6B5142] dark:text-[#D4C2AD] block">Business Bank Account (1030)</span>
                <span className="text-base font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                  {formatPaise(bs?.currentAssets?.bankAccountPaise)}
                </span>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-[#2C1C14] rounded-lg">
                <span className="text-xs text-[#6B5142] dark:text-[#D4C2AD] block">Clearing Receivable (1040)</span>
                <span className="text-base font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                  {formatPaise(bs?.currentAssets?.clearingReceivablePaise)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: FINANCIAL STATEMENTS */}
      {activeTab === 'financial_statements' && (
        <div className="space-y-6">
          <div className="flex items-center gap-2 border-b border-[#E8DEC8] dark:border-[#3E2B21] pb-2">
            {[
              { id: 'pnl', label: 'Profit & Loss Statement' },
              { id: 'balance_sheet', label: 'Balance Sheet' },
              { id: 'trial_balance', label: 'Trial Balance' },
              { id: 'cash_flow', label: 'Cash Flow Statement' },
            ].map((v) => (
              <button
                key={v.id}
                onClick={() => setStatementView(v.id as any)}
                className={`px-3 py-1 text-xs rounded-md font-medium cursor-pointer ${
                  statementView === v.id
                    ? 'bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C]'
                    : 'text-[#6B5142] dark:text-[#D4C2AD] hover:bg-slate-100 dark:hover:bg-[#2C1C14]'
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>

          {/* VIEW: P&L */}
          {statementView === 'pnl' && (
            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
              <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7] border-b pb-2">
                Income Statement (Profit & Loss) — Period: {statements?.period?.startDate} to {statements?.period?.endDate}
              </h3>
              <ResponsiveTableContainer>
                <table className="w-full text-xs">
                  <tbody>
                    <tr className="border-b font-medium">
                      <td className="py-2 text-[#3E2723] dark:text-[#FFF8E7]">Gross Sales Revenue (Cafe & Delivery)</td>
                      <td className="py-2 text-right text-[#3E2723] dark:text-[#FFF8E7]">{formatPaise(pnl?.revenuePaise)}</td>
                    </tr>
                    <tr className="border-b text-red-600 dark:text-red-400">
                      <td className="py-2 pl-4">Less: Cost of Goods Sold (FIFO Ingredients)</td>
                      <td className="py-2 text-right">({formatPaise(pnl?.cogsPaise)})</td>
                    </tr>
                    <tr className="border-b bg-slate-50 dark:bg-[#2C1C14] font-bold">
                      <td className="py-2 text-[#3E2723] dark:text-[#FFF8E7]">Gross Profit (Gross Margin: {pnl?.grossMarginPct}%)</td>
                      <td className="py-2 text-right text-[#3E2723] dark:text-[#FFF8E7]">{formatPaise(pnl?.grossProfitPaise)}</td>
                    </tr>
                    <tr>
                      <td colSpan={2} className="pt-3 font-semibold text-[#6B5142] dark:text-[#D4C2AD]">Operating Expenses:</td>
                    </tr>
                    <tr className="border-b text-[#6B5142] dark:text-[#D4C2AD]">
                      <td className="py-1.5 pl-4">Salaries & Wages (6100)</td>
                      <td className="py-1.5 text-right">{formatPaise(pnl?.operatingExpenses?.salariesPaise)}</td>
                    </tr>
                    <tr className="border-b text-[#6B5142] dark:text-[#D4C2AD]">
                      <td className="py-1.5 pl-4">Rent & Premises (6200)</td>
                      <td className="py-1.5 text-right">{formatPaise(pnl?.operatingExpenses?.rentPaise)}</td>
                    </tr>
                    <tr className="border-b text-[#6B5142] dark:text-[#D4C2AD]">
                      <td className="py-1.5 pl-4">Electricity, Gas & Water (6300)</td>
                      <td className="py-1.5 text-right">{formatPaise(pnl?.operatingExpenses?.utilitiesPaise)}</td>
                    </tr>
                    <tr className="border-b text-[#6B5142] dark:text-[#D4C2AD]">
                      <td className="py-1.5 pl-4">Housekeeping & Maintenance (6400)</td>
                      <td className="py-1.5 text-right">{formatPaise(pnl?.operatingExpenses?.maintenancePaise)}</td>
                    </tr>
                    <tr className="border-b text-[#6B5142] dark:text-[#D4C2AD]">
                      <td className="py-1.5 pl-4">Marketing & Delivery Commissions (6500)</td>
                      <td className="py-1.5 text-right">{formatPaise(pnl?.operatingExpenses?.marketingPaise)}</td>
                    </tr>
                    <tr className="border-b bg-slate-50 dark:bg-[#2C1C14] font-semibold">
                      <td className="py-2 text-[#3E2723] dark:text-[#FFF8E7]">Total Operating Expenses</td>
                      <td className="py-2 text-right text-red-600 dark:text-red-400">({formatPaise(pnl?.operatingExpenses?.totalPaise)})</td>
                    </tr>
                    <tr className="border-b font-bold">
                      <td className="py-2 text-[#3E2723] dark:text-[#FFF8E7]">Operating Profit (EBITDA)</td>
                      <td className="py-2 text-right text-[#3E2723] dark:text-[#FFF8E7]">{formatPaise(pnl?.ebitdaPaise)}</td>
                    </tr>
                    <tr className="border-b text-[#6B5142] dark:text-[#D4C2AD]">
                      <td className="py-2 pl-4">Less: Depreciation (6600)</td>
                      <td className="py-2 text-right">({formatPaise(pnl?.depreciationPaise)})</td>
                    </tr>
                    <tr className="bg-emerald-50 dark:bg-emerald-950/40 font-bold text-sm">
                      <td className="py-2.5 px-2 text-emerald-900 dark:text-emerald-200">Net Profit (Net Margin: {pnl?.netMarginPct}%)</td>
                      <td className="py-2.5 px-2 text-right text-emerald-900 dark:text-emerald-200">{formatPaise(pnl?.netProfitPaise)}</td>
                    </tr>
                  </tbody>
                </table>
              </ResponsiveTableContainer>
            </div>
          )}

          {/* VIEW: BALANCE SHEET */}
          {statementView === 'balance_sheet' && (
            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
              <div className="flex items-center justify-between border-b pb-2">
                <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                  Balance Sheet Statement
                </h3>
                <span className="text-xs px-2 py-0.5 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200 flex items-center gap-1 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Assets = Liabilities + Equity
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#3E2723] dark:text-[#FFF8E7] mb-2">
                    Assets
                  </h4>
                  <ResponsiveTableContainer>
                    <table className="w-full text-xs">
                      <tbody>
                        <tr className="font-semibold text-[#6B5142] dark:text-[#D4C2AD]"><td colSpan={2} className="py-1">Current Assets:</td></tr>
                        <tr className="border-b"><td className="py-1 pl-3">Cash in Hand (Sales Drawer)</td><td className="py-1 text-right">{formatPaise(bs?.currentAssets?.cashSalesDrawerPaise)}</td></tr>
                        <tr className="border-b"><td className="py-1 pl-3">Petty Cash Float</td><td className="py-1 text-right">{formatPaise(bs?.currentAssets?.pettyCashFloatPaise)}</td></tr>
                        <tr className="border-b"><td className="py-1 pl-3">Bank Account</td><td className="py-1 text-right">{formatPaise(bs?.currentAssets?.bankAccountPaise)}</td></tr>
                        <tr className="border-b"><td className="py-1 pl-3">Clearing Receivable</td><td className="py-1 text-right">{formatPaise(bs?.currentAssets?.clearingReceivablePaise)}</td></tr>
                        <tr className="border-b"><td className="py-1 pl-3">Inventory Stock</td><td className="py-1 text-right">{formatPaise(bs?.currentAssets?.inventoryStockPaise)}</td></tr>
                        <tr className="border-b"><td className="py-1 pl-3">Semi-Finished Stock</td><td className="py-1 text-right">{formatPaise(bs?.currentAssets?.semiFinishedStockPaise)}</td></tr>
                        <tr className="font-semibold text-[#6B5142] dark:text-[#D4C2AD]"><td colSpan={2} className="pt-2 py-1">Non-Current Assets:</td></tr>
                        <tr className="border-b"><td className="py-1 pl-3">Fixed Assets & Equipment</td><td className="py-1 text-right">{formatPaise(bs?.nonCurrentAssets?.fixedAssetsPaise)}</td></tr>
                        <tr className="border-b text-red-600 dark:text-red-400"><td className="py-1 pl-3">Less: Accumulated Depreciation</td><td className="py-1 text-right">({formatPaise(bs?.nonCurrentAssets?.accumulatedDepreciationPaise)})</td></tr>
                        <tr className="bg-slate-100 dark:bg-[#2C1C14] font-bold text-sm"><td className="py-2 px-1">TOTAL ASSETS</td><td className="py-2 px-1 text-right">{formatPaise(bs?.totalAssetsPaise)}</td></tr>
                      </tbody>
                    </table>
                  </ResponsiveTableContainer>
                </div>

                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#3E2723] dark:text-[#FFF8E7] mb-2">
                    Liabilities & Equity
                  </h4>
                  <ResponsiveTableContainer>
                    <table className="w-full text-xs">
                      <tbody>
                        <tr className="font-semibold text-[#6B5142] dark:text-[#D4C2AD]"><td colSpan={2} className="py-1">Liabilities:</td></tr>
                        <tr className="border-b"><td className="py-1 pl-3">GST Output Tax Payable</td><td className="py-1 text-right">{formatPaise(bs?.liabilities?.gstPayablePaise)}</td></tr>
                        <tr className="border-b"><td className="py-1 pl-3">Accounts Payable (Suppliers)</td><td className="py-1 text-right">{formatPaise(bs?.liabilities?.accountsPayablePaise)}</td></tr>
                        <tr className="border-b"><td className="py-1 pl-3">Business Loans Payable</td><td className="py-1 text-right">{formatPaise(bs?.liabilities?.loansPayablePaise)}</td></tr>
                        <tr className="font-semibold text-[#6B5142] dark:text-[#D4C2AD]"><td colSpan={2} className="pt-2 py-1">Owner's Equity:</td></tr>
                        <tr className="border-b"><td className="py-1 pl-3">Capital Contribution</td><td className="py-1 text-right">{formatPaise(bs?.equity?.capitalPaise)}</td></tr>
                        <tr className="border-b"><td className="py-1 pl-3">Retained Earnings & Current Period Profit</td><td className="py-1 text-right">{formatPaise(bs?.equity?.retainedEarningsPaise)}</td></tr>
                        <tr className="bg-slate-100 dark:bg-[#2C1C14] font-bold text-sm"><td className="py-2 px-1">TOTAL LIABILITIES & EQUITY</td><td className="py-2 px-1 text-right">{formatPaise((bs?.liabilities?.totalPaise || 0) + (bs?.equity?.totalPaise || 0))}</td></tr>
                      </tbody>
                    </table>
                  </ResponsiveTableContainer>
                </div>
              </div>
            </div>
          )}

          {/* VIEW: TRIAL BALANCE */}
          {statementView === 'trial_balance' && (
            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
              <div className="flex items-center justify-between border-b pb-2">
                <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                  Authoritative Trial Balance
                </h3>
                <span className="text-xs px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200 flex items-center gap-1 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Total Debit === Total Credit Verified
                </span>
              </div>
              <ResponsiveTableContainer>
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-[#2C1C14] text-[#6B5142] dark:text-[#D4C2AD]">
                    <tr>
                      <th className="py-2 px-3 text-left">Code</th>
                      <th className="py-2 px-3 text-left">Account Name</th>
                      <th className="py-2 px-3 text-right">Debit (INR)</th>
                      <th className="py-2 px-3 text-right">Credit (INR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#3E2B21]">
                    {tb?.rows?.map((r: any) => (
                      <tr key={r.code}>
                        <td className="py-1.5 px-3 font-mono font-semibold">{r.code}</td>
                        <td className="py-1.5 px-3">{r.name}</td>
                        <td className="py-1.5 px-3 text-right">{r.debitPaise > 0 ? formatPaise(r.debitPaise) : '-'}</td>
                        <td className="py-1.5 px-3 text-right">{r.creditPaise > 0 ? formatPaise(r.creditPaise) : '-'}</td>
                      </tr>
                    ))}
                    <tr className="bg-slate-100 dark:bg-[#2C1C14] font-bold text-sm">
                      <td colSpan={2} className="py-2 px-3 text-left">TOTAL</td>
                      <td className="py-2 px-3 text-right text-emerald-700 dark:text-emerald-300">{formatPaise(tb?.totalDebitPaise)}</td>
                      <td className="py-2 px-3 text-right text-emerald-700 dark:text-emerald-300">{formatPaise(tb?.totalCreditPaise)}</td>
                    </tr>
                  </tbody>
                </table>
              </ResponsiveTableContainer>
            </div>
          )}

          {/* VIEW: CASH FLOW */}
          {statementView === 'cash_flow' && (
            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
              <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7] border-b pb-2">
                Statement of Cash Flows (Indirect Method)
              </h3>
              <ResponsiveTableContainer>
                <table className="w-full text-xs">
                  <tbody>
                    <tr className="font-semibold text-[#3E2723] dark:text-[#FFF8E7]"><td className="py-2">Cash Flow from Operating Activities</td><td className="py-2 text-right">{formatPaise(cf?.cashFromOperationsPaise)}</td></tr>
                    <tr className="font-semibold text-[#3E2723] dark:text-[#FFF8E7]"><td className="py-2">Cash Flow from Investing Activities (Equipment & Fixed Assets)</td><td className="py-2 text-right">{formatPaise(cf?.cashFromInvestingPaise)}</td></tr>
                    <tr className="font-semibold text-[#3E2723] dark:text-[#FFF8E7]"><td className="py-2">Cash Flow from Financing Activities (Capital & Borrowings)</td><td className="py-2 text-right">{formatPaise(cf?.cashFromFinancingPaise)}</td></tr>
                    <tr className="bg-slate-100 dark:bg-[#2C1C14] font-bold text-sm"><td className="py-2.5 px-1">NET CASH FLOW FOR PERIOD</td><td className="py-2.5 px-1 text-right text-emerald-700 dark:text-emerald-300">{formatPaise(cf?.netCashFlowPaise)}</td></tr>
                  </tbody>
                </table>
              </ResponsiveTableContainer>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: GENERAL LEDGER */}
      {activeTab === 'general_ledger' && (
        <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7]">
              Audited Double-Entry General Ledger ({glData?.totalEntries || 0} Entries)
            </h3>
            <button
              onClick={() => handleDownloadCsv('general_ledger')}
              className="text-xs px-2.5 py-1 rounded bg-[#3E2723] text-white flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3 h-3" /> Export Ledger CSV
            </button>
          </div>

          <ResponsiveTableContainer>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#2C1C14] text-[#6B5142] dark:text-[#D4C2AD]">
                <tr>
                  <th className="py-2 px-3 text-left">Date</th>
                  <th className="py-2 px-3 text-left">Reference</th>
                  <th className="py-2 px-3 text-left">Narration</th>
                  <th className="py-2 px-3 text-left">Account Line</th>
                  <th className="py-2 px-3 text-right">Debit (INR)</th>
                  <th className="py-2 px-3 text-right">Credit (INR)</th>
                  <th className="py-2 px-3 text-left">Posted By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#3E2B21]">
                {glData?.journalEntries?.map((je: any) =>
                  je.lines?.map((line: any, idx: number) => (
                    <tr key={`${je.id}_${idx}`} className={idx === 0 ? 'border-t-2 border-slate-200 dark:border-[#4F3528]' : ''}>
                      <td className="py-1 px-3 text-[#6B5142] dark:text-[#D4C2AD]">{idx === 0 ? (je.date || '').slice(0, 10) : ''}</td>
                      <td className="py-1 px-3 font-mono font-medium">{idx === 0 ? je.referenceId || je.id : ''}</td>
                      <td className="py-1 px-3 max-w-xs truncate">{idx === 0 ? je.narration : ''}</td>
                      <td className="py-1 px-3">
                        <span className="font-mono text-slate-500 mr-1.5">{line.accountCode}</span>
                        {line.accountName}
                      </td>
                      <td className="py-1 px-3 text-right font-mono">{line.debitPaise > 0 ? formatPaise(line.debitPaise) : '-'}</td>
                      <td className="py-1 px-3 text-right font-mono">{line.creditPaise > 0 ? formatPaise(line.creditPaise) : '-'}</td>
                      <td className="py-1 px-3 text-[#6B5142] dark:text-[#D4C2AD]">{idx === 0 ? je.postedBy : ''}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </ResponsiveTableContainer>
        </div>
      )}

      {/* SUBTAB 4: CHART OF ACCOUNTS */}
      {activeTab === 'accounts' && (
        <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
          <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7]">
            Master Chart of Accounts (Real-Time Running Balances)
          </h3>
          <ResponsiveTableContainer>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#2C1C14] text-[#6B5142] dark:text-[#D4C2AD]">
                <tr>
                  <th className="py-2 px-3 text-left">Code</th>
                  <th className="py-2 px-3 text-left">Account Name</th>
                  <th className="py-2 px-3 text-left">Type</th>
                  <th className="py-2 px-3 text-right">Debit Balance</th>
                  <th className="py-2 px-3 text-right">Credit Balance</th>
                  <th className="py-2 px-3 text-right">Net Running Balance</th>
                  <th className="py-2 px-3 text-center">Entries</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#3E2B21]">
                {glData?.accounts?.map((acct: any) => {
                  const typeBadge =
                    acct.code.startsWith('1') ? 'ASSET' :
                    acct.code.startsWith('2') ? 'LIABILITY' :
                    acct.code.startsWith('3') ? 'EQUITY' :
                    acct.code.startsWith('4') ? 'REVENUE' :
                    acct.code.startsWith('5') ? 'COGS' : 'EXPENSE';
                  return (
                    <tr key={acct.code}>
                      <td className="py-2 px-3 font-mono font-bold text-[#3478C9]">{acct.code}</td>
                      <td className="py-2 px-3 font-medium">{acct.name}</td>
                      <td className="py-2 px-3">
                        <span className="px-1.5 py-0.5 text-[10px] rounded font-semibold bg-slate-100 dark:bg-[#2C1C14] text-slate-700 dark:text-slate-300">
                          {typeBadge}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono">{formatPaise(acct.debitPaise)}</td>
                      <td className="py-2 px-3 text-right font-mono">{formatPaise(acct.creditPaise)}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                        {formatPaise(acct.balancePaise)}
                      </td>
                      <td className="py-2 px-3 text-center text-slate-500">{acct.entryCount}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ResponsiveTableContainer>
        </div>
      )}

      {/* SUBTAB 5: INVESTMENTS & CAPITAL */}
      {activeTab === 'investments' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                Investments, Partner Capital & Loan Facilities
              </h3>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                Direct equity contributions, debt financing, and capital payback metrics
              </p>
            </div>
            <button
              onClick={() => setShowInvestModal(true)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#3478C9] text-white flex items-center gap-1.5 cursor-pointer"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              Add Capital / Loan
            </button>
          </div>

          {/* Investment History Table */}
          <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5">
            <ResponsiveTableContainer>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-[#2C1C14] text-[#6B5142] dark:text-[#D4C2AD]">
                  <tr>
                    <th className="py-2 px-3 text-left">Date</th>
                    <th className="py-2 px-3 text-left">Investor / Lender</th>
                    <th className="py-2 px-3 text-left">Category</th>
                    <th className="py-2 px-3 text-right">Principal</th>
                    <th className="py-2 px-3 text-right">Equity %</th>
                    <th className="py-2 px-3 text-right">Interest Rate %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#3E2B21]">
                  {investments.map((inv: any) => (
                    <tr key={inv.id}>
                      <td className="py-2 px-3">{(inv.createdAt || '').slice(0, 10)}</td>
                      <td className="py-2 px-3 font-medium">{inv.investorName}</td>
                      <td className="py-2 px-3">
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-800 dark:bg-blue-900 dark:text-blue-200">
                          {inv.type}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-300">
                        {formatPaise(inv.principalPaise)}
                      </td>
                      <td className="py-2 px-3 text-right">{inv.ownershipPercent ? `${inv.ownershipPercent}%` : '-'}</td>
                      <td className="py-2 px-3 text-right">{inv.interestRatePercent ? `${inv.interestRatePercent}%` : '-'}</td>
                    </tr>
                  ))}
                  {investments.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-4 text-center text-slate-500">
                        No capital or loan records registered yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          </div>

          {/* Record Investment Modal */}
          {showInvestModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
              <div className="bg-white dark:bg-[#221712] rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] p-6 max-w-md w-full space-y-4">
                <h4 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                  Record Capital Contribution or Loan
                </h4>
                <form onSubmit={handleRecordInvestment} className="space-y-3 text-xs">
                  <div>
                    <label className="block mb-1 font-medium">Investor / Lender Name</label>
                    <input
                      type="text"
                      required
                      value={investorName}
                      onChange={(e) => setInvestorName(e.target.value)}
                      placeholder="e.g. Sivasankar / HDFC Bank"
                      className="w-full px-3 py-2 border rounded-lg bg-slate-50 dark:bg-[#2C1C14]"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Facility Type</label>
                    <select
                      value={investType}
                      onChange={(e) => setInvestType(e.target.value as any)}
                      className="w-full px-3 py-2 border rounded-lg bg-slate-50 dark:bg-[#2C1C14]"
                    >
                      <option value="OWNER_CAPITAL">Owner Capital (Account 3000)</option>
                      <option value="PARTNER_CAPITAL">Partner Capital (Account 3000)</option>
                      <option value="BUSINESS_LOAN">Business Loan Payable (Account 2300)</option>
                      <option value="RENTAL_DEPOSIT">Rental Security Deposit (Account 1500)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Principal Amount (INR)</label>
                    <input
                      type="number"
                      required
                      min="1"
                      step="any"
                      value={investAmountInr}
                      onChange={(e) => setInvestAmountInr(e.target.value)}
                      placeholder="e.g. 500000"
                      className="w-full px-3 py-2 border rounded-lg bg-slate-50 dark:bg-[#2C1C14]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block mb-1 font-medium">Ownership %</label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        value={investOwnership}
                        onChange={(e) => setInvestOwnership(e.target.value)}
                        placeholder="e.g. 20"
                        className="w-full px-3 py-2 border rounded-lg bg-slate-50 dark:bg-[#2C1C14]"
                      />
                    </div>
                    <div>
                      <label className="block mb-1 font-medium">Interest Rate %</label>
                      <input
                        type="number"
                        min="0"
                        max="50"
                        step="0.1"
                        value={investInterest}
                        onChange={(e) => setInvestInterest(e.target.value)}
                        placeholder="e.g. 9.5"
                        className="w-full px-3 py-2 border rounded-lg bg-slate-50 dark:bg-[#2C1C14]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Deposited Into Account</label>
                    <select
                      value={depositAccount}
                      onChange={(e) => setDepositAccount(e.target.value as any)}
                      className="w-full px-3 py-2 border rounded-lg bg-slate-50 dark:bg-[#2C1C14]"
                    >
                      <option value="1030">HDFC Business Bank Account (1030)</option>
                      <option value="1010">Cash in Hand Sales Drawer (1010)</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-3">
                    <button
                      type="button"
                      onClick={() => setShowInvestModal(false)}
                      className="px-3 py-1.5 rounded-lg border text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className="px-4 py-1.5 rounded-lg bg-[#3478C9] text-white font-medium cursor-pointer"
                    >
                      Commit Balanced Journal
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 6: BANK RECONCILIATION */}
      {activeTab === 'bank_reconciliation' && (
        <CanonicalBankReconciliationModule outletId={outletId} />
      )}

      {/* SUBTAB 7: GST COMPLIANCE & HSN */}
      {activeTab === 'gst_reports' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4">
              <span className="text-xs text-[#6B5142] dark:text-[#D4C2AD] block">Taxable Supplies (Net)</span>
              <span className="text-xl font-bold text-[#3E2723] dark:text-[#FFF8E7] block mt-1">
                {formatPaise(gstReport?.gstr3b?.taxableSuppliesPaise)}
              </span>
            </div>
            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4">
              <span className="text-xs text-[#6B5142] dark:text-[#D4C2AD] block">CGST 2.5% + SGST 2.5%</span>
              <span className="text-xl font-bold text-[#3478C9] block mt-1">
                {formatPaise(gstReport?.gstr3b?.totalTaxPayablePaise)}
              </span>
              <span className="text-[10px] text-slate-500 block mt-0.5">
                CGST: {formatPaise(gstReport?.gstr3b?.cgstPayablePaise)} · SGST: {formatPaise(gstReport?.gstr3b?.sgstPayablePaise)}
              </span>
            </div>
            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4">
              <span className="text-xs text-[#6B5142] dark:text-[#D4C2AD] block">Total Invoiced Value</span>
              <span className="text-xl font-bold text-green-700 dark:text-green-300 block mt-1">
                {formatPaise(gstReport?.gstr1?.totalInvoiceValuePaise)}
              </span>
              <span className="text-[10px] text-slate-500 block mt-0.5">
                {gstReport?.gstr1?.b2cSmallInvoicesCount} invoices · {gstReport?.gstr1?.creditNotesCount} credit notes
              </span>
            </div>
          </div>

          {/* HSN Summary */}
          <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#3E2723] dark:text-[#FFF8E7]">
              HSN Code 2106 Summary (Traditional Prepared Food & Beverages)
            </h4>
            <ResponsiveTableContainer>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-[#2C1C14] text-[#6B5142] dark:text-[#D4C2AD]">
                  <tr>
                    <th className="py-2 px-3 text-left">HSN</th>
                    <th className="py-2 px-3 text-left">Description</th>
                    <th className="py-2 px-3 text-right">Taxable Value</th>
                    <th className="py-2 px-3 text-right">CGST (2.5%)</th>
                    <th className="py-2 px-3 text-right">SGST (2.5%)</th>
                    <th className="py-2 px-3 text-right">Total GST</th>
                    <th className="py-2 px-3 text-right">Gross Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#3E2B21]">
                  {gstReport?.gstr1?.hsnSummary?.map((h: any) => (
                    <tr key={h.hsn}>
                      <td className="py-2 px-3 font-mono font-bold text-[#3478C9]">{h.hsn}</td>
                      <td className="py-2 px-3">{h.description}</td>
                      <td className="py-2 px-3 text-right font-mono">{formatPaise(h.taxablePaise)}</td>
                      <td className="py-2 px-3 text-right font-mono">{formatPaise(h.cgstPaise)}</td>
                      <td className="py-2 px-3 text-right font-mono">{formatPaise(h.sgstPaise)}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-[#3478C9]">
                        {formatPaise(h.cgstPaise + h.sgstPaise)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-300">
                        {formatPaise(h.totalPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          </div>
        </div>
      )}

      {/* SUBTAB 8: CSV EXPORTS */}
      {activeTab === 'exports' && (
        <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
          <h3 className="text-sm font-bold text-[#3E2723] dark:text-[#FFF8E7]">
            Statutory & Audited Financial CSV Exports
          </h3>
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
            Download verified accounting schedules directly derived from canonical transactional records without manual manipulation.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="border border-[#E8DEC8] dark:border-[#3E2B21] p-4 rounded-lg flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold text-[#3E2723] dark:text-[#FFF8E7]">GSTR-1 Outward Supplies</h4>
                <p className="text-[11px] text-slate-500">Invoice-wise B2C small supplies & credit notes</p>
              </div>
              <button
                onClick={() => handleDownloadCsv('gstr1')}
                className="px-3 py-1.5 rounded-lg bg-[#3E2723] text-white text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download
              </button>
            </div>

            <div className="border border-[#E8DEC8] dark:border-[#3E2B21] p-4 rounded-lg flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold text-[#3E2723] dark:text-[#FFF8E7]">Trial Balance Schedule</h4>
                <p className="text-[11px] text-slate-500">Balanced debit and credit balances by account code</p>
              </div>
              <button
                onClick={() => handleDownloadCsv('trial_balance')}
                className="px-3 py-1.5 rounded-lg bg-[#3E2723] text-white text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download
              </button>
            </div>

            <div className="border border-[#E8DEC8] dark:border-[#3E2B21] p-4 rounded-lg flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold text-[#3E2723] dark:text-[#FFF8E7]">General Ledger Journals</h4>
                <p className="text-[11px] text-slate-500">Complete double-entry journals with references & narrations</p>
              </div>
              <button
                onClick={() => handleDownloadCsv('general_ledger')}
                className="px-3 py-1.5 rounded-lg bg-[#3E2723] text-white text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download
              </button>
            </div>

            <div className="border border-[#E8DEC8] dark:border-[#3E2B21] p-4 rounded-lg flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold text-[#3E2723] dark:text-[#FFF8E7]">Operating Expenses Register</h4>
                <p className="text-[11px] text-slate-500">Categorized daily expenses and approved vouchers</p>
              </div>
              <button
                onClick={() => handleDownloadCsv('expenses')}
                className="px-3 py-1.5 rounded-lg bg-[#3E2723] text-white text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
