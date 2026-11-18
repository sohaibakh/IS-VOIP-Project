import crypto from "node:crypto";
import { loadConfig } from "../config.js";
import { createDatabase, Repository } from "./index.js";

function seed() {
  const config = loadConfig({ JWT_SECRET: process.env.JWT_SECRET || "seed-placeholder-secret-at-least-32-chars" });
  const db = createDatabase(config.SQLITE_DB_PATH);
  const repo = new Repository(db);

  const code = `sc_inv_${crypto.randomBytes(12).toString("hex")}`;
  repo.createInviteCode(code, null);

  console.log(`[Seed] Initial invite code created: ${code}`);
}

seed();
