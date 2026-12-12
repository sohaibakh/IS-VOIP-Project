# @securecall/client-core

The client logic shared by web and mobile: REST client, WebSocket signaling, and the call state machine. It contains no UI and touches no platform API directly. Everything platform-specific is passed in.

The package is compiled **without** DOM types, so using `window`, `document`, `localStorage`, `fetch`, `WebSocket` or `RTCPeerConnection` in `src/` is a compile error (`pnpm --filter @securecall/client-core typecheck`).

## Interface

| Function | Returns | You inject |
|---|---|---|
| `createApiClient(deps)` | REST client and session | `fetch`, `storage`, optional `baseUrl` |
| `createSignalingClient(deps)` | WebSocket client with reconnect | `url`, `WebSocket`, `generateId`, optional `getToken`, `decodeText` and reconnect settings |
| `createCallManager(deps)` | 1-to-1 call state machine | `signaling`, `iceServers`, `getUserMedia`, `createPeerConnection`, `generateId`, optional `remoteAudio` |
| `loadAsyncStorage(source)` | Promise of a `storage` for `createApiClient` | asynchronous storage (secure storage on phones) |

The exact types are in [`src/platform.ts`](src/platform.ts). They are small structural types, so browser objects and their React Native versions should both fit.

### API client

`register`, `login`, `getContacts`, `addContact`, `createInvite`, `getIceConfig`, `setSession`, `clearSession`, `getToken`, `getCurrentUser`, `isAuthenticated`. Failures throw `ApiError` (`statusCode`, `errorCode`, `message`). Responses are validated with the zod schemas in `@securecall/shared`.

### Signaling client

`connect()`, `close()`, `on(type, handler)` (returns an unsubscribe function), `onStateChange(listener)`, `getState()`, `request(message)` and the `send...` helpers. It authenticates with `getToken()` on every connect and reconnects with backoff until `close()` is called.

### Call manager

`startCall(userId, username)`, `acceptCall()`, `rejectCall()`, `hangup()`, `toggleMute()`, `setMuted()`, `getState()`, `getContext()`, `isMuted()`, `onStateChange(listener)`, `onStatusMessage(listener)`, `destroy()`.

States: `idle` → `calling` or `ringing` → `connecting` → `in-call` → `ended` → `idle` (after 1.5 s).

## Using it on React Native

The real wiring is in [`mobile/src/platform.ts`](../../mobile/src/platform.ts) and [`mobile/src/client.ts`](../../mobile/src/client.ts) (`expo-secure-store`, `expo-crypto`, `react-native-webrtc`).

```ts
const storage = await loadAsyncStorage(secureStorage); // { getItem, setItem, removeItem } returning promises
const api = createApiClient({ baseUrl: "http://192.168.1.20:3000", fetch: (url, init) => fetch(url, init), storage });

const signaling = createSignalingClient({
  url: "ws://192.168.1.20:3000/ws",
  WebSocket,
  generateId: uuidV4, // React Native has no crypto.randomUUID
  getToken: () => api.getToken()
});

const calls = createCallManager({
  signaling,
  iceServers, // from GET /api/ice-config, which needs a logged-in user
  getUserMedia: (constraints) => mediaDevices.getUserMedia(constraints), // react-native-webrtc
  createPeerConnection: (config) => new RTCPeerConnection(config), // react-native-webrtc
  generateId: uuidV4
  // remoteAudio: not needed, react-native-webrtc plays remote audio itself
});
```

Things to know:

- **Ids must be valid UUIDv4.** The server rejects call ids that aren't.
- **Create the call manager after login** if `iceServers` comes from `/api/ice-config`: the list is fixed when it is created.
- Keep secure storage keys free to use `securecall_auth_token` and `securecall_auth_user`.
- The web wiring is in [`web/src/platform.ts`](../../web/src/platform.ts) and [`web/src/main.ts`](../../web/src/main.ts).

## Commands

```bash
pnpm --filter @securecall/shared build             # once, before typecheck and tests
pnpm --filter @securecall/client-core typecheck
pnpm --filter @securecall/client-core test
pnpm --filter @securecall/client-core build        # only for consumers that use dist/; web imports src/ directly
```
