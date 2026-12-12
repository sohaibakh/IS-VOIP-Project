import crypto from "node:crypto";
import type { Server as HttpServer } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import jwt from "jsonwebtoken";
import {
  safeParseClientMessage,
  AuthMessageSchema,
  type ServerMessage
} from "@securecall/shared";
import type { Config } from "../config.js";
import { SignalingState } from "./state.js";
import type { PushNotifier } from "../push/notifier.js";
import { PushRateLimiter } from "../push/rate-limiter.js";
import type { AuthenticatedUser } from "./types.js";

export interface SignalingServerOptions {
  server?: HttpServer;
  path?: string;
  config: Config;
  /** Is this user id still in the database? A JWT outlives a deleted account. */
  userExists: (userId: string) => boolean;
  authTimeoutMs?: number;
  ringTimeoutMs?: number;
  pingIntervalMs?: number;
  state?: SignalingState;
  /** Wakes offline callees via push. Without it, offline callees get peer-offline. */
  pushNotifier?: PushNotifier;
}

export class SignalingServer {
  public wss: WebSocketServer;
  public state: SignalingState;
  private config: Config;
  private userExists: (userId: string) => boolean;
  private authTimeoutMs: number;
  private ringTimeoutMs: number;
  private pingIntervalMs: number;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private clientMissedPongs = new WeakMap<WebSocket, number>();
  private pushNotifier?: PushNotifier;
  private pushLimiter: PushRateLimiter;

  constructor(options: SignalingServerOptions) {
    this.config = options.config;
    this.userExists = options.userExists;
    this.authTimeoutMs = options.authTimeoutMs ?? 5000;
    this.ringTimeoutMs = options.ringTimeoutMs ?? this.config.RING_TIMEOUT_MS;
    this.pingIntervalMs = options.pingIntervalMs ?? this.config.WS_PING_INTERVAL_MS;
    this.state = options.state ?? new SignalingState();
    this.pushNotifier = options.pushNotifier;
    this.pushLimiter = new PushRateLimiter({
      maxPerMinute: this.config.PUSH_MAX_PER_CALLER_PER_MINUTE,
      pairCooldownMs: this.config.PUSH_PAIR_COOLDOWN_MS
    });

    this.wss = new WebSocketServer({
      server: options.server,
      path: options.path ?? "/ws"
    });

    this.wss.on("connection", (ws: WebSocket) => {
      this.handleConnection(ws);
    });

    this.startHeartbeat();
  }

  private send(ws: WebSocket, message: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }

