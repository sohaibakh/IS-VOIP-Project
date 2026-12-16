import type { Config } from "../config.js";
import { FcmPushSender } from "./fcm-sender.js";
import { LogPushSender } from "./log-sender.js";
import type { PushSender } from "./types.js";

export * from "./types.js";
export * from "./fcm-sender.js";
export * from "./log-sender.js";
export * from "./notifier.js";
export * from "./rate-limiter.js";

/** FCM if a service account is configured, otherwise a no-op that logs. */
export function createPushSender(config: Config): PushSender {
  if (config.FCM_SERVICE_ACCOUNT_PATH) {
    return FcmPushSender.fromFile(
      config.FCM_SERVICE_ACCOUNT_PATH,
      Math.ceil(config.RING_TIMEOUT_MS / 1000),
      config.FCM_REQUEST_TIMEOUT_MS
    );
  }
  return new LogPushSender();
}
