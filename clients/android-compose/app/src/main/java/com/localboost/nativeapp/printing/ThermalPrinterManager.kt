package com.localboost.nativeapp.printing

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.UUID

/**
 * Native Android POS thermal printer manager supporting:
 * 1. Bluetooth Classic SPP (RFCOMM UUID 00001101-0000-1000-8000-00805F9B34FB)
 * 2. USB Serial / USB ESC-POS Printer Class (0x07) & CDC-ACM serial bulk transfers
 */
class ThermalPrinterManager(private val context: Context) {

    companion object {
        val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
        private const val WRITE_CHUNK_BYTES = 512
        private const val USB_TRANSFER_TIMEOUT_MS = 4000
    }

    private var btSocket: BluetoothSocket? = null
    private var btDeviceName: String? = null

    private var usbConnection: UsbDeviceConnection? = null
    private var usbInterface: UsbInterface? = null
    private var usbOutEndpoint: UsbEndpoint? = null
    private var usbDeviceName: String? = null

    private fun bluetoothAdapter(): BluetoothAdapter? {
        val manager = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        return manager?.adapter
    }

    private fun usbManager(): UsbManager? {
        return context.getSystemService(Context.USB_SERVICE) as? UsbManager
    }

    fun getCapabilitiesJson(): String {
        val btAdapter = bluetoothAdapter()
        val usbMgr = usbManager()
        return JSONObject().apply {
            put("bluetoothSupported", btAdapter != null)
            put("bluetoothEnabled", btAdapter?.isEnabled == true)
            put("usbSerialSupported", usbMgr != null)
            put("usbAttachedCount", usbMgr?.deviceList?.size ?: 0)
        }.toString()
    }

    @SuppressLint("MissingPermission")
    fun listPairedBluetoothPrintersJson(): String {
        val arr = JSONArray()
        val adapter = bluetoothAdapter() ?: return arr.toString()
        val bonded = adapter.bondedDevices ?: emptySet()
        for (device in bonded) {
            arr.put(
                JSONObject().apply {
                    put("name", device.name ?: "Bluetooth Printer")
                    put("address", device.address ?: "")
                    put("bonded", true)
                }
            )
        }
        return arr.toString()
    }

    fun listUsbSerialPrintersJson(): String {
        val arr = JSONArray()
        val manager = usbManager() ?: return arr.toString()
        for (device in manager.deviceList.values) {
            if (isPrinterOrSerialUsbDevice(device)) {
                arr.put(
                    JSONObject().apply {
                        put("deviceName", device.productName ?: device.deviceName)
                        put("vendorId", device.vendorId)
                        put("productId", device.productId)
                        put("manufacturerName", device.manufacturerName ?: "")
                        put("productName", device.productName ?: "")
                    }
                )
            }
        }
        return arr.toString()
    }

    @SuppressLint("MissingPermission")
    @Synchronized
    fun connectBluetooth(macAddress: String): JSONObject {
        disconnectBluetooth()
        val adapter = bluetoothAdapter()
            ?: return errorJson("Bluetooth hardware is unavailable on this Android device.")
        if (!adapter.isEnabled) {
            return errorJson("Bluetooth is turned off. Enable Bluetooth in Android Settings.")
        }
        return try {
            val device = adapter.getRemoteDevice(macAddress.trim().uppercase())
            adapter.cancelDiscovery()
            val socket = device.createRfcommSocketToServiceRecord(SPP_UUID)
            socket.connect()
            btSocket = socket
            btDeviceName = device.name ?: "BT Printer ($macAddress)"
            JSONObject().apply {
                put("ok", true)
                put("deviceName", btDeviceName)
                put("address", device.address)
            }
        } catch (ex: Exception) {
            disconnectBluetooth()
            errorJson(ex.message ?: "Bluetooth Classic RFCOMM connection failed.")
        }
    }

    @Synchronized
    fun disconnectBluetooth(): JSONObject {
        try {
            btSocket?.close()
        } catch (_: IOException) {
            // ignore close exception
        } finally {
            btSocket = null
            btDeviceName = null
        }
        return JSONObject().put("ok", true)
    }

    @Synchronized
    fun connectUsbSerial(vendorId: Int, productId: Int, baudRate: Int): JSONObject {
        disconnectUsbSerial()
        val manager = usbManager()
            ?: return errorJson("Android USB Host service is unavailable on this device.")
        val targetDevice = manager.deviceList.values.firstOrNull { dev ->
            if (vendorId > 0 && productId > 0) {
                dev.vendorId == vendorId && dev.productId == productId
            } else {
                isPrinterOrSerialUsbDevice(dev)
            }
        } ?: return errorJson("No matching USB Serial or ESC/POS thermal printer attached.")

        if (!manager.hasPermission(targetDevice)) {
            return errorJson("USB Host permission not granted for ${targetDevice.productName ?: targetDevice.deviceName}.")
        }

        val (iface, endpoint) = findBulkOutEndpoint(targetDevice)
            ?: return errorJson("Attached USB device does not expose a bulk-out thermal endpoint.")

        val conn = manager.openDevice(targetDevice)
            ?: return errorJson("Failed to open Android USB connection.")

        if (!conn.claimInterface(iface, true)) {
            conn.close()
            return errorJson("Unable to claim USB interface on ${targetDevice.productName ?: targetDevice.deviceName}.")
        }

        // Configure CDC-ACM line coding (baud rate, 8N1) for USB serial adapters
        if (iface.interfaceClass == UsbConstants.USB_CLASS_CDC_DATA ||
            iface.interfaceClass == UsbConstants.USB_CLASS_COMM ||
            iface.interfaceClass == UsbConstants.USB_CLASS_VENDOR_SPEC
        ) {
            val lineCoding = byteArrayOf(
                (baudRate and 0xff).toByte(),
                ((baudRate shr 8) and 0xff).toByte(),
                ((baudRate shr 16) and 0xff).toByte(),
                ((baudRate shr 24) and 0xff).toByte(),
                0x00, // 1 stop bit
                0x00, // no parity
                0x08  // 8 data bits
            )
            conn.controlTransfer(0x21, 0x20, 0, iface.id, lineCoding, lineCoding.size, 1000)
        }

        usbConnection = conn
        usbInterface = iface
        usbOutEndpoint = endpoint
        usbDeviceName = targetDevice.productName ?: targetDevice.deviceName

        return JSONObject().apply {
            put("ok", true)
            put("deviceName", usbDeviceName)
            put("vendorId", targetDevice.vendorId)
            put("productId", targetDevice.productId)
            put("baudRate", baudRate)
        }
    }

