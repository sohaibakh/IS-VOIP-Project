import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

function autoLoadEnv(): void {
  if (typeof process.loadEnvFile !== "function") return;

  const candidatePaths = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "..", ".env"),
    path.resolve(process.cwd(), ".env.example"),
    path.resolve(process.cwd(), "..", ".env.example")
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

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().positive().default(3000),
  JWT_SECRET: z.string().min(1, "JWT_SECRET must be at least 1 character"),
  JWT_EXPIRES_IN: z.string().default("1h"),
  SQLITE_DB_PATH: z.string().default("./data/securecall.db"),
  RATE_LIMIT_MAX_AUTH: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_WINDOW_AUTH: z.string().default("1 minute"),
  RING_TIMEOUT_MS: z.coerce.number().int().positive().default(45000),
  WS_PING_INTERVAL_MS: z.coerce.number().int().positive().default(30000),
  // Path to the Firebase service-account JSON. Unset = push disabled (logs only).
  FCM_SERVICE_ACCOUNT_PATH: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional())
});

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
