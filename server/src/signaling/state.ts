import type { AuthenticatedUser, ActiveCall, UserCallState } from "./types.js";

export class SignalingState {
  private onlineUsers = new Map<string, AuthenticatedUser>();
  private activeCalls = new Map<string, ActiveCall>();

  addUser(user: AuthenticatedUser): AuthenticatedUser | undefined {
    const existing = this.onlineUsers.get(user.userId);
    this.onlineUsers.set(user.userId, user);
    return existing;
  }

  removeUser(userId: string): AuthenticatedUser | undefined {
    const user = this.onlineUsers.get(userId);
    if (user) {
      this.onlineUsers.delete(userId);
    }
    return user;
  }

  getUser(userId: string): AuthenticatedUser | undefined {
    return this.onlineUsers.get(userId);
  }

  getUserState(userId: string): UserCallState {
    const user = this.onlineUsers.get(userId);
    if (!user || !user.callId) {
      return "idle";
    }
    const call = this.activeCalls.get(user.callId);
    if (!call) {
      user.callId = null;
      return "idle";
    }
    return call.state;
  }

  createCall(callId: string, callerId: string, calleeId: string, callerRequestId: string): ActiveCall {
    const call: ActiveCall = {
      callId,
      callerId,
      calleeId,
      callerRequestId,
      state: "ringing",
      createdAt: Date.now()
    };

    this.activeCalls.set(callId, call);

    const caller = this.onlineUsers.get(callerId);
    if (caller) {
      caller.callId = callId;
    }

    const callee = this.onlineUsers.get(calleeId);
    if (callee) {
      callee.callId = callId;
    }

    return call;
  }

  getCall(callId: string): ActiveCall | undefined {
    return this.activeCalls.get(callId);
  }

  setCallState(callId: string, state: "ringing" | "in-call"): void {
    const call = this.activeCalls.get(callId);
    if (call) {
      if (state !== "ringing" && call.ringTimer) {
        clearTimeout(call.ringTimer);
        call.ringTimer = undefined;
      }
      call.state = state;
    }
  }

  removeCall(callId: string): ActiveCall | undefined {
    const call = this.activeCalls.get(callId);
    if (!call) return undefined;

    if (call.ringTimer) {
      clearTimeout(call.ringTimer);
      call.ringTimer = undefined;
    }

    this.activeCalls.delete(callId);

    const caller = this.onlineUsers.get(call.callerId);
    if (caller && caller.callId === callId) {
      caller.callId = null;
    }

    const callee = this.onlineUsers.get(call.calleeId);
    if (callee && callee.callId === callId) {
      callee.callId = null;
    }

    return call;
  }

  getCallForUser(userId: string): ActiveCall | undefined {
    const user = this.onlineUsers.get(userId);
    if (user && user.callId) {
      return this.activeCalls.get(user.callId);
    }
    for (const call of this.activeCalls.values()) {
      if (call.callerId === userId || call.calleeId === userId) {
        return call;
      }
    }
    return undefined;
  }

  clear(): void {
    for (const call of this.activeCalls.values()) {
      if (call.ringTimer) {
        clearTimeout(call.ringTimer);
        call.ringTimer = undefined;
      }
    }
    this.onlineUsers.clear();
    this.activeCalls.clear();
  }
}
