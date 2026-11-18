import fastify, { type FastifyInstance } from "fastify";
import fastifyCors from "@fastify/cors";
import type Database from "better-sqlite3";
import { loadConfig, type Config } from "./config.js";
import { createDatabase, Repository } from "./db/index.js";
import { registerJwt } from "./plugins/jwt.js";
import { registerRateLimit } from "./plugins/rate-limit.js";
import { authRoutes } from "./routes/auth.js";
import { contactsRoutes } from "./routes/contacts.js";
import { invitesRoutes } from "./routes/invites.js";

export interface AppOptions {
  config?: Config;
  db?: Database.Database;
}

export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const config = options.config || loadConfig();
  const db = options.db || createDatabase(config.SQLITE_DB_PATH);
  const repo = new Repository(db);

  const app = fastify({
    logger: false
  });

  await app.register(fastifyCors, {
    origin: true,
    credentials: true
  });

  await registerJwt(app, config);
  await registerRateLimit(app, config);

  // Register routes under /api
  await app.register(
    async (apiScope) => {
      await apiScope.register(authRoutes(repo, config), { prefix: "/auth" });
      await apiScope.register(contactsRoutes(repo), { prefix: "/contacts" });
      await apiScope.register(invitesRoutes(repo), { prefix: "/invites" });
    },
    { prefix: "/api" }
  );

  return app;
}
