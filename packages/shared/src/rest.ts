import { z } from "zod";

// ==========================================
// REST REQUEST & RESPONSE SCHEMAS
// ==========================================

export const RegisterRequestSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters")
    .max(32, "Username cannot exceed 32 characters")
    .regex(/^[a-zA-Z0-9_-]+$/, "Username can only contain letters, numbers, underscores, and hyphens"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  inviteCode: z.string().trim().min(1, "Invite code is required")
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  username: z.string().trim().min(1, "Username is required"),
  password: z.string().min(1, "Password is required")
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthUserSchema = z.object({
  userId: z.string().uuid(),
  username: z.string().min(1)
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const AuthResponseSchema = z.object({
  token: z.string().min(1),
  user: AuthUserSchema
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

export const ContactSchema = z.object({
  userId: z.string().uuid(),
  username: z.string().min(1)
});
export type Contact = z.infer<typeof ContactSchema>;

export const ContactsListResponseSchema = z.object({
  contacts: z.array(ContactSchema)
});
export type ContactsListResponse = z.infer<typeof ContactsListResponseSchema>;

export const AddContactRequestSchema = z.object({
  username: z.string().trim().min(1, "Username is required")
});
export type AddContactRequest = z.infer<typeof AddContactRequestSchema>;

export const AddContactResponseSchema = ContactSchema;
export type AddContactResponse = Contact;

export const CreateInviteResponseSchema = z.object({
  code: z.string().min(1)
});
export type CreateInviteResponse = z.infer<typeof CreateInviteResponseSchema>;

export const ApiErrorResponseSchema = z.object({
  error: z.string(),
  message: z.string(),
  statusCode: z.number().int().optional()
});
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;

// ==========================================
// ICE SERVER CONFIG (GET /api/ice-config)
// ==========================================

/**
 * One STUN or TURN server, in the same shape as WebRTC's RTCIceServer,
 * so clients can pass it straight to `new RTCPeerConnection({ iceServers })`.
 */
export const IceServerSchema = z.object({
  urls: z.array(z.string().regex(/^(stun|stuns|turn|turns):/, "Must be a stun:, stuns:, turn: or turns: URL")).min(1),
  username: z.string().min(1).optional(),
  credential: z.string().min(1).optional()
});
export type IceServer = z.infer<typeof IceServerSchema>;

export const IceConfigResponseSchema = z.object({
  iceServers: z.array(IceServerSchema)
});
export type IceConfigResponse = z.infer<typeof IceConfigResponseSchema>;

// ==========================================
// DEVICES (push notification tokens)
// POST /api/devices, DELETE /api/devices/:id
// ==========================================

export const DevicePlatformSchema = z.enum(["android", "ios", "web"]);
export type DevicePlatform = z.infer<typeof DevicePlatformSchema>;

export const RegisterDeviceRequestSchema = z.object({
  platform: DevicePlatformSchema,
  // FCM registration token (opaque string issued by Firebase on the device)
  token: z.string().trim().min(1, "Device token is required").max(4096, "Device token is too long")
});
export type RegisterDeviceRequest = z.infer<typeof RegisterDeviceRequestSchema>;

export const RegisterDeviceResponseSchema = z.object({
  id: z.string().uuid()
});
export type RegisterDeviceResponse = z.infer<typeof RegisterDeviceResponseSchema>;

export const DeviceIdParamsSchema = z.object({
  id: z.string().uuid("Device id must be a UUID")
});
export type DeviceIdParams = z.infer<typeof DeviceIdParamsSchema>;
