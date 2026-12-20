import { describe, expect, it } from "vitest";
import { renderSound, type Sound } from "../src/sounds.js";

const RATE = 8000;
const peak = (samples: Float32Array) => samples.reduce((max, s) => Math.max(max, Math.abs(s)), 0);

describe("renderSound", () => {
  it.each<Sound>(["ringtone", "ringback"])("%s is audible, never clips and loops without a click", (sound) => {
    const samples = renderSound(sound, RATE);
    expect(peak(samples)).toBeGreaterThan(0.05);
    expect(peak(samples)).toBeLessThanOrEqual(1);
    expect(samples[0]).toBe(0);
    expect(peak(samples.slice(-RATE / 2))).toBe(0); // ends in a pause
  });

  it("ringback is 1 s of tone followed by 4 s of silence", () => {
    const samples = renderSound("ringback", RATE);
    expect(samples.length).toBe(5 * RATE);
    expect(peak(samples.slice(RATE / 4, RATE / 2))).toBeGreaterThan(0.05);
    expect(peak(samples.slice(RATE))).toBe(0);
  });
});
