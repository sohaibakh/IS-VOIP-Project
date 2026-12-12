import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";
import type { AddressInfo } from "node:net";
import { WebSocket } from "ws";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createDatabase, Repository } from "../src/db/index.js";
import { FakePushSender } from "./fake-push-sender.js";

class TestWsClient {
  public ws: WebSocket;
  private messageQueue: unknown[] = [];
  private waiters: ((msg: unknown) => void)[] = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on("message", (data) => {
      try {
        const msg = JSON.parse(data.toString());
        if (this.waiters.length > 0) {
          const waiter = this.waiters.shift()!;
          waiter(msg);
        } else {
          this.messageQueue.push(msg);
        }
      } catch {
        // ignore raw non-json for parser
      }
    });
  }

  async waitForOpen(timeoutMs = 2000): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timeout waiting for WS open")), timeoutMs);
      this.ws.once("open", () => {
        clearTimeout(timer);
        resolve();
      });
      this.ws.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  async waitForClose(timeoutMs = 2000): Promise<{ code: number; reason: string }> {
    if (this.ws.readyState === WebSocket.CLOSED) {
      return { code: 1000, reason: "Already closed" };
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timeout waiting for WS close")), timeoutMs);
      this.ws.once("close", (code, reason) => {
        clearTimeout(timer);
        resolve({ code, reason: reason.toString() });
      });
      this.ws.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  async nextMessage(timeoutMs = 3000): Promise<any> {
    if (this.messageQueue.length > 0) {
      return this.messageQueue.shift();
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.indexOf(waiter);
        if (idx !== -1) this.waiters.splice(idx, 1);
        reject(new Error(`Timed out waiting for message after ${timeoutMs}ms`));
      }, timeoutMs);

      const waiter = (msg: unknown) => {
        clearTimeout(timer);
        resolve(msg);
      };
      this.waiters.push(waiter);
    });
  }

  send(msg: unknown): void {
    if (typeof msg === "string") {
      this.ws.send(msg);
    } else {
      this.ws.send(JSON.stringify(msg));
    }
  }

  close(): void {
    if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
      this.ws.close();
    }
  }
}

