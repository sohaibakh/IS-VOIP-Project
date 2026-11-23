# Push Notifications: Devices & Payload

> **Status:** draft. Push was listed as "not decided yet" in `CLAUDE.md`, and this is the server side only. The payload format is **to be confirmed with Person 4 (mobile notifications)**.

## 1. Registering a device

A client that can receive push notifications (Android app, later iOS/web) registers its Firebase Cloud Messaging (FCM) token after login, and again whenever FCM issues a new token. All endpoints need `Authorization: Bearer <jwt>`. Schemas are in `packages/shared/src/rest.ts`.

### `POST /api/devices`

Request (`RegisterDeviceRequestSchema`):
```json
{ "platform": "android", "token": "<FCM registration token>" }
```
- `platform`: `"android"`, `"ios"` or `"web"`
- `token`: 1–4096 characters, trimmed

Response `201` (`RegisterDeviceResponseSchema`):
```json
{ "id": "6f1c0c55-0f2e-4d8a-9a43-1d2b8f1f3b7e" }
```

- Tokens are unique. Registering a token that is already stored (e.g. someone else logged in on the same phone before) **moves it to the current user** and keeps the same `id`. A phone therefore never gets calls for an account that's no longer logged in on it.
- Rate-limited with the same limits as `/api/auth/*` (`RATE_LIMIT_MAX_AUTH` per `RATE_LIMIT_WINDOW_AUTH`).
- `400` on validation errors.

### `DELETE /api/devices/:id`

Call this on logout. Responses:
- `204`: deleted
- `404`: the device doesn't exist **or belongs to another user**. Both cases return the same response so device ids can't be probed.
- `400`: `id` is not a UUID

## 2. What the server stores

Table `devices` (migration `002_devices`): `id`, `user_id` (FK → users, cascade delete), `platform`, `token` (unique), `created_at`. See `docs/threat-model.md` §3.2 for what this means for privacy.
