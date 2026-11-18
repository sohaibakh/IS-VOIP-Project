import type { WebSocket } from "ws";

export type UserCallState = "idle" | "ringing" | "in-call";

export interface AuthenticatedUser {
  userId: string;
  username: string;
  ws: WebSocket;
  callId: string | null;
}

export interface ActiveCall {
  callId: string;
  callerId: string;
  calleeId: string;
  callerRequestId: string;
  state: "ringing" | "in-call";
  createdAt: number;
  ringTimer?: NodeJS.Timeout;
}
