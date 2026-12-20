import {
  type IceCandidateInit
} from "@securecall/shared";
import type { SignalingClient } from "./signaling.js";
import type {
  CreatePeerConnection,
  GenerateId,
  GetUserMedia,
  IceServerConfig,
  IceTransportPolicy,
  MediaStreamLike,
  PeerConnectionLike,
  RemoteAudioOutput
} from "./platform.js";

export type CallState = "idle" | "calling" | "ringing" | "connecting" | "in-call" | "ended";

export interface CallContext {
  callId: string;
  peerId: string;
  peerUsername?: string;
  isCaller: boolean;
  startedAt?: number;
  endedReason?: string;
}

/** The part of the signaling client a call needs. */
export type CallSignaling = Pick<
  SignalingClient,
  | "on"
  | "sendCallRequest"
  | "sendCallAccept"
  | "sendCallReject"
  | "sendOffer"
  | "sendAnswer"
  | "sendIceCandidate"
  | "sendHangup"
>;

export interface CallManagerDeps {
  signaling: CallSignaling;
  /** STUN/TURN servers for every call. */
  iceServers: IceServerConfig[];
  getUserMedia: GetUserMedia;
  createPeerConnection: CreatePeerConnection;
  generateId: GenerateId;
  remoteAudio?: RemoteAudioOutput;
  /** "relay" forces every call through TURN (dev testing of coturn). Default: "all". */
  iceTransportPolicy?: IceTransportPolicy;
}

export type StateChangeListener = (state: CallState, context: CallContext | null) => void;
export type StatusMessageListener = (statusText: string, isError?: boolean) => void;

export class CallManager {
  private signaling: CallSignaling;
  private iceServers: IceServerConfig[];
  private getUserMediaFn: GetUserMedia;
  private createPeerConnectionFn: CreatePeerConnection;
  private generateId: GenerateId;
  private remoteAudio?: RemoteAudioOutput;
  private iceTransportPolicy: IceTransportPolicy;

  private state: CallState = "idle";
  private context: CallContext | null = null;

  private localStream: MediaStreamLike | null = null;
  private pc: PeerConnectionLike | null = null;
  private pendingIceCandidates: IceCandidateInit[] = [];
  private isMutedState = false;

  private stateListeners = new Set<StateChangeListener>();
  private statusListeners = new Set<StatusMessageListener>();
  private unsubscribeSignaling: (() => void)[] = [];

  constructor(options: CallManagerDeps) {
    this.signaling = options.signaling;
    this.iceServers = options.iceServers;
    this.getUserMediaFn = options.getUserMedia;
    this.createPeerConnectionFn = options.createPeerConnection;
    this.generateId = options.generateId;
    this.remoteAudio = options.remoteAudio;
    this.iceTransportPolicy = options.iceTransportPolicy ?? "all";
    this.setupSignalingListeners();
  }

  /** Replace the STUN/TURN list, e.g. with the one from /api/ice-config. Used by the next call. */
  public setIceServers(iceServers: IceServerConfig[]): void {
    this.iceServers = iceServers;
  }

  public getState(): CallState {
    return this.state;
  }

  public getContext(): CallContext | null {
    return this.context;
  }

  public isMuted(): boolean {
    return this.isMutedState;
  }

  public onStateChange(listener: StateChangeListener): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  public onStatusMessage(listener: StatusMessageListener): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  private setState(state: CallState, contextUpdate?: Partial<CallContext> | null): void {
    this.state = state;
    if (contextUpdate === null) {
      this.context = null;
    } else if (contextUpdate) {
      this.context = { ...(this.context || ({} as CallContext)), ...contextUpdate };
    }

    for (const listener of this.stateListeners) {
      try {
        listener(this.state, this.context);
      } catch {
        // Ignore listener error
      }
    }
  }

  private emitStatus(message: string, isError = false): void {
    for (const listener of this.statusListeners) {
      try {
        listener(message, isError);
      } catch {
        // Ignore listener error
      }
    }
  }

