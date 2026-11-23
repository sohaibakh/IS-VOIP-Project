# SecureCall REST API (additions)

> The WebSocket signaling protocol lives in [`protocol.md`](./protocol.md).
> This file documents REST endpoints added after Phase 1. All request and response bodies are validated with the zod schemas in `@securecall/shared` (`packages/shared/src/rest.ts`).

All endpoints below require `Authorization: Bearer <jwt>` (the token from `/api/auth/login` or `/api/auth/register`). A missing or invalid token returns:

```json
{ "error": "Unauthorized", "message": "Authentication token is missing or invalid" }
```
with status `401`.

---

## `GET /api/ice-config`

Returns the STUN/TURN servers the client should use for WebRTC. Pass `iceServers` directly to `new RTCPeerConnection({ iceServers })`.

**Schema:** `IceConfigResponseSchema`

**200 response:**
```json
{
  "iceServers": [
    { "urls": ["stun:192.168.1.20:3478"] },
    {
      "urls": ["turn:192.168.1.20:3478?transport=udp", "turn:192.168.1.20:3478?transport=tcp"],
      "username": "securecall_user",
      "credential": "********"
    }
  ]
}
```

- The TURN entry is left out entirely when TURN is not configured on the server.
- `iceServers` can be `[]` if neither STUN nor TURN is configured. Calls still work on the same LAN using host candidates.
- How the server is configured and why the credentials are static: see [`infra/README.md`](../infra/README.md).
