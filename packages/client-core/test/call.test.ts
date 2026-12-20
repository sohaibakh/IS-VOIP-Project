import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  computeSafetyCode,
  createCallManager,
  fingerprintBlock,
  type CallContext,
  type CallManager,
  type CallManagerDeps,
  type CallState,
  type VerifiedKeyStore
} from "../src/index.js";
import { parseForceRelay } from "../src/index.js";
import { createHash } from "node:crypto";

const sha256 = async (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

// Mock Signaling Client
class MockSignalingClient {
  private handlers = new Map<string, Set<(msg: any) => void>>();
  public sentMessages: any[] = [];

  on(type: string, handler: (msg: any) => void): () => void {
    if (!this.handlers.has(type)) {
      this.handlers.set(type, new Set());
    }
    this.handlers.get(type)!.add(handler);
    return () => this.handlers.get(type)!.delete(handler);
  }

  emit(type: string, payload: any, id = "mock-id"): void {
    const handlers = this.handlers.get(type);
    if (handlers) {
      for (const h of handlers) {
        h({ type, id, payload });
      }
    }
  }

  sendCallRequest(callId: string, calleeId: string): string {
    this.sentMessages.push({ type: "call-request", callId, calleeId });
    return "req1";
  }

  sendCallAccept(callId: string): void {
    this.sentMessages.push({ type: "call-accept", callId });
  }

  sendCallReject(callId: string, reason: string): void {
    this.sentMessages.push({ type: "call-reject", callId, reason });
  }

  sendOffer(callId: string, sdp: string): void {
    this.sentMessages.push({ type: "offer", callId, sdp });
  }

  sendAnswer(callId: string, sdp: string): void {
    this.sentMessages.push({ type: "answer", callId, sdp });
  }

  sendIceCandidate(callId: string, candidate: any): void {
    this.sentMessages.push({ type: "ice-candidate", callId, candidate });
  }

  sendHangup(callId: string, reason: string): void {
    this.sentMessages.push({ type: "hangup", callId, reason });
  }
}

// Mock MediaStream & Track
class MockMediaStreamTrack {
  public enabled = true;
  public kind = "audio";
  public stopped = false;
  stop = vi.fn(() => {
    this.stopped = true;
  });
}

class MockMediaStream {
  public tracks: MockMediaStreamTrack[];
  constructor() {
    this.tracks = [new MockMediaStreamTrack()];
  }
  getTracks() {
    return this.tracks;
  }
  getAudioTracks() {
    return this.tracks;
  }
}

// Mock RTCPeerConnection
class MockRTCPeerConnection {
  public static instances: MockRTCPeerConnection[] = [];
  public connectionState: RTCPeerConnectionState = "new";
  public iceConnectionState: RTCIceConnectionState = "new";
  public localDescription: any = null;
  public remoteDescription: any = null;
  public addedTracks: any[] = [];
  public closed = false;

  public onicecandidate: ((e: any) => void) | null = null;
  public ontrack: ((e: any) => void) | null = null;
  public onconnectionstatechange: (() => void) | null = null;
  public oniceconnectionstatechange: (() => void) | null = null;

  constructor(public config: any) {
    MockRTCPeerConnection.instances.push(this);
  }

  addTrack(track: any, stream: any) {
    this.addedTracks.push({ track, stream });
  }

  public static offerSdp = "v=0\r\no=alice...";
  public static answerSdp = "v=0\r\no=bob...";
  createOffer = vi.fn().mockImplementation(async () => ({ type: "offer", sdp: MockRTCPeerConnection.offerSdp }));
  createAnswer = vi.fn().mockImplementation(async () => ({ type: "answer", sdp: MockRTCPeerConnection.answerSdp }));

  setLocalDescription = vi.fn().mockImplementation(async (desc: any) => {
    this.localDescription = desc;
  });

  setRemoteDescription = vi.fn().mockImplementation(async (desc: any) => {
    this.remoteDescription = desc;
  });

  addIceCandidate = vi.fn().mockResolvedValue(undefined);

  close = vi.fn().mockImplementation(() => {
    this.closed = true;
    this.connectionState = "closed";
  });
}

describe("CallManager (WebRTC & Call State Machine)", () => {
  let signaling: MockSignalingClient;
  let mockStream: MockMediaStream;
  let callManager: CallManager;
  let stateHistory: CallState[];

  const flushPromises = async () => {
    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
    }
  };

  beforeEach(() => {
    vi.useFakeTimers();
    MockRTCPeerConnection.instances = [];
    MockRTCPeerConnection.offerSdp = "v=0\r\no=alice...";
    MockRTCPeerConnection.answerSdp = "v=0\r\no=bob...";
    signaling = new MockSignalingClient();
    mockStream = new MockMediaStream();
    stateHistory = [];

    callManager = createCallManager({
      signaling: signaling as any,
      iceServers: [],
      generateId: () => crypto.randomUUID(),
      getUserMedia: vi.fn().mockResolvedValue(mockStream as any),
      createPeerConnection: (config) => new MockRTCPeerConnection(config) as any,
      sha256
    });

    callManager.onStateChange((state) => {
      stateHistory.push(state);
    });
  });

  afterEach(() => {
    callManager.destroy();
    vi.useRealTimers();
  });

  it("1. initial state is idle", () => {
    expect(callManager.getState()).toBe("idle");
    expect(callManager.getContext()).toBeNull();
  });

  it("setIceServers changes the servers used by the next call", async () => {
    const servers = [{ urls: "turn:192.168.1.20:3478", username: "u", credential: "c" }];
    callManager.setIceServers(servers);
    await callManager.startCall("22222222-2222-4222-8222-222222222222", "bob");
    signaling.emit("call-accepted", { callId: callManager.getContext()!.callId, calleeId: "22222222-2222-4222-8222-222222222222" });
    await flushPromises();
    expect(MockRTCPeerConnection.instances.at(-1)!.config.iceServers).toEqual(servers);
  });

  it("does not set iceTransportPolicy by default", async () => {
    await callManager.startCall("22222222-2222-4222-8222-222222222222", "bob");
    signaling.emit("call-accepted", { callId: callManager.getContext()!.callId, calleeId: "22222222-2222-4222-8222-222222222222" });
    await flushPromises();
    expect(MockRTCPeerConnection.instances.at(-1)!.config).not.toHaveProperty("iceTransportPolicy");
  });

  it("passes iceTransportPolicy 'relay' to the peer connection when forced", async () => {
    const relayManager = createCallManager({
      signaling: signaling as any,
      iceServers: [],
      generateId: () => crypto.randomUUID(),
      getUserMedia: vi.fn().mockResolvedValue(mockStream as any),
      createPeerConnection: (config) => new MockRTCPeerConnection(config) as any,
      sha256,
      iceTransportPolicy: "relay"
    });
    callManager.destroy();
    callManager = relayManager;
    await relayManager.startCall("22222222-2222-4222-8222-222222222222", "bob");
    signaling.emit("call-accepted", { callId: relayManager.getContext()!.callId, calleeId: "22222222-2222-4222-8222-222222222222" });
    await flushPromises();
    expect(MockRTCPeerConnection.instances.at(-1)!.config.iceTransportPolicy).toBe("relay");
  });

  it("parseForceRelay accepts only true/false/unset", () => {
    expect(parseForceRelay(undefined)).toBe("all");
    expect(parseForceRelay("")).toBe("all");
    expect(parseForceRelay("false")).toBe("all");
    expect(parseForceRelay("true")).toBe("relay");
    expect(parseForceRelay(" TRUE ")).toBe("relay");
    expect(() => parseForceRelay("yes")).toThrow(/FORCE_TURN_RELAY/);
  });

  it("2. caller full flow (startCall -> calling -> call-accepted -> connecting -> in-call -> hangup)", async () => {
    const calleeId = "22222222-2222-4222-8222-222222222222";
    await callManager.startCall(calleeId, "bob");

    expect(callManager.getState()).toBe("calling");
    expect(callManager.getContext()?.isCaller).toBe(true);
    expect(callManager.getContext()?.peerId).toBe(calleeId);
    expect(signaling.sentMessages).toContainEqual(
      expect.objectContaining({ type: "call-request", calleeId })
    );

    const callId = callManager.getContext()!.callId;

    // Callee accepts
    signaling.emit("call-accepted", { callId, calleeId });
    await flushPromises();

    expect(callManager.getState()).toBe("connecting");
    expect(MockRTCPeerConnection.instances).toHaveLength(1);
    const pc = MockRTCPeerConnection.instances[0];

    // Verify caller sent offer
    expect(pc.createOffer).toHaveBeenCalled();
    expect(signaling.sentMessages).toContainEqual(
      expect.objectContaining({ type: "offer", callId, sdp: "v=0\r\no=alice..." })
    );

    // Callee sends answer
    signaling.emit("answer", { callId, calleeId, sdp: "v=0\r\no=bob..." });
    await flushPromises();
    expect(pc.setRemoteDescription).toHaveBeenCalledWith({ type: "answer", sdp: "v=0\r\no=bob..." });

    // WebRTC connection establishes
    pc.connectionState = "connected";
    pc.onconnectionstatechange?.();

    expect(callManager.getState()).toBe("in-call");
    expect(callManager.getContext()?.startedAt).toBeDefined();

    // Hangup
    callManager.hangup();
    expect(signaling.sentMessages).toContainEqual(
      expect.objectContaining({ type: "hangup", callId, reason: "user-ended" })
    );
    expect(pc.close).toHaveBeenCalled();
    expect(mockStream.tracks[0].stop).toHaveBeenCalled();
    expect(callManager.getState()).toBe("ended");

    // Advance timer for transition back to idle
    vi.advanceTimersByTime(1600);
    expect(callManager.getState()).toBe("idle");
  });

  it("3. callee full flow (incoming-call -> ringing -> acceptCall -> connecting -> offer -> answer -> in-call)", async () => {
    const callId = "11111111-1111-4111-8111-111111111111";
    const callerId = "33333333-3333-4333-8333-333333333333";

    // Receive incoming call
    signaling.emit("incoming-call", {
      callId,
      callerId,
      callerUsername: "alice"
    });

    expect(callManager.getState()).toBe("ringing");
    expect(callManager.getContext()?.peerUsername).toBe("alice");
    expect(callManager.getContext()?.isCaller).toBe(false);

    // Callee accepts
    await callManager.acceptCall();
    expect(callManager.getState()).toBe("connecting");
    expect(signaling.sentMessages).toContainEqual(
      expect.objectContaining({ type: "call-accept", callId })
    );
    expect(MockRTCPeerConnection.instances).toHaveLength(1);
    const pc = MockRTCPeerConnection.instances[0];

    // Caller sends offer
    signaling.emit("offer", { callId, callerId, sdp: "v=0\r\no=alice..." });
    await flushPromises();

    expect(pc.setRemoteDescription).toHaveBeenCalledWith({ type: "offer", sdp: "v=0\r\no=alice..." });
    expect(pc.createAnswer).toHaveBeenCalled();
    expect(signaling.sentMessages).toContainEqual(
      expect.objectContaining({ type: "answer", callId, sdp: "v=0\r\no=bob..." })
    );

    // WebRTC connection establishes via ICE
    pc.iceConnectionState = "connected";
    pc.oniceconnectionstatechange?.();

    expect(callManager.getState()).toBe("in-call");
  });

  it("4. callee can decline incoming call", () => {
    const callId = "11111111-1111-4111-8111-111111111111";
    signaling.emit("incoming-call", { callId, callerId: "abc", callerUsername: "alice" });
    expect(callManager.getState()).toBe("ringing");

    callManager.rejectCall("declined");
    expect(signaling.sentMessages).toContainEqual(
      expect.objectContaining({ type: "call-reject", callId, reason: "declined" })
    );
    expect(callManager.getState()).toBe("ended");

    vi.advanceTimersByTime(1600);
    expect(callManager.getState()).toBe("idle");
  });

  it("5. caller handles busy auto-rejection", async () => {
    let lastStatus = "";
    callManager.onStatusMessage((status) => {
      lastStatus = status;
    });

    await callManager.startCall("callee-uuid", "bob");
    const callId = callManager.getContext()!.callId;

    // Callee was busy
    signaling.emit("call-rejected", { callId, calleeId: "callee-uuid", reason: "busy" });

    expect(lastStatus).toBe("User is busy on another call");
    expect(callManager.getState()).toBe("ended");
    expect(mockStream.tracks[0].stop).toHaveBeenCalled();
  });

  it("6. caller handles timeout rejection gracefully", async () => {
    let lastStatus = "";
    callManager.onStatusMessage((status) => {
      lastStatus = status;
    });

    await callManager.startCall("callee-uuid", "bob");
    const callId = callManager.getContext()!.callId;

    // Server ring timeout
    signaling.emit("call-rejected", { callId, calleeId: "callee-uuid", reason: "timeout" });

    expect(lastStatus).toBe("No answer (timeout)");
    expect(callManager.getState()).toBe("ended");
  });

  it("7. handles callee offline notification", async () => {
    let lastStatus = "";
    callManager.onStatusMessage((status) => {
      lastStatus = status;
    });

    await callManager.startCall("callee-uuid", "bob");
    const callId = callManager.getContext()!.callId;

    signaling.emit("peer-offline", { callId, peerId: "callee-uuid", reason: "callee-offline" });

    expect(lastStatus).toBe("User is currently offline");
    expect(callManager.getState()).toBe("ended");
  });

  it("8. handles microphone permission denied", async () => {
    let lastStatus = "";
    let isErr = false;
    callManager.onStatusMessage((status, error) => {
      lastStatus = status;
      isErr = Boolean(error);
    });

    const deniedManager = createCallManager({
      signaling: signaling as any,
      iceServers: [],
      generateId: () => crypto.randomUUID(),
      getUserMedia: vi.fn().mockRejectedValue(new Error("Permission denied")),
      createPeerConnection: (config) => new MockRTCPeerConnection(config) as any,
      sha256
    });
    deniedManager.onStatusMessage((status, error) => {
      lastStatus = status;
      isErr = Boolean(error);
    });

    await deniedManager.startCall("callee-uuid", "bob");

    expect(lastStatus).toBe("Microphone permission denied");
    expect(isErr).toBe(true);
    expect(deniedManager.getState()).toBe("idle");
    expect(signaling.sentMessages).toHaveLength(0);
  });

  it("9. mute and unmute audio track control", async () => {
    await callManager.startCall("callee-uuid", "bob");
    expect(callManager.isMuted()).toBe(false);
    expect(mockStream.tracks[0].enabled).toBe(true);

    const muted = callManager.toggleMute();
    expect(muted).toBe(true);
    expect(callManager.isMuted()).toBe(true);
    expect(mockStream.tracks[0].enabled).toBe(false);

    const unmuted = callManager.toggleMute();
    expect(unmuted).toBe(false);
    expect(callManager.isMuted()).toBe(false);
    expect(mockStream.tracks[0].enabled).toBe(true);
  });

  it("10. auto-rejects incoming calls when already in call", async () => {
    await callManager.startCall("first-user", "bob");
    expect(callManager.getState()).toBe("calling");

    // Another call arrives
    signaling.emit("incoming-call", {
      callId: "second-call",
      callerId: "third-user",
      callerUsername: "charlie"
    });

    expect(signaling.sentMessages).toContainEqual(
      expect.objectContaining({ type: "call-reject", callId: "second-call", reason: "busy" })
    );
    expect(callManager.getState()).toBe("calling");
  });

  it("11. ignores a repeated incoming-call with the same callId", () => {
    const callId = "22222222-2222-4222-8222-222222222222";
    signaling.emit("incoming-call", { callId, callerId: "abc", callerUsername: "alice" });
    signaling.emit("incoming-call", { callId, callerId: "abc", callerUsername: "alice" });

    expect(callManager.getState()).toBe("ringing");
    expect(signaling.sentMessages).toHaveLength(0);
  });
});

