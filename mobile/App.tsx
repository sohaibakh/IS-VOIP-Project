import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Alert, AppState, StyleSheet } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { ApiError, loadAsyncStorage, type ApiClient, type CallContext, type CallState, type SessionStorageLike } from "@securecall/client-core";
import type { Contact } from "@securecall/shared";
import CallService, { type CallActionEvent } from "./modules/call-service";
import { connectClients, createApi, disconnectClients, type Clients } from "./src/client";
import { loadServerUrl, requestCallPermissions, saveServerUrl, secureStorage } from "./src/platform";
import { dismissIncomingCallNotification, registerForPush, showIncomingCallNotification, unregisterPush } from "./src/push";
import { AuthScreen } from "./src/screens/AuthScreen";
import { CallScreen } from "./src/screens/CallScreen";
import { ContactsScreen } from "./src/screens/ContactsScreen";
import { IncomingCallScreen } from "./src/screens/IncomingCallScreen";
import { colors } from "./src/theme";

const ACTIVE_STATES: CallState[] = ["calling", "connecting", "in-call"];

export default function App() {
  const [storage, setStorage] = useState<SessionStorageLike | null>(null);
  const [serverUrl, setServerUrl] = useState("");
  const [clients, setClients] = useState<Clients | null>(null);
  const [call, setCall] = useState<{ state: CallState; context: CallContext | null }>({ state: "idle", context: null });
  const [status, setStatus] = useState("");
  const serviceRunning = useRef(false);
  const stopPushTokenUpdates = useRef<(() => void) | null>(null);
  const ringingCallId = useRef<string | null>(null);
  // Accept/Decline pressed on the notification before the server's incoming-call reached the app
  const pendingCallAction = useRef<CallActionEvent | null>(null);

  async function start(url: string, api: ApiClient) {
    try {
      setClients(await connectClients(url, api));
      await saveServerUrl(url);
      // Not awaited: calls work without push, it only adds "ring while the app is closed"
      registerForPush(api)
        .then((stop) => (stopPushTokenUpdates.current = stop))
        .catch((err) => console.warn("Push registration failed", err));
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 401) api.clearSession();
      else Alert.alert("Can't reach server", err instanceof Error ? err.message : String(err));
    }
  }

  // Restore the saved session on launch
  useEffect(() => {
    (async () => {
      const [restored, url] = await Promise.all([loadAsyncStorage(secureStorage), loadServerUrl()]);
      setServerUrl(url);
      if (url) {
        const api = createApi(url, restored);
        if (api.isAuthenticated()) await start(url, api);
      }
      setStorage(restored);
    })();
  }, []);

  useEffect(() => {
    if (!clients) return;
    const { calls, signaling } = clients;

    // Accept/Decline from the ringing notification. "show" (tapped the notification) just opens the app.
    const applyCallAction = (event: CallActionEvent) => {
      if (event.action === "accept") acceptCall();
      else if (event.action === "decline") calls.rejectCall("declined");
    };
    const onCallAction = (event: CallActionEvent) => {
      if (event.action === "show") return;
      if (ringingCallId.current === event.callId) applyCallAction(event);
      else pendingCallAction.current = event; // incoming-call not received yet (app just woke up)
    };

    const unsubscribers = [
      calls.onStateChange((state, context) => {
        setCall({ state, context });
        if (state === "ended" && context?.securityBlocked) {
          Alert.alert("Call blocked", context.endedReason ?? "The contact's security key changed.");
        }
        if (state === "idle") setStatus("");
        if (state === "ringing" && context) {
          ringingCallId.current = context.callId;
          const pending = pendingCallAction.current;
          pendingCallAction.current = null;
          if (pending?.callId === context.callId) {
            applyCallAction(pending);
          } else if (AppState.currentState !== "active") {
            // App in the background: the in-app screen is invisible, so ring with the notification
            showIncomingCallNotification(context.peerUsername ?? "Someone", context.callId);
          }
        } else if (ringingCallId.current) {
          dismissIncomingCallNotification(ringingCallId.current);
          ringingCallId.current = null;
        }
        // Over the lock screen while a call rings or runs (the full-screen notification opens the app there)
        CallService.setShowWhenLocked(state === "ringing" || ACTIVE_STATES.includes(state));
        // Foreground service runs exactly while a call is active (needed on Android to keep the mic in background)
        const active = ACTIVE_STATES.includes(state);
        if (active && !serviceRunning.current) {
          CallService.start(context?.peerUsername ?? "SecureCall", "Encrypted call in progress");
          serviceRunning.current = true;
        } else if (!active && serviceRunning.current) {
          CallService.stop();
          serviceRunning.current = false;
        }
      }),
      calls.onStatusMessage((text) => setStatus(text)),
      signaling.on("auth-error", () => logout())
    ];
    const actionSubscription = CallService.addListener("onCallAction", onCallAction);
    // The app was opened (or woken) by a notification button before this listener existed
    const launchAction = CallService.consumeCallAction();
    if (launchAction) onCallAction(launchAction);

    return () => {
      unsubscribers.forEach((unsubscribe) => unsubscribe());
      actionSubscription.remove();
    };
  }, [clients]);

  async function logout() {
    if (!clients) return;
    const current = clients;
    stopPushTokenUpdates.current?.();
    stopPushTokenUpdates.current = null;
    // Unregister while the session token is still valid, but don't let a slow network block logging out
    await Promise.race([
      unregisterPush(current.api).catch((err) => console.warn("Push unregistration failed", err)),
      new Promise((resolve) => setTimeout(resolve, 3000))
    ]);
    disconnectClients(current);
    current.api.clearSession();
    setClients(null);
  }

  async function withMicrophone(action: () => Promise<void>, onDenied?: () => void) {
    if (await requestCallPermissions()) {
      action().catch(() => {
        // The call manager reports failures through onStatusMessage
      });
    } else {
      onDenied?.();
      Alert.alert("Microphone access needed", "Allow microphone access in Settings to make and receive calls.");
    }
  }

  function placeCall(contact: Contact) {
    if (clients) withMicrophone(() => clients.calls.startCall(contact.userId, contact.username));
  }

  function acceptCall() {
    if (clients) withMicrophone(() => clients.calls.acceptCall(), () => clients.calls.rejectCall());
  }

  let screen: ReactNode;
  if (!storage) {
    screen = <ActivityIndicator style={styles.center} color={colors.accent} size="large" />;
  } else if (!clients) {
    screen = <AuthScreen initialServerUrl={serverUrl} storage={storage} onAuthenticated={start} />;
  } else if (call.state === "ringing") {
    screen = (
      <IncomingCallScreen
        callerName={call.context?.peerUsername ?? "Unknown"}
        onAccept={acceptCall}
        onDecline={() => clients.calls.rejectCall()}
      />
    );
  } else if (call.state !== "idle") {
    screen = <CallScreen calls={clients.calls} state={call.state} context={call.context} status={status} />;
  } else {
    screen = <ContactsScreen clients={clients} onCall={placeCall} onLogout={logout} />;
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <SafeAreaView style={styles.root}>{screen}</SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1 }
});
