package expo.modules.callservice

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.Person

/**
 * WhatsApp-style incoming-call notification: Android CallStyle with Accept/Decline buttons,
 * the phone's ringtone repeating until answered, declined, cancelled or the ring timeout.
 */
object IncomingCallNotification {
  const val ACTION_DECLINE = "expo.modules.callservice.DECLINE_CALL"
  const val EXTRA_CALL_ID = "securecall_call_id"
  const val EXTRA_CALL_ACTION = "securecall_call_action"
  const val CALL_ACTION_ACCEPT = "accept"
  const val CALL_ACTION_SHOW = "show"

  // v1: a channel's sound can't change after creation, so a new sound needs a new id
  private const val CHANNEL_ID = "securecall_incoming_call_v1"
  private const val NOTIFICATION_ID = 4243
  // Server default RING_TIMEOUT_MS: stop ringing even if no one tells us the call ended
  private const val RING_TIMEOUT_MS = 45_000L
  private const val TAG = "SecureCallIncoming"

  @Volatile private var currentCallId: String? = null

  fun show(context: Context, callId: String, callerName: String) {
    val manager = context.getSystemService(NotificationManager::class.java)
    ensureChannel(manager)

    val caller = Person.Builder().setName(callerName).setImportant(true).build()
    val answer = activityIntent(context, callId, CALL_ACTION_ACCEPT, requestCode = 1)
    val open = activityIntent(context, callId, CALL_ACTION_SHOW, requestCode = 2)
    val decline = PendingIntent.getBroadcast(
      context,
      3,
      Intent(context, IncomingCallActionReceiver::class.java)
        .setAction(ACTION_DECLINE)
        .putExtra(EXTRA_CALL_ID, callId),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )

    val notification = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(R.drawable.ic_call_notification)
      .setContentTitle(callerName)
      .setContentText("Incoming SecureCall")
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setAutoCancel(false)
      .setTimeoutAfter(RING_TIMEOUT_MS)
      .setContentIntent(open)
      // Shows the app over the lock screen when the phone is locked; a heads-up notification otherwise
      .setFullScreenIntent(open, true)
      .setStyle(NotificationCompat.CallStyle.forIncomingCall(caller, decline, answer))
      .build()
    // Repeat the ringtone until the notification is cancelled (like a phone call)
    notification.flags = notification.flags or Notification.FLAG_INSISTENT

    try {
      manager.notify(NOTIFICATION_ID, notification)
      currentCallId = callId
    } catch (e: SecurityException) {
      Log.w(TAG, "Notification permission missing, can't show incoming call", e)
    }
  }

  /** Stops ringing. With a callId, only if that call is the one ringing. */
  fun cancel(context: Context, callId: String? = null) {
    if (callId != null && currentCallId != null && callId != currentCallId) return
    context.getSystemService(NotificationManager::class.java).cancel(NOTIFICATION_ID)
    currentCallId = null
  }

  private fun ensureChannel(manager: NotificationManager) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val channel = NotificationChannel(CHANNEL_ID, "Incoming calls", NotificationManager.IMPORTANCE_HIGH).apply {
      description = "Rings when someone calls you"
      setSound(
        RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
      )
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 1000, 1000)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    manager.createNotificationChannel(channel)
  }

  /**
   * Opens the app's main activity with the call action in its extras. Not the launcher intent:
   * with ACTION_MAIN/CATEGORY_LAUNCHER a running app is only brought to front and never sees the extras.
   */
  private fun activityIntent(context: Context, callId: String, action: String, requestCode: Int): PendingIntent {
    val component = requireNotNull(context.packageManager.getLaunchIntentForPackage(context.packageName)?.component)
    val intent = Intent()
      .setComponent(component)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      .putExtra(EXTRA_CALL_ACTION, action)
      .putExtra(EXTRA_CALL_ID, callId)
    return PendingIntent.getActivity(
      context,
      requestCode,
      intent,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )
  }
}
