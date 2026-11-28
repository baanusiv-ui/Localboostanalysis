import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Lock,
  RefreshCw,
  Sliders,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  apiRequest,
  type CostOptimizationPlanResponse,
  type DaypartName,
  type FinancialMenuEngineeringRow,
  type FinancialWindowKey,
  type FiscalPeriodCloseResponse,
  type PosFinancialSummaryResponse,
  type PosRecipeBomAnalysisResponse,
  type WorkspaceData,
} from '../../lib/api';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

const DAYPART_COLORS: Record<DaypartName, string> = {
  Breakfast: '#f59e0b', // Amber-500
  Lunch: '#0ea5e9', // Sky-500
  Snacks: '#10b981', // Emerald-500
  Dinner: '#4f46e5', // Indigo-600
};

const INITIALS_PALETTE = [
  'bg-emerald-50 text-emerald-800 border-emerald-200',
  'bg-sky-50 text-sky-800 border-sky-200',
  'bg-amber-50 text-amber-800 border-amber-200',
  'bg-indigo-50 text-indigo-800 border-indigo-200',
  'bg-rose-50 text-rose-800 border-rose-200',
  'bg-slate-100 text-slate-800 border-slate-300',
];

function sanitizeCsvField(raw: unknown): string {
  const str = String(raw ?? '').replace(/\r?\n/g, ' ');
  const trimmed = str.trimStart();
  const safe =
    trimmed.startsWith('=') ||
    trimmed.startsWith('+') ||
    trimmed.startsWith('-') ||
    trimmed.startsWith('@') ||
    trimmed.startsWith('\t') ||
    trimmed.startsWith('\r')
      ? `'${str}`
      : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function triggerUtf8CsvDownload(filename: string, headers: string[], rows: unknown[][]) {
  const csvLines = [
    headers.map(sanitizeCsvField).join(','),
    ...rows.map((row) => row.map(sanitizeCsvField).join(',')),
  ];
  const blob = new Blob([`\uFEFF${csvLines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function formatInr(amount: number | null | undefined, decimals = 0): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  return `₹${amount.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function MenuEngineeringBomAnalysisModal({
  restaurantId,
  windowKey,
  initialRow,
  itemName,
  recipeCode,
  onClose,
}: {
  restaurantId: number;
  windowKey: FinancialWindowKey;
  initialRow?: FinancialMenuEngineeringRow | null;
  itemName: string;
  recipeCode?: string;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [fetchedItem, setFetchedItem] = useState<PosRecipeBomAnalysisResponse['item'] | null>(null);
  const [simulatedPrice, setSimulatedPrice] = useState<string>('');

  const fetchBomAnalysis = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        window: windowKey,
        itemName,
      });
      if (recipeCode) qs.set('recipeCode', recipeCode);
      const res = await apiRequest<PosRecipeBomAnalysisResponse>(
        `/api/v1/restaurants/${restaurantId}/pos/recipes-bom/analysis?${qs.toString()}`
      );
      setFetchedItem(res.item);
      if (res.item.sellingPrice !== null) {
        setSimulatedPrice(String(res.item.sellingPrice));
      }
    } catch (err: any) {
      if (initialRow) {
        const unitMargin =
          initialRow.sellingPrice !== null && initialRow.ingredientCost !== null
            ? Math.round((initialRow.sellingPrice - initialRow.ingredientCost) * 100) / 100
            : null;
        setFetchedItem({
          ...initialRow,
          unitMargin,
          targetFoodCostPct: 30.0,
        });
        if (initialRow.sellingPrice !== null) {
          setSimulatedPrice(String(initialRow.sellingPrice));
        }
      } else {
        setError(err?.message || 'Unable to load BOM recipe breakdown from POS telemetry.');
      }
    } finally {
      setLoading(false);
    }
  }, [restaurantId, windowKey, itemName, recipeCode, initialRow]);

  useEffect(() => {
    void fetchBomAnalysis();
  }, [fetchBomAnalysis]);

  const activeItem = fetchedItem || (initialRow ? { ...initialRow, unitMargin: null, targetFoodCostPct: 30.0 } : null);

  const sellingPrice = activeItem?.sellingPrice ?? null;
  const ingredientCost = activeItem?.ingredientCost ?? null;
  const unitMargin =
    sellingPrice !== null && ingredientCost !== null
      ? Math.round((sellingPrice - ingredientCost) * 100) / 100
      : null;
  const foodCostPct =
    sellingPrice !== null && sellingPrice > 0 && ingredientCost !== null
      ? Math.round((ingredientCost / sellingPrice) * 1000) / 10
      : null;
  const marginPct =
    sellingPrice !== null && sellingPrice > 0 && unitMargin !== null
      ? Math.round((unitMargin / sellingPrice) * 1000) / 10
      : null;

  const parsedSimPrice = Number(simulatedPrice);
  const validSimPrice = Number.isFinite(parsedSimPrice) && parsedSimPrice > 0 ? parsedSimPrice : sellingPrice;
  const simulatedFoodCostPct =
    validSimPrice !== null && validSimPrice > 0 && ingredientCost !== null
      ? Math.round((ingredientCost / validSimPrice) * 1000) / 10
      : null;
  const simulatedUnitMargin =
    validSimPrice !== null && ingredientCost !== null
      ? Math.round((validSimPrice - ingredientCost) * 100) / 100
      : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bom-analysis-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg shadow-xl max-w-3xl w-full overflow-hidden my-8">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 bg-slate-50/70">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-slate-200/80 text-slate-800 font-semibold">
                {activeItem?.recipeCode || recipeCode || 'POS-SKU'}
              </span>
              <span className="text-xs text-slate-500 font-medium">
                {activeItem?.category || 'Menu Item'} · Read-Only FIFO Recipe BOM Breakdown
              </span>
            </div>
            <h3 id="bom-analysis-modal-title" className="text-lg font-semibold text-slate-900">
              {activeItem?.itemName || itemName}{' '}
              {activeItem?.tamilName ? (
                <span className="text-slate-600 font-normal">({activeItem.tamilName})</span>
              ) : null}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 rounded-md cursor-pointer"
            aria-label="Close BOM Analysis Modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-6 max-h-[78vh] overflow-y-auto">
          {loading ? (
            <div className="space-y-4">
              <div className="h-20 bg-slate-100 animate-pulse rounded-md" />
              <div className="h-44 bg-slate-100 animate-pulse rounded-md" />
            </div>
          ) : error && !activeItem ? (
            <div className="p-4 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
              {error}
            </div>
          ) : activeItem ? (
            <>
              {/* Unit Economics Comparison Cards: Ingredient Cost vs Selling Price */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Selling Price
                  </p>
                  <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {sellingPrice !== null ? formatInr(sellingPrice, 2) : '—'}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {activeItem.unitsSold !== null
                      ? `${activeItem.unitsSold.toLocaleString('en-IN')} units sold`
                      : 'Unverified volume'}
                  </p>
                </div>

                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    FIFO Recipe Cost
                  </p>
                  <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {ingredientCost !== null ? formatInr(ingredientCost, 2) : '—'}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {activeItem.costSource === 'FIFO_RECIPE_BOM'
                      ? 'Verified FIFO BOM'
                      : activeItem.costSource === 'EXPLICIT_ITEM_COST'
                      ? 'POS Explicit Cost'
                      : 'Unverified / Sync BOM'}
                  </p>
                </div>

                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Food Cost %
                  </p>
                  <p
                    className={`text-lg font-bold font-mono tabular-nums mt-1 ${
                      foodCostPct === null
                        ? 'text-slate-400'
                        : foodCostPct <= 30
                        ? 'text-emerald-700'
                        : foodCostPct <= 35
                        ? 'text-amber-700'
                        : 'text-red-700'
                    }`}
                  >
                    {foodCostPct !== null ? `${foodCostPct.toFixed(1)}%` : '—'}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Benchmark: &lt;30.0%</p>
                </div>

                <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-md">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
                    Unit Contribution
                  </p>
                  <p className="text-lg font-bold font-mono tabular-nums text-emerald-800 mt-1">
                    {unitMargin !== null ? formatInr(unitMargin, 2) : '—'}
                  </p>
                  <p className="text-[11px] text-emerald-700 mt-0.5">
                    {activeItem.marginContribution !== null
                      ? `Total: ${formatInr(activeItem.marginContribution)}`
                      : 'Per portion net margin'}
                  </p>
                </div>
              </div>

              {/* Visual Cost vs Margin Split Bar */}
              <div className="p-4 bg-white border border-slate-200 rounded-md space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">
                    Ingredient Cost vs. Selling Price Breakdown
                  </span>
                  {foodCostPct !== null && marginPct !== null ? (
                    <span className="font-mono text-slate-600">
                      COGS {foodCostPct.toFixed(1)}% · Gross Contribution {marginPct.toFixed(1)}%
                    </span>
                  ) : (
                    <span className="text-amber-700 font-medium">Unverified / Sync POS BOM</span>
                  )}
                </div>

                {foodCostPct !== null ? (
                  <div className="w-full h-3 bg-slate-100 rounded-xs overflow-hidden flex">
                    <div
                      className={`h-full ${
                        foodCostPct <= 30
                          ? 'bg-amber-500'
                          : foodCostPct <= 35
                          ? 'bg-orange-500'
                          : 'bg-red-600'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, foodCostPct))}%` }}
                      title={`Ingredient COGS: ${foodCostPct.toFixed(1)}%`}
                    />
                    <div
                      className="h-full bg-emerald-600"
                      style={{ width: `${Math.max(0, 100 - Math.min(100, foodCostPct))}%` }}
                      title={`Unit Contribution Margin: ${Math.max(0, 100 - foodCostPct).toFixed(1)}%`}
                    />
                  </div>
                ) : (
                  <div className="w-full h-3 bg-slate-100 rounded-xs" />
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                  <div className="flex items-center gap-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" />
                      <span>
                        Ingredients COGS ({ingredientCost !== null ? formatInr(ingredientCost, 2) : '—'})
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                      <span>
                        Gross Margin ({unitMargin !== null ? formatInr(unitMargin, 2) : '—'})
                      </span>
                    </span>
                  </div>
                  <span className="font-mono text-slate-500">
                    BCG Class: <strong className="text-slate-800">{activeItem.classification.toUpperCase()}</strong>
                  </span>
                </div>
              </div>

              {/* BOM Ingredients Cost Table */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                    Bill of Materials (BOM) Recipe Ingredients ({activeItem.bomIngredients.length})
                  </h4>
                  <span className="text-[11px] font-mono text-slate-500">
                    {activeItem.bomSummary}
                  </span>
                </div>

                {activeItem.bomIngredients.length === 0 ? (
                  <div className="p-5 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-600 space-y-1">
                    <p className="font-semibold text-slate-800">
                      No POS BOM Ingredient Lines Linked
                    </p>
                    <p>
                      Sync read-only recipe BOM (`posRecipesBom`) and FIFO purchase lots (`posPurchaseLots`) from Paanagam POS to view per-ingredient gram/ml costing and prep loss impact.
                    </p>
                  </div>
                ) : (
                  <ResponsiveTableContainer className="border border-slate-200 rounded-md">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          <th className="py-2.5 px-3">Ingredient</th>
                          <th className="py-2.5 px-3 text-right">Portion Qty</th>
                          <th className="py-2.5 px-3 text-right">Prep Loss %</th>
                          <th className="py-2.5 px-3 text-right">FIFO Unit Cost</th>
                          <th className="py-2.5 px-3 text-right">Line Cost</th>
                          <th className="py-2.5 px-3 text-right">% of Price</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                        {activeItem.bomIngredients.map((ing, idx) => {
                          const shareOfPrice =
                            ing.lineCost !== null && sellingPrice !== null && sellingPrice > 0
                              ? (ing.lineCost / sellingPrice) * 100
                              : null;
                          return (
                            <tr key={`${ing.ingredientName}-${idx}`} className="hover:bg-slate-50/80">
                              <td className="py-2.5 px-3 font-sans font-medium text-slate-900">
                                <div className="flex items-center justify-between gap-2">
                                  <span>{ing.ingredientName}</span>
                                  {ing.stockStatus === 'missing_lot' && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                      No FIFO Lot
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-700">
                                {ing.quantityPerPortion} {ing.unit}
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-600">
                                {ing.prepLossPct.toFixed(1)}%
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-700">
                                {ing.fifoUnitCost !== null
                                  ? `${formatInr(ing.fifoUnitCost, 2)}/${ing.unit}`
                                  : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-semibold text-slate-900">
                                {ing.lineCost !== null ? formatInr(ing.lineCost, 2) : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-600">
                                {shareOfPrice !== null ? `${shareOfPrice.toFixed(1)}%` : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="border-t border-slate-200 bg-slate-50 font-mono tabular-nums text-xs">
                        <tr>
                          <td colSpan={4} className="py-2.5 px-3 font-sans font-semibold text-slate-800">
                            Total Verified Recipe COGS vs. Selling Price ({sellingPrice !== null ? formatInr(sellingPrice, 2) : '—'})
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                            {ingredientCost !== null ? formatInr(ingredientCost, 2) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-emerald-700">
                            {foodCostPct !== null ? `${foodCostPct.toFixed(1)}%` : '—'}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </ResponsiveTableContainer>
                )}
              </div>

              {/* Read-Only Selling Price Sandbox Simulator */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      Read-Only Selling Price vs. Ingredient Cost Simulator
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Test menu price adjustments against verified FIFO BOM cost without mutating Paanagam POS.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor="sim-price-input" className="text-xs font-medium text-slate-700">
                      Test Price (₹):
                    </label>
                    <input
                      id="sim-price-input"
                      type="number"
                      min="1"
                      step="1"
                      value={simulatedPrice}
                      onChange={(e) => setSimulatedPrice(e.target.value)}
                      className="w-28 px-2.5 py-1 text-xs font-mono border border-slate-300 rounded bg-white text-slate-900"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3 pt-1 text-xs font-mono tabular-nums">
                  <div className="p-2.5 bg-white border border-slate-200 rounded">
                    <span className="text-[11px] font-sans text-slate-500 block">Simulated Food Cost %</span>
                    <span
                      className={`font-bold ${
                        simulatedFoodCostPct !== null && simulatedFoodCostPct <= 30
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {simulatedFoodCostPct !== null ? `${simulatedFoodCostPct.toFixed(1)}%` : '—'}
                    </span>
                  </div>
                  <div className="p-2.5 bg-white border border-slate-200 rounded">
                    <span className="text-[11px] font-sans text-slate-500 block">Simulated Unit Margin</span>
                    <span className="font-bold text-slate-900">
                      {simulatedUnitMargin !== null ? formatInr(simulatedUnitMargin, 2) : '—'}
                    </span>
                  </div>
                  <div className="p-2.5 bg-white border border-slate-200 rounded">
                    <span className="text-[11px] font-sans text-slate-500 block">Projected Window Contribution</span>
                    <span className="font-bold text-emerald-700">
                      {simulatedUnitMargin !== null && activeItem.unitsSold !== null
                        ? formatInr(Math.round(simulatedUnitMargin * activeItem.unitsSold))
                        : '—'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Strategic Recommendation */}
              <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-md text-xs text-slate-700 flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-blue-950">Menu Engineering Recommendation</p>
                  <p className="mt-0.5">{activeItem.strategicAdvice}</p>
                </div>
              </div>
            </>
          ) : null}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500">
            Read-Only POS Contract · Zero mutations sent to Paanagam POS
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 rounded-md cursor-pointer"
          >
            Close Analysis
          </button>
        </div>
      </div>
    </div>
  );
}

export function FinancialPerformanceUnitEconomics({
  workspace,
  userRole = 'owner',
  onRefresh,
  onNavigate,
}: {
  workspace: WorkspaceData;
  userRole?: 'owner' | 'manager' | 'operator';
  onRefresh: () => Promise<void>;
  onNavigate: (moduleId: string) => void;
}) {
  const { restaurant } = workspace;
  const [windowKey, setWindowKey] = useState<FinancialWindowKey>('30d');
  const [summary, setSummary] = useState<PosFinancialSummaryResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Category filter & modals
  const [selectedCategory, setSelectedCategory] = useState<string>('All Categories');
  const [activeBomItem, setActiveBomItem] = useState<FinancialMenuEngineeringRow | null>(null);
  const [showBulkReindexModal, setShowBulkReindexModal] = useState<boolean>(false);
  const [customReindexPct, setCustomReindexPct] = useState<number>(5);

  // AI Cost Optimization Plan state
  const [costPlanLoading, setCostPlanLoading] = useState<boolean>(false);
  const [costPlan, setCostPlan] = useState<CostOptimizationPlanResponse | null>(null);
  const [showCostPlanModal, setShowCostPlanModal] = useState<boolean>(false);

  // Close Fiscal Period RBAC modal state
  const [showCloseFiscalModal, setShowCloseFiscalModal] = useState<boolean>(false);
  const [fiscalNotes, setFiscalNotes] = useState<string>('');
  const [closingFiscal, setClosingFiscal] = useState<boolean>(false);

  const canCloseFiscalPeriod = userRole === 'owner' || userRole === 'manager';

  const fetchSummary = useCallback(
    async (selectedWindow: FinancialWindowKey, isManualRefresh = false) => {
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await apiRequest<PosFinancialSummaryResponse>(
          `/api/v1/restaurants/${restaurant.id}/pos/summary?window=${selectedWindow}`
        );
        setSummary(res);
      } catch (err: any) {
        setError(err?.message || 'Unable to load read-only POS financial summary.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [restaurant.id]
  );

  useEffect(() => {
    void fetchSummary(windowKey);
  }, [fetchSummary, windowKey]);

  const handleManualSyncRefresh = async () => {
    setNotice(null);
    await Promise.all([fetchSummary(windowKey, true), onRefresh()]);
    setNotice('Read-only POS financial telemetry refreshed.');
  };

  const handleDownloadFinancialLedger = () => {
    if (!summary || summary.ledgerRows.length === 0) {
      setNotice('No reconciled POS sales ledger rows available in this window to export.');
      return;
    }
    const headers = [
      'Period Date',
      'Gross Sales (INR)',
      'Net Sales (INR)',
      'GST & Tax (INR)',
      'Discounts (INR)',
      'Orders Count',
      'Avg Ticket Size (INR)',
      'Dine-In Orders',
      'Delivery Orders',
      'Takeaway Orders',
      'Source Provider',
      'Synced At',
    ];
    const rows = summary.ledgerRows.map((r) => [
      r.periodDate,
      r.grossSales,
      r.netSales,
      r.taxAmount,
      r.discountAmount,
      r.orderCount,
      r.avgOrderValue,
      r.dineInOrders ?? 'Unverified',
      r.deliveryOrders ?? 'Unverified',
      r.takeawayOrders ?? 'Unverified',
      r.sourceProvider,
      r.syncedAt,
    ]);
    triggerUtf8CsvDownload(
      `paanagam-financial-ledger-${summary.window}-${summary.dateRange.endDate}.csv`,
      headers,
      rows
    );
    setNotice(`Exported ${rows.length} reconciled financial ledger rows (UTF-8 CSV).`);
  };

  const handleExportRecipeCogsCsv = () => {
    if (!summary || summary.menuEngineering.rows.length === 0) {
      setNotice('No menu engineering or recipe BOM rows available to export.');
      return;
    }
    const headers = [
      'Recipe Code / SKU',
      'Menu Item',
      'Tamil Name',
      'Category',
      'BCG Classification',
      'Units Sold',
      'Selling Price (INR)',
      'FIFO Ingredient Cost (INR)',
      'Food Cost %',
      'Gross Revenue (INR)',
      'Margin Contribution (INR)',
      'Cost Source',
      'BOM Ingredients Summary',
    ];
    const rows = summary.menuEngineering.rows.map((r) => [
      r.recipeCode,
      r.itemName,
      r.tamilName || '',
      r.category,
      r.classification,
      r.unitsSold ?? 'Unverified',
      r.sellingPrice ?? 'Unverified',
      r.ingredientCost ?? 'Unverified',
      r.foodCostPct !== null ? `${r.foodCostPct}%` : 'Unverified',
      r.grossRevenue ?? 'Unverified',
      r.marginContribution ?? 'Unverified',
      r.costSource,
      r.bomSummary,
    ]);
    triggerUtf8CsvDownload(
      `paanagam-recipe-cogs-breakdown-${summary.window}-${summary.dateRange.endDate}.csv`,
      headers,
      rows
    );
    setNotice(`Exported ${rows.length} recipe COGS breakdown rows (UTF-8 CSV).`);
  };

  const handleGenerateCostOptimizationPlan = async () => {
    setCostPlanLoading(true);
    setError(null);
    try {
      const res = await apiRequest<CostOptimizationPlanResponse>(
        `/api/v1/restaurants/${restaurant.id}/intelligence/cost-optimization-plan`,
        {
          method: 'POST',
          body: JSON.stringify({ window: windowKey }),
        }
      );
      setCostPlan(res);
      setShowCostPlanModal(true);
    } catch (err: any) {
      setError(err?.message || 'Failed to generate AI Cost Optimization Plan.');
    } finally {
      setCostPlanLoading(false);
    }
  };

  const handleConfirmCloseFiscalPeriod = async () => {
    if (!canCloseFiscalPeriod || !summary) return;
    setClosingFiscal(true);
    setError(null);
    try {
      const res = await apiRequest<FiscalPeriodCloseResponse>(
        `/api/v1/restaurants/${restaurant.id}/intelligence/close-fiscal-period`,
        {
          method: 'POST',
          body: JSON.stringify({
            window: windowKey,
            fiscalPeriodLabel: summary.fiscalPeriodLabel,
            notes: fiscalNotes,
          }),
        }
      );
      setShowCloseFiscalModal(false);
      setFiscalNotes('');
      setNotice(
        `Fiscal period ${res.fiscalPeriodLabel} (${res.window.toUpperCase()}) sealed in audit log #${res.closeRecordId}.`
      );
      await fetchSummary(windowKey, true);
    } catch (err: any) {
      setError(err?.message || 'Failed to close fiscal period.');
    } finally {
      setClosingFiscal(false);
    }
  };

  const categoryOptions = useMemo(() => {
    const defaults = ['All Categories', 'Beverages & Paanagam', 'Lunch Thali', 'Dinner Combos'];
    const dynamic = summary?.menuEngineering.categories || [];
    return Array.from(new Set([...defaults, ...dynamic]));
  }, [summary?.menuEngineering.categories]);

  const filteredMenuRows = useMemo(() => {
    const rows = summary?.menuEngineering.rows || [];
    if (selectedCategory === 'All Categories') return rows;
    const normFilter = selectedCategory.toLowerCase();
    return rows.filter((r) => {
      const cat = r.category.toLowerCase();
      if (cat === normFilter) return true;
      if (normFilter.includes('beverage') && (cat.includes('beverage') || cat.includes('falooda') || cat.includes('paanagam') || cat.includes('drink'))) {
        return true;
      }
      if (normFilter.includes('lunch') && (cat.includes('lunch') || cat.includes('thali') || cat.includes('meals'))) {
        return true;
      }
      if (normFilter.includes('dinner') && (cat.includes('dinner') || cat.includes('combo') || cat.includes('tiffin'))) {
        return true;
      }
      return false;
    });
  }, [summary?.menuEngineering.rows, selectedCategory]);

  return (
    <div className="space-y-6">
      {/* =================================================================== */}
      {/* 1. TOP SUB-HEADER & UTILITY BAR                                     */}
      {/* =================================================================== */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          {/* Left: Breadcrumb & Live Revenue Pulse Status */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-semibold text-slate-900">
                {restaurant.name.includes('பானகம்') ? restaurant.name : `${restaurant.name} (பானகம்)`}
              </span>
              <span className="text-slate-400">›</span>
              <span className="font-medium text-slate-800">Financial Performance &amp; POS Analytics</span>
            </div>

            {summary?.posStatus.connected ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>Revenue Pulse · Live Watch</span>
                {summary.posStatus.reconciliationPct !== null && (
                  <span className="font-mono text-[11px] text-emerald-700">
                    ({summary.posStatus.reconciliationPct}% Match)
                  </span>
                )}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('pos')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100 cursor-pointer"
              >
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                <span>POS Disconnected · Connect Read-Only POS</span>
              </button>
            )}
          </div>

          {/* Right: Segmented Window Selector, Refresh, Download Ledger, Close Fiscal Period */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex border border-slate-300 rounded-md overflow-hidden text-xs bg-slate-50"
              role="group"
              aria-label="Financial Reporting Timeframe"
            >
              {(
                [
                  { id: '7d', label: '7D' },
                  { id: '30d', label: '30D Window' },
                  { id: '90d', label: '90D' },
                  { id: 'ytd', label: 'YTD' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setWindowKey(tab.id)}
                  className={`px-3 py-1.5 font-medium cursor-pointer transition-colors ${
                    windowKey === tab.id
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void handleManualSyncRefresh()}
              disabled={refreshing}
              className="p-2 text-slate-600 hover:text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer disabled:opacity-50"
              title="Trigger live read-only POS sync refresh"
              aria-label="Refresh Read-Only POS Data"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={handleDownloadFinancialLedger}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Financial Ledger</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!canCloseFiscalPeriod) {
                  setNotice('Owner or Manager role is required to close a fiscal period.');
                  return;
                }
                setShowCloseFiscalModal(true);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                canCloseFiscalPeriod
                  ? 'text-white bg-slate-900 hover:bg-slate-800'
                  : 'text-slate-500 bg-slate-100 border border-slate-300'
              }`}
              title={
                canCloseFiscalPeriod
                  ? 'Seal current reconciled period snapshot in organisation audit log'
                  : 'Restricted to Owner / Manager role'
              }
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Close Fiscal Period</span>
            </button>
          </div>
        </div>

        {/* =================================================================== */}
        {/* 2. PAGE HEADER & CHANNEL ATTRIBUTION STRIP                          */}
        {/* =================================================================== */}
        <div className="pt-3 border-t border-slate-100 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-xl font-bold text-slate-900">
              Financial Performance &amp; Unit Economics
            </h2>
            <p className="text-xs text-slate-500">
              Granular gross margins, channel attribution, food cost ratio &amp; average check size • Currency:{' '}
              <strong className="text-slate-800">INR (₹)</strong> · {summary?.fiscalPeriodLabel || 'FY 2026–27 Q3'}
            </p>
          </div>

          {/* Right-aligned Channel Mix Cards (3 cards) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-md flex items-center justify-between gap-3">
              <div>
                <span className="text-slate-500 block text-[11px]">Dine-In Store</span>
                <span className="text-[10px] text-slate-400 font-mono">
                  {summary?.channelAttribution.verified && summary.channelAttribution.dineInOrders !== null
                    ? `${summary.channelAttribution.dineInOrders.toLocaleString('en-IN')} orders`
                    : 'Unverified / Sync POS'}
                </span>
              </div>
              <span className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                {summary?.channelAttribution.verified && summary.channelAttribution.dineInPct !== null
                  ? `${summary.channelAttribution.dineInPct.toFixed(1)}%`
                  : '—'}
              </span>
            </div>

            <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-md flex items-center justify-between gap-3">
              <div>
                <span className="text-slate-500 block text-[11px]">Delivery Channels</span>
                <span className="text-[10px] text-slate-400 font-mono">
                  {summary?.channelAttribution.verified && summary.channelAttribution.deliveryOrders !== null
                    ? `${summary.channelAttribution.deliveryOrders.toLocaleString('en-IN')} orders`
                    : 'Unverified / Sync POS'}
                </span>
              </div>
              <span className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                {summary?.channelAttribution.verified && summary.channelAttribution.deliveryPct !== null
                  ? `${summary.channelAttribution.deliveryPct.toFixed(1)}%`
                  : '—'}
              </span>
            </div>

            <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-md flex items-center justify-between gap-3">
              <div>
                <span className="text-slate-500 block text-[11px]">Takeaway</span>
                <span className="text-[10px] text-slate-400 font-mono">
                  {summary?.channelAttribution.verified && summary.channelAttribution.takeawayOrders !== null
                    ? `${summary.channelAttribution.takeawayOrders.toLocaleString('en-IN')} orders`
                    : 'Unverified / Sync POS'}
                </span>
              </div>
              <span className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                {summary?.channelAttribution.verified && summary.channelAttribution.takeawayPct !== null
                  ? `${summary.channelAttribution.takeawayPct.toFixed(1)}%`
                  : '—'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-md px-4 py-2.5 text-xs text-emerald-900 flex items-center justify-between">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-700 hover:text-emerald-950 font-semibold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-md px-4 py-2.5 text-xs text-red-800 flex items-center justify-between">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-red-700 hover:text-red-950 font-semibold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* =================================================================== */}
      {/* 3. 4-CARD KPI STRIP                                                 */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: TOTAL GROSS SALES */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              TOTAL GROSS SALES ({summary?.window.toUpperCase() || '30D'})
            </span>
            {summary?.kpis.totalGrossSales.deltaPct !== null &&
            summary?.kpis.totalGrossSales.deltaPct !== undefined ? (
              <span
                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-semibold font-mono ${
                  summary.kpis.totalGrossSales.deltaPct >= 0
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-red-50 text-red-700'
                }`}
              >
                {summary.kpis.totalGrossSales.deltaPct >= 0 ? (
                  <TrendingUp className="w-3 h-3" />
                ) : (
                  <TrendingDown className="w-3 h-3" />
                )}
                {summary.kpis.totalGrossSales.deltaPct >= 0 ? '+' : ''}
                {summary.kpis.totalGrossSales.deltaPct.toFixed(1)}%
              </span>
            ) : (
              <span className="text-[10px] font-mono text-slate-400">No prior period</span>
            )}
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {loading ? '...' : formatInr(summary?.kpis.totalGrossSales.value)}
          </p>
          <p className="text-xs text-slate-500">
            {summary?.kpis.totalGrossSales.verified && summary.kpis.totalGrossSales.netSales !== null
              ? `Net: ${formatInr(summary.kpis.totalGrossSales.netSales)} after tax`
              : 'Unverified / Sync POS sales summaries'}
          </p>
        </div>

        {/* KPI 2: FOOD & BEVERAGE COST (COGS) */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              FOOD &amp; BEVERAGE COST (COGS)
            </span>
            {summary?.kpis.foodBeverageCost.variancePct !== null &&
            summary?.kpis.foodBeverageCost.variancePct !== undefined ? (
              <span
                className={`inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold font-mono ${
                  summary.kpis.foodBeverageCost.variancePct <= 0
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-amber-50 text-amber-800'
                }`}
              >
                {summary.kpis.foodBeverageCost.variancePct > 0 ? '+' : ''}
                {summary.kpis.foodBeverageCost.variancePct.toFixed(1)}% vs target
              </span>
            ) : (
              <span className="text-[10px] font-mono text-amber-700">Unverified</span>
            )}
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {loading
              ? '...'
              : summary?.kpis.foodBeverageCost.pct !== null &&
                summary?.kpis.foodBeverageCost.pct !== undefined
              ? `${summary.kpis.foodBeverageCost.pct.toFixed(1)}%`
              : '—'}
          </p>
          <p className="text-xs text-slate-500">
            {summary?.kpis.foodBeverageCost.verified
              ? `Benchmark: <30.0% · COGS ${formatInr(summary.kpis.foodBeverageCost.totalCogs)}`
              : 'Benchmark: <30.0% · Unverified / Sync POS BOM'}
          </p>
        </div>

        {/* KPI 3: AVG TICKET SIZE (AOV) */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              AVG TICKET SIZE (AOV)
            </span>
            {summary?.kpis.avgTicketSize.deltaPct !== null &&
            summary?.kpis.avgTicketSize.deltaPct !== undefined ? (
              <span
                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-semibold font-mono ${
                  summary.kpis.avgTicketSize.deltaPct >= 0
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-red-50 text-red-700'
                }`}
              >
                {summary.kpis.avgTicketSize.deltaPct >= 0 ? '+' : ''}
                {summary.kpis.avgTicketSize.deltaPct.toFixed(1)}%
              </span>
            ) : (
              <span className="text-[10px] font-mono text-slate-400">No prior period</span>
            )}
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {loading ? '...' : formatInr(summary?.kpis.avgTicketSize.value, 2)}
          </p>
          <p className="text-xs text-slate-500">
            {summary?.kpis.avgTicketSize.verified
              ? `${summary.kpis.avgTicketSize.orderCount.toLocaleString('en-IN')} reconciled orders (${
                  summary.daypartAnalytics.kotSla.label || 'Turnaround unverified'
                })`
              : 'Unverified / Sync POS'}
          </p>
        </div>

        {/* KPI 4: STORE CONTRIBUTION MARGIN */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              STORE CONTRIBUTION MARGIN
            </span>
            <span
              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold font-mono ${
                summary?.kpis.storeContributionMargin.verified
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {summary?.kpis.storeContributionMargin.verified ? 'EBITDA Verified' : 'Unverified'}
            </span>
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {loading
              ? '...'
              : summary?.kpis.storeContributionMargin.pct !== null &&
                summary?.kpis.storeContributionMargin.pct !== undefined
              ? `${summary.kpis.storeContributionMargin.pct.toFixed(1)}%`
              : '—'}
          </p>
          <p className="text-xs text-slate-500">
            {summary?.kpis.storeContributionMargin.verified &&
            summary.kpis.storeContributionMargin.netProfitAmount !== null
              ? `Net Profit: ${formatInr(summary.kpis.storeContributionMargin.netProfitAmount)}`
              : summary?.kpis.storeContributionMargin.missingReason || 'Unverified / Sync POS & OpEx'}
          </p>
        </div>
      </div>

      {/* =================================================================== */}
      {/* 4. MIDDLE ANALYTICS ROW (8-COL DAYPART CHART + 4-COL WATERFALL)     */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left (8 columns): Daypart Revenue & Hourly Sales Volume */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-5 space-y-4 shadow-xs flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Daypart Revenue &amp; Hourly Sales Volume
                </h3>
                <p className="text-xs text-slate-500">
                  Transactional density across Breakfast, Lunch Thali rush, Evening Snacks, and Dinner Service
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" />
                  <span>Breakfast (7-11am)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-sky-500 inline-block" />
                  <span>Lunch (12-4pm)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
                  <span>Snacks &amp; Paanagam</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-indigo-600 inline-block" />
                  <span>Dinner (7-11pm)</span>
                </span>
              </div>
            </div>

            {summary?.daypartAnalytics.hasHourlyData ? (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={summary.daypartAnalytics.buckets}
                    margin={{ top: 22, right: 12, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="slot" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#475569' }}
                      tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                    />
                    <Tooltip
                      formatter={(value: any, _name: any, props: any) => [
                        `${formatInr(Number(value))} (${props?.payload?.orders || 0} orders)`,
                        props?.payload?.daypart || 'Revenue',
                      ]}
                      contentStyle={{ fontSize: '12px', borderRadius: '6px', borderColor: '#cbd5e1' }}
                    />
                    <Bar dataKey="revenue" radius={[4, 4, 0, 0]}>
                      {summary.daypartAnalytics.buckets.map((entry, idx) => (
                        <Cell key={`cell-${idx}`} fill={DAYPART_COLORS[entry.daypart]} />
                      ))}
                      <LabelList
                        dataKey="revenue"
                        position="top"
                        formatter={(val: any) => {
                          const num = Number(val || 0);
                          if (num <= 0) return '';
                          return `₹${(num / 1000).toFixed(1)}k`;
                        }}
                        style={{ fontSize: '10px', fill: '#0f172a', fontWeight: 600 }}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-64 bg-slate-50 border border-dashed border-slate-300 rounded-md flex flex-col items-center justify-center p-6 text-center space-y-2">
                <p className="text-xs font-semibold text-slate-800">
                  Hourly Daypart Volume Unverified / Sync POS
                </p>
                <p className="text-xs text-slate-500 max-w-md">
                  Import or sync `hourlyOrders` telemetry from Paanagam POS to visualize transactional density across Breakfast, Lunch, Snacks, and Dinner slots (`8 AM` to `11 PM`).
                </p>
              </div>
            )}
          </div>

          {/* 3-Column Summary Footer inside Daypart Card */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-100 text-xs">
            <div>
              <span className="text-slate-500 block">Busiest Hour Window</span>
              <span className="font-semibold text-slate-900 font-mono">
                {summary?.daypartAnalytics.busiestWindow
                  ? `${summary.daypartAnalytics.busiestWindow.label} · ${formatInr(
                      summary.daypartAnalytics.busiestWindow.revenue
                    )}`
                  : '— · Unverified / Sync POS'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Top Category Revenue</span>
              <span className="font-semibold text-slate-900">
                {summary?.daypartAnalytics.topCategoryRevenue
                  ? `${summary.daypartAnalytics.topCategoryRevenue.category} (${summary.daypartAnalytics.topCategoryRevenue.sharePct}% of sales)`
                  : '— · Unverified / Sync POS'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Kitchen Order Ticket (KOT) SLA</span>
              <span className="font-semibold text-emerald-700 font-mono">
                {summary?.daypartAnalytics.kotSla.verified && summary.daypartAnalytics.kotSla.label
                  ? summary.daypartAnalytics.kotSla.label
                  : '— · Unverified / Sync POS'}
              </span>
            </div>
          </div>
        </div>

        {/* Right (4 columns): Margin Waterfall (Reconciled Window) */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4 shadow-xs flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900">Margin Waterfall</h3>
              <span className="text-[11px] font-mono text-slate-600 bg-slate-100 px-2 py-0.5 rounded font-semibold">
                {summary?.marginWaterfall.windowTag || '30D RECONCILED'}
              </span>
            </div>

            <div className="space-y-3 text-xs">
              {(summary?.marginWaterfall.steps || []).map((step) => {
                const barWidth =
                  step.pctOfGross !== null ? Math.min(100, Math.max(2, step.pctOfGross)) : 0;
                const barColor =
                  step.id === 'gross_revenue'
                    ? 'bg-slate-800'
                    : step.id === 'gst_statutory'
                    ? 'bg-slate-400'
                    : step.id === 'ingredients_cogs'
                    ? 'bg-amber-500'
                    : step.id === 'kitchen_floor_staff'
                    ? 'bg-sky-500'
                    : 'bg-indigo-500';

                return (
                  <div key={step.id} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <span className="text-slate-800 font-medium">
                          {step.label}
                          {step.pctOfGross !== null && step.id !== 'gross_revenue'
                            ? ` (${step.pctOfGross.toFixed(1)}%)`
                            : step.id === 'gross_revenue' && step.verified
                            ? ' (100%)'
                            : ''}
                        </span>
                        <span className="block text-[10px] text-slate-400">{step.sublabel}</span>
                      </div>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          !step.verified
                            ? 'text-slate-400'
                            : step.isDeduction
                            ? 'text-red-700'
                            : 'text-slate-900'
                        }`}
                      >
                        {step.verified && step.amount !== null
                          ? `${step.isDeduction ? '−' : ''}${formatInr(step.amount)}`
                          : '—'}
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 h-2 rounded-xs overflow-hidden">
                      <div className={`${barColor} h-full transition-all`} style={{ width: `${barWidth}%` }} />
                    </div>
                  </div>
                );
              })}

              {/* Highlighted Emerald Summary Box: Net Operating Surplus (EBITDA) */}
              <div className="pt-3 border-t border-slate-200">
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-md space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-emerald-950">Net Operating Surplus (EBITDA)</span>
                    <span className="font-mono font-bold text-base text-emerald-800 tabular-nums">
                      {summary?.marginWaterfall.ebitda.verified &&
                      summary.marginWaterfall.ebitda.amount !== null
                        ? formatInr(summary.marginWaterfall.ebitda.amount)
                        : '—'}
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-800">
                    {summary?.marginWaterfall.ebitda.verified &&
                    summary.marginWaterfall.ebitda.marginPct !== null
                      ? `${summary.marginWaterfall.ebitda.marginPct.toFixed(1)}% net store contribution margin`
                      : `Unverified · Sync ${
                          summary?.marginWaterfall.ebitda.missingSources.join(', ') || 'POS & OpEx'
                        }`}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleGenerateCostOptimizationPlan()}
            disabled={costPlanLoading}
            className="w-full py-2.5 px-3 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-300 rounded-md cursor-pointer inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-600" />
            <span>
              {costPlanLoading ? 'Generating Cost Optimization Plan...' : 'Generate Cost Optimization Plan'}
            </span>
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* 5. BOTTOM SECTION: ITEM-LEVEL REVENUE & MENU ENGINEERING MATRIX     */}
      {/* =================================================================== */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Item-Level Revenue &amp; Menu Engineering Matrix
              </h3>
              <span className="px-2 py-0.5 text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded">
                BCG Matrix: {summary?.menuEngineering.starCount ?? 0} &quot;Star&quot; Items
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Sales volume, unit profit contribution, and margin categorization (Stars, Plowhorses, Puzzles &amp; Dogs)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter Menu Category"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-700 cursor-pointer"
            >
              {categoryOptions.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowBulkReindexModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 rounded-md cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Adjust Pricing</span>
            </button>
          </div>
        </div>

        <ResponsiveTableContainer>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500 bg-slate-50">
                <th className="py-2.5 px-3">MENU ITEM &amp; RECIPE CODE</th>
                <th className="py-2.5 px-3">CLASSIFICATION</th>
                <th className="py-2.5 px-3">UNITS SOLD ({summary?.window.toUpperCase() || '30D'})</th>
                <th className="py-2.5 px-3">SELLING PRICE</th>
                <th className="py-2.5 px-3">FOOD COST %</th>
                <th className="py-2.5 px-3">GROSS REVENUE</th>
                <th className="py-2.5 px-3">MARGIN CONTRIBUTION</th>
                <th className="py-2.5 px-3 text-right">ACTIONS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
              {filteredMenuRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-4 text-center font-sans text-xs text-slate-500">
                    No menu items or POS product stats matched this filter. Sync Paanagam POS product sales and recipe BOMs to populate the matrix.
                  </td>
                </tr>
              ) : (
                filteredMenuRows.map((row, idx) => {
                  const badgeStyle = INITIALS_PALETTE[idx % INITIALS_PALETTE.length];
                  const classBadge =
                    row.classification === 'Star'
                      ? {
                          label: '★ STAR (High Margin)',
                          cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
                        }
                      : row.classification === 'Plowhorse'
                      ? {
                          label: 'PLOWHORSE (High Vol / Low Margin)',
                          cls: 'bg-indigo-50 text-indigo-800 border-indigo-200',
                        }
                      : row.classification === 'Puzzle'
                      ? {
                          label: 'PUZZLE (High Margin / Low Vol)',
                          cls: 'bg-amber-50 text-amber-800 border-amber-200',
                        }
                      : row.classification === 'Dog'
                      ? {
                          label: 'DOG (Low Vol / Low Margin)',
                          cls: 'bg-rose-50 text-rose-800 border-rose-200',
                        }
                      : {
                          label: 'UNVERIFIED (Sync POS / BOM)',
                          cls: 'bg-slate-100 text-slate-700 border-slate-300',
                        };

                  const foodCostColor =
                    row.foodCostPct === null
                      ? 'text-slate-400'
                      : row.foodCostPct <= 30
                      ? 'text-emerald-700 font-semibold'
                      : row.foodCostPct <= 35
                      ? 'text-amber-700 font-semibold'
                      : 'text-red-700 font-semibold';

                  return (
                    <tr key={`${row.itemId}-${row.recipeCode}`} className="hover:bg-slate-50/80">
                      <td className="py-3 px-3">
                        <div className="flex items-start gap-2.5">
                          <span
                            className={`w-8 h-8 rounded-md border flex items-center justify-center text-[11px] font-bold shrink-0 ${badgeStyle}`}
                          >
                            {row.initials}
                          </span>
                          <div>
                            <p className="font-semibold font-sans text-slate-900">
                              {row.itemName}{' '}
                              {row.tamilName ? (
                                <span className="text-slate-600 font-normal">({row.tamilName})</span>
                              ) : null}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500">
                              SKU: {row.recipeCode} · {row.bomSummary}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-sans">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-[10px] font-semibold border ${classBadge.cls}`}
                        >
                          {classBadge.label}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        {row.unitsSold !== null ? (
                          <div>
                            <span className="font-semibold text-slate-900">
                              {row.unitsSold.toLocaleString('en-IN')}
                            </span>{' '}
                            <span className="text-[11px] text-slate-500 font-sans">orders</span>
                          </div>
                        ) : (
                          <span className="text-slate-400 font-sans">— · Unverified</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {row.sellingPrice !== null ? formatInr(row.sellingPrice, 2) : '—'}
                      </td>
                      <td className={`py-3 px-3 ${foodCostColor}`}>
                        {row.foodCostPct !== null ? `${row.foodCostPct.toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-3 px-3">
                        {row.grossRevenue !== null ? formatInr(row.grossRevenue) : '—'}
                      </td>
                      <td className="py-3 px-3 text-emerald-700 font-semibold">
                        {row.marginContribution !== null ? formatInr(row.marginContribution) : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-sans">
                        <button
                          type="button"
                          onClick={() => setActiveBomItem(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded cursor-pointer"
                        >
                          <span>Analysis</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </ResponsiveTableContainer>

        {/* Table Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-3 border-t border-slate-100 text-xs text-slate-600">
          <p className="font-medium">
            {summary?.menuEngineering.topVelocityShare.verified &&
            summary.menuEngineering.topVelocityShare.sharePct !== null ? (
              <>
                Top {summary.menuEngineering.topVelocityShare.count} High-Velocity items account for{' '}
                <strong className="text-slate-900 font-mono">
                  {summary.menuEngineering.topVelocityShare.sharePct.toFixed(1)}%
                </strong>{' '}
                of total food and beverage margin contribution
              </>
            ) : (
              <span>
                Margin concentration unverified — sync POS product stats and FIFO Recipe BOMs to compute top-item contribution share.
              </span>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportRecipeCogsCsv}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
            >
              Export Recipe COGS Breakdown
            </button>
            <button
              type="button"
              onClick={() => {
                setCustomReindexPct(5);
                setShowBulkReindexModal(true);
              }}
              className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
            >
              Bulk Price Re-Index (+5%)
            </button>
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* ITEM-LEVEL BOM RECIPE COST VS SELLING PRICE ANALYSIS MODAL          */}
      {/* =================================================================== */}
      {activeBomItem && (
        <MenuEngineeringBomAnalysisModal
          restaurantId={restaurant.id}
          windowKey={windowKey}
          initialRow={activeBomItem}
          itemName={activeBomItem.itemName}
          recipeCode={activeBomItem.recipeCode}
          onClose={() => setActiveBomItem(null)}
        />
      )}

      {/* =================================================================== */}
      {/* READ-ONLY BULK PRICE RE-INDEX (+5%) SIMULATION MODAL                */}
      {/* =================================================================== */}
      {showBulkReindexModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl max-w-3xl w-full overflow-hidden my-8">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Bulk Price Re-Index Simulation (+{customReindexPct}%) · Read-Only Sandbox
                </h3>
                <p className="text-xs text-slate-500">
                  Preview projected Food Cost % and Margin Contribution impact without mutating Paanagam POS prices.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkReindexModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-800 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
              <div className="flex items-center justify-between gap-4 p-3 bg-slate-50 border border-slate-200 rounded-md text-xs">
                <span className="font-medium text-slate-700">Simulated Price Adjustment (%):</span>
                <div className="flex items-center gap-2">
                  {[3, 5, 8, 10].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setCustomReindexPct(pct)}
                      className={`px-2.5 py-1 rounded font-mono font-semibold cursor-pointer ${
                        customReindexPct === pct
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-300 text-slate-700'
                      }`}
                    >
                      +{pct}%
                    </button>
                  ))}
                </div>
              </div>

              <ResponsiveTableContainer className="border border-slate-200 rounded-md">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                      <th className="py-2 px-3">Menu Item</th>
                      <th className="py-2 px-3 text-right">Current Price</th>
                      <th className="py-2 px-3 text-right">+{customReindexPct}% Price</th>
                      <th className="py-2 px-3 text-right">FIFO Cost</th>
                      <th className="py-2 px-3 text-right">New Food Cost %</th>
                      <th className="py-2 px-3 text-right">Projected Margin Lift</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                    {(summary?.menuEngineering.rows || []).map((r) => {
                      const simPrice =
                        r.sellingPrice !== null
                          ? Math.round(r.sellingPrice * (1 + customReindexPct / 100))
                          : null;
                      const newFcPct =
                        simPrice !== null && simPrice > 0 && r.ingredientCost !== null
                          ? (r.ingredientCost / simPrice) * 100
                          : null;
                      const marginLift =
                        simPrice !== null && r.sellingPrice !== null && r.unitsSold !== null
                          ? Math.round((simPrice - r.sellingPrice) * r.unitsSold)
                          : null;
                      return (
                        <tr key={`${r.itemId}-sim`}>
                          <td className="py-2 px-3 font-sans font-medium text-slate-900">
                            {r.itemName}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {r.sellingPrice !== null ? formatInr(r.sellingPrice, 2) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-semibold text-slate-900">
                            {simPrice !== null ? formatInr(simPrice, 2) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {r.ingredientCost !== null ? formatInr(r.ingredientCost, 2) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right text-emerald-700 font-semibold">
                            {newFcPct !== null ? `${newFcPct.toFixed(1)}%` : '—'}
                          </td>
                          <td className="py-2 px-3 text-right text-emerald-700 font-semibold">
                            {marginLift !== null ? `+${formatInr(marginLift)}` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </ResponsiveTableContainer>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
              <span className="text-[11px] text-slate-500">
                Read-only simulation preview · Apply price updates directly in your Paanagam POS master terminal.
              </span>
              <button
                type="button"
                onClick={() => setShowBulkReindexModal(false)}
                className="px-4 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* AI COST OPTIMIZATION PLAN MODAL                                     */}
      {/* =================================================================== */}
      {showCostPlanModal && costPlan && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl max-w-2xl w-full overflow-hidden my-8">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Verified Cost Optimization Plan ({costPlan.windowLabel})
                </h3>
                <p className="text-[11px] text-slate-500 font-mono">
                  Provider: {costPlan.provider} · Model: {costPlan.model}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCostPlanModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-800 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[72vh] overflow-y-auto text-xs">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-1">
                <p className="font-semibold text-slate-900">Executive Summary</p>
                <p className="text-slate-700 leading-relaxed">{costPlan.plan.executiveSummary}</p>
                <p className="text-[11px] font-mono text-slate-500 pt-1">
                  {costPlan.plan.dataCompletenessNote}
                </p>
              </div>

              <div className="space-y-3">
                {costPlan.plan.priorityActions.map((act, idx) => (
                  <div key={idx} className="p-4 border border-slate-200 rounded-md space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-900 text-white font-mono">
                          {act.priority}
                        </span>
                        <span className="font-semibold text-slate-900">{act.title}</span>
                      </div>
                      <span className="text-[11px] font-mono px-2 py-0.5 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded">
                        {act.estimatedImpact}
                      </span>
                    </div>
                    <p className="text-slate-600">{act.groundedEvidence}</p>
                    {act.actionSteps.length > 0 && (
                      <ul className="list-disc pl-4 space-y-1 text-slate-700">
                        {act.actionSteps.map((s, sIdx) => (
                          <li key={sIdx}>{s}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setShowCostPlanModal(false)}
                className="px-4 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md cursor-pointer"
              >
                Close Plan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* CLOSE FISCAL PERIOD CONFIRMATION MODAL (OWNER / MANAGER RBAC)       */}
      {/* =================================================================== */}
      {showCloseFiscalModal && summary && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl max-w-md w-full overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="text-base font-semibold text-slate-900">
                Close Fiscal Period · {summary.fiscalPeriodLabel}
              </h3>
              <button
                type="button"
                onClick={() => setShowCloseFiscalModal(false)}
                className="p-1 text-slate-500 hover:text-slate-800 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <p className="text-slate-600">
                This seals a verified read-only financial reconciliation snapshot for{' '}
                <strong className="text-slate-900">
                  {summary.dateRange.startDate} to {summary.dateRange.endDate}
                </strong>{' '}
                into the immutable organisation audit log.
              </p>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded space-y-1 font-mono">
                <div className="flex justify-between">
                  <span className="text-slate-500">Gross Sales:</span>
                  <span className="font-semibold text-slate-900">
                    {formatInr(summary.kpis.totalGrossSales.value)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Verified COGS %:</span>
                  <span className="font-semibold text-slate-900">
                    {summary.kpis.foodBeverageCost.pct !== null
                      ? `${summary.kpis.foodBeverageCost.pct.toFixed(1)}%`
                      : 'Unverified'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">EBITDA Surplus:</span>
                  <span className="font-semibold text-emerald-700">
                    {formatInr(summary.marginWaterfall.ebitda.amount)}
                  </span>
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Closing Notes (Optional):
                </label>
                <textarea
                  rows={2}
                  value={fiscalNotes}
                  onChange={(e) => setFiscalNotes(e.target.value)}
                  placeholder="Reconciled against POS Z-reports & GST register..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-xs"
                />
              </div>
            </div>
            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCloseFiscalModal(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmCloseFiscalPeriod()}
                disabled={closingFiscal}
                className="px-4 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-50"
              >
                {closingFiscal ? 'Sealing Period...' : 'Confirm & Seal Period'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
