import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getLanAddresses, loadConfig } from "../src/config.js";

const JWT_SECRET = "config-test-secret-at-least-32-characters";

describe("loadConfig", () => {
  it("defaults HOST to 127.0.0.1 (this machine only) when not set", () => {
    const config = loadConfig({ JWT_SECRET, HOST: undefined });
    expect(config.HOST).toBe("127.0.0.1");
  });

  it("accepts HOST=0.0.0.0 for LAN access", () => {
    const config = loadConfig({ JWT_SECRET, HOST: "0.0.0.0" });
    expect(config.HOST).toBe("0.0.0.0");
  });

  it("trims whitespace around HOST", () => {
    const config = loadConfig({ JWT_SECRET, HOST: "  0.0.0.0  " });
    expect(config.HOST).toBe("0.0.0.0");
  });

  it("rejects an empty HOST", () => {
    expect(() => loadConfig({ JWT_SECRET, HOST: "   " })).toThrow(/HOST/);
  });

  it("parses PORT as a number and rejects invalid values", () => {
    expect(loadConfig({ JWT_SECRET, PORT: "4000" }).PORT).toBe(4000);
    expect(() => loadConfig({ JWT_SECRET, PORT: "not-a-port" })).toThrow(/PORT/);
    expect(() => loadConfig({ JWT_SECRET, PORT: "-1" })).toThrow(/PORT/);
  });
});

describe(".env.example", () => {
  const read = (file: string) => fs.readFileSync(path.resolve(__dirname, "../..", file), "utf8");
  const values: Record<string, string> = {};
  for (const [, key, value] of read(".env.example").matchAll(/^([A-Z_]+)=(.*)$/gm)) values[key] = value.trim();

  it("is valid as copied once JWT_SECRET is replaced", () => {
    expect(() => loadConfig({ ...values, JWT_SECRET })).not.toThrow();
  });

  it("uses the same TURN login and port as infra/turnserver.conf", () => {
    const conf = read("infra/turnserver.conf");
    expect(/^user=(.*)$/m.exec(conf)![1].trim()).toBe(`${values.TURN_USERNAME}:${values.TURN_CREDENTIAL}`);

    const port = /^listening-port=(\d+)/m.exec(conf)![1];
    for (const url of [...values.STUN_URLS.split(","), ...values.TURN_URLS.split(",")]) {
      expect(url).toContain(`:${port}`);
    }
  });
});

describe(".env.example web settings", () => {
  it("lists no VITE_* variables: Vite reads them from web/.env, not the root .env", () => {
    const example = fs.readFileSync(path.resolve(__dirname, "../..", ".env.example"), "utf8");
    expect(example).not.toMatch(/^VITE_/m);
  });
});

describe("heartbeat and FCM timeouts", () => {
  it("default to a 15 s heartbeat and a 10 s FCM request timeout, and reject invalid values", () => {
    const unset = { JWT_SECRET, WS_PING_INTERVAL_MS: undefined, FCM_REQUEST_TIMEOUT_MS: undefined };
    expect(loadConfig(unset)).toMatchObject({ WS_PING_INTERVAL_MS: 15000, FCM_REQUEST_TIMEOUT_MS: 10000 });
    expect(() => loadConfig({ ...unset, FCM_REQUEST_TIMEOUT_MS: "0" })).toThrow(/FCM_REQUEST_TIMEOUT_MS/);
  });
});

describe("push limits", () => {
  it("default to 5 per minute and 30 seconds per pair, and reject invalid values", () => {
    const unset = { JWT_SECRET, PUSH_MAX_PER_CALLER_PER_MINUTE: undefined, PUSH_PAIR_COOLDOWN_MS: undefined };
    expect(loadConfig(unset)).toMatchObject({ PUSH_MAX_PER_CALLER_PER_MINUTE: 5, PUSH_PAIR_COOLDOWN_MS: 30000 });
    expect(() => loadConfig({ ...unset, PUSH_MAX_PER_CALLER_PER_MINUTE: "0" })).toThrow(/PUSH_MAX/);
    expect(() => loadConfig({ ...unset, PUSH_PAIR_COOLDOWN_MS: "x" })).toThrow(/PUSH_PAIR/);
  });
});

describe("JWT_SECRET", () => {
  const load = (NODE_ENV: string, secret: string | undefined) => loadConfig({ NODE_ENV, JWT_SECRET: secret });

  for (const env of ["development", "production"]) {
    it(`${env}: rejects a missing or blank secret`, () => {
      expect(() => load(env, undefined)).toThrow(/JWT_SECRET/);
      expect(() => load(env, "")).toThrow(/JWT_SECRET/);
      expect(() => load(env, " ".repeat(40))).toThrow(/JWT_SECRET/);
    });

    it(`${env}: rejects 31 characters and accepts 32`, () => {
      expect(() => load(env, "x".repeat(31))).toThrow(/at least 32/);
      expect(load(env, "x".repeat(32)).JWT_SECRET).toHaveLength(32);
    });
  }

  it("rejects the .env.example placeholder in every environment, without printing it", () => {
    const example = fs.readFileSync(path.resolve(__dirname, "../../.env.example"), "utf8");
    const placeholder = /^JWT_SECRET=(.*)$/m.exec(example)![1].trim();
    expect(placeholder.length).toBeGreaterThan(0);

    for (const value of [placeholder, "change-this-to-a-secure-random-secret-key-min-32-chars"]) {
      for (const env of ["development", "production", "test"]) {
        expect(() => load(env, value)).toThrow(/placeholder/);
        expect(() => load(env, value)).not.toThrow(value);
      }
    }
  });

  it("test: allows a short secret but not a missing one", () => {
    expect(load("test", "short").JWT_SECRET).toBe("short");
    expect(() => load("test", undefined)).toThrow(/JWT_SECRET/);
  });

  it("never falls back to .env.example when there is no .env", () => {
    const cwd = process.cwd();
    const savedEnv = { ...process.env };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-env-"));
    const serverDir = path.join(dir, "server");
    fs.mkdirSync(serverDir);
    fs.writeFileSync(path.join(dir, ".env.example"), `JWT_SECRET=${"e".repeat(40)}
`);
    fs.writeFileSync(path.join(serverDir, ".env.example"), `JWT_SECRET=${"e".repeat(40)}
`);
    try {
      process.chdir(serverDir);
      delete process.env.JWT_SECRET;
      process.env.NODE_ENV = "production";
      expect(() => loadConfig()).toThrow(/JWT_SECRET/);
    } finally {
      process.chdir(cwd);
      process.env = savedEnv;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("getLanAddresses", () => {
  it("returns only non-loopback IPv4 addresses", () => {
    for (const ip of getLanAddresses()) {
      expect(ip).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
      expect(ip.startsWith("127.")).toBe(false);
    }
  });
});