  private setupSignalingListeners(): void {
    this.unsubscribeSignaling.push(
      this.signaling.on("incoming-call", (msg) => {
        this.handleIncomingCall(msg.payload.callId, msg.payload.callerId, msg.payload.callerUsername);
      })
    );

    this.unsubscribeSignaling.push(
      this.signaling.on("call-accepted", (msg) => {
        this.handleCallAccepted(msg.payload.callId);
      })
    );

    this.unsubscribeSignaling.push(
      this.signaling.on("call-rejected", (msg) => {
        this.handleCallRejected(msg.payload.callId, msg.payload.reason);
      })
    );

    this.unsubscribeSignaling.push(
      this.signaling.on("offer", (msg) => {
        this.handleRemoteOffer(msg.payload.callId, msg.payload.sdp);
      })
    );

    this.unsubscribeSignaling.push(
      this.signaling.on("answer", (msg) => {
        this.handleRemoteAnswer(msg.payload.callId, msg.payload.sdp);
      })
    );

    this.unsubscribeSignaling.push(
      this.signaling.on("ice-candidate", (msg) => {
        this.handleRemoteIceCandidate(msg.payload.callId, msg.payload.candidate);
      })
    );

    this.unsubscribeSignaling.push(
      this.signaling.on("hangup", (msg) => {
        this.handleRemoteHangup(msg.payload.callId, msg.payload.reason);
      })
    );

    this.unsubscribeSignaling.push(
      this.signaling.on("peer-offline", (msg) => {
        this.handlePeerOffline(msg.payload.callId, msg.payload.reason);
      })
    );

    this.unsubscribeSignaling.push(
      this.signaling.on("error", (msg) => {
        this.handleSignalingError(msg.payload.code, msg.payload.message);
      })
    );
  }

  // --- OUTGOING CALL (CALLER) ---
  public async startCall(calleeId: string, calleeUsername?: string): Promise<void> {
    if (this.state !== "idle") {
      throw new Error(`Cannot start call in state: ${this.state}`);
    }

    // 1. Acquire microphone
    try {
      this.localStream = await this.getUserMediaFn({ audio: true, video: false });
    } catch (err: unknown) {
      const isPermissionDenied =
        err instanceof Error &&
        (err.name === "NotAllowedError" ||
          err.name === "PermissionDeniedError" ||
          err.message.toLowerCase().includes("permission denied"));

      const message = isPermissionDenied
        ? "Microphone permission denied"
        : "Failed to access microphone";

      this.emitStatus(message, true);
      this.cleanup();
      return;
    }

    const callId = this.generateId();
    this.setState("calling", {
      callId,
      peerId: calleeId,
      peerUsername: calleeUsername,
      isCaller: true
    });

    this.emitStatus(`Calling ${calleeUsername || "contact"}...`);

    try {
      this.signaling.sendCallRequest(callId, calleeId);
    } catch (err: unknown) {
      this.emitStatus("Failed to send call request", true);
      this.endCall("Failed to connect");
    }
  }

  // --- INCOMING CALL (CALLEE) ---
  private handleIncomingCall(callId: string, callerId: string, callerUsername: string): void {
    // The server can resend incoming-call after a reconnect; don't reject our own call as "busy"
    if (this.context?.callId === callId) return;

    if (this.state !== "idle") {
      // Auto-reject if already in another call or calling
      this.signaling.sendCallReject(callId, "busy");
      return;
    }

    this.setState("ringing", {
      callId,
      peerId: callerId,
      peerUsername: callerUsername,
      isCaller: false
    });

    this.emitStatus(`Incoming call from ${callerUsername}...`);
  }

  public async acceptCall(): Promise<void> {
    if (this.state !== "ringing" || !this.context) {
      throw new Error(`Cannot accept call in state: ${this.state}`);
    }

    const { callId } = this.context;

    // Acquire microphone
    try {
      this.localStream = await this.getUserMediaFn({ audio: true, video: false });
    } catch (err: unknown) {
      const isPermissionDenied =
        err instanceof Error &&
        (err.name === "NotAllowedError" ||
          err.name === "PermissionDeniedError" ||
          err.message.toLowerCase().includes("permission denied"));

      const message = isPermissionDenied
        ? "Microphone permission denied"
        : "Failed to access microphone";

      this.emitStatus(message, true);
      this.rejectCall("declined");
      return;
    }

    this.setState("connecting");
    this.emitStatus("Connecting...");

    this.setupPeerConnection(callId);
    this.signaling.sendCallAccept(callId);
  }

