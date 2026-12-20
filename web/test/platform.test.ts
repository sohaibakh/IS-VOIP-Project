import { describe, it, expect, vi, afterEach } from "vitest";
import * as platform from "../src/platform.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("web platform", () => {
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
