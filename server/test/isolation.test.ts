import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "../src/config.js";
import { createPushSender, LogPushSender } from "../src/push/index.js";

describe("Test isolation", () => {
  const cwd = process.cwd();
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-isolation-"));
    fs.writeFileSync(
      path.join(dir, ".env"),
      ["HOST=0.0.0.0", "PORT=4999", "TURN_URLS=turn:real:3478", "FCM_SERVICE_ACCOUNT_PATH=/does/not/exist.json"].join("\n")
    );
    process.chdir(dir);
  });

  afterEach(() => {
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("ignores a .env file, including a broken Firebase path", () => {
    const config = loadConfig({ JWT_SECRET: "isolation-test-secret" });
    expect(config).toMatchObject({ HOST: "127.0.0.1", PORT: 3000, TURN_URLS: [] });
    expect(config.FCM_SERVICE_ACCOUNT_PATH).toBeUndefined();
    expect(createPushSender(config)).toBeInstanceOf(LogPushSender);
    expect(process.env.FCM_SERVICE_ACCOUNT_PATH).toBeUndefined();
  });

  it("blocks real network requests", async () => {
    await expect(fetch("https://fcm.googleapis.com/")).rejects.toThrow(/disabled in tests/);
  });

  it("outside tests the same .env is read", () => {
    const savedEnv = { ...process.env };
    try {
      process.env.NODE_ENV = "development";
      expect(loadConfig({ JWT_SECRET: "x".repeat(32), TURN_URLS: "" }).PORT).toBe(4999);
    } finally {
      process.env = savedEnv;
    }
  });
});
