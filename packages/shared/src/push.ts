import { z } from "zod";

/**
 * FCM data payload sent to a callee's phone when they are called while offline (docs/push.md §3).
 * FCM data values are always strings, so every field is a string.
 */
export const IncomingCallPushSchema = z.object({
  type: z.literal("incoming_call"),
  callId: z.string().uuid(),
  fromUserId: z.string().uuid(),
  fromName: z.string().min(1),
  // ISO 8601 time the server sent the push; clients ignore pushes older than the ring timeout
  sentAt: z.string().datetime()
});
export type IncomingCallPush = z.infer<typeof IncomingCallPushSchema>;
