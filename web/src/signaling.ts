import {
  safeParseServerMessage,
  type ClientMessage,
  type ServerMessage,
  type IceCandidateInit
} from "@securecall/shared";

export type ConnectionState = "disconnected" | "connecting" | "connected" | "authenticating" | "authenticated";

export type ServerMessageMap = {
  "auth-ok": Extract<ServerMessage, { type: "auth-ok" }>;
  "auth-error": Extract<ServerMessage, { type: "auth-error" }>;
  "incoming-call": Extract<ServerMessage, { type: "incoming-call" }>;
  "call-accepted": Extract<ServerMessage, { type: "call-accepted" }>;
  "call-rejected": Extract<ServerMessage, { type: "call-rejected" }>;
  "offer": Extract<ServerMessage, { type: "offer" }>;
  "answer": Extract<ServerMessage, { type: "answer" }>;
  "ice-candidate": Extract<ServerMessage, { type: "ice-candidate" }>;
  "hangup": Extract<ServerMessage, { type: "hangup" }>;
  "peer-offline": Extract<ServerMessage, { type: "peer-offline" }>;
  "error": Extract<ServerMessage, { type: "error" }>;
  "*": ServerMessage;
};

export interface SignalingClientOptions {
  url?: string;
  getToken?: () => string | null;
  autoReconnect?: boolean;
  initialDelayMs?: number;
  maxDelayMs?: number;
  backoffFactor?: number;
  WebSocketClass?: typeof WebSocket;
}

type ConnectionStateListener = (state: ConnectionState) => void;

interface PendingRequest {
  resolve: (msg: ServerMessage) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class SignalingClient {
  private url: string;
  private getToken: () => string | null;
  private autoReconnect: boolean;
  private initialDelayMs: number;
  private maxDelayMs: number;
  private backoffFactor: number;
  private WebSocketClass: typeof WebSocket;

  private ws: WebSocket | null = null;
  private state: ConnectionState = "disconnected";
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private isManuallyClosed = false;

  private listeners = new Map<string, Set<(msg: any) => void>>();
  private stateListeners = new Set<ConnectionStateListener>();
  private pendingRequests = new Map<string, PendingRequest>();

  constructor(options: SignalingClientOptions = {}) {
    this.getToken = options.getToken ?? (() => null);
    this.autoReconnect = options.autoReconnect ?? true;
    this.initialDelayMs = options.initialDelayMs ?? 1000;
    this.maxDelayMs = options.maxDelayMs ?? 16000;
    this.backoffFactor = options.backoffFactor ?? 1.5;
    this.WebSocketClass = options.WebSocketClass ?? (typeof WebSocket !== "undefined" ? WebSocket : (null as any));

    if (options.url) {
      this.url = options.url;
    } else if (typeof window !== "undefined") {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      this.url = `${protocol}//${window.location.host}/ws`;
    } else {
      this.url = "ws://127.0.0.1:3000/ws";
    }
  }

  public getState(): ConnectionState {
    return this.state;
  }

  public onStateChange(listener: ConnectionStateListener): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  private setState(newState: ConnectionState): void {
    if (this.state !== newState) {
      this.state = newState;
      for (const listener of this.stateListeners) {
        try {
          listener(newState);
        } catch {
          // Ignore listener error
        }
      }
    }
  }

  public on<K extends keyof ServerMessageMap>(type: K, handler: (message: ServerMessageMap[K]) => void): () => void {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    const handlers = this.listeners.get(type)!;
    handlers.add(handler as (msg: any) => void);

    return () => {
      handlers.delete(handler as (msg: any) => void);
    };
  }

  public connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.isManuallyClosed = false;
    this.setState("connecting");

    try {
      this.ws = new this.WebSocketClass(this.url);
    } catch (err: unknown) {
      this.setState("disconnected");
      this.scheduleReconnect();
      return;
    }

    this.ws.onopen = () => {
      this.setState("connected");
      this.authenticateWithToken();
    };

    this.ws.onmessage = (event: MessageEvent) => {
      this.handleMessage(event.data);
    };

    this.ws.onclose = () => {
      this.cleanupSocket();
      this.setState("disconnected");
      if (!this.isManuallyClosed && this.autoReconnect) {
        this.scheduleReconnect();
      }
    };

    this.ws.onerror = () => {
      // onclose will follow shortly in standard WebSocket lifecycle
    };
  }

