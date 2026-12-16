import type { SessionStorageLike } from "./platform.js";
import { SESSION_STORAGE_KEYS } from "./api.js";

/** Storage whose calls return promises, like secure storage on phones. */
export interface AsyncStorageLike {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<unknown>;
  removeItem(key: string): Promise<unknown>;
}

/**
 * Lets `createApiClient` use asynchronous storage: reads the saved session once,
 * then answers from memory and writes changes through in order.
 *
 *   const storage = await loadAsyncStorage(secureStorage);
 *   const api = createApiClient({ storage, ... });
 */
export async function loadAsyncStorage(source: AsyncStorageLike): Promise<SessionStorageLike> {
  const cache = new Map<string, string>();
  for (const key of SESSION_STORAGE_KEYS) {
    try {
      const value = await source.getItem(key);
      if (value !== null) cache.set(key, value);
    } catch {
      // Unreadable storage is treated as "not logged in"
    }
  }

  // One write at a time, so a logout can't be overtaken by an earlier login write
  let writes: Promise<unknown> = Promise.resolve();
  const write = (task: () => Promise<unknown>) => {
    writes = writes.then(task).catch(() => {
      // Ignore storage errors, same as the synchronous case
    });
  };

  return {
    getItem: (key) => cache.get(key) ?? null,
    setItem: (key, value) => {
      cache.set(key, value);
      write(() => source.setItem(key, value));
    },
    removeItem: (key) => {
      cache.delete(key);
      write(() => source.removeItem(key));
    }
  };
}
