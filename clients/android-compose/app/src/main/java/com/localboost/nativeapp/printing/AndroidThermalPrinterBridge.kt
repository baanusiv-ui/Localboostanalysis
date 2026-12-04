package com.localboost.nativeapp.printing

import android.content.Context
import android.webkit.JavascriptInterface

/**
 * WebView @JavascriptInterface bridge exposed as `window.AndroidThermalPrinter`
 * so the web CanonicalPosBillingModule & Printer Configuration panel can pair
 * and print raw ESC/POS slips over Bluetooth Classic SPP or USB Serial on Android POS tablets.
 */
class AndroidThermalPrinterBridge(context: Context) {

    private val manager = ThermalPrinterManager(context.applicationContext)

    @JavascriptInterface
    fun getCapabilities(): String = manager.getCapabilitiesJson()

    @JavascriptInterface
    fun listPairedBluetoothPrinters(): String = manager.listPairedBluetoothPrintersJson()

    @JavascriptInterface
    fun listUsbSerialPrinters(): String = manager.listUsbSerialPrintersJson()

    @JavascriptInterface
    fun connectBluetooth(macAddress: String): String = manager.connectBluetooth(macAddress).toString()

    @JavascriptInterface
    fun disconnectBluetooth(): String = manager.disconnectBluetooth().toString()

    @JavascriptInterface
    fun connectUsbSerial(vendorId: Int, productId: Int, baudRate: Int): String =
        manager.connectUsbSerial(vendorId, productId, baudRate).toString()

    @JavascriptInterface
    fun disconnectUsbSerial(): String = manager.disconnectUsbSerial().toString()

    @JavascriptInterface
    fun printRawBase64(transport: String, base64Payload: String): String =
        manager.printRawBase64(transport, base64Payload).toString()
}
