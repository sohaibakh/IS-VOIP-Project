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
- **The risk:** a compromised or malicious signaling server could modify SDP offers/answers in flight and swap each side's DTLS fingerprint for its own, putting a rogue DTLS peer in the middle of the call (a man-in-the-middle). WebRTC itself raises no warning, because each side does complete a valid DTLS handshake, just with the attacker.
- **Safety code (Phase 2):** during a call, both the web and Android clients show a 20-digit code, e.g. `48213 90577 12046 66318`. Each client takes every `a=fingerprint` line from its own SDP and from the other side's SDP (normalized, deduplicated, sorted), sorts the two sets so caller and callee use the same order, and hashes `securecall-safety-code-v1\n` + set 1 + `\n` + set 2 with SHA-256 (the platform's: `crypto.subtle` on web, `expo-crypto` on Android). Four groups of 10 hex characters, each taken modulo 100000, give the four 5-digit groups. If there is no man-in-the-middle, both sides hashed the same two real fingerprints and see the same code. If the server swapped keys, each side hashed a different attacker fingerprint and the codes differ.
- The code is computed on each device and is **never sent** to the server or over signaling. No custom cryptography is involved: DTLS-SRTP is unchanged; the code only hashes fingerprints WebRTC already exchanges.
- If a later offer or answer in the same call carries different remote fingerprints, the client does not apply it and ends the call with a security warning, so the server cannot swap keys after the users compared codes.
- **Verified contacts (blocking a changed key):**
  - Each device keeps one long-lived DTLS certificate per logged-in user (ECDSA P-256, valid 1 year, renewed 7 days before expiry), so its key, and the safety code between two devices, stays the same from call to call. Web: an `RTCCertificate` in IndexedDB (the browser does not let JavaScript read its private key). Android: generated with WebRTC's `RtcCertificatePem`; the PEM (including the private key) is kept in `expo-secure-store` (Android Keystore-backed) and passes through JavaScript when it is created and when the app starts. It is handed to `react-native-webrtc` by reflection, because that library keeps certificates in memory only.
  - After the users compared the code aloud and it matched, either user can press **"Codes match"**. The app then saves the contact's fingerprint set on this device only (web: `localStorage`; Android: `expo-secure-store`), per logged-in user. It is never sent anywhere.
  - On every later call with that contact, the contact's key in the first offer/answer is checked **before** it is given to WebRTC. If it is not one of the saved keys, the call is ended at once ("Call blocked: … security key is not the one you verified"), no DTLS connection to that key is ever made and no audio flows. This **prevents** a man-in-the-middle on a verified contact, not only detects it.
  - A contact who reinstalls the app, clears site data, uses a new device or browser, or whose certificate is renewed after a year, gets a new key: calls with them are blocked until the user presses **"Reset key"** in Contacts and compares codes again. The app cannot tell this apart from an attack, so it is left to the users.
- **Limits:**
  - **It only helps if the users compare it by voice.** Callers must read the code aloud and check that it matches; nothing is compared automatically. "Verified" appears only after a user pressed "Codes match" (now or in an earlier call with the same key). A user who presses it without comparing, or who skips the check, gets no protection.
  - **Unverified contacts are only protected by detection.** On a first call, or after "Reset key", a man-in-the-middle can still connect; a mismatched code tells the users to hang up. Blocking only applies once a contact is verified. An attacker who can also imitate a caller's voice in real time could try to read out a fake code.
  - **"Reset key" is a weak point.** A user who resets a verification because of a block, without comparing codes again, can let an attacker in. The warning says so.
  - **Unreadable storage** (e.g. corrupted or disabled `localStorage`) means the saved keys can't be checked: the call goes ahead as unverified.
  - **The client code is still trusted.** The web client is served by the same server operator; a malicious operator could serve modified JavaScript that shows a fake code or leaks audio. The safety code protects against SDP tampering in signaling, not against a compromised client (see 3.5). The Android app is safer here only because it is installed separately.
  - **No code, no verification:** if the code can't be computed (e.g. `crypto.subtle` is missing on a plain `http://` LAN address in the browser, or an SDP has no fingerprint), the call still connects but the screen says "Safety code unavailable: this call can't be verified."
  - **Per device, not per person:** a key belongs to one browser or phone, not to the account. A contact with two devices must be verified on each (both keys are kept). Anyone with access to an unlocked device, or to the browser profile, can use its key.
  - **Older clients** that don't have this feature show no code; a call with one can't be verified.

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