  private authenticateWithToken(): void {
    const token = this.getToken();
    if (!token) {
      // Can't authenticate without token, stay in connected state until token is provided
      return;
    }

    this.setState("authenticating");
    const authId = crypto.randomUUID();

    this.request({
      type: "auth",
      id: authId,
      payload: { token }
    }, 5000)
      .then((reply) => {
        if (reply.type === "auth-ok") {
          this.reconnectAttempts = 0;
          this.setState("authenticated");
        } else if (reply.type === "auth-error") {
          this.setState("disconnected");
          this.close();
        }
      })
      .catch(() => {
        if (this.state === "authenticating") {
          this.setState("connected");
        }
      });
  }

  private handleMessage(data: unknown): void {
    let rawJson: unknown;
    try {
      if (typeof data === "string") {
        rawJson = JSON.parse(data);
      } else if (data instanceof ArrayBuffer) {
        const text = new TextDecoder().decode(data);
        rawJson = JSON.parse(text);
      } else {
        return;
      }
    } catch {
      return;
    }

    const parsed = safeParseServerMessage(rawJson);
    if (!parsed.success) {
      return;
    }

    const message = parsed.data;

    // 1. Correlate direct request/reply by message ID
    if (message.id && this.pendingRequests.has(message.id)) {
      const pending = this.pendingRequests.get(message.id)!;
      clearTimeout(pending.timer);
      this.pendingRequests.delete(message.id);
      pending.resolve(message);
    }

    // 2. Dispatch to specific listeners by message type
    const specificHandlers = this.listeners.get(message.type);
    if (specificHandlers) {
      for (const handler of specificHandlers) {
        try {
          handler(message);
        } catch {
          // Prevent listener error from breaking handler loop
        }
      }
    }

    // 3. Dispatch to wildcard listeners
    const wildcardHandlers = this.listeners.get("*");
    if (wildcardHandlers) {
      for (const handler of wildcardHandlers) {
        try {
          handler(message);
        } catch {
          // Prevent listener error from breaking handler loop
        }
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.isManuallyClosed || this.reconnectTimer) return;

    const delay = Math.min(
      this.initialDelayMs * Math.pow(this.backoffFactor, this.reconnectAttempts),
      this.maxDelayMs
    );
    this.reconnectAttempts++;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private cleanupSocket(): void {
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws = null;
    }

    // Reject all pending requests
    for (const [id, pending] of this.pendingRequests.entries()) {
      clearTimeout(pending.timer);
      pending.reject(new Error("WebSocket disconnected"));
      this.pendingRequests.delete(id);
    }
  }

  public send(message: ClientMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error("Cannot send message: WebSocket is not connected");
    }
    this.ws.send(JSON.stringify(message));
  }

  public request<T extends ServerMessage = ServerMessage>(
    message: ClientMessage,
    timeoutMs = 10000
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(message.id);
        reject(new Error(`Signaling request timeout (${message.type}, id=${message.id})`));
      }, timeoutMs);

      this.pendingRequests.set(message.id, {
        resolve: resolve as (msg: ServerMessage) => void,
        reject,
        timer
      });

      try {
        this.send(message);
      } catch (err) {
        clearTimeout(timer);
        this.pendingRequests.delete(message.id);
        reject(err);
      }
    });
  }

  public close(): void {
    this.isManuallyClosed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
    }
    this.cleanupSocket();
    this.setState("disconnected");
  }

  // Protocol action helpers
  public sendCallRequest(callId: string, calleeId: string, reqId = crypto.randomUUID()): string {
    this.send({
      type: "call-request",
      id: reqId,
      payload: { callId, calleeId }
    });
    return reqId;
  }

  public sendCallAccept(callId: string, reqId = crypto.randomUUID()): void {
    this.send({
      type: "call-accept",
      id: reqId,
      payload: { callId }
    });
  }

  public sendCallReject(callId: string, reason = "declined", reqId = crypto.randomUUID()): void {
    this.send({
      type: "call-reject",
      id: reqId,
      payload: { callId, reason }
    });
  }

  public sendOffer(callId: string, sdp: string, reqId = crypto.randomUUID()): void {
    this.send({
      type: "offer",
      id: reqId,
      payload: { callId, sdp }
    });
  }

  public sendAnswer(callId: string, sdp: string, reqId = crypto.randomUUID()): void {
    this.send({
      type: "answer",
      id: reqId,
      payload: { callId, sdp }
    });
  }

  public sendIceCandidate(callId: string, candidate: IceCandidateInit, reqId = crypto.randomUUID()): void {
    this.send({
      type: "ice-candidate",
      id: reqId,
      payload: { callId, candidate }
    });
  }

  public sendHangup(callId: string, reason = "user-ended", reqId = crypto.randomUUID()): void {
    this.send({
      type: "hangup",
      id: reqId,
      payload: { callId, reason }
    });
  }
}
