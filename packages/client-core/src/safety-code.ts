// Safety code: a short number both callers read aloud to detect a man-in-the-middle
// on the signaling server. It hashes the DTLS certificate fingerprints that WebRTC
// already puts in each side's SDP. No custom encryption: DTLS-SRTP stays as it is.

/** SHA-256 of the UTF-8 text, as lowercase hex. Provided by the platform. */
export type Sha256 = (text: string) => Promise<string>;

const DOMAIN = "securecall-safety-code-v1\n";
const FINGERPRINT_LINE = /^a=fingerprint:(.*)$/i;
const FINGERPRINT_VALUE = /^(\S+)\s+([0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2})+)$/;

/**
 * Every `a=fingerprint` line of an SDP (session and media level), normalized
 * ("sha-256 AB:CD:..."), deduplicated, sorted and joined with ",".
 * Returns "" when there is none. Throws on a malformed fingerprint line.
 */
export function fingerprintBlock(sdp: string): string {
  const found = new Set<string>();
  for (const rawLine of sdp.split(/\r?\n/)) {
    const line = FINGERPRINT_LINE.exec(rawLine.trim());
    if (!line) continue;
    const value = FINGERPRINT_VALUE.exec(line[1].trim());
    if (!value) throw new Error("Malformed fingerprint line in SDP");
    found.add(`${value[1].toLowerCase()} ${value[2].toUpperCase()}`);
  }
  return [...found].sort().join(",");
}

/**
 * The safety code for a call, e.g. "48213 90577 12046 66318".
 * Caller and callee get the same code, because the two sides are sorted.
 * Throws (never returns a code) if either SDP has no fingerprint or sha256 fails.
 */
export async function computeSafetyCode(localSdp: string, remoteSdp: string, sha256: Sha256): Promise<string> {
  const local = fingerprintBlock(localSdp);
  const remote = fingerprintBlock(remoteSdp);
  if (!local || !remote) {
    throw new Error("SDP has no DTLS fingerprint");
  }

  const [first, second] = [local, remote].sort();
  const hex = String(await sha256(`${DOMAIN}${first}\n${second}`)).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hex)) {
    throw new Error("sha256 did not return 64 hex characters");
  }

  const groups: string[] = [];
  for (let i = 0; i < 4; i++) {
    const value = parseInt(hex.slice(i * 10, i * 10 + 10), 16) % 100000;
    groups.push(String(value).padStart(5, "0"));
  }
  return groups.join(" ");
}
