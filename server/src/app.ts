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
import { iceConfigRoutes } from "./routes/ice-config.js";
import { devicesRoutes } from "./routes/devices.js";
import { SignalingServer } from "./signaling/index.js";
import { createPushSender, PushNotifier, type PushSender } from "./push/index.js";

declare module "fastify" {
  interface FastifyInstance {
    signaling: SignalingServer;
  }
}

export interface AppOptions {
  config?: Config;
  db?: Database.Database;
  signalingAuthTimeoutMs?: number;
  signalingRingTimeoutMs?: number;
  signalingPingIntervalMs?: number;
  /** Override how pushes are sent (tests pass a fake). */
  pushSender?: PushSender;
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

  // Register REST routes under /api
  await app.register(
    async (apiScope) => {
      await apiScope.register(authRoutes(repo, config), { prefix: "/auth" });
      await apiScope.register(contactsRoutes(repo), { prefix: "/contacts" });
      await apiScope.register(invitesRoutes(repo), { prefix: "/invites" });
      await apiScope.register(iceConfigRoutes(config), { prefix: "/ice-config" });
      await apiScope.register(devicesRoutes(repo, config), { prefix: "/devices" });
    },
    { prefix: "/api" }
  );

  // Attach WebSocket signaling server to Fastify's underlying HTTP server
  const signaling = new SignalingServer({
    server: app.server,
    path: "/ws",
    config,
    userExists: (userId) => repo.findUserById(userId) !== undefined,
    authTimeoutMs: options.signalingAuthTimeoutMs,
    ringTimeoutMs: options.signalingRingTimeoutMs,
    pingIntervalMs: options.signalingPingIntervalMs,
    pushNotifier: new PushNotifier(repo, options.pushSender ?? createPushSender(config))
  });

  app.decorate("signaling", signaling);

  // preClose runs before Fastify closes the HTTP server. The HTTP server waits for
  // every open connection, including upgraded WebSockets, so close those first or
  // app.close() hangs while any client is connected.
  app.addHook("preClose", async () => {
    await signaling.close();
  });

  return app;
}
