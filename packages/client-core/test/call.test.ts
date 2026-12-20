import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeSafetyCode, createCallManager, type CallContext, type CallManager, type CallState } from "../src/index.js";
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

  constructor(public config: RTCConfiguration) {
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
