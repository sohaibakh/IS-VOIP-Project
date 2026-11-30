import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";
import type Database from "better-sqlite3";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createDatabase, Repository, runMigrations } from "../src/db/index.js";
import { FakePushSender } from "./fake-push-sender.js";

describe("Devices API (/api/devices)", () => {
  let app: FastifyInstance;
  let db: Database.Database;
  let repo: Repository;
  let tokenA: string;
  let tokenB: string;
  let userAId: string;
  let userBId: string;

  const testConfig = loadConfig({
    JWT_SECRET: "devices-test-secret-at-least-32-characters",
    SQLITE_DB_PATH: ":memory:",
    RATE_LIMIT_MAX_AUTH: "5",
    RATE_LIMIT_WINDOW_AUTH: "1 minute"
  });

  async function register(username: string, inviteCode: string) {
    repo.createInviteCode(inviteCode);
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { username, password: "password123", inviteCode }
    });
    return res.json() as { token: string; user: { userId: string } };
  }

  function postDevice(token: string | null, payload: unknown) {
    return app.inject({
      method: "POST",
      url: "/api/devices",
      headers: token ? { authorization: `Bearer ${token}` } : {},
      payload: payload as Record<string, unknown>
    });
  }

  function deleteDevice(token: string | null, id: string) {
    return app.inject({
      method: "DELETE",
      url: `/api/devices/${id}`,
      headers: token ? { authorization: `Bearer ${token}` } : {}
    });
  }

  beforeEach(async () => {
    db = createDatabase(":memory:");
    repo = new Repository(db);
    app = await buildApp({ config: testConfig, db, pushSender: new FakePushSender() });
    await app.ready();

    const a = await register("alice", "INV_A");
    const b = await register("bob", "INV_B");
    tokenA = a.token;
    userAId = a.user.userId;
    tokenB = b.token;
    userBId = b.user.userId;
  });

  afterEach(async () => {
    await app.close();
    db.close();
  });

  describe("auth required", () => {
    it("rejects POST and DELETE without a token", async () => {
      expect((await postDevice(null, { platform: "android", token: "t1" })).statusCode).toBe(401);
      expect((await deleteDevice(null, "44444444-4444-4444-8444-444444444444")).statusCode).toBe(401);
    });
  });

  describe("POST /api/devices", () => {
    it("registers a device and returns its id", async () => {
      const res = await postDevice(tokenA, { platform: "android", token: "fcm-token-1" });
      expect(res.statusCode).toBe(201);
      const { id } = res.json();
      expect(id).toMatch(/^[0-9a-f-]{36}$/);

      const devices = repo.getDevicesForUser(userAId);
      expect(devices).toHaveLength(1);
      expect(devices[0]).toMatchObject({ id, user_id: userAId, platform: "android", token: "fcm-token-1" });
    });

    it("returns 400 for an unknown platform or a missing token", async () => {
      const badPlatform = await postDevice(tokenA, { platform: "windows", token: "t" });
      expect(badPlatform.statusCode).toBe(400);
      expect(badPlatform.json().error).toBe("Bad Request");

      const missingToken = await postDevice(tokenA, { platform: "android" });
      expect(missingToken.statusCode).toBe(400);

      const emptyToken = await postDevice(tokenA, { platform: "android", token: "   " });
      expect(emptyToken.statusCode).toBe(400);
    });

    it("re-registering the same token for the same user keeps one row and the same id", async () => {
      const first = await postDevice(tokenA, { platform: "android", token: "same-token" });
      const second = await postDevice(tokenA, { platform: "android", token: "same-token" });
      expect(second.statusCode).toBe(201);
      expect(second.json().id).toBe(first.json().id);
      expect(repo.getDevicesForUser(userAId)).toHaveLength(1);
    });

    it("re-registering a token from another user moves it to the current user", async () => {
      const first = await postDevice(tokenA, { platform: "android", token: "shared-phone" });
      const second = await postDevice(tokenB, { platform: "android", token: "shared-phone" });

      expect(second.json().id).toBe(first.json().id);
      expect(repo.getDevicesForUser(userAId)).toHaveLength(0);
      expect(repo.getDevicesForUser(userBId)).toHaveLength(1);
    });

    it("returns 429 when the rate limit is exceeded", async () => {
      for (let i = 0; i < 5; i++) {
        expect((await postDevice(tokenA, { platform: "web", token: `t-${i}` })).statusCode).toBe(201);
      }
      const limited = await postDevice(tokenA, { platform: "web", token: "t-6" });
      expect(limited.statusCode).toBe(429);
      expect(limited.json().error).toBe("Too Many Requests");
    });
  });

  describe("DELETE /api/devices/:id", () => {
    it("lets the owner delete their device (204), then 404 on repeat", async () => {
      const { id } = (await postDevice(tokenA, { platform: "ios", token: "to-delete" })).json();

      const res = await deleteDevice(tokenA, id);
      expect(res.statusCode).toBe(204);
      expect(repo.getDevicesForUser(userAId)).toHaveLength(0);

      expect((await deleteDevice(tokenA, id)).statusCode).toBe(404);
    });

    it("returns 404 (not 403) when deleting another user's device, and keeps it", async () => {
      const { id } = (await postDevice(tokenA, { platform: "android", token: "alice-phone" })).json();

      const res = await deleteDevice(tokenB, id);
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: "Not Found", message: "Device not found" });
      expect(repo.getDevicesForUser(userAId)).toHaveLength(1);
    });

    it("returns the same 404 for a device id that never existed", async () => {
      const res = await deleteDevice(tokenA, "44444444-4444-4444-8444-444444444444");
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: "Not Found", message: "Device not found" });
    });

    it("returns 400 for an id that is not a UUID", async () => {
      const res = await deleteDevice(tokenA, "not-a-uuid");
      expect(res.statusCode).toBe(400);
    });
  });
});

describe("devices migration", () => {
  it("is idempotent and enforces platform and unique token at the DB level", () => {
    const db = createDatabase(":memory:");
    runMigrations(db); // running twice must not fail

    const repo = new Repository(db);
    repo.createInviteCode("X");
    const user = repo.registerUserWithInvite({ userId: "u1", username: "u1", passwordHash: "h", inviteCode: "X" });

    const insert = db.prepare("INSERT INTO devices (id, user_id, platform, token, created_at) VALUES (?, ?, ?, ?, ?)");
    expect(() => insert.run("d1", user.id, "blackberry", "t", "now")).toThrow(/CHECK/);
    insert.run("d2", user.id, "android", "dup", "now");
    expect(() => insert.run("d3", user.id, "android", "dup", "now")).toThrow(/UNIQUE/);
    db.close();
  });
});
