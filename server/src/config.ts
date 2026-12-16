import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";

function autoLoadEnv(): void {
  // Tests must not depend on (or use the credentials in) the developer's .env
  if (process.env.NODE_ENV === "test") return;
  if (typeof process.loadEnvFile !== "function") return;

  const candidatePaths = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "..", ".env")
  ];

  for (const envPath of candidatePaths) {
    if (fs.existsSync(envPath)) {
      try {
        process.loadEnvFile(envPath);
        if (process.env.JWT_SECRET) {
          break;
        }
      } catch {
        // Continue to next candidate
      }
    }
  }
}

// "stun:a:3478, stun:b:3478" -> ["stun:a:3478", "stun:b:3478"]; unset or "" -> []
function urlList(prefix: RegExp, message: string) {
  return z
    .string()
    .default("")
    .transform((value) => value.split(",").map((url) => url.trim()).filter((url) => url.length > 0))
    .pipe(z.array(z.string().regex(prefix, message)));
}

// Treat "" the same as "not set"
const optionalString = z.preprocess((v) => (v === "" ? undefined : v), z.string().optional());

const MIN_JWT_SECRET_LENGTH = 32;

// Public values from .env.example (current and earlier): anyone could forge logins with them
const PLACEHOLDER_JWT_SECRETS = [
  "REPLACE_ME-the-server-refuses-to-start-with-this-value",
  "change-this-to-a-secure-random-secret-key-min-32-chars"
];

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // Interface to listen on. 127.0.0.1 = this machine only (safe default).
  // 0.0.0.0 = every interface, so phones/laptops on the same LAN can connect.
  HOST: z.string().trim().min(1, "HOST must not be empty").default("127.0.0.1"),
  PORT: z.coerce.number().int().positive().default(3000),
  JWT_SECRET: z
    .string()
    .trim()
    .min(1, "JWT_SECRET must not be empty")
    .refine((secret) => !PLACEHOLDER_JWT_SECRETS.includes(secret), {
      message: "JWT_SECRET is still the .env.example placeholder; set your own random value"
    }),
  JWT_EXPIRES_IN: z.string().default("1h"),
  SQLITE_DB_PATH: z.string().default("./data/securecall.db"),
  RATE_LIMIT_MAX_AUTH: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_WINDOW_AUTH: z.string().default("1 minute"),
  RING_TIMEOUT_MS: z.coerce.number().int().positive().default(45000),
  // Heartbeat: a socket that doesn't answer one ping by the next one is dropped,
  // so a phone that lost its network counts as offline after at most 2 intervals.
  WS_PING_INTERVAL_MS: z.coerce.number().int().positive().default(15000),
  // STUN/TURN servers handed to clients by GET /api/ice-config.
  // Must match infra/turnserver.conf (static long-term credentials).
  STUN_URLS: urlList(/^stuns?:/, "STUN_URLS entries must start with stun: or stuns:"),
  TURN_URLS: urlList(/^turns?:/, "TURN_URLS entries must start with turn: or turns:"),
  TURN_USERNAME: optionalString,
  TURN_CREDENTIAL: optionalString,

  // Path to the Firebase service-account JSON. Unset = push disabled (logs only).
  FCM_SERVICE_ACCOUNT_PATH: optionalString,
  // Give up on a request to Google (OAuth token or FCM send) after this long
  FCM_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),

  // Limits on calls that trigger a push, so nobody can spam phones
  PUSH_MAX_PER_CALLER_PER_MINUTE: z.coerce.number().int().positive().default(5),
  PUSH_PAIR_COOLDOWN_MS: z.coerce.number().int().positive().default(30000)
}).refine(
  (env) => env.TURN_URLS.length === 0 || (env.TURN_USERNAME && env.TURN_CREDENTIAL),
  { message: "TURN_USERNAME and TURN_CREDENTIAL are required when TURN_URLS is set", path: ["TURN_URLS"] }
).refine(
  // Short secrets are only allowed in tests
  (env) => env.NODE_ENV === "test" || env.JWT_SECRET.length >= MIN_JWT_SECRET_LENGTH,
  { message: `JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters`, path: ["JWT_SECRET"] }
);

export type Config = z.infer<typeof EnvSchema>;

export function loadConfig(envOverrides?: Partial<Record<string, string>>): Config {
  autoLoadEnv();

  const mergedEnv = {
    ...process.env,
    ...envOverrides
  };

  const parsed = EnvSchema.safeParse(mergedEnv);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", ");
    throw new Error(`Configuration error: ${errors}`);
  }

  return parsed.data;
}

/**
 * IPv4 addresses of this machine on the local network (e.g. 192.168.1.20).
 * Used to print "connect from your phone at http://<ip>:<port>" on startup.
 */
export function getLanAddresses(): string[] {
  const addresses: string[] = [];
  for (const iface of Object.values(os.networkInterfaces())) {
    for (const addr of iface ?? []) {
      if (addr.family === "IPv4" && !addr.internal) {
        addresses.push(addr.address);
      }
    }
  }
  return addresses;
}