    @Synchronized
    fun disconnectUsbSerial(): JSONObject {
        try {
            val iface = usbInterface
            if (iface != null) {
                usbConnection?.releaseInterface(iface)
            }
            usbConnection?.close()
        } catch (_: Exception) {
            // ignore
        } finally {
            usbConnection = null
            usbInterface = null
            usbOutEndpoint = null
            usbDeviceName = null
        }
        return JSONObject().put("ok", true)
    }

    @Synchronized
    fun printRawBase64(transport: String, base64Payload: String): JSONObject {
        val rawBytes = try {
            Base64.decode(base64Payload, Base64.DEFAULT)
        } catch (ex: IllegalArgumentException) {
            return errorJson("Invalid Base64 ESC/POS payload: ${ex.message}")
        }

        return when (transport) {
            "BLUETOOTH_CLASSIC" -> writeBluetoothBytes(rawBytes)
            "USB_SERIAL" -> writeUsbBytes(rawBytes)
            else -> errorJson("Unsupported Android thermal transport: $transport")
        }
    }

    private fun writeBluetoothBytes(bytes: ByteArray): JSONObject {
        val socket = btSocket
        if (socket == null || !socket.isConnected) {
            return errorJson("Bluetooth Classic thermal printer is not connected.")
        }
        return try {
            val out = socket.outputStream
            var offset = 0
            while (offset < bytes.size) {
                val len = minOf(WRITE_CHUNK_BYTES, bytes.size - offset)
                out.write(bytes, offset, len)
                out.flush()
                offset += len
                if (offset < bytes.size) Thread.sleep(15)
            }
            JSONObject().apply {
                put("ok", true)
                put("bytesWritten", bytes.size)
                put("deviceName", btDeviceName ?: "Bluetooth Thermal Printer")
            }
        } catch (ex: Exception) {
            disconnectBluetooth()
            errorJson("Bluetooth print failed: ${ex.message}")
        }
    }

    private fun writeUsbBytes(bytes: ByteArray): JSONObject {
        val conn = usbConnection
        val ep = usbOutEndpoint
        if (conn == null || ep == null) {
            return errorJson("USB Serial thermal printer is not connected.")
        }
        return try {
            var writtenTotal = 0
            var offset = 0
            while (offset < bytes.size) {
                val len = minOf(WRITE_CHUNK_BYTES, bytes.size - offset)
                val chunk = bytes.copyOfRange(offset, offset + len)
                val written = conn.bulkTransfer(ep, chunk, chunk.size, USB_TRANSFER_TIMEOUT_MS)
                if (written < 0) {
                    throw IOException("USB bulkTransfer returned error code $written")
                }
                writtenTotal += written
                offset += len
            }
            JSONObject().apply {
                put("ok", true)
                put("bytesWritten", writtenTotal)
                put("deviceName", usbDeviceName ?: "USB Thermal Printer")
            }
        } catch (ex: Exception) {
            errorJson("USB Serial print failed: ${ex.message}")
        }
    }

    private fun isPrinterOrSerialUsbDevice(device: UsbDevice): Boolean {
        if (device.deviceClass == UsbConstants.USB_CLASS_PRINTER ||
            device.deviceClass == UsbConstants.USB_CLASS_COMM ||
            device.deviceClass == UsbConstants.USB_CLASS_CDC_DATA
        ) {
            return true
        }
        for (i in 0 until device.interfaceCount) {
            val cls = device.getInterface(i).interfaceClass
            if (cls == UsbConstants.USB_CLASS_PRINTER ||
                cls == UsbConstants.USB_CLASS_CDC_DATA ||
                cls == UsbConstants.USB_CLASS_VENDOR_SPEC
            ) {
                return true
            }
        }
        return false
    }

    private fun findBulkOutEndpoint(device: UsbDevice): Pair<UsbInterface, UsbEndpoint>? {
        for (i in 0 until device.interfaceCount) {
            val iface = device.getInterface(i)
            for (e in 0 until iface.endpointCount) {
                val ep = iface.getEndpoint(e)
                if (ep.direction == UsbConstants.USB_DIR_OUT && ep.type == UsbConstants.USB_ENDPOINT_XFER_BULK) {
                    return Pair(iface, ep)
                }
            }
        }
        return null
    }

    private fun errorJson(message: String): JSONObject =
        JSONObject().apply {
            put("ok", false)
            put("error", message)
        }
}
