import { describe, it, expect } from "vitest";
import { createApiClient, loadAsyncStorage, type AsyncStorageLike } from "../src/index.js";

const ALICE = { userId: "11111111-1111-4111-8111-111111111111", username: "alice" };

/** Asynchronous storage where each write takes a given time. */
function fakeSecureStorage(initial: Record<string, string> = {}, delayMs: () => number = () => 0) {
  const data = new Map(Object.entries(initial));
  const wait = () => new Promise((resolve) => setTimeout(resolve, delayMs()));
  const storage: AsyncStorageLike = {
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => {
      await wait();
      data.set(key, value);
    },
    removeItem: async (key) => {
      await wait();
      data.delete(key);
    }
  };
  return { data, storage };
}

function createApi(storage: Awaited<ReturnType<typeof loadAsyncStorage>>) {
  return createApiClient({
    storage,
    fetch: async () => {
      throw new Error("not used");
    }
  });
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

describe("loadAsyncStorage", () => {
  it("restores a saved session immediately after loading", async () => {
    const { storage } = fakeSecureStorage({
      securecall_auth_token: "saved-jwt",
      securecall_auth_user: JSON.stringify(ALICE)
    });
    const api = createApi(await loadAsyncStorage(storage));
    expect(api.getToken()).toBe("saved-jwt");
    expect(api.getCurrentUser()).toEqual(ALICE);
  });

  it("writes login and logout through to the real storage", async () => {
    const { data, storage } = fakeSecureStorage();
    const api = createApi(await loadAsyncStorage(storage));

    api.setSession({ token: "jwt", user: ALICE });
    expect(api.getToken()).toBe("jwt");
    await settle();
    expect(data.get("securecall_auth_token")).toBe("jwt");

    api.clearSession();
    expect(api.getToken()).toBeNull();
    await settle();
    expect(data.size).toBe(0);
  });

  it("a logout right after a login is never overtaken by the slower login write", async () => {
    const delays = [40, 30, 0, 0];
    const { data, storage } = fakeSecureStorage({}, () => delays.shift() ?? 0);
    const api = createApi(await loadAsyncStorage(storage));
    api.setSession({ token: "jwt", user: ALICE });
    api.clearSession();
    await settle();
    await settle();
    expect(data.size).toBe(0);
  });

  it("treats failing storage as logged out and keeps the session in memory", async () => {
    const fail = async () => {
      throw new Error("keystore unavailable");
    };
    const api = createApi(await loadAsyncStorage({ getItem: fail, setItem: fail, removeItem: fail }));
    expect(api.getToken()).toBeNull();
    api.setSession({ token: "jwt", user: ALICE });
    await settle();
    expect(api.getToken()).toBe("jwt");
  });
});
