# SecureCall

A private, end-to-end encrypted voice calling app for web and Android (built together). University semester project, team of 4. Closed, invite-only. Private, not anonymous or untraceable.

## Current phase: Phase 1 (build only this)

Build only what is listed here. Anything under "Not decided yet" must NOT be started, scaffolded, or guessed.

Phase 1 scope:

1. `docs/protocol.md`: the signaling protocol (source of truth for all message formats)
2. `packages/shared`: zod schemas and TypeScript types for every protocol message
3. `server/`: WebSocket signaling server + auth (JWT, invite codes) + SQLite
4. `web/`: Vite + TypeScript client with 1-to-1 voice calls working between two browsers on one local network
5. Local run setup (README with exact commands; coturn config for local use)
6. Push notifications, **server side only**: device registration and FCM incoming-call pushes to offline callees (`docs/push.md`)

## Decided stack

| Component | Choice |
|---|---|
| Language | TypeScript everywhere |
| Calls | WebRTC (DTLS-SRTP, Opus audio). No custom crypto, ever |
| NAT traversal | coturn (TURN/STUN), run locally for now |
| Server | Node.js 20+, Fastify (REST), `ws` (WebSockets) |
| Validation | `zod`, schemas live in `packages/shared` |
| Database | SQLite via `better-sqlite3` |
| Auth | JWT + invite codes, `argon2` for password hashing |
| Web client | Vite + TypeScript (no UI framework unless needed) |
| Testing | Vitest |

## Not decided yet (do NOT build)

- Mobile app (framework and monorepo tooling still being decided by the team)
- Text chat, group calls, iOS
- Any hosting or VPS deployment (none for now; everything runs locally)
- Incoming-call screens and everything else on the phone side of push (the server side is in scope, see Phase 1 scope)

If a task seems to need one of these, stop and ask.

## Repository layout (Phase 1)

```
securecall/
├── CLAUDE.md
├── README.md
├── docs/
│   ├── protocol.md        # signaling messages (source of truth)
│   └── threat-model.md    # what is and is not protected
├── packages/shared/       # zod schemas + types
├── server/                # signaling, auth, API
├── web/                   # Vite client
└── infra/                 # local coturn config
```

Do not create `mobile/`. Keep `packages/shared` importable from both `server` and `web` without assuming a specific monorepo tool beyond npm/pnpm workspaces.

## Rules

- **Protocol first.** Write and agree `docs/protocol.md` before server or web code. Every message in code must match it and be validated with the zod schema.
- **No custom cryptography.** Use WebRTC's built-in encryption and `argon2` for passwords. Nothing else.
- **No new dependencies** without asking. Prefer the standard library and the stack above.
- **Validate everything** that crosses a boundary (WebSocket messages, REST bodies, env vars).
- **Never commit secrets.** Use `.env.example`; keep `.env`, JWT keys, and TURN secrets out of git.
- **Small steps.** One feature per branch and commit, tests included. Do not refactor unrelated code.
- **Be honest in docs.** `threat-model.md` must state that the server can see who calls whom and when, and that traffic is private, not anonymous.
- **Keep it lean.** No features beyond the Phase 1 scope.

## Git workflow (applies to everyone, humans and AI agents)

- **Never push to `main`.** All changes go through a pull request into `main`.
- **One task per branch**, created from the latest `origin/main`, named `feat/<area>-<what>` (e.g. `feat/server-ice-config`, `feat/web-call-ui`). Use `fix/<area>-<what>` for bug fixes.
- **A PR needs at least one approving review** from another member before merging. See `.github/CODEOWNERS` for who owns which folder.
- **`pnpm -r test` and `pnpm -r typecheck` must pass** before opening a PR (CI runs both on every PR). On a clean checkout, build the shared package first: `pnpm --filter @securecall/shared build`.
- **Changes to `packages/shared` or `docs/protocol.md` need approval from all four members**, because every client depends on them. Say so at the top of the PR description.
- Do not merge your own PR.

## Protocol outline (to be finalized in docs/protocol.md)

