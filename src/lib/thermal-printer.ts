import type {
  ReceiptLanguage,
  ReceiptPrinterConfig,
  Sale,
  ThermalAutoCutMode,
  ThermalConnectionType,
  ThermalUsbBaudRate,
} from '../domain/pos/types/domain.ts';
import { formatISTDate, formatISTTime } from '../domain/pos/utils/formatters';

/** Standard Bluetooth Classic Serial Port Profile (SPP / RFCOMM) UUID */
export const BLUETOOTH_SPP_UUID = '00001101-0000-1000-8000-00805f9b34fb';

/** Local browser/WebView cache key for fast offline thermal printer config sync */
const LOCAL_PRINTER_CONFIG_KEY_PREFIX = 'paanagam_thermal_printer_config_v2__';

export interface PairedBluetoothPrinter {
  name: string;
  address: string;
  bonded: boolean;
}

export interface UsbSerialPrinterInfo {
  deviceName: string;
  vendorId: number;
  productId: number;
  manufacturerName?: string;
  productName?: string;
}

export interface AndroidThermalPrinterBridgeInterface {
  getCapabilities?: () => string;
  listPairedBluetoothPrinters?: () => string;
  listUsbSerialPrinters?: () => string;
  connectBluetooth?: (macAddress: string) => string;
  disconnectBluetooth?: () => string;
  connectUsbSerial?: (vendorId: number, productId: number, baudRate: number) => string;
  disconnectUsbSerial?: () => string;
  printRawBase64?: (transport: 'BLUETOOTH_CLASSIC' | 'USB_SERIAL', base64Payload: string) => string;
}

declare global {
  interface Window {
    AndroidThermalPrinter?: AndroidThermalPrinterBridgeInterface;
    PaanagamAndroidPosPrinter?: AndroidThermalPrinterBridgeInterface;
  }
}

export interface ThermalHardwareCapabilities {
  androidNativeBridge: boolean;
  webSerialSupported: boolean;
  webUsbSupported: boolean;
  bluetoothClassicAvailable: boolean;
  usbSerialAvailable: boolean;
  platformSummary: string;
}

export type ThermalConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'printing'
  | 'error';

export interface ThermalPrinterState {
  status: ThermalConnectionStatus;
  activeTransport: ThermalConnectionType | null;
  connectedDeviceLabel: string | null;
  connectedAddressOrPort: string | null;
  lastPrintedAt: string | null;
  lastBytesWritten: number | null;
  lastError: string | null;
  pairedBluetoothDevices: PairedBluetoothPrinter[];
  usbSerialDevices: UsbSerialPrinterInfo[];
}

export interface ThermalPrintResult {
  ok: boolean;
  transportUsed: ThermalConnectionType;
  bytesWritten: number;
  deviceName: string;
  fallbackUsed: boolean;
  error?: string;
  printedAt: string;
}

/** ESC/POS control bytes */
export const ESC_POS = {
  ESC: 0x1b,
  GS: 0x1d,
  DC2: 0x12,
  LF: 0x0a,
  INIT: [0x1b, 0x40] as const,
  ALIGN_LEFT: [0x1b, 0x61, 0x00] as const,
  ALIGN_CENTER: [0x1b, 0x61, 0x01] as const,
  ALIGN_RIGHT: [0x1b, 0x61, 0x02] as const,
  BOLD_ON: [0x1b, 0x45, 0x01] as const,
  BOLD_OFF: [0x1b, 0x45, 0x00] as const,
  TEXT_NORMAL: [0x1d, 0x21, 0x00] as const,
  TEXT_DOUBLE_HEIGHT: [0x1d, 0x21, 0x01] as const,
  TEXT_DOUBLE_SIZE: [0x1d, 0x21, 0x11] as const,
  CUT_FULL: [0x1d, 0x56, 0x00] as const,
  CUT_PARTIAL: [0x1d, 0x56, 0x42, 0x00] as const,
  CASH_DRAWER_KICK: [0x1b, 0x70, 0x00, 0x19, 0xfa] as const,
} as const;

export const PRINT_DENSITY_LABELS: Record<number, { label: string; description: string }> = {
  1: { label: 'Very Light', description: 'Lowest heat, fastest feed' },
  2: { label: 'Light', description: 'High-speed draft receipts' },
  3: { label: 'Medium-Light', description: 'Economical thermal contrast' },
  4: { label: 'Standard', description: 'Balanced sharpness & head life' },
  5: { label: 'Medium-Dark', description: 'Crisp counter receipts' },
  6: { label: 'Dark', description: 'High contrast for low-grade rolls' },
  7: { label: 'Very Dark', description: 'Deep print for humid kitchens' },
  8: { label: 'Maximum', description: 'Highest heat density (slower feed)' },
};

export function clampPrintDensity(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 4;
  return Math.min(8, Math.max(1, Math.round(n)));
}

export function clampFeedLines(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 3;
  return Math.min(8, Math.max(0, Math.round(n)));
}

/**
 * Encodes ESC/POS print density commands for 58mm/80mm Android Bluetooth & USB thermal printers.
 * - ESC 7 n1 n2 n3: heating dots, heating time (scaled by density 1..8), heating interval
 * - DC2 # n: thermal print density & break time byte (widely supported on Epson/POS/Rongta/Xprinter/Sunmi)
 */
export function encodeDensityCommands(densityInput: number): Uint8Array {
  const density = clampPrintDensity(densityInput);
  // Heating dots: 7 (64 dots), heating time: 55..195 (in 10us units), heating interval: 2 (20us)
  const heatingDots = 7;
  const heatingTime = 35 + density * 20; // 55..195
  const heatingInterval = 2;
  // DC2 # n: low 5 bits = print density (0..31), high 3 bits = break time (0..7)
  const dc2DensityVal = Math.min(31, density * 3 + 4);
  const dc2Byte = (2 << 5) | (dc2DensityVal & 0x1f);
  return new Uint8Array([
    ESC_POS.ESC,
    0x37,
    heatingDots,
    heatingTime,
    heatingInterval,
    ESC_POS.DC2,
    0x23,
    dc2Byte,
  ]);
}

