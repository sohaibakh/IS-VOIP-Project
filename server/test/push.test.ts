import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import type { AddressInfo } from "node:net";
import type Database from "better-sqlite3";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { WebSocket } from "ws";
import jwt from "jsonwebtoken";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createDatabase, Repository } from "../src/db/index.js";
import {
  createPushSender,
  FcmPushSender,
  LogPushSender,
  type IncomingCallPush
} from "../src/push/index.js";
import { FakePushSender } from "./fake-push-sender.js";

/** Minimal WebSocket test client with a message queue. */
class Client {
  ws: WebSocket;
  private queue: any[] = [];
  private waiters: Array<(msg: any) => void> = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on("message", (data) => {
      const msg = JSON.parse(data.toString());
      const waiter = this.waiters.shift();
      if (waiter) waiter(msg);
      else this.queue.push(msg);
    });
  }

  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws.once("open", () => resolve());
      this.ws.once("error", reject);
    });
  }

  next(timeoutMs = 2000): Promise<any> {
    if (this.queue.length > 0) return Promise.resolve(this.queue.shift());
    return new Promise((resolve, reject) => {
      const waiter = (msg: any) => {
        clearTimeout(timer);
        resolve(msg);
      };
      const timer = setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(waiter), 1);
        reject(new Error("Timed out waiting for message"));
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }

  /** Resolves true if nothing arrives within ms. */
  async silentFor(ms: number): Promise<boolean> {
    try {
      await this.next(ms);
      return false;
    } catch {
      return true;
    }
  }

  send(msg: unknown): void {
    this.ws.send(JSON.stringify(msg));
  }
}

const JWT_SECRET = "push-test-secret-at-least-32-characters-long";
const alice = { userId: "11111111-1111-4111-8111-111111111111", username: "alice" };
const bob = { userId: "22222222-2222-4222-8222-222222222222", username: "bob" };
const charlie = { userId: "33333333-3333-4333-8333-333333333333", username: "charlie" };

