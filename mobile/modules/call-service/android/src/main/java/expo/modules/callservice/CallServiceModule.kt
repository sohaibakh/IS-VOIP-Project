package expo.modules.callservice

import android.content.Context
import android.content.Intent
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference

/**
 * Call plumbing for Android: foreground service, voice-call audio mode, speakerphone,
 * the ringing incoming-call notification with its Accept/Decline actions, and the DTLS certificate.
 */
class CallServiceModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext).applicationContext

  private val audio: AudioManager
    get() = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  @Volatile private var observing = false

  override fun definition() = ModuleDefinition {
    Name("CallService")

    Events(CALL_ACTION_EVENT)

    OnCreate { instance = WeakReference(this@CallServiceModule) }
    OnDestroy {
      CallSounds.stop()
      if (instance?.get() === this@CallServiceModule) instance = null
    }
    OnStartObserving(CALL_ACTION_EVENT) { observing = true }
    OnStopObserving(CALL_ACTION_EVENT) { observing = false }

    // Accept / tap on the notification while the app is already running
    OnNewIntent { intent -> takeCallAction(intent) }
    // Cold start from the notification
    OnActivityEntersForeground { appContext.currentActivity?.intent?.let(::takeCallAction) }

    Function("start") { title: String, text: String ->
      // Voice-call mode routes audio to the earpiece and enables hardware echo cancellation
      audio.mode = AudioManager.MODE_IN_COMMUNICATION
      val intent = Intent(context, CallForegroundService::class.java)
        .putExtra(CallForegroundService.EXTRA_TITLE, title)
        .putExtra(CallForegroundService.EXTRA_TEXT, text)
      ContextCompat.startForegroundService(context, intent)
    }

    Function("stop") {
      setSpeaker(false)
      audio.mode = AudioManager.MODE_NORMAL
      context.stopService(Intent(context, CallForegroundService::class.java))
    }

    Function("setSpeakerOn") { on: Boolean -> setSpeaker(on) }

    Function("startRinging") { CallSounds.startRinging(context) }

    Function("startRingback") { CallSounds.startRingback() }

    Function("stopSounds") { CallSounds.stop() }

    Function("showIncomingCall") { callId: String, callerName: String ->
      IncomingCallNotification.show(context, callId, callerName)
    }

    Function("cancelIncomingCall") { callId: String? ->
      IncomingCallNotification.cancel(context, callId)
    }

    /** The Accept/open action that launched the app, if any. Returns it once. */
    Function("consumeCallAction") {
      appContext.currentActivity?.intent?.let(::takeCallAction)
      val action = pendingAction
      pendingAction = null
      action?.let { mapOf("action" to it.first, "callId" to it.second) }
    }

    /** Lets the app appear over the lock screen and wake the display while a call is ringing or active. */
    Function("setShowWhenLocked") { on: Boolean ->
      val activity = appContext.currentActivity ?: return@Function
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
        activity.runOnUiThread {
          activity.setShowWhenLocked(on)
          activity.setTurnScreenOn(on)
        }
      }
    }

    // Runs off the main thread. Needs react-native-webrtc loaded (import it in JS first).
    AsyncFunction("loadCertificate") { saved: String? ->
      try {
        DtlsCertificates.load(saved)
      } catch (e: LinkageError) {
        throw IllegalStateException("WebRTC native library is not loaded yet", e)
      }
    }
  }

  /** Reads and removes the call action from a launch intent, then hands it to JS. */
  private fun takeCallAction(intent: Intent) {
    val action = intent.getStringExtra(IncomingCallNotification.EXTRA_CALL_ACTION) ?: return
    val callId = intent.getStringExtra(IncomingCallNotification.EXTRA_CALL_ID) ?: return
    intent.removeExtra(IncomingCallNotification.EXTRA_CALL_ACTION)
    intent.removeExtra(IncomingCallNotification.EXTRA_CALL_ID)
    // Answering stops the ringing right away; "show" keeps ringing until the in-app screen takes over
    if (action == IncomingCallNotification.CALL_ACTION_ACCEPT) IncomingCallNotification.cancel(context, callId)
    if (!emit(action, callId)) pendingAction = action to callId
  }

  private fun emit(action: String, callId: String): Boolean {
    if (!observing) return false
    sendEvent(CALL_ACTION_EVENT, mapOf("action" to action, "callId" to callId))
    return true
  }

  private fun setSpeaker(on: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      if (on) {
        audio.availableCommunicationDevices
          .firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
          ?.let { audio.setCommunicationDevice(it) }
      } else {
        audio.clearCommunicationDevice()
      }
    } else {
      @Suppress("DEPRECATION")
      audio.isSpeakerphoneOn = on
    }
  }

  companion object {
    private const val CALL_ACTION_EVENT = "onCallAction"

    @Volatile private var instance: WeakReference<CallServiceModule>? = null
    @Volatile private var pendingAction: Pair<String, String>? = null

    /** Sends a call action to the running app. False if no app is listening (e.g. it was killed). */
    fun deliverCallAction(action: String, callId: String): Boolean = instance?.get()?.emit(action, callId) ?: false
  }
}