  private handleConnection(ws: WebSocket): void {
    let currentUser: AuthenticatedUser | null = null;
    let isAuthenticated = false;

    this.clientMissedPongs.set(ws, 0);
    ws.on("pong", () => {
      this.clientMissedPongs.set(ws, 0);
    });

    // Sockets that don't authenticate within 5 seconds are closed
    const authTimer = setTimeout(() => {
      if (!isAuthenticated) {
        this.send(ws, {
          type: "auth-error",
          id: "auth-timeout",
          payload: {
            code: "AUTH_TIMEOUT",
            message: "Authentication timeout: must authenticate within 5 seconds"
          }
        });
        ws.close(4001, "Auth timeout");
      }
    }, this.authTimeoutMs);

    ws.on("message", (data: Buffer | string) => {
      let rawJson: unknown;
      try {
        rawJson = JSON.parse(data.toString());
      } catch {
        this.send(ws, {
          type: "error",
          id: "unknown",
          payload: {
            code: "BAD_REQUEST",
            message: "Malformed JSON message"
          }
        });
        return;
      }

      if (!isAuthenticated) {
        // First message must be auth
        const parsedAuth = AuthMessageSchema.safeParse(rawJson);
        if (!parsedAuth.success) {
          const rawObj = rawJson && typeof rawJson === "object" ? (rawJson as Record<string, unknown>) : {};
          const msgId = typeof rawObj.id === "string" ? rawObj.id : "unknown";
          this.send(ws, {
            type: "error",
            id: msgId,
            payload: {
              code: "UNAUTHORIZED",
              message: "Must authenticate with valid auth message first"
            }
          });
          clearTimeout(authTimer);
          ws.close(4002, "Unauthorized");
          return;
        }

        const { token } = parsedAuth.data.payload;
        let tokenPayload: { userId: string; username: string };
        try {
          tokenPayload = jwt.verify(token, this.config.JWT_SECRET) as { userId: string; username: string };
          if (!tokenPayload.userId || !tokenPayload.username) {
            throw new Error("Invalid token payload structure");
          }
        } catch {
          this.send(ws, {
            type: "auth-error",
            id: parsedAuth.data.id,
            payload: {
              code: "INVALID_TOKEN",
              message: "The provided authentication token is invalid or expired."
            }
          });
          clearTimeout(authTimer);
          ws.close(4003, "Invalid token");
          return;
        }

        if (!this.userExists(tokenPayload.userId)) {
          this.send(ws, {
            type: "auth-error",
            id: parsedAuth.data.id,
            payload: {
              code: "USER_NOT_FOUND",
              message: "This account no longer exists."
            }
          });
          clearTimeout(authTimer);
          ws.close(4003, "User not found");
          return;
        }

        clearTimeout(authTimer);
        isAuthenticated = true;

        currentUser = {
          userId: tokenPayload.userId,
          username: tokenPayload.username,
          ws,
          callId: null
        };

        const existing = this.state.addUser(currentUser);
        // A reconnect takes over whatever call the old socket was in
        currentUser.callId = existing?.callId ?? null;
        if (existing && existing.ws !== ws && existing.ws.readyState === WebSocket.OPEN) {
          existing.ws.close(4000, "Replaced by new connection");
        }

        this.send(ws, {
          type: "auth-ok",
          id: parsedAuth.data.id,
          payload: {
            userId: currentUser.userId,
            username: currentUser.username
          }
        });

        // Woken up by a push? Deliver the call that is still ringing for us.
        this.deliverPendingCall(currentUser);
        return;
      }

      // Socket is authenticated, validate message
      const parsedClient = safeParseClientMessage(rawJson);
      if (!parsedClient.success) {
        const rawObj = rawJson && typeof rawJson === "object" ? (rawJson as Record<string, unknown>) : {};
        const msgId = typeof rawObj.id === "string" ? rawObj.id : "unknown";
        const rawCallId =
          rawObj.payload && typeof rawObj.payload === "object" && typeof (rawObj.payload as Record<string, unknown>).callId === "string"
            ? ((rawObj.payload as Record<string, unknown>).callId as string)
            : null;

        const message = parsedClient.error.issues.map((i) => i.message).join(", ");
        this.send(ws, {
          type: "error",
          id: msgId,
          payload: {
            code: "BAD_REQUEST",
            message,
            callId: rawCallId
          }
        });
        return;
      }

      if (!currentUser) return;
      const msg = parsedClient.data;

      switch (msg.type) {
        case "auth": {
          // Re-authenticating while already authenticated
          this.send(ws, {
            type: "auth-ok",
            id: msg.id,
            payload: {
              userId: currentUser.userId,
              username: currentUser.username
            }
          });
          break;
        }

        case "call-request": {
          const { callId, calleeId } = msg.payload;

          if (calleeId === currentUser.userId) {
            this.send(ws, {
              type: "error",
              id: msg.id,
              payload: {
                code: "BAD_REQUEST",
                message: "Cannot call yourself",
                callId
              }
            });
            return;
          }

          if (this.state.getUserState(currentUser.userId) !== "idle") {
            this.send(ws, {
              type: "error",
              id: msg.id,
              payload: {
                code: "INVALID_STATE",
                message: "You are already in a call",
                callId
              }
            });
            return;
          }

          const callee = this.state.getUser(calleeId);

          // Offline callee with a pending call already ringing (from a push) is busy too
          if (!callee && this.state.getCallForUser(calleeId)) {
            this.send(ws, {
              type: "call-rejected",
              id: msg.id,
              payload: { callId, calleeId, reason: "busy" }
            });
            return;
          }

          // Offline callee with registered phones: keep ringing and send a push
          if (!callee && this.pushNotifier?.hasDevices(calleeId)) {
            if (!this.pushLimiter.tryAcquire(currentUser.userId, calleeId)) {
              this.send(ws, {
                type: "error",
                id: msg.id,
                payload: {
                  code: "RATE_LIMITED",
                  message: "Too many calls to offline users, try again later",
                  callId
                }
              });
              return;
            }

            this.state.createCall(callId, currentUser.userId, calleeId, msg.id);
            this.startRingTimer(callId);
            void this.pushIncomingCall(callId, currentUser.userId, currentUser.username, calleeId);
            return;
          }

          if (!callee) {
            this.send(ws, {
              type: "peer-offline",
              id: msg.id,
              payload: {
                callId,
                peerId: calleeId,
                reason: "callee-offline"
              }
            });
            return;
          }

          if (this.state.getUserState(calleeId) !== "idle") {
            // Auto-reject busy user without sending incoming-call
            this.send(ws, {
              type: "call-rejected",
              id: msg.id,
              payload: {
                callId,
                calleeId,
                reason: "busy"
              }
            });
            return;
          }

          this.state.createCall(callId, currentUser.userId, calleeId, msg.id);

          this.startRingTimer(callId);

          this.send(callee.ws, {
            type: "incoming-call",
            id: crypto.randomUUID(),
            payload: {
              callId,
              callerId: currentUser.userId,
              callerUsername: currentUser.username
            }
          });
          break;
        }

        case "call-accept": {
          const { callId } = msg.payload;
          const call = this.state.getCall(callId);

          if (!call || call.state !== "ringing") {
            this.send(ws, {
              type: "error",
              id: msg.id,
              payload: {
                code: "INVALID_STATE",
                message: "Call is not in ringing state",
                callId
              }
            });
            return;
          }

          if (call.calleeId !== currentUser.userId) {
            this.send(ws, {
              type: "error",
              id: msg.id,
              payload: {
                code: "UNAUTHORIZED",
                message: "Only the invited callee can accept this call",
                callId
              }
            });
            return;
          }

          this.state.setCallState(callId, "in-call");

          const caller = this.state.getUser(call.callerId);
          if (caller) {
            this.send(caller.ws, {
              type: "call-accepted",
              id: crypto.randomUUID(),
              payload: {
                callId,
                calleeId: currentUser.userId
              }
            });
          }
          break;
        }

        case "call-reject": {
          const { callId, reason } = msg.payload;
          const call = this.state.getCall(callId);

          if (!call || call.state !== "ringing") {
            this.send(ws, {
              type: "error",
              id: msg.id,
              payload: {
                code: "INVALID_STATE",
                message: "Call is not in ringing state",
                callId
              }
            });
            return;
          }

          if (call.calleeId !== currentUser.userId) {
            this.send(ws, {
              type: "error",
              id: msg.id,
              payload: {
                code: "UNAUTHORIZED",
                message: "Only the invited callee can reject this call",
                callId
              }
            });
            return;
          }

          const callerReqId = call.callerRequestId;
          const callerId = call.callerId;
          this.state.removeCall(callId);

          const caller = this.state.getUser(callerId);
          if (caller) {
            this.send(caller.ws, {
              type: "call-rejected",
              id: callerReqId,
              payload: {
                callId,
                calleeId: currentUser.userId,
                reason
              }
            });
          }
          break;
        }

        case "offer": {
          const { callId, sdp } = msg.payload;
          const call = this.state.getCall(callId);

          if (!call || call.state !== "in-call") {
            this.send(ws, {
              type: "error",
              id: msg.id,
              payload: {
                code: "INVALID_STATE",
                message: "Call is not active",
                callId
              }
            });
            return;
          }

          if (call.callerId !== currentUser.userId) {
            this.send(ws, {
              type: "error",
              id: msg.id,
              payload: {
                code: "UNAUTHORIZED",
                message: "Only the caller can send the offer",
                callId
              }
            });
            return;
          }

          const callee = this.state.getUser(call.calleeId);
          if (callee) {
            this.send(callee.ws, {
              type: "offer",
              id: crypto.randomUUID(),
              payload: {
                callId,
                callerId: currentUser.userId,
                sdp
              }
            });
          }
          break;
        }

        case "answer": {
          const { callId, sdp } = msg.payload;
          const call = this.state.getCall(callId);

          if (!call || call.state !== "in-call") {
            this.send(ws, {
              type: "error",
              id: msg.id,
              payload: {
                code: "INVALID_STATE",
                message: "Call is not active",
                callId
              }
            });
            return;
          }

          if (call.calleeId !== currentUser.userId) {
            this.send(ws, {
              type: "error",
              id: msg.id,
              payload: {
                code: "UNAUTHORIZED",
                message: "Only the callee can send the answer",
                callId
              }
            });
            return;
          }

          const caller = this.state.getUser(call.callerId);
          if (caller) {
            this.send(caller.ws, {
              type: "answer",
              id: crypto.randomUUID(),
              payload: {
                callId,
                calleeId: currentUser.userId,
                sdp
              }
            });
          }
          break;
        }

        case "ice-candidate": {
          const { callId, candidate } = msg.payload;
          const call = this.state.getCall(callId);

          if (!call) {
            this.send(ws, {
              type: "error",
              id: msg.id,
              payload: {
                code: "CALL_NOT_FOUND",
                message: "Call does not exist",
                callId
              }
            });
            return;
          }

          if (call.callerId !== currentUser.userId && call.calleeId !== currentUser.userId) {
            this.send(ws, {
              type: "error",
              id: msg.id,
              payload: {
                code: "UNAUTHORIZED",
                message: "You are not a participant in this call",
                callId
              }
            });
            return;
          }

          const targetPeerId = currentUser.userId === call.callerId ? call.calleeId : call.callerId;
          const targetPeer = this.state.getUser(targetPeerId);

          if (targetPeer) {
            this.send(targetPeer.ws, {
              type: "ice-candidate",
              id: crypto.randomUUID(),
              payload: {
                callId,
                fromUserId: currentUser.userId,
                candidate
              }
            });
          }
          break;
        }

        case "hangup": {
          const { callId, reason } = msg.payload;
          const call = this.state.getCall(callId);

          if (!call) {
            return;
          }

          if (call.callerId !== currentUser.userId && call.calleeId !== currentUser.userId) {
            this.send(ws, {
              type: "error",
              id: msg.id,
              payload: {
                code: "UNAUTHORIZED",
                message: "You are not a participant in this call",
                callId
              }
            });
            return;
          }

          const targetPeerId = currentUser.userId === call.callerId ? call.calleeId : call.callerId;
          this.state.removeCall(callId);

          const targetPeer = this.state.getUser(targetPeerId);
          if (targetPeer) {
            this.send(targetPeer.ws, {
              type: "hangup",
              id: crypto.randomUUID(),
              payload: {
                callId,
                reason
              }
            });
          }
          break;
        }
      }
    });

    const cleanup = () => {
      clearTimeout(authTimer);
      // Only the socket that is still registered for this user may clean up. A
      // replaced socket closing late must not end the call or drop the new socket.
      if (currentUser && this.state.getUser(currentUser.userId)?.ws === ws) {
        const call = this.state.getCallForUser(currentUser.userId);
        if (call) {
          const targetPeerId = currentUser.userId === call.callerId ? call.calleeId : call.callerId;
          this.state.removeCall(call.callId);

          const targetPeer = this.state.getUser(targetPeerId);
          if (targetPeer) {
            this.send(targetPeer.ws, {
              type: "hangup",
              id: crypto.randomUUID(),
              payload: {
                callId: call.callId,
                reason: "peer-disconnected"
              }
            });
          }
        }
        this.state.removeUser(currentUser.userId);
      }
    };

    ws.on("close", cleanup);
    ws.on("error", cleanup);
  }

