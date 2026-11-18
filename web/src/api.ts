import {
  AuthResponseSchema,
  ContactsListResponseSchema,
  AddContactResponseSchema,
  CreateInviteResponseSchema,
  ApiErrorResponseSchema,
  type RegisterRequest,
  type LoginRequest,
  type AuthResponse,
  type AuthUser,
  type Contact,
  type CreateInviteResponse
} from "@securecall/shared";

const TOKEN_STORAGE_KEY = "securecall_auth_token";
const USER_STORAGE_KEY = "securecall_auth_user";

function getSessionStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      return window.sessionStorage;
    }
    if (typeof sessionStorage !== "undefined") {
      return sessionStorage;
    }
  } catch {
    // Ignore error
  }
  return null;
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

class ApiClient {
  private inMemoryToken: string | null = null;
  private currentUser: AuthUser | null = null;
  private baseUrl: string;

  constructor(baseUrl = "") {
    this.baseUrl = baseUrl;
    this.restoreSession();
  }

  private restoreSession(): void {
    try {
      const storage = getSessionStorage();
      if (storage) {
        const storedToken = storage.getItem(TOKEN_STORAGE_KEY);
        const storedUser = storage.getItem(USER_STORAGE_KEY);
        if (storedToken && storedUser) {
          this.inMemoryToken = storedToken;
          this.currentUser = JSON.parse(storedUser) as AuthUser;
        }
      }
    } catch {
      // Ignore sessionStorage access errors (e.g. private mode or storage disabled)
    }
  }

  public setSession(auth: AuthResponse): void {
    this.inMemoryToken = auth.token;
    this.currentUser = auth.user;

    try {
      const storage = getSessionStorage();
      if (storage) {
        storage.setItem(TOKEN_STORAGE_KEY, auth.token);
        storage.setItem(USER_STORAGE_KEY, JSON.stringify(auth.user));
      }
    } catch {
      // Ignore storage errors
    }
  }

  public clearSession(): void {
    this.inMemoryToken = null;
    this.currentUser = null;

    try {
      const storage = getSessionStorage();
      if (storage) {
        storage.removeItem(TOKEN_STORAGE_KEY);
        storage.removeItem(USER_STORAGE_KEY);
      }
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
    options: RequestInit = {},
    requiresAuth = false
  ): Promise<T> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(options.headers as Record<string, string> || {})
    };

    if (requiresAuth) {
      const token = this.getToken();
      if (!token) {
        throw new ApiError("Authentication required: no active session", 401, "UNAUTHORIZED");
      }
      headers["Authorization"] = `Bearer ${token}`;
    }

    const url = `${this.baseUrl}${endpoint}`;
    let response: Response;
    try {
      response = await fetch(url, {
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
}

export const api = new ApiClient();
export { ApiClient };
