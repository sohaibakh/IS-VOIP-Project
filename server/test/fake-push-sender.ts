import type { IncomingCallPush, PushResult, PushSender } from "../src/push/index.js";

/** Records every push and answers with a per-token result (default "sent"); an Error is thrown. */
export class FakePushSender implements PushSender {
  public sent: Array<{ token: string; push: IncomingCallPush }> = [];
  public results = new Map<string, PushResult | Error>();
  /** When set, sends wait for this promise before answering. */
  public gate: Promise<void> | null = null;

  async sendIncomingCall(token: string, push: IncomingCallPush): Promise<PushResult> {
    this.sent.push({ token, push });
    if (this.gate) await this.gate;
    const result = this.results.get(token) ?? "sent";
    if (result instanceof Error) throw result;
    return result;
  }
}
