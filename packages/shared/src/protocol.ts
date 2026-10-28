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

// ==========================================
// SERVER TO CLIENT PAYLOADS & MESSAGES
// ==========================================

export const AuthOkPayloadSchema = z.object({
  userId: z.string().uuid(),
  username: z.string().min(1)
});
export type AuthOkPayload = z.infer<typeof AuthOkPayloadSchema>;

export const AuthOkMessageSchema = z.object({
  type: z.literal("auth-ok"),
  id: z.string().min(1),
  payload: AuthOkPayloadSchema
});
export type AuthOkMessage = z.infer<typeof AuthOkMessageSchema>;

export const AuthErrorPayloadSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1)
});
export type AuthErrorPayload = z.infer<typeof AuthErrorPayloadSchema>;

export const AuthErrorMessageSchema = z.object({
  type: z.literal("auth-error"),
  id: z.string().min(1),
  payload: AuthErrorPayloadSchema
});
export type AuthErrorMessage = z.infer<typeof AuthErrorMessageSchema>;

export const IncomingCallPayloadSchema = z.object({
  callId: z.string().uuid(),
  callerId: z.string().uuid(),
  callerUsername: z.string().min(1)
});
export type IncomingCallPayload = z.infer<typeof IncomingCallPayloadSchema>;

export const IncomingCallMessageSchema = z.object({
  type: z.literal("incoming-call"),
  id: z.string().min(1),
  payload: IncomingCallPayloadSchema
});
export type IncomingCallMessage = z.infer<typeof IncomingCallMessageSchema>;

export const CallAcceptedPayloadSchema = z.object({
  callId: z.string().uuid(),
  calleeId: z.string().uuid()
});
export type CallAcceptedPayload = z.infer<typeof CallAcceptedPayloadSchema>;

export const CallAcceptedMessageSchema = z.object({
  type: z.literal("call-accepted"),
  id: z.string().min(1),
  payload: CallAcceptedPayloadSchema
});
export type CallAcceptedMessage = z.infer<typeof CallAcceptedMessageSchema>;

export const CallRejectedPayloadSchema = z.object({
  callId: z.string().uuid(),
  calleeId: z.string().uuid(),
  reason: z.string().min(1)
});
export type CallRejectedPayload = z.infer<typeof CallRejectedPayloadSchema>;

export const CallRejectedMessageSchema = z.object({
  type: z.literal("call-rejected"),
  id: z.string().min(1),
  payload: CallRejectedPayloadSchema
});
export type CallRejectedMessage = z.infer<typeof CallRejectedMessageSchema>;

export const ServerOfferPayloadSchema = z.object({
  callId: z.string().uuid(),
  callerId: z.string().uuid(),
  sdp: z.string().min(1)
});
export type ServerOfferPayload = z.infer<typeof ServerOfferPayloadSchema>;

export const ServerOfferMessageSchema = z.object({
  type: z.literal("offer"),
  id: z.string().min(1),
  payload: ServerOfferPayloadSchema
});
export type ServerOfferMessage = z.infer<typeof ServerOfferMessageSchema>;

export const ServerAnswerPayloadSchema = z.object({
  callId: z.string().uuid(),
  calleeId: z.string().uuid(),
  sdp: z.string().min(1)
});
export type ServerAnswerPayload = z.infer<typeof ServerAnswerPayloadSchema>;

export const ServerAnswerMessageSchema = z.object({
  type: z.literal("answer"),
  id: z.string().min(1),
  payload: ServerAnswerPayloadSchema
});
export type ServerAnswerMessage = z.infer<typeof ServerAnswerMessageSchema>;

export const ServerIceCandidatePayloadSchema = z.object({
  callId: z.string().uuid(),
  fromUserId: z.string().uuid(),
  candidate: IceCandidateInitSchema
});
export type ServerIceCandidatePayload = z.infer<typeof ServerIceCandidatePayloadSchema>;

export const ServerIceCandidateMessageSchema = z.object({
  type: z.literal("ice-candidate"),
  id: z.string().min(1),
  payload: ServerIceCandidatePayloadSchema
});
export type ServerIceCandidateMessage = z.infer<typeof ServerIceCandidateMessageSchema>;

export const ServerHangupPayloadSchema = z.object({
  callId: z.string().uuid(),
  reason: z.string().min(1)
});
export type ServerHangupPayload = z.infer<typeof ServerHangupPayloadSchema>;

export const ServerHangupMessageSchema = z.object({
  type: z.literal("hangup"),
  id: z.string().min(1),
  payload: ServerHangupPayloadSchema
});
export type ServerHangupMessage = z.infer<typeof ServerHangupMessageSchema>;

export const PeerOfflinePayloadSchema = z.object({
  callId: z.string().uuid(),
  peerId: z.string().uuid(),
  reason: z.string().min(1).default("callee-offline")
});
export type PeerOfflinePayload = z.infer<typeof PeerOfflinePayloadSchema>;
export type PeerOfflineInput = z.input<typeof PeerOfflinePayloadSchema>;

export const PeerOfflineMessageSchema = z.object({
  type: z.literal("peer-offline"),
  id: z.string().min(1),
  payload: PeerOfflinePayloadSchema
});
export type PeerOfflineMessage = z.infer<typeof PeerOfflineMessageSchema>;

export const ErrorPayloadSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  callId: z.string().uuid().nullable().optional()
});
export type ErrorPayload = z.infer<typeof ErrorPayloadSchema>;

export const ErrorMessageSchema = z.object({
  type: z.literal("error"),
  id: z.string().min(1),
  payload: ErrorPayloadSchema
});
export type ErrorMessage = z.infer<typeof ErrorMessageSchema>;

/**
 * Union of all valid server-to-client messages
 */
export const ServerMessageSchema = z.discriminatedUnion("type", [
  AuthOkMessageSchema,
  AuthErrorMessageSchema,
  IncomingCallMessageSchema,
  CallAcceptedMessageSchema,
  CallRejectedMessageSchema,
  ServerOfferMessageSchema,
  ServerAnswerMessageSchema,
  ServerIceCandidateMessageSchema,
  ServerHangupMessageSchema,
  PeerOfflineMessageSchema,
  ErrorMessageSchema
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;
export type ServerMessageType = ServerMessage["type"];

/**
 * Union of all valid signaling messages (client or server)
 */
export const SignalingMessageSchema = z.union([ClientMessageSchema, ServerMessageSchema]);
export type SignalingMessage = z.infer<typeof SignalingMessageSchema>;

// ==========================================
// VALIDATION HELPERS
// ==========================================

export function parseClientMessage(raw: unknown): ClientMessage {
  return ClientMessageSchema.parse(raw);
}

export function safeParseClientMessage(raw: unknown) {
  return ClientMessageSchema.safeParse(raw);
}

export function parseServerMessage(raw: unknown): ServerMessage {
  return ServerMessageSchema.parse(raw);
}

export function safeParseServerMessage(raw: unknown) {
  return ServerMessageSchema.safeParse(raw);
}
