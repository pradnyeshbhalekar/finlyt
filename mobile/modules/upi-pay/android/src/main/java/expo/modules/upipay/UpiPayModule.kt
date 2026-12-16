package expo.modules.upipay

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import com.google.android.gms.common.moduleinstall.ModuleInstall
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream

// Fits in 16 bits, as activity request codes must. The receipt scanner uses 0x5CA.
private const val REQUEST_PAY = 0x5CB

// Big enough to stay sharp at 48dp on any screen.
private const val ICON_PX = 144

/**
 * Scan & pay. Three things only Android can do:
 * - scan: Google's code scanner (ML Kit, run by Play services) reads a QR. Its camera view is
 *   Google's own, so Finlyt needs no camera permission and only ever gets the QR's text.
 * - apps: the payment apps on this phone that open upi:// links (GPay, PhonePe, Paytm, banks).
 * - pay: hands a upi://pay link to one of them and waits. The app asks for the UPI PIN itself;
 *   Finlyt never sees it. When the person comes back, whatever the app said about the payment
 *   (the UPI spec's "response" string, or loose extras, or nothing) is passed on as it came.
 */
class UpiPayModule : Module() {
  private var paying: Promise? = null

  private val scannerOptions: GmsBarcodeScannerOptions
    get() = GmsBarcodeScannerOptions.Builder()
      .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
      .enableAutoZoom()
      .build()

  override fun definition() = ModuleDefinition {
    Name("UpiPay")

    // Play services downloads its scanner the first time it's wanted. Asking early (when Home
    // opens) means it's there by the first scan.
    AsyncFunction<Boolean>("prepare") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      requestScanner(context)
      true
    }

    AsyncFunction("scan") { promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("ERR_NO_ACTIVITY", "Finlyt isn't in front, so the scanner can't open", null)
        return@AsyncFunction
      }
      GmsBarcodeScanning.getClient(activity, scannerOptions)
        .startScan()
        .addOnSuccessListener { code -> promise.resolve(code.rawValue ?: "") }
        .addOnCanceledListener { promise.resolve(null) }
        .addOnFailureListener { e ->
          val downloading = e is MlKitException && e.errorCode == MlKitException.UNAVAILABLE
          if (downloading) requestScanner(activity)
          promise.reject(
            if (downloading) "ERR_SCANNER_DOWNLOADING" else "ERR_SCANNER_UNAVAILABLE",
            e.message ?: "The scanner isn't available on this phone",
            e,
          )
        }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction<List<Map<String, Any?>>>("apps") {
      val context = appContext.reactContext ?: return@AsyncFunction emptyList()
      upiApps(context)
    }

