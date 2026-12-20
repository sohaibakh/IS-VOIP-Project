// React Native implementations of what @securecall/client-core needs injected.
import { PermissionsAndroid } from "react-native";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { mediaDevices, RTCPeerConnection } from "react-native-webrtc";
import { parseForceRelay, type AsyncStorageLike, type CreatePeerConnection, type GetUserMedia } from "@securecall/client-core";

export const generateId = (): string => Crypto.randomUUID();

export const secureStorage: AsyncStorageLike = {
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value),
  removeItem: (key) => SecureStore.deleteItemAsync(key)
};

export const getUserMedia: GetUserMedia = (constraints) => mediaDevices.getUserMedia(constraints);

export const createPeerConnection: CreatePeerConnection = (config) => new RTCPeerConnection(config);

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
