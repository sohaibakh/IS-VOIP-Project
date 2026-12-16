import { describe, it, expect } from "vitest";
import { PushRateLimiter } from "../src/push/index.js";

describe("PushRateLimiter", () => {
  function setup(maxPerMinute = 3, pairCooldownMs = 30_000) {
    const clock = { now: 1_000_000 };
    return { clock, limiter: new PushRateLimiter({ maxPerMinute, pairCooldownMs }, () => clock.now) };
  }

  it("limits each caller per minute across callees, independently of other callers", () => {
    const { clock, limiter } = setup();
    expect(["b1", "b2", "b3", "b4"].map((b) => limiter.tryAcquire("a", b))).toEqual([true, true, true, false]);
    expect(limiter.tryAcquire("other", "b1")).toBe(true);

    clock.now += 59_999;
    expect(limiter.tryAcquire("a", "b4")).toBe(false);
    clock.now += 1;
    expect(limiter.tryAcquire("a", "b4")).toBe(true);
  });

  it("allows one push per pair per cooldown", () => {
    const { clock, limiter } = setup();
    expect(limiter.tryAcquire("a", "b")).toBe(true);
    expect(limiter.tryAcquire("a", "b")).toBe(false);
    expect(limiter.tryAcquire("b", "a")).toBe(true); // other direction is its own pair

    clock.now += 29_999;
    expect(limiter.tryAcquire("a", "b")).toBe(false);
    clock.now += 1;
    expect(limiter.tryAcquire("a", "b")).toBe(true);
  });

  it("releasePair lifts the cooldown but still counts towards the minute limit", () => {
    const { limiter } = setup(2);
    for (let i = 0; i < 2; i++) {
      expect(limiter.tryAcquire("a", "b")).toBe(true);
      limiter.releasePair("a", "b");
    }
    expect(limiter.tryAcquire("a", "b")).toBe(false);
  });

  it("rejected attempts don't extend the limit", () => {
    const { clock, limiter } = setup();
    limiter.tryAcquire("a", "b");
    clock.now += 29_000;
    limiter.tryAcquire("a", "b");
    clock.now += 1_000;
    expect(limiter.tryAcquire("a", "b")).toBe(true);
  });
});
