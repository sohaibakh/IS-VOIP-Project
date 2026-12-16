# Push Notifications: Devices & Payload

> **Status:** draft. This is the server side only; the phone side is not decided yet (see `CLAUDE.md`). The payload format is **to be confirmed with Person 4 (mobile notifications)**.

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

## 3. Incoming-call push

> **To be confirmed with Person 4 (mobile notifications)** before the Android app relies on it.

When a `call-request` targets a user who is **not connected** to signaling but has at least one registered device, the server sends an FCM **data-only, high-priority** message to each of their devices:

```json
{
  "message": {
    "token": "<device token>",
    "data": {
      "type": "incoming_call",
      "callId": "d3b07384-d113-494a-b5e8-07e008a0d018",
      "fromUserId": "11111111-1111-4111-8111-111111111111",
      "fromName": "alice",
      "sentAt": "2026-11-19T12:00:00.000Z"
    },
    "android": { "priority": "HIGH", "ttl": "45s" }
  }
}
```

| Field | Meaning |
|---|---|
| `type` | Always `"incoming_call"` for now |
| `callId` | Same `callId` the caller used in `call-request` |
| `fromUserId` | Caller's user UUID |
| `fromName` | Caller's username (for the notification text) |
| `sentAt` | ISO 8601 time the server sent the push. Ignore pushes older than the ring timeout. |

- **Data-only** (no `notification` block): the app decides how to show the call (e.g. a full-screen incoming-call UI). FCM data values are always strings.
- `ttl` equals the ring timeout (`RING_TIMEOUT_MS`), so FCM drops the push if the phone can't be reached before the call stops ringing.
- iOS is not supported yet (it would need APNs-specific fields).

### What the mobile app does on receiving it

1. Show the incoming-call UI.
2. Connect to `/ws` and send `auth` as usual.
3. Right after `auth-ok`, the server sends the normal **`incoming-call`** message for the still-ringing call. From here the flow is identical to an online callee (`call-accept` / `call-reject`).
4. If the call already ended (caller hung up, or the ring timeout passed), no `incoming-call` arrives. The app should then dismiss its UI.

## 4. What the caller sees

| Situation | Caller receives |
|---|---|
| Callee offline, **no** registered devices | `peer-offline` immediately (unchanged) |
| Callee offline, push accepted by ≥1 device | nothing yet: the call stays **ringing**, then the normal `call-accepted` / `call-rejected` (`declined`), or `call-rejected` with `reason: "timeout"` after `RING_TIMEOUT_MS` |
| Callee offline, push failed for every device (FCM not configured, all tokens dead, FCM unreachable, sender error) | `peer-offline` as soon as the sends have failed, without waiting for the ring timeout (echoing the `call-request` id), same as before push existed |
| Someone else calls the same offline callee while it is ringing | `call-rejected` with `reason: "busy"` |
| Caller is over a push limit (see below) | `error` with `code: "RATE_LIMITED"` (echoing the `call-request` id). No call is created and no push is sent. |

**Limits.** Only calls that would trigger a push count; calls to online users, or to users without devices, are not limited. Each caller gets at most `PUSH_MAX_PER_CALLER_PER_MINUTE` (default 5) such calls in any 60 seconds, and one per callee every `PUSH_PAIR_COOLDOWN_MS` (default 30 s). If no device accepted the push, the per-callee wait is lifted but the call still counts towards the per-minute limit. Counters are per user and in memory, so a server restart clears them. There is no contacts-only restriction: any registered user can call any other.

The caller's UI needs no changes: it already shows "Calling…" until one of these messages arrives.

## 5. Server configuration

| Env var | Meaning |
|---|---|
| `FCM_SERVICE_ACCOUNT_PATH` | Path to the Firebase service-account JSON (Firebase console → Project settings → Service accounts → Generate new private key). **Unset = push disabled**: the server logs instead of sending, and callers get `peer-offline` as before. |
| `PUSH_MAX_PER_CALLER_PER_MINUTE` | Push-triggering calls allowed per caller per 60 seconds (default 5) |
| `PUSH_PAIR_COOLDOWN_MS` | Minimum time between pushes from one caller to the same callee (default 30000) |
| `FCM_REQUEST_TIMEOUT_MS` | Give up on a request to Google (OAuth token or FCM send) after this long (default 10000). A timed-out send counts as a failed push, so the caller gets `peer-offline` |

- **Never commit the service-account file.** `.gitignore` excludes `*firebase-adminsdk*.json`, `*service-account*.json` and `secrets/`. Keep it outside the repo if possible.
- The server talks to FCM HTTP v1 directly: it signs a JWT with the service account key (`jsonwebtoken`, already a dependency), exchanges it for an OAuth access token at `oauth2.googleapis.com`, and POSTs to `fcm.googleapis.com/v1/projects/<project_id>/messages:send`. No Firebase SDK and no new dependency.
- A token is deleted from `devices` only when FCM says that token is dead: error code `UNREGISTERED`, or `INVALID_ARGUMENT` with a violation on the `message.token` field. Any other error keeps it, including a 404 without that code (for example a wrong project id).
- Code: `server/src/push/` (`PushSender` interface, `FcmPushSender`, `LogPushSender`, `PushNotifier`). Tests inject a fake sender via `buildApp({ pushSender })`.