describe("Push for offline callees (signaling)", () => {
  let app: FastifyInstance;
  let db: Database.Database;
  let repo: Repository;
  let fake: FakePushSender;
  let wsUrl: string;
  const clients: Client[] = [];

  async function connect(user: { userId: string; username: string }): Promise<Client> {
    const client = new Client(wsUrl);
    clients.push(client);
    await client.open();
    client.send({ type: "auth", id: `auth_${user.username}`, payload: { token: jwt.sign(user, JWT_SECRET) } });
    expect((await client.next()).type).toBe("auth-ok");
    return client;
  }

  function addDevice(userId: string, token: string) {
    repo.registerDevice({ id: crypto.randomUUID(), userId, platform: "android", token });
  }

  beforeEach(async () => {
    db = createDatabase(":memory:");
    repo = new Repository(db);
    for (const [i, user] of [alice, bob, charlie].entries()) {
      repo.createInviteCode(`INV_${i}`);
      repo.registerUserWithInvite({ userId: user.userId, username: user.username, passwordHash: "x", inviteCode: `INV_${i}` });
    }

    fake = new FakePushSender();
    app = await buildApp({
      config: loadConfig({
        JWT_SECRET,
        SQLITE_DB_PATH: ":memory:",
        PUSH_MAX_PER_CALLER_PER_MINUTE: "3",
        PUSH_PAIR_COOLDOWN_MS: "30000"
      }),
      db,
      pushSender: fake,
      signalingRingTimeoutMs: 400
    });
    await app.listen({ port: 0, host: "127.0.0.1" });
    wsUrl = `ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/ws`;
  });

  afterEach(async () => {
    for (const c of clients.splice(0)) c.ws.terminate();
    await app.close();
    db.close();
  });

  it("pushes to an offline callee's devices and delivers incoming-call when they connect", async () => {
    addDevice(bob.userId, "bob-phone");
    const a = await connect(alice);
    const callId = crypto.randomUUID();

    a.send({ type: "call-request", id: "req_1", payload: { callId, calleeId: bob.userId } });

    // Caller keeps ringing: no peer-offline
    expect(await a.silentFor(150)).toBe(true);

    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0].token).toBe("bob-phone");
    expect(fake.sent[0].push).toMatchObject({
      type: "incoming_call",
      callId,
      fromUserId: alice.userId,
      fromName: "alice"
    });
    expect(new Date(fake.sent[0].push.sentAt).toISOString()).toBe(fake.sent[0].push.sentAt);

    // Bob's phone wakes up, connects and gets the call
    const b = await connect(bob);
    const incoming = await b.next();
    expect(incoming.type).toBe("incoming-call");
    expect(incoming.payload).toEqual({ callId, callerId: alice.userId, callerUsername: "alice" });

    b.send({ type: "call-accept", id: "acc_1", payload: { callId } });
    const accepted = await a.next();
    expect(accepted.type).toBe("call-accepted");
    expect(accepted.payload).toEqual({ callId, calleeId: bob.userId });
  });

  it("keeps the old peer-offline reply when the callee has no devices", async () => {
    const a = await connect(alice);
    const callId = crypto.randomUUID();
    a.send({ type: "call-request", id: "req_2", payload: { callId, calleeId: bob.userId } });

    const reply = await a.next();
    expect(reply).toEqual({
      type: "peer-offline",
      id: "req_2",
      payload: { callId, peerId: bob.userId, reason: "callee-offline" }
    });
    expect(fake.sent).toHaveLength(0);
  });

  it("falls back to peer-offline (echoing the request id) when no push is delivered", async () => {
    addDevice(bob.userId, "flaky-phone");
    fake.results.set("flaky-phone", "failed");
    const a = await connect(alice);
    const callId = crypto.randomUUID();

    a.send({ type: "call-request", id: "req_3", payload: { callId, calleeId: bob.userId } });
    const reply = await a.next();
    expect(reply.type).toBe("peer-offline");
    expect(reply.id).toBe("req_3");

    // Call was cleared: Alice can place a new call straight away
    a.send({ type: "call-request", id: "req_4", payload: { callId: crypto.randomUUID(), calleeId: bob.userId } });
    expect((await a.next()).type).toBe("peer-offline");
  });

  it("replies peer-offline at once (not after the ring timeout) when the sender throws, without logging the token", async () => {
    addDevice(bob.userId, "secret-device-token");
    fake.results.set("secret-device-token", new Error("boom for secret-device-token"));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const a = await connect(alice);
      const callId = crypto.randomUUID();
      a.send({ type: "call-request", id: "req_throw", payload: { callId, calleeId: bob.userId } });

      // Ring timeout is 400 ms: the reply must not wait for it
      expect(await a.next(200)).toEqual({
        type: "peer-offline",
        id: "req_throw",
        payload: { callId, peerId: bob.userId, reason: "callee-offline" }
      });
      expect(app.signaling.state.getCall(callId)).toBeUndefined();
      expect(app.signaling.state.getUserState(alice.userId)).toBe("idle");
      expect(await a.silentFor(450)).toBe(true); // no late call-rejected
      expect(repo.getDevicesForUser(bob.userId)).toHaveLength(1);

      expect(errorLog).toHaveBeenCalled();
      expect(JSON.stringify(errorLog.mock.calls)).not.toContain("secret-device-token");
    } finally {
      errorLog.mockRestore();
    }
  });

  it("keeps ringing when one device throws but another got the push", async () => {
    addDevice(bob.userId, "broken-phone");
    addDevice(bob.userId, "good-phone");
    fake.results.set("broken-phone", new Error("boom"));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const a = await connect(alice);
      const callId = crypto.randomUUID();
      a.send({ type: "call-request", id: "req_mix", payload: { callId, calleeId: bob.userId } });
      expect(await a.silentFor(150)).toBe(true);
      expect(app.signaling.state.getCall(callId)?.state).toBe("ringing");
    } finally {
      errorLog.mockRestore();
    }
  });

  it("a failed push doesn't end the call if the callee connected meanwhile", async () => {
    addDevice(bob.userId, "slow-phone");
    fake.results.set("slow-phone", "failed");
    let finishPush = () => {};
    fake.gate = new Promise((resolve) => (finishPush = resolve));
    const a = await connect(alice);
    const callId = crypto.randomUUID();
    a.send({ type: "call-request", id: "req_race", payload: { callId, calleeId: bob.userId } });

    const b = await connect(bob);
    expect((await b.next()).type).toBe("incoming-call");
    finishPush();
    expect(await a.silentFor(100)).toBe(true);
    expect(app.signaling.state.getCall(callId)?.state).toBe("ringing");
  });

  it("deletes tokens FCM reports as unregistered and keeps the good ones", async () => {
    addDevice(bob.userId, "dead-token");
    addDevice(bob.userId, "live-token");
    fake.results.set("dead-token", "unregistered");
    const a = await connect(alice);

    a.send({ type: "call-request", id: "req_5", payload: { callId: crypto.randomUUID(), calleeId: bob.userId } });
    expect(await a.silentFor(150)).toBe(true); // still ringing thanks to live-token

    expect(fake.sent.map((s) => s.token).sort()).toEqual(["dead-token", "live-token"]);
    expect(repo.getDevicesForUser(bob.userId).map((d) => d.token)).toEqual(["live-token"]);
  });

  it("keeps tokens when the push fails for any other reason", async () => {
    addDevice(bob.userId, "kept-token");
    fake.results.set("kept-token", "failed");
    const a = await connect(alice);
    a.send({ type: "call-request", id: "req_keep", payload: { callId: crypto.randomUUID(), calleeId: bob.userId } });
    expect((await a.next()).type).toBe("peer-offline");
    expect(repo.getDevicesForUser(bob.userId).map((d) => d.token)).toEqual(["kept-token"]);
  });

  it("times out an unanswered push call with call-rejected (timeout)", async () => {
    addDevice(bob.userId, "bob-phone");
    const a = await connect(alice);
    const callId = crypto.randomUUID();

    a.send({ type: "call-request", id: "req_6", payload: { callId, calleeId: bob.userId } });
    const reply = await a.next(2000);
    expect(reply).toEqual({
      type: "call-rejected",
      id: "req_6",
      payload: { callId, calleeId: bob.userId, reason: "timeout" }
    });

    // Bob connects after the timeout: no stale incoming-call
    const b = await connect(bob);
    expect(await b.silentFor(150)).toBe(true);
  });

  it("treats an offline callee who is already being rung as busy", async () => {
    addDevice(bob.userId, "bob-phone");
    const a = await connect(alice);
    const c = await connect(charlie);

    a.send({ type: "call-request", id: "req_7", payload: { callId: crypto.randomUUID(), calleeId: bob.userId } });
    expect(await a.silentFor(100)).toBe(true);

    const callId = crypto.randomUUID();
    c.send({ type: "call-request", id: "req_8", payload: { callId, calleeId: bob.userId } });
    expect(await c.next()).toEqual({
      type: "call-rejected",
      id: "req_8",
      payload: { callId, calleeId: bob.userId, reason: "busy" }
    });
    expect(fake.sent).toHaveLength(1);
  });

  it("does not push when the callee is online", async () => {
    addDevice(bob.userId, "bob-phone");
    const a = await connect(alice);
    const b = await connect(bob);

    a.send({ type: "call-request", id: "req_9", payload: { callId: crypto.randomUUID(), calleeId: bob.userId } });
    expect((await b.next()).type).toBe("incoming-call");
    expect(fake.sent).toHaveLength(0);
  });

  describe("rate limits", () => {
    /** Calls a user and hangs up again, checking that the caller got no reply. */
    async function callAndHangUp(client: Client, calleeId: string): Promise<void> {
      const callId = crypto.randomUUID();
      client.send({ type: "call-request", id: "rl", payload: { callId, calleeId } });
      client.send({ type: "hangup", id: "rl_hup", payload: { callId, reason: "user-ended" } });
      expect(await client.silentFor(60)).toBe(true);
    }

    it("sends one push per caller-callee pair within the cooldown, then RATE_LIMITED", async () => {
      addDevice(bob.userId, "bob-phone");
      const a = await connect(alice);
      await callAndHangUp(a, bob.userId);

      const callId = crypto.randomUUID();
      a.send({ type: "call-request", id: "again", payload: { callId, calleeId: bob.userId } });
      const reply = await a.next();
      expect(reply.type).toBe("error");
      expect(reply.id).toBe("again");
      expect(reply.payload).toMatchObject({ code: "RATE_LIMITED", callId });

      // No call was created and nothing more was pushed
      expect(app.signaling.state.getCall(callId)).toBeUndefined();
      expect(app.signaling.state.getUserState(alice.userId)).toBe("idle");
      expect(fake.sent).toHaveLength(1);

      // Reconnecting doesn't reset the limit; another caller is unaffected
      a.ws.terminate();
      const a2 = await connect(alice);
      a2.send({ type: "call-request", id: "re", payload: { callId: crypto.randomUUID(), calleeId: bob.userId } });
      expect((await a2.next()).payload.code).toBe("RATE_LIMITED");
      const c = await connect(charlie);
      await callAndHangUp(c, bob.userId);
      expect(fake.sent).toHaveLength(2);
    });

    it("limits pushes per caller per minute across callees", async () => {
      const callees = ["b1x", "b2x", "b3x", "b4x"].map((name, i) => {
        const userId = crypto.randomUUID();
        repo.createInviteCode(`RL_${i}`);
        repo.registerUserWithInvite({ userId, username: name, passwordHash: "x", inviteCode: `RL_${i}` });
        addDevice(userId, `${name}-phone`);
        return userId;
      });
      const a = await connect(alice);
      for (const id of callees.slice(0, 3)) await callAndHangUp(a, id);

      a.send({ type: "call-request", id: "4th", payload: { callId: crypto.randomUUID(), calleeId: callees[3] } });
      expect((await a.next()).payload.code).toBe("RATE_LIMITED");
      expect(fake.sent).toHaveLength(3);
    });

    it("doesn't limit calls that trigger no push", async () => {
      const a = await connect(alice);
      // Offline without devices: always peer-offline
      for (let i = 0; i < 5; i++) {
        a.send({ type: "call-request", id: `off${i}`, payload: { callId: crypto.randomUUID(), calleeId: charlie.userId } });
        expect((await a.next()).type).toBe("peer-offline");
      }
      // Online: always rings
      addDevice(bob.userId, "bob-phone");
      const b = await connect(bob);
      for (let i = 0; i < 5; i++) {
        const callId = crypto.randomUUID();
        a.send({ type: "call-request", id: `on${i}`, payload: { callId, calleeId: bob.userId } });
        expect((await b.next()).type).toBe("incoming-call");
        a.send({ type: "hangup", id: `h${i}`, payload: { callId, reason: "user-ended" } });
        expect((await b.next()).type).toBe("hangup");
      }
      expect(fake.sent).toHaveLength(0);
    });
  });

  it("caller hanging up while ringing cancels the pending call", async () => {
    addDevice(bob.userId, "bob-phone");
    const a = await connect(alice);
    const callId = crypto.randomUUID();

    a.send({ type: "call-request", id: "req_10", payload: { callId, calleeId: bob.userId } });
    expect(await a.silentFor(100)).toBe(true);
    a.send({ type: "hangup", id: "hup_1", payload: { callId, reason: "user-ended" } });
    await new Promise((r) => setTimeout(r, 50));

    const b = await connect(bob);
    expect(await b.silentFor(150)).toBe(true);
  });
});