  /** Clears a still-ringing call after the ring timeout and tells both sides. */
  private startRingTimer(callId: string): void {
    const activeCall = this.state.getCall(callId);
    if (activeCall) {
      activeCall.ringTimer = setTimeout(() => {
        const currentCall = this.state.getCall(callId);
        if (currentCall && currentCall.state === "ringing") {
          const callerReqId = currentCall.callerRequestId;
          const callerId = currentCall.callerId;
          const targetCalleeId = currentCall.calleeId;

          this.state.removeCall(callId);

          const callerUser = this.state.getUser(callerId);
          if (callerUser) {
            this.send(callerUser.ws, {
              type: "call-rejected",
              id: callerReqId,
              payload: {
                callId,
                calleeId: targetCalleeId,
                reason: "timeout"
              }
            });
          }

          const calleeUser = this.state.getUser(targetCalleeId);
          if (calleeUser) {
            this.send(calleeUser.ws, {
              type: "hangup",
              id: crypto.randomUUID(),
              payload: {
                callId,
                reason: "timeout"
              }
            });
          }
        }
      }, this.ringTimeoutMs);
    }
  }

  /**
   * Sends the incoming-call push. If no device accepted it (push not
   * configured, all tokens dead, FCM down), fall back to telling the caller
   * the callee is offline, exactly like before push existed.
   */
  private async pushIncomingCall(callId: string, callerId: string, callerUsername: string, calleeId: string): Promise<void> {
    const call = this.state.getCall(callId);
    if (!call || !this.pushNotifier) return;
    const callerRequestId = call.callerRequestId;

    let sent = 0;
    try {
      sent = await this.pushNotifier.notifyIncomingCall(calleeId, {
        type: "incoming_call",
        callId,
        fromUserId: callerId,
        fromName: callerUsername,
        sentAt: new Date().toISOString()
      });
    } catch {
      console.error(`[Push] incoming-call push failed for call ${callId}`);
    }

    if (sent === 0) this.pushLimiter.releasePair(callerId, calleeId);

    // Still ringing, callee still not connected, and nobody got the push?
    const current = this.state.getCall(callId);
    if (sent === 0 && current === call && call.state === "ringing" && !this.state.getUser(calleeId)) {
      this.state.removeCall(callId);
      const caller = this.state.getUser(callerId);
      if (caller) {
        this.send(caller.ws, {
          type: "peer-offline",
          id: callerRequestId,
          payload: { callId, peerId: calleeId, reason: "callee-offline" }
        });
      }
    }
  }