/**
 * Encodes paper feed + optional ESC/POS auto-cut command (Partial or Full cut).
 * When autoCut is false, only the configured feed lines are emitted for manual tear-off.
 */
export function encodeAutoCutCommands(
  autoCut: boolean,
  mode: ThermalAutoCutMode = 'PARTIAL',
  feedLinesInput = 3
): Uint8Array {
  const feedLines = clampFeedLines(feedLinesInput);
  const bytes: number[] = [];
  if (feedLines > 0) {
    bytes.push(ESC_POS.ESC, 0x64, feedLines); // ESC d n (print & feed n lines)
  }
  if (autoCut) {
    const cutCmd = mode === 'FULL' ? ESC_POS.CUT_FULL : ESC_POS.CUT_PARTIAL;
    bytes.push(...cutCmd);
  }
  return new Uint8Array(bytes);
}

export function encodeCashDrawerKick(): Uint8Array {
  return new Uint8Array(ESC_POS.CASH_DRAWER_KICK);
}

export function getPaperColumnWidth(paperWidthMm: 58 | 80): number {
  return paperWidthMm === 58 ? 32 : 48;
}

function rupeesText(paise: number): string {
  return `Rs.${(paise / 100).toFixed(2)}`;
}

function padLeftRight(left: string, right: string, cols: number): string {
  const cleanLeft = left.trim();
  const cleanRight = right.trim();
  if (cleanLeft.length + cleanRight.length + 1 <= cols) {
    return `${cleanLeft}${' '.repeat(cols - cleanLeft.length - cleanRight.length)}${cleanRight}`;
  }
  const maxLeft = Math.max(4, cols - cleanRight.length - 1);
  return `${cleanLeft.slice(0, maxLeft)} ${cleanRight}`;
}

function centerLine(text: string, cols: number): string {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length >= cols) return trimmed.slice(0, cols);
  const leftPad = Math.floor((cols - trimmed.length) / 2);
  return `${' '.repeat(leftPad)}${trimmed}`;
}

function wrapText(text: string, cols: number): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= cols) return [trimmed];
  const words = trimmed.split(/\s+/);
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    if (!line) {
      line = w.length > cols ? w.slice(0, cols) : w;
    } else if (line.length + 1 + w.length <= cols) {
      line = `${line} ${w}`;
    } else {
      out.push(line);
      line = w.length > cols ? w.slice(0, cols) : w;
    }
  }
  if (line) out.push(line);
  return out;
}

function sanitizeForEscPosAscii(text: string): string {
  return text
    .replace(/₹/g, 'Rs.')
    .replace(/[•·]/g, '-')
    .replace(/[—–]/g, '-')
    .replace(/[☕]/g, '')
    .replace(/\u00a0/g, ' ');
}

function encodeUtf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function formatThermalReceiptLines(
  sale: Sale,
  config: ReceiptPrinterConfig,
  language: ReceiptLanguage = 'bilingual'
): string[] {
  const cols = getPaperColumnWidth(config.paperWidthMm);
  const divider = '-'.repeat(cols);
  const doubleDivider = '='.repeat(cols);
  const lines: string[] = [];

  const headerEn = (config.headerEnglish || 'PAANAGAM CAFE').trim();
  const headerTa = (config.headerTamil || '').trim();
  lines.push(centerLine(headerEn.toUpperCase(), cols));
  if (headerTa && language !== 'en') {
    lines.push(centerLine(headerTa, cols));
  }
  lines.push(centerLine('Valayapatty, Namakkal', cols));
  if (config.gstin?.trim()) {
    lines.push(centerLine(`GSTIN: ${config.gstin.trim()}`, cols));
  }
  lines.push(doubleDivider);

  const dateStr = formatISTDate(sale.createdAt);
  const timeStr = formatISTTime(sale.createdAt);
  lines.push(padLeftRight(`Bill: ${sale.billNumber}`, `${dateStr}`, cols));
  lines.push(
    padLeftRight(
      `Type: ${sale.orderType.replace('_', ' ')}${sale.tableNumber ? ` (${sale.tableNumber})` : ''}`,
      timeStr,
      cols
    )
  );
  lines.push(divider);
  lines.push(padLeftRight('ITEM x QTY', 'AMOUNT', cols));
  lines.push(divider);

  for (const item of sale.items) {
    const baseName =
      language === 'ta' && item.tamilName
        ? item.tamilName
        : language === 'bilingual' && item.tamilName
          ? `${item.name} (${item.tamilName})`
          : item.name;
    const sizeTag = item.sizeVariant && item.sizeVariant !== 'REGULAR' ? ` [${item.sizeVariant}]` : '';
    const amount = rupeesText(item.lineTotalPaise);
    const label = `${baseName}${sizeTag} x${item.qty}`;
    const wrapped = wrapText(label, Math.max(12, cols - amount.length - 1));
    if (wrapped.length === 0) {
      lines.push(padLeftRight(`Item x${item.qty}`, amount, cols));
    } else {
      lines.push(padLeftRight(wrapped[0], amount, cols));
      for (let i = 1; i < wrapped.length; i++) {
        lines.push(`  ${wrapped[i]}`);
      }
    }
    if (item.modifierNames && item.modifierNames.length > 0) {
      const modText = `+ ${item.modifierNames.join(', ')}`;
      for (const ml of wrapText(modText, cols - 2)) {
        lines.push(`  ${ml}`);
      }
    }
  }

  lines.push(divider);
  lines.push(padLeftRight('Subtotal', rupeesText(sale.subtotalPaise), cols));
  if (sale.discountPaise > 0) {
    lines.push(padLeftRight('Discount', `-${rupeesText(sale.discountPaise)}`, cols));
  }
  if (sale.taxPaise > 0) {
    const halfTax = Math.round(sale.taxPaise / 2);
    lines.push(padLeftRight('CGST (incl.)', rupeesText(halfTax), cols));
    lines.push(padLeftRight('SGST (incl.)', rupeesText(sale.taxPaise - halfTax), cols));
  }
  lines.push(doubleDivider);
  lines.push(padLeftRight('GRAND TOTAL', rupeesText(sale.totalPaise), cols));
  lines.push(doubleDivider);

  if (sale.paymentSplits && sale.paymentSplits.length > 0) {
    for (const sp of sale.paymentSplits) {
      lines.push(padLeftRight(`Paid (${sp.method})`, rupeesText(sp.amountPaise), cols));
    }
  } else {
    lines.push(padLeftRight(`Payment: ${sale.paymentMethod}`, sale.paymentStatus, cols));
  }

  lines.push(divider);
  const footer = (config.footerNote || 'Thank you for visiting Paanagam Cafe').trim();
  for (const fl of wrapText(footer, cols)) {
    lines.push(centerLine(fl, cols));
  }
  return lines;
}

