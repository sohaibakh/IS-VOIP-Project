import { useState } from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LoginRequestSchema, RegisterRequestSchema } from "@securecall/shared";
import type { ApiClient, SessionStorageLike } from "@securecall/client-core";
import { createApi } from "../client";
import { Reveal, Rise } from "../motion";
import { colors, gutter, spacing, type } from "../theme";
import { Button, Field, Logo, Notice, Segmented } from "../ui";

interface Props {
  initialServerUrl: string;
  storage: SessionStorageLike;
  onAuthenticated: (serverUrl: string, api: ApiClient) => Promise<void>;
}

export function AuthScreen({ initialServerUrl, storage, onAuthenticated }: Props) {
  const insets = useSafeAreaInsets();
  const [register, setRegister] = useState(false);
  const [serverUrl, setServerUrl] = useState(initialServerUrl);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit() {
    const url = serverUrl.trim().replace(/\/+$/, "");
    if (!/^https?:\/\/[^/]+$/.test(url)) {
      setError("Server address must look like http://192.168.1.20:3000");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const api = createApi(url, storage);
      const credentials = { username: username.trim(), password };
      if (register) {
        await api.register(validated(RegisterRequestSchema.safeParse({ ...credentials, inviteCode: inviteCode.trim() })));
      } else {
        await api.login(validated(LoginRequestSchema.safeParse(credentials)));
      }
      await onAuthenticated(url, api);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  function changeMode(next: boolean) {
    setRegister(next);
    setError("");
  }

  const action = register ? "Create account" : "Log in";
  const busy = register ? "Creating account…" : "Logging in…";

  return (
    <KeyboardAvoidingView style={styles.page} behavior="padding">
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xxl }} keyboardShouldPersistTaps="handled" overScrollMode="never">
        <View style={[styles.hero, { paddingTop: insets.top + spacing.xl }]}>
          <View style={styles.heroTop}>
            <Logo color={colors.paper} />
            <Text style={[type.strong, { color: colors.paper }]}>Closed and invite-only</Text>
          </View>
          <View style={styles.heroText}>
            <Text accessibilityRole="header" style={[type.display, { color: colors.paper }]}>
              {"Secure\nCall"}
            </Text>
            <Text style={[type.body, { color: colors.onDarkSoft }]}>Private, end-to-end encrypted voice calls.</Text>
          </View>
        </View>

        <Rise style={styles.panel}>
          <Text accessibilityRole="header" style={[type.title, { color: colors.ink }]}>
            {register ? "Create account" : "Welcome back"}
          </Text>
          <Segmented options={["Log in", "Register"]} second={register} onChange={changeMode} disabled={loading} />

          <View>
            <View style={styles.fields}>
              <Field label="Server" value={serverUrl} onChangeText={setServerUrl} placeholder="http://192.168.1.20:3000" keyboardType="url" />
              <Field label="Username" value={username} onChangeText={setUsername} autoComplete="username" />
              <Field
                label="Password"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoComplete={register ? "new-password" : "current-password"}
                hint={register ? "At least 8 characters" : undefined}
                onSubmitEditing={register ? undefined : submit}
              />
            </View>
            <Reveal open={register}>
              <View style={styles.invite}>
                <Field
                  label="Invite code"
                  value={inviteCode}
                  onChangeText={setInviteCode}
                  placeholder="sc_inv_…"
                  editable={register}
                  onSubmitEditing={submit}
                />
              </View>
            </Reveal>
          </View>

          <Notice text={error} isError />
          <Button title={loading ? busy : action} onPress={submit} disabled={loading} large />
        </Rise>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function validated<T>(result: { success: true; data: T } | { success: false; error: { issues: { message: string }[] } }): T {
  if (!result.success) throw new Error(result.error.issues[0]?.message ?? "Invalid input");
  return result.data;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  hero: { backgroundColor: colors.ink, paddingHorizontal: gutter, paddingBottom: spacing.xxl, gap: 40 },
  heroTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  heroText: { gap: spacing.lg },
  panel: { paddingHorizontal: gutter, paddingTop: spacing.xxl, gap: spacing.xl },
  fields: { gap: gutter },
  invite: { paddingTop: gutter }
});
