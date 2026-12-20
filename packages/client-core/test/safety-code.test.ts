import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { computeSafetyCode, fingerprintBlock } from "../src/index.js";

const sha256 = async (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

const FP_A = "11:18:1F:26:2D:34:3B:42:49:50:57:5E:65:6C:73:7A:81:88:8F:96:9D:A4:AB:B2:B9:C0:C7:CE:D5:DC:E3:EA";
const FP_B = "22:29:30:37:3E:45:4C:53:5A:61:68:6F:76:7D:84:8B:92:99:A0:A7:AE:B5:BC:C3:CA:D1:D8:DF:E6:ED:F4:FB";
const FP_M1 = "33:3A:41:48:4F:56:5D:64:6B:72:79:80:87:8E:95:9C:A3:AA:B1:B8:BF:C6:CD:D4:DB:E2:E9:F0:F7:FE:05:0C";
const FP_M2 = "44:4B:52:59:60:67:6E:75:7C:83:8A:91:98:9F:A6:AD:B4:BB:C2:C9:D0:D7:DE:E5:EC:F3:FA:01:08:0F:16:1D";

/** A minimal SDP with the fingerprint at session level and, optionally, media level. */
function sdp(fingerprint: string, extraMediaLines: string[] = []): string {
  return [
    "v=0",
    "o=- 4611731400430051336 2 IN IP4 127.0.0.1",
    "s=-",
    "t=0 0",
    `a=fingerprint:sha-256 ${fingerprint}`,
    "m=audio 9 UDP/TLS/RTP/SAVPF 111",
    "c=IN IP4 0.0.0.0",
    ...extraMediaLines,
    "a=rtpmap:111 opus/48000/2",
    ""
  ].join("\r\n");
}

const CODE_FORMAT = /^\d{5} \d{5} \d{5} \d{5}$/;

describe("safety code", () => {
  it("gives a fixed code for a fixed example", async () => {
    // Expected value computed independently with node:crypto (see the commit that added this test)
    expect(await computeSafetyCode(sdp(FP_A), sdp(FP_B), sha256)).toBe("30196 63008 10101 85533");
  });

  it("is the same for both sides (local and remote swapped)", async () => {
    const alice = await computeSafetyCode(sdp(FP_A), sdp(FP_B), sha256);
    const bob = await computeSafetyCode(sdp(FP_B), sdp(FP_A), sha256);
    expect(alice).toMatch(CODE_FORMAT);
    expect(bob).toBe(alice);
  });

  it("changes when either fingerprint changes", async () => {
    const base = await computeSafetyCode(sdp(FP_A), sdp(FP_B), sha256);
    expect(await computeSafetyCode(sdp(FP_M1), sdp(FP_B), sha256)).not.toBe(base);
    expect(await computeSafetyCode(sdp(FP_A), sdp(FP_M1), sha256)).not.toBe(base);
  });

  it("changes when an extra fingerprint is added to an SDP", async () => {
    const base = await computeSafetyCode(sdp(FP_A), sdp(FP_B), sha256);
    const extra = sdp(FP_B, [`a=fingerprint:sha-256 ${FP_M1}`]);
    expect(await computeSafetyCode(sdp(FP_A), extra, sha256)).not.toBe(base);
    const otherAlgorithm = sdp(FP_B, [`a=fingerprint:sha-1 ${FP_M1.slice(0, 59)}`]);
    expect(await computeSafetyCode(sdp(FP_A), otherAlgorithm, sha256)).not.toBe(base);
  });

  it("ignores letter case, duplicate lines, LF line endings and line order", async () => {
    const base = await computeSafetyCode(sdp(FP_A), sdp(FP_B), sha256);
    const noisy = sdp(FP_B.toLowerCase(), [`a=fingerprint:SHA-256 ${FP_B}`]).replace(/\r\n/g, "\n");
    expect(await computeSafetyCode(sdp(FP_A), noisy, sha256)).toBe(base);

    const twoLines = (x: string, y: string) => sdp(x, [`a=fingerprint:sha-256 ${y}`]);
    expect(fingerprintBlock(twoLines(FP_A, FP_B))).toBe(fingerprintBlock(twoLines(FP_B, FP_A)));
  });

  it("reads session and media level fingerprints", () => {
    expect(fingerprintBlock(sdp(FP_B, [`a=fingerprint:sha-256 ${FP_A}`]))).toBe(
      `sha-256 ${FP_A},sha-256 ${FP_B}`
    );
  });

  it("fails, never returning a code, when a side has no fingerprint", async () => {
    await expect(computeSafetyCode("v=0\r\n", sdp(FP_B), sha256)).rejects.toThrow();
    await expect(computeSafetyCode(sdp(FP_A), "v=0\r\n", sha256)).rejects.toThrow();
    await expect(computeSafetyCode("", "", sha256)).rejects.toThrow();
  });

  it("fails on a malformed fingerprint line", async () => {
    const bad = sdp(FP_B, ["a=fingerprint:sha-256 not-hex"]);
    await expect(computeSafetyCode(sdp(FP_A), bad, sha256)).rejects.toThrow();
  });

  it("fails when sha256 fails or returns garbage", async () => {
    const failing = async () => {
      throw new Error("crypto.subtle is not available");
    };
    await expect(computeSafetyCode(sdp(FP_A), sdp(FP_B), failing)).rejects.toThrow();
    await expect(computeSafetyCode(sdp(FP_A), sdp(FP_B), async () => "abc")).rejects.toThrow();
  });

  it("detects a man-in-the-middle: each side sees a different attacker key, so the codes differ", async () => {
    // The server swaps the SDPs: Alice talks to the attacker's M1, Bob to the attacker's M2.
    const aliceCode = await computeSafetyCode(sdp(FP_A), sdp(FP_M1), sha256);
    const bobCode = await computeSafetyCode(sdp(FP_B), sdp(FP_M2), sha256);
    expect(aliceCode).toMatch(CODE_FORMAT);
    expect(bobCode).toMatch(CODE_FORMAT);
    expect(aliceCode).not.toBe(bobCode);
  });
});
