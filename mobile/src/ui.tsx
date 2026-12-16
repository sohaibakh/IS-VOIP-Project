import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing, type } from "./theme";

type IconName = keyof typeof Ionicons.glyphMap;

export function Button(props: {
  title: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "danger";
  loading?: boolean;
  disabled?: boolean;
}) {
  const { variant = "primary", loading, disabled } = props;
  const bg = variant === "primary" ? colors.accent : variant === "danger" ? colors.danger : colors.surfaceRaised;
  const fg = variant === "primary" ? colors.accentText : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={props.onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [styles.button, { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }]}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[styles.buttonText, { color: fg }]}>{props.title}</Text>}
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label: string }) {
  const { label, style, ...input } = props;
  return (
    <View style={styles.field}>
      <Text style={type.label}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        style={[styles.input, style]}
        {...input}
      />
    </View>
  );
}

export function Avatar({ name, size = 44 }: { name: string; size?: number }) {
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={{ color: colors.accent, fontSize: size * 0.4, fontWeight: "700" }}>
        {name.slice(0, 2).toUpperCase()}
      </Text>
    </View>
  );
}

/** Round icon button used on call screens. */
export function CallButton(props: { icon: IconName; label: string; onPress: () => void; color?: string; active?: boolean }) {
  const bg = props.color ?? (props.active ? colors.text : colors.surfaceRaised);
  const fg = props.color ? "#fff" : props.active ? colors.bg : colors.text;
  return (
    <View style={styles.callButtonWrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={props.label}
        onPress={props.onPress}
        style={({ pressed }) => [styles.callButton, { backgroundColor: bg, opacity: pressed ? 0.8 : 1 }]}
      >
        <Ionicons name={props.icon} size={28} color={fg} />
      </Pressable>
      <Text style={type.caption}>{props.label}</Text>
    </View>
  );
}

export function EncryptedBadge() {
  return (
    <View style={styles.badge}>
      <Ionicons name="lock-closed" size={12} color={colors.accent} />
      <Text style={[type.caption, { color: colors.accent }]}>End-to-end encrypted</Text>
    </View>
  );
}

export function ErrorText({ children }: { children: string | null }) {
  return children ? <Text style={styles.error}>{children}</Text> : null;
}

const styles = StyleSheet.create({
  button: { height: 52, borderRadius: radius.md, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.xl },
  buttonText: { fontSize: 16, fontWeight: "600" },
  field: { gap: spacing.sm },
  input: {
    height: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    color: colors.text,
    paddingHorizontal: spacing.lg,
    fontSize: 16
  },
  avatar: { backgroundColor: colors.surfaceRaised, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border },
  callButtonWrap: { alignItems: "center", gap: spacing.sm },
  callButton: { width: 68, height: 68, borderRadius: 34, alignItems: "center", justifyContent: "center" },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: "rgba(46,196,166,0.12)"
  },
  error: { color: colors.danger, fontSize: 14 }
});
