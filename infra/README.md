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

Credentials in `infra/turnserver.conf`:
- **Username:** `securecall_user`
- **Password:** `securecall_local_secret`
- **Realm:** `localhost`
- **Port:** `3478` (STUN & TURN over UDP/TCP)