describe("CallManager safety code", () => {
  const FP_ALICE = "11:18:1F:26:2D:34:3B:42:49:50:57:5E:65:6C:73:7A:81:88:8F:96:9D:A4:AB:B2:B9:C0:C7:CE:D5:DC:E3:EA";
  const FP_BOB = "22:29:30:37:3E:45:4C:53:5A:61:68:6F:76:7D:84:8B:92:99:A0:A7:AE:B5:BC:C3:CA:D1:D8:DF:E6:ED:F4:FB";
  const FP_ATTACKER = "33:3A:41:48:4F:56:5D:64:6B:72:79:80:87:8E:95:9C:A3:AA:B1:B8:BF:C6:CD:D4:DB:E2:E9:F0:F7:FE:05:0C";
  const sdpWith = (fp: string) => `v=0\r\ns=-\r\na=fingerprint:sha-256 ${fp}\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n`;
  const ALICE_SDP = sdpWith(FP_ALICE);
  const BOB_SDP = sdpWith(FP_BOB);
  const PEER = "22222222-2222-4222-8222-222222222222";

  let signaling: MockSignalingClient;
  let managers: CallManager[];

  const settle = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };

  function makeManager(hash: (text: string) => Promise<string> = sha256) {
    const manager = createCallManager({
      signaling: signaling as any,
      iceServers: [],
      generateId: () => crypto.randomUUID(),
      getUserMedia: vi.fn().mockImplementation(async () => new MockMediaStream()),
      createPeerConnection: (config) => new MockRTCPeerConnection(config) as any,
      sha256: hash
    });
    managers.push(manager);
    return manager;
  }

  /** Caller side: offer = ALICE_SDP (ours), answer = remote. Returns the call's peer connection. */
  async function connectAsCaller(manager: CallManager, remoteSdp = BOB_SDP) {
    MockRTCPeerConnection.offerSdp = ALICE_SDP;
    await manager.startCall(PEER, "bob");
    const callId = manager.getContext()!.callId;
    signaling.emit("call-accepted", { callId, calleeId: PEER });
    await settle();
    const pc = MockRTCPeerConnection.instances.at(-1)!;
    signaling.emit("answer", { callId, calleeId: PEER, sdp: remoteSdp });
    await settle();
    pc.connectionState = "connected";
    pc.onconnectionstatechange?.();
    await settle();
    return { pc, callId };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    MockRTCPeerConnection.instances = [];
    signaling = new MockSignalingClient();
    managers = [];
  });

  afterEach(() => {
    for (const m of managers) m.destroy();
    vi.useRealTimers();
  });

  it("caller gets the code from the exact local and remote SDPs, without a state change", async () => {
    const manager = makeManager();
    const seen: [CallState, CallContext | null][] = [];
    manager.onStateChange((state, context) => seen.push([state, context]));

    await connectAsCaller(manager);

    const expected = await computeSafetyCode(ALICE_SDP, BOB_SDP, sha256);
    expect(manager.getState()).toBe("in-call");
    expect(manager.getContext()?.safetyCode).toBe(expected);
    expect(manager.getContext()?.safetyCodeUnavailable).toBe(false);
    // Listeners were told about the code, and no state other than the call flow's ones appeared
    expect(seen.some(([, c]) => c?.safetyCode === expected)).toBe(true);
    expect(seen.map(([s]) => s).filter((s, i, a) => s !== a[i - 1])).toEqual(["calling", "connecting", "in-call"]);
  });

  it("callee gets the same code as the caller", async () => {
    const caller = makeManager();
    await connectAsCaller(caller);
    const callerCode = caller.getContext()!.safetyCode;

    const callee = makeManager();
    const callId = "44444444-4444-4444-8444-444444444444";
    MockRTCPeerConnection.answerSdp = BOB_SDP;
    signaling.emit("incoming-call", { callId, callerId: "alice-id", callerUsername: "alice" });
    // The caller manager auto-rejects as busy; only the callee is ringing
    await callee.acceptCall();
    signaling.emit("offer", { callId, callerId: "alice-id", sdp: ALICE_SDP });
    await settle();

    const pc = MockRTCPeerConnection.instances.at(-1)!;
    expect(pc.setRemoteDescription).toHaveBeenCalledWith({ type: "offer", sdp: ALICE_SDP });
    expect(pc.setLocalDescription).toHaveBeenCalledWith({ type: "answer", sdp: BOB_SDP });
    expect(callerCode).toMatch(/^\d{5} \d{5} \d{5} \d{5}$/);
    expect(callee.getContext()?.safetyCode).toBe(callerCode);
  });

  it("a man-in-the-middle gives the two sides different codes", async () => {
    // Server swaps keys: Alice gets the attacker's answer, Bob gets the attacker's offer.
    const alice = makeManager();
    await connectAsCaller(alice, sdpWith(FP_ATTACKER));

    const bob = makeManager();
    const callId = "55555555-5555-4555-8555-555555555555";
    MockRTCPeerConnection.answerSdp = BOB_SDP;
    signaling.emit("incoming-call", { callId, callerId: "alice-id", callerUsername: "alice" });
    await bob.acceptCall();
    signaling.emit("offer", { callId, callerId: "alice-id", sdp: sdpWith(FP_ATTACKER) });
    await settle();

    expect(alice.getContext()?.safetyCode).toBeDefined();
    expect(bob.getContext()?.safetyCode).toBeDefined();
    expect(alice.getContext()?.safetyCode).not.toBe(bob.getContext()?.safetyCode);
  });

  it("a missing fingerprint marks the code unavailable and the call still connects", async () => {
    const manager = makeManager();
    await connectAsCaller(manager, "v=0\r\no=bob...");
    expect(manager.getState()).toBe("in-call");
    expect(manager.getContext()?.safetyCode).toBeUndefined();
    expect(manager.getContext()?.safetyCodeUnavailable).toBe(true);
  });

  it("a failing sha256 (rejecting or throwing) marks the code unavailable and the call still connects", async () => {
    const rejecting = vi.fn(async () => {
      throw new Error("crypto.subtle is not available");
    });
    const throwing = vi.fn((): Promise<string> => {
      throw new Error("sync failure");
    });
    for (const hash of [rejecting, throwing]) {
      const manager = makeManager(hash);
      await connectAsCaller(manager);
      expect(hash).toHaveBeenCalled();
      expect(manager.getState()).toBe("in-call");
      expect(manager.getContext()?.safetyCode).toBeUndefined();
      expect(manager.getContext()?.safetyCodeUnavailable).toBe(true);
      manager.hangup();
      vi.advanceTimersByTime(1600);
    }
  });

  it("ends the call if a later offer changes the remote fingerprint, without applying it", async () => {
    const manager = makeManager();
    const statuses: [string, boolean][] = [];
    manager.onStatusMessage((text, isError) => statuses.push([text, Boolean(isError)]));
    const { pc, callId } = await connectAsCaller(manager);
    expect(manager.getContext()?.safetyCode).toBeDefined();
    pc.setRemoteDescription.mockClear();

    signaling.emit("offer", { callId, callerId: PEER, sdp: sdpWith(FP_ATTACKER) });
    await settle();

    expect(pc.setRemoteDescription).not.toHaveBeenCalled();
    expect(manager.getState()).toBe("ended");
    expect(manager.getContext()?.endedReason).toMatch(/key changed/);
    expect(statuses.at(-1)?.[1]).toBe(true);
    expect(signaling.sentMessages).toContainEqual(expect.objectContaining({ type: "hangup", callId, reason: "error" }));
    expect(pc.close).toHaveBeenCalled();
  });

  it("ends the call if a later answer changes the remote fingerprint", async () => {
    const manager = makeManager();
    const { pc, callId } = await connectAsCaller(manager);
    pc.setRemoteDescription.mockClear();

    signaling.emit("answer", { callId, calleeId: PEER, sdp: sdpWith(FP_ATTACKER) });
    await settle();

    expect(pc.setRemoteDescription).not.toHaveBeenCalled();
    expect(manager.getState()).toBe("ended");
  });

  it("applies a later offer with the same fingerprint (renegotiation)", async () => {
    const manager = makeManager();
    const { pc, callId } = await connectAsCaller(manager);
    const code = manager.getContext()?.safetyCode;
    pc.setRemoteDescription.mockClear();

    const sameKey = BOB_SDP.replace("s=-", "s=renegotiated");
    signaling.emit("offer", { callId, callerId: PEER, sdp: sameKey });
    await settle();

    expect(pc.setRemoteDescription).toHaveBeenCalledWith({ type: "offer", sdp: sameKey });
    expect(manager.getState()).toBe("in-call");
    expect(manager.getContext()?.safetyCode).toBe(code);
  });

  it("ignores a result that arrives after the call ended, and never carries a code to the next call", async () => {
    const pending: ((hex: string) => void)[] = [];
    const slow = (text: string) => new Promise<string>((resolve) => pending.push(() => sha256(text).then(resolve)));
    const manager = makeManager(slow);
    const seen: (CallContext | null)[] = [];
    manager.onStateChange((_, context) => seen.push(context));

    await connectAsCaller(manager);
    expect(pending).toHaveLength(1);
    manager.hangup();
    vi.advanceTimersByTime(1600);
    expect(manager.getState()).toBe("idle");

    // Next call starts before the first hash finishes
    MockRTCPeerConnection.offerSdp = ALICE_SDP;
    await manager.startCall(PEER, "bob");
    expect(manager.getContext()?.safetyCode).toBeUndefined();

    seen.length = 0;
    pending[0]("");
    await settle();
    expect(manager.getState()).toBe("calling");
    expect(manager.getContext()?.safetyCode).toBeUndefined();
    expect(manager.getContext()?.safetyCodeUnavailable).toBeUndefined();
    expect(seen).toHaveLength(0);
  });

  it("ignores a result that arrives after the call ended (no next call)", async () => {
    const pending: (() => void)[] = [];
    const slow = (text: string) => new Promise<string>((resolve) => pending.push(() => void sha256(text).then(resolve)));
    const manager = makeManager(slow);
    await connectAsCaller(manager);
    manager.hangup();
    pending[0]();
    await settle();
    expect(manager.getState()).toBe("ended");
    expect(manager.getContext()?.safetyCode).toBeUndefined();
  });
});

