/**
 * Data sent to a callee's phone when they are called while offline.
 * All values are strings because FCM data messages only carry strings.
 * Format documented in docs/push.md (to be confirmed with Person 4).
 */
export interface IncomingCallPush {
  type: "incoming_call";
  callId: string;
  fromUserId: string;
  fromName: string;
  sentAt: string; // ISO 8601
}

/**
 * - "sent": FCM accepted the message
 * - "unregistered": the token is dead (app uninstalled / token rotated); delete it
 * - "failed": anything else (network error, FCM down, push not configured)
 */
export type PushResult = "sent" | "unregistered" | "failed";

/** Anything that can deliver a push to one device token. */
export interface PushSender {
  sendIncomingCall(deviceToken: string, push: IncomingCallPush): Promise<PushResult>;
}
