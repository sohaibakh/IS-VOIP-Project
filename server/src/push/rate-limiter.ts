const WINDOW_MS = 60_000;

export interface PushRateLimits {
  /** Max push-triggering calls per caller in any 60 seconds. */
  maxPerMinute: number;
  /** Minimum time between two pushes from the same caller to the same callee. */
  pairCooldownMs: number;
}

/**
 * Stops one account from flooding phones with call notifications. Limits are
 * per user id (not per socket), so reconnecting doesn't reset them. In memory
 * only: a server restart does.
 */
export class PushRateLimiter {
  private callerTimes = new Map<string, number[]>();
  private pairTimes = new Map<string, number>();

  constructor(
    private limits: PushRateLimits,
    private now: () => number = Date.now
  ) {}

  /** Records the attempt and returns true, or returns false if over a limit. */
  tryAcquire(callerId: string, calleeId: string): boolean {
    const now = this.now();
    this.prune(now);

    const times = this.callerTimes.get(callerId) ?? [];
    if (times.length >= this.limits.maxPerMinute) return false;
    if (this.pairTimes.has(pairKey(callerId, calleeId))) return false;

    this.callerTimes.set(callerId, [...times, now]);
    this.pairTimes.set(pairKey(callerId, calleeId), now);
    return true;
  }

  /** Nothing reached the callee, so a retry needn't wait. Still counts per minute. */
  releasePair(callerId: string, calleeId: string): void {
    this.pairTimes.delete(pairKey(callerId, calleeId));
  }

  private prune(now: number): void {
    for (const [caller, times] of this.callerTimes) {
      const recent = times.filter((t) => now - t < WINDOW_MS);
      if (recent.length > 0) this.callerTimes.set(caller, recent);
      else this.callerTimes.delete(caller);
    }
    for (const [pair, time] of this.pairTimes) {
      if (now - time >= this.limits.pairCooldownMs) this.pairTimes.delete(pair);
    }
  }
}

function pairKey(callerId: string, calleeId: string): string {
  return `${callerId}:${calleeId}`;
}
