import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createSignalingClient } from "../src/index.js";

class MockWebSocket {
  public static instances: MockWebSocket[] = [];
  public readyState = 0; // CONNECTING
  public url: string;
  public onopen: (() => void) | null = null;
  public onmessage: ((e: { data: string }) => void) | null = null;
  public onclose: (() => void) | null = null;
  public onerror: (() => void) | null = null;
  public sentMessages: string[] = [];

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  simulateOpen(): void {
    this.readyState = 1; // OPEN
    if (this.onopen) this.onopen();
  }

  simulateMessage(msg: unknown): void {
    if (this.onmessage) {
      this.onmessage({ data: JSON.stringify(msg) });
    }
  }

  simulateClose(): void {
    this.readyState = 3; // CLOSED
    if (this.onclose) this.onclose();
  }

  send(data: string): void {
    this.sentMessages.push(data);
  }

  close(): void {
    this.readyState = 3; // CLOSED
    if (this.onclose) this.onclose();
  }
}

describe("SignalingClient", () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("authenticates with token immediately on connection open", async () => {
    const client = createSignalingClient({
      url: "ws://localhost/ws",
      getToken: () => "valid-mock-token",
      WebSocket: MockWebSocket,
      generateId: () => crypto.randomUUID()
    });

    client.connect();
    expect(MockWebSocket.instances).toHaveLength(1);
    const ws = MockWebSocket.instances[0];

    ws.simulateOpen();

    expect(client.getState()).toBe("authenticating");
    expect(ws.sentMessages).toHaveLength(1);
    const sent = JSON.parse(ws.sentMessages[0]);
    expect(sent.type).toBe("auth");
    expect(sent.payload.token).toBe("valid-mock-token");

    // Server sends auth-ok with matching ID
    ws.simulateMessage({
      type: "auth-ok",
      id: sent.id,
      payload: {
        userId: "11111111-1111-4111-8111-111111111111",
        username: "alice"
      }
    });

    await Promise.resolve();
    expect(client.getState()).toBe("authenticated");
    client.close();
  });

  it("correlates request/response by id", async () => {
    const client = createSignalingClient({
      url: "ws://localhost/ws",
      getToken: () => null,
      WebSocket: MockWebSocket,
      generateId: () => crypto.randomUUID()
    });

    client.connect();
    const ws = MockWebSocket.instances[0];
    ws.simulateOpen();

    const callId = "33333333-3333-4333-8333-333333333333";
    const calleeId = "44444444-4444-4444-8444-444444444444";
    const reqId = "test-call-req-1";

    const promise = client.request({
      type: "call-request",
      id: reqId,
      payload: { callId, calleeId }
    });

    expect(ws.sentMessages).toHaveLength(1);

    // Server responds to reqId
    ws.simulateMessage({
      type: "call-rejected",
      id: reqId,
      payload: { callId, calleeId, reason: "busy" }
    });

    const reply = await promise;
    expect(reply.type).toBe("call-rejected");
    expect(reply.id).toBe(reqId);
    expect((reply.payload as any).reason).toBe("busy");

    client.close();
  });

  it("validates incoming messages and ignores malformed ones", () => {
    const client = createSignalingClient({
      url: "ws://localhost/ws",
      getToken: () => null,
      WebSocket: MockWebSocket,
      generateId: () => crypto.randomUUID()
    });

    client.connect();
    const ws = MockWebSocket.instances[0];
    ws.simulateOpen();

    const incomingSpy = vi.fn();
    client.on("incoming-call", incomingSpy);

    // Invalid message: wrong schema (missing callerId)
    ws.simulateMessage({
      type: "incoming-call",
      id: "inc1",
      payload: { callId: "not-a-uuid" }
    });

    expect(incomingSpy).not.toHaveBeenCalled();

    // Valid incoming-call message
    ws.simulateMessage({
      type: "incoming-call",
      id: "inc2",
      payload: {
        callId: "11111111-1111-4111-8111-111111111111",
        callerId: "22222222-2222-4222-8222-222222222222",
        callerUsername: "bob"
      }
    });

    expect(incomingSpy).toHaveBeenCalledOnce();
    client.close();
  });

  it("reconnects with backoff on unexpected close", () => {
    const client = createSignalingClient({
      url: "ws://localhost/ws",
      getToken: () => null,
      autoReconnect: true,
      initialDelayMs: 500,
      backoffFactor: 2,
      WebSocket: MockWebSocket,
      generateId: () => crypto.randomUUID()
    });

    client.connect();
    expect(MockWebSocket.instances).toHaveLength(1);
    const ws1 = MockWebSocket.instances[0];
    ws1.simulateOpen();

    // Unexpected close
    ws1.simulateClose();
    expect(client.getState()).toBe("disconnected");

    // Advance time by 500ms
    vi.advanceTimersByTime(500);
    expect(MockWebSocket.instances).toHaveLength(2);

    const ws2 = MockWebSocket.instances[1];
    ws2.simulateOpen();
    expect(client.getState()).toBe("connected");

    client.close();
    expect(client.getState()).toBe("disconnected");
  });
});
