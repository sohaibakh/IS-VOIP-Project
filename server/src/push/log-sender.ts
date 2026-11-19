import type { IncomingCallPush, PushResult, PushSender } from "./types.js";

/**
 * Used when FCM_SERVICE_ACCOUNT_PATH is not set, so local development works
 * without Firebase. Sends nothing; the caller then gets "peer-offline" as before.
 */
export class LogPushSender implements PushSender {
  async sendIncomingCall(_deviceToken: string, push: IncomingCallPush): Promise<PushResult> {
    console.log(`[Push] FCM not configured; skipped incoming_call push for call ${push.callId}`);
    return "failed";
  }
}
