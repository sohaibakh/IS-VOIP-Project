// Browser implementations of what @securecall/client-core needs injected.
import { parseForceRelay } from "@securecall/client-core";
import type {
  CreatePeerConnection,
  GetUserMedia,
  IceServerConfig,
  IceTransportPolicy,
  RemoteAudioOutput,
  SessionStorageLike
} from "@securecall/client-core";

function getSessionStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      return window.sessionStorage;
    }
    if (typeof sessionStorage !== "undefined") {
      return sessionStorage;
    }
  } catch {
    // Ignore error (e.g. private mode or storage disabled)
  }
  return null;
}

/** Looks storage up on every call, so it also works if it becomes available later. */
export const sessionStorageAdapter: SessionStorageLike = {
  getItem: (key) => getSessionStorage()?.getItem(key) ?? null,
  setItem: (key, value) => getSessionStorage()?.setItem(key, value),
  removeItem: (key) => getSessionStorage()?.removeItem(key)
};

export const generateId = (): string => crypto.randomUUID();

export const decodeText = (data: ArrayBuffer): string => new TextDecoder().decode(data);

/** Same host as the page: Vite proxies /ws to the server. */
export function signalingUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws`;
}

/** Used until /api/ice-config answers, or if it fails: VITE_ICE_SERVERS if set, otherwise the local coturn. */
export function resolveIceServers(envServers: string | undefined = (import.meta as any).env?.VITE_ICE_SERVERS): IceServerConfig[] {
  const defaultServers: IceServerConfig[] = [
    { urls: "stun:localhost:3478" },
    {
      urls: "turn:localhost:3478",
      username: "securecall_user",
      credential: "securecall_local_secret"
    }
  ];

  try {
    if (envServers) {
      return JSON.parse(envServers);
    }
  } catch {
    // Use defaults if parse fails
  }

  return defaultServers;
}

/** VITE_FORCE_TURN_RELAY=true sends every call through TURN, to test coturn. Dev only. */
export function resolveIceTransportPolicy(
  value: string | undefined = (import.meta as any).env?.VITE_FORCE_TURN_RELAY
): IceTransportPolicy {
  const policy = parseForceRelay(value);
  if (policy === "relay") console.warn("VITE_FORCE_TURN_RELAY is on: calls only use TURN relay candidates");
  return policy;
}

export function createGetUserMedia(): GetUserMedia {
  return typeof navigator !== "undefined" && navigator.mediaDevices
    ? navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    : async () => {
        throw new Error("getUserMedia is not available");
      };
}

export const createPeerConnection: CreatePeerConnection = (config) => {
  if (typeof RTCPeerConnection !== "undefined") {
    return new RTCPeerConnection(config);
  }
  throw new Error("RTCPeerConnection is not available");
};

export function createAudioOutput(element: HTMLAudioElement): RemoteAudioOutput {
  return {
    attach(stream: MediaStream) {
      element.srcObject = stream;
      element.play().catch(() => {
        // Autoplay policy might require user interaction
      });
    },
    detach() {
      element.pause();
      element.srcObject = null;
    }
  };
}
