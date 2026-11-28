import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Beaker,
  CheckSquare,
  ClipboardCheck,
  PackagePlus,
  Scale,
  Trash2,
} from 'lucide-react';
import type { FaloodaBootstrapPayload } from './faloodaTypes';
import { ResponsiveTableContainer } from '../../ResponsiveTableContainer';

interface Props {
  data: FaloodaBootstrapPayload;
  mode: 'production' | 'inventory' | 'hygiene';
  onApiPost: <T = any>(path: string, body: unknown) => Promise<T>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function FaloodaProductionAndInventoryView({
  data,
  mode,
  onApiPost,
  onRefresh,
  onNotify,
}: Props) {
  const [busy, setBusy] = useState(false);

  // Semi-finished Production Batch state
  const semiFinishedItems = useMemo(
    () => data.ingredients.filter((i) => i.kind === 'semi_finished'),
    [data.ingredients]
  );
  const [sfCode, setSfCode] = useState<string>(semiFinishedItems[0]?.code || 'SF-SEV');
  const [plannedServings, setPlannedServings] = useState<number>(25);
  const [actualOutputQty, setActualOutputQty] = useState<string>('');
  const [storageTempC, setStorageTempC] = useState<string>('4');
  const [batchStaff, setBatchStaff] = useState<string>('');
  const [batchNotes, setBatchNotes] = useState<string>('');
  const [customRawInputs, setCustomRawInputs] = useState<Record<string, string>>({});

  const selectedSf = semiFinishedItems.find((s) => s.code === sfCode) || semiFinishedItems[0];

  const calculatedRawInputs = useMemo(() => {
    if (!selectedSf?.rawInputIngredients) return [];
    return selectedSf.rawInputIngredients.map((r) => {
      const ing = data.ingredients.find((i) => i.code === r.ingredientCode);
      const suggested = Math.round(r.suggestedRawQtyPerServing * Math.max(1, plannedServings) * 100) / 100;
      const enteredVal = customRawInputs[`${selectedSf.code}:${r.ingredientCode}`];
      const qtyUsed = enteredVal !== undefined && enteredVal !== '' ? Number(enteredVal) : suggested;
      return {
        ingredientCode: r.ingredientCode,
        name: ing?.name || r.ingredientCode,
        unit: r.unit,
        suggested,
        qtyUsed,
        available: ing?.availableQty ?? 0,
      };
    });
  }, [selectedSf, plannedServings, customRawInputs, data.ingredients]);

  const totalRawInputPreview = calculatedRawInputs.reduce((s, r) => s + (Number(r.qtyUsed) || 0), 0);
  const previewActualOut = Number(actualOutputQty) || 0;
  const previewYieldPct =
    totalRawInputPreview > 0 && previewActualOut > 0
      ? Math.round((previewActualOut / totalRawInputPreview) * 10000) / 100
      : null;

  // Inventory Receive / Wastage / Reconcile / Substitution forms
  const [recvCode, setRecvCode] = useState<string>(
    data.ingredients.find((i) => i.kind === 'raw')?.code || 'RAW-MILK'
  );
  const [recvQty, setRecvQty] = useState<string>('10');
  const [recvUnit, setRecvUnit] = useState<'g' | 'kg' | 'ml' | 'l' | 'pcs'>('l');
  const [recvCost, setRecvCost] = useState<string>('');
  const [recvSupplier, setRecvSupplier] = useState<string>('');
  const [recvExpires, setRecvExpires] = useState<string>(() => {
    const d = new Date(Date.now() + 72 * 3600_000);
    return d.toISOString().slice(0, 16);
  });

  const [wasteCode, setWasteCode] = useState<string>('SF-SEV');
  const [wasteQty, setWasteQty] = useState<string>('100');
  const [wasteUnit, setWasteUnit] = useState<'g' | 'ml' | 'pcs'>('g');
  const [wasteReason, setWasteReason] = useState<string>('End-of-day same-day disposal');

  const [reconCode, setReconCode] = useState<string>('RAW-MILK');
  const [reconQty, setReconQty] = useState<string>('');
  const [reconNote, setReconNote] = useState<string>('');

  const [subSku, setSubSku] = useState<string>('FAL-001');
  const [subOrig, setSubOrig] = useState<string>('RAW-CHERRY');
  const [subRepl, setSubRepl] = useState<string>('RAW-TUTTI-FRUTTI');
  const [subRatio, setSubRatio] = useState<string>('1');
  const [subReason, setSubReason] = useState<string>('');

  // Hygiene checklist state
  const [hygieneShift, setHygieneShift] = useState<'opening' | 'closing'>('opening');
  const [hygieneStaff, setHygieneStaff] = useState<string>('');
  const [hygieneChecks, setHygieneChecks] = useState<
    Record<string, { checked: boolean; temp: string; note: string }>
  >({});

  const visibleHygieneItems = useMemo(
    () =>
      data.hygieneChecklistItems.filter(
        (item) => item.shift === 'both' || item.shift === hygieneShift
      ),
    [data.hygieneChecklistItems, hygieneShift]
  );

  const handleRecordBatch = async () => {
    if (!selectedSf) return;
    if (!previewActualOut || previewActualOut <= 0) {
      onNotify('Enter the actual measured batch output quantity (never assumed).', 'err');
      return;
    }
    setBusy(true);
    try {
      const batch = await onApiPost('/production/batches', {
        outletId: data.activeOutletId,
        semiFinishedCode: selectedSf.code,
        plannedServings: Math.max(1, plannedServings),
        rawInputs: calculatedRawInputs.map((r) => ({
          ingredientCode: r.ingredientCode,
          qtyUsed: Number(r.qtyUsed),
          unit: r.unit,
        })),
        actualOutputQty: previewActualOut,
        outputUnit: selectedSf.baseUnit,
        staffName: batchStaff.trim() || 'Kitchen Staff',
        storageTempC: Number(storageTempC || 4),
        notes: batchNotes.trim(),
      });
      setActualOutputQty('');
      setBatchNotes('');
      onNotify(
        `Batch ${batch.batchId} recorded: ${batch.actualOutputQty} ${batch.outputUnit} (Measured Yield ${batch.measuredYieldPct}%). Raw deducted, SF credited.`
      );
      await onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Batch production failed.', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleReceiveStock = async () => {
    setBusy(true);
    try {
      const lot = await onApiPost('/inventory/receive', {
        outletId: data.activeOutletId,
        ingredientCode: recvCode,
        quantity: Number(recvQty),
        unit: recvUnit,
        unitCostForEnteredUnit: recvCost.trim() === '' ? null : Number(recvCost),
        supplierName: recvSupplier.trim() || undefined,
        expiresAt: recvExpires ? new Date(recvExpires).toISOString() : '',
      });
      setRecvCost('');
      onNotify(`Received lot ${lot.lotId} (${lot.initialQty} ${data.ingredients.find((i) => i.code === recvCode)?.baseUnit || ''}).`);
      await onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Failed to receive stock.', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordWastage = async () => {
    setBusy(true);
    try {
      await onApiPost('/inventory/wastage', {
        outletId: data.activeOutletId,
        ingredientCode: wasteCode,
        quantity: Number(wasteQty),
        unit: wasteUnit,
        reason: wasteReason.trim() || 'Same-day disposal',
      });
      onNotify('Wastage recorded in immutable inventory ledger.');
      await onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Failed to record wastage.', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleReconcile = async () => {
    if (reconQty.trim() === '') {
      onNotify('Enter counted physical quantity.', 'err');
      return;
    }
    const ing = data.ingredients.find((i) => i.code === reconCode);
    setBusy(true);
    try {
      const res = await onApiPost('/inventory/reconcile', {
        outletId: data.activeOutletId,
        ingredientCode: reconCode,
        physicalCountQty: Number(reconQty),
        unit: ing?.baseUnit || 'g',
        note: reconNote.trim(),
      });
      setReconQty('');
      setReconNote('');
      onNotify(`Stock reconciled: previous ${res.previousQty}, physical ${res.physicalQty}, variance ${res.varianceQty}.`);
      await onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Reconciliation failed.', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestSubstitution = async () => {
    if (!subReason.trim()) {
      onNotify('Provide a reason for ingredient substitution.', 'err');
      return;
    }
    setBusy(true);
    try {
      await onApiPost('/substitutions', {
        outletId: data.activeOutletId,
        sku: subSku,
        originalIngredientCode: subOrig,
        substituteIngredientCode: subRepl,
        ratio: Number(subRatio || 1),
        reason: subReason.trim(),
      });
      setSubReason('');
      onNotify('Substitution request submitted for Manager/Admin approval.');
      await onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Failed to request substitution.', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleDecideSubstitution = async (id: string, decision: 'approved' | 'rejected') => {
    setBusy(true);
    try {
      await onApiPost(`/substitutions/${id}/decide`, { decision });
      onNotify(`Substitution ${decision}.`);
      await onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Decision failed.', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitHygiene = async () => {
    if (!hygieneStaff.trim()) {
      onNotify('Enter staff name before submitting checklist.', 'err');
      return;
    }
    setBusy(true);
    try {
      const entries = visibleHygieneItems.map((item) => {
        const st = hygieneChecks[item.code] || { checked: false, temp: '', note: '' };
        return {
          code: item.code,
          checked: st.checked,
          tempReadingC: st.temp.trim() !== '' ? Number(st.temp) : null,
          note: st.note,
        };
      });
      const log = await onApiPost('/hygiene/submit', {
        outletId: data.activeOutletId,
        shift: hygieneShift,
        staffName: hygieneStaff.trim(),
        entries,
      });
      onNotify(
        log.allCompliant
          ? `${hygieneShift.toUpperCase()} hygiene checklist submitted — 100% compliant.`
          : `${hygieneShift.toUpperCase()} hygiene checklist submitted with non-compliant warnings.`,
        log.allCompliant ? 'ok' : 'err'
      );
      await onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Failed to submit hygiene checklist.', 'err');
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'production') {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Batch Production Calculator & Logger */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Beaker className="w-4 h-4 text-blue-700" />
                Semi-Finished Production &amp; Measured Yield Calculator
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Deducts raw ingredients via FEFO/FIFO and credits semi-finished batch stock. POS sales deduct semi-finished stock only (zero double deduction). Yield % is always computed from actual measured output.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Semi-Finished Item
                </label>
                <select
                  value={sfCode}
                  onChange={(e) => setSfCode(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white"
                >
                  {semiFinishedItems.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} · {s.name} ({s.tamilName})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Planned Servings Count
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={plannedServings}
                  onChange={(e) => setPlannedServings(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                />
              </div>
            </div>

            {/* Raw Inputs Table */}
            <ResponsiveTableContainer className="border border-slate-200 rounded-md">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Raw Input</th>
                    <th className="text-right px-3 py-2 font-medium">Available</th>
                    <th className="text-right px-3 py-2 font-medium">Actual Used</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {calculatedRawInputs.map((r) => (
                    <tr key={r.ingredientCode}>
                      <td className="px-3 py-2 text-slate-800 font-medium">{r.name}</td>
                      <td
                        className={`px-3 py-2 text-right font-mono tabular-nums ${
                          r.available < r.qtyUsed ? 'text-red-700 font-semibold' : 'text-slate-600'
                        }`}
                      >
                        {r.available} {r.unit}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <input
                          type="number"
                          step="0.01"
                          value={
                            customRawInputs[`${selectedSf?.code}:${r.ingredientCode}`] ??
                            String(r.suggested)
                          }
                          onChange={(e) =>
                            setCustomRawInputs((prev) => ({
                              ...prev,
                              [`${selectedSf?.code}:${r.ingredientCode}`]: e.target.value,
                            }))
                          }
                          className="w-24 px-2 py-1 text-right font-mono text-xs border border-slate-200 rounded"
                        />{' '}
                        <span className="text-slate-500">{r.unit}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTableContainer>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Actual Measured Output ({selectedSf?.baseUnit || 'g'})
                </label>
                <input
                  type="number"
                  step="0.1"
                  placeholder="Weighed output"
                  value={actualOutputQty}
                  onChange={(e) => setActualOutputQty(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Storage Temp (°C)
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={storageTempC}
                  onChange={(e) => setStorageTempC(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Prepared By
                </label>
                <input
                  type="text"
                  placeholder="Staff Name"
                  value={batchStaff}
                  onChange={(e) => setBatchStaff(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                />
              </div>
            </div>

            <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-md px-3 py-2 text-xs">
              <span className="text-slate-600">
                Measured Yield Preview:{' '}
                <strong className="font-mono text-slate-900">
                  {previewYieldPct !== null ? `${previewYieldPct}%` : 'Enter actual output'}
                </strong>
              </span>
              <span className="text-slate-500">
                Rule: {selectedSf?.storageTempRule} · Default {data.config.sameDayExpiryHours}h same-day disposal
              </span>
            </div>

            <input
              type="text"
              placeholder="Batch notes (e.g., Sabja soaked 18 min in RO water)"
              value={batchNotes}
              onChange={(e) => setBatchNotes(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
            />

            <button
              type="button"
              disabled={busy}
              onClick={handleRecordBatch}
              className="w-full px-4 py-2.5 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer disabled:opacity-50"
            >
              Record Production Batch (Deduct Raw → Credit Semi-Finished)
            </button>
          </div>

          {/* Recorded Production Batches */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Recent Semi-Finished Batches ({data.productionBatches.length})
            </h3>
            {data.productionBatches.length === 0 ? (
              <p className="text-xs text-slate-500">
                No production batches recorded yet. Receive raw stock in Inventory first, then record your first batch.
              </p>
            ) : (
              <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                {data.productionBatches.map((b) => {
                  const isExpired = Date.parse(b.expiresAt) <= Date.now();
                  return (
                    <div
                      key={b.batchId}
                      className={`border rounded-md p-3.5 text-xs space-y-1.5 ${
                        isExpired ? 'border-red-200 bg-red-50/40' : 'border-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-slate-900">
                          <span className="font-mono">{b.batchId}</span> · {b.semiFinishedName}
                        </p>
                        <span
                          className={`font-mono text-[11px] font-semibold ${
                            isExpired ? 'text-red-700' : 'text-emerald-700'
                          }`}
                        >
                          Yield {b.measuredYieldPct}% {isExpired ? '· EXPIRED' : ''}
                        </span>
                      </div>
                      <p className="text-slate-600">
                        Output:{' '}
                        <strong className="font-mono text-slate-900">
                          {b.actualOutputQty} {b.outputUnit}
                        </strong>{' '}
                        (Loss: <span className="font-mono">{b.productionLossQty}</span>) · Temp:{' '}
                        <span className="font-mono">{b.storageTempC}°C</span> · Staff: {b.staffName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Prepared: {new Date(b.preparedAt).toLocaleString()} · Expires:{' '}
                        {new Date(b.expiresAt).toLocaleString()}
                        {data.permissions.canViewCostingAndProfit && b.totalBatchCost !== null
                          ? ` · Batch Cost ₹${b.totalBatchCost} (₹${b.unitCostPerBaseUnit}/${b.outputUnit})`
                          : ''}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'hygiene') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-emerald-700" />
                Mandatory Food Safety &amp; Hygiene Checklist (11 Controls)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Milk 0–5°C · Ice cream ≤ −18°C · Sabja 15–20 min soaking · Same-day disposal default.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setHygieneShift('opening')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  hygieneShift === 'opening'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                Opening Shift
              </button>
              <button
                type="button"
                onClick={() => setHygieneShift('closing')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  hygieneShift === 'closing'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                Closing Shift
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {visibleHygieneItems.map((item) => {
              const cur = hygieneChecks[item.code] || { checked: false, temp: '', note: '' };
              const tempNum = cur.temp.trim() !== '' ? Number(cur.temp) : null;
              const tempOutOfRange =
                item.requiresTempReading &&
                tempNum !== null &&
                ((typeof item.minTempC === 'number' && tempNum < item.minTempC) ||
                  (typeof item.maxTempC === 'number' && tempNum > item.maxTempC));

              return (
                <div
                  key={item.code}
                  className={`border rounded-md p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    tempOutOfRange ? 'border-red-300 bg-red-50/50' : 'border-slate-200'
                  }`}
                >
                  <label className="flex items-start gap-2.5 cursor-pointer flex-1">
                    <input
                      type="checkbox"
                      checked={cur.checked}
                      onChange={(e) =>
                        setHygieneChecks((prev) => ({
                          ...prev,
                          [item.code]: { ...cur, checked: e.target.checked },
                        }))
                      }
                      className="mt-0.5 rounded border-slate-300"
                    />
                    <div>
                      <p className="font-medium text-slate-900">{item.titleEn}</p>
                      <p className="text-slate-600">{item.titleTa}</p>
                      <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                        Spec: {item.targetSpec}
                      </p>
                    </div>
                  </label>

                  {item.requiresTempReading && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="number"
                        step="0.1"
                        placeholder="°C"
                        value={cur.temp}
                        onChange={(e) =>
                          setHygieneChecks((prev) => ({
                            ...prev,
                            [item.code]: { ...cur, temp: e.target.value },
                          }))
                        }
                        className="w-20 px-2 py-1 text-right font-mono text-xs border border-slate-200 rounded bg-white"
                      />
                      <span className="text-slate-500">°C</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <input
              type="text"
              placeholder="Staff Name completing checklist"
              value={hygieneStaff}
              onChange={(e) => setHygieneStaff(e.target.value)}
              className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-md"
            />
            <button
              type="button"
              disabled={busy}
              onClick={handleSubmitHygiene}
              className="px-4 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-md cursor-pointer disabled:opacity-50"
            >
              Submit {hygieneShift === 'opening' ? 'Opening' : 'Closing'} Checklist
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h4 className="text-sm font-semibold text-slate-900">
            Recent Hygiene Audit Logs ({data.hygieneLogs.length})
          </h4>
          {data.hygieneLogs.length === 0 ? (
            <p className="text-xs text-slate-500">No opening or closing checklists submitted yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {data.hygieneLogs.map((log) => (
                <div key={log.id} className="py-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-slate-900 uppercase">
                      {log.shift} · {log.dateKey}
                    </p>
                    <span
                      className={`font-semibold ${
                        log.allCompliant ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {log.allCompliant ? 'COMPLIANT' : 'ACTION NEEDED'}
                    </span>
                  </div>
                  <p className="text-slate-600">
                    Staff: {log.staffName} · {new Date(log.submittedAt).toLocaleTimeString()}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {log.entries.filter((e) => e.compliant).length} / {log.entries.length} checks passed
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // INVENTORY MODE (Receive FIFO/FEFO lots, Wastage, Reconciliation, Substitutions, Stock Ledger)
  const nowMs = Date.now();
  const expiredLots = data.stockLots.filter((l) => Date.parse(l.expiresAt) <= nowMs);
  const activeLots = data.stockLots.filter((l) => Date.parse(l.expiresAt) > nowMs);

  return (
    <div className="space-y-6">
      {expiredLots.length > 0 && (
        <div className="bg-red-50 border border-red-300 rounded-lg p-4 flex items-start gap-3 text-xs text-red-900">
          <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">
              {expiredLots.length} Expired Batch(es) Automatically Blocked from POS Sales &amp; Production
            </p>
            <p className="mt-0.5 text-red-800">
              Dispose expired lots via the Wastage form below to maintain immutable audit compliance.
            </p>
          </div>
        </div>
      )}

      {/* Action Forms Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Receive Purchase Stock */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <PackagePlus className="w-4 h-4 text-blue-700" />
            Receive Stock Lot (FIFO / FEFO)
          </h4>
          <select
            value={recvCode}
            onChange={(e) => {
              const code = e.target.value;
              setRecvCode(code);
              const found = data.ingredients.find((i) => i.code === code);
              if (found) setRecvUnit(found.baseUnit);
            }}
            className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-md bg-white"
          >
            {data.ingredients.map((i) => (
              <option key={i.code} value={i.code}>
                {i.code} · {i.name} ({i.availableQty} {i.baseUnit})
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              step="0.01"
              placeholder="Quantity"
              value={recvQty}
              onChange={(e) => setRecvQty(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
            />
            <select
              value={recvUnit}
              onChange={(e) => setRecvUnit(e.target.value as any)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="g">g</option>
              <option value="kg">kg (×1000 g)</option>
              <option value="ml">ml</option>
              <option value="l">l (×1000 ml)</option>
              <option value="pcs">pcs</option>
            </select>
          </div>
          {data.permissions.canViewCostingAndProfit && (
            <input
              type="number"
              step="0.01"
              placeholder={`Purchase Rate ₹ per 1 ${recvUnit} (optional)`}
              value={recvCost}
              onChange={(e) => setRecvCost(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
            />
          )}
          <input
            type="text"
            placeholder="Supplier Name"
            value={recvSupplier}
            onChange={(e) => setRecvSupplier(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
          />
          <div>
            <label className="block text-[10px] text-slate-500 mb-0.5">Batch Expiry Date &amp; Time</label>
            <input
              type="datetime-local"
              value={recvExpires}
              onChange={(e) => setRecvExpires(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
            />
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleReceiveStock}
            className="w-full py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer disabled:opacity-50"
          >
            Receive Stock Lot
          </button>
        </div>

        {/* Record Wastage */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <Trash2 className="w-4 h-4 text-red-700" />
            Record Wastage / Same-Day Disposal
          </h4>
          <select
            value={wasteCode}
            onChange={(e) => {
              setWasteCode(e.target.value);
              const found = data.ingredients.find((i) => i.code === e.target.value);
              if (found) setWasteUnit(found.baseUnit);
            }}
            className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-md bg-white"
          >
            {data.ingredients.map((i) => (
              <option key={i.code} value={i.code}>
                {i.code} · {i.name}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              step="0.01"
              value={wasteQty}
              onChange={(e) => setWasteQty(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
            />
            <select
              value={wasteUnit}
              onChange={(e) => setWasteUnit(e.target.value as any)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="g">g</option>
              <option value="ml">ml</option>
              <option value="pcs">pcs</option>
            </select>
          </div>
          <input
            type="text"
            placeholder="Reason (e.g., Same-day disposal, Spillage)"
            value={wasteReason}
            onChange={(e) => setWasteReason(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
          />
          <button
            type="button"
            disabled={busy}
            onClick={handleRecordWastage}
            className="w-full py-2 text-xs font-semibold bg-red-700 hover:bg-red-800 text-white rounded-md cursor-pointer disabled:opacity-50"
          >
            Log Wastage Disposal
          </button>

          {data.permissions.canVerifySopAndQa && (
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <p className="text-[11px] font-semibold text-slate-700 flex items-center gap-1">
                <Scale className="w-3.5 h-3.5" /> Physical Stock Reconciliation
              </p>
              <div className="flex gap-2">
                <select
                  value={reconCode}
                  onChange={(e) => setReconCode(e.target.value)}
                  className="flex-1 px-2 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                >
                  {data.ingredients.map((i) => (
                    <option key={i.code} value={i.code}>
                      {i.code} ({i.availableQty} {i.baseUnit})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.1"
                  placeholder="Count"
                  value={reconQty}
                  onChange={(e) => setReconQty(e.target.value)}
                  className="w-20 px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleReconcile}
                className="w-full py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-900 rounded-md cursor-pointer"
              >
                Reconcile Count
              </button>
            </div>
          )}
        </div>

        {/* Ingredient Substitutions with Manager Approval */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <ArrowRightLeft className="w-4 h-4 text-amber-700" />
            Ingredient Substitutions (Approval Required)
          </h4>
          <select
            value={subSku}
            onChange={(e) => setSubSku(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
          >
            {data.products.map((p) => (
              <option key={p.sku} value={p.sku}>
                {p.sku} · {p.name}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={subOrig}
              onChange={(e) => setSubOrig(e.target.value)}
              className="px-2 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              {data.ingredients.map((i) => (
                <option key={i.code} value={i.code}>
                  From: {i.code}
                </option>
              ))}
            </select>
            <select
              value={subRepl}
              onChange={(e) => setSubRepl(e.target.value)}
              className="px-2 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              {data.ingredients.map((i) => (
                <option key={i.code} value={i.code}>
                  To: {i.code}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <input
              type="number"
              step="0.1"
              value={subRatio}
              onChange={(e) => setSubRatio(e.target.value)}
              placeholder="Ratio"
              className="w-20 px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
            />
            <input
              type="text"
              placeholder="Reason for substitution"
              value={subReason}
              onChange={(e) => setSubReason(e.target.value)}
              className="flex-1 px-2 py-1.5 text-xs border border-slate-200 rounded-md"
            />
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleRequestSubstitution}
            className="w-full py-2 text-xs font-semibold bg-amber-700 hover:bg-amber-800 text-white rounded-md cursor-pointer disabled:opacity-50"
          >
            Request Substitution
          </button>

          {data.substitutions.length > 0 && (
            <div className="pt-2 border-t border-slate-100 space-y-2 max-h-36 overflow-y-auto">
              {data.substitutions.map((s) => (
                <div key={s.id} className="text-[11px] flex items-center justify-between gap-2">
                  <span className="truncate text-slate-700">
                    <strong>{s.sku}</strong>: {s.originalIngredientCode} → {s.substituteIngredientCode} ({s.status})
                  </span>
                  {s.status === 'pending' && data.permissions.canVerifySopAndQa && (
                    <div className="flex gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleDecideSubstitution(s.id, 'approved')}
                        className="px-1.5 py-0.5 bg-emerald-700 text-white rounded cursor-pointer"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDecideSubstitution(s.id, 'rejected')}
                        className="px-1.5 py-0.5 bg-red-600 text-white rounded cursor-pointer"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Stock Overview & FEFO Lots */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h4 className="text-sm font-semibold text-slate-900">
            Live Outlet Inventory &amp; Minimum Stock Alerts ({data.ingredients.length} Items)
          </h4>
          <span className="text-xs font-mono text-slate-500">
            Active FEFO Lots: {activeLots.length} · Expired Blocked: {expiredLots.length}
          </span>
        </div>
        <ResponsiveTableContainer>
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Code &amp; Ingredient</th>
                <th className="text-left px-4 py-2.5 font-medium">Type</th>
                <th className="text-right px-4 py-2.5 font-medium">Available (Non-Expired)</th>
                <th className="text-right px-4 py-2.5 font-medium">Min Stock</th>
                <th className="text-left px-4 py-2.5 font-medium">Storage Spec</th>
                <th className="text-right px-4 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.ingredients.map((ing) => {
                const isLow = ing.availableQty < ing.minStockQty;
                return (
                  <tr key={ing.code} className={isLow ? 'bg-amber-50/40' : ''}>
                    <td className="px-4 py-2.5">
                      <span className="font-mono font-semibold text-slate-900">{ing.code}</span>{' '}
                      <span className="text-slate-800">{ing.name}</span>
                      <span className="block text-[11px] text-slate-500">{ing.tamilName}</span>
                    </td>
                    <td className="px-4 py-2.5 uppercase text-[11px] text-slate-500">{ing.kind}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {ing.availableQty} {ing.baseUnit}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600">
                      {ing.minStockQty} {ing.baseUnit}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{ing.storageTempRule}</td>
                    <td className="px-4 py-2.5 text-right font-medium">
                      {ing.availableQty <= 0 ? (
                        <span className="text-red-700">Out of Stock</span>
                      ) : isLow ? (
                        <span className="text-amber-700">Reorder Needed</span>
                      ) : (
                        <span className="text-emerald-700 inline-flex items-center gap-1">
                          <CheckSquare className="w-3.5 h-3.5" /> Healthy
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ResponsiveTableContainer>
      </div>

      {/* Immutable Inventory Ledger */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200">
          <h4 className="text-sm font-semibold text-slate-900">
            Immutable Stock Movement Ledger (Latest {data.inventoryLedger.length})
          </h4>
        </div>
        <ResponsiveTableContainer scrollClassName="max-h-72 overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
              <tr>
                <th className="text-left px-4 py-2 font-medium">Time</th>
                <th className="text-left px-4 py-2 font-medium">Type</th>
                <th className="text-left px-4 py-2 font-medium">Ingredient</th>
                <th className="text-right px-4 py-2 font-medium">Qty Delta</th>
                <th className="text-left px-4 py-2 font-medium">Ref &amp; Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.inventoryLedger.slice(0, 40).map((e) => (
                <tr key={e.ledgerId}>
                  <td className="px-4 py-2 text-slate-500 whitespace-nowrap">
                    {new Date(e.timestamp).toLocaleString()}
                  </td>
                  <td className="px-4 py-2 font-mono text-[11px] uppercase text-slate-700">
                    {e.type}
                  </td>
                  <td className="px-4 py-2 font-mono text-slate-900">{e.ingredientCode}</td>
                  <td
                    className={`px-4 py-2 text-right font-mono tabular-nums font-semibold ${
                      e.qtyDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {e.qtyDelta >= 0 ? `+${e.qtyDelta}` : e.qtyDelta} {e.unit}
                  </td>
                  <td className="px-4 py-2 text-slate-600">
                    <span className="font-mono text-slate-800">{e.referenceId}</span> · {e.note}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ResponsiveTableContainer>
      </div>
    </div>
  );
}