/**
 * Generates raw ESC/POS binary bytes (`Uint8Array`) for a committed POS Sale receipt,
 * applying configured print density, paper width, copies, optional cash drawer kick, and auto-cut.
 */
export function buildSaleReceiptEscPosBytes(
  sale: Sale,
  config: ReceiptPrinterConfig,
  language: ReceiptLanguage = 'bilingual'
): Uint8Array {
  const copies = config.copies === 2 ? 2 : 1;
  const density = clampPrintDensity(config.printDensity ?? 4);
  const autoCut = config.autoCut !== false;
  const autoCutMode: ThermalAutoCutMode = config.autoCutMode === 'FULL' ? 'FULL' : 'PARTIAL';
  const feedLines = clampFeedLines(config.feedLinesBeforeCut ?? 3);
  const includesCash =
    sale.paymentMethod === 'CASH' ||
    Boolean(sale.paymentSplits?.some((sp) => sp.method === 'CASH' && sp.amountPaise > 0));

  const receiptLines = formatThermalReceiptLines(sale, config, language);
  const cols = getPaperColumnWidth(config.paperWidthMm);
  const chunks: Uint8Array[] = [];

  for (let copyIdx = 0; copyIdx < copies; copyIdx++) {
    chunks.push(new Uint8Array(ESC_POS.INIT));
    chunks.push(encodeDensityCommands(density));

    // Header bold + double height for primary store name
    chunks.push(new Uint8Array(ESC_POS.ALIGN_CENTER));
    chunks.push(new Uint8Array(ESC_POS.BOLD_ON));
    chunks.push(new Uint8Array(ESC_POS.TEXT_DOUBLE_HEIGHT));
    chunks.push(encodeUtf8Bytes(`${sanitizeForEscPosAscii(config.headerEnglish || 'PAANAGAM CAFE')}\n`));
    chunks.push(new Uint8Array(ESC_POS.TEXT_NORMAL));
    chunks.push(new Uint8Array(ESC_POS.BOLD_OFF));

    // Remaining structured slip body (skip first header line since printed double-height above)
    chunks.push(new Uint8Array(ESC_POS.ALIGN_LEFT));
    const bodyLines = receiptLines.slice(1);
    if (copies > 1) {
      bodyLines.push(centerLine(copyIdx === 0 ? '-- CUSTOMER COPY --' : '-- COUNTER COPY --', cols));
    }
    const payloadText = bodyLines.map((l) => sanitizeForEscPosAscii(l)).join('\n') + '\n';
    chunks.push(encodeUtf8Bytes(payloadText));

    // Kick cash drawer on first copy if configured and sale involves CASH
    if (copyIdx === 0 && config.kickCashDrawer && includesCash) {
      chunks.push(encodeCashDrawerKick());
    }

    chunks.push(encodeAutoCutCommands(autoCut, autoCutMode, feedLines));
  }

  return concatUint8Arrays(chunks);
}

/**
 * Generates raw ESC/POS diagnostic test slip bytes (`Uint8Array`) for verifying
 * Bluetooth Classic or USB Serial hardware, density level, paper width, and auto-cut.
 */
export function buildTestSlipEscPosBytes(config: ReceiptPrinterConfig): Uint8Array {
  const cols = getPaperColumnWidth(config.paperWidthMm);
  const divider = '-'.repeat(cols);
  const density = clampPrintDensity(config.printDensity ?? 4);
  const autoCut = config.autoCut !== false;
  const autoCutMode: ThermalAutoCutMode = config.autoCutMode === 'FULL' ? 'FULL' : 'PARTIAL';
  const feedLines = clampFeedLines(config.feedLinesBeforeCut ?? 3);

  const now = new Date().toISOString();
  const lines = [
    divider,
    centerLine('THERMAL PRINTER SELF-TEST', cols),
    divider,
    padLeftRight('Printer', (config.printerName || 'Thermal POS').slice(0, cols - 10), cols),
    padLeftRight('Transport', config.connectionType, cols),
    padLeftRight('Paper Width', `${config.paperWidthMm}mm (${cols} cols)`, cols),
    padLeftRight('Print Density', `${density} / 8 (${PRINT_DENSITY_LABELS[density]?.label || 'Standard'})`, cols),
    padLeftRight('Auto-Cut', autoCut ? `${autoCutMode} CUT` : 'DISABLED', cols),
    padLeftRight('Feed Lines', `${feedLines}`, cols),
    padLeftRight(
      'Hardware Target',
      config.connectionType === 'BLUETOOTH_CLASSIC'
        ? config.bluetoothDeviceAddress || 'Paired SPP Device'
        : config.connectionType === 'USB_SERIAL'
          ? `${config.usbBaudRate || 9600} baud`
          : 'Browser Print',
      cols
    ),
    padLeftRight('Date / Time', `${formatISTDate(now)} ${formatISTTime(now)}`, cols),
    divider,
    centerLine(sanitizeForEscPosAscii(config.footerNote || 'Paanagam POS Ready'), cols),
  ];

  return concatUint8Arrays([
    new Uint8Array(ESC_POS.INIT),
    encodeDensityCommands(density),
    new Uint8Array(ESC_POS.ALIGN_CENTER),
    new Uint8Array(ESC_POS.BOLD_ON),
    new Uint8Array(ESC_POS.TEXT_DOUBLE_HEIGHT),
    encodeUtf8Bytes(`${sanitizeForEscPosAscii(config.headerEnglish || 'PAANAGAM CAFE')}\n`),
    new Uint8Array(ESC_POS.TEXT_NORMAL),
    new Uint8Array(ESC_POS.BOLD_OFF),
    new Uint8Array(ESC_POS.ALIGN_LEFT),
    encodeUtf8Bytes(lines.map((l) => sanitizeForEscPosAscii(l)).join('\n') + '\n'),
    encodeAutoCutCommands(autoCut, autoCutMode, feedLines),
  ]);
}

