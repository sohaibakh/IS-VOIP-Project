// Browser implementations of what @securecall/client-core needs injected.
import { parseForceRelay } from "@securecall/client-core";
import type {
  AsyncStorageLike,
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

/** Kept across visits (unlike the session), for the contacts the user verified. Errors become rejections. */
export const persistentStorage: AsyncStorageLike = {
  getItem: async (key) => localStorage.getItem(key),
  setItem: async (key, value) => localStorage.setItem(key, value),
  removeItem: async (key) => localStorage.removeItem(key)
};

export const generateId = (): string => crypto.randomUUID();

/**
 * SHA-256 as lowercase hex, for the safety code. crypto.subtle only exists in secure
 * contexts (https:// or localhost), so on a plain http:// LAN address this rejects and
 * the call screen says the code is unavailable. There is deliberately no fallback hash.
 */
export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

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
    return new RTCPeerConnection(config as RTCConfiguration);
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

// ---------- Long-lived DTLS certificate ----------
// One certificate per logged-in user in this browser, kept in IndexedDB (browsers can store
// RTCCertificate objects there; the private key can't be read out of them by JavaScript).
// It keeps this device's key, and so the safety code, the same from call to call.

const CERT_DB = "securecall";
const CERT_STORE = "dtls-certificates";
const DAY_MS = 24 * 60 * 60 * 1000;
const CERT_LIFETIME_MS = 365 * DAY_MS;
const CERT_RENEW_BEFORE_MS = 7 * DAY_MS;

const certificateCache = new Map<string, Promise<RTCCertificate>>();

function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function openCertificateDb(): Promise<IDBDatabase> {
  const request = indexedDB.open(CERT_DB, 1);
  request.onupgradeneeded = () => request.result.createObjectStore(CERT_STORE);
  return idbRequest(request);
}

async function loadOrCreateCertificate(userId: string): Promise<RTCCertificate> {
  let db: IDBDatabase | null = null;
  try {
    db = await openCertificateDb();
    const saved: unknown = await idbRequest(db.transaction(CERT_STORE).objectStore(CERT_STORE).get(userId));
    if (saved instanceof RTCCertificate && saved.expires > Date.now() + CERT_RENEW_BEFORE_MS) {
      return saved;
    }
  } catch {
    // No IndexedDB (e.g. some private modes): the key lasts for this page only
  }

  const certificate = await RTCPeerConnection.generateCertificate({
    name: "ECDSA",
    namedCurve: "P-256",
    expires: CERT_LIFETIME_MS
  } as EcKeyGenParams);

  if (db) {
    try {
      await idbRequest(db.transaction(CERT_STORE, "readwrite").objectStore(CERT_STORE).put(certificate, userId));
    } catch {
      // Not saved: a new key next time
    }
  }
  return certificate;
}

/** This browser's certificate for the user; made on first use. */
export function loadCertificates(userId: string | null | undefined): Promise<RTCCertificate[]> {
  if (!userId) return Promise.reject(new Error("Not logged in"));
  let certificate = certificateCache.get(userId);
  if (!certificate) {
    certificate = loadOrCreateCertificate(userId);
    certificateCache.set(userId, certificate);
    certificate.catch(() => certificateCache.delete(userId));
  }
  return certificate.then((c) => [c]);
}
