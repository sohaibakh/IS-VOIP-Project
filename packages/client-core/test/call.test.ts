import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createCallManager, parseForceRelay, type CallManager, type CallState } from "../src/index.js";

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

  createOffer = vi.fn().mockResolvedValue({ type: "offer", sdp: "v=0\r\no=alice..." });
  createAnswer = vi.fn().mockResolvedValue({ type: "answer", sdp: "v=0\r\no=bob..." });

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
    signaling = new MockSignalingClient();
    mockStream = new MockMediaStream();
    stateHistory = [];

    callManager = createCallManager({
      signaling: signaling as any,
      iceServers: [],
      generateId: () => crypto.randomUUID(),
      getUserMedia: vi.fn().mockResolvedValue(mockStream as any),
      createPeerConnection: (config) => new MockRTCPeerConnection(config) as any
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
      createPeerConnection: (config) => new MockRTCPeerConnection(config) as any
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
