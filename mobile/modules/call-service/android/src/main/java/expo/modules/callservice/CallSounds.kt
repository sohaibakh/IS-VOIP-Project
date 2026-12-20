package expo.modules.callservice

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.Ringtone
import android.media.RingtoneManager
import android.media.ToneGenerator
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.util.Log

/**
 * Sounds while the app is open: the phone's own ringtone with vibration for an incoming call, and the
 * ringing tone the caller hears. In the background, IncomingCallNotification rings instead.
 */
object CallSounds {
  private const val TAG = "SecureCallSounds"
  private const val RINGBACK_VOLUME = 70 // of 100, relative to the call volume
  private val VIBRATION = longArrayOf(0, 1000, 1000)

  private val ringtoneAttributes: AudioAttributes = AudioAttributes.Builder()
    .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
    .build()

  private var ringtone: Ringtone? = null
  private var vibrator: Vibrator? = null
  private var ringback: ToneGenerator? = null

  /** Does nothing if it is already ringing. Follows the phone's ring / vibrate / silent setting. */
  @Synchronized
  fun startRinging(context: Context) {
    if (ringtone != null || vibrator != null) return
    stop()
    val mode = (context.getSystemService(Context.AUDIO_SERVICE) as AudioManager).ringerMode
    if (mode == AudioManager.RINGER_MODE_SILENT) return

    if (mode == AudioManager.RINGER_MODE_NORMAL) {
      try {
        ringtone = RingtoneManager.getRingtone(context, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE))?.apply {
          audioAttributes = ringtoneAttributes
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) isLooping = true
          play()
        }
      } catch (e: RuntimeException) {
        Log.w(TAG, "Can't play the ringtone", e)
      }
    }
    @Suppress("DEPRECATION")
    vibrator = (context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator)?.takeIf { it.hasVibrator() }?.also {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        it.vibrate(VibrationEffect.createWaveform(VIBRATION, 0), ringtoneAttributes)
      } else {
        it.vibrate(VIBRATION, 0, ringtoneAttributes)
      }
    }
  }

  /** Plays on the call volume, so it follows the earpiece / speaker choice. */
  @Synchronized
  fun startRingback() {
    if (ringback != null) return
    stop()
    try {
      // This tone repeats by itself until it is stopped
      ringback = ToneGenerator(AudioManager.STREAM_VOICE_CALL, RINGBACK_VOLUME).apply { startTone(ToneGenerator.TONE_SUP_RINGTONE) }
    } catch (e: RuntimeException) {
      Log.w(TAG, "Can't play the ringing tone", e)
    }
  }

  @Synchronized
  fun stop() {
    ringtone?.stop()
    ringtone = null
    vibrator?.cancel()
    vibrator = null
    ringback?.release()
    ringback = null
  }
}
