import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Alert, StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { ApiError, loadAsyncStorage, type ApiClient, type CallContext, type CallState, type SessionStorageLike } from "@securecall/client-core";
import type { Contact } from "@securecall/shared";
import CallService from "./modules/call-service";
import { connectClients, createApi, disconnectClients, type Clients } from "./src/client";
import { loadServerUrl, requestCallPermissions, saveServerUrl, secureStorage } from "./src/platform";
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

  async function start(url: string, api: ApiClient) {
    try {
      setClients(await connectClients(url, api));
      await saveServerUrl(url);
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
    const unsubscribers = [
      calls.onStateChange((state, context) => {
        setCall({ state, context });
        if (state === "ended" && context?.securityBlocked) {
          Alert.alert("Call blocked", context.endedReason ?? "The contact's security key changed.");
        }
        if (state === "idle") setStatus("");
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
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [clients]);

  function logout() {
    if (!clients) return;
    disconnectClients(clients);
    clients.api.clearSession();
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