describe("CallManager verified keys (blocking a changed key)", () => {
  const FP_ALICE = "11:18:1F:26:2D:34:3B:42:49:50:57:5E:65:6C:73:7A:81:88:8F:96:9D:A4:AB:B2:B9:C0:C7:CE:D5:DC:E3:EA";
  const FP_BOB = "22:29:30:37:3E:45:4C:53:5A:61:68:6F:76:7D:84:8B:92:99:A0:A7:AE:B5:BC:C3:CA:D1:D8:DF:E6:ED:F4:FB";
  const FP_BOB_PHONE = "44:4B:52:59:60:67:6E:75:7C:83:8A:91:98:9F:A6:AD:B4:BB:C2:C9:D0:D7:DE:E5:EC:F3:FA:01:08:0F:16:1D";
  const FP_ATTACKER = "33:3A:41:48:4F:56:5D:64:6B:72:79:80:87:8E:95:9C:A3:AA:B1:B8:BF:C6:CD:D4:DB:E2:E9:F0:F7:FE:05:0C";
  const sdpWith = (fp: string) => `v=0\r\ns=-\r\na=fingerprint:sha-256 ${fp}\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n`;
  const ALICE_SDP = sdpWith(FP_ALICE);
  const BOB_SDP = sdpWith(FP_BOB);
  const BOB = "22222222-2222-4222-8222-222222222222";
  const ALICE_ID = "11111111-1111-4111-8111-111111111111";

  let signaling: MockSignalingClient;
  let managers: CallManager[];
  let saved: Map<string, string[]>;
  let store: VerifiedKeyStore & { get: ReturnType<typeof vi.fn> };

  const settle = async () => {
    for (let i = 0; i < 30; i++) await Promise.resolve();
  };

  function makeManager(extra: Partial<CallManagerDeps> = {}) {
    const manager = createCallManager({
      signaling: signaling as any,
      iceServers: [],
      generateId: () => crypto.randomUUID(),
      getUserMedia: vi.fn().mockImplementation(async () => new MockMediaStream()),
      createPeerConnection: (config) => new MockRTCPeerConnection(config) as any,
      sha256,
      verifiedKeys: store,
      ...extra
    });
    managers.push(manager);
    return manager;
  }

  async function callAsCaller(manager: CallManager, remoteSdp: string, connect = true) {
    MockRTCPeerConnection.offerSdp = ALICE_SDP;
    await manager.startCall(BOB, "bob");
    const callId = manager.getContext()!.callId;
    signaling.emit("call-accepted", { callId, calleeId: BOB });
    await settle();
    const pc = MockRTCPeerConnection.instances.at(-1)!;
    signaling.emit("answer", { callId, calleeId: BOB, sdp: remoteSdp });
    await settle();
    if (connect && manager.getState() === "connecting") {
      pc.connectionState = "connected";
      pc.onconnectionstatechange?.();
      await settle();
    }
    return { pc, callId };
  }

  async function callAsCallee(manager: CallManager, remoteSdp: string) {
    const callId = crypto.randomUUID();
    MockRTCPeerConnection.answerSdp = BOB_SDP;
    signaling.emit("incoming-call", { callId, callerId: BOB, callerUsername: "bob" });
    await manager.acceptCall();
    const pc = MockRTCPeerConnection.instances.at(-1)!;
    signaling.emit("offer", { callId, callerId: BOB, sdp: remoteSdp });
    await settle();
    return { pc, callId };
  }

  async function endAndIdle(manager: CallManager) {
    manager.hangup();
    vi.advanceTimersByTime(1600);
    expect(manager.getState()).toBe("idle");
  }

  beforeEach(() => {
    vi.useFakeTimers();
    MockRTCPeerConnection.instances = [];
    signaling = new MockSignalingClient();
    managers = [];
    saved = new Map();
    store = {
      get: vi.fn(async (peerId: string) => saved.get(peerId) ?? []),
      add: async (peerId: string, fp: string) => void saved.set(peerId, [...(saved.get(peerId) ?? []), fp]),
      remove: async (peerId: string) => void saved.delete(peerId)
    };
  });

  afterEach(() => {
    for (const m of managers) m.destroy();
    vi.useRealTimers();
  });

  it("passes the device's long-lived certificate to every peer connection", async () => {
    const cert = { id: "device-cert" };
    const manager = makeManager({ getCertificates: async () => [cert] });
    await callAsCaller(manager, BOB_SDP);
    expect(MockRTCPeerConnection.instances[0].config).toEqual({ iceServers: [], certificates: [cert] });
  });

  it("still calls (with a per-call key) when the certificate can't be loaded", async () => {
    const manager = makeManager({
      getCertificates: async () => {
        throw new Error("IndexedDB disabled");
      }
    });
    await callAsCaller(manager, BOB_SDP);
    expect(manager.getState()).toBe("in-call");
    expect(MockRTCPeerConnection.instances[0].config).toEqual({ iceServers: [] });
  });

  it("first call is unverified; 'codes match' saves the contact's key", async () => {
    const manager = makeManager();
    await callAsCaller(manager, BOB_SDP);
    expect(manager.getState()).toBe("in-call");
    expect(manager.getContext()?.peerVerified).toBe(false);

    expect(await manager.markPeerVerified()).toBe(true);
    expect(saved.get(BOB)).toEqual([fingerprintBlock(BOB_SDP)]);
    expect(manager.getContext()?.peerVerified).toBe(true);
    expect(manager.getState()).toBe("in-call");
  });

  it("refuses 'codes match' when there is no safety code or the call isn't connected", async () => {
    const manager = makeManager();
    expect(await manager.markPeerVerified()).toBe(false);
    await callAsCaller(manager, "v=0\r\no=bob...");
    expect(manager.getContext()?.safetyCodeUnavailable).toBe(true);
    expect(await manager.markPeerVerified()).toBe(false);
    expect(saved.size).toBe(0);
  });

  it("a later call with the verified key connects and shows as verified", async () => {
    saved.set(BOB, [fingerprintBlock(BOB_SDP)]);
    const manager = makeManager();
    await callAsCaller(manager, BOB_SDP);
    expect(manager.getState()).toBe("in-call");
    expect(manager.getContext()?.peerVerified).toBe(true);
  });

  it("caller: blocks a changed key before the encrypted connection starts", async () => {
    saved.set(BOB, [fingerprintBlock(BOB_SDP)]);
    const manager = makeManager();
    const statuses: [string, boolean][] = [];
    manager.onStatusMessage((t, e) => statuses.push([t, Boolean(e)]));

    const { pc, callId } = await callAsCaller(manager, sdpWith(FP_ATTACKER));

    expect(pc.setRemoteDescription).not.toHaveBeenCalled();
    expect(pc.close).toHaveBeenCalled();
    expect(manager.getState()).toBe("ended");
    expect(manager.getContext()?.securityBlocked).toBe(true);
    expect(manager.getContext()?.endedReason).toMatch(/Call blocked: bob's security key is not the one you verified/);
    expect(statuses.at(-1)).toEqual([expect.stringMatching(/Call blocked/), true]);
    expect(signaling.sentMessages).toContainEqual(expect.objectContaining({ type: "hangup", callId, reason: "error" }));
  });

  it("callee: blocks a changed key and never answers", async () => {
    saved.set(BOB, [fingerprintBlock(BOB_SDP)]);
    const manager = makeManager();
    const { pc, callId } = await callAsCallee(manager, sdpWith(FP_ATTACKER));

    expect(pc.setRemoteDescription).not.toHaveBeenCalled();
    expect(pc.createAnswer).not.toHaveBeenCalled();
    expect(signaling.sentMessages.some((m) => m.type === "answer")).toBe(false);
    expect(signaling.sentMessages).toContainEqual(expect.objectContaining({ type: "hangup", callId, reason: "error" }));
    expect(manager.getContext()?.securityBlocked).toBe(true);
  });

  it("callee: accepts the verified key", async () => {
    saved.set(BOB, [fingerprintBlock(ALICE_SDP)]);
    const manager = makeManager();
    const { pc } = await callAsCallee(manager, ALICE_SDP);
    expect(pc.setRemoteDescription).toHaveBeenCalledWith({ type: "offer", sdp: ALICE_SDP });
    expect(manager.getContext()?.peerVerified).toBe(true);
  });

  it("blocks a contact key with no fingerprint when the contact was verified", async () => {
    saved.set(BOB, [fingerprintBlock(BOB_SDP)]);
    const manager = makeManager();
    await callAsCaller(manager, "v=0\r\no=bob...");
    expect(manager.getContext()?.securityBlocked).toBe(true);
  });

  it("accepts any of the contact's verified devices", async () => {
    saved.set(BOB, [fingerprintBlock(BOB_SDP), fingerprintBlock(sdpWith(FP_BOB_PHONE))]);
    const manager = makeManager();
    await callAsCaller(manager, sdpWith(FP_BOB_PHONE));
    expect(manager.getState()).toBe("in-call");
    expect(manager.getContext()?.peerVerified).toBe(true);
  });

  it("after the verification is reset, a new key is allowed again (unverified)", async () => {
    saved.set(BOB, [fingerprintBlock(BOB_SDP)]);
    await store.remove(BOB);
    const manager = makeManager();
    await callAsCaller(manager, sdpWith(FP_BOB_PHONE));
    expect(manager.getState()).toBe("in-call");
    expect(manager.getContext()?.peerVerified).toBe(false);
  });

  it("unreadable storage: the call goes ahead, unverified", async () => {
    store.get.mockRejectedValue(new Error("storage broken"));
    const manager = makeManager();
    await callAsCaller(manager, BOB_SDP);
    expect(manager.getState()).toBe("in-call");
    expect(manager.getContext()?.peerVerified).toBe(false);
  });

  it("without a store nothing is blocked", async () => {
    saved.set(BOB, [fingerprintBlock(BOB_SDP)]);
    const manager = makeManager({ verifiedKeys: undefined });
    await callAsCaller(manager, sdpWith(FP_ATTACKER));
    expect(manager.getState()).toBe("in-call");
    expect(manager.getContext()?.peerVerified).toBeUndefined();
  });

  it("waits for a slow store before applying the contact's key", async () => {
    saved.set(BOB, [fingerprintBlock(BOB_SDP)]);
    let release!: () => void;
    store.get.mockImplementation(
      (peerId: string) => new Promise<string[]>((resolve) => (release = () => resolve(saved.get(peerId) ?? [])))
    );
    const manager = makeManager();
    const { pc } = await callAsCaller(manager, sdpWith(FP_ATTACKER), false);
    expect(pc.setRemoteDescription).not.toHaveBeenCalled();
    expect(manager.getState()).toBe("connecting");

    release();
    await settle();
    expect(pc.setRemoteDescription).not.toHaveBeenCalled();
    expect(manager.getContext()?.securityBlocked).toBe(true);
  });

  it("the whole flow: verify once, next call connects, a swapped key is blocked", async () => {
    const manager = makeManager();
    await callAsCaller(manager, BOB_SDP);
    await manager.markPeerVerified();
    await endAndIdle(manager);

    await callAsCaller(manager, BOB_SDP);
    expect(manager.getContext()?.peerVerified).toBe(true);
    await endAndIdle(manager);

    await callAsCaller(manager, sdpWith(FP_ATTACKER));
    expect(manager.getState()).toBe("ended");
    expect(manager.getContext()?.securityBlocked).toBe(true);
    vi.advanceTimersByTime(1600);
    expect(manager.getContext()).toBeNull(); // Nothing carried over to the next call
  });

  it("an incoming call from someone else is checked against that person's keys", async () => {
    saved.set(ALICE_ID, [fingerprintBlock(ALICE_SDP)]);
    const manager = makeManager();
    await callAsCallee(manager, sdpWith(FP_ATTACKER)); // From bob, who was never verified
    expect(store.get).toHaveBeenCalledWith(BOB);
    expect(manager.getContext()?.securityBlocked).toBeUndefined();
    expect(manager.getContext()?.peerVerified).toBe(false);
  });
});
