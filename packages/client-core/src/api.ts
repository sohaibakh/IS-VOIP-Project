import {
  AuthResponseSchema,
  ContactsListResponseSchema,
  AddContactResponseSchema,
  CreateInviteResponseSchema,
  IceConfigResponseSchema,
  RegisterDeviceResponseSchema,
  ApiErrorResponseSchema,
  type DevicePlatform,
  type RegisterDeviceResponse,
  type RegisterRequest,
  type LoginRequest,
  type AuthResponse,
  type AuthUser,
  type Contact,
  type CreateInviteResponse,
  type IceServer
} from "@securecall/shared";
import type { FetchFn, FetchInit, FetchResponse, SessionStorageLike } from "./platform.js";

const TOKEN_STORAGE_KEY = "securecall_auth_token";
const USER_STORAGE_KEY = "securecall_auth_user";

/** Every key the API client stores. */
export const SESSION_STORAGE_KEYS = [TOKEN_STORAGE_KEY, USER_STORAGE_KEY];

export interface ApiClientDeps {
  /** Server address, e.g. "http://192.168.1.20:3000". Leave out for same-origin requests. */
  baseUrl?: string;
  fetch: FetchFn;
  /** Keeps the session between launches. For asynchronous storage see `loadAsyncStorage`. */
  storage: SessionStorageLike;
}

export class ApiError extends Error {
  public statusCode: number;
  public errorCode?: string;

  constructor(message: string, statusCode: number, errorCode?: string) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.errorCode = errorCode;
  }
}

export class ApiClient {
  private inMemoryToken: string | null = null;
  private currentUser: AuthUser | null = null;
  private baseUrl: string;
  private fetchFn: FetchFn;
  private storage: SessionStorageLike;

  constructor(deps: ApiClientDeps) {
    this.baseUrl = deps.baseUrl ?? "";
    this.fetchFn = deps.fetch;
    this.storage = deps.storage;
    this.restoreSession();
  }

  private restoreSession(): void {
    try {
      const storedToken = this.storage.getItem(TOKEN_STORAGE_KEY);
      const storedUser = this.storage.getItem(USER_STORAGE_KEY);
      if (storedToken && storedUser) {
        this.inMemoryToken = storedToken;
        this.currentUser = JSON.parse(storedUser) as AuthUser;
      }
    } catch {
      // Ignore storage access errors (e.g. private mode or storage disabled)
    }
  }

  public setSession(auth: AuthResponse): void {
    this.inMemoryToken = auth.token;
    this.currentUser = auth.user;

    try {
      this.storage.setItem(TOKEN_STORAGE_KEY, auth.token);
      this.storage.setItem(USER_STORAGE_KEY, JSON.stringify(auth.user));
    } catch {
      // Ignore storage errors
    }
  }

