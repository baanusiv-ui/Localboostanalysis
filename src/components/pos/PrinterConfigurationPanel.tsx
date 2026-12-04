import React, { useEffect, useMemo, useState } from 'react';
import {
  Bluetooth,
  CheckCircle2,
  Printer,
  RefreshCw,
  Save,
  Scissors,
  Sliders,
  Unplug,
  Usb,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type {
  ReceiptPrinterConfig,
  ThermalAutoCutMode,
  ThermalConnectionType,
  ThermalUsbBaudRate,
} from '../../domain/pos/types/domain';
import {
  PRINT_DENSITY_LABELS,
  clampFeedLines,
  clampPrintDensity,
  detectThermalHardwareCapabilities,
  loadLocalPrinterConfig,
  renderThermalSlipPreviewText,
  saveLocalPrinterConfig,
  thermalPrinter,
  type ThermalPrinterState,
} from '../../lib/thermal-printer';

const DEFAULT_THERMAL_FORM: ReceiptPrinterConfig = {
  printerName: 'Paanagam Thermal Printer',
  paperWidthMm: 80,
  connectionType: 'BLUETOOTH_CLASSIC',
  networkIp: '',
  headerEnglish: 'Paanagam Café',
  headerTamil: 'பானகம் கஃபே',
  gstin: '',
  footerNote: 'Thank you · நன்றி',
  autoPrintOnSale: false,
  kickCashDrawer: false,
  gatewayConnected: false,
  printDensity: 4,
  autoCut: true,
  autoCutMode: 'PARTIAL',
  feedLinesBeforeCut: 3,
  bluetoothDeviceAddress: '',
  bluetoothDeviceName: '',
  usbVendorId: null,
  usbProductId: null,
  usbBaudRate: 9600,
  copies: 1,
};

const BAUD_RATES: ThermalUsbBaudRate[] = [9600, 19200, 38400, 57600, 115200];

export function PrinterConfigurationPanel({
  outletId = 'valayapatty-main',
  canManage = true,
  onSaved,
}: {
  outletId?: string;
  canManage?: boolean;
  onSaved?: (config: ReceiptPrinterConfig) => void;
}) {
  const [config, setConfig] = useState<ReceiptPrinterConfig>(() => ({
    ...DEFAULT_THERMAL_FORM,
    ...(loadLocalPrinterConfig(outletId) || {}),
  }));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [hwState, setHwState] = useState<ThermalPrinterState>(() => thermalPrinter.getState());

  const capabilities = useMemo(() => detectThermalHardwareCapabilities(), []);

  useEffect(() => thermalPrinter.subscribe(setHwState), []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<{ config: ReceiptPrinterConfig }>(`/api/v1/pbos/pos/printer?outletId=${encodeURIComponent(outletId)}`, {
      headers: { 'X-Outlet-Id': outletId },
    })
      .then((res) => {
        if (!active || !res?.config) return;
        const merged: ReceiptPrinterConfig = {
          ...DEFAULT_THERMAL_FORM,
          ...res.config,
          printDensity: clampPrintDensity(res.config.printDensity ?? 4),
          autoCut: res.config.autoCut !== false,
          autoCutMode: res.config.autoCutMode === 'FULL' ? 'FULL' : 'PARTIAL',
          feedLinesBeforeCut: clampFeedLines(res.config.feedLinesBeforeCut ?? 3),
        };
        setConfig(merged);
        saveLocalPrinterConfig(outletId, merged);
      })
      .catch(() => {
        // Retain local cache if backend outlet scope unavailable
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [outletId]);

  const density = clampPrintDensity(config.printDensity ?? 4);
  const densityInfo = PRINT_DENSITY_LABELS[density] || PRINT_DENSITY_LABELS[4];
  const autoCutEnabled = config.autoCut !== false;
  const autoCutMode: ThermalAutoCutMode = config.autoCutMode === 'FULL' ? 'FULL' : 'PARTIAL';
  const feedLines = clampFeedLines(config.feedLinesBeforeCut ?? 3);

  const slipPreview = useMemo(() => renderThermalSlipPreviewText(null, config, 'bilingual'), [config]);

  const handleModeChange = (mode: ThermalConnectionType) => {
    setFeedback(null);
    setConfig((prev) => ({
      ...prev,
      connectionType: mode,
      kickCashDrawer: mode === 'BROWSER_PRINT' ? false : prev.kickCashDrawer,
    }));
  };

  const handleScanDevices = async () => {
    setScanning(true);
    setFeedback(null);
    try {
      if (config.connectionType === 'BLUETOOTH_CLASSIC') {
        const list = await thermalPrinter.discoverBluetoothPrinters();
        if (list.length > 0) {
          setFeedback({
            type: 'ok',
            text: `Found ${list.length} paired Bluetooth Classic device(s) on this Android terminal.`,
          });
        } else {
          setFeedback({
            type: 'err',
            text:
              thermalPrinter.getState().lastError ||
              'No paired Bluetooth Classic printers returned. Pair the printer in Android Bluetooth settings first.',
          });
        }
      } else if (config.connectionType === 'USB_SERIAL') {
        const list = await thermalPrinter.discoverUsbSerialPrinters();
        setFeedback({
          type: list.length > 0 ? 'ok' : 'err',
          text:
            list.length > 0
              ? `Detected ${list.length} authorized USB Serial / ESC-POS printer port(s).`
              : 'No previously authorized USB ports found. Click "Connect USB Serial Printer" to grant port access.',
        });
      }
    } finally {
      setScanning(false);
    }
  };

  const handleConnectHardware = async () => {
    setFeedback(null);
    if (config.connectionType === 'BLUETOOTH_CLASSIC') {
      const res = await thermalPrinter.connectBluetooth({
        macAddress: config.bluetoothDeviceAddress,
        deviceName: config.bluetoothDeviceName || config.printerName,
      });
      if (res.ok) {
        setConfig((prev) => ({
          ...prev,
          bluetoothDeviceAddress: res.address && res.address.includes(':') ? res.address : prev.bluetoothDeviceAddress,
          bluetoothDeviceName: res.deviceName || prev.bluetoothDeviceName,
        }));
        setFeedback({
          type: 'ok',
          text: `Connected via Bluetooth Classic SPP to ${res.deviceName || 'thermal printer'}.`,
        });
      } else {
        setFeedback({ type: 'err', text: res.error || 'Bluetooth Classic connection failed.' });
      }
    } else if (config.connectionType === 'USB_SERIAL') {
      const res = await thermalPrinter.connectUsbSerial({
        vendorId: config.usbVendorId,
        productId: config.usbProductId,
        baudRate: config.usbBaudRate || 9600,
      });
      if (res.ok) {
        setConfig((prev) => ({
          ...prev,
          usbVendorId: res.vendorId ?? prev.usbVendorId ?? null,
          usbProductId: res.productId ?? prev.usbProductId ?? null,
          printerName: res.deviceName || prev.printerName,
        }));
        setFeedback({
          type: 'ok',
          text: `Connected via USB Serial (${config.usbBaudRate || 9600} baud) to ${res.deviceName || 'thermal printer'}.`,
        });
      } else {
        setFeedback({ type: 'err', text: res.error || 'USB Serial connection failed.' });
      }
    }
  };

  const handleDisconnect = async () => {
    await thermalPrinter.disconnect();
    setFeedback({ type: 'ok', text: 'Thermal printer disconnected.' });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ config: ReceiptPrinterConfig }>('/api/v1/pbos/pos/printer', {
        method: 'PUT',
        headers: { 'X-Outlet-Id': outletId },
        body: JSON.stringify(config),
      });
      const saved = res?.config || config;
      setConfig(saved);
      saveLocalPrinterConfig(outletId, saved);
      onSaved?.(saved);
      setFeedback({
        type: 'ok',
        text: `Printer configuration saved for outlet ${outletId} (${saved.connectionType}, density ${saved.printDensity ?? 4}/8, auto-cut ${saved.autoCut !== false ? saved.autoCutMode || 'PARTIAL' : 'OFF'}).`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Failed to save printer configuration.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestPrint = async () => {
    setTesting(true);
    setFeedback(null);
    try {
      const result = await thermalPrinter.printTestSlip(config);
      if (result.ok) {
        setFeedback({
          type: 'ok',
          text: `Test slip sent via ${result.transportUsed} (${result.bytesWritten} bytes · ${result.deviceName}).`,
        });
      } else {
        setFeedback({
          type: 'err',
          text: result.error || 'Thermal test print failed. Connect the printer first or switch to Browser Print.',
        });
      }
    } finally {
      setTesting(false);
    }
  };

  const isHardwareMode = config.connectionType === 'BLUETOOTH_CLASSIC' || config.connectionType === 'USB_SERIAL';

  return (
    <section
      aria-label="Printer Configuration"
      className="bg-white border border-slate-200 rounded-lg p-5 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Printer className="w-4 h-4 text-slate-800" />
            <h2 className="text-sm font-semibold text-slate-900">Printer Configuration</h2>
          </div>
          <p className="text-xs text-slate-600 mt-1">
            Configure Android POS thermal printing over Bluetooth Classic (SPP) or USB Serial (ESC/POS), adjust heating print density, and manage automatic cutter behavior.
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1.5">
            <span>{capabilities.platformSummary}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Status:{' '}
              <strong
                className={
                  hwState.status === 'connected'
                    ? 'text-emerald-700 font-semibold'
                    : hwState.status === 'error'
                      ? 'text-red-700 font-semibold'
                      : 'text-slate-700 font-semibold'
                }
              >
                {hwState.status === 'connected'
                  ? `Connected (${hwState.connectedDeviceLabel || hwState.activeTransport})`
                  : hwState.status === 'connecting'
                    ? 'Connecting...'
                    : hwState.status === 'printing'
                      ? 'Printing...'
                      : 'Not Connected'}
              </strong>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleTestPrint}
            disabled={testing || loading}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{testing ? 'Sending Test Slip...' : 'Print Test Slip'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`p-3 rounded-md border text-xs flex items-start gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.type === 'ok' && <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />}
          <span>{feedback.text}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Controls */}
        <div className="lg:col-span-7 space-y-5">
          {/* 1. Connection Mode Toggle */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-800">
              Connection Mode
            </label>
            <div
              role="group"
              aria-label="Thermal Printer Connection Mode"
              className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg"
            >
              <button
                type="button"
                onClick={() => handleModeChange('BLUETOOTH_CLASSIC')}
                className={`min-h-[40px] px-3 py-2 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  config.connectionType === 'BLUETOOTH_CLASSIC'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Bluetooth className="w-3.5 h-3.5" />
                <span>Bluetooth Classic</span>
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('USB_SERIAL')}
                className={`min-h-[40px] px-3 py-2 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  config.connectionType === 'USB_SERIAL'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Usb className="w-3.5 h-3.5" />
                <span>USB Serial</span>
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('BROWSER_PRINT')}
                className={`min-h-[40px] px-3 py-2 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  config.connectionType === 'BROWSER_PRINT'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Browser Print</span>
              </button>
            </div>
          </div>

          {/* 2. Mode-Specific Hardware Controls */}
          {config.connectionType === 'BLUETOOTH_CLASSIC' && (
            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-800">
                  Bluetooth Classic SPP Pairing (RFCOMM)
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleScanDevices}
                    disabled={scanning}
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
                    <span>Scan Paired</span>
                  </button>
                  {hwState.status === 'connected' && hwState.activeTransport === 'BLUETOOTH_CLASSIC' ? (
                    <button
                      type="button"
                      onClick={handleDisconnect}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Unplug className="w-3.5 h-3.5" />
                      <span>Disconnect</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleConnectHardware}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Bluetooth className="w-3.5 h-3.5" />
                      <span>Connect Bluetooth</span>
                    </button>
                  )}
                </div>
              </div>

              {hwState.pairedBluetoothDevices.length > 0 && (
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-slate-600">
                    Paired Android Printers
                  </label>
                  <select
                    value={config.bluetoothDeviceAddress || ''}
                    onChange={(e) => {
                      const addr = e.target.value;
                      const match = hwState.pairedBluetoothDevices.find((d) => d.address === addr);
                      setConfig((prev) => ({
                        ...prev,
                        bluetoothDeviceAddress: addr,
                        bluetoothDeviceName: match?.name || prev.bluetoothDeviceName,
                        printerName: match?.name || prev.printerName,
                      }));
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white font-mono"
                  >
                    <option value="">Select paired printer...</option>
                    {hwState.pairedBluetoothDevices.map((d) => (
                      <option key={d.address} value={d.address}>
                        {d.name} ({d.address})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="bt-mac-input" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Bluetooth MAC Address
                  </label>
                  <input
                    id="bt-mac-input"
                    type="text"
                    value={config.bluetoothDeviceAddress || ''}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        bluetoothDeviceAddress: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="e.g. DC:0D:30:8A:1F:44"
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="bt-name-input" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Device Label
                  </label>
                  <input
                    id="bt-name-input"
                    type="text"
                    value={config.bluetoothDeviceName || ''}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        bluetoothDeviceName: e.target.value,
                      }))
                    }
                    placeholder="e.g. Counter 80mm BT Printer"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                  />
                </div>
              </div>
            </div>
          )}

          {config.connectionType === 'USB_SERIAL' && (
            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-800">
                  USB Serial / OTG ESC-POS Interface
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleScanDevices}
                    disabled={scanning}
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
                    <span>Detect USB</span>
                  </button>
                  {hwState.status === 'connected' && hwState.activeTransport === 'USB_SERIAL' ? (
                    <button
                      type="button"
                      onClick={handleDisconnect}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Unplug className="w-3.5 h-3.5" />
                      <span>Disconnect</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleConnectHardware}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Usb className="w-3.5 h-3.5" />
                      <span>Connect USB Serial</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="usb-baud-select" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Serial Baud Rate
                  </label>
                  <select
                    id="usb-baud-select"
                    value={config.usbBaudRate || 9600}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        usbBaudRate: Number(e.target.value) as ThermalUsbBaudRate,
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md bg-white"
                  >
                    {BAUD_RATES.map((rate) => (
                      <option key={rate} value={rate}>
                        {rate} bps
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="usb-vid-input" className="block text-[11px] font-medium text-slate-600 mb-1">
                    USB Vendor ID (Optional)
                  </label>
                  <input
                    id="usb-vid-input"
                    type="number"
                    min={0}
                    max={65535}
                    value={config.usbVendorId ?? ''}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        usbVendorId: e.target.value === '' ? null : Number(e.target.value),
                      }))
                    }
                    placeholder="Auto-detect"
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="usb-pid-input" className="block text-[11px] font-medium text-slate-600 mb-1">
                    USB Product ID (Optional)
                  </label>
                  <input
                    id="usb-pid-input"
                    type="number"
                    min={0}
                    max={65535}
                    value={config.usbProductId ?? ''}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        usbProductId: e.target.value === '' ? null : Number(e.target.value),
                      }))
                    }
                    placeholder="Auto-detect"
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md bg-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 3. Print Density */}
          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="print-density-slider" className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Sliders className="w-3.5 h-3.5 text-slate-600" />
                <span>Print Density</span>
              </label>
              <span className="text-xs font-mono tabular-nums text-slate-700">
                Level {density} / 8 · {densityInfo.label}
              </span>
            </div>

            <input
              id="print-density-slider"
              type="range"
              min={1}
              max={8}
              step={1}
              value={density}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  printDensity: clampPrintDensity(e.target.value),
                }))
              }
              className="w-full accent-slate-900 cursor-pointer"
            />

            <div className="grid grid-cols-8 gap-1">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, printDensity: level }))}
                  className={`py-1.5 text-xs font-mono tabular-nums rounded border transition-colors cursor-pointer ${
                    density === level
                      ? 'bg-slate-900 text-white border-slate-900 font-semibold'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">
              {densityInfo.description}. Emits ESC/POS heating time (`ESC 7`) and thermal contrast (`DC2 #`) bytes before each slip.
            </p>
          </div>

          {/* 4. Auto-Cut & Paper Controls */}
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <Scissors className="w-3.5 h-3.5 text-slate-600" />
              <span>Auto-Cut &amp; Paper Feed</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-start gap-2.5 p-2.5 rounded-md border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCutEnabled}
                  onChange={(e) => setConfig((prev) => ({ ...prev, autoCut: e.target.checked }))}
                  className="mt-0.5 rounded border-slate-400"
                />
                <span className="text-xs">
                  <strong className="block text-slate-900 font-medium">Enable Auto-Cut</strong>
                  <span className="text-[11px] text-slate-500">
                    Trigger thermal blade after printing each receipt slip.
                  </span>
                </span>
              </label>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Cut Mode
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
                  <button
                    type="button"
                    disabled={!autoCutEnabled}
                    onClick={() => setConfig((prev) => ({ ...prev, autoCutMode: 'PARTIAL' }))}
                    className={`min-h-[36px] px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap ${
                      autoCutMode === 'PARTIAL'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Partial Cut
                  </button>
                  <button
                    type="button"
                    disabled={!autoCutEnabled}
                    onClick={() => setConfig((prev) => ({ ...prev, autoCutMode: 'FULL' }))}
                    className={`min-h-[36px] px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap ${
                      autoCutMode === 'FULL'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Full Cut
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="paper-width-select" className="block text-[11px] font-medium text-slate-600 mb-1">
                  Paper Roll Width
                </label>
                <select
                  id="paper-width-select"
                  value={config.paperWidthMm}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      paperWidthMm: Number(e.target.value) === 58 ? 58 : 80,
                    }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value={80}>80mm (48 columns)</option>
                  <option value={58}>58mm (32 columns)</option>
                </select>
              </div>
              <div>
                <label htmlFor="feed-lines-input" className="block text-[11px] font-medium text-slate-600 mb-1">
                  Feed Lines Before Cut
                </label>
                <input
                  id="feed-lines-input"
                  type="number"
                  min={0}
                  max={8}
                  value={feedLines}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      feedLinesBeforeCut: clampFeedLines(e.target.value),
                    }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md bg-white"
                />
              </div>
              <div>
                <label htmlFor="copies-select" className="block text-[11px] font-medium text-slate-600 mb-1">
                  Receipt Copies
                </label>
                <select
                  id="copies-select"
                  value={config.copies || 1}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      copies: Number(e.target.value) === 2 ? 2 : 1,
                    }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md bg-white"
                >
                  <option value={1}>1 Copy</option>
                  <option value={2}>2 Copies (Customer + Counter)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-5 pt-1 text-xs text-slate-700">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.autoPrintOnSale}
                  onChange={(e) => setConfig((prev) => ({ ...prev, autoPrintOnSale: e.target.checked }))}
                />
                <span>Auto-print receipt on sale completion</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!isHardwareMode}
                  checked={isHardwareMode && config.kickCashDrawer}
                  onChange={(e) => setConfig((prev) => ({ ...prev, kickCashDrawer: e.target.checked }))}
                />
                <span className={!isHardwareMode ? 'text-slate-400' : ''}>
                  Kick RJ11 cash drawer on CASH payment
                </span>
              </label>
            </div>
          </div>

          {/* 5. Slip Header & Footer */}
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <p className="text-xs font-semibold text-slate-800">Receipt Header &amp; Tax Footer</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Printer Profile Name
                </label>
                <input
                  type="text"
                  value={config.printerName}
                  onChange={(e) => setConfig((prev) => ({ ...prev, printerName: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  GSTIN
                </label>
                <input
                  type="text"
                  value={config.gstin}
                  onChange={(e) => setConfig((prev) => ({ ...prev, gstin: e.target.value.toUpperCase() }))}
                  placeholder="Optional GSTIN"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  English Header
                </label>
                <input
                  type="text"
                  value={config.headerEnglish}
                  onChange={(e) => setConfig((prev) => ({ ...prev, headerEnglish: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Tamil Header
                </label>
                <input
                  type="text"
                  value={config.headerTamil}
                  onChange={(e) => setConfig((prev) => ({ ...prev, headerTamil: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Footer Note
              </label>
              <input
                type="text"
                value={config.footerNote}
                onChange={(e) => setConfig((prev) => ({ ...prev, footerNote: e.target.value }))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              />
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={saving || !canManage}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving Configuration...' : 'Save Printer Configuration'}</span>
            </button>
            {!canManage && (
              <span className="text-xs text-slate-500">
                Owner or manager permission required to persist outlet printer settings.
              </span>
            )}
          </div>
        </div>

        {/* Right: Live Slip Preview */}
        <div className="lg:col-span-5 flex flex-col space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span className="font-semibold text-slate-800">Thermal Slip Preview</span>
            <span className="font-mono tabular-nums text-[11px]">
              {config.paperWidthMm}mm · Density {density}/8 · {autoCutEnabled ? autoCutMode : 'No Cut'}
            </span>
          </div>
          <div className="flex-1 p-4 bg-slate-50 border border-slate-200 rounded-md overflow-x-auto">
            <pre
              className="font-mono text-[11px] leading-relaxed text-slate-900 whitespace-pre mx-auto w-fit"
              style={{ opacity: 0.62 + density * 0.0475 }}
            >
              {slipPreview}
            </pre>
            {autoCutEnabled && (
              <div className="mt-3 pt-2 border-t border-dashed border-slate-400 text-center text-[10px] font-mono text-slate-500">
                ✂ {autoCutMode === 'FULL' ? 'FULL AUTO-CUT (GS V 0)' : 'PARTIAL AUTO-CUT (GS V 66)'} · +{feedLines} feed lines
              </div>
            )}
          </div>
        </div>
      </form>
    </section>
  );
}