export function renderThermalSlipPreviewText(
  sale: Sale | null,
  config: ReceiptPrinterConfig,
  language: ReceiptLanguage = 'bilingual'
): string {
  if (sale) {
    return formatThermalReceiptLines(sale, config, language).join('\n');
  }
  const cols = getPaperColumnWidth(config.paperWidthMm);
  const divider = '-'.repeat(cols);
  const doubleDivider = '='.repeat(cols);
  const density = clampPrintDensity(config.printDensity ?? 4);
  const autoCut = config.autoCut !== false;
  const autoCutMode: ThermalAutoCutMode = config.autoCutMode === 'FULL' ? 'FULL' : 'PARTIAL';

  return [
    centerLine((config.headerEnglish || 'PAANAGAM CAFE').toUpperCase(), cols),
    config.headerTamil ? centerLine(config.headerTamil, cols) : '',
    centerLine('Valayapatty, Namakkal', cols),
    config.gstin ? centerLine(`GSTIN: ${config.gstin}`, cols) : '',
    doubleDivider,
    padLeftRight('Bill: PB-SAMPLE-001', 'Sample Preview', cols),
    padLeftRight(`Mode: ${config.connectionType}`, `${config.paperWidthMm}mm`, cols),
    divider,
    padLeftRight('Filter Coffee x2', 'Rs.40.00', cols),
    padLeftRight('Karupatti Paanagam x1', 'Rs.35.00', cols),
    divider,
    padLeftRight('GRAND TOTAL', 'Rs.75.00', cols),
    doubleDivider,
    padLeftRight('Density', `${density}/8 (${PRINT_DENSITY_LABELS[density]?.label || 'Standard'})`, cols),
    padLeftRight('Cutter', autoCut ? `${autoCutMode} AUTO-CUT` : 'MANUAL TEAR', cols),
    divider,
    centerLine(config.footerNote || 'Thank you · நன்றி', cols),
  ]
    .filter(Boolean)
    .join('\n');
}

export function loadLocalPrinterConfig(outletId: string): Partial<ReceiptPrinterConfig> | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_PRINTER_CONFIG_KEY_PREFIX}${outletId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Partial<ReceiptPrinterConfig>) : null;
  } catch {
    return null;
  }
}

export function saveLocalPrinterConfig(outletId: string, config: ReceiptPrinterConfig): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(`${LOCAL_PRINTER_CONFIG_KEY_PREFIX}${outletId}`, JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}

export function detectThermalHardwareCapabilities(): ThermalHardwareCapabilities {
  if (typeof window === 'undefined') {
    return {
      androidNativeBridge: false,
      webSerialSupported: false,
      webUsbSupported: false,
      bluetoothClassicAvailable: false,
      usbSerialAvailable: false,
      platformSummary: 'Server / Non-Browser Environment',
    };
  }
  const bridge = window.AndroidThermalPrinter || window.PaanagamAndroidPosPrinter;
  const androidNativeBridge = Boolean(bridge && typeof bridge.printRawBase64 === 'function');
  const webSerialSupported = typeof navigator !== 'undefined' && 'serial' in navigator;
  const webUsbSupported = typeof navigator !== 'undefined' && 'usb' in navigator;
  const bluetoothClassicAvailable = androidNativeBridge || webSerialSupported;
  const usbSerialAvailable = androidNativeBridge || webSerialSupported || webUsbSupported;

  let platformSummary = 'Browser Print Only (No Serial/USB or Android Bridge detected)';
  if (androidNativeBridge) {
    platformSummary = 'Android POS Native Bridge (Bluetooth Classic SPP + USB Serial Host)';
  } else if (webSerialSupported && webUsbSupported) {
    platformSummary = 'Web Serial + WebUSB Hardware Mode (Chrome / Android / Desktop POS)';
  } else if (webSerialSupported) {
    platformSummary = 'Web Serial Hardware Mode (USB Serial & Bluetooth RFCOMM)';
  } else if (webUsbSupported) {
    platformSummary = 'WebUSB Direct Printer Mode';
  }

  return {
    androidNativeBridge,
    webSerialSupported,
    webUsbSupported,
    bluetoothClassicAvailable,
    usbSerialAvailable,
    platformSummary,
  };
}

/** Browser print fallback formatted for exact 58mm or 80mm thermal paper */
export function printViaBrowserThermalIframe(
  textContent: string,
  paperWidthMm: 58 | 80
): Promise<{ ok: boolean; error?: string }> {
  if (typeof document === 'undefined') {
    return Promise.resolve({ ok: false, error: 'Browser print requires a DOM window.' });
  }
  return new Promise((resolve) => {
    const widthCss = paperWidthMm === 58 ? '58mm' : '80mm';
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');
    const escaped = textContent
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    iframe.srcdoc = `<!doctype html><html><head><style>@page{margin:0;size:${widthCss} auto;}body{font-family:'Courier New',monospace;white-space:pre-wrap;padding:6px;font-size:11px;line-height:1.3;width:${widthCss};margin:0;color:#000;}</style></head><body>${escaped}</body></html>`;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        resolve({ ok: true });
      } catch (err: any) {
        resolve({ ok: false, error: err?.message || 'Browser print dialog failed.' });
      } finally {
        setTimeout(() => iframe.remove(), 1500);
      }
    };
  });
}

type StateListener = (state: ThermalPrinterState) => void;

interface SerialPortLike {
  readable: unknown;
  writable: WritableStream<Uint8Array> | null;
  getInfo?: () => { usbVendorId?: number; usbProductId?: number; bluetoothServiceClassId?: string };
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
}

