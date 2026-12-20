// Incoming-call push (docs/push.md): FCM token registration, the ringing call notification
// and declining from that notification. Imported from index.ts so the background tasks exist
// before the app starts (also in headless runs, when the app was killed).
import { AppRegistry, Platform } from "react-native";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import * as TaskManager from "expo-task-manager";
import {
  createSignalingClient,
  loadAsyncStorage,
  parseIncomingCallPush,
  type ApiClient
} from "@securecall/client-core";
import CallService from "../modules/call-service";
import { createApi } from "./client";
import * as platform from "./platform";

const PUSH_TASK = "securecall-incoming-call-push";
// Must match DeclineCallTaskService.TASK_NAME in modules/call-service
const DECLINE_TASK = "SecureCallDeclineCall";
const DEVICE_ID_KEY = "securecall_push_device_id";
const DECLINE_TIMEOUT_MS = 10_000;

/** Rings with Accept/Decline buttons (native CallStyle notification, see modules/call-service). */
export function showIncomingCallNotification(callerName: string, callId: string): void {
  CallService.showIncomingCall(callId, callerName);
}

export function dismissIncomingCallNotification(callId: string): void {
  CallService.cancelIncomingCall(callId);
}

/**
 * Asks for notification permission, registers this phone's FCM token with the server (POST /api/devices)
 * and re-registers when FCM rotates the token. Returns a function that stops listening for new tokens.
 */
export async function registerForPush(api: ApiClient): Promise<() => void> {
  if (Platform.OS !== "android") return () => {};
  const permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) return () => {};

  const register = async (token: string) => {
    const { id } = await api.registerDevice("android", token);
    await SecureStore.setItemAsync(DEVICE_ID_KEY, id);
  };

  const { data } = await Notifications.getDevicePushTokenAsync();
  await register(String(data));
  const subscription = Notifications.addPushTokenListener((token) => {
    register(String(token.data)).catch((err) => console.warn("Push token re-registration failed", err));
  });
  return () => subscription.remove();
}

/** On logout: removes this phone from the server (DELETE /api/devices/:id) so it stops getting this user's calls. */
export async function unregisterPush(api: ApiClient): Promise<void> {
  const deviceId = await SecureStore.getItemAsync(DEVICE_ID_KEY);
  if (!deviceId) return;
  try {
    await api.unregisterDevice(deviceId);
  } finally {
    await SecureStore.deleteItemAsync(DEVICE_ID_KEY);
  }
}

/**
 * Decline pressed while the app wasn't running: connect with the saved session, wait for the server to
 * re-send `incoming-call` for this call (docs/push.md), answer it with `call-reject`, and disconnect.
 */
export async function declineCallInBackground({ callId }: { callId: string }): Promise<void> {
  const [storage, serverUrl] = await Promise.all([loadAsyncStorage(platform.secureStorage), platform.loadServerUrl()]);
  if (!serverUrl) return;
  const api = createApi(serverUrl, storage);
  if (!api.isAuthenticated()) return;

  const signaling = createSignalingClient({
    url: platform.toSignalingUrl(serverUrl),
    WebSocket,
    generateId: platform.generateId,
    getToken: () => api.getToken()
  });

  await new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      unsubscribe();
      signaling.close();
      resolve();
    };
    // If the call already ended, the server sends no incoming-call: give up after a while
    const timer = setTimeout(finish, DECLINE_TIMEOUT_MS);
    const unsubscribe = signaling.on("incoming-call", (message) => {
      if (message.payload.callId !== callId) return;
      signaling.sendCallReject(callId, "declined");
      // Give the message a moment to leave before closing the socket
      setTimeout(finish, 500);
    });
    signaling.connect();
  });
}

// Data-only push while the app is in the background or killed: ring.
TaskManager.defineTask<Notifications.NotificationTaskPayload>(PUSH_TASK, async ({ data }) => {
  if (!data || "actionIdentifier" in data) return;
  const push = parseIncomingCallPush(data.data);
  if (push) showIncomingCallNotification(push.fromName, push.callId);
});

if (Platform.OS === "android") {
  Notifications.registerTaskAsync(PUSH_TASK).catch((err) => console.warn("Could not register push task", err));
  AppRegistry.registerHeadlessTask(DECLINE_TASK, () => declineCallInBackground);
}
