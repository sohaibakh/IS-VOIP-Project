import { describe, it, expect, beforeEach, vi } from "vitest";
import { createApiClient, ApiError, type ApiClient } from "../src/index.js";

describe("ApiClient", () => {
  let client: ApiClient;
  const fetchMock = vi.fn();
  const mockStorage: Record<string, string> = {};

  beforeEach(() => {
    for (const key of Object.keys(mockStorage)) {
      delete mockStorage[key];
    }

    fetchMock.mockReset();
    client = createApiClient({
      baseUrl: "http://127.0.0.1:3000",
      fetch: fetchMock,
      storage: {
        getItem: (k: string) => mockStorage[k] || null,
        setItem: (k: string, v: string) => {
          mockStorage[k] = v;
        },
        removeItem: (k: string) => {
          delete mockStorage[k];
        }
      }
    });
  });

  it("handles register with successful zod validation", async () => {
    const mockAuthResponse = {
      token: "mock-jwt-token-xyz",
      user: {
        userId: "11111111-1111-4111-8111-111111111111",
        username: "alice"
      }
    };

    fetchMock.mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify(mockAuthResponse)
    });

    const result = await client.register({
      username: "alice",
      password: "password123",
      inviteCode: "inv_123"
    });

    expect(result).toEqual(mockAuthResponse);
    expect(client.getToken()).toBe("mock-jwt-token-xyz");
    expect(client.getCurrentUser()).toEqual(mockAuthResponse.user);
    expect(client.isAuthenticated()).toBe(true);
    expect(mockStorage["securecall_auth_token"]).toBe("mock-jwt-token-xyz");
  });

  it("rejects invalid response schema with schema validation error", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify({ invalid: true })
    });

    await expect(client.login({ username: "alice", password: "pwd" })).rejects.toThrow(
      "Invalid response structure from login endpoint"
    );
  });

  describe("push devices", () => {
    const deviceId = "6f1c0c55-0f2e-4d8a-9a43-1d2b8f1f3b7e";

    beforeEach(() => {
      client.setSession({
        token: "token-abc-123",
        user: { userId: "11111111-1111-4111-8111-111111111111", username: "alice" }
      });
    });

    it("registerDevice posts platform and token and returns the validated id", async () => {
      fetchMock.mockResolvedValue({ ok: true, status: 201, text: async () => JSON.stringify({ id: deviceId }) });

      await expect(client.registerDevice("android", "fcm-token-1")).resolves.toEqual({ id: deviceId });
      expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:3000/api/devices",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ platform: "android", token: "fcm-token-1" }),
          headers: expect.objectContaining({ Authorization: "Bearer token-abc-123" })
        })
      );
    });

    it("registerDevice rejects a response without a valid id", async () => {
      fetchMock.mockResolvedValue({ ok: true, status: 201, text: async () => JSON.stringify({ id: "not-a-uuid" }) });

      await expect(client.registerDevice("android", "fcm-token-1")).rejects.toMatchObject({
        errorCode: "SCHEMA_VALIDATION_ERROR"
      });
    });

    it("unregisterDevice sends DELETE for the device id", async () => {
      fetchMock.mockResolvedValue({ ok: true, status: 204, text: async () => "" });

      await expect(client.unregisterDevice(deviceId)).resolves.toBeUndefined();
      expect(fetchMock).toHaveBeenCalledWith(
        `http://127.0.0.1:3000/api/devices/${deviceId}`,
        expect.objectContaining({ method: "DELETE" })
      );
    });

    it("unregisterDevice treats 404 (already gone) as success", async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 404,
        statusText: "Not Found",
        text: async () => JSON.stringify({ error: "Not Found", message: "Device not found", statusCode: 404 })
      });

      await expect(client.unregisterDevice(deviceId)).resolves.toBeUndefined();
    });

    it("unregisterDevice still throws other errors", async () => {
      fetchMock.mockRejectedValue(new Error("offline"));

      await expect(client.unregisterDevice(deviceId)).rejects.toMatchObject({ errorCode: "NETWORK_ERROR" });
    });
  });

  it("parses structured API errors from server", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      statusText: "Bad Request",
      text: async () =>
        JSON.stringify({
          error: "INVALID_CREDENTIALS",
          message: "Incorrect username or password",
          statusCode: 400
        })
    });

    try {
      await client.login({ username: "alice", password: "bad" });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      const apiErr = err as ApiError;
      expect(apiErr.statusCode).toBe(400);
      expect(apiErr.errorCode).toBe("INVALID_CREDENTIALS");
      expect(apiErr.message).toBe("Incorrect username or password");
    }
  });

  it("adds Authorization header for authenticated endpoints", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      text: async () =>
        JSON.stringify({
          contacts: [
            { userId: "22222222-2222-4222-8222-222222222222", username: "bob" }
          ]
        })
    });

    client.setSession({
      token: "token-abc-123",
      user: { userId: "11111111-1111-4111-8111-111111111111", username: "alice" }
    });

    const contacts = await client.getContacts();
    expect(contacts).toHaveLength(1);
    expect(contacts[0].username).toBe("bob");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:3000/api/contacts",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer token-abc-123"
        })
      })
    );
  });

  it("getIceConfig returns the validated server list with auth", async () => {
    const iceServers = [{ urls: ["turn:192.168.1.20:3478"], username: "u", credential: "c" }];
    fetchMock.mockResolvedValue({ ok: true, text: async () => JSON.stringify({ iceServers }) });
    client.setSession({
      token: "token-abc-123",
      user: { userId: "11111111-1111-4111-8111-111111111111", username: "alice" }
    });

    await expect(client.getIceConfig()).resolves.toEqual(iceServers);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:3000/api/ice-config",
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer token-abc-123" }) })
    );
  });

  it("sends no JSON Content-Type on a request without a body (createInvite)", async () => {
    fetchMock.mockResolvedValue({ ok: true, text: async () => JSON.stringify({ code: "inv_abc", expiresAt: null }) });
    client.setSession({
      token: "token-abc-123",
      user: { userId: "11111111-1111-4111-8111-111111111111", username: "alice" }
    });

    await client.createInvite().catch(() => undefined);
    const init = fetchMock.mock.calls[0][1];
    expect(init.body).toBeUndefined();
    expect(init.headers["Content-Type"]).toBeUndefined();
  });

  it("sends a JSON Content-Type when there is a body", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401, text: async () => "" });
    await client.login({ username: "alice", password: "password123" }).catch(() => undefined);
    expect(fetchMock.mock.calls[0][1].headers["Content-Type"]).toBe("application/json");
  });

  it("clearSession removes in-memory and stored token", () => {
    client.setSession({
      token: "token-to-delete",
      user: { userId: "11111111-1111-4111-8111-111111111111", username: "alice" }
    });
    expect(client.isAuthenticated()).toBe(true);

    client.clearSession();
    expect(client.isAuthenticated()).toBe(false);
    expect(client.getToken()).toBeNull();
    expect(client.getCurrentUser()).toBeNull();
    expect(mockStorage["securecall_auth_token"]).toBeUndefined();
  });
});
