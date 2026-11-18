# SecureCall

SecureCall is a private, end-to-end encrypted voice calling application built for web and Android. Developed as a university semester project (team of 4), it operates on a closed, invite-only model.

> **Status:** Current phase is **Phase 1 (Signaling Protocol & Core Foundation)**.

---

## Decided Stack

| Component | Choice |
|---|---|
| **Language** | TypeScript (NodeNext / ES2022) |
| **Calls** | WebRTC (DTLS-SRTP, Opus audio, no custom cryptography) |
| **NAT Traversal** | coturn (STUN/TURN, configured for local development) |
| **Signaling & API** | Node.js 20+, Fastify (REST), `ws` (WebSockets) |
| **Validation** | `zod` schemas in `packages/shared` |
| **Database** | SQLite via `better-sqlite3` |
| **Authentication** | JWT + invite codes, `argon2` password hashing |
| **Web Client** | Vite + TypeScript |
| **Testing** | Vitest |

---

## Repository Structure

```
securecall/
├── CLAUDE.md              # Project constitution, rules, and decisions
├── README.md              # Project overview and local execution guide
├── .env.example           # Environment variable template
├── pnpm-workspace.yaml    # Workspace definition
├── docs/
│   ├── protocol.md        # Signaling protocol specifications (source of truth)
│   └── threat-model.md    # Security boundaries: what is and is not protected
├── packages/
│   └── shared/            # Zod schemas, inferred types, protocol & REST validators
├── server/                # Fastify REST API, ws signaling server, SQLite DB
├── web/                   # Vite TypeScript client for 1-to-1 WebRTC calls
└── infra/                 # Local coturn STUN/TURN configuration
```

---

## Prerequisites

- **Node.js**: v20.0.0 or later (v22 LTS recommended)
- **pnpm**: v9 or later (`npm install -g pnpm`)
- **coturn**: (Optional for same-machine localhost testing, required for cross-device/NAT testing)

---

## Quick Start

### 1. Install Dependencies
```bash
pnpm install
```

### 2. Configure Environment
```bash
cp .env.example .env
```
Ensure `JWT_SECRET` in `.env` is set to a secure string. The server will fail startup if `JWT_SECRET` is missing.

### 3. Generate Initial System Invite Code (Seed Script)
```bash
pnpm --filter server seed
```
This initializes the SQLite database schema (at `SQLITE_DB_PATH`) and outputs a single-use initial invite code (e.g. `sc_inv_...`) needed to register the first account.

### 4. Run Tests & Typechecks
```bash
pnpm -r test
pnpm -r typecheck
```

### 5. Running Services (Phase 1)
```bash
# Run Fastify REST API server in development mode
pnpm --filter server dev

# Run web client in development mode
pnpm --filter web dev
```

---

## Documentation Links

- [Signaling Protocol Specification](file:///docs/protocol.md)
- [Threat Model & Security Guarantees](file:///docs/threat-model.md)
- [Project Constitution & Rules](file:///CLAUDE.md)
