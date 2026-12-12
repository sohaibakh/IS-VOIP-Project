import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";
import type Database from "better-sqlite3";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createDatabase, Repository } from "../src/db/index.js";
import { FakePushSender } from "./fake-push-sender.js";

describe("Server Auth, Database & REST API", () => {
  let app: FastifyInstance;
  let db: Database.Database;
  let repo: Repository;
  const testConfig = loadConfig({
    JWT_SECRET: "test-secret-at-least-32-characters-long-key",
    JWT_EXPIRES_IN: "1h",
    SQLITE_DB_PATH: ":memory:",
    RATE_LIMIT_MAX_AUTH: "5",
    RATE_LIMIT_WINDOW_AUTH: "1 minute"
  });

  beforeEach(async () => {
    db = createDatabase(":memory:");
    repo = new Repository(db);
    app = await buildApp({ config: testConfig, db, pushSender: new FakePushSender() });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    db.close();
  });

  describe("Startup validation", () => {
    it("fails startup if JWT_SECRET is missing or empty", () => {
      expect(() => loadConfig({ JWT_SECRET: "" })).toThrow(/JWT_SECRET/);
    });
  });

  describe("POST /api/auth/register", () => {
    it("successfully registers a user with a valid invite code", async () => {
      repo.createInviteCode("INVITE_ALICE");

      const response = await app.inject({
        method: "POST",
        url: "/api/auth/register",
        payload: {
          username: "alice",
          password: "password123",
          inviteCode: "INVITE_ALICE"
        }
      });

      expect(response.statusCode).toBe(201);
      const body = response.json();
      expect(body.token).toBeDefined();
      expect(body.user.username).toBe("alice");
      expect(body.user.userId).toBeDefined();

      // Verify invite code marked used in database
      const invite = repo.findInviteCode("INVITE_ALICE");
      expect(invite?.used_by).toBe(body.user.userId);
      expect(invite?.used_at).toBeDefined();
    });

    it("rejects registration when invite code is reused", async () => {
      repo.createInviteCode("SINGLE_USE_CODE");

      // First use - succeeds
      const firstRes = await app.inject({
        method: "POST",
        url: "/api/auth/register",
        payload: {
          username: "user1",
          password: "password123",
          inviteCode: "SINGLE_USE_CODE"
        }
      });
      expect(firstRes.statusCode).toBe(201);

      // Second use with same code - rejected
      const secondRes = await app.inject({
        method: "POST",
        url: "/api/auth/register",
        payload: {
          username: "user2",
          password: "password123",
          inviteCode: "SINGLE_USE_CODE"
        }
      });
      expect(secondRes.statusCode).toBe(400);
      expect(secondRes.json().message).toMatch(/Invalid or already used invite code/i);
    });

    it("rejects registration with non-existent invite code", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/auth/register",
        payload: {
          username: "alice",
          password: "password123",
          inviteCode: "DOES_NOT_EXIST"
        }
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().message).toMatch(/Invalid or already used invite code/i);
    });

    it("rejects registration when username is already taken", async () => {
      repo.createInviteCode("CODE_1");
      repo.createInviteCode("CODE_2");

      await app.inject({
        method: "POST",
        url: "/api/auth/register",
        payload: {
          username: "bob",
          password: "password123",
          inviteCode: "CODE_1"
        }
      });

      const response = await app.inject({
        method: "POST",
        url: "/api/auth/register",
        payload: {
          username: "bob",
          password: "password123",
          inviteCode: "CODE_2"
        }
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().message).toMatch(/already taken/i);
    });

    it("rejects registration with invalid input (password too short)", async () => {
      repo.createInviteCode("VALID_CODE");

      const response = await app.inject({
        method: "POST",
        url: "/api/auth/register",
        payload: {
          username: "charlie",
          password: "123", // too short (< 8 chars)
          inviteCode: "VALID_CODE"
        }
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().error).toBe("Bad Request");
    });
  });

  describe("POST /api/auth/login", () => {
    beforeEach(async () => {
      repo.createInviteCode("LOGIN_TEST_INVITE");
      await app.inject({
        method: "POST",
        url: "/api/auth/register",
        payload: {
          username: "testuser",
          password: "correctPassword123",
          inviteCode: "LOGIN_TEST_INVITE"
        }
      });
    });

    it("successfully logs in with correct credentials", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: {
          username: "testuser",
          password: "correctPassword123"
        }
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.token).toBeDefined();
      expect(body.user.username).toBe("testuser");
    });

    it("rejects login with wrong password", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: {
          username: "testuser",
          password: "wrongPassword"
        }
      });

      expect(response.statusCode).toBe(401);
      expect(response.json().message).toMatch(/Invalid username or password/i);
    });

    it("rejects login for non-existent user", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: {
          username: "nonexistent",
          password: "password123"
        }
      });

      expect(response.statusCode).toBe(401);
      expect(response.json().message).toMatch(/Invalid username or password/i);
    });

    it("rejects login with invalid payload", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: {
          username: ""
        }
      });

      expect(response.statusCode).toBe(400);
    });
  });

  describe("Contacts API (/api/contacts)", () => {
    let tokenUserA: string;
    let userAId: string;
    let userBId: string;

    beforeEach(async () => {
      repo.createInviteCode("CODE_A");
      repo.createInviteCode("CODE_B");

      const resA = await app.inject({
        method: "POST",
        url: "/api/auth/register",
        payload: { username: "user_a", password: "password123", inviteCode: "CODE_A" }
      });
      tokenUserA = resA.json().token;
      userAId = resA.json().user.userId;

      const resB = await app.inject({
        method: "POST",
        url: "/api/auth/register",
        payload: { username: "user_b", password: "password123", inviteCode: "CODE_B" }
      });
      userBId = resB.json().user.userId;
    });

    it("rejects unauthenticated requests to GET and POST /api/contacts", async () => {
      const getRes = await app.inject({
        method: "GET",
        url: "/api/contacts"
      });
      expect(getRes.statusCode).toBe(401);

      const postRes = await app.inject({
        method: "POST",
        url: "/api/contacts",
        payload: { username: "user_b" }
      });
      expect(postRes.statusCode).toBe(401);
    });

    it("looks up and adds a contact, and retrieves contact list", async () => {
      // Initially empty contacts
      const initialGet = await app.inject({
        method: "GET",
        url: "/api/contacts",
        headers: { authorization: `Bearer ${tokenUserA}` }
      });
      expect(initialGet.statusCode).toBe(200);
      expect(initialGet.json().contacts).toEqual([]);

      // Add user_b as contact
      const addRes = await app.inject({
        method: "POST",
        url: "/api/contacts",
        headers: { authorization: `Bearer ${tokenUserA}` },
        payload: { username: "user_b" }
      });
      expect(addRes.statusCode).toBe(200);
      expect(addRes.json()).toEqual({
        userId: userBId,
        username: "user_b"
      });

      // Now contacts contains user_b
      const afterGet = await app.inject({
        method: "GET",
        url: "/api/contacts",
        headers: { authorization: `Bearer ${tokenUserA}` }
      });
      expect(afterGet.statusCode).toBe(200);
      expect(afterGet.json().contacts).toEqual([
        {
          userId: userBId,
          username: "user_b"
        }
      ]);
    });

    it("returns 404 when adding non-existent user", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/contacts",
        headers: { authorization: `Bearer ${tokenUserA}` },
        payload: { username: "ghost_user" }
      });
      expect(response.statusCode).toBe(404);
      expect(response.json().message).toMatch(/User not found/i);
    });

    it("returns 400 when attempting to add self as contact", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/contacts",
        headers: { authorization: `Bearer ${tokenUserA}` },
        payload: { username: "user_a" }
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().message).toMatch(/Cannot add yourself/i);
    });
  });

  describe("Invites API (/api/invites)", () => {
    let token: string;

    beforeEach(async () => {
      repo.createInviteCode("INITIAL_INVITE");
      const reg = await app.inject({
        method: "POST",
        url: "/api/auth/register",
        payload: { username: "inviter", password: "password123", inviteCode: "INITIAL_INVITE" }
      });
      token = reg.json().token;
    });

    it("rejects unauthenticated requests to POST /api/invites", async () => {
      const res = await app.inject({
        method: "POST",
        url: "/api/invites"
      });
      expect(res.statusCode).toBe(401);
    });

    it("creates invite code and limits to 5 unused codes per user", async () => {
      // Create 5 codes successfully
      for (let i = 1; i <= 5; i++) {
        const res = await app.inject({
          method: "POST",
          url: "/api/invites",
          headers: { authorization: `Bearer ${token}` }
        });
        expect(res.statusCode).toBe(201);
        expect(res.json().code).toMatch(/^sc_inv_/);
      }

      // 6th attempt should fail due to 5-limit rule
      const sixthRes = await app.inject({
        method: "POST",
        url: "/api/invites",
        headers: { authorization: `Bearer ${token}` }
      });
      expect(sixthRes.statusCode).toBe(400);
      expect(sixthRes.json().message).toMatch(/Maximum limit of 5 unused invite codes/i);
    });
  });

  describe("Rate limiting on /api/auth/*", () => {
    it("returns 429 when auth rate limit is exceeded", async () => {
      // testConfig has RATE_LIMIT_MAX_AUTH = 5
      for (let i = 0; i < 5; i++) {
        await app.inject({
          method: "POST",
          url: "/api/auth/login",
          payload: { username: "someone", password: "wrong" }
        });
      }

      // 6th request within window exceeds rate limit
      const rateLimitedRes = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { username: "someone", password: "wrong" }
      });

      expect(rateLimitedRes.statusCode).toBe(429);
      expect(rateLimitedRes.json().error).toBe("Too Many Requests");
    });
  });
});
