package net.sonjog.devicesettings

import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Reads the phone settings that decide whether an incoming call can ring, and opens the
 * screens where the user changes them. Android blocks these for every app; only the user
 * can turn them on, so the app's job is to find them and open the right page.
 *
 * Read-only towards the system: it never changes a setting itself.
 */
class DeviceSettingsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("React context is not available")

  override fun definition() = ModuleDefinition {
    Name("DeviceSettings")

    /** Build.MANUFACTURER in lower case, for example "xiaomi" or "samsung". */
    Function("getManufacturer") {
      Build.MANUFACTURER.lowercase()
    }

    /**
     * True when the incoming call may show full screen over the lock screen. Android 14+
     * lets the user (or Google Play) withdraw this; earlier versions always allow it.
     */
    Function("canUseFullScreenIntent") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return@Function true
      val manager = context.getSystemService(NotificationManager::class.java)
      manager?.canUseFullScreenIntent() ?: true
    }

    /**
     * Opens a settings screen. Returns true when that exact screen opened, false when it
     * does not exist on this phone and the app's own info page opened instead.
     */
    Function("openSettings") { screen: String ->
      val intent = intentFor(screen)
      if (intent != null && start(intent)) return@Function true
      Log.d(TAG, "screen '$screen' not available; opening app info")
      start(appDetailsIntent())
      false
    }
  }

  private fun intentFor(screen: String): Intent? {
    val pkg = context.packageName
    return when (screen) {
      "appDetails" -> appDetailsIntent()
      "notifications" ->
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg)
      "fullScreenIntent" ->
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
          Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:$pkg"))
        } else {
          null
        }
      // Xiaomi (MIUI / HyperOS). Component names verified on MIUI for Android 12;
      // other versions may differ, which falls back to app info.
      "xiaomiAutostart" ->
        Intent().setComponent(
          ComponentName(
            "com.miui.securitycenter",
            "com.miui.permcenter.autostart.AutoStartManagementActivity",
          ),
        )
      "xiaomiOtherPermissions" ->
        Intent("miui.intent.action.APP_PERM_EDITOR")
          .setComponent(
            ComponentName(
              "com.miui.securitycenter",
              "com.miui.permcenter.permissions.PermissionsEditorActivity",
            ),
          )
          .putExtra("extra_pkgname", pkg)
      "xiaomiBattery" ->
        Intent()
          .setComponent(
            ComponentName("com.miui.powerkeeper", "com.miui.powerkeeper.ui.HiddenAppsConfigActivity"),
          )
          .putExtra("package_name", pkg)
          .putExtra("package_label", appLabel())
      else -> null
    }
  }

  private fun appDetailsIntent(): Intent =
    Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))

  private fun appLabel(): String =
    context.applicationInfo.loadLabel(context.packageManager).toString()

  /** Starts an activity; false when the phone has no such screen or refuses to open it. */
  private fun start(intent: Intent): Boolean {
    val activity = appContext.currentActivity
    return try {
      if (activity != null) {
        activity.startActivity(intent)
      } else {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
      true
    } catch (error: Exception) {
      // ActivityNotFoundException when the screen does not exist, SecurityException when
      // a vendor screen is not exported on this firmware.
      Log.d(TAG, "could not open ${intent.component ?: intent.action}: ${error.javaClass.simpleName}")
      false
    }
  }

  private companion object {
    const val TAG = "DeviceSettings"
  }
}
