import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createApiClient, createCallManager, createSignalingClient } from "../src/index.js";
import { createHash } from "node:crypto";

const sha256 = async (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

// React Native has no DOM, no crypto.randomUUID and (often) no TextDecoder.
const PLATFORM_GLOBALS = [
  "window", "document", "navigator", "location", "localStorage", "sessionStorage", "fetch", "WebSocket",
  "RTCPeerConnection", "MediaStream", "crypto", "TextDecoder"
];

const ALICE = { userId: "11111111-1111-4111-8111-111111111111", username: "alice" };
const BOB_ID = "22222222-2222-4222-8222-222222222222";

describe("client-core without any platform globals", () => {
  beforeEach(() => {
    for (const name of PLATFORM_GLOBALS) vi.stubGlobal(name, undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("logs in, connects and runs a call with injected dependencies only", async () => {
    let ids = 0;
    const generateId = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`;

    const stored = new Map<string, string>();
    const api = createApiClient({
      baseUrl: "http://server",
      fetch: async () => ({
        ok: true,
        status: 200,
        statusText: "OK",
        text: async () => JSON.stringify({ token: "jwt", user: ALICE })
      }),
      storage: {
        getItem: (k) => stored.get(k) ?? null,
        setItem: (k, v) => void stored.set(k, v),
        removeItem: (k) => void stored.delete(k)
      }
    });
    await api.login({ username: "alice", password: "password123" });

    const sent: any[] = [];
    let socket!: FakeSocket;
    class FakeSocket {
      readyState = 0;
      onopen: ((e: any) => void) | null = null;
      onmessage: ((e: any) => void) | null = null;
      onclose: ((e: any) => void) | null = null;
      onerror: ((e: any) => void) | null = null;
      constructor(public url: string) {
        socket = this;
      }
      send(data: string) {
        sent.push(JSON.parse(data));
      }
      close() {
        this.readyState = 3;
      }
      receive(message: unknown) {
        this.onmessage?.({ data: JSON.stringify(message) });
      }
    }
    const signaling = createSignalingClient({
      url: "ws://server/ws",
      WebSocket: FakeSocket,
      generateId,
      getToken: () => api.getToken()
    });
    signaling.connect();
    socket.readyState = 1;
    socket.onopen?.({});
    expect(sent[0]).toMatchObject({ type: "auth", payload: { token: "jwt" } });
    socket.receive({ type: "auth-ok", id: sent[0].id, payload: ALICE });
    await vi.waitFor(() => expect(signaling.getState()).toBe("authenticated"));

    const track = { enabled: true, stop: vi.fn() };
    const remoteAudio = { attach: vi.fn(), detach: vi.fn() };
    const pc = {
      connectionState: "new",
      iceConnectionState: "new",
      remoteDescription: null,
      onicecandidate: null,
      ontrack: null as ((e: any) => void) | null,
      onconnectionstatechange: null as ((e: any) => void) | null,
      oniceconnectionstatechange: null,
      addTrack: vi.fn(),
      createOffer: async () => ({ type: "offer", sdp: "v=0" }),
      createAnswer: async () => ({ type: "answer", sdp: "v=0" }),
      setLocalDescription: async () => {},
      setRemoteDescription: async () => {},
      addIceCandidate: async () => {},
      close: vi.fn()
    };
    const iceServers = [{ urls: ["stun:server:3478"] }];
    const createPeerConnection = vi.fn(() => pc);
    const calls = createCallManager({
      signaling,
      iceServers,
      getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }),
      createPeerConnection,
      generateId,
      remoteAudio,
      sha256
    });

    await calls.startCall(BOB_ID, "bob");
    const { callId } = calls.getContext()!;
    expect(sent.at(-1)).toMatchObject({ type: "call-request", payload: { callId, calleeId: BOB_ID } });

    socket.receive({ type: "call-accepted", id: "s1", payload: { callId, calleeId: BOB_ID } });
    await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ type: "offer", payload: { callId, sdp: "v=0" } }));
    expect(createPeerConnection).toHaveBeenCalledWith({ iceServers });

    const stream = {};
    pc.ontrack!({ streams: [stream] });
    expect(remoteAudio.attach).toHaveBeenCalledWith(stream);
    pc.connectionState = "connected";
    pc.onconnectionstatechange!({});
    expect(calls.getState()).toBe("in-call");

    calls.hangup();
    expect(sent.at(-1)).toMatchObject({ type: "hangup", payload: { callId } });
    expect(track.stop).toHaveBeenCalled();
    expect(pc.close).toHaveBeenCalled();
    expect(remoteAudio.detach).toHaveBeenCalled();

    calls.destroy();
    signaling.close();
  });

  it("keeps working when storage or audio output throws, and without an audio output", async () => {
    const broken = () => {
      throw new Error("storage disabled");
    };
    const api = createApiClient({
      fetch: async () => ({ ok: true, status: 200, statusText: "OK", text: async () => "{}" }),
      storage: { getItem: broken, setItem: broken, removeItem: broken }
    });
    api.setSession({ token: "jwt", user: ALICE });
    expect(api.getToken()).toBe("jwt");
    api.clearSession();
    expect(api.getToken()).toBeNull();

    for (const remoteAudio of [undefined, { attach: broken, detach: broken }]) {
      const calls = createCallManager({
        signaling: { on: () => () => {} } as any,
        iceServers: [],
        getUserMedia: async () => ({ getTracks: () => [], getAudioTracks: () => [] }),
        createPeerConnection: broken,
        generateId: () => "id",
        remoteAudio,
        sha256
      });
      expect(() => calls.destroy()).not.toThrow();
    }
  });

  it("decodes binary frames only when decodeText is provided", () => {
    for (const decodes of [true, false]) {
      let socket: any;
      const client = createSignalingClient({
        url: "ws://server/ws",
        WebSocket: class {
          readyState = 1;
          onopen = null;
          onmessage = null;
          onclose = null;
          onerror = null;
          constructor() {
            socket = this;
          }
          send() {}
          close() {}
        },
        generateId: () => "id",
        decodeText: decodes
          ? () => JSON.stringify({ type: "error", id: "e", payload: { code: "BAD_REQUEST", message: "x" } })
          : undefined
      });
      const onError = vi.fn();
      client.on("error", onError);
      client.connect();
      socket.onmessage({ data: new ArrayBuffer(4) });
      expect(onError).toHaveBeenCalledTimes(decodes ? 1 : 0);
      client.close();
    }
  });
});
