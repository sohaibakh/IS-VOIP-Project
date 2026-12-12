import type { Repository } from "../db/repository.js";
import type { IncomingCallPush, PushResult, PushSender } from "./types.js";

/**
 * Sends an incoming-call push to every registered device of a user and
 * removes tokens that FCM says are dead.
 */
export class PushNotifier {
  constructor(
    private repo: Repository,
    private sender: PushSender
  ) {}

  hasDevices(userId: string): boolean {
    return this.repo.getDevicesForUser(userId).length > 0;
  }

  /** Returns how many devices accepted the push. */
  async notifyIncomingCall(calleeId: string, push: IncomingCallPush): Promise<number> {
    const devices = this.repo.getDevicesForUser(calleeId);

    const results = await Promise.all(
      devices.map(async (device): Promise<PushResult> => {
        try {
          return await this.sender.sendIncomingCall(device.token, push);
        } catch {
          // One broken send must not hide the devices that did get the push.
          // The error isn't logged: its text could contain the device token.
          console.error(`[Push] sender threw for call ${push.callId}`);
          return "failed";
        }
      })
    );

    let sent = 0;
    results.forEach((result, i) => {
      if (result === "sent") sent++;
      if (result === "unregistered") this.repo.deleteDeviceByToken(devices[i].token);
    });
    return sent;
  }
}
