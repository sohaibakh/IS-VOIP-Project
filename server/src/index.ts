import { buildApp } from "./app.js";
import { getLanAddresses, loadConfig } from "./config.js";

async function main() {
  try {
    const config = loadConfig();
    const app = await buildApp({ config });

    await app.listen({
      port: config.PORT,
      host: config.HOST
    });

    console.log(`[SecureCall Server] REST API listening on http://${config.HOST}:${config.PORT}`);
    if (config.HOST === "0.0.0.0") {
      for (const ip of getLanAddresses()) {
        console.log(`[SecureCall Server] Reachable on your LAN at http://${ip}:${config.PORT}`);
      }
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[SecureCall Server] Startup failed: ${message}`);
    process.exit(1);
  }
}

if (process.env.NODE_ENV !== "test") {
  main();
}

export * from "./app.js";
export * from "./config.js";
export * from "./db/index.js";