  /** If a call is ringing for this user (they were offline when called), send incoming-call now. */
  private deliverPendingCall(user: AuthenticatedUser): void {
    const call = this.state.getCallForUser(user.userId);
    if (!call || call.state !== "ringing" || call.calleeId !== user.userId) return;

    const caller = this.state.getUser(call.callerId);
    if (!caller) return;

    user.callId = call.callId;
    this.send(user.ws, {
      type: "incoming-call",
      id: crypto.randomUUID(),
      payload: {
        callId: call.callId,
        callerId: caller.userId,
        callerUsername: caller.username
      }
    });
  }

  private startHeartbeat(): void {
    if (this.pingIntervalMs <= 0) return;
    this.heartbeatTimer = setInterval(() => {
      for (const client of this.wss.clients) {
        if (client.readyState !== WebSocket.OPEN) {
          continue;
        }

        // Still no pong for the previous ping: the peer is gone (e.g. a phone that
        // lost its network without closing the socket). Drop it now so callers
        // get the push path instead of ringing a dead socket.
        const missed = this.clientMissedPongs.get(client) ?? 0;
        if (missed >= 1) {
          client.terminate();
          continue;
        }

        this.clientMissedPongs.set(client, missed + 1);
        client.ping();
      }
    }, this.pingIntervalMs);
    this.heartbeatTimer.unref();
  }

  public async close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    return new Promise((resolve, reject) => {
      for (const client of this.wss.clients) {
        client.terminate();
      }
      this.state.clear();
      this.wss.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }
}