    AsyncFunction("pay") { uri: String, appId: String, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("ERR_NO_ACTIVITY", "Finlyt isn't in front, so the payment app can't open", null)
        return@AsyncFunction
      }
      val link = Uri.parse(uri)
      if (!"upi".equals(link.scheme, ignoreCase = true)) {
        promise.reject("ERR_NOT_UPI", "That isn't a UPI payment link", null)
        return@AsyncFunction
      }
      // Back from an earlier payment without an answer (the app was restarted in between):
      // that one is settled by asking, not by this call.
      paying?.resolve(reply(0, null))
      paying = promise
      try {
        val intent = if (appId.isEmpty()) {
          // "Other app": Android's own chooser, which sees every UPI app on the phone, also ones
          // Finlyt's list can't (a bank app that hides from other apps). It passes the result on.
          Intent.createChooser(Intent(Intent.ACTION_VIEW, link), "Pay with")
        } else {
          Intent(Intent.ACTION_VIEW, link).setPackage(appId).also { intent ->
            // Named outright when it can be: some bank apps' link filters leave out the DEFAULT
            // category, which an unnamed (implicit) intent needs, so they'd never open.
            upiActivity(activity.packageManager, appId)?.let { intent.setClassName(appId, it) }
          }
        }
        @Suppress("DEPRECATION")
        activity.startActivityForResult(intent, REQUEST_PAY)
      } catch (e: ActivityNotFoundException) {
        paying = null
        promise.reject("ERR_APP_GONE", "That payment app isn't on this phone any more", e)
      } catch (e: Exception) {
        paying = null
        promise.reject("ERR_PAY_START", e.message ?: "The payment app didn't open", e)
      }
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _, payload ->
      if (payload.requestCode != REQUEST_PAY) return@OnActivityResult
      val promise = paying ?: return@OnActivityResult
      paying = null
      promise.resolve(reply(payload.resultCode, payload.data))
    }
  }

  private fun requestScanner(context: Context) {
    try {
      val scanner = GmsBarcodeScanning.getClient(context)
      ModuleInstall.getClient(context)
        .installModules(ModuleInstallRequest.newBuilder().addApi(scanner).build())
    } catch (e: Exception) {
      // No Play services: scan() will say so when it's tried.
    }
  }

  private fun reply(resultCode: Int, data: Intent?): Map<String, Any?> {
    val extras = mutableMapOf<String, String>()
    try {
      data?.extras?.let { bundle ->
        for (key in bundle.keySet()) {
          @Suppress("DEPRECATION")
          val value = bundle.get(key)
          if (value is String || value is Number || value is Boolean) extras[key] = value.toString()
        }
      }
    } catch (e: Exception) {
      // A bundle from another app can hold classes Finlyt doesn't have; what was read is kept.
    }
    return mapOf(
      "resultCode" to resultCode,
      "response" to extras.entries.firstOrNull { it.key.equals("response", ignoreCase = true) }?.value,
      "extras" to extras,
    )
  }

  /** Every activity that takes a upi://pay link, matched loosely: with or without the DEFAULT and
   *  BROWSABLE categories, since bank apps declare their filters in different ways. */
  private fun upiActivities(pm: PackageManager, appId: String? = null): List<android.content.pm.ResolveInfo> {
    val probes = listOf(
      Intent(Intent.ACTION_VIEW, Uri.parse("upi://pay")),
      Intent(Intent.ACTION_VIEW, Uri.parse("upi://pay")).addCategory(Intent.CATEGORY_BROWSABLE),
    )
    return probes.flatMap { probe ->
      if (appId != null) probe.setPackage(appId)
      try {
        @Suppress("DEPRECATION")
        pm.queryIntentActivities(probe, 0)
      } catch (e: Exception) {
        emptyList()
      }
    }.filter { it.activityInfo?.exported != false }
  }

  /** The activity in `appId` that takes payment links, to name it outright when paying. */
  private fun upiActivity(pm: PackageManager, appId: String): String? =
    upiActivities(pm, appId).firstOrNull()?.activityInfo?.name

  private fun upiApps(context: Context): List<Map<String, Any?>> {
    val pm = context.packageManager
    val found = upiActivities(pm)
    val dir = File(context.cacheDir, "upi-apps").apply { mkdirs() }
    val seen = HashSet<String>()
    val apps = ArrayList<Map<String, Any?>>()
    for (info in found) {
      val app = info.activityInfo?.applicationInfo ?: continue
      val id = app.packageName ?: continue
      if (id == context.packageName || !seen.add(id)) continue
      val name = try {
        pm.getApplicationLabel(app).toString().trim()
      } catch (e: Exception) {
        ""
      }
      apps.add(mapOf("id" to id, "name" to name.ifEmpty { id }, "icon" to icon(pm, app, File(dir, "$id.png"))))
    }
    return apps
  }

  /** The app's launcher icon as a PNG file; null if it can't be drawn. */
  private fun icon(pm: PackageManager, app: android.content.pm.ApplicationInfo, file: File): String? {
    return try {
      val drawable = pm.getApplicationIcon(app)
      val bitmap = Bitmap.createBitmap(ICON_PX, ICON_PX, Bitmap.Config.ARGB_8888)
      drawable.setBounds(0, 0, ICON_PX, ICON_PX)
      drawable.draw(Canvas(bitmap))
      FileOutputStream(file).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
      bitmap.recycle()
      Uri.fromFile(file).toString()
    } catch (e: Exception) {
      null
    }
  }
}
