// Keys the user has verified by comparing the safety code aloud, kept on this device only.
// A key here is a contact's normalized fingerprint set (see fingerprintBlock), not a secret.
import type { AsyncStorageLike } from "./async-storage.js";

export interface VerifiedKeyStore {
  /** Fingerprint sets this user verified for the contact; [] if none. */
  get(peerId: string): Promise<string[]>;
  /** Remembers a verified fingerprint set for the contact (a contact can have several devices). */
  add(peerId: string, fingerprints: string): Promise<void>;
  /** Forgets every verified key of the contact, e.g. after they got a new phone. */
  remove(peerId: string): Promise<void>;
}

// UUIDs in practice. Also keeps keys valid for expo-secure-store ([A-Za-z0-9._-]).
const ID = /^[A-Za-z0-9-]{1,64}$/;
const PREFIX = "securecall_verified_";

/**
 * One storage entry per (logged-in user, contact). `getOwnerId` returns the logged-in
 * user's id, so two accounts on one device never share verifications.
 */
export function createVerifiedKeyStore(
  storage: AsyncStorageLike,
  getOwnerId: () => string | null | undefined
): VerifiedKeyStore {
  function keyFor(peerId: string): string {
    const ownerId = getOwnerId();
    if (!ownerId || !ID.test(ownerId) || !ID.test(peerId)) {
      throw new Error("Not logged in, or invalid contact id");
    }
    return `${PREFIX}${ownerId}_${peerId}`;
  }

  async function get(peerId: string): Promise<string[]> {
    const raw = await storage.getItem(keyFor(peerId));
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.every((v) => typeof v === "string" && v.length > 0)) {
      throw new Error("Corrupt verified-key record");
    }
    return parsed;
  }

  return {
    get,
    async add(peerId, fingerprints) {
      if (!fingerprints) throw new Error("Nothing to verify");
      const key = keyFor(peerId);
      let current: string[] = [];
      try {
        current = await get(peerId);
      } catch {
        // A corrupt record is replaced
      }
      if (!current.includes(fingerprints)) current.push(fingerprints);
      await storage.setItem(key, JSON.stringify(current));
    },
    async remove(peerId) {
      await storage.removeItem(keyFor(peerId));
    }
  };
}