Client to server: `auth`, `call-request`, `call-accept`, `call-reject`, `offer`, `answer`, `ice-candidate`, `hangup`.
Server to client: `auth-ok`, `auth-error`, `incoming-call`, `call-accepted`, `call-rejected`, `offer`, `answer`, `ice-candidate`, `hangup`, `peer-offline`, `error`.

Every message has: `type`, `id` (for correlation), and a typed payload. Define exact fields in zod first.

## Commands (fill in as they are created)

- Install: `pnpm install`
- Build shared package (needed once after install, and after changing it): `pnpm --filter @securecall/shared build`
- Run server: `pnpm --filter server dev`
- Run web: `pnpm --filter web dev`
- Test: `pnpm -r test`
- Lint/typecheck: `pnpm -r lint && pnpm -r typecheck`

## Definition of done for Phase 1

- Two users can register with invite codes, log in, see each other as contacts, and place an encrypted 1-to-1 voice call between two browsers on the same network.
- All protocol messages are validated by shared zod schemas.
- Server has tests for auth and signaling.
- README explains how to run everything locally from a clean checkout.
# SecureCall

A private, end-to-end encrypted voice calling app for web and Android (built together). University semester project, team of 4. Closed, invite-only. Private, not anonymous or untraceable.

## Current phase: Phase 2 (build only this)

Build only what is listed here. Anything under "Not decided yet" must NOT be started, scaffolded, or guessed.

Phase 1 (done): `docs/protocol.md`, `packages/shared`, `server/`, `web/`, local run setup.

Phase 2 scope:

1. `packages/client-core`: client logic shared by web and mobile (no platform APIs)
2. `mobile/`: Android app (Expo development build + react-native-webrtc) with 1-to-1 calls phone↔web and phone↔phone on one local network, using client-core
3. Android foreground service while a call is active

## Decided stack

| Component | Choice |
|---|---|
| Language | TypeScript everywhere |
| Calls | WebRTC (DTLS-SRTP, Opus audio). No custom crypto, ever |
| NAT traversal | coturn (TURN/STUN), run locally for now |
| Server | Node.js 20+, Fastify (REST), `ws` (WebSockets) |
| Validation | `zod`, schemas live in `packages/shared` |
| Database | SQLite via `better-sqlite3` |
| Auth | JWT + invite codes, `argon2` for password hashing |
| Web client | Vite + TypeScript (no UI framework unless needed) |
| Mobile client | Expo (SDK 58) development build, React Native, `react-native-webrtc`, `expo-secure-store`, `expo-crypto`. Not Expo Go (WebRTC needs native code) |
| Testing | Vitest |

## Not decided yet (do NOT build)

- Text chat, group calls, iOS
- Any hosting or VPS deployment (none for now; everything runs locally)
- Push notifications and incoming-call screens

If a task seems to need one of these, stop and ask.

## Repository layout (Phase 1)

```
securecall/
├── CLAUDE.md
├── README.md
├── docs/
│   ├── protocol.md        # signaling messages (source of truth)
│   └── threat-model.md    # what is and is not protected
├── packages/shared/       # zod schemas + types
├── packages/client-core/  # client logic shared by web and mobile; must not use browser APIs directly
├── server/                # signaling, auth, API
├── web/                   # Vite client
├── mobile/                # Expo Android client (modules/call-service = local native module)
└── infra/                 # local coturn config
```

Keep `packages/shared` and `packages/client-core` importable from `server`, `web` and `mobile` without assuming a specific monorepo tool beyond npm/pnpm workspaces.

## Mobile + pnpm monorepo notes (read before debugging Metro)

