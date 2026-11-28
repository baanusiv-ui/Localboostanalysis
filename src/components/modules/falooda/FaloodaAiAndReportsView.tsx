import { useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Download,
  Info,
  Sparkles,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { auth } from '../../../lib/firebase';
import type {
  FaloodaBootstrapPayload,
  FaloodaBusinessAiAnalysis,
} from './faloodaTypes';
import { ResponsiveTableContainer } from '../../ResponsiveTableContainer';

interface Props {
  data: FaloodaBootstrapPayload;
  restaurantId: number;
  mode: 'ai_qa' | 'reports';
  onApiPost: <T = any>(path: string, body: unknown) => Promise<T>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function FaloodaAiAndReportsView({
  data,
  restaurantId,
  mode,
  onApiPost,
  onRefresh,
  onNotify,
}: Props) {
  const [selectedSku, setSelectedSku] = useState<string>(data.products[0]?.sku || 'FAL-001');
  const [capturedPreview, setCapturedPreview] = useState<string>('');
  const [qaStaff, setQaStaff] = useState<string>('');
  const [inspecting, setInspecting] = useState(false);
  const [latestDisclaimer, setLatestDisclaimer] = useState<string>('');

  const [bizLoading, setBizLoading] = useState(false);
  const [bizAnalysis, setBizAnalysis] = useState<FaloodaBusinessAiAnalysis | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);

  const selectedProduct =
    data.products.find((p) => p.sku === selectedSku) || data.products[0];

  const handlePhotoFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      onNotify('Please choose a photo smaller than 5 MB.', 'err');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCapturedPreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRunVisualQa = async () => {
    if (!capturedPreview) {
      onNotify('Capture or upload a prepared Falooda photo first.', 'err');
      return;
    }
    setInspecting(true);
    try {
      const res = await onApiPost<{ inspection: any; disclaimer: string }>(
        '/ai/visual-inspect',
        {
          outletId: data.activeOutletId,
          sku: selectedSku,
          staffName: qaStaff.trim() || 'Kitchen Staff',
          imageDataUrl: capturedPreview,
        }
      );
      setLatestDisclaimer(res.disclaimer || '');
      onNotify(
        `AI Visual Inspection completed: ${res.inspection.aiRecommendation}. Manager makes the final QA decision.`
      );
      await onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Visual QA inspection failed. POS remains unaffected.', 'err');
    } finally {
      setInspecting(false);
    }
  };

  const handleManagerQaDecision = async (id: string, decision: 'approved' | 'rejected') => {
    try {
      await onApiPost(`/ai/visual-inspect/${id}/decide`, { decision });
      onNotify(`QA inspection ${decision} by Manager.`);
      await onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Failed to record manager QA decision.', 'err');
    }
  };

  const handleRunBusinessAnalysis = async () => {
    setBizLoading(true);
    try {
      const result = await onApiPost<FaloodaBusinessAiAnalysis>('/ai/business-analysis', {
        outletId: data.activeOutletId,
      });
      setBizAnalysis(result);
      onNotify('AI Business Analysis generated from real Falooda POS records.');
    } catch (err: any) {
      onNotify(
        err?.message || 'AI Business Analysis unavailable right now. Core POS reports remain active.',
        'err'
      );
    } finally {
      setBizLoading(false);
    }
  };

  const handleDownloadCsv = async () => {
    setExportingCsv(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Authentication required for CSV export.');
      const resp = await fetch(
        `/api/v1/restaurants/${restaurantId}/falooda/reports/export.csv?outletId=${encodeURIComponent(
          data.activeOutletId
        )}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Falooda-Role': data.staffRole,
          },
        }
      );
      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(errText || 'Failed to download CSV export.');
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `paanagam-falooda-report-${data.activeOutletId}-${new Date()
        .toISOString()
        .slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify('Excel-compatible UTF-8 CSV report downloaded.');
    } catch (err: any) {
      onNotify(err?.message || 'CSV export failed.', 'err');
    } finally {
      setExportingCsv(false);
    }
  };

  if (mode === 'ai_qa') {
    return (
      <div className="space-y-6">
        {/* Visual Quality Inspection Panel */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Camera className="w-4 h-4 text-blue-700" />
                AI Visual Quality Inspection (Gemini Vision)
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Compares a prepared Falooda photo against the official Paanagam SKU reference image for glass appearance, layering, flavour colour, ice cream placement, garnishing, and visible defects.
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-[11px] text-slate-700 flex items-start gap-2">
              <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
              <span>
                {latestDisclaimer ||
                  'Scope Limitation: Visual AI checks visible presentation only. It never infers exact ingredient weights, microbial safety, temperature, or allergens. The Manager always makes the final QA decision.'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Select SKU Standard
                </label>
                <select
                  value={selectedSku}
                  onChange={(e) => setSelectedSku(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white"
                >
                  {data.products.map((p) => (
                    <option key={p.sku} value={p.sku}>
                      {p.sku} · {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Prepared By (Staff)
                </label>
                <input
                  type="text"
                  placeholder="Kitchen Staff Name"
                  value={qaStaff}
                  onChange={(e) => setQaStaff(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                />
              </div>
            </div>

            {/* Side-by-side Reference vs Captured Photo */}
            <div className="grid grid-cols-2 gap-3">
              <div className="border border-slate-200 rounded-md p-2 text-center bg-white">
                <p className="text-[10px] font-mono uppercase text-slate-500 mb-1.5">
                  Reference ({selectedProduct?.sku})
                </p>
                <div className="aspect-[2/3] max-h-48 mx-auto flex items-center justify-center overflow-hidden">
                  {selectedProduct && (
                    <img
                      src={selectedProduct.imagePath}
                      alt={selectedProduct.name}
                      className="w-full h-full object-contain"
                    />
                  )}
                </div>
              </div>

              <div className="border border-dashed border-slate-300 rounded-md p-2 text-center bg-slate-50 flex flex-col items-center justify-between">
                <p className="text-[10px] font-mono uppercase text-slate-500 mb-1.5">
                  Prepared Photo
                </p>
                {capturedPreview ? (
                  <img
                    src={capturedPreview}
                    alt="Prepared Falooda capture"
                    className="max-h-48 object-contain rounded"
                  />
                ) : (
                  <p className="text-[11px] text-slate-400 my-auto px-2">
                    Take photo on mobile/tablet or upload image
                  </p>
                )}
                <label className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium bg-white border border-slate-300 rounded cursor-pointer hover:bg-slate-100">
                  <Camera className="w-3.5 h-3.5" />
                  Capture / Upload Photo
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    onChange={handlePhotoFile}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <button
              type="button"
              disabled={inspecting || !capturedPreview}
              onClick={handleRunVisualQa}
              className="w-full py-2.5 text-xs font-semibold bg-blue-700 hover:bg-blue-800 text-white rounded-md cursor-pointer disabled:opacity-50"
            >
              {inspecting ? 'Comparing Against Reference Standard...' : 'Run AI Visual Quality Inspection'}
            </button>
          </div>

          {/* Inspection History & Manager Final Decision */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h4 className="text-sm font-semibold text-slate-900">
              Visual QA Queue &amp; Manager Final Decisions ({data.visualInspections.length})
            </h4>
            {data.visualInspections.length === 0 ? (
              <p className="text-xs text-slate-500">
                No visual inspections logged yet. Capture a prepared Falooda glass to compare with its reference standard.
              </p>
            ) : (
              <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                {data.visualInspections.map((v) => (
                  <div key={v.id} className="border border-slate-200 rounded-md p-3.5 text-xs space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-slate-900">
                        <span className="font-mono">{v.sku}</span> · {v.productName}
                      </p>
                      <span
                        className={`font-mono font-bold ${
                          v.aiRecommendation === 'PASS'
                            ? 'text-emerald-700'
                            : v.aiRecommendation === 'RETAKE'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }`}
                      >
                        AI: {v.aiRecommendation}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-slate-600">
                      <p>
                        <strong className="text-slate-800">Glass:</strong> {v.glassAppearance}
                      </p>
                      <p>
                        <strong className="text-slate-800">Layering:</strong> {v.layering}
                      </p>
                      <p>
                        <strong className="text-slate-800">Colour:</strong> {v.flavourColour}
                      </p>
                      <p>
                        <strong className="text-slate-800">Ice Cream:</strong> {v.iceCreamPlacement}
                      </p>
                      <p className="sm:col-span-2">
                        <strong className="text-slate-800">Garnishing:</strong> {v.garnishing}
                      </p>
                    </div>

                    {v.visibleDefects.length > 0 && (
                      <p className="text-[11px] text-red-700">
                        <strong>Visible Defects:</strong> {v.visibleDefects.join(' · ')}
                      </p>
                    )}

                    <p className="text-[11px] text-slate-700">{v.summary}</p>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">
                        Staff: {v.staffName} · {new Date(v.capturedAt).toLocaleTimeString()}
                      </span>
                      {v.managerDecision === 'pending' ? (
                        data.permissions.canVerifySopAndQa ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleManagerQaDecision(v.id, 'approved')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-700 text-white rounded text-[11px] font-medium cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Manager Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => handleManagerQaDecision(v.id, 'rejected')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-600 text-white rounded text-[11px] font-medium cursor-pointer"
                            >
                              <XCircle className="w-3 h-3" /> Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-amber-700 font-medium">
                            Awaiting Manager Decision
                          </span>
                        )
                      ) : (
                        <span
                          className={`text-[11px] font-semibold uppercase ${
                            v.managerDecision === 'approved' ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          Manager {v.managerDecision} ({v.managerName})
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* AI Business Analysis Panel (Admin / Manager only) */}
        {data.permissions.canViewRevenueAndReports && (
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-blue-700" />
                  AI Falooda Business Intelligence &amp; Operations Forecast
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Analyzes real Falooda sales, batch yields, expiry risks, wastage, food cost increases, low-margin SKUs, seasonal demand, and combos.
                </p>
              </div>
              <button
                type="button"
                disabled={bizLoading}
                onClick={handleRunBusinessAnalysis}
                className="px-4 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer disabled:opacity-50 shrink-0"
              >
                {bizLoading ? 'Analyzing Real POS Data...' : 'Run AI Business Analysis'}
              </button>
            </div>

            {bizAnalysis && (
              <div className="space-y-4 pt-2 border-t border-slate-200">
                <div className="bg-amber-50 border border-amber-200 rounded-md p-3 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">
                      AI PREDICTION &amp; DECISION SUPPORT ({bizAnalysis.modelUsed} ·{' '}
                      {new Date(bizAnalysis.generatedAt).toLocaleString()})
                    </p>
                    <p className="mt-0.5">{bizAnalysis.disclaimer}</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="border border-slate-200 rounded-md p-3.5 space-y-1.5">
                    <p className="font-semibold text-slate-900">Executive Summary</p>
                    <p className="text-slate-700 leading-relaxed">{bizAnalysis.executiveSummary}</p>
                  </div>
                  <div className="border border-slate-200 rounded-md p-3.5 space-y-1.5">
                    <p className="font-semibold text-slate-900">Daily Sales Forecast (AI Prediction)</p>
                    <p className="text-slate-700 leading-relaxed">{bizAnalysis.dailySalesForecast}</p>
                  </div>
                  <div className="border border-slate-200 rounded-md p-3.5 space-y-1.5">
                    <p className="font-semibold text-slate-900">Batch Production Plan</p>
                    <ul className="list-disc list-inside text-slate-700 space-y-1">
                      {bizAnalysis.batchProductionPlan.map((x, i) => (
                        <li key={i}>{x}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="border border-slate-200 rounded-md p-3.5 space-y-1.5">
                    <p className="font-semibold text-slate-900">Purchase Planning &amp; Expiry Risks</p>
                    <ul className="list-disc list-inside text-slate-700 space-y-1">
                      {bizAnalysis.purchasePlanningAlerts.map((x, i) => (
                        <li key={`p-${i}`}>{x}</li>
                      ))}
                      {bizAnalysis.expiryRiskAlerts.map((x, i) => (
                        <li key={`e-${i}`} className="text-red-700">
                          {x}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="border border-slate-200 rounded-md p-3.5 space-y-1.5">
                    <p className="font-semibold text-slate-900">Wastage &amp; Food Cost / Margin Alerts</p>
                    <p className="text-slate-700">{bizAnalysis.wastageAnalysis}</p>
                    <ul className="list-disc list-inside text-slate-700 space-y-1 pt-1">
                      {bizAnalysis.foodCostAndMarginAlerts.map((x, i) => (
                        <li key={i}>{x}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="border border-slate-200 rounded-md p-3.5 space-y-1.5">
                    <p className="font-semibold text-slate-900">Best-Selling Flavours &amp; Seasonal Outlook</p>
                    <ul className="list-disc list-inside text-slate-700 space-y-1">
                      {bizAnalysis.bestSellingFlavours.map((x, i) => (
                        <li key={i}>{x}</li>
                      ))}
                    </ul>
                    <p className="text-slate-700 pt-1">{bizAnalysis.seasonalDemandOutlook}</p>
                  </div>
                </div>

                {bizAnalysis.promotionalCombos.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-900">
                      Recommended Promotional Combos (AI Suggestion)
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                      {bizAnalysis.promotionalCombos.map((c, idx) => (
                        <div key={idx} className="border border-slate-200 rounded-md p-3 bg-slate-50">
                          <p className="font-semibold text-slate-900">{c.title}</p>
                          <p className="text-slate-700 mt-1">{c.detail}</p>
                          <p className="text-[11px] text-slate-500 mt-1.5">Target: {c.targetSegment}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // REPORTS MODE (Admin / Manager only)
  const report = data.report;
  if (!report) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6 text-xs text-slate-600">
        Financial &amp; operational performance reports are restricted to Admin and Manager roles.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-700" />
            Falooda Performance Dashboard, Consumption Variance &amp; Exports
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Real-time POS sales, FIFO recipe cost, gross profit, wastage, SOP compliance, prep time, and multi-outlet analytics.
          </p>
        </div>
        <button
          type="button"
          disabled={exportingCsv}
          onClick={handleDownloadCsv}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          {exportingCsv ? 'Exporting...' : 'Export CSV / Excel'}
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {[
          {
            label: 'Gross Revenue',
            value: `₹${Number(report.summary.totalGrossRevenue || 0).toLocaleString('en-IN')}`,
            sub: `${report.summary.ordersCount} orders · ${report.summary.totalUnitsSold} units`,
          },
          {
            label: 'Recipe Cost (FIFO)',
            value:
              report.summary.totalRecipeCost !== null
                ? `₹${Number(report.summary.totalRecipeCost).toLocaleString('en-IN')}`
                : 'Pending rates',
            sub:
              report.summary.overallFoodCostPct !== null
                ? `Food Cost ${report.summary.overallFoodCostPct}%`
                : 'Enter supplier rates',
          },
          {
            label: 'Gross Profit',
            value:
              report.summary.totalGrossProfit !== null
                ? `₹${Number(report.summary.totalGrossProfit).toLocaleString('en-IN')}`
                : '—',
            sub: `Net Excl. Tax ₹${Number(report.summary.totalNetRevenue || 0).toLocaleString('en-IN')}`,
          },
          {
            label: 'Wastage Cost',
            value: `₹${Number(report.summary.wastageCost || 0).toLocaleString('en-IN')}`,
            sub: `${report.summary.wastageEntriesCount} disposals logged`,
          },
          {
            label: 'SOP & Hygiene',
            value:
              report.summary.sopCompliancePct !== null
                ? `${report.summary.sopCompliancePct}%`
                : '—',
            sub: `Hygiene ${report.summary.hygieneCompliancePct ?? '—'}%`,
          },
          {
            label: 'Avg Prep Time',
            value:
              report.summary.avgPrepTimeSeconds !== null
                ? `${Math.floor(report.summary.avgPrepTimeSeconds / 60)}m ${
                    report.summary.avgPrepTimeSeconds % 60
                  }s`
                : '—',
            sub: `Expiring <24h: ${report.summary.expiringSoonCount}`,
          },
        ].map((k) => (
          <div key={k.label} className="bg-white border border-slate-200 rounded-lg p-3.5">
            <p className="text-[11px] font-medium text-slate-500">{k.label}</p>
            <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">{k.value}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">{k.sub}</p>
          </div>
        ))}
      </div>

      {/* SKU Sales & Profitability Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200">
          <h4 className="text-sm font-semibold text-slate-900">SKU-Wise Sales, Costing &amp; Margin</h4>
        </div>
        <ResponsiveTableContainer>
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left px-4 py-2 font-medium">SKU &amp; Flavour</th>
                <th className="text-right px-4 py-2 font-medium">Qty Sold</th>
                <th className="text-right px-4 py-2 font-medium">Gross Rev</th>
                <th className="text-right px-4 py-2 font-medium">Recipe Cost</th>
                <th className="text-right px-4 py-2 font-medium">Gross Profit</th>
                <th className="text-right px-4 py-2 font-medium">Food Cost %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.skuPerformance.map((r: any) => (
                <tr key={r.sku}>
                  <td className="px-4 py-2 font-medium text-slate-900">
                    <span className="font-mono text-slate-500 mr-1.5">{r.sku}</span>
                    {r.name}{' '}
                    <span className="text-slate-500 font-normal">({r.tamilName})</span>
                  </td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums">{r.qtySold}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums">₹{r.grossRevenue}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums">
                    {r.hasAllCosts ? `₹${r.recipeCost}` : 'Pending'}
                  </td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                    {r.grossProfit !== null ? `₹${r.grossProfit}` : '—'}
                  </td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums">
                    {r.foodCostPct !== null ? `${r.foodCostPct}%` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ResponsiveTableContainer>
      </div>

      {/* Actual vs Expected Consumption + Outlet-wise Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200">
            <h4 className="text-sm font-semibold text-slate-900">
              Actual vs Expected Ingredient Consumption
            </h4>
          </div>
          {report.actualVsExpectedConsumption.length === 0 ? (
            <p className="p-5 text-xs text-slate-500">No consumption movements recorded yet.</p>
          ) : (
            <ResponsiveTableContainer scrollClassName="max-h-64 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2 font-medium">Ingredient</th>
                    <th className="text-right px-4 py-2 font-medium">Expected (Sales)</th>
                    <th className="text-right px-4 py-2 font-medium">Actual Used</th>
                    <th className="text-right px-4 py-2 font-medium">Variance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.actualVsExpectedConsumption.map((row: any) => (
                    <tr key={row.ingredientCode}>
                      <td className="px-4 py-2 font-medium text-slate-800">{row.name}</td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums">
                        {row.expectedSoldQty} {row.unit}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums">
                        {row.actualDeductedQty} {row.unit}
                      </td>
                      <td
                        className={`px-4 py-2 text-right font-mono tabular-nums font-semibold ${
                          row.varianceQty > 0 ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {row.varianceQty > 0 ? `+${row.varianceQty}` : row.varianceQty} {row.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200">
            <h4 className="text-sm font-semibold text-slate-900">Outlet-Wise Performance</h4>
          </div>
          <ResponsiveTableContainer>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2 font-medium">Outlet</th>
                  <th className="text-right px-4 py-2 font-medium">Orders</th>
                  <th className="text-right px-4 py-2 font-medium">Units Sold</th>
                  <th className="text-right px-4 py-2 font-medium">Gross Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.outletPerformance.map((o: any) => (
                  <tr key={o.outletId}>
                    <td className="px-4 py-2 font-medium text-slate-900">
                      {o.outletName} <span className="text-slate-500">({o.city})</span>
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">{o.ordersCount}</td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">{o.unitsSold}</td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums font-semibold">
                      ₹{o.grossRevenue}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTableContainer>
        </div>
      </div>
    </div>
  );
}
