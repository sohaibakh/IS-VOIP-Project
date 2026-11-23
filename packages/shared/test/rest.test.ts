import { describe, it, expect } from "vitest";
import {
  RegisterRequestSchema,
  LoginRequestSchema,
  AuthResponseSchema,
  ContactSchema,
  ContactsListResponseSchema,
  AddContactRequestSchema,
  CreateInviteResponseSchema,
<<<<<<< HEAD
  IceConfigResponseSchema
=======
  RegisterDeviceRequestSchema,
  RegisterDeviceResponseSchema,
  DeviceIdParamsSchema
>>>>>>> origin/feat/server-devices
} from "../src/index.js";

describe("REST Request & Response Schemas", () => {
  describe("RegisterRequestSchema", () => {
    it("accepts valid registration input", () => {
      const data = {
        username: "alice_01",
        password: "securePassword123",
        inviteCode: "inv_abc123"
      };
      const parsed = RegisterRequestSchema.parse(data);
      expect(parsed.username).toBe("alice_01");
      expect(parsed.password).toBe("securePassword123");
      expect(parsed.inviteCode).toBe("inv_abc123");
    });

    it("rejects username shorter than 3 chars or with invalid chars", () => {
      expect(() =>
        RegisterRequestSchema.parse({
          username: "al",
          password: "securePassword123",
          inviteCode: "code"
        })
      ).toThrow();

      expect(() =>
        RegisterRequestSchema.parse({
          username: "alice with spaces",
          password: "securePassword123",
          inviteCode: "code"
        })
      ).toThrow();
    });

    it("rejects password shorter than 8 chars", () => {
      expect(() =>
        RegisterRequestSchema.parse({
          username: "alice",
          password: "short",
          inviteCode: "code"
        })
      ).toThrow();
    });

    it("rejects empty inviteCode", () => {
      expect(() =>
        RegisterRequestSchema.parse({
          username: "alice",
          password: "securePassword123",
          inviteCode: ""
        })
      ).toThrow();
    });
  });

  describe("LoginRequestSchema", () => {
    it("accepts valid login input", () => {
      const parsed = LoginRequestSchema.parse({
        username: "bob",
        password: "secretPassword"
      });
      expect(parsed.username).toBe("bob");
    });

    it("rejects empty fields", () => {
      expect(() =>
        LoginRequestSchema.parse({
          username: "",
          password: "password"
        })
      ).toThrow();
    });
  });

  describe("AuthResponseSchema", () => {
    it("validates token and auth user details", () => {
      const response = {
        token: "jwt.token.string",
        user: {
          userId: "11111111-1111-4111-8111-111111111111",
          username: "alice"
        }
      };
      const parsed = AuthResponseSchema.parse(response);
      expect(parsed.user.userId).toBe("11111111-1111-4111-8111-111111111111");
    });

    it("rejects non-UUID userId", () => {
      expect(() =>
        AuthResponseSchema.parse({
          token: "jwt.token.string",
          user: {
            userId: "not-uuid",
            username: "alice"
          }
        })
      ).toThrow();
    });
  });

  describe("Contacts schemas", () => {
    it("validates ContactSchema and ContactsListResponseSchema", () => {
      const contact = {
        userId: "22222222-2222-4222-8222-222222222222",
        username: "bob"
      };
      expect(ContactSchema.parse(contact)).toEqual(contact);

      const list = { contacts: [contact] };
      expect(ContactsListResponseSchema.parse(list)).toEqual(list);
    });

    it("validates AddContactRequestSchema", () => {
      const req = { username: "charlie" };
      expect(AddContactRequestSchema.parse(req)).toEqual({ username: "charlie" });
    });
  });

  describe("CreateInviteResponseSchema", () => {
    it("validates invite response", () => {
      const res = { code: "INVITE_12345" };
      expect(CreateInviteResponseSchema.parse(res)).toEqual(res);
    });
  });

  describe("IceConfigResponseSchema", () => {
    it("accepts STUN-only and STUN + TURN configs", () => {
      expect(IceConfigResponseSchema.parse({ iceServers: [] })).toEqual({ iceServers: [] });

      const config = {
        iceServers: [
          { urls: ["stun:192.168.1.20:3478"] },
          { urls: ["turn:192.168.1.20:3478?transport=udp"], username: "user", credential: "pass" }
        ]
      };
      expect(IceConfigResponseSchema.parse(config)).toEqual(config);
    });

    it("rejects non-STUN/TURN URLs and empty url lists", () => {
      expect(() => IceConfigResponseSchema.parse({ iceServers: [{ urls: ["http://example.com"] }] })).toThrow();
      expect(() => IceConfigResponseSchema.parse({ iceServers: [{ urls: [] }] })).toThrow();
    });
  });

  describe("Device schemas", () => {
    it("accepts android, ios and web devices and trims the token", () => {
      for (const platform of ["android", "ios", "web"]) {
        expect(RegisterDeviceRequestSchema.parse({ platform, token: "  fcm-token  " })).toEqual({
          platform,
          token: "fcm-token"
        });
      }
    });

    it("rejects unknown platforms and empty or oversized tokens", () => {
      expect(() => RegisterDeviceRequestSchema.parse({ platform: "windows", token: "t" })).toThrow();
      expect(() => RegisterDeviceRequestSchema.parse({ platform: "android", token: "   " })).toThrow();
      expect(() => RegisterDeviceRequestSchema.parse({ platform: "android", token: "x".repeat(4097) })).toThrow();
    });

    it("requires UUIDs for device ids", () => {
      const id = "44444444-4444-4444-8444-444444444444";
      expect(RegisterDeviceResponseSchema.parse({ id })).toEqual({ id });
      expect(DeviceIdParamsSchema.parse({ id })).toEqual({ id });
      expect(() => DeviceIdParamsSchema.parse({ id: "1" })).toThrow();
    });
  });
    });
  });
});
