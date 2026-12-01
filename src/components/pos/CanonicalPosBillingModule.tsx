import { useEffect, useState } from 'react';
import { Bluetooth, Printer, Unplug, Usb } from 'lucide-react';
import { useCanonicalPos } from './useCanonicalPos';
import { OriginalPosBilling } from './OriginalPosBilling';
import type { WorkspaceRole } from '../../lib/api';
import {
  clampPrintDensity,
  thermalPrinter,
  type ThermalPrinterState,
} from '../../lib/thermal-printer';

export function CanonicalPosBillingModule({ userRole, outletId = 'valayapatty-main' }: { userRole: WorkspaceRole; outletId?: string }) {
  const model = useCanonicalPos(outletId, userRole);
  const [hwState, setHwState] = useState<ThermalPrinterState>(() => thermalPrinter.getState());
  const [printerNotice, setPrinterNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [printerBusy, setPrinterBusy] = useState(false);

  useEffect(() => thermalPrinter.subscribe(setHwState), []);

  const printerCfg = model.snapshot?.receiptPrinterConfig;
  const mode = printerCfg?.connectionType || 'BLUETOOTH_CLASSIC';
  const modeLabel =
    mode === 'BLUETOOTH_CLASSIC'
      ? 'Bluetooth Classic'
      : mode === 'USB_SERIAL' || mode === 'USB_ESC_POS'
        ? 'USB Serial'
        : 'Browser Print';

  const handleToggleHardwareConnect = async () => {
    if (!printerCfg) return;
    setPrinterBusy(true);
    setPrinterNotice(null);
    try {
      if (hwState.status === 'connected') {
        await thermalPrinter.disconnect();
        setPrinterNotice({ type: 'ok', text: 'Thermal printer disconnected.' });
        return;
      }
      if (mode === 'BLUETOOTH_CLASSIC') {
        const res = await thermalPrinter.connectBluetooth({
          macAddress: printerCfg.bluetoothDeviceAddress,
          deviceName: printerCfg.bluetoothDeviceName || printerCfg.printerName,
        });
        setPrinterNotice(
          res.ok
            ? { type: 'ok', text: `Connected to ${res.deviceName || 'Bluetooth thermal printer'}.` }
            : { type: 'err', text: res.error || 'Bluetooth connection failed.' }
        );
      } else if (mode === 'USB_SERIAL' || mode === 'USB_ESC_POS') {
        const res = await thermalPrinter.connectUsbSerial({
          vendorId: printerCfg.usbVendorId,
          productId: printerCfg.usbProductId,
          baudRate: printerCfg.usbBaudRate || 9600,
        });
        setPrinterNotice(
          res.ok
            ? { type: 'ok', text: `Connected to ${res.deviceName || 'USB Serial thermal printer'}.` }
            : { type: 'err', text: res.error || 'USB Serial connection failed.' }
        );
      }
    } finally {
      setPrinterBusy(false);
    }
  };

  const handleTestSlip = async () => {
    if (!printerCfg) return;
    setPrinterBusy(true);
    setPrinterNotice(null);
    try {
      const res = await thermalPrinter.printTestSlip(printerCfg);
      setPrinterNotice(
        res.ok
          ? { type: 'ok', text: `Test slip printed via ${res.transportUsed} (${res.bytesWritten} bytes).` }
          : { type: 'err', text: res.error || 'Unable to print thermal test slip.' }
      );
    } finally {
      setPrinterBusy(false);
    }
  };

  return (
    <section className="space-y-4">
      {model.error && <p role="alert" className="rounded-lg border border-red-400 p-3 text-sm">{model.error}</p>}
      {model.notice && <p role="status" className="rounded-lg border p-3 text-sm">{model.notice}</p>}
      {printerNotice && (
        <p
          role={printerNotice.type === 'err' ? 'alert' : 'status'}
          className={`rounded-lg border p-3 text-xs ${
            printerNotice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {printerNotice.text}
        </p>
      )}
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <div className="flex flex-wrap gap-2.5 items-center">
          <button
            type="button"
            onClick={() => model.setLanguage(model.language === 'en' ? 'ta' : 'en')}
            className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            {model.language === 'en' ? 'தமிழ்' : 'English'}
          </button>
          <button
            type="button"
            onClick={() => void model.refresh()}
            disabled={model.loading}
            className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            {model.loading ? 'Loading POS…' : 'Refresh POS'}
          </button>
          {model.pendingCount > 0 && (
            <button
              type="button"
              onClick={() => void model.sync()}
              className="min-h-[40px] rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 cursor-pointer whitespace-nowrap shrink-0"
            >
              Recover {model.pendingCount} encrypted bill(s)
            </button>
          )}
        </div>

        {printerCfg && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <div className="flex items-center gap-2 font-mono tabular-nums">
              <span>{modeLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{printerCfg.paperWidthMm}mm</span>
              <span aria-hidden="true">·</span>
              <span>Density {clampPrintDensity(printerCfg.printDensity ?? 4)}/8</span>
              <span aria-hidden="true">·</span>
              <span>
                {printerCfg.autoCut !== false ? `${printerCfg.autoCutMode || 'PARTIAL'} Cut` : 'Manual Tear'}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  hwState.status === 'connected'
                    ? 'text-emerald-700 font-semibold'
                    : mode === 'BROWSER_PRINT'
                      ? 'text-slate-800 font-medium'
                      : 'text-amber-700 font-medium'
                }
              >
                {mode === 'BROWSER_PRINT'
                  ? 'Browser Ready'
                  : hwState.status === 'connected'
                    ? 'Connected'
                    : 'Not Connected'}
              </span>
            </div>

            {mode !== 'BROWSER_PRINT' && (
              <button
                type="button"
                disabled={printerBusy}
                onClick={() => void handleToggleHardwareConnect()}
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                {hwState.status === 'connected' ? (
                  <>
                    <Unplug className="w-3.5 h-3.5" />
                    <span>Disconnect</span>
                  </>
                ) : mode === 'USB_SERIAL' || mode === 'USB_ESC_POS' ? (
                  <>
                    <Usb className="w-3.5 h-3.5" />
                    <span>Connect USB</span>
                  </>
                ) : (
                  <>
                    <Bluetooth className="w-3.5 h-3.5" />
                    <span>Connect BT</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              disabled={printerBusy}
              onClick={() => void handleTestSlip()}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-200 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Test Slip</span>
            </button>
          </div>
        )}
      </div>
      {!model.snapshot ? (
        <p className="text-sm text-slate-600">
          {model.loading
            ? 'Loading outlet catalog and held bills…'
            : 'POS data is unavailable. Retry after checking your connection and outlet permissions.'}
        </p>
      ) : (
        <>
          <p className="text-sm">
            {model.snapshot.products.length
              ? `${model.snapshot.products.length} outlet menu items`
              : 'No menu items configured for this outlet. Import or publish approved products before billing.'}
          </p>
          <OriginalPosBilling key={model.actorKey} bindings={{ ...model, ...model.snapshot }} />
        </>
      )}
    </section>
  );
}
