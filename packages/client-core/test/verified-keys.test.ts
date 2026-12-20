import { describe, it, expect } from "vitest";
import { createVerifiedKeyStore, type AsyncStorageLike } from "../src/index.js";

const ALICE = "11111111-1111-4111-8111-111111111111";
const CAROL = "33333333-3333-4333-8333-333333333333";
const BOB = "22222222-2222-4222-8222-222222222222";

function memoryStorage(): AsyncStorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (k) => data.get(k) ?? null,
    setItem: async (k, v) => void data.set(k, v),
    removeItem: async (k) => void data.delete(k)
  };
}

describe("verified key store", () => {
  it("is empty at first, then remembers verified keys without duplicates", async () => {
    const store = createVerifiedKeyStore(memoryStorage(), () => ALICE);
    expect(await store.get(BOB)).toEqual([]);
    await store.add(BOB, "sha-256 AA:BB");
    await store.add(BOB, "sha-256 AA:BB");
    expect(await store.get(BOB)).toEqual(["sha-256 AA:BB"]);
  });

  it("keeps several devices per contact, and forgets them all on remove", async () => {
    const store = createVerifiedKeyStore(memoryStorage(), () => ALICE);
    await store.add(BOB, "sha-256 AA:BB");
    await store.add(BOB, "sha-256 CC:DD");
    expect(await store.get(BOB)).toEqual(["sha-256 AA:BB", "sha-256 CC:DD"]);
    await store.remove(BOB);
    expect(await store.get(BOB)).toEqual([]);
  });

  it("keeps each logged-in user's verifications apart", async () => {
    const storage = memoryStorage();
    let owner = ALICE;
    const store = createVerifiedKeyStore(storage, () => owner);
    await store.add(BOB, "sha-256 AA:BB");
    owner = CAROL;
    expect(await store.get(BOB)).toEqual([]);
    expect([...storage.data.keys()]).toEqual([`securecall_verified_${ALICE}_${BOB}`]);
  });

  it("refuses to work without a logged-in user or with an odd id", async () => {
    await expect(createVerifiedKeyStore(memoryStorage(), () => null).get(BOB)).rejects.toThrow();
    const store = createVerifiedKeyStore(memoryStorage(), () => ALICE);
    await expect(store.get("../x")).rejects.toThrow();
    await expect(store.add(BOB, "")).rejects.toThrow();
  });

  it("reports a corrupt record, and replaces it on the next add", async () => {
    const storage = memoryStorage();
    const store = createVerifiedKeyStore(storage, () => ALICE);
    storage.data.set(`securecall_verified_${ALICE}_${BOB}`, '{"not":"a list"}');
    await expect(store.get(BOB)).rejects.toThrow();
    await store.add(BOB, "sha-256 AA:BB");
    expect(await store.get(BOB)).toEqual(["sha-256 AA:BB"]);
  });
});
