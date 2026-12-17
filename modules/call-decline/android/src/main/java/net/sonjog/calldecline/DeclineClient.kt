package net.sonjog.calldecline

import android.content.Context
import android.os.SystemClock
import android.util.Log
import com.google.android.gms.tasks.Tasks
import com.google.firebase.messaging.FirebaseMessaging
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit
import org.json.JSONObject

/**
 * Tells Sonjog's backend that the user declined a pushed call, so the caller stops
 * ringing at once (SIP 603) instead of after the 25 s push timeout.
 *
 * `POST {apiBaseUrl}/portal/calls/decline` with `{call_id, push_token}`, plus
 * `Authorization: Bearer <JWT>` when signed in, as the backend developer asked. Without
 * a JWT the backend checks that the push token belongs to the called account. Used by
 * the app (through CallDeclineModule) and, when the app is not running, by
 * CallDeclineReceiver.
 *
 * The API address and the JWT are saved by the app (setApiBaseUrl, AuthTokenStore),
 * because a declined call can arrive while the app is not running and has no config.
 */
object DeclineClient {
  private const val TAG = "CallDecline"
  private const val PREFS = "net.sonjog.calldecline"
  private const val KEY_API_BASE_URL = "apiBaseUrl"
  private const val TOKEN_TIMEOUT_S = 5L
  private const val HTTP_TIMEOUT_MS = 5_000

  fun setApiBaseUrl(context: Context, url: String) {
    val clean = url.trim().trimEnd('/')
    // The request carries the device's push token: never over plain HTTP.
    if (!clean.startsWith("https://")) {
      Log.w(TAG, "API address must use https; not saved")
      return
    }
    prefs(context).edit().putString(KEY_API_BASE_URL, clean).apply()
  }

  /**
   * Sends the decline. Blocks for up to about 25 s, so never call it on the main thread.
   * Returns the backend's `status` ("declined_suspended", "declined_ringing", "not_found"),
   * or null when the request could not be made or was refused.
   */
  fun decline(context: Context, callId: String): String? {
    val base = prefs(context).getString(KEY_API_BASE_URL, null)
    if (base == null) {
      Log.w(TAG, "no API address saved (has the app been opened since install?)")
      return null
    }
    val tokenStart = SystemClock.elapsedRealtime()
    val pushToken =
      try {
        Tasks.await(FirebaseMessaging.getInstance().token, TOKEN_TIMEOUT_S, TimeUnit.SECONDS)
      } catch (error: Exception) {
        Log.w(TAG, "no push token: ${error.javaClass.simpleName}")
        return null
      }
    // Timings: a decline only helps while the caller is still ringing.
    Log.d(TAG, "push token ready in ${SystemClock.elapsedRealtime() - tokenStart} ms")
    val url = "$base/portal/calls/decline"
    val body = JSONObject().put("call_id", callId).put("push_token", pushToken).toString()
    val bearer = AuthTokenStore.read(context)

    var result = post(url, body, bearer, callId) ?: return null
    if (bearer != null && (result.code == 401 || result.code == 403)) {
      // The token was refused (expired, or revoked). The decline still matters to the
      // caller, and the backend accepts the push token alone.
      Log.d(TAG, "token refused; retrying with the push token only")
      result = post(url, body, null, callId) ?: return null
    }
    return if (result.code in 200..299) result.status else null
  }

  private class Result(val code: Int, val status: String?)

  /** One POST. Returns null when no response arrived. Logs the outcome, never a token. */
  private fun post(url: String, body: String, bearer: String?, callId: String): Result? {
    val start = SystemClock.elapsedRealtime()
    val connection = URL(url).openConnection() as HttpURLConnection
    return try {
      connection.requestMethod = "POST"
      connection.connectTimeout = HTTP_TIMEOUT_MS
      connection.readTimeout = HTTP_TIMEOUT_MS
      connection.doOutput = true
      connection.setRequestProperty("Content-Type", "application/json")
      if (bearer != null) connection.setRequestProperty("Authorization", "Bearer $bearer")
      connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
      val code = connection.responseCode
      val stream = if (code in 200..299) connection.inputStream else connection.errorStream
      val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
      val json = runCatching { JSONObject(text) }.getOrNull()
      val status = json?.optString("status")
      // On a refusal the backend explains itself in `detail` (FastAPI). Server text, no secrets.
      val detail = if (code in 200..299) "" else " detail=${json?.opt("detail") ?: text.take(200)}"
      // The call id is not secret; the tokens are never logged, only whether a JWT was sent.
      val ms = SystemClock.elapsedRealtime() - start
      Log.d(TAG, "decline call=$callId auth=${bearer != null} http=$code status=$status ms=$ms$detail")
      Result(code, status)
    } catch (error: Exception) {
      Log.w(TAG, "decline request failed: ${error.javaClass.simpleName}")
      null
    } finally {
      connection.disconnect()
    }
  }

  private fun prefs(context: Context) =
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
