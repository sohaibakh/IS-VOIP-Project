import { IncomingCallPushSchema, type IncomingCallPush } from "@securecall/shared";

/** Server default RING_TIMEOUT_MS. A push older than this is for a call that already stopped ringing. */
export const PUSH_MAX_AGE_MS = 45_000;

/**
 * Validates an FCM data payload (docs/push.md §3) with the shared schema.
 * Android delivers the data either as plain keys or as a JSON string in `dataString`.
 * Returns null for anything that is not a fresh incoming_call push.
 */
export function parseIncomingCallPush(
  raw: Record<string, unknown> | null | undefined,
  now: number = Date.now()
): IncomingCallPush | null {
  if (!raw) return null;

  let candidate: unknown = raw;
  if (raw.type === undefined && typeof raw.dataString === "string") {
    try {
      candidate = JSON.parse(raw.dataString);
    } catch {
      return null;
    }
  }

  const parsed = IncomingCallPushSchema.safeParse(candidate);
  if (!parsed.success) return null;
  if (now - Date.parse(parsed.data.sentAt) > PUSH_MAX_AGE_MS) return null;
  return parsed.data;
}
