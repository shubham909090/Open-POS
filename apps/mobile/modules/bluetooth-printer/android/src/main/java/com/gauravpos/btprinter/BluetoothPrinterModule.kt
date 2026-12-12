package com.gauravpos.btprinter

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothClass
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.util.Base64
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Serial Port Profile: what nearly every cheap ESC/POS Bluetooth printer speaks. */
private val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
private const val CHUNK_BYTES = 256
private const val CHUNK_PAUSE_MS = 12L
/** Whole job deadline: an unreachable printer must not hang the queue. */
private const val JOB_TIMEOUT_MS = 20_000L
/** Printers buffer the last bytes; closing at once can cut the receipt short. */
private const val DRAIN_MS = 350L

class PrinterException(message: String, cause: Throwable? = null) : CodedException("ERR_PRINTER", message, cause)

class BluetoothPrinterModule : Module() {
  /** One print job at a time, off Expo's shared queue. */
  private val worker = Executors.newSingleThreadExecutor()
  private val watchdog = Executors.newSingleThreadScheduledExecutor()
  @Volatile private var currentJob: PrintJob? = null

  /** Cancellation and socket ownership for one print job; the watchdog only ever touches its own job. */
  private class PrintJob {
    private var socket: BluetoothSocket? = null
    private var cancelled = false

    @Synchronized fun isCancelled(): Boolean = cancelled

    /** Publishes a socket before it connects, or closes it if the job already timed out. */
    @Synchronized fun register(candidate: BluetoothSocket): Boolean {
      if (cancelled) {
        try { candidate.close() } catch (_: IOException) { }
        return false
      }
      socket = candidate
      return true
    }

    @Synchronized fun closeSocket() {
      try { socket?.close() } catch (_: IOException) { }
      socket = null
    }

    @Synchronized fun cancel() {
      cancelled = true
      closeSocket()
    }
  }

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun adapter(): BluetoothAdapter? =
    (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

  override fun definition() = ModuleDefinition {
    Name("BluetoothPrinter")

    Function("isSupported") { adapter() != null }

    Function("isEnabled") { adapter()?.isEnabled == true }

    AsyncFunction("getPairedDevices") {
      val bt = adapter() ?: throw PrinterException("This phone has no Bluetooth.")
      if (!bt.isEnabled) throw PrinterException("Bluetooth is off. Turn it on and try again.")
      try {
        bt.bondedDevices.orEmpty().map { device -> describe(device) }
      } catch (error: SecurityException) {
        throw PrinterException("Allow Nearby devices permission to see printers.", error)
      }
    }

    AsyncFunction("print") { address: String, base64: String, promise: Promise ->
      val bytes = try {
        Base64.decode(base64, Base64.DEFAULT)
      } catch (error: IllegalArgumentException) {
        promise.reject(PrinterException("Could not prepare the receipt.", error))
        return@AsyncFunction
      }
      worker.execute {
        try {
          runJob(address, bytes)
          promise.resolve(true)
        } catch (error: PrinterException) {
          promise.reject(error)
        } catch (error: SecurityException) {
          promise.reject(PrinterException("Allow Nearby devices permission to print.", error))
        } catch (error: Exception) {
          promise.reject(PrinterException("Printer not reachable. Check it is on, charged and near this phone.", error))
        }
      }
    }

    AsyncFunction("disconnect") {
      currentJob?.cancel()
      true
    }

    OnDestroy {
      currentJob?.cancel()
      worker.shutdownNow()
      watchdog.shutdownNow()
    }
  }

  @SuppressLint("MissingPermission")
  private fun describe(device: BluetoothDevice): Map<String, Any?> {
    val major = try { device.bluetoothClass?.majorDeviceClass } catch (_: Exception) { null }
    val type = try { device.type } catch (_: Exception) { BluetoothDevice.DEVICE_TYPE_UNKNOWN }
    return mapOf(
      "name" to (try { device.name } catch (_: SecurityException) { null } ?: ""),
      "address" to device.address,
      "imaging" to (major == BluetoothClass.Device.Major.IMAGING),
      "uncategorized" to (major == null || major == BluetoothClass.Device.Major.UNCATEGORIZED),
      "classic" to (type == BluetoothDevice.DEVICE_TYPE_CLASSIC || type == BluetoothDevice.DEVICE_TYPE_DUAL || type == BluetoothDevice.DEVICE_TYPE_UNKNOWN)
    )
  }

  /**
   * Connect, send, drain, close. The link is released after every job so several
   * phones can share one printer. Connecting is retried with fallbacks; a failed
   * write is never retried, so a half-printed receipt is not printed twice.
   */
  private fun runJob(address: String, bytes: ByteArray) {
    val job = PrintJob()
    currentJob = job
    val timeout = watchdog.schedule({ job.cancel() }, JOB_TIMEOUT_MS, TimeUnit.MILLISECONDS)
    try {
      val link = connect(job, address)
      try {
        val out = link.outputStream
        var offset = 0
        while (offset < bytes.size) {
          val length = minOf(CHUNK_BYTES, bytes.size - offset)
          out.write(bytes, offset, length)
          out.flush()
          offset += length
          if (offset < bytes.size) Thread.sleep(CHUNK_PAUSE_MS)
        }
        Thread.sleep(DRAIN_MS)
      } catch (error: IOException) {
        throw PrinterException("Printing stopped part way. Check the printer and paper, then reprint.", error)
      }
    } finally {
      timeout.cancel(false)
      job.closeSocket()
      if (currentJob === job) currentJob = null
    }
  }

  @SuppressLint("MissingPermission")
  private fun connect(job: PrintJob, address: String): BluetoothSocket {
    val bt = adapter() ?: throw PrinterException("This phone has no Bluetooth.")
    if (!bt.isEnabled) throw PrinterException("Bluetooth is off. Turn it on and try again.")
    if (!BluetoothAdapter.checkBluetoothAddress(address)) throw PrinterException("Choose the printer again.")
    val device = bt.getRemoteDevice(address)
    try { bt.cancelDiscovery() } catch (_: SecurityException) { }

    val attempts = listOf<() -> BluetoothSocket>(
      { device.createRfcommSocketToServiceRecord(SPP_UUID) },
      { device.createInsecureRfcommSocketToServiceRecord(SPP_UUID) },
      { device.javaClass.getMethod("createRfcommSocket", Int::class.javaPrimitiveType).invoke(device, 1) as BluetoothSocket }
    )
    var lastError: Exception? = null
    for (attempt in attempts) {
      if (job.isCancelled()) break
      try {
        val candidate = attempt()
        if (!job.register(candidate)) break
        candidate.connect()
        if (job.isCancelled()) break
        return candidate
      } catch (error: SecurityException) {
        job.closeSocket()
        throw error
      } catch (error: Exception) {
        lastError = error
        job.closeSocket()
      }
    }
    job.closeSocket()
    throw PrinterException("Printer not reachable. Check it is on, charged and near this phone.", lastError)
  }
}
