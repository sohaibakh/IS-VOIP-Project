// React Native implementations of what @securecall/client-core needs injected.
import { PermissionsAndroid } from "react-native";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { mediaDevices, RTCCertificate, RTCPeerConnection } from "react-native-webrtc";
import CallService from "../modules/call-service";
import { parseForceRelay, type AsyncStorageLike, type CreatePeerConnection, type GetUserMedia } from "@securecall/client-core";

export const generateId = (): string => Crypto.randomUUID();

/** SHA-256 as lowercase hex, for the safety code. */
export const sha256 = async (text: string): Promise<string> =>
  (
    await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text, {
      encoding: Crypto.CryptoEncoding.HEX
    })
  ).toLowerCase();

export const secureStorage: AsyncStorageLike = {
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value),
  removeItem: (key) => SecureStore.deleteItemAsync(key)
};

export const getUserMedia: GetUserMedia = (constraints) => mediaDevices.getUserMedia(constraints);

export const createPeerConnection: CreatePeerConnection = (config) =>
  new RTCPeerConnection(config as ConstructorParameters<typeof RTCPeerConnection>[0]);

const certificateCache = new Map<string, Promise<RTCCertificate>>();

async function loadOrCreateCertificate(userId: string): Promise<RTCCertificate> {
  const key = `securecall_dtls_cert_${userId}`;
  let saved: string | null = null;
  try {
    saved = await SecureStore.getItemAsync(key);
  } catch {
    // Unreadable: a new certificate is made
  }
  const info = await CallService.loadCertificate(saved);
  if (info.saved) {
    try {
      await SecureStore.setItemAsync(key, info.saved);
    } catch {
      // Not saved: a new key after the next restart
    }
  }
  return new RTCCertificate({ certificateId: info.certificateId, expires: info.expires, fingerprints: info.fingerprints });
}

/**
 * This phone's long-lived DTLS certificate for the user, so its key (and the safety code)
 * stays the same between calls. Its private key is kept in expo-secure-store.
 */
export function loadCertificates(userId: string | null | undefined): Promise<RTCCertificate[]> {
  if (!userId || !/^[A-Za-z0-9-]+$/.test(userId)) return Promise.reject(new Error("Not logged in"));
  let certificate = certificateCache.get(userId);
  if (!certificate) {
    certificate = loadOrCreateCertificate(userId);
    certificateCache.set(userId, certificate);
    certificate.catch(() => certificateCache.delete(userId));
  }
  return certificate.then((c) => [c]);
}

/**
 * EXPO_PUBLIC_FORCE_TURN_RELAY=true sends every call through TURN, to test coturn. Dev only.
 * Expo inlines the value at bundle time: restart `expo start` after changing it.
 */
export const iceTransportPolicy = parseForceRelay(process.env.EXPO_PUBLIC_FORCE_TURN_RELAY);

const SERVER_URL_KEY = "securecall_server_url";

export const loadServerUrl = async (): Promise<string> =>
  (await SecureStore.getItemAsync(SERVER_URL_KEY)) ?? process.env.EXPO_PUBLIC_SERVER_URL ?? "";

export const saveServerUrl = (url: string): Promise<void> => SecureStore.setItemAsync(SERVER_URL_KEY, url);

/** "http://192.168.1.20:3000" -> "ws://192.168.1.20:3000/ws" */
export const toSignalingUrl = (serverUrl: string): string => `${serverUrl.replace(/^http/, "ws")}/ws`;

/** Microphone is required; notifications only make the active-call notice visible on Android 13+. */
export async function requestCallPermissions(): Promise<boolean> {
  const result = await PermissionsAndroid.requestMultiple([
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
  ]);
  return result[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] === PermissionsAndroid.RESULTS.GRANTED;
}
