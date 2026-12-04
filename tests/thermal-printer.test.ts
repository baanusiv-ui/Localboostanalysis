import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ESC_POS,
  ThermalPrinterManager,
  buildSaleReceiptEscPosBytes,
  buildTestSlipEscPosBytes,
  encodeAutoCutCommands,
  encodeDensityCommands,
  formatThermalReceiptLines,
  renderThermalSlipPreviewText,
} from '../src/lib/thermal-printer.ts';
import {
  DEFAULT_PRINTER,
  getPrinterConfig,
  savePrinter,
} from '../src/services/pbos-pos-service.ts';
import { createInMemoryPbosAdapter } from '../src/services/pbos-firestore-store.ts';
import type { ReceiptPrinterConfig, Sale } from '../src/domain/pos/types/domain.ts';

function sampleSale(overrides?: Partial<Sale>): Sale {
  return {
    id: 'sale_101',
    txId: 'pos_tx_101',
    billNumber: 'PB-2026-0042',
    branchId: 'valayapatty-main',
    shiftId: 'shift_01',
    cashierUid: 'cashier_1',
    cashierName: 'Priya',
    orderType: 'DINE_IN',
    tableNumber: 'T-04',
    items: [
      {
        productId: 'p_coffee',
        name: 'Traditional Filter Coffee',
        tamilName: 'பில்டர் காபி',
        qty: 2,
        unitPricePaise: 2000,
        modifierNames: ['Less Sugar'],
        modifierIds: ['mod_less_sugar'],
        modifierTotalPaise: 0,
        taxRatePercent: 5,
        taxPaise: 190,
        lineTotalPaise: 4000,
        sizeVariant: 'REGULAR',
        fifoCostPaise: 0,
        department: 'BEVERAGE',
      },
    ],
    subtotalPaise: 4000,
    discountPaise: 0,
    taxPaise: 190,
    totalPaise: 4000,
    cogsPaise: 0,
    paymentMethod: 'CASH',
    paymentSplits: [{ method: 'CASH', amountPaise: 4000 }],
    paymentStatus: 'PAID',
    kdsStatus: 'NEW',
    createdAt: '2026-11-29T10:30:00.000Z',
    ...overrides,
  };
}

