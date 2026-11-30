import type { IncomingCallPush, PushResult, PushSender } from "../src/push/index.js";

/** Records every push and answers with a per-token result (default "sent"). */
export class FakePushSender implements PushSender {
  public sent: Array<{ token: string; push: IncomingCallPush }> = [];
  public results = new Map<string, PushResult>();

  async sendIncomingCall(token: string, push: IncomingCallPush): Promise<PushResult> {
    this.sent.push({ token, push });
    return this.results.get(token) ?? "sent";
  }
}
