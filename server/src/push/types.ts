/**
 * Data sent to a callee's phone when they are called while offline.
 * All values are strings because FCM data messages only carry strings.
 * Schema lives in packages/shared (IncomingCallPushSchema); format documented in docs/push.md.
 */
export type { IncomingCallPush } from "@securecall/shared";
import type { IncomingCallPush } from "@securecall/shared";

/**
 * - "sent": FCM accepted the message
 * - "unregistered": the FCM said this token is dead (app uninstalled, rotated, malformed); delete it
 * - "failed": anything else (network error, FCM down, push not configured)
 */
export type PushResult = "sent" | "unregistered" | "failed";

/** Anything that can deliver a push to one device token. */
export interface PushSender {
  sendIncomingCall(deviceToken: string, push: IncomingCallPush): Promise<PushResult>;
}
