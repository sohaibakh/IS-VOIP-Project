# Local Coturn (STUN/TURN) Setup

For WebRTC peer connections between devices on the same local network or behind symmetric NATs, a STUN/TURN server is used.

## Running Locally

### Via Docker (Recommended on Windows / macOS / Linux)

```bash
docker run -d \
  --name coturn-local \
  --net=host \
  -p 3478:3478 \
  -p 3478:3478/udp \
  -v $(pwd)/infra/turnserver.conf:/etc/coturn/turnserver.conf \
  coturn/coturn:latest
```

### Native (Linux / WSL)

```bash
sudo apt-get install coturn
turnserver -c infra/turnserver.conf
```

Credentials in `infra/turnserver.conf` (**dev only**: they are committed to git, so treat them as public and never use them on a coturn reachable from outside your own network). `.env.example` uses the same values, so a copied `.env` works as is. If you change them, change both files:
- **Username:** `securecall_user`
- **Password:** `securecall_local_secret`
- **Realm:** `localhost`
- **Port:** `3478` (STUN & TURN over UDP/TCP)


## How clients get these servers: `GET /api/ice-config`

Clients don't hardcode STUN/TURN settings. After logging in they call `GET /api/ice-config` (JWT required) and pass the result straight to `new RTCPeerConnection({ iceServers })`. The server builds the list from these env vars (see `.env.example`):

| Variable | Example | Notes |
|---|---|---|
| `STUN_URLS` | `stun:192.168.1.20:3478` | Comma-separated. Empty = no STUN entry. |
| `TURN_URLS` | `turn:192.168.1.20:3478?transport=udp,turn:192.168.1.20:3478?transport=tcp` | Comma-separated. Empty = TURN is left out of the response. |
| `TURN_USERNAME` | `securecall_user` | Required if `TURN_URLS` is set. Must match `user=` in `turnserver.conf`. |
| `TURN_CREDENTIAL` | (the password after the `:` in `user=`) | Required if `TURN_URLS` is set. |

Use your laptop's **LAN IP** in these URLs when testing with phones. `127.0.0.1` on a phone points at the phone itself.

### Why static credentials (and not time-limited ones)

`turnserver.conf` uses coturn's **long-term credential mechanism** with one static user (`lt-cred-mech` + `user=...`), so the server hands out that same username/password, but only to logged-in users.

The more secure alternative is coturn's **TURN REST API** mode (`use-auth-secret` + `static-auth-secret=<secret>`). The server would then generate a short-lived credential per user (`username = "<expiryUnix>:<userId>"`, `credential = base64(HMAC-SHA1(secret, username))`), so a leaked credential stops working after its expiry. We haven't switched yet because:

- the web client still has the static user as a hardcoded fallback, and switching coturn would break it until it uses `/api/ice-config`;
- for local/LAN testing the extra moving part doesn't buy much.

**Trade-off to state honestly:** any logged-in user can read the static TURN credential and use our TURN server as a relay until the password is changed. That's acceptable for a closed, invite-only local setup, but REST-API credentials should be adopted before any public deployment.
