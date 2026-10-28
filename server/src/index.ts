// server entry point placeholder (Phase 1 Step 1 skeleton - no server started yet)
import {
  SHARED_VERSION,
  parseClientMessage,
  parseServerMessage,
  type ClientMessage,
  type ServerMessage
} from "@securecall/shared";

export const SERVER_VERSION = "0.1.0";
export const COMPATIBLE_SHARED = SHARED_VERSION;
export { parseClientMessage, parseServerMessage };
export type { ClientMessage, ServerMessage };
