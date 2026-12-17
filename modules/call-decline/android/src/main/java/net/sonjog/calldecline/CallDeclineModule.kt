package net.sonjog.calldecline

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The app's side of the decline API. The same DeclineClient does the request whether
 * the app is running (here) or not (CallDeclineReceiver), so there is one request path.
 */
class CallDeclineModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("React context is not available")

  override fun definition() = ModuleDefinition {
    Name("CallDecline")

    /** Saves the backend address, so a decline can be sent while the app is not running. */
    Function("setApiBaseUrl") { url: String ->
      DeclineClient.setApiBaseUrl(context, url)
    }

    /** Saves the access token (JWT) for declines, encrypted; null forgets it (signed out). */
    Function("setAuthToken") { token: String? ->
      AuthTokenStore.save(context, token)
    }

    /** Declines a pushed call through the backend. Runs off the main thread. */
    AsyncFunction("decline") { callId: String ->
      DeclineClient.decline(context, callId)
    }
  }
}
