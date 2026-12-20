package expo.modules.callservice

import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/** Runs the JS task "SecureCallDeclineCall" (registered in mobile/index.ts) when the app isn't running. */
class DeclineCallTaskService : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
    val callId = intent?.getStringExtra(IncomingCallNotification.EXTRA_CALL_ID) ?: return null
    val data = Arguments.createMap().apply { putString("callId", callId) }
    return HeadlessJsTaskConfig(TASK_NAME, data, TIMEOUT_MS, true)
  }

  companion object {
    const val TASK_NAME = "SecureCallDeclineCall"
    private const val TIMEOUT_MS = 15_000L
  }
}