describe("FcmPushSender", () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" }
  });
  const account = { project_id: "securecall-test", client_email: "push@securecall-test.iam.gserviceaccount.com", private_key: privateKey };
  const push: IncomingCallPush = {
    type: "incoming_call",
    callId: "d3b07384-d113-494a-b5e8-07e008a0d018",
    fromUserId: alice.userId,
    fromName: "alice",
    sentAt: "2026-11-19T12:00:00.000Z"
  };

  /** Fake fetch: answers the OAuth call, then returns `fcmResponse` for FCM calls. */
  function fakeFetch(fcmResponse: () => Response) {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fn = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      if (String(url) === "https://oauth2.googleapis.com/token") {
        return new Response(JSON.stringify({ access_token: "ya29.fake", expires_in: 3600 }), { status: 200 });
      }
      return fcmResponse();
    }) as typeof fetch;
    return { fn, calls };
  }

  it("gets an OAuth token with a signed service-account JWT and sends a data-only high-priority message", async () => {
    const { fn, calls } = fakeFetch(() => new Response("{}", { status: 200 }));
    const sender = new FcmPushSender(account, 45, fn);

    expect(await sender.sendIncomingCall("device-token", push)).toBe("sent");

    // 1. OAuth exchange with an RS256 assertion signed by the service account
    const assertion = new URLSearchParams(calls[0].init.body as URLSearchParams).get("assertion")!;
    const claims = jwt.verify(assertion, publicKey, { algorithms: ["RS256"] }) as jwt.JwtPayload;
    expect(claims.iss).toBe(account.client_email);
    expect(claims.aud).toBe("https://oauth2.googleapis.com/token");
    expect(claims.scope).toBe("https://www.googleapis.com/auth/firebase.messaging");

    // 2. FCM v1 send
    expect(calls[1].url).toBe("https://fcm.googleapis.com/v1/projects/securecall-test/messages:send");
    expect((calls[1].init.headers as Record<string, string>).authorization).toBe("Bearer ya29.fake");
    expect(JSON.parse(calls[1].init.body as string)).toEqual({
      message: {
        token: "device-token",
        data: { ...push },
        android: { priority: "HIGH", ttl: "45s" }
      }
    });
  });

  it("reuses the access token for later sends", async () => {
    const { fn, calls } = fakeFetch(() => new Response("{}", { status: 200 }));
    const sender = new FcmPushSender(account, 45, fn);
    await sender.sendIncomingCall("t1", push);
    await sender.sendIncomingCall("t2", push);
    expect(calls.filter((c) => c.url.includes("oauth2"))).toHaveLength(1);
  });

  it("gives up on a hung FCM request after the timeout and reports a failed push", async () => {
    const calls: string[] = [];
    // OAuth answers at once; FCM never answers, but honours the abort signal like real fetch
    const fn = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push(String(url));
      if (String(url).includes("oauth2")) {
        return new Response(JSON.stringify({ access_token: "ya29.fake", expires_in: 3600 }), { status: 200 });
      }
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
      });
    }) as typeof fetch;
    const sender = new FcmPushSender(account, 45, fn, 50);

    const started = Date.now();
    expect(await sender.sendIncomingCall("device-token", push)).toBe("failed");
    expect(Date.now() - started).toBeLessThan(2000);
    expect(calls).toHaveLength(2);
  });

  it("puts a timeout on the OAuth token request too", async () => {
    const signals: Array<AbortSignal | null | undefined> = [];
    const fn = (async (_url: string | URL | Request, init?: RequestInit) => {
      signals.push(init?.signal);
      return new Response("{}", { status: 500 });
    }) as typeof fetch;
    const sender = new FcmPushSender(account, 45, fn, 50);

    expect(await sender.sendIncomingCall("device-token", push)).toBe("failed");
    expect(signals[0]).toBeInstanceOf(AbortSignal);
  });

  describe("which FCM errors mean the token is dead", () => {
    const fcmError = (code: number, details: unknown[], message = "x") => JSON.stringify({ error: { code, message, details } });
    const badField = (field: string) => ({
      "@type": "type.googleapis.com/google.rpc.BadRequest",
      fieldViolations: [{ field, description: "Invalid value" }]
    });

    async function send(status: number, body: string) {
      const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const sender = new FcmPushSender(account, 45, fakeFetch(() => new Response(body, { status })).fn);
        return await sender.sendIncomingCall("some-token", push);
      } finally {
        errorLog.mockRestore();
      }
    }

    it("dead: UNREGISTERED, or INVALID_ARGUMENT naming the token", async () => {
      expect(await send(404, fcmError(404, [{ errorCode: "UNREGISTERED" }]))).toBe("unregistered");
      expect(await send(400, fcmError(400, [{ errorCode: "INVALID_ARGUMENT" }, badField("message.token")]))).toBe("unregistered");
    });

    it("kept: 404 for any other reason (e.g. wrong project id)", async () => {
      expect(await send(404, fcmError(404, []))).toBe("failed");
      expect(await send(404, "<html>Not Found</html>")).toBe("failed");
      expect(await send(404, "")).toBe("failed");
    });

    it("kept: bad payload, wrong sender, quota, server errors, or the word UNREGISTERED in a message", async () => {
      expect(await send(400, fcmError(400, [{ errorCode: "INVALID_ARGUMENT" }]))).toBe("failed");
      expect(await send(400, fcmError(400, [{ errorCode: "INVALID_ARGUMENT" }, badField("message.android.ttl")]))).toBe("failed");
      expect(await send(403, fcmError(403, [{ errorCode: "SENDER_ID_MISMATCH" }]))).toBe("failed");
      expect(await send(429, fcmError(429, [{ errorCode: "QUOTA_EXCEEDED" }]))).toBe("failed");
      expect(await send(503, fcmError(503, [{ errorCode: "UNAVAILABLE" }]))).toBe("failed");
      expect(await send(500, fcmError(500, [], "UNREGISTERED"))).toBe("failed");
    });
  });

  it("maps other errors and network failures to 'failed' without throwing", async () => {
    const serverError = new FcmPushSender(account, 45, fakeFetch(() => new Response("oops", { status: 500 })).fn);
    expect(await serverError.sendIncomingCall("t", push)).toBe("failed");

    const offline = new FcmPushSender(account, 45, (async () => {
      throw new Error("network down");
    }) as typeof fetch);
    expect(await offline.sendIncomingCall("t", push)).toBe("failed");
  });

  it("fromFile rejects missing or malformed service-account files", () => {
    expect(() => FcmPushSender.fromFile("/does/not/exist.json", 45)).toThrow(/cannot read/);

    const bad = path.join(os.tmpdir(), `sc-bad-sa-${process.pid}.json`);
    fs.writeFileSync(bad, JSON.stringify({ hello: "world" }));
    try {
      expect(() => FcmPushSender.fromFile(bad, 45)).toThrow(/not a Firebase service-account/);
    } finally {
      fs.unlinkSync(bad);
    }
  });

  it("createPushSender uses the no-op log sender when FCM is not configured", () => {
    const config = loadConfig({ JWT_SECRET, FCM_SERVICE_ACCOUNT_PATH: "" });
    expect(createPushSender(config)).toBeInstanceOf(LogPushSender);
  });
});
