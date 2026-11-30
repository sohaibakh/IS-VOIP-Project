import { describe, it, expect, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";
import { IceConfigResponseSchema } from "@securecall/shared";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createDatabase, Repository } from "../src/db/index.js";
import { FakePushSender } from "./fake-push-sender.js";

const baseEnv = {
  JWT_SECRET: "ice-config-test-secret-at-least-32-chars",
  SQLITE_DB_PATH: ":memory:",
  STUN_URLS: "",
  TURN_URLS: "",
  TURN_USERNAME: "",
  TURN_CREDENTIAL: ""
};

async function startApp(env: Record<string, string>): Promise<{ app: FastifyInstance; token: string }> {
  const db = createDatabase(":memory:");
  new Repository(db).createInviteCode("ICE_INVITE");
  const app = await buildApp({ config: loadConfig({ ...baseEnv, ...env }), db, pushSender: new FakePushSender() });
  await app.ready();

  const res = await app.inject({
    method: "POST",
    url: "/api/auth/register",
    payload: { username: "alice", password: "password123", inviteCode: "ICE_INVITE" }
  });
  return { app, token: res.json().token };
}

describe("GET /api/ice-config", () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it("returns 401 without a token", async () => {
    ({ app } = await startApp({ STUN_URLS: "stun:127.0.0.1:3478" }));
    const res = await app.inject({ method: "GET", url: "/api/ice-config" });
    expect(res.statusCode).toBe(401);
  });

  it("returns 401 with an invalid token", async () => {
    ({ app } = await startApp({ STUN_URLS: "stun:127.0.0.1:3478" }));
    const res = await app.inject({
      method: "GET",
      url: "/api/ice-config",
      headers: { authorization: "Bearer not-a-real-token" }
    });
    expect(res.statusCode).toBe(401);
  });

  it("returns STUN and TURN servers in RTCIceServer shape", async () => {
    let token: string;
    ({ app, token } = await startApp({
      STUN_URLS: "stun:192.168.1.20:3478, stun:stun.example.org:3478",
      TURN_URLS: "turn:192.168.1.20:3478?transport=udp,turn:192.168.1.20:3478?transport=tcp",
      TURN_USERNAME: "securecall_user",
      TURN_CREDENTIAL: "securecall_local_secret"
    }));

    const res = await app.inject({
      method: "GET",
      url: "/api/ice-config",
      headers: { authorization: `Bearer ${token}` }
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(IceConfigResponseSchema.safeParse(body).success).toBe(true);
    expect(body).toEqual({
      iceServers: [
        { urls: ["stun:192.168.1.20:3478", "stun:stun.example.org:3478"] },
        {
          urls: ["turn:192.168.1.20:3478?transport=udp", "turn:192.168.1.20:3478?transport=tcp"],
          username: "securecall_user",
          credential: "securecall_local_secret"
        }
      ]
    });
  });

  it("omits TURN when it is not configured", async () => {
    let token: string;
    ({ app, token } = await startApp({ STUN_URLS: "stun:127.0.0.1:3478" }));

    const res = await app.inject({
      method: "GET",
      url: "/api/ice-config",
      headers: { authorization: `Bearer ${token}` }
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ iceServers: [{ urls: ["stun:127.0.0.1:3478"] }] });
  });

  it("returns an empty list when nothing is configured", async () => {
    let token: string;
    ({ app, token } = await startApp({}));

    const res = await app.inject({
      method: "GET",
      url: "/api/ice-config",
      headers: { authorization: `Bearer ${token}` }
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ iceServers: [] });
  });
});

describe("ICE config env validation", () => {
  it("rejects TURN_URLS without username and credential", () => {
    expect(() => loadConfig({ ...baseEnv, TURN_URLS: "turn:127.0.0.1:3478" })).toThrow(/TURN_USERNAME/);
  });

  it("rejects URLs with the wrong scheme", () => {
    expect(() => loadConfig({ ...baseEnv, STUN_URLS: "turn:127.0.0.1:3478" })).toThrow(/STUN_URLS/);
    expect(() =>
      loadConfig({
        ...baseEnv,
        TURN_URLS: "http://127.0.0.1:3478",
        TURN_USERNAME: "u",
        TURN_CREDENTIAL: "p"
      })
    ).toThrow(/TURN_URLS/);
  });
});
