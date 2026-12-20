import { describe, it, expect, vi, afterEach } from "vitest";
import * as platform from "../src/platform.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("web platform", () => {
  it("loadCertificates needs a logged-in user", async () => {
    await expect(platform.loadCertificates(null)).rejects.toThrow();
  });

  it("loadCertificates makes one ECDSA certificate per user and reuses it, even without IndexedDB", async () => {
    vi.stubGlobal("indexedDB", undefined);
    class FakeCertificate {
      expires = Date.now() + 1e10;
    }
    const generateCertificate = vi.fn(async () => new FakeCertificate());
    vi.stubGlobal("RTCCertificate", FakeCertificate);
    vi.stubGlobal("RTCPeerConnection", { generateCertificate });

    const first = await platform.loadCertificates("user-a");
    const again = await platform.loadCertificates("user-a");
    const other = await platform.loadCertificates("user-b");

    expect(again[0]).toBe(first[0]);
    expect(other[0]).not.toBe(first[0]);
    expect(generateCertificate).toHaveBeenCalledTimes(2);
    expect(generateCertificate).toHaveBeenCalledWith(expect.objectContaining({ name: "ECDSA", namedCurve: "P-256" }));
  });

  it("persistentStorage uses localStorage and turns errors into rejections", async () => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
      removeItem: (k: string) => data.delete(k)
    });
    await platform.persistentStorage.setItem("k", "v");
    expect(await platform.persistentStorage.getItem("k")).toBe("v");
    vi.stubGlobal("localStorage", undefined);
    await expect(platform.persistentStorage.getItem("k")).rejects.toThrow();
  });

  it("sha256 returns lowercase hex (NIST \"abc\" vector)", async () => {
    expect(await platform.sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("sha256 rejects without crypto.subtle (plain http:// on a LAN address), with no fallback", async () => {
    vi.stubGlobal("crypto", { randomUUID: () => "id" });
    await expect(platform.sha256("abc")).rejects.toThrow();
  });

  it("VITE_FORCE_TURN_RELAY switches calls to relay-only", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(platform.resolveIceTransportPolicy(undefined)).toBe("all");
    expect(platform.resolveIceTransportPolicy("true")).toBe("relay");
    expect(() => platform.resolveIceTransportPolicy("on")).toThrow();
  });

  it("stores the session in sessionStorage", () => {
    const data = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
      removeItem: (k: string) => data.delete(k)
    });
    platform.sessionStorageAdapter.setItem("k", "v");
    expect(data.get("k")).toBe("v");
    expect(platform.sessionStorageAdapter.getItem("k")).toBe("v");
    platform.sessionStorageAdapter.removeItem("k");
    expect(platform.sessionStorageAdapter.getItem("k")).toBeNull();
  });

  it("survives missing or blocked sessionStorage", () => {
    vi.stubGlobal("sessionStorage", undefined);
    expect(platform.sessionStorageAdapter.getItem("k")).toBeNull();
    vi.stubGlobal("window", {
      get sessionStorage() {
        throw new Error("blocked");
      }
    });
    expect(platform.sessionStorageAdapter.getItem("k")).toBeNull();
    expect(() => platform.sessionStorageAdapter.setItem("k", "v")).not.toThrow();
  });

  it("builds the signaling address from the page address", () => {
    vi.stubGlobal("window", { location: { protocol: "http:", host: "192.168.1.20:5173" } });
    expect(platform.signalingUrl()).toBe("ws://192.168.1.20:5173/ws");
    vi.stubGlobal("window", { location: { protocol: "https:", host: "example.org" } });
    expect(platform.signalingUrl()).toBe("wss://example.org/ws");
  });

  it("uses VITE_ICE_SERVERS when it is valid JSON, otherwise local coturn", () => {
    expect(platform.resolveIceServers('[{"urls":"stun:192.168.1.20:3478"}]')).toEqual([{ urls: "stun:192.168.1.20:3478" }]);
    expect(platform.resolveIceServers("not json")).toHaveLength(2);
    expect(platform.resolveIceServers("")).toHaveLength(2);
  });

  it("reports missing microphone and WebRTC support", async () => {
    vi.stubGlobal("navigator", {});
    await expect(platform.createGetUserMedia()({ audio: true, video: false })).rejects.toThrow("getUserMedia is not available");
    expect(() => platform.createPeerConnection({ iceServers: [] })).toThrow("RTCPeerConnection is not available");
  });

  it("plays and stops remote audio, ignoring a blocked autoplay", async () => {
    const element = { srcObject: null as unknown, play: vi.fn().mockRejectedValue(new Error("autoplay")), pause: vi.fn() };
    const output = platform.createAudioOutput(element as unknown as HTMLAudioElement);
    const stream = {};
    output.attach(stream);
    expect(element.srcObject).toBe(stream);
    expect(element.play).toHaveBeenCalled();
    await Promise.resolve();
    output.detach();
    expect(element.pause).toHaveBeenCalled();
    expect(element.srcObject).toBeNull();
  });
});