interface UsbDeviceLike {
  vendorId: number;
  productId: number;
  productName?: string;
  manufacturerName?: string;
  opened: boolean;
  configuration: {
    interfaces: Array<{
      interfaceNumber: number;
      alternate: {
        interfaceClass: number;
        endpoints: Array<{ endpointNumber: number; direction: 'in' | 'out'; type: string }>;
      };
    }>;
  } | null;
  open: () => Promise<void>;
  close: () => Promise<void>;
  selectConfiguration: (configurationValue: number) => Promise<void>;
  claimInterface: (interfaceNumber: number) => Promise<void>;
  transferOut: (endpointNumber: number, data: BufferSource) => Promise<{ bytesWritten: number; status: string }>;
}

export class ThermalPrinterManager {
  private state: ThermalPrinterState = {
    status: 'disconnected',
    activeTransport: null,
    connectedDeviceLabel: null,
    connectedAddressOrPort: null,
    lastPrintedAt: null,
    lastBytesWritten: null,
    lastError: null,
    pairedBluetoothDevices: [],
    usbSerialDevices: [],
  };

  private listeners = new Set<StateListener>();
  private activeSerialPort: SerialPortLike | null = null;
  private activeSerialBaud: ThermalUsbBaudRate = 9600;
  private activeUsbDevice: UsbDeviceLike | null = null;
  private activeUsbOutEndpoint: number | null = null;

  private getBridge(): AndroidThermalPrinterBridgeInterface | null {
    if (typeof window === 'undefined') return null;
    return window.AndroidThermalPrinter || window.PaanagamAndroidPosPrinter || null;
  }

