import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Image as ImageIcon,
  Pause,
  Play,
  Printer,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import type { FaloodaBootstrapPayload, FaloodaProduct } from './faloodaTypes';
import { ResponsiveTableContainer } from '../../ResponsiveTableContainer';

interface Props {
  data: FaloodaBootstrapPayload;
  restaurantName: string;
  onApiPost: <T = any>(path: string, body: unknown) => Promise<T>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function FaloodaSopAndPrintView({
  data,
  restaurantName,
  onApiPost,
  onRefresh,
  onNotify,
}: Props) {
  const [selectedSku, setSelectedSku] = useState<string>(data.products[0]?.sku || 'FAL-001');
  const [showPosterModal, setShowPosterModal] = useState(false);
  const [printMode, setPrintMode] = useState(false);

  // Live 3–5 min preparation timer
  const [timerRunning, setTimerRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Staff confirmation form
  const [staffName, setStaffName] = useState('');
  const [sopNotes, setSopNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const product: FaloodaProduct | undefined =
    data.products.find((p) => p.sku === selectedSku) || data.products[0];

  if (!product) return null;

  const ingName = (code: string) => {
    const found = data.ingredients.find((i) => i.code === code);
    return found ? `${found.name} (${found.tamilName})` : code;
  };

  const mins = Math.floor(elapsedSec / 60);
  const secs = elapsedSec % 60;
  const formattedTimer = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  const timerOverTarget = elapsedSec > product.prepTimeMinutesMax * 60;

  const handleStaffConfirm = async () => {
    if (!staffName.trim()) {
      onNotify('Enter staff name to confirm SOP adherence.', 'err');
      return;
    }
    setSubmitting(true);
    try {
      await onApiPost('/sop/signoff', {
        outletId: data.activeOutletId,
        sku: product.sku,
        staffName: staffName.trim(),
        prepSecondsMeasured: elapsedSec > 0 ? elapsedSec : null,
        notes: sopNotes.trim(),
      });
      setSopNotes('');
      setTimerRunning(false);
      onNotify(`SOP ${product.childSopCode} confirmed by ${staffName.trim()}.`);
      await onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Failed to save SOP confirmation.', 'err');
    } finally {
      setSubmitting(false);
    }
  };

  const handleManagerVerify = async (signoffId: string) => {
    setSubmitting(true);
    try {
      await onApiPost(`/sop/signoff/${signoffId}/verify`, {});
      onNotify('Manager SOP verification recorded.');
      await onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Verification failed.', 'err');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrintA4 = () => {
    setPrintMode(true);
    window.setTimeout(() => {
      window.print();
      window.setTimeout(() => setPrintMode(false), 300);
    }, 150);
  };

  return (
    <div className="space-y-6">
      {/* Top Bar: SKU Selector & Reference Poster / Print A4 */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 print:hidden">
        <div>
          <p className="text-xs font-mono text-slate-500">
            MASTER SOP: {data.masterSopCode} · CHILD SOP: {product.childSopCode}
          </p>
          <h3 className="text-base font-semibold text-slate-900 mt-0.5">
            Visual Kitchen SOP &amp; Bilingual A4 Recipe Cards (தமிழ் + English)
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={product.sku}
            onChange={(e) => {
              setSelectedSku(e.target.value);
              setTimerRunning(false);
              setElapsedSec(0);
            }}
            className="px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-md text-slate-900"
          >
            {data.products.map((p) => (
              <option key={p.sku} value={p.sku}>
                {p.sku} · {p.name} ({p.tamilName})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowPosterModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-md cursor-pointer"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            Original Reference Poster
          </button>

          <button
            type="button"
            onClick={handlePrintA4}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print A4 Recipe Card
          </button>
        </div>
      </div>

      {/* Printable Bilingual A4 Recipe Card */}
      <div
        className={`bg-white border border-slate-200 rounded-lg p-6 ${
          printMode ? 'print:border-none print:shadow-none print:p-0' : ''
        }`}
      >
        {/* Official Paanagam Branded Header */}
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="flex items-center gap-3.5">
            <img
              src={data.brandLogoPath}
              alt="Paanagam Café Official Logo"
              className="w-14 h-14 rounded-lg object-cover border border-slate-200 shrink-0"
            />
            <div>
              <p className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
                {restaurantName} · STANDARD OPERATING PROCEDURE · {product.childSopCode} (v{product.recipeVersion})
              </p>
              <h2 className="text-xl font-bold text-slate-900 mt-0.5">
                {product.name} — <span className="font-semibold text-slate-700">{product.tamilName}</span>
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                SKU: <span className="font-mono font-semibold">{product.sku}</span> · Serving Glass:{' '}
                <span className="font-medium">{product.servingSizeLabel}</span> · Standard Prep:{' '}
                <span className="font-medium">
                  {product.prepTimeMinutesMin}–{product.prepTimeMinutesMax} min
                </span>{' '}
                · Chilled Milk Standard:{' '}
                <span className="font-mono font-semibold">{product.milkMl} ml</span>
              </p>
            </div>
          </div>

          {/* Interactive Prep Timer (hidden on print) */}
          <div className="print:hidden bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 flex items-center gap-3 shrink-0">
            <Clock className={`w-4 h-4 ${timerOverTarget ? 'text-red-600' : 'text-slate-600'}`} />
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-500">
                Prep Timer (Target {product.prepTimeMinutesMin}–{product.prepTimeMinutesMax}m)
              </p>
              <p
                className={`font-mono text-lg font-bold tabular-nums leading-none mt-0.5 ${
                  timerOverTarget ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {formattedTimer}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setTimerRunning((r) => !r)}
                className="p-1.5 bg-slate-900 text-white rounded cursor-pointer"
                title={timerRunning ? 'Pause timer' : 'Start prep timer'}
              >
                {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTimerRunning(false);
                  setElapsedSec(0);
                }}
                className="p-1.5 bg-white border border-slate-200 text-slate-600 rounded cursor-pointer"
                title="Reset timer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Critical Compatibility / Food Safety Alerts (e.g. Pineapple never premix, Mango 100ml milk, Kesar Pista trial) */}
        {product.foodSafetyWarnings.length > 0 && (
          <div className="mt-4 bg-amber-50 border border-amber-300 rounded-md p-3.5 space-y-1">
            <p className="text-xs font-semibold text-amber-900 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
              Mandatory Food Safety &amp; Preparation Rules
            </p>
            {product.foodSafetyWarnings.map((w, idx) => (
              <p key={idx} className="text-xs text-amber-900 leading-relaxed">
                • {w}
              </p>
            ))}
          </div>
        )}

        {/* Main 3-Column Visual SOP Grid */}
        <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Reference Portrait Image */}
          <div className="lg:col-span-3 flex flex-col items-center">
            <div className="w-full max-w-[220px] aspect-[2/3] bg-white border border-slate-200 rounded-lg overflow-hidden flex items-center justify-center p-2">
              <img
                src={product.imagePath}
                alt={`${product.name} Reference Standard`}
                className="w-full h-full object-contain"
              />
            </div>
            <p className="text-[11px] font-mono text-slate-500 mt-2 text-center">
              Official Reference · {product.sku}.webp
            </p>
            <div className="w-full mt-3 pt-3 border-t border-slate-100 text-xs space-y-1.5">
              <p className="font-semibold text-slate-800">Allergens</p>
              <p className="text-slate-600">{product.allergens.join(', ')}</p>
              <p className="font-semibold text-slate-800 pt-1">Garnishing</p>
              <p className="text-slate-600">{product.garnishingEn}</p>
              <p className="text-slate-600">{product.garnishingTa}</p>
            </div>
          </div>

          {/* Exact Standardized Recipe BOM Table */}
          <div className="lg:col-span-4 space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Standardized Recipe BOM (1 Serving · {product.servingSizeLabel})
            </h4>
            <ResponsiveTableContainer className="border border-slate-200 rounded-md">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Ingredient</th>
                    <th className="text-right px-3 py-2 font-medium">Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {product.recipeLines.map((line, i) => (
                    <tr key={`${line.ingredientCode}-${i}`}>
                      <td className="px-3 py-2 text-slate-800">
                        <span className="font-medium">{ingName(line.ingredientCode)}</span>
                        {line.optional && (
                          <span className="block text-[10px] text-amber-700">
                            Optional — {line.optionalNote || 'deducted only if selected'}
                          </span>
                        )}
                        {line.trialWeightNote && (
                          <span className="block text-[10px] text-blue-700">
                            Trial Note: {line.trialWeightNote}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {line.quantity} {line.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTableContainer>

            <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-xs text-slate-700">
              <p className="font-semibold text-slate-900">Flavour Assembly Notes (English)</p>
              <ol className="list-decimal list-inside mt-1.5 space-y-1">
                {product.sopStepsEn.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
          </div>

          {/* Common 9-Step Tamil SOP */}
          <div className="lg:col-span-5 space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              பொதுவான தயாரிப்பு முறை · Common 9-Step Tamil SOP ({data.masterSopCode})
            </h4>
            <div className="bg-slate-50 border border-slate-200 rounded-md p-4 space-y-2">
              {data.commonTamilSopSteps.map((step, idx) => (
                <p key={idx} className="text-sm text-slate-900 leading-relaxed">
                  {step}
                </p>
              ))}
            </div>

            {/* Print Signature Footer */}
            <div className="hidden print:grid grid-cols-2 gap-4 pt-6 border-t border-slate-300 text-xs text-slate-700">
              <div>
                <p className="font-semibold">Kitchen Staff Confirmation:</p>
                <p className="mt-6 border-b border-slate-400" />
                <p className="text-[10px] mt-1">Name, Signature &amp; Date</p>
              </div>
              <div>
                <p className="font-semibold">Manager Verification:</p>
                <p className="mt-6 border-b border-slate-400" />
                <p className="text-[10px] mt-1">Manager Signature &amp; Date</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Digital Staff Confirmation & Manager Verification Workflow (hidden on print) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 print:hidden">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
            Staff SOP Confirmation ({product.childSopCode})
          </h4>
          <p className="text-xs text-slate-600">
            Kitchen staff confirm adherence to recipe weights, food safety temperatures, and visual reference match.
          </p>
          <div className="space-y-2.5">
            <input
              type="text"
              placeholder="Kitchen Staff Name (e.g., Karthik)"
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
            />
            <input
              type="text"
              placeholder="Notes (optional, e.g., Saffron trial weight verified)"
              value={sopNotes}
              onChange={(e) => setSopNotes(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
            />
            <button
              type="button"
              disabled={submitting}
              onClick={handleStaffConfirm}
              className="w-full px-4 py-2 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-md cursor-pointer disabled:opacity-50"
            >
              Confirm SOP Followed {elapsedSec > 0 ? `(Measured ${formattedTimer})` : ''}
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-700" />
            Recent SOP Sign-offs &amp; Manager Verification
          </h4>
          {data.sopSignoffs.length === 0 ? (
            <p className="text-xs text-slate-500">No SOP confirmations recorded yet for this outlet.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
              {data.sopSignoffs.slice(0, 15).map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900">
                      <span className="font-mono">{s.childSopCode}</span> · Staff: {s.staffName}
                      {s.prepSecondsMeasured ? ` · ${s.prepSecondsMeasured}s` : ''}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {new Date(s.staffConfirmedAt).toLocaleString()} {s.notes ? `· ${s.notes}` : ''}
                    </p>
                  </div>
                  {s.managerVerifiedAt ? (
                    <span className="text-[11px] font-medium text-emerald-700 whitespace-nowrap">
                      Verified by {s.managerName}
                    </span>
                  ) : data.permissions.canVerifySopAndQa ? (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleManagerVerify(s.id)}
                      className="px-2.5 py-1 text-[11px] font-medium bg-slate-900 text-white rounded cursor-pointer whitespace-nowrap"
                    >
                      Manager Verify
                    </button>
                  ) : (
                    <span className="text-[11px] text-amber-700 whitespace-nowrap">Pending Manager</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Original Reference Poster Modal */}
      {showPosterModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-lg border border-slate-200 max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-900">
                Original Paanagam Falooda Reference Poster (SOP Library Archive)
              </p>
              <button
                type="button"
                onClick={() => setShowPosterModal(false)}
                className="px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="p-4 overflow-y-auto flex justify-center bg-slate-50">
              <img
                src={data.referencePosterPath}
                alt="Original Falooda Reference Poster"
                className="max-w-full h-auto rounded border border-slate-200"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