function containsSequence(haystack: Uint8Array, needle: ArrayLike<number>): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let i = 0; i <= haystack.length - needle.length; i++) {
    let ok = true;
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

test('1. ESC/POS encoder emits print density, auto-cut (partial/full/disabled), and cash drawer kick bytes accurately', () => {
  const lightDensity = encodeDensityCommands(1);
  const darkDensity = encodeDensityCommands(8);
  assert.equal(lightDensity[0], ESC_POS.ESC);
  assert.equal(lightDensity[1], 0x37);
  assert.ok(darkDensity[3] > lightDensity[3], 'Darker density must increase heating time byte');
  assert.equal(darkDensity[5], ESC_POS.DC2);
  assert.equal(darkDensity[6], 0x23);

  const partialCut = encodeAutoCutCommands(true, 'PARTIAL', 4);
  assert.ok(containsSequence(partialCut, [ESC_POS.ESC, 0x64, 4]), 'Should feed 4 lines');
  assert.ok(containsSequence(partialCut, ESC_POS.CUT_PARTIAL), 'Should emit GS V 66 0 partial cut');

  const fullCut = encodeAutoCutCommands(true, 'FULL', 2);
  assert.ok(containsSequence(fullCut, [ESC_POS.ESC, 0x64, 2]), 'Should feed 2 lines');
  assert.ok(containsSequence(fullCut, ESC_POS.CUT_FULL), 'Should emit GS V 0 full cut');

  const noCut = encodeAutoCutCommands(false, 'FULL', 3);
  assert.ok(containsSequence(noCut, [ESC_POS.ESC, 0x64, 3]), 'Should still feed lines for manual tear');
  assert.equal(containsSequence(noCut, ESC_POS.CUT_FULL), false, 'Must not emit cut bytes when autoCut is false');
  assert.equal(containsSequence(noCut, ESC_POS.CUT_PARTIAL), false, 'Must not emit partial cut when autoCut is false');

  const cfg: ReceiptPrinterConfig = {
    ...DEFAULT_PRINTER,
    connectionType: 'BLUETOOTH_CLASSIC',
    paperWidthMm: 80,
    printDensity: 6,
    autoCut: true,
    autoCutMode: 'FULL',
    feedLinesBeforeCut: 4,
    kickCashDrawer: true,
  };
  const cashBytes = buildSaleReceiptEscPosBytes(sampleSale({ paymentMethod: 'CASH' }), cfg, 'en');
  assert.ok(containsSequence(cashBytes, ESC_POS.INIT));
  assert.ok(containsSequence(cashBytes, encodeDensityCommands(6)));
  assert.ok(containsSequence(cashBytes, ESC_POS.CASH_DRAWER_KICK), 'Cash sale with kickCashDrawer enabled emits ESC p kick');
  assert.ok(containsSequence(cashBytes, ESC_POS.CUT_FULL));

  const upiBytes = buildSaleReceiptEscPosBytes(
    sampleSale({ paymentMethod: 'UPI', paymentSplits: [{ method: 'UPI', amountPaise: 4000 }] }),
    cfg,
    'en'
  );
  assert.equal(
    containsSequence(upiBytes, ESC_POS.CASH_DRAWER_KICK),
    false,
    'UPI-only sale must not kick cash drawer'
  );
});

test('2. Receipt slip formatter respects 58mm (32-col) and 80mm (48-col) paper widths and builds test slip bytes', () => {
  const sale = sampleSale();
  const lines58 = formatThermalReceiptLines(sale, { ...DEFAULT_PRINTER, paperWidthMm: 58 }, 'en');
  const lines80 = formatThermalReceiptLines(sale, { ...DEFAULT_PRINTER, paperWidthMm: 80 }, 'en');
  assert.ok(lines58.every((line) => line.length <= 32), '58mm lines should fit within 32 columns');
  assert.ok(lines80.some((line) => line.length === 48), '80mm divider/lines should span 48 columns');
  assert.ok(lines80.join('\n').includes('PB-2026-0042'));
  assert.ok(lines80.join('\n').includes('Rs.40.00'));

  const testSlipBytes = buildTestSlipEscPosBytes({
    ...DEFAULT_PRINTER,
    connectionType: 'USB_SERIAL',
    printDensity: 7,
    autoCut: true,
    autoCutMode: 'PARTIAL',
    usbBaudRate: 115200,
  });
  assert.ok(testSlipBytes.length > 80);
  assert.ok(containsSequence(testSlipBytes, encodeDensityCommands(7)));
  assert.ok(containsSequence(testSlipBytes, ESC_POS.CUT_PARTIAL));

  const preview = renderThermalSlipPreviewText(null, { ...DEFAULT_PRINTER, printDensity: 5, autoCut: false }, 'bilingual');
  assert.ok(preview.includes('5/8'));
  assert.ok(preview.includes('MANUAL TEAR'));
});

test('3. Android Native Bridge supports Bluetooth Classic SPP & USB Serial pairing, connection, and ESC/POS slip printing', async () => {
  const writtenPayloads: Array<{ transport: string; b64: string }> = [];
  const origWindow = (globalThis as any).window;
  (globalThis as any).window = {
    AndroidThermalPrinter: {
      listPairedBluetoothPrinters: () =>
        JSON.stringify([{ name: 'Rongta RPP02N', address: 'DC:0D:30:8A:1F:44', bonded: true }]),
      listUsbSerialPrinters: () =>
        JSON.stringify([{ deviceName: 'Epson TM-T82 USB', vendorId: 1208, productId: 3605 }]),
      connectBluetooth: (mac: string) =>
        JSON.stringify({ ok: true, deviceName: 'Rongta RPP02N', address: mac }),
      disconnectBluetooth: () => JSON.stringify({ ok: true }),
      connectUsbSerial: (vid: number, pid: number, baud: number) =>
        JSON.stringify({ ok: true, deviceName: 'Epson TM-T82 USB', vendorId: vid, productId: pid, baudRate: baud }),
      disconnectUsbSerial: () => JSON.stringify({ ok: true }),
      printRawBase64: (transport: string, b64: string) => {
        writtenPayloads.push({ transport, b64 });
        const decoded = Buffer.from(b64, 'base64');
        return JSON.stringify({ ok: true, bytesWritten: decoded.length, deviceName: transport });
      },
    },
  };

  try {
    const mgr = new ThermalPrinterManager();
    const btDevices = await mgr.discoverBluetoothPrinters();
    assert.equal(btDevices.length, 1);
    assert.equal(btDevices[0].address, 'DC:0D:30:8A:1F:44');

    const btConn = await mgr.connectBluetooth({ macAddress: 'DC:0D:30:8A:1F:44' });
    assert.equal(btConn.ok, true);
    assert.equal(mgr.getState().status, 'connected');
    assert.equal(mgr.getState().activeTransport, 'BLUETOOTH_CLASSIC');

    const btPrint = await mgr.printSaleReceipt(
      sampleSale(),
      {
        ...DEFAULT_PRINTER,
        connectionType: 'BLUETOOTH_CLASSIC',
        bluetoothDeviceAddress: 'DC:0D:30:8A:1F:44',
        printDensity: 5,
        autoCut: true,
        autoCutMode: 'PARTIAL',
      },
      'en'
    );
    assert.equal(btPrint.ok, true);
    assert.equal(btPrint.transportUsed, 'BLUETOOTH_CLASSIC');
    assert.ok(btPrint.bytesWritten > 100);

    // Switch to USB Serial
    await mgr.disconnect();
    const usbDevices = await mgr.discoverUsbSerialPrinters();
    assert.equal(usbDevices.length, 1);
    const usbConn = await mgr.connectUsbSerial({ vendorId: 1208, productId: 3605, baudRate: 115200 });
    assert.equal(usbConn.ok, true);
    assert.equal(mgr.getState().activeTransport, 'USB_SERIAL');

    const usbPrint = await mgr.printTestSlip({
      ...DEFAULT_PRINTER,
      connectionType: 'USB_SERIAL',
      usbVendorId: 1208,
      usbProductId: 3605,
      usbBaudRate: 115200,
      printDensity: 6,
      autoCut: true,
      autoCutMode: 'FULL',
    });
    assert.equal(usbPrint.ok, true);
    assert.equal(usbPrint.transportUsed, 'USB_SERIAL');
    assert.equal(writtenPayloads.length, 2);
    assert.equal(writtenPayloads[0].transport, 'BLUETOOTH_CLASSIC');
    assert.equal(writtenPayloads[1].transport, 'USB_SERIAL');
  } finally {
    if (origWindow === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = origWindow;
  }
});

test('4. Disconnected hardware never fabricates print success', async () => {
  const mgr = new ThermalPrinterManager();
  const res = await mgr.printSaleReceipt(
    sampleSale(),
    { ...DEFAULT_PRINTER, connectionType: 'BLUETOOTH_CLASSIC' },
    'en'
  );
  assert.equal(res.ok, false);
  assert.equal(res.bytesWritten, 0);
  assert.match(res.error || '', /No Bluetooth Classic thermal printer connected/i);
});

test('5. Backend savePrinter & getPrinterConfig persist Bluetooth/USB, density, and auto-cut and reject invalid payloads', async () => {
  const adapter = createInMemoryPbosAdapter();
  const initial = await getPrinterConfig(adapter, 'valayapatty-main');
  assert.equal(initial.printDensity, 4);
  assert.equal(initial.autoCut, true);

  const savedBt = await savePrinter(adapter, 'valayapatty-main', {
    printerName: 'Counter BT 80mm',
    connectionType: 'BLUETOOTH_CLASSIC',
    paperWidthMm: 80,
    printDensity: 7,
    autoCut: true,
    autoCutMode: 'FULL',
    feedLinesBeforeCut: 5,
    bluetoothDeviceAddress: 'dc:0d:30:8a:1f:44',
    bluetoothDeviceName: 'Rongta RPP02N',
    kickCashDrawer: true,
    autoPrintOnSale: true,
  });
  assert.equal(savedBt.connectionType, 'BLUETOOTH_CLASSIC');
  assert.equal(savedBt.printDensity, 7);
  assert.equal(savedBt.autoCut, true);
  assert.equal(savedBt.autoCutMode, 'FULL');
  assert.equal(savedBt.bluetoothDeviceAddress, 'DC:0D:30:8A:1F:44');
  assert.equal(savedBt.kickCashDrawer, true);

  const savedUsb = await savePrinter(adapter, 'valayapatty-main', {
    printerName: 'Kitchen USB 58mm',
    connectionType: 'USB_SERIAL',
    paperWidthMm: 58,
    printDensity: 3,
    autoCut: false,
    autoCutMode: 'PARTIAL',
    feedLinesBeforeCut: 2,
    usbVendorId: 1208,
    usbProductId: 3605,
    usbBaudRate: 115200,
  });
  assert.equal(savedUsb.connectionType, 'USB_SERIAL');
  assert.equal(savedUsb.paperWidthMm, 58);
  assert.equal(savedUsb.printDensity, 3);
  assert.equal(savedUsb.autoCut, false);
  assert.equal(savedUsb.usbBaudRate, 115200);

  const loaded = await getPrinterConfig(adapter, 'valayapatty-main');
  assert.equal(loaded.connectionType, 'USB_SERIAL');
  assert.equal(loaded.usbBaudRate, 115200);
  assert.equal(loaded.printDensity, 3);
  assert.equal(loaded.autoCut, false);

  await assert.rejects(
    () => savePrinter(adapter, 'valayapatty-main', { ...savedBt, printDensity: 12 }),
    /Print density must be an integer between 1 and 8/i
  );
  await assert.rejects(
    () => savePrinter(adapter, 'valayapatty-main', { ...savedBt, bluetoothDeviceAddress: 'NOT-A-MAC' }),
    /Bluetooth MAC address/i
  );
  await assert.rejects(
    () => savePrinter(adapter, 'valayapatty-main', { ...savedUsb, usbBaudRate: 12345 as any }),
    /USB serial baud rate/i
  );
});
