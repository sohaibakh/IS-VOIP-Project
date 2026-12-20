# Push Notifications: Devices & Payload

> **Status:** server side and Android app side implemented (Android only; no web or iOS push). Payload format agreed by the team; schema `IncomingCallPushSchema` in `packages/shared/src/push.ts`.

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

The payload is validated on the phone with `IncomingCallPushSchema` (`packages/shared`), via `parseIncomingCallPush` in `packages/client-core`.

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

### What the Android app does (`mobile/src/push.ts`)

**Registration.** After every login or session restore, the app asks for notification permission, gets its FCM token (`expo-notifications`, `getDevicePushTokenAsync`) and calls `POST /api/devices`. It stores the returned `id` in secure storage and re-registers when FCM rotates the token. On logout it calls `DELETE /api/devices/:id` first (giving up after 3 s so logout is never blocked). If notification permission is denied, nothing is registered and calls still work while the app is open.

**Receiving the push.** A background task (`expo-task-manager`, defined via `mobile/index.ts` so it also runs when the app was killed) validates the data with `parseIncomingCallPush`, ignores anything invalid or older than 45 s (the default ring timeout), and shows the **incoming-call notification** (native, `mobile/modules/call-service`, `IncomingCallNotification.kt`):

- Android **CallStyle** notification with the caller's name and **Accept** / **Decline** buttons.
- Rings with the phone's **default ringtone, repeating** (`FLAG_INSISTENT`) until answered, declined, cancelled by the app, or 45 s pass (`setTimeoutAfter`).
- **Full-screen intent**: on a locked phone it opens the app over the lock screen (permission `USE_FULL_SCREEN_INTENT`); on an unlocked phone it is a heads-up notification.

What each action does:

| User action | App was killed | App running (background) |
|---|---|---|
| **Accept** | Ringing stops, app opens, restores the session and connects. Right after `auth-ok` the server re-sends `incoming-call` for the still-ringing call; the app answers it automatically (`call-accept`). | Same, the call is answered as soon as the app is in front |
| **Decline** | Ringing stops. A short headless JS task (`DeclineCallTaskService` → `declineCallInBackground` in `mobile/src/push.ts`) connects with the saved session, waits for the re-sent `incoming-call` and replies `call-reject` (`declined`), then disconnects (gives up after 10 s) | Ringing stops, the running app sends `call-reject` |
| **Tap the notification** | App opens on the in-app incoming-call screen; it keeps ringing until answered or declined there | Same |

All protocol messages are sent by `client-core` (validated by the shared schemas); the native code only shows the notification and passes the button press to JS.

**App in the background but still connected.** The server sends `incoming-call` over the WebSocket instead of a push. If that happens while the app is not in the foreground, the app shows the same ringing notification itself, and cancels it once the call stops ringing.

**Known limits.** If the caller hangs up while the callee's app is killed, the phone keeps ringing until the 45 s timeout (the server sends no "call cancelled" push). Android may delay pushes in Doze mode. In development builds, a cold start from the notification reopens the most recent Metro server (`expo-dev-client` `launchMode: most-recent`), so Metro must be running.

### Android setup (`google-services.json`)

The app needs the Firebase Android config file to get an FCM token:

1. Firebase console → the team's project → **Add app → Android**, package name `edu.securecall.app`.
2. Download `google-services.json` into `mobile/` (committed to the repo: it identifies the Firebase project but contains no secret key; the server's service-account key is a different file and is never committed).
3. `mobile/app.json` points to it (`android.googleServicesFile`) and enables the `expo-notifications` plugin. Rebuild the app after adding or changing it: `cd mobile && pnpm exec expo run:android`.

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
