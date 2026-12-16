package net.sonjog.calldecline

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import kotlin.concurrent.thread
import org.json.JSONObject

/**
 * Decline on the lock screen while the app is not running.
 *
 * expo-callkit-telecom shows a pushed call natively, before any JavaScript runs. When
 * the user declines it then, no JavaScript ever starts, so the library sends its call
 * event as a package-internal broadcast instead (registered in app.json through the
 * plugin's `androidEventReceiver` prop). This receives it and tells the backend.
 *
 * Only a real decline counts: the call came from a push and never connected. A call
 * that was answered and then hung up also ends with `onCallEnded`, and is ignored.
 * When the app is running, it gets the event itself (src/call/systemCallBridge.ts).
 */
class CallDeclineReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.getStringExtra("eventName") != "onCallEnded") return
    val callId = declinedCallId(intent.getStringExtra("payload")) ?: return
    Log.d(TAG, "declined while the app was not running; call=$callId")
    val pending = goAsync()
    val appContext = context.applicationContext
    thread(name = "CallDecline") {
      try {
        DeclineClient.decline(appContext, callId)
      } finally {
        pending.finish()
      }
    }
  }

  /** The server call id of a pushed call that ended without connecting, or null. */
  private fun declinedCallId(payload: String?): String? =
    try {
      val session = JSONObject(payload ?: return null).optJSONObject("session")
      when {
        session == null -> null
        session.has("connectedAt") -> null // Answered, then hung up: not a decline.
        else ->
          session.optJSONObject("incomingCallEvent")?.optString("serverCallId")?.takeIf { it.isNotBlank() }
      }
    } catch (error: Exception) {
      Log.w(TAG, "unreadable call event: ${error.javaClass.simpleName}")
      null
    }

  private companion object {
    const val TAG = "CallDecline"
  }
}