  private setState(patch: Partial<ThermalPrinterState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      try {
        listener(this.state);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  getState(): ThermalPrinterState {
    return this.state;
  }

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Lists paired Bluetooth Classic printers via Android Native Bridge. */
  async discoverBluetoothPrinters(): Promise<PairedBluetoothPrinter[]> {
    const bridge = this.getBridge();
    if (bridge?.listPairedBluetoothPrinters) {
      try {
        const raw = bridge.listPairedBluetoothPrinters();
        const parsed = JSON.parse(raw);
        const devices: PairedBluetoothPrinter[] = Array.isArray(parsed)
          ? parsed
              .filter((d: any) => d && typeof d.address === 'string')
              .map((d: any) => ({
                name: String(d.name || 'Bluetooth Thermal Printer'),
                address: String(d.address).toUpperCase(),
                bonded: d.bonded !== false,
              }))
          : [];
        this.setState({ pairedBluetoothDevices: devices, lastError: null });
        return devices;
      } catch (err: any) {
        this.setState({ lastError: err?.message || 'Unable to read paired Bluetooth printers from Android bridge.' });
        return [];
      }
    }
    this.setState({
      pairedBluetoothDevices: [],
      lastError:
        'Android Bluetooth Classic bridge not detected in this browser. Open in the Paanagam Android POS app or use Chrome Web Serial (RFCOMM) / USB Serial.',
    });
    return [];
  }

  /** Lists attached USB Serial / USB ESC/POS printers via Android USB Host or Web Serial/WebUSB. */
  async discoverUsbSerialPrinters(): Promise<UsbSerialPrinterInfo[]> {
    const bridge = this.getBridge();
    if (bridge?.listUsbSerialPrinters) {
      try {
        const raw = bridge.listUsbSerialPrinters();
        const parsed = JSON.parse(raw);
        const devices: UsbSerialPrinterInfo[] = Array.isArray(parsed)
          ? parsed.map((d: any) => ({
              deviceName: String(d.deviceName || d.productName || 'USB Thermal Printer'),
              vendorId: Number(d.vendorId || 0),
              productId: Number(d.productId || 0),
              manufacturerName: d.manufacturerName ? String(d.manufacturerName) : undefined,
              productName: d.productName ? String(d.productName) : undefined,
            }))
          : [];
        this.setState({ usbSerialDevices: devices, lastError: null });
        return devices;
      } catch (err: any) {
        this.setState({ lastError: err?.message || 'Unable to enumerate Android USB serial devices.' });
        return [];
      }
    }

    const found: UsbSerialPrinterInfo[] = [];
    const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
    if (nav?.serial?.getPorts) {
      try {
        const ports: SerialPortLike[] = await nav.serial.getPorts();
        for (const p of ports) {
          const info = p.getInfo?.() || {};
          if (info.usbVendorId || info.usbProductId) {
            found.push({
              deviceName: `USB Serial (VID 0x${(info.usbVendorId || 0).toString(16).toUpperCase()} : PID 0x${(info.usbProductId || 0).toString(16).toUpperCase()})`,
              vendorId: info.usbVendorId || 0,
              productId: info.usbProductId || 0,
            });
          }
        }
      } catch {
        // ignore permission-ungranted ports
      }
    }
    this.setState({ usbSerialDevices: found });
    return found;
  }

  /** Connects to a Bluetooth Classic SPP thermal printer (Android Native Bridge or Web Serial RFCOMM). */
  async connectBluetooth(params: { macAddress?: string; deviceName?: string }): Promise<{ ok: boolean; error?: string; address?: string; deviceName?: string }> {
    const mac = String(params.macAddress || '').trim().toUpperCase();
    this.setState({ status: 'connecting', lastError: null });

    const bridge = this.getBridge();
    if (bridge?.connectBluetooth) {
      if (!mac) {
        const err = 'Select a paired Bluetooth printer or enter its Bluetooth MAC address (AA:BB:CC:DD:EE:FF).';
        this.setState({ status: 'error', lastError: err });
        return { ok: false, error: err };
      }
      try {
        const raw = bridge.connectBluetooth(mac);
        const res = JSON.parse(raw);
        if (!res?.ok) {
          const err = String(res?.error || `Bluetooth connection failed for ${mac}.`);
          this.setState({ status: 'error', lastError: err });
          return { ok: false, error: err };
        }
        const label = String(res.deviceName || params.deviceName || `BT Printer (${mac})`);
        this.setState({
          status: 'connected',
          activeTransport: 'BLUETOOTH_CLASSIC',
          connectedDeviceLabel: label,
          connectedAddressOrPort: mac,
          lastError: null,
        });
        return { ok: true, address: mac, deviceName: label };
      } catch (err: any) {
        const msg = err?.message || 'Android Bluetooth Classic connection error.';
        this.setState({ status: 'error', lastError: msg });
        return { ok: false, error: msg };
      }
    }

    // Chromium Web Serial Bluetooth RFCOMM SPP fallback (Chrome 117+ on Android/Desktop)
    const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
    if (nav?.serial?.requestPort) {
      try {
        const port: SerialPortLike = await nav.serial.requestPort({
          filters: [{ bluetoothServiceClassId: BLUETOOTH_SPP_UUID }],
        });
        await port.open({ baudRate: 9600 });
        this.activeSerialPort = port;
        this.activeSerialBaud = 9600;
        const label = params.deviceName || (mac ? `BT SPP (${mac})` : 'Bluetooth Classic SPP Printer');
        this.setState({
          status: 'connected',
          activeTransport: 'BLUETOOTH_CLASSIC',
          connectedDeviceLabel: label,
          connectedAddressOrPort: mac || BLUETOOTH_SPP_UUID,
          lastError: null,
        });
        return { ok: true, address: mac || BLUETOOTH_SPP_UUID, deviceName: label };
      } catch (err: any) {
        const msg =
          err?.name === 'NotFoundError'
            ? 'No Bluetooth SPP thermal printer selected.'
            : err?.message || 'Bluetooth Classic SPP connection failed in browser.';
        this.setState({ status: 'error', lastError: msg });
        return { ok: false, error: msg };
      }
    }

    const msg =
      'Bluetooth Classic SPP requires the Paanagam Android POS app (AndroidThermalPrinter bridge) or Chrome with Web Serial Bluetooth RFCOMM support.';
    this.setState({ status: 'error', lastError: msg });
    return { ok: false, error: msg };
  }

  /** Connects to a USB Serial or USB ESC/POS thermal printer via Android USB Host, Web Serial, or WebUSB. */
  async connectUsbSerial(params: {
    vendorId?: number | null;
    productId?: number | null;
    baudRate?: ThermalUsbBaudRate;
  }): Promise<{ ok: boolean; error?: string; vendorId?: number; productId?: number; deviceName?: string }> {
    const baudRate: ThermalUsbBaudRate = params.baudRate || 9600;
    this.setState({ status: 'connecting', lastError: null });

    const bridge = this.getBridge();
    if (bridge?.connectUsbSerial) {
      try {
        const raw = bridge.connectUsbSerial(params.vendorId || 0, params.productId || 0, baudRate);
        const res = JSON.parse(raw);
        if (!res?.ok) {
          const err = String(res?.error || 'Android USB Serial printer connection failed.');
          this.setState({ status: 'error', lastError: err });
          return { ok: false, error: err };
        }
        const label = String(res.deviceName || 'Android USB Serial Printer');
        const vid = Number(res.vendorId ?? params.vendorId ?? 0);
        const pid = Number(res.productId ?? params.productId ?? 0);
        this.setState({
          status: 'connected',
          activeTransport: 'USB_SERIAL',
          connectedDeviceLabel: label,
          connectedAddressOrPort: `USB ${vid ? `0x${vid.toString(16).toUpperCase()}:0x${pid.toString(16).toUpperCase()}` : 'OTG'} @ ${baudRate} baud`,
          lastError: null,
        });
        return { ok: true, vendorId: vid, productId: pid, deviceName: label };
      } catch (err: any) {
        const msg = err?.message || 'Android USB Serial connection error.';
        this.setState({ status: 'error', lastError: msg });
        return { ok: false, error: msg };
      }
    }

    const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
    if (nav?.serial?.requestPort) {
      try {
        const filters =
          params.vendorId && params.productId
            ? [{ usbVendorId: params.vendorId, usbProductId: params.productId }]
            : [];
        const port: SerialPortLike = await nav.serial.requestPort(filters.length ? { filters } : undefined);
        await port.open({ baudRate });
        const info = port.getInfo?.() || {};
        this.activeSerialPort = port;
        this.activeSerialBaud = baudRate;
        const vid = info.usbVendorId ?? params.vendorId ?? 0;
        const pid = info.usbProductId ?? params.productId ?? 0;
        const label = vid
          ? `USB Serial Printer (0x${vid.toString(16).toUpperCase()}:0x${pid.toString(16).toUpperCase()})`
          : 'USB Serial Thermal Printer';
        this.setState({
          status: 'connected',
          activeTransport: 'USB_SERIAL',
          connectedDeviceLabel: label,
          connectedAddressOrPort: `${baudRate} baud`,
          lastError: null,
        });
        return { ok: true, vendorId: vid || undefined, productId: pid || undefined, deviceName: label };
      } catch (err: any) {
        // If user didn't cancel and WebUSB is available, try WebUSB direct printer class (0x07)
        if (err?.name === 'NotFoundError' || !nav?.usb?.requestDevice) {
          const msg =
            err?.name === 'NotFoundError'
              ? 'No USB serial printer port was selected.'
              : err?.message || 'Unable to open USB serial port.';
          this.setState({ status: 'error', lastError: msg });
          return { ok: false, error: msg };
        }
      }
    }

    if (nav?.usb?.requestDevice) {
      try {
        const device: UsbDeviceLike = await nav.usb.requestDevice({
          filters:
            params.vendorId && params.productId
              ? [{ vendorId: params.vendorId, productId: params.productId }]
              : [{ classCode: 7 }], // USB Printer Class 0x07
        });
        await device.open();
        if (!device.configuration) {
          await device.selectConfiguration(1);
        }
        let outEndpoint: number | null = null;
        for (const iface of device.configuration?.interfaces || []) {
          const ep = iface.alternate.endpoints.find((e) => e.direction === 'out' && e.type === 'bulk');
          if (ep) {
            await device.claimInterface(iface.interfaceNumber);
            outEndpoint = ep.endpointNumber;
            break;
          }
        }
        if (outEndpoint == null) {
          await device.close();
          throw new Error('Selected USB device has no bulk-out thermal printer endpoint.');
        }
        this.activeUsbDevice = device;
        this.activeUsbOutEndpoint = outEndpoint;
        const label = device.productName || `USB ESC/POS Printer (0x${device.vendorId.toString(16).toUpperCase()})`;
        this.setState({
          status: 'connected',
          activeTransport: 'USB_SERIAL',
          connectedDeviceLabel: label,
          connectedAddressOrPort: `WebUSB 0x${device.vendorId.toString(16).toUpperCase()}:0x${device.productId.toString(16).toUpperCase()}`,
          lastError: null,
        });
        return { ok: true, vendorId: device.vendorId, productId: device.productId, deviceName: label };
      } catch (err: any) {
        const msg =
          err?.name === 'NotFoundError'
            ? 'No USB thermal printer selected.'
            : err?.message || 'WebUSB printer connection failed.';
        this.setState({ status: 'error', lastError: msg });
        return { ok: false, error: msg };
      }
    }

    const msg =
      'USB Serial requires the Paanagam Android POS app (USB Host OTG) or a Chromium browser supporting Web Serial / WebUSB.';
    this.setState({ status: 'error', lastError: msg });
    return { ok: false, error: msg };
  }

  async disconnect(): Promise<void> {
    const bridge = this.getBridge();
    try {
      if (this.state.activeTransport === 'BLUETOOTH_CLASSIC') {
        bridge?.disconnectBluetooth?.();
      } else if (this.state.activeTransport === 'USB_SERIAL') {
        bridge?.disconnectUsbSerial?.();
      }
    } catch {
      // ignore disconnect errors
    }
    if (this.activeSerialPort) {
      try {
        await this.activeSerialPort.close();
      } catch {
        // ignore close error
      }
      this.activeSerialPort = null;
    }
    if (this.activeUsbDevice) {
      try {
        await this.activeUsbDevice.close();
      } catch {
        // ignore close error
      }
      this.activeUsbDevice = null;
      this.activeUsbOutEndpoint = null;
    }
    this.setState({
      status: 'disconnected',
      activeTransport: null,
      connectedDeviceLabel: null,
      connectedAddressOrPort: null,
      lastError: null,
    });
  }

  /** Writes raw ESC/POS bytes to the connected Bluetooth Classic or USB Serial hardware transport. */
  async writeEscPosBytes(
    bytes: Uint8Array,
    transport: 'BLUETOOTH_CLASSIC' | 'USB_SERIAL',
    config?: Partial<ReceiptPrinterConfig>
  ): Promise<{ ok: boolean; bytesWritten: number; deviceName: string; error?: string }> {
    this.setState({ status: 'printing', lastError: null });

    const bridge = this.getBridge();
    if (bridge?.printRawBase64) {
      try {
        // Auto-connect via native Android bridge if target MAC/USB configured and not yet connected
        if (this.state.status !== 'connected' || this.state.activeTransport !== transport) {
          if (transport === 'BLUETOOTH_CLASSIC' && config?.bluetoothDeviceAddress) {
            const conn = await this.connectBluetooth({
              macAddress: config.bluetoothDeviceAddress,
              deviceName: config.bluetoothDeviceName || config.printerName,
            });
            if (!conn.ok) return { ok: false, bytesWritten: 0, deviceName: '', error: conn.error };
          } else if (transport === 'USB_SERIAL') {
            const conn = await this.connectUsbSerial({
              vendorId: config?.usbVendorId,
              productId: config?.usbProductId,
              baudRate: config?.usbBaudRate,
            });
            if (!conn.ok) return { ok: false, bytesWritten: 0, deviceName: '', error: conn.error };
          }
        }
        const b64 = uint8ArrayToBase64(bytes);
        const raw = bridge.printRawBase64(transport, b64);
        const res = JSON.parse(raw);
        if (!res?.ok) {
          const err = String(res?.error || `Android ${transport} print failed.`);
          this.setState({ status: 'error', lastError: err });
          return { ok: false, bytesWritten: 0, deviceName: this.state.connectedDeviceLabel || transport, error: err };
        }
        const now = new Date().toISOString();
        const written = Number(res.bytesWritten || bytes.length);
        const deviceName = String(res.deviceName || this.state.connectedDeviceLabel || config?.printerName || transport);
        this.setState({
          status: 'connected',
          activeTransport: transport,
          connectedDeviceLabel: deviceName,
          lastPrintedAt: now,
          lastBytesWritten: written,
          lastError: null,
        });
        return { ok: true, bytesWritten: written, deviceName };
      } catch (err: any) {
        const msg = err?.message || `Android ${transport} write failed.`;
        this.setState({ status: 'error', lastError: msg });
        return { ok: false, bytesWritten: 0, deviceName: this.state.connectedDeviceLabel || transport, error: msg };
      }
    }

    // Active Web Serial port write (chunked 512 bytes to prevent thermal printer buffer overflow)
    if (this.activeSerialPort?.writable) {
      const writer = this.activeSerialPort.writable.getWriter();
      try {
        const chunkSize = 512;
        for (let offset = 0; offset < bytes.length; offset += chunkSize) {
          await writer.write(bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
          if (offset + chunkSize < bytes.length) {
            await new Promise((r) => setTimeout(r, 15));
          }
        }
        const now = new Date().toISOString();
        const deviceName = this.state.connectedDeviceLabel || 'Web Serial Thermal Printer';
        this.setState({
          status: 'connected',
          lastPrintedAt: now,
          lastBytesWritten: bytes.length,
          lastError: null,
        });
        return { ok: true, bytesWritten: bytes.length, deviceName };
      } catch (err: any) {
        const msg = err?.message || 'Serial write failed. Check cable or Bluetooth link.';
        this.setState({ status: 'error', lastError: msg });
        return { ok: false, bytesWritten: 0, deviceName: this.state.connectedDeviceLabel || transport, error: msg };
      } finally {
        writer.releaseLock();
      }
    }

    // Active WebUSB bulk transfer write
    if (this.activeUsbDevice && this.activeUsbOutEndpoint != null) {
      try {
        const copy = new Uint8Array(bytes.length);
        copy.set(bytes);
        const res = await this.activeUsbDevice.transferOut(this.activeUsbOutEndpoint, copy);
        if (res.status !== 'ok') {
          throw new Error(`USB transfer status: ${res.status}`);
        }
        const now = new Date().toISOString();
        const deviceName = this.state.connectedDeviceLabel || 'WebUSB Thermal Printer';
        this.setState({
          status: 'connected',
          lastPrintedAt: now,
          lastBytesWritten: res.bytesWritten || bytes.length,
          lastError: null,
        });
        return { ok: true, bytesWritten: res.bytesWritten || bytes.length, deviceName };
      } catch (err: any) {
        const msg = err?.message || 'USB bulk transfer failed.';
        this.setState({ status: 'error', lastError: msg });
        return { ok: false, bytesWritten: 0, deviceName: this.state.connectedDeviceLabel || transport, error: msg };
      }
    }

    const notConnectedErr =
      transport === 'BLUETOOTH_CLASSIC'
        ? 'No Bluetooth Classic thermal printer connected. Connect your paired printer in Printer Configuration or the POS header.'
        : 'No USB Serial thermal printer connected. Select your USB printer port in Printer Configuration or the POS header.';
    this.setState({ status: 'disconnected', lastError: notConnectedErr });
    return { ok: false, bytesWritten: 0, deviceName: config?.printerName || transport, error: notConnectedErr };
  }

  /**
   * Prints a committed Canonical POS Sale receipt slip using configured transport
   * (Bluetooth Classic, USB Serial, or Browser Print fallback).
   */
  async printSaleReceipt(
    sale: Sale,
    config: ReceiptPrinterConfig,
    language: ReceiptLanguage = 'bilingual',
    options?: { allowBrowserFallback?: boolean }
  ): Promise<ThermalPrintResult> {
    const now = new Date().toISOString();
    const transport: ThermalConnectionType =
      config.connectionType === 'USB_ESC_POS' ? 'USB_SERIAL' : config.connectionType;

    if (transport === 'BROWSER_PRINT') {
      const text = formatThermalReceiptLines(sale, config, language).join('\n');
      const res = await printViaBrowserThermalIframe(text, config.paperWidthMm);
      return {
        ok: res.ok,
        transportUsed: 'BROWSER_PRINT',
        bytesWritten: new TextEncoder().encode(text).length,
        deviceName: config.printerName || 'Browser Thermal Print',
        fallbackUsed: false,
        error: res.error,
        printedAt: now,
      };
    }

    const escPosBytes = buildSaleReceiptEscPosBytes(sale, config, language);
    const hwTransport = transport === 'USB_SERIAL' ? 'USB_SERIAL' : 'BLUETOOTH_CLASSIC';
    const hwRes = await this.writeEscPosBytes(escPosBytes, hwTransport, config);
    if (hwRes.ok) {
      return {
        ok: true,
        transportUsed: hwTransport,
        bytesWritten: hwRes.bytesWritten,
        deviceName: hwRes.deviceName,
        fallbackUsed: false,
        printedAt: now,
      };
    }

    if (options?.allowBrowserFallback) {
      const text = formatThermalReceiptLines(sale, config, language).join('\n');
      const fb = await printViaBrowserThermalIframe(text, config.paperWidthMm);
      return {
        ok: fb.ok,
        transportUsed: 'BROWSER_PRINT',
        bytesWritten: new TextEncoder().encode(text).length,
        deviceName: 'Browser Thermal Fallback',
        fallbackUsed: true,
        error: fb.ok ? hwRes.error : fb.error,
        printedAt: now,
      };
    }

    return {
      ok: false,
      transportUsed: hwTransport,
      bytesWritten: 0,
      deviceName: hwRes.deviceName || config.printerName,
      fallbackUsed: false,
      error: hwRes.error,
      printedAt: now,
    };
  }

  /** Sends a diagnostic ESC/POS test slip to verify hardware mode, density, paper width, and auto-cut. */
  async printTestSlip(
    config: ReceiptPrinterConfig,
    options?: { allowBrowserFallback?: boolean }
  ): Promise<ThermalPrintResult> {
    const now = new Date().toISOString();
    const transport: ThermalConnectionType =
      config.connectionType === 'USB_ESC_POS' ? 'USB_SERIAL' : config.connectionType;

    if (transport === 'BROWSER_PRINT') {
      const text = renderThermalSlipPreviewText(null, config, 'bilingual');
      const res = await printViaBrowserThermalIframe(text, config.paperWidthMm);
      return {
        ok: res.ok,
        transportUsed: 'BROWSER_PRINT',
        bytesWritten: new TextEncoder().encode(text).length,
        deviceName: config.printerName || 'Browser Thermal Print',
        fallbackUsed: false,
        error: res.error,
        printedAt: now,
      };
    }

    const escPosBytes = buildTestSlipEscPosBytes(config);
    const hwTransport = transport === 'USB_SERIAL' ? 'USB_SERIAL' : 'BLUETOOTH_CLASSIC';
    const hwRes = await this.writeEscPosBytes(escPosBytes, hwTransport, config);
    if (hwRes.ok) {
      return {
        ok: true,
        transportUsed: hwTransport,
        bytesWritten: hwRes.bytesWritten,
        deviceName: hwRes.deviceName,
        fallbackUsed: false,
        printedAt: now,
      };
    }

    if (options?.allowBrowserFallback) {
      const text = renderThermalSlipPreviewText(null, config, 'bilingual');
      const fb = await printViaBrowserThermalIframe(text, config.paperWidthMm);
      return {
        ok: fb.ok,
        transportUsed: 'BROWSER_PRINT',
        bytesWritten: new TextEncoder().encode(text).length,
        deviceName: 'Browser Thermal Fallback',
        fallbackUsed: true,
        error: fb.ok ? hwRes.error : fb.error,
        printedAt: now,
      };
    }

    return {
      ok: false,
      transportUsed: hwTransport,
      bytesWritten: 0,
      deviceName: hwRes.deviceName || config.printerName,
      fallbackUsed: false,
      error: hwRes.error,
      printedAt: now,
    };
  }
}

export const thermalPrinter = new ThermalPrinterManager();
