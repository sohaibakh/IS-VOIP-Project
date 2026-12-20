package expo.modules.callservice

import android.content.Context
import android.content.Intent
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Active-call plumbing for Android: foreground service, voice-call audio mode, speakerphone, DTLS certificate. */
class CallServiceModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext)

  private val audio: AudioManager
    get() = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  override fun definition() = ModuleDefinition {
    Name("CallService")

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

    // Runs off the main thread. Needs react-native-webrtc loaded (import it in JS first).
    AsyncFunction("loadCertificate") { saved: String? ->
      try {
        DtlsCertificates.load(saved)
      } catch (e: LinkageError) {
        throw IllegalStateException("WebRTC native library is not loaded yet", e)
      }
    }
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
}