  public rejectCall(reason = "declined"): void {
    if (this.state !== "ringing" || !this.context) {
      return;
    }

    const { callId } = this.context;
    this.signaling.sendCallReject(callId, reason);
    this.endCall("Call declined");
  }

  // --- WEBRTC OFFER / ANSWER FLOW ---
  private async handleCallAccepted(callId: string): Promise<void> {
    if (this.state !== "calling" || !this.context || this.context.callId !== callId) {
      return;
    }

    this.setState("connecting");
    this.emitStatus("Call accepted, establishing connection...");

    const pc = this.setupPeerConnection(callId);

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (offer.sdp) {
        this.signaling.sendOffer(callId, offer.sdp);
      }
    } catch (err: unknown) {
      this.emitStatus("Failed to create WebRTC offer", true);
      this.hangup("Offer error");
    }
  }

  private async handleRemoteOffer(callId: string, sdp: string): Promise<void> {
    if (!this.context || this.context.callId !== callId) {
      return;
    }

    if (!this.pc) {
      this.setupPeerConnection(callId);
    }

    const pc = this.pc!;
    try {
      await pc.setRemoteDescription({ type: "offer", sdp });
      await this.flushPendingIceCandidates();

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      if (answer.sdp) {
        this.signaling.sendAnswer(callId, answer.sdp);
      }
    } catch (err: unknown) {
      this.emitStatus("Failed to handle WebRTC offer", true);
      this.hangup("SDP error");
    }
  }

  private async handleRemoteAnswer(callId: string, sdp: string): Promise<void> {
    if (!this.context || this.context.callId !== callId || !this.pc) {
      return;
    }

    try {
      await this.pc.setRemoteDescription({ type: "answer", sdp });
      await this.flushPendingIceCandidates();
    } catch (err: unknown) {
      this.emitStatus("Failed to handle WebRTC answer", true);
      this.hangup("SDP error");
    }
  }

  // --- ICE CANDIDATES ---
  private async handleRemoteIceCandidate(callId: string, candidate: IceCandidateInit): Promise<void> {
    if (!this.context || this.context.callId !== callId) {
      return;
    }

    if (this.pc && this.pc.remoteDescription && this.pc.remoteDescription.type) {
      try {
        await this.pc.addIceCandidate(candidate);
      } catch {
        // Non-fatal candidate error
      }
    } else {
      this.pendingIceCandidates.push(candidate);
    }
  }

  private async flushPendingIceCandidates(): Promise<void> {
    if (!this.pc) return;
    while (this.pendingIceCandidates.length > 0) {
      const candidate = this.pendingIceCandidates.shift()!;
      try {
        await this.pc.addIceCandidate(candidate);
      } catch {
        // Non-fatal candidate error
      }
    }
  }

  // --- PEER CONNECTION SETUP ---
  private setupPeerConnection(callId: string): PeerConnectionLike {
    const pc = this.createPeerConnectionFn({
      iceServers: this.iceServers,
      // Only passed when forcing relay, so normal calls use the platform default
      ...(this.iceTransportPolicy === "relay" ? { iceTransportPolicy: "relay" as const } : {})
    });
    this.pc = pc;

    // Attach local audio tracks
    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    // ICE Candidate handler
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        const candidateInit: IceCandidateInit = {
          candidate: event.candidate.candidate,
          sdpMid: event.candidate.sdpMid,
          sdpMLineIndex: event.candidate.sdpMLineIndex,
          usernameFragment: event.candidate.usernameFragment
        };
        this.signaling.sendIceCandidate(callId, candidateInit);
      }
    };

    // Remote Audio track handler
    pc.ontrack = (event) => {
      if (this.remoteAudio && event.streams[0]) {
        this.remoteAudio.attach(event.streams[0]);
      }
    };

    // Connection state listeners
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        this.setState("in-call", { startedAt: Date.now() });
        this.emitStatus("Call connected (Encrypted Opus audio)");
      } else if (pc.connectionState === "failed") {
        this.emitStatus("Call connection failed", true);
        this.hangup("Connection failed");
      } else if (pc.connectionState === "disconnected") {
        this.emitStatus("Connection interrupted...");
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (
        (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed") &&
        this.state !== "in-call"
      ) {
        this.setState("in-call", { startedAt: Date.now() });
        this.emitStatus("Call connected (Encrypted Opus audio)");
      } else if (pc.iceConnectionState === "failed") {
        this.emitStatus("ICE connection failed", true);
        this.hangup("ICE failed");
      }
    };

    return pc;
  }

  // --- TERMINATION & ERRORS ---
  private handleCallRejected(callId: string, reason: string): void {
    if (!this.context || this.context.callId !== callId) return;

    let friendlyReason = "Call rejected";
    if (reason === "busy") {
      friendlyReason = "User is busy on another call";
    } else if (reason === "timeout") {
      friendlyReason = "No answer (timeout)";
    } else if (reason === "declined") {
      friendlyReason = "Call declined";
    } else if (reason === "unavailable") {
      friendlyReason = "User is unavailable";
    }

    this.emitStatus(friendlyReason);
    this.endCall(friendlyReason);
  }

  private handlePeerOffline(callId: string, _reason?: string): void {
    if (!this.context || this.context.callId !== callId) return;
    const msg = "User is currently offline";
    this.emitStatus(msg);
    this.endCall(msg);
  }

  private handleRemoteHangup(callId: string, reason: string): void {
    if (!this.context || this.context.callId !== callId) return;

    let friendlyReason = "Call ended";
    if (reason === "peer-disconnected") {
      friendlyReason = "Peer disconnected";
    } else if (reason === "timeout") {
      friendlyReason = "Call timed out";
    } else if (reason === "user-ended") {
      friendlyReason = "Call ended by peer";
    }

    this.emitStatus(friendlyReason);
    this.endCall(friendlyReason);
  }

  private handleSignalingError(code: string, message: string): void {
    this.emitStatus(`Signaling error [${code}]: ${message}`, true);
    if (this.state !== "idle") {
      this.endCall(`Error: ${message}`);
    }
  }

  public hangup(reason = "user-ended"): void {
    if (this.state === "idle") return;

    if (this.context?.callId) {
      try {
        this.signaling.sendHangup(this.context.callId, reason);
      } catch {
        // Socket may already be disconnected
      }
    }

    this.endCall("Call ended");
  }

  public toggleMute(): boolean {
    if (!this.localStream) return false;
    const audioTracks = this.localStream.getAudioTracks();
    if (audioTracks.length === 0) return false;

    this.isMutedState = !this.isMutedState;
    for (const track of audioTracks) {
      track.enabled = !this.isMutedState;
    }
    return this.isMutedState;
  }

  public setMuted(muted: boolean): void {
    if (!this.localStream) return;
    this.isMutedState = muted;
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = !muted;
    }
  }

  private endCall(reason: string): void {
    this.cleanup();
    this.setState("ended", { endedReason: reason });

    // Transition back to idle after a brief moment
    setTimeout(() => {
      if (this.state === "ended") {
        this.setState("idle", null);
      }
    }, 1500);
  }

  private cleanup(): void {
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop error
        }
      }
      this.localStream = null;
    }

    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // Ignore pc close error
      }
      this.pc = null;
    }

    if (this.remoteAudio) {
      try {
        this.remoteAudio.detach();
      } catch {
        // Ignore audio output error
      }
    }

    this.pendingIceCandidates = [];
    this.isMutedState = false;
  }

  public destroy(): void {
    this.cleanup();
    for (const unsub of this.unsubscribeSignaling) {
      unsub();
    }
    this.unsubscribeSignaling = [];
    this.stateListeners.clear();
    this.statusListeners.clear();
  }
}

/** Runs 1-to-1 calls: the call state machine plus the WebRTC offer/answer/ICE exchange. */
export function createCallManager(deps: CallManagerDeps): CallManager {
  return new CallManager(deps);
}