describe("WebSocket Signaling Server", () => {
  let app: FastifyInstance;
  let wsUrl: string;
  const JWT_SECRET = "signaling-test-secret-at-least-32-chars-long";
  const testConfig = loadConfig({
    JWT_SECRET,
    SQLITE_DB_PATH: ":memory:"
  });

  const userAlice = {
    userId: "11111111-1111-4111-8111-111111111111",
    username: "alice"
  };

  const userBob = {
    userId: "22222222-2222-4222-8222-222222222222",
    username: "bob"
  };

  const userCharlie = {
    userId: "33333333-3333-4333-8333-333333333333",
    username: "charlie"
  };

  const tokenAlice = jwt.sign(userAlice, JWT_SECRET, { expiresIn: "1h" });
  const tokenBob = jwt.sign(userBob, JWT_SECRET, { expiresIn: "1h" });
  const tokenCharlie = jwt.sign(userCharlie, JWT_SECRET, { expiresIn: "1h" });

  /** The server only accepts tokens of users that exist, so store all three. */
  function createTestDatabase() {
    const db = createDatabase(":memory:");
    const repo = new Repository(db);
    for (const user of [userAlice, userBob, userCharlie]) {
      const inviteCode = `INVITE_${user.username}`;
      repo.createInviteCode(inviteCode);
      repo.registerUserWithInvite({ ...user, passwordHash: "unused", inviteCode });
    }
    return db;
  }

  beforeEach(async () => {
    const db = createTestDatabase();
    app = await buildApp({
      config: testConfig,
      pushSender: new FakePushSender(),
      db,
      signalingAuthTimeoutMs: 300 // fast timeout for timeout testing
    });

    await app.listen({ port: 0, host: "127.0.0.1" });
    const address = app.server.address() as AddressInfo;
    wsUrl = `ws://127.0.0.1:${address.port}/ws`;
  });

  afterEach(async () => {
    await app.close();
  });

  it("1. successful call flow (request -> accept -> offer -> answer -> ICE -> hangup)", async () => {
    const alice = new TestWsClient(wsUrl);
    const bob = new TestWsClient(wsUrl);
    await alice.waitForOpen();
    await bob.waitForOpen();

    // Authenticate Alice
    alice.send({ type: "auth", id: "a_auth", payload: { token: tokenAlice } });
    const authAlice = await alice.nextMessage();
    expect(authAlice).toEqual({
      type: "auth-ok",
      id: "a_auth",
      payload: { userId: userAlice.userId, username: userAlice.username }
    });

    // Authenticate Bob
    bob.send({ type: "auth", id: "b_auth", payload: { token: tokenBob } });
    const authBob = await bob.nextMessage();
    expect(authBob).toEqual({
      type: "auth-ok",
      id: "b_auth",
      payload: { userId: userBob.userId, username: userBob.username }
    });

    const callId = crypto.randomUUID();

    // Alice requests call with Bob
    alice.send({
      type: "call-request",
      id: "c_req_1",
      payload: { callId, calleeId: userBob.userId }
    });

    // Bob receives incoming-call with fresh id
    const incoming = await bob.nextMessage();
    expect(incoming.type).toBe("incoming-call");
    expect(incoming.payload).toEqual({
      callId,
      callerId: userAlice.userId,
      callerUsername: userAlice.username
    });

    // Bob accepts call
    bob.send({
      type: "call-accept",
      id: "b_acc_1",
      payload: { callId }
    });

    // Alice receives call-accepted
    const accepted = await alice.nextMessage();
    expect(accepted.type).toBe("call-accepted");
    expect(accepted.payload).toEqual({
      callId,
      calleeId: userBob.userId
    });

    // Alice sends SDP offer
    alice.send({
      type: "offer",
      id: "a_off_1",
      payload: { callId, sdp: "v=0\r\no=alice-sdp..." }
    });

    // Bob receives relayed offer
    const offer = await bob.nextMessage();
    expect(offer.type).toBe("offer");
    expect(offer.payload).toEqual({
      callId,
      callerId: userAlice.userId,
      sdp: "v=0\r\no=alice-sdp..."
    });

    // Bob sends SDP answer
    bob.send({
      type: "answer",
      id: "b_ans_1",
      payload: { callId, sdp: "v=0\r\no=bob-sdp..." }
    });

    // Alice receives relayed answer
    const answer = await alice.nextMessage();
    expect(answer.type).toBe("answer");
    expect(answer.payload).toEqual({
      callId,
      calleeId: userBob.userId,
      sdp: "v=0\r\no=bob-sdp..."
    });

    // Alice sends ICE candidate
    const candidatePayload = {
      candidate: "candidate:123 1 udp ...",
      sdpMid: "0",
      sdpMLineIndex: 0
    };
    alice.send({
      type: "ice-candidate",
      id: "a_ice_1",
      payload: { callId, candidate: candidatePayload }
    });

    // Bob receives relayed ICE candidate
    const ice = await bob.nextMessage();
    expect(ice.type).toBe("ice-candidate");
    expect(ice.payload).toEqual({
      callId,
      fromUserId: userAlice.userId,
      candidate: candidatePayload
    });

    // Bob hangs up
    bob.send({
      type: "hangup",
      id: "b_hup_1",
      payload: { callId, reason: "user-ended" }
    });

    // Alice receives relayed hangup
    const hangup = await alice.nextMessage();
    expect(hangup.type).toBe("hangup");
    expect(hangup.payload).toEqual({
      callId,
      reason: "user-ended"
    });

    alice.close();
    bob.close();
  });

  it("2. rejected call flow (request -> reject echoing request id)", async () => {
    const alice = new TestWsClient(wsUrl);
    const bob = new TestWsClient(wsUrl);
    await alice.waitForOpen();
    await bob.waitForOpen();

    alice.send({ type: "auth", id: "a1", payload: { token: tokenAlice } });
    await alice.nextMessage();
    bob.send({ type: "auth", id: "b1", payload: { token: tokenBob } });
    await bob.nextMessage();

    const callId = crypto.randomUUID();

    alice.send({
      type: "call-request",
      id: "alice_req_id",
      payload: { callId, calleeId: userBob.userId }
    });

    const incoming = await bob.nextMessage();
    expect(incoming.type).toBe("incoming-call");

    // Bob declines
    bob.send({
      type: "call-reject",
      id: "bob_rej_id",
      payload: { callId, reason: "busy" }
    });

    // Alice receives call-rejected echoing alice_req_id
    const rejected = await alice.nextMessage();
    expect(rejected).toEqual({
      type: "call-rejected",
      id: "alice_req_id",
      payload: {
        callId,
        calleeId: userBob.userId,
        reason: "busy"
      }
    });

    alice.close();
    bob.close();
  });

  it("3. callee offline flow (returns peer-offline echoing request id)", async () => {
    const alice = new TestWsClient(wsUrl);
    await alice.waitForOpen();

    alice.send({ type: "auth", id: "a1", payload: { token: tokenAlice } });
    await alice.nextMessage();

    const callId = crypto.randomUUID();

    // Bob is not connected
    alice.send({
      type: "call-request",
      id: "req_offline_1",
      payload: { callId, calleeId: userBob.userId }
    });

    const reply = await alice.nextMessage();
    expect(reply).toEqual({
      type: "peer-offline",
      id: "req_offline_1",
      payload: {
        callId,
        peerId: userBob.userId,
        reason: "callee-offline"
      }
    });

    alice.close();
  });

  it("4. busy auto-reject (callee in call auto-rejects without sending incoming-call)", async () => {
    const alice = new TestWsClient(wsUrl);
    const bob = new TestWsClient(wsUrl);
    const charlie = new TestWsClient(wsUrl);

    await alice.waitForOpen();
    await bob.waitForOpen();
    await charlie.waitForOpen();

    alice.send({ type: "auth", id: "a1", payload: { token: tokenAlice } });
    await alice.nextMessage();
    bob.send({ type: "auth", id: "b1", payload: { token: tokenBob } });
    await bob.nextMessage();
    charlie.send({ type: "auth", id: "c1", payload: { token: tokenCharlie } });
    await charlie.nextMessage();

    // Alice calls Bob
    const call1 = crypto.randomUUID();
    alice.send({
      type: "call-request",
      id: "alice_call_1",
      payload: { callId: call1, calleeId: userBob.userId }
    });
    await bob.nextMessage(); // bob gets incoming-call

    // Charlie also tries calling Bob while Bob is ringing
    const call2 = crypto.randomUUID();
    charlie.send({
      type: "call-request",
      id: "charlie_call_req",
      payload: { callId: call2, calleeId: userBob.userId }
    });

    // Charlie immediately gets call-rejected reason busy, echoing charlie's id
    const charlieReply = await charlie.nextMessage();
    expect(charlieReply).toEqual({
      type: "call-rejected",
      id: "charlie_call_req",
      payload: {
        callId: call2,
        calleeId: userBob.userId,
        reason: "busy"
      }
    });

    alice.close();
    bob.close();
    charlie.close();
  });

  it("5. hangup mid-call flow", async () => {
    const alice = new TestWsClient(wsUrl);
    const bob = new TestWsClient(wsUrl);
    await alice.waitForOpen();
    await bob.waitForOpen();

    alice.send({ type: "auth", id: "a1", payload: { token: tokenAlice } });
    await alice.nextMessage();
    bob.send({ type: "auth", id: "b1", payload: { token: tokenBob } });
    await bob.nextMessage();

    const callId = crypto.randomUUID();
    alice.send({ type: "call-request", id: "req1", payload: { callId, calleeId: userBob.userId } });
    await bob.nextMessage();

    bob.send({ type: "call-accept", id: "acc1", payload: { callId } });
    await alice.nextMessage();

    // Alice terminates call mid-call
    alice.send({
      type: "hangup",
      id: "hup_1",
      payload: { callId, reason: "user-ended" }
    });

    const bobHangup = await bob.nextMessage();
    expect(bobHangup.type).toBe("hangup");
    expect(bobHangup.payload).toEqual({
      callId,
      reason: "user-ended"
    });

    alice.close();
    bob.close();
  });

  it("6. disconnect mid-call notifies the remote peer with hangup", async () => {
    const alice = new TestWsClient(wsUrl);
    const bob = new TestWsClient(wsUrl);
    await alice.waitForOpen();
    await bob.waitForOpen();

    alice.send({ type: "auth", id: "a1", payload: { token: tokenAlice } });
    await alice.nextMessage();
    bob.send({ type: "auth", id: "b1", payload: { token: tokenBob } });
    await bob.nextMessage();

    const callId = crypto.randomUUID();
    alice.send({ type: "call-request", id: "req1", payload: { callId, calleeId: userBob.userId } });
    await bob.nextMessage();

    bob.send({ type: "call-accept", id: "acc1", payload: { callId } });
    await alice.nextMessage();

    // Alice abruptly closes her connection
    alice.close();

    // Bob receives hangup reason peer-disconnected
    const bobNotice = await bob.nextMessage();
    expect(bobNotice.type).toBe("hangup");
    expect(bobNotice.payload).toEqual({
      callId,
      reason: "peer-disconnected"
    });

    bob.close();
  });

  it("7. invalid message handles malformed JSON and schema violations without crashing", async () => {
    const alice = new TestWsClient(wsUrl);
    await alice.waitForOpen();

    alice.send({ type: "auth", id: "a1", payload: { token: tokenAlice } });
    await alice.nextMessage();

    // Send completely malformed JSON
    alice.send("not-valid-json{{{");
    const jsonErr = await alice.nextMessage();
    expect(jsonErr.type).toBe("error");
    expect(jsonErr.payload.code).toBe("BAD_REQUEST");

    // Send valid JSON with invalid schema (non-UUID callId)
    alice.send({
      type: "call-request",
      id: "bad_req_1",
      payload: { callId: "not-a-uuid", calleeId: userBob.userId }
    });
    const schemaErr = await alice.nextMessage();
    expect(schemaErr.type).toBe("error");
    expect(schemaErr.id).toBe("bad_req_1");
    expect(schemaErr.payload.code).toBe("BAD_REQUEST");

    alice.close();
  });

  it("10. ignores / rejects offer/answer/ICE from third party not in the call", async () => {
    const alice = new TestWsClient(wsUrl);
    const bob = new TestWsClient(wsUrl);
    const charlie = new TestWsClient(wsUrl);

    await alice.waitForOpen();
    await bob.waitForOpen();
    await charlie.waitForOpen();

    alice.send({ type: "auth", id: "a1", payload: { token: tokenAlice } });
    await alice.nextMessage();
    bob.send({ type: "auth", id: "b1", payload: { token: tokenBob } });
    await bob.nextMessage();
    charlie.send({ type: "auth", id: "c1", payload: { token: tokenCharlie } });
    await charlie.nextMessage();

    const callId = crypto.randomUUID();
    alice.send({ type: "call-request", id: "req1", payload: { callId, calleeId: userBob.userId } });
    await bob.nextMessage();

    bob.send({ type: "call-accept", id: "acc1", payload: { callId } });
    await alice.nextMessage();

    // Charlie tries to inject an ICE candidate into Alice & Bob's call
    charlie.send({
      type: "ice-candidate",
      id: "charlie_hack_attempt",
      payload: {
        callId,
        candidate: { candidate: "candidate:bad 1 udp ...", sdpMid: "0" }
      }
    });

    // Charlie receives UNAUTHORIZED error
    const charlieErr = await charlie.nextMessage();
    expect(charlieErr.type).toBe("error");
    expect(charlieErr.id).toBe("charlie_hack_attempt");
    expect(charlieErr.payload.code).toBe("UNAUTHORIZED");

    // Verify Bob did not receive any ICE candidate from Charlie
    // We test this by having Alice send a legitimate ICE candidate and confirming Bob receives Alice's
    alice.send({
      type: "ice-candidate",
      id: "alice_real_ice",
      payload: {
        callId,
        candidate: { candidate: "candidate:alice 1 udp ...", sdpMid: "0" }
      }
    });

    const bobMsg = await bob.nextMessage();
    expect(bobMsg.type).toBe("ice-candidate");
    expect(bobMsg.payload.fromUserId).toBe(userAlice.userId);

    alice.close();
    bob.close();
    charlie.close();
  });

  it("8. unauthenticated message closes connection immediately", async () => {
    const client = new TestWsClient(wsUrl);
    await client.waitForOpen();

    // Client attempts to send call-request before auth
    client.send({
      type: "call-request",
      id: "unauth_1",
      payload: { callId: crypto.randomUUID(), calleeId: userBob.userId }
    });

    const reply = await client.nextMessage();
    expect(reply.type).toBe("error");
    expect(reply.payload.code).toBe("UNAUTHORIZED");

    const closeInfo = await client.waitForClose();
    expect(closeInfo.code).toBe(4002);
  });

  it("9. auth timeout closes socket after 5 seconds if no auth received", async () => {
    // Note: signalingAuthTimeoutMs was configured to 300ms in beforeEach
    const client = new TestWsClient(wsUrl);
    await client.waitForOpen();

    // Don't send anything
    const timeoutMsg = await client.nextMessage();
    expect(timeoutMsg.type).toBe("auth-error");
    expect(timeoutMsg.payload.code).toBe("AUTH_TIMEOUT");

    const closeInfo = await client.waitForClose();
    expect(closeInfo.code).toBe(4001);
  });

  it("rejects a valid token whose user is not in the database", async () => {
    const ghost = { userId: crypto.randomUUID(), username: "ghost" };
    const client = new TestWsClient(wsUrl);
    await client.waitForOpen();
    const closed = client.waitForClose();

    client.send({ type: "auth", id: "ghost_auth", payload: { token: jwt.sign(ghost, JWT_SECRET, { expiresIn: "1h" }) } });
    const reply = await client.nextMessage();
    expect(reply.type).toBe("auth-error");
    expect(reply.id).toBe("ghost_auth");
    expect(reply.payload.code).toBe("USER_NOT_FOUND");

    expect((await closed).code).toBe(4003);
    expect(app.signaling.state.getUser(ghost.userId)).toBeUndefined();
  });

  it("rejects a user deleted after their token was issued", async () => {
    const db = createTestDatabase();
    const deletedApp = await buildApp({ config: testConfig, db, pushSender: new FakePushSender() });
    await deletedApp.listen({ port: 0, host: "127.0.0.1" });
    const client = new TestWsClient(`ws://127.0.0.1:${(deletedApp.server.address() as AddressInfo).port}/ws`);
    try {
      await client.waitForOpen();
      db.prepare("UPDATE invite_codes SET used_by = NULL WHERE used_by = ?").run(userBob.userId);
      db.prepare("DELETE FROM users WHERE id = ?").run(userBob.userId);
      client.send({ type: "auth", id: "b", payload: { token: tokenBob } });
      expect((await client.nextMessage()).payload.code).toBe("USER_NOT_FOUND");
    } finally {
      client.ws.terminate();
      await deletedApp.close();
    }
  });

  it("10. ring timeout clears call state, sends call-rejected to caller and hangup to callee", async () => {
    const ringApp = await buildApp({
      config: testConfig,
      pushSender: new FakePushSender(),
      db: createTestDatabase(),
      signalingRingTimeoutMs: 150
    });
    await ringApp.listen({ port: 0, host: "127.0.0.1" });
    const port = (ringApp.server.address() as AddressInfo).port;
    const ringWsUrl = `ws://127.0.0.1:${port}/ws`;

    try {
      const alice = new TestWsClient(ringWsUrl);
      const bob = new TestWsClient(ringWsUrl);
      await alice.waitForOpen();
      await bob.waitForOpen();

      alice.send({ type: "auth", id: "a_auth", payload: { token: tokenAlice } });
      await alice.nextMessage();
      bob.send({ type: "auth", id: "b_auth", payload: { token: tokenBob } });
      await bob.nextMessage();

      const callId = crypto.randomUUID();
      alice.send({
        type: "call-request",
        id: "call_req_timeout",
        payload: { callId, calleeId: userBob.userId }
      });

      // Bob receives incoming-call
      const incoming = await bob.nextMessage();
      expect(incoming.type).toBe("incoming-call");
      expect(incoming.payload.callId).toBe(callId);

      // Callee does not answer. After ~150ms timeout fires.
      const callerRejected = await alice.nextMessage();
      expect(callerRejected).toEqual({
        type: "call-rejected",
        id: "call_req_timeout",
        payload: {
          callId,
          calleeId: userBob.userId,
          reason: "timeout"
        }
      });

      const calleeHangup = await bob.nextMessage();
      expect(calleeHangup.type).toBe("hangup");
      expect(calleeHangup.payload).toEqual({
        callId,
        reason: "timeout"
      });

      // Verify call state cleared: both users are idle again
      expect(ringApp.signaling.state.getUserState(userAlice.userId)).toBe("idle");
      expect(ringApp.signaling.state.getUserState(userBob.userId)).toBe("idle");
      expect(ringApp.signaling.state.getCall(callId)).toBeUndefined();

      alice.close();
      bob.close();
    } finally {
      await ringApp.close();
    }
  });

  it("11. ping/pong terminates a socket that missed a pong and executes disconnect cleanup", async () => {
    const pingApp = await buildApp({
      config: testConfig,
      pushSender: new FakePushSender(),
      db: createTestDatabase(),
      signalingPingIntervalMs: 50
    });
    await pingApp.listen({ port: 0, host: "127.0.0.1" });
    const port = (pingApp.server.address() as AddressInfo).port;
    const pingWsUrl = `ws://127.0.0.1:${port}/ws`;

    try {
      const alice = new TestWsClient(pingWsUrl);
      const bob = new TestWsClient(pingWsUrl);
      await alice.waitForOpen();
      await bob.waitForOpen();

      alice.send({ type: "auth", id: "a_auth", payload: { token: tokenAlice } });
      await alice.nextMessage();
      bob.send({ type: "auth", id: "b_auth", payload: { token: tokenBob } });
      await bob.nextMessage();

      // Alice and Bob enter an active call
      const callId = crypto.randomUUID();
      alice.send({ type: "call-request", id: "req1", payload: { callId, calleeId: userBob.userId } });
      await bob.nextMessage();
      bob.send({ type: "call-accept", id: "acc1", payload: { callId } });
      await alice.nextMessage();

      expect(pingApp.signaling.state.getUserState(userAlice.userId)).toBe("in-call");
      expect(pingApp.signaling.state.getUserState(userBob.userId)).toBe("in-call");

      // Prevent Bob from replying to pings (simulate unresponsive socket)
      bob.ws.pong = () => {};

      // Bob should be terminated once a ping goes unanswered (~100ms)
      const closeInfo = await bob.waitForClose(3000);
      expect(closeInfo).toBeDefined();

      // Alice should receive hangup with peer-disconnected
      const hangupMsg = await alice.nextMessage();
      expect(hangupMsg.type).toBe("hangup");
      expect(hangupMsg.payload.callId).toBe(callId);
      expect(hangupMsg.payload.reason).toBe("peer-disconnected");

      // Bob removed from signaling state and Alice back to idle
      expect(pingApp.signaling.state.getUser(userBob.userId)).toBeUndefined();
      expect(pingApp.signaling.state.getUserState(userAlice.userId)).toBe("idle");

      alice.close();
    } finally {
      await pingApp.close();
    }
  });

  describe("13. reconnecting replaces the old socket", () => {
    const clients: TestWsClient[] = [];

    afterEach(() => {
      for (const client of clients.splice(0)) client.ws.terminate();
    });

    async function connect(token: string): Promise<TestWsClient> {
      const client = new TestWsClient(wsUrl);
      clients.push(client);
      await client.waitForOpen();
      client.send({ type: "auth", id: "auth", payload: { token } });
      expect((await client.nextMessage()).type).toBe("auth-ok");
      return client;
    }

    /** Alice calls Bob; resolves once Bob has the incoming-call. */
    async function ring(alice: TestWsClient, bob: TestWsClient): Promise<string> {
      const callId = crypto.randomUUID();
      alice.send({ type: "call-request", id: "req", payload: { callId, calleeId: userBob.userId } });
      expect((await bob.nextMessage()).type).toBe("incoming-call");
      return callId;
    }

    async function expectSilence(client: TestWsClient, ms = 150): Promise<void> {
      await expect(client.nextMessage(ms)).rejects.toThrow(/Timed out/);
    }

    it("callee reconnecting while ringing keeps the call and gets incoming-call again", async () => {
      const alice = await connect(tokenAlice);
      const bobOld = await connect(tokenBob);
      const callId = await ring(alice, bobOld);

      const closed = bobOld.waitForClose();
      const bobNew = await connect(tokenBob);
      expect((await closed).code).toBe(4000);

      const incoming = await bobNew.nextMessage();
      expect(incoming.type).toBe("incoming-call");
      expect(incoming.payload.callId).toBe(callId);
      await expectSilence(alice); // no hangup from the old socket closing

      bobNew.send({ type: "call-accept", id: "acc", payload: { callId } });
      expect((await alice.nextMessage()).type).toBe("call-accepted");
      alice.send({ type: "offer", id: "off", payload: { callId, sdp: "v=0" } });
      expect((await bobNew.nextMessage()).type).toBe("offer");
    });

    it("caller reconnecting while ringing keeps the call and gets call-accepted", async () => {
      const aliceOld = await connect(tokenAlice);
      const bob = await connect(tokenBob);
      const callId = await ring(aliceOld, bob);

      const closed = aliceOld.waitForClose();
      const aliceNew = await connect(tokenAlice);
      await closed;
      await expectSilence(bob);

      bob.send({ type: "call-accept", id: "acc", payload: { callId } });
      expect((await aliceNew.nextMessage()).type).toBe("call-accepted");
    });

    it("reconnecting during an active call keeps the state and sends no hangup", async () => {
      const alice = await connect(tokenAlice);
      const bobOld = await connect(tokenBob);
      const callId = await ring(alice, bobOld);
      bobOld.send({ type: "call-accept", id: "acc", payload: { callId } });
      expect((await alice.nextMessage()).type).toBe("call-accepted");

      const closed = bobOld.waitForClose();
      const bobNew = await connect(tokenBob);
      await closed;

      await expectSilence(alice);
      expect(app.signaling.state.getUser(userBob.userId)).toBeDefined();
      expect(app.signaling.state.getUserState(userBob.userId)).toBe("in-call");
      expect(app.signaling.state.getCall(callId)?.state).toBe("in-call");

      // Bob is still busy for others, and the new socket still ends the call when it drops
      const charlie = await connect(tokenCharlie);
      charlie.send({ type: "call-request", id: "c_req", payload: { callId: crypto.randomUUID(), calleeId: userBob.userId } });
      expect((await charlie.nextMessage()).payload.reason).toBe("busy");

      bobNew.close();
      const hangup = await alice.nextMessage();
      expect(hangup.type).toBe("hangup");
      expect(hangup.payload).toEqual({ callId, reason: "peer-disconnected" });
    });

    it("an idle user who reconnected is still reachable", async () => {
      const bobOld = await connect(tokenBob);
      const closed = bobOld.waitForClose();
      const bobNew = await connect(tokenBob);
      await closed;

      const alice = await connect(tokenAlice);
      await ring(alice, bobNew);
    });

    it("a normal single-socket disconnect still removes the user and ends the call", async () => {
      const alice = await connect(tokenAlice);
      const bob = await connect(tokenBob);
      const callId = await ring(alice, bob);

      bob.close();
      const hangup = await alice.nextMessage();
      expect(hangup.payload).toEqual({ callId, reason: "peer-disconnected" });
      expect(app.signaling.state.getUser(userBob.userId)).toBeUndefined();
      expect(app.signaling.state.getCall(callId)).toBeUndefined();
      expect(app.signaling.state.getUserState(userAlice.userId)).toBe("idle");
    });
  });

  it("12. ping/pong keeps responsive sockets alive", async () => {
    const pingApp = await buildApp({
      config: testConfig,
      pushSender: new FakePushSender(),
      db: createTestDatabase(),
      signalingPingIntervalMs: 50
    });
    await pingApp.listen({ port: 0, host: "127.0.0.1" });
    const port = (pingApp.server.address() as AddressInfo).port;
    const pingWsUrl = `ws://127.0.0.1:${port}/ws`;

    try {
      const alice = new TestWsClient(pingWsUrl);
      await alice.waitForOpen();

      alice.send({ type: "auth", id: "a_auth", payload: { token: tokenAlice } });
      await alice.nextMessage();

      // Wait across 4 ping intervals (200ms) with normal auto-pong
      await new Promise((resolve) => setTimeout(resolve, 220));

      expect(alice.ws.readyState).toBe(WebSocket.OPEN);
      expect(pingApp.signaling.state.getUser(userAlice.userId)).toBeDefined();

      alice.close();
    } finally {
      await pingApp.close();
    }
  });

  it("app.close() closes connected WebSockets instead of waiting for them", async () => {
    const closeApp = await buildApp({ config: testConfig, pushSender: new FakePushSender(), db: createTestDatabase() });
    await closeApp.listen({ port: 0, host: "127.0.0.1" });
    const port = (closeApp.server.address() as AddressInfo).port;

    const alice = new TestWsClient(`ws://127.0.0.1:${port}/ws`);
    await alice.waitForOpen();
    alice.send({ type: "auth", id: "a_auth", payload: { token: tokenAlice } });
    await alice.nextMessage();

    // Before the fix this hung until the client disconnected by itself
    const closed = await Promise.race([
      closeApp.close().then(() => "closed"),
      new Promise((r) => setTimeout(() => r("timed out"), 3000))
    ]);
    expect(closed).toBe("closed");
    await alice.waitForClose(1000);
  });
});
