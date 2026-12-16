# Fixes needed in the server work (for Person 1, @nosherwan537)

Found while checking the five merged branches (`feat/repo-rules`, `feat/server-lan-access`, `feat/server-ice-config`, `feat/server-devices`, `feat/server-push`) on `integration/phase2-server` at `95847c4`. The merges themselves are sound: nothing was lost, and typecheck and all 143 tests pass.

Not everything here is new: items marked *(older)* were already on `main` before your branches.

**Ready-made fixes exist.** The local branch `fix/server-hardening` (made by Person 2, not pushed yet) has one commit per fix with tests, 176 tests passing. The last column says which commit. You own the server, so review and take them, change them, or write your own. It merges onto `integration/phase2-server` and `feat/client-core` without conflicts.

## Must fix before mobile starts testing

| # | Severity | Problem | How to see it | Fix wanted | Ready in |
|---|---|---|---|---|---|
| 1 | High *(older)* | When a user's new socket replaces the old one, the old socket's `close` handler removes the **new** registration and ends the call (`server/src/signaling/server.ts`, `cleanup`) | Connect twice as Bob, then call Bob: the caller gets `peer-offline`. If it was ringing, the caller gets `hangup: peer-disconnected` | Clean up only if the closing socket is still the registered one; the new socket takes over the call | `25f57b4` |
| 2 | High *(older)* | With no `JWT_SECRET`, the server loads the public one from `.env.example`, even in production (`server/src/config.ts`). Anyone could forge logins | Start without `.env`: it starts | Refuse a missing, short (under 32 characters) or placeholder secret. Never read `.env.example` | `156849f` |
| 3 | Medium | Any user can trigger unlimited pushes to any phone | 50 call + hangup pairs sent 50 pushes | Per-caller and per-pair limits | `5e101b3` |
| 4 | Medium | Tests read the developer's real `.env` and real Firebase path | Broken `FCM_SERVICE_ACCOUNT_PATH` in `.env`: 25 tests fail | Isolate tests, inject a fake sender, block the network | `d34d8e5` |
| 5 | Medium *(older)* | The WebSocket accepts a valid JWT for a user who is not in the database | Sign a token for a random id: `auth-ok` | Check the database, reply `auth-error` / `USER_NOT_FOUND` | `749dcce` |
| 6 | Medium *(older)* | `.env.example` and `infra/turnserver.conf` had different TURN passwords, so a copied `.env` gives clients a wrong login. The committed one is not marked dev-only | Compare the two files | Same value in both, labelled dev-only | `9f40611` |

## Should fix

| # | Severity | Problem | Fix wanted | Ready in |
|---|---|---|---|---|
| 7 | Low | If the push sender throws, the caller waits for the ring timeout instead of getting `peer-offline` | Treat it as a failed push | `a6310e2` |
| 8 | Low | Every 404 from Firebase deletes the device token, even if it comes from a wrong project id. Malformed tokens are kept | Delete only on `UNREGISTERED`, or `INVALID_ARGUMENT` naming `message.token` | `2ad4802` |
| 9 | Low | `infra/README.md` combines `--net=host` with `-p`, so the port mappings are ignored | Separate commands for Linux and Windows | `acc51e8` (untested on Windows) |
| 10 | Low | README links used `file:///`, the build step was missing, optional env vars were undocumented | Docs only | `fb1a31a` |

## Fixed later in `fix/server-open-items` (PR #7)

| # | Problem | Why it matters |
|---|---|---|
| 11 | A phone that loses its network without closing the socket counts as online for up to about 90 s (heartbeat 30 s, two missed pongs) | Calls in that time send no push and ring nowhere |
| 12 | `app.close()` waits for open WebSockets | Stopping the server can hang while clients are connected |
| 13 | Requests to Firebase have no timeout | A hung request rings until the ring timeout |
| 14 | `.env.example` lists `VITE_API_URL` and `VITE_WS_URL`, which no code reads | Misleading: the web client uses `VITE_SERVER_URL` and `VITE_ICE_SERVERS`, and Vite reads them from `web/`, not the root `.env` |

Items 11-14 were all fixed there (15 s heartbeat with one missed ping, WebSockets closed before the HTTP server, OAuth/FCM timeouts, VITE_* removed), with tests.

## Docs that don't match the code

| Item | Status |
|---|---|
| `protocol.md` §4.4 (push exception) and the new schemas in `packages/shared` came in with your branches | **Need approval from all four members** |
| `protocol.md` §3.10 doesn't mention the push exception | `34dc6d5`, **needs all four** |
| `protocol.md` lists `EXPIRED_TOKEN` (never sent) and not `AUTH_TIMEOUT` (sent) | `0844f96`, **needs all four** |
| `threat-model.md` says unknown fields are rejected; they are stripped | `7fd2f68` |
| `CLAUDE.md` lists push as "do NOT build" | `a9abc0b`, `fb23e2c`; the duplicated Phase 1/Phase 2 copy was merged in `fix/phase2-finish` |

## Repository settings

- `CODEOWNERS`: done in `fix/phase2-finish` (@sohaibakh for web and client-core, @MuhammadSadiq2004 for mobile). Person 4 still has to be added once they are a collaborator.
- `ci.yml`: the check appears as `typecheck-and-test` (the job id is `test`), it uses Node 22 while the plan says Node 20, and it only runs for pull requests into `main`. Choose which is right before making it a required check.

## Not tested by anyone yet

coturn, real Firebase delivery and its exact error format, a real phone (calls, background service), and Node 20.
