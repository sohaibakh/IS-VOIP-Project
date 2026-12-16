import { ApiError, createApiClient } from "@securecall/client-core";
import { sessionStorageAdapter } from "./platform.js";

/** The one API client of the web app (same-origin requests, session kept per tab). */
export const api = createApiClient({
  fetch: (url, init) => fetch(url, init),
  storage: sessionStorageAdapter
});

export { ApiError };
