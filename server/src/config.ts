import { z } from "zod";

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
  WS_PING_INTERVAL_MS: z.coerce.number().int().positive().default(30000)
});

export type Config = z.infer<typeof EnvSchema>;

export function loadConfig(envOverrides?: Partial<Record<string, string>>): Config {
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
