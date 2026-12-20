# SecureCall Threat Model & Security Architecture

> **System Classification:** Closed, invite-only, private voice communication system.  
> **Core Tenet:** *Private, not anonymous or untraceable.*

---

## 1. System Overview & Trust Assumptions

SecureCall is designed to provide secure, encrypted 1-to-1 voice calling between authenticated parties. The system comprises:
1. **Clients (Web & Android):** User endpoints running WebRTC media engines.
2. **Signaling & Auth Server:** Fastify + WebSockets server handling user authentication, invite verification, and message relay.
3. **NAT Traversal (STUN/TURN):** coturn relay service used when direct peer-to-peer connectivity is obstructed.

### Attacker Model
We consider adversaries with the following capabilities:
- **Passive Network Eavesdropper:** An attacker monitoring Wi-Fi, LAN, ISP, or Internet transit traffic between clients and servers or between calling peers.
- **Untrusted / Hostile TURN Relay Operator:** An entity controlling the TURN relay used for forwarding UDP packets.
- **Unauthorized Public Actor:** An uninvited Internet user attempting to register accounts, discover users, or initiate calls.
- **Malicious Peer:** A legitimate, authenticated user attempting to abuse protocol boundaries, tamper with signaling payloads, or spoof identities.

---

## 2. What IS Protected

### 2.1 Media Confidentiality & Integrity (End-to-End via DTLS-SRTP)
- **Protocol:** WebRTC standard DTLS-SRTP using Opus audio.
- **Guarantee:** Voice payloads are encrypted and authenticated directly between calling peers.
- **TURN Relay Inability to Decrypt:** Even when audio packets are relayed through a TURN server, the TURN server operates strictly as a packet router and lacks access to the ephemeral DTLS cryptographic keys negotiated between endpoints. The TURN operator cannot eavesdrop on calls.
- **Forward Secrecy:** Ephemeral Diffie-Hellman key exchanges during DTLS handshake ensure that compromising long-term secrets (e.g. database, passwords, or server JWT keys) does not compromise previously recorded call traffic.

### 2.2 Signaling Security in Transit (Production vs. Local Development)
- **Production (When Deployed Behind TLS):** All signaling messages (call requests, SDP offers/answers, ICE candidates) and REST authentication payloads are encrypted over TLS (`https://` and `wss://`) in transit, shielding them from passive network eavesdroppers.
- **Local Development Exception:** In local development, the server and client run on plain HTTP and WebSockets (`http://` and `ws://`). Local signaling traffic is unencrypted in transit. While loopback traffic (`127.0.0.1`) remains on the host machine, any cross-device testing over a local area network (LAN) using `ws://` exposes signaling metadata, SDP offers/answers, and JWTs to passive LAN packet inspection (e.g., Wireshark). Audio streams remain encrypted over DTLS-SRTP regardless.

### 2.3 Credential Storage & Authentication
- **Password Protection:** User passwords are hashed using `argon2` (Argon2id) with cryptographic salts, providing resistance against offline dictionary and GPU/ASIC cracking attacks if the database is compromised.
- **Session Authentication:** Authenticated sessions use signed JSON Web Tokens (JWT) with strict expiration times.
- **Closed Registration:** Registration strictly requires a pre-generated, single-use invite code. Uninvited actors cannot create accounts.

### 2.4 Strict Boundary Validation
- All messages crossing network boundaries (WebSocket JSON frames and HTTP requests) are validated against strict Zod schemas defined in `@securecall/shared`.
- Malformed inputs and schema mismatches are rejected. Unknown extra fields are not rejected: they are silently stripped before the message is used, so they never reach application logic.

---

## 3. What is NOT Protected (Explicit Limitations)

Honesty in security design requires clear identification of non-goals and structural limitations:

### 3.1 Plaintext Signaling in Local Development
- As noted in Section 2.2, TLS for signaling only applies when deployed behind an HTTPS/WSS proxy. Local development uses plain `ws://`. Anyone sniffing traffic on an untrusted Wi-Fi or LAN during local cross-device development can capture signaling messages and authentication tokens.

### 3.2 Not Anonymous or Untraceable
- **Server Metadata Visibility:** The signaling server is fully aware of:
  - Account identities (User ID UUID, username).
  - Client IP addresses and connection timestamps.
  - Call graph metadata: who initiated a call to whom, call start times, acceptance/rejection status, and call termination timestamps.
  - Push notification device tokens (FCM registration tokens) and the platform of each registered device, linked to the user account (see `docs/push.md`).
- **Google (Firebase Cloud Messaging) sees push metadata:** when a callee is offline, the incoming-call push travels through Google's servers. Google can see that a push was sent to that device, when, and its contents: the caller's username and user ID and the call ID. Push payloads are not end-to-end encrypted. Call audio never goes through FCM.
- **The incoming-call notification shows the caller's username on the lock screen:** like a normal phone call, anyone holding the locked phone can see who is calling while it rings, and can tap Decline. Answering opens the app over the lock screen for that call only; it does not unlock the phone.
- **Call Records:** While call audio is never recorded or accessible to the server, call metadata can be logged and audited by the server operator.

### 3.3 Signaling Server Compromise (Man-in-the-Middle)
- In Phase 1, WebRTC identity verification (such as Short Authentication String / safety number fingerprint verification displayed to users) is **not implemented**.
- Consequently, if the signaling server itself is compromised or run by a malicious operator, the server could modify SDP offers/answers in flight and insert a rogue DTLS peer (a Man-in-the-Middle attack) without triggering an in-band cryptographic warning.
- **Mitigation path for future phases:** Out-of-band DTLS fingerprint comparison / SAS safety numbers verified between callers.

### 3.4 IP Address Exposure Between Calling Peers
- In standard direct WebRTC connections, STUN host and server-reflexive (`srflx`) ICE candidates expose each peer's public and local IP address directly to the other party.
- If peer IP privacy is desired, callers must force TURN relay (`relay` only ICE mode), but Phase 1 permits direct peer-to-peer candidates to optimize latency and bandwidth.

### 3.5 Endpoint & Device Compromise
- SecureCall cannot protect communications if either user's endpoint is compromised (e.g., infected by keyloggers, screen/audio recorders, compromised browser extensions, or malicious OS-level processes).
- Microphone access and speaker output depend entirely on the host operating system's security boundaries.

### 3.6 Traffic Analysis & Side-Channel Leaks
- Even though media packets are encrypted with SRTP, an eavesdropper inspecting network traffic flows can observe:
  - Packet sizes, transmission frequency, and burst timing.
  - Voice Activity Detection (VAD) patterns characteristic of the Opus codec (inferring when someone is speaking vs. silent).
  - Direct connection endpoints (correlating IP addresses communicating over UDP).

### 3.7 Advanced Denial of Service (DoS)
- While the server validates message structures, advanced distributed denial of service (DDoS) against signaling sockets, TURN bandwidth exhaustion, or ICE flooding by authenticated peers is not mitigated in Phase 1 beyond basic Fastify connection limits and socket error handling.
