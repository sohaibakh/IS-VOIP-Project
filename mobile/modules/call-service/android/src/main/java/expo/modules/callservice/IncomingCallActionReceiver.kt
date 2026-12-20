package expo.modules.callservice

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.facebook.react.HeadlessJsTaskService

/**
 * Handles the Decline button. Stops the ringing, then lets JavaScript send `call-reject` (all protocol
 * messages stay in client-core, validated by the shared schemas): through the running app if it is
 * listening, otherwise through a short headless JS task.
 */
class IncomingCallActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != IncomingCallNotification.ACTION_DECLINE) return
    val callId = intent.getStringExtra(IncomingCallNotification.EXTRA_CALL_ID) ?: return

    IncomingCallNotification.cancel(context, callId)
    if (CallServiceModule.deliverCallAction(CALL_ACTION_DECLINE, callId)) return

    try {
      // A notification action puts the app on the temporary allowlist, so a background start is allowed
      context.startService(
        Intent(context, DeclineCallTaskService::class.java)
          .putExtra(IncomingCallNotification.EXTRA_CALL_ID, callId)
      )
      HeadlessJsTaskService.acquireWakeLockNow(context)
    } catch (e: IllegalStateException) {
      Log.w("SecureCallIncoming", "Could not start the decline task; the caller will hear no answer", e)
    }
  }

  companion object {
    const val CALL_ACTION_DECLINE = "decline"
  }
}
