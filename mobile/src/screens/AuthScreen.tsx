import { useState } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LoginRequestSchema, RegisterRequestSchema } from "@securecall/shared";
import type { ApiClient, SessionStorageLike } from "@securecall/client-core";
import { createApi } from "../client";
import { colors, radius, spacing, type } from "../theme";
import { Button, ErrorText, Field } from "../ui";

interface Props {
  initialServerUrl: string;
  storage: SessionStorageLike;
  onAuthenticated: (serverUrl: string, api: ApiClient) => void;
}

export function AuthScreen({ initialServerUrl, storage, onAuthenticated }: Props) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [serverUrl, setServerUrl] = useState(initialServerUrl);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    const url = serverUrl.trim().replace(/\/+$/, "");
    if (!/^https?:\/\/[^/]+$/.test(url)) {
      setError("Server address must look like http://192.168.1.20:3000");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const api = createApi(url, storage);
      if (mode === "login") {
        await api.login(validated(LoginRequestSchema.safeParse({ username, password })));
      } else {
        await api.register(validated(RegisterRequestSchema.safeParse({ username, password, inviteCode })));
      }
      onAuthenticated(url, api);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior="padding">
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.brand}>
          <View style={styles.logo}>
            <Ionicons name="shield-checkmark" size={34} color={colors.accent} />
          </View>
          <Text style={type.title}>SecureCall</Text>
          <Text style={type.caption}>Private, end-to-end encrypted voice calls</Text>
        </View>

        <View style={styles.tabs}>
          {(["login", "register"] as const).map((m) => (
            <Pressable key={m} onPress={() => setMode(m)} style={[styles.tab, mode === m && styles.tabActive]}>
              <Text style={[styles.tabText, mode === m && styles.tabTextActive]}>
                {m === "login" ? "Sign in" : "Create account"}
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={[styles.form, styles.card]}>
          <Field
            label="Server"
            value={serverUrl}
            onChangeText={setServerUrl}
            placeholder="http://192.168.1.20:3000"
            keyboardType="url"
          />
          <Field label="Username" value={username} onChangeText={setUsername} placeholder="alice" />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder={mode === "register" ? "At least 8 characters" : "••••••••"}
            secureTextEntry
          />
          {mode === "register" && (
            <Field label="Invite code" value={inviteCode} onChangeText={setInviteCode} placeholder="From an existing member" />
          )}
          <ErrorText>{error}</ErrorText>
          <Button title={mode === "login" ? "Sign in" : "Create account"} onPress={submit} loading={loading} />
        </View>

        <View style={styles.footnote}>
          <Ionicons name="lock-closed" size={12} color={colors.textFaint} />
          <Text style={[type.caption, { color: colors.textFaint }]}>Invite-only · Calls encrypted with WebRTC (DTLS-SRTP)</Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function validated<T>(result: { success: true; data: T } | { success: false; error: { issues: { message: string }[] } }): T {
  if (!result.success) throw new Error(result.error.issues[0]?.message ?? "Invalid input");
  return result.data;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flexGrow: 1, justifyContent: "center", padding: spacing.xl, gap: spacing.xl },
  brand: { alignItems: "center", gap: spacing.sm },
  logo: {
    width: 72,
    height: 72,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: "rgba(46,196,166,0.35)",
    shadowColor: colors.accent,
    shadowOpacity: 0.5,
    shadowRadius: 24,
    elevation: 8,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm
  },
  tabs: { flexDirection: "row", backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.xs, borderWidth: 1, borderColor: colors.border },
  tab: { flex: 1, height: 40, borderRadius: radius.sm, alignItems: "center", justifyContent: "center" },
  tabActive: { backgroundColor: colors.surfaceRaised },
  tabText: { color: colors.textMuted, fontWeight: "600" },
  tabTextActive: { color: colors.text },
  form: { gap: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.xl },
  footnote: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }
});