- **No `metro.config.js`.** Expo SDK 52+ configures Metro for pnpm workspaces (isolated `node_modules`) automatically. Do not add `watchFolders`/`nodeModulesPaths`/`disableHierarchicalLookup`; if you did, remove them and run `npx expo start --clear`. Only if isolated installs break, set `nodeLinker: hoisted` in `pnpm-workspace.yaml`.
- **Metro loads `dist/`, not `src/`.** `@securecall/shared` and `@securecall/client-core` export their built `dist/` (their sources use `./x.js` imports that Metro does not map to `.ts`). Build both before `expo start` and after changing them: `pnpm --filter @securecall/shared build && pnpm --filter @securecall/client-core build`. `mobile/tsconfig.json` maps them to `src/` so typecheck works without a build (same as web).
- **Every package `mobile` imports must be in `mobile/package.json`** (pnpm isolation), including `@securecall/shared`.
- **Cleartext `http://`/`ws://`** is allowed in debug builds only, by `mobile/plugins/with-dev-cleartext.js` (writes `android/app/src/debug/AndroidManifest.xml`). Release builds block it.
- `mobile/android/` is generated by `npx expo prebuild`; never edit it by hand. Native code lives in `mobile/modules/` (autolinked) and config plugins.
- Phones can't reach `localhost`: use the computer's LAN IP for the server address, and set the server's `TURN_URLS`/`STUN_URLS` to that IP too (the app gets them from `/api/ice-config`).

## Rules

- **Protocol first.** Write and agree `docs/protocol.md` before server or web code. Every message in code must match it and be validated with the zod schema.
- **No custom cryptography.** Use WebRTC's built-in encryption and `argon2` for passwords. Nothing else.
- **No new dependencies** without asking. Prefer the standard library and the stack above.
- **Validate everything** that crosses a boundary (WebSocket messages, REST bodies, env vars).
- **Never commit secrets.** Use `.env.example`; keep `.env`, JWT keys, and TURN secrets out of git.
- **Small steps.** One feature per branch and commit, tests included. Do not refactor unrelated code.
- **Be honest in docs.** `threat-model.md` must state that the server can see who calls whom and when, and that traffic is private, not anonymous.
- **Keep it lean.** No features beyond the Phase 1 scope.

## Git workflow (applies to everyone, humans and AI agents)

- **Never push to `main`.** All changes go through a pull request into `main`.
- **One task per branch**, created from the latest `origin/main`, named `feat/<area>-<what>` (e.g. `feat/server-ice-config`, `feat/web-call-ui`). Use `fix/<area>-<what>` for bug fixes.
- **A PR needs at least one approving review** from another member before merging. See `.github/CODEOWNERS` for who owns which folder.
- **`pnpm -r test` and `pnpm -r typecheck` must pass** before opening a PR (CI runs both on every PR). On a clean checkout, build the shared package first: `pnpm --filter @securecall/shared build`.
- **Changes to `packages/shared` or `docs/protocol.md` need approval from all four members**, because every client depends on them. Say so at the top of the PR description.
- Do not merge your own PR.

## Protocol outline (to be finalized in docs/protocol.md)

Client to server: `auth`, `call-request`, `call-accept`, `call-reject`, `offer`, `answer`, `ice-candidate`, `hangup`.
Server to client: `auth-ok`, `auth-error`, `incoming-call`, `call-accepted`, `call-rejected`, `offer`, `answer`, `ice-candidate`, `hangup`, `peer-offline`, `error`.

Every message has: `type`, `id` (for correlation), and a typed payload. Define exact fields in zod first.

## Commands (fill in as they are created)

- Install: `pnpm install`
- Build shared package (needed once after install, and after changing it): `pnpm --filter @securecall/shared build`
- Run server: `pnpm --filter server dev`
- Run web: `pnpm --filter web dev`
- Mobile, first time / after native changes (phone on USB, USB debugging on): `cd mobile && npx expo run:android`
- Mobile, JS only (dev build already installed): `pnpm --filter mobile start`
- Test: `pnpm -r test`
- Lint/typecheck: `pnpm -r lint && pnpm -r typecheck`

## Definition of done for Phase 2

- A call works between a real Android phone and the web client on the same network, in both directions, and phone to phone.
- The call keeps running with the app in the background (foreground service notification shown).

## Definition of done for Phase 1

- Two users can register with invite codes, log in, see each other as contacts, and place an encrypted 1-to-1 voice call between two browsers on the same network.
- All protocol messages are validated by shared zod schemas.
- Server has tests for auth and signaling.
- README explains how to run everything locally from a clean checkout.
