import { z } from "zod";

// ==========================================
// SUB-SCHEMAS
// ==========================================

/**
 * WebRTC RTCIceCandidateInit compatible schema
 */
export const IceCandidateInitSchema = z.object({
  candidate: z.string(),
  sdpMid: z.string().nullable().optional(),
  sdpMLineIndex: z.number().int().nonnegative().nullable().optional(),
  usernameFragment: z.string().nullable().optional()
});
export type IceCandidateInit = z.infer<typeof IceCandidateInitSchema>;

// ==========================================
// CLIENT TO SERVER PAYLOADS & MESSAGES
// ==========================================

export const AuthPayloadSchema = z.object({
  token: z.string().min(1)
});
export type AuthPayload = z.infer<typeof AuthPayloadSchema>;

export const AuthMessageSchema = z.object({
  type: z.literal("auth"),
  id: z.string().min(1),
  payload: AuthPayloadSchema
});
export type AuthMessage = z.infer<typeof AuthMessageSchema>;

export const CallRequestPayloadSchema = z.object({
  callId: z.string().uuid(),
  calleeId: z.string().uuid()
});
export type CallRequestPayload = z.infer<typeof CallRequestPayloadSchema>;

export const CallRequestMessageSchema = z.object({
  type: z.literal("call-request"),
  id: z.string().min(1),
  payload: CallRequestPayloadSchema
});
export type CallRequestMessage = z.infer<typeof CallRequestMessageSchema>;

export const CallAcceptPayloadSchema = z.object({
  callId: z.string().uuid()
});
export type CallAcceptPayload = z.infer<typeof CallAcceptPayloadSchema>;

export const CallAcceptMessageSchema = z.object({
  type: z.literal("call-accept"),
  id: z.string().min(1),
  payload: CallAcceptPayloadSchema
});
export type CallAcceptMessage = z.infer<typeof CallAcceptMessageSchema>;

export const CallRejectPayloadSchema = z.object({
  callId: z.string().uuid(),
  reason: z.string().min(1).default("declined")
});
export type CallRejectPayload = z.infer<typeof CallRejectPayloadSchema>;
export type CallRejectInput = z.input<typeof CallRejectPayloadSchema>;

export const CallRejectMessageSchema = z.object({
  type: z.literal("call-reject"),
  id: z.string().min(1),
  payload: CallRejectPayloadSchema
});
export type CallRejectMessage = z.infer<typeof CallRejectMessageSchema>;

export const OfferPayloadSchema = z.object({
  callId: z.string().uuid(),
  sdp: z.string().min(1)
});
export type OfferPayload = z.infer<typeof OfferPayloadSchema>;

export const OfferMessageSchema = z.object({
  type: z.literal("offer"),
  id: z.string().min(1),
  payload: OfferPayloadSchema
});
export type OfferMessage = z.infer<typeof OfferMessageSchema>;
export const ClientOfferMessageSchema = OfferMessageSchema;
export type ClientOfferMessage = OfferMessage;

export const AnswerPayloadSchema = z.object({
  callId: z.string().uuid(),
  sdp: z.string().min(1)
});
export type AnswerPayload = z.infer<typeof AnswerPayloadSchema>;

export const AnswerMessageSchema = z.object({
  type: z.literal("answer"),
  id: z.string().min(1),
  payload: AnswerPayloadSchema
});
export type AnswerMessage = z.infer<typeof AnswerMessageSchema>;
export const ClientAnswerMessageSchema = AnswerMessageSchema;
export type ClientAnswerMessage = AnswerMessage;

export const IceCandidatePayloadSchema = z.object({
  callId: z.string().uuid(),
  candidate: IceCandidateInitSchema
});
export type IceCandidatePayload = z.infer<typeof IceCandidatePayloadSchema>;

export const IceCandidateMessageSchema = z.object({
  type: z.literal("ice-candidate"),
  id: z.string().min(1),
  payload: IceCandidatePayloadSchema
});
export type IceCandidateMessage = z.infer<typeof IceCandidateMessageSchema>;
export const ClientIceCandidateMessageSchema = IceCandidateMessageSchema;
export type ClientIceCandidateMessage = IceCandidateMessage;

export const HangupPayloadSchema = z.object({
  callId: z.string().uuid(),
  reason: z.string().min(1).default("user-ended")
});
export type HangupPayload = z.infer<typeof HangupPayloadSchema>;
export type HangupInput = z.input<typeof HangupPayloadSchema>;

export const HangupMessageSchema = z.object({
  type: z.literal("hangup"),
  id: z.string().min(1),
  payload: HangupPayloadSchema
});
export type HangupMessage = z.infer<typeof HangupMessageSchema>;
export const ClientHangupMessageSchema = HangupMessageSchema;
export type ClientHangupMessage = HangupMessage;

/**
 * Union of all valid client-to-server messages
 */
export const ClientMessageSchema = z.discriminatedUnion("type", [
  AuthMessageSchema,
  CallRequestMessageSchema,
  CallAcceptMessageSchema,
  CallRejectMessageSchema,
  OfferMessageSchema,
  AnswerMessageSchema,
  IceCandidateMessageSchema,
  HangupMessageSchema
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;
export type ClientMessageType = ClientMessage["type"];
