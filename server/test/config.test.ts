import { describe, it, expect } from "vitest";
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

describe("getLanAddresses", () => {
  it("returns only non-loopback IPv4 addresses", () => {
    for (const ip of getLanAddresses()) {
      expect(ip).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
      expect(ip.startsWith("127.")).toBe(false);
    }
  });
});