  public clearSession(): void {
    this.inMemoryToken = null;
    this.currentUser = null;

    try {
      this.storage.removeItem(TOKEN_STORAGE_KEY);
      this.storage.removeItem(USER_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  public getToken(): string | null {
    if (this.inMemoryToken) return this.inMemoryToken;
    this.restoreSession();
    return this.inMemoryToken;
  }

  public getCurrentUser(): AuthUser | null {
    if (this.currentUser) return this.currentUser;
    this.restoreSession();
    return this.currentUser;
  }

  public isAuthenticated(): boolean {
    return Boolean(this.getToken());
  }

  private async request<T>(
    endpoint: string,
    options: FetchInit = {},
    requiresAuth = false
  ): Promise<T> {
    // Only claim a JSON body when there is one: Fastify rejects an empty JSON body with 400
    const headers: Record<string, string> = {
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {})
    };

    if (requiresAuth) {
      const token = this.getToken();
      if (!token) {
        throw new ApiError("Authentication required: no active session", 401, "UNAUTHORIZED");
      }
      headers["Authorization"] = `Bearer ${token}`;
    }

    const url = `${this.baseUrl}${endpoint}`;
    let response: FetchResponse;
    try {
      response = await this.fetchFn(url, {
        ...options,
        headers
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Network error";
      throw new ApiError(`Network request failed: ${message}`, 0, "NETWORK_ERROR");
    }

    let responseData: unknown = null;
    const text = await response.text();
    if (text) {
      try {
        responseData = JSON.parse(text);
      } catch {
        responseData = text;
      }
    }

    if (!response.ok) {
      const parsedError = ApiErrorResponseSchema.safeParse(responseData);
      if (parsedError.success) {
        throw new ApiError(
          parsedError.data.message,
          parsedError.data.statusCode || response.status,
          parsedError.data.error
        );
      }

      const defaultMessage =
        typeof responseData === "object" && responseData && "message" in responseData
          ? String((responseData as { message: unknown }).message)
          : response.statusText || "Request failed";

      throw new ApiError(defaultMessage, response.status);
    }

    return responseData as T;
  }

  public async register(payload: RegisterRequest): Promise<AuthResponse> {
    const rawData = await this.request<unknown>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload)
    });

    const parsed = AuthResponseSchema.safeParse(rawData);
    if (!parsed.success) {
      throw new ApiError("Invalid response structure from register endpoint", 500, "SCHEMA_VALIDATION_ERROR");
    }

    this.setSession(parsed.data);
    return parsed.data;
  }

  public async login(payload: LoginRequest): Promise<AuthResponse> {
    const rawData = await this.request<unknown>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload)
    });

    const parsed = AuthResponseSchema.safeParse(rawData);
    if (!parsed.success) {
      throw new ApiError("Invalid response structure from login endpoint", 500, "SCHEMA_VALIDATION_ERROR");
    }

    this.setSession(parsed.data);
    return parsed.data;
  }

  public async getContacts(): Promise<Contact[]> {
    const rawData = await this.request<unknown>("/api/contacts", {
      method: "GET"
    }, true);

    const parsed = ContactsListResponseSchema.safeParse(rawData);
    if (!parsed.success) {
      throw new ApiError("Invalid response structure from contacts endpoint", 500, "SCHEMA_VALIDATION_ERROR");
    }

    return parsed.data.contacts;
  }

  public async addContact(username: string): Promise<Contact> {
    const rawData = await this.request<unknown>("/api/contacts", {
      method: "POST",
      body: JSON.stringify({ username })
    }, true);

    const parsed = AddContactResponseSchema.safeParse(rawData);
    if (!parsed.success) {
      throw new ApiError("Invalid response structure from add contact endpoint", 500, "SCHEMA_VALIDATION_ERROR");
    }

    return parsed.data;
  }

  public async createInvite(): Promise<CreateInviteResponse> {
    const rawData = await this.request<unknown>("/api/invites", {
      method: "POST"
    }, true);

    const parsed = CreateInviteResponseSchema.safeParse(rawData);
    if (!parsed.success) {
      throw new ApiError("Invalid response structure from create invite endpoint", 500, "SCHEMA_VALIDATION_ERROR");
    }

    return parsed.data;
  }

  /** STUN/TURN servers from the server, so clients don't hardcode TURN credentials. */
  public async getIceConfig(): Promise<IceServer[]> {
    const rawData = await this.request<unknown>("/api/ice-config", {
      method: "GET"
    }, true);

    const parsed = IceConfigResponseSchema.safeParse(rawData);
    if (!parsed.success) {
      throw new ApiError("Invalid response structure from ice-config endpoint", 500, "SCHEMA_VALIDATION_ERROR");
    }

    return parsed.data.iceServers;
  }

  /**
   * Registers this device's push token (docs/push.md §1). Call after login and whenever the token changes;
   * registering a known token again keeps the same id.
   */
  public async registerDevice(platform: DevicePlatform, token: string): Promise<RegisterDeviceResponse> {
    const rawData = await this.request<unknown>("/api/devices", {
      method: "POST",
      body: JSON.stringify({ platform, token })
    }, true);

    const parsed = RegisterDeviceResponseSchema.safeParse(rawData);
    if (!parsed.success) {
      throw new ApiError("Invalid response structure from register device endpoint", 500, "SCHEMA_VALIDATION_ERROR");
    }

    return parsed.data;
  }

  /** Removes a registered push device, e.g. on logout. A 404 means it is already gone and is not an error. */
  public async unregisterDevice(deviceId: string): Promise<void> {
    try {
      await this.request<unknown>(`/api/devices/${encodeURIComponent(deviceId)}`, { method: "DELETE" }, true);
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 404) return;
      throw err;
    }
  }
}

/** REST client for the SecureCall server. Validates every response with the shared zod schemas. */
export function createApiClient(deps: ApiClientDeps): ApiClient {
  return new ApiClient(deps);
}
