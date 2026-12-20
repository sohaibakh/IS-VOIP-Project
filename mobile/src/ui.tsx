import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing, type } from "./theme";

type IconName = keyof typeof Ionicons.glyphMap;

export function Button(props: {
  title: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "danger";
  icon?: IconName;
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
      style={({ pressed }) => [
        styles.button,
        variant === "secondary" && styles.buttonSecondary,
        { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] }
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.buttonInner}>
          {props.icon && <Ionicons name={props.icon} size={18} color={fg} />}
          <Text style={[styles.buttonText, { color: fg }]}>{props.title}</Text>
        </View>
      )}
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label: string }) {
  const { label, style, onFocus, onBlur, ...input } = props;
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={type.label}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.textFaint}
        selectionColor={colors.accent}
        cursorColor={colors.accent}
        autoCapitalize="none"
        autoCorrect={false}
        style={[styles.input, focused && styles.inputFocused, style]}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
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

/**
 * Concentric rings around the peer's avatar (same signature as the web client):
 * they pulse outwards while ringing/connecting and sit still once the call is connected.
 */
export function PulseRings({ size = 220, mode, children }: { size?: number; mode: "pulse" | "steady" | "none"; children: ReactNode }) {
  const progress = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;

  useEffect(() => {
    if (mode !== "pulse") {
      progress.forEach((p) => p.setValue(0));
      return;
    }
    // Same 2.4s period for every ring, staggered once at the start so they stay evenly spaced
    const animations = progress.map((p, i) =>
      Animated.sequence([
        Animated.delay(i * 800),
        Animated.loop(Animated.timing(p, { toValue: 1, duration: 2400, easing: Easing.out(Easing.cubic), useNativeDriver: true }))
      ])
    );
    animations.forEach((a) => a.start());
    return () => animations.forEach((a) => a.stop());
  }, [mode, progress]);

  const ring = { position: "absolute" as const, width: size, height: size, borderRadius: size / 2, borderWidth: 1 };

  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      {mode === "pulse" &&
        progress.map((p, i) => (
          <Animated.View
            key={i}
            style={[
              ring,
              {
                borderColor: "rgba(46,196,166,0.45)",
                opacity: p.interpolate({ inputRange: [0, 0.02, 1], outputRange: [0, 0.9, 0] }),
                transform: [{ scale: p.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.05] }) }]
              }
            ]}
          />
        ))}
      {mode === "steady" &&
        [0.72, 0.86, 1].map((scale, i) => (
          <View
            key={i}
            style={[ring, { borderColor: `rgba(46,196,166,${[0.45, 0.22, 0.1][i]})`, transform: [{ scale }] }]}
          />
        ))}
      {children}
    </View>
  );
}

/** Round icon button used on call screens. */
export function CallButton(props: { icon: IconName; label: string; onPress: () => void; color?: string; active?: boolean }) {
  const bg = props.color ?? (props.active ? colors.text : colors.surfaceRaised);
  const fg = props.color ? (props.color === colors.accent ? colors.accentText : "#fff") : props.active ? colors.bg : colors.text;
  return (
    <View style={styles.callButtonWrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={props.label}
        accessibilityState={{ selected: props.active }}
        onPress={props.onPress}
        style={({ pressed }) => [
          styles.callButton,
          !props.color && !props.active && styles.callButtonNeutral,
          { backgroundColor: bg, opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.95 : 1 }] }
        ]}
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
      <Text style={[type.caption, { color: colors.accent, fontWeight: "600" }]}>End-to-end encrypted</Text>
    </View>
  );
}

/** Coloured dot + label, e.g. call state or connection state. */
export function StatusLine({ color, children }: { color: string; children: string }) {
  return (
    <View style={styles.statusLine}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={[type.body, { color }]}>{children}</Text>
    </View>
  );
}

export function ErrorText({ children }: { children: string | null }) {
  return children ? (
    <View style={styles.error}>
      <Ionicons name="alert-circle" size={16} color={colors.danger} />
      <Text style={styles.errorText}>{children}</Text>
    </View>
  ) : null;
}

const styles = StyleSheet.create({
  button: { height: 52, borderRadius: radius.md, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.xl },
  buttonSecondary: { borderWidth: 1, borderColor: colors.border },
  buttonInner: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  buttonText: { fontSize: 16, fontWeight: "600" },
  field: { gap: spacing.sm },
  input: {
    height: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    color: colors.text,
    paddingHorizontal: spacing.lg,
    fontSize: 16
  },
  inputFocused: { borderColor: colors.accent },
  avatar: { backgroundColor: colors.surfaceRaised, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.borderStrong },
  callButtonWrap: { alignItems: "center", gap: spacing.sm },
  callButton: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center" },
  callButtonNeutral: { borderWidth: 1, borderColor: colors.border },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.accentSoft
  },
  statusLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  error: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: "rgba(229,72,77,0.35)"
  },
  errorText: { color: "#FF9C9F", fontSize: 14, flex: 1 }
});
