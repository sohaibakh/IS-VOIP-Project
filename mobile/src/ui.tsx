import { useState, type ReactNode } from "react";
import { Animated, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import { Feather } from "@expo/vector-icons";
import { Rise, useReducedMotion, useToggle } from "./motion";
import { colors, spacing, type } from "./theme";

type IconName = keyof typeof Feather.glyphMap | "hangup";

function Icon({ name, color }: { name: IconName; color: string }) {
  return name === "hangup" ? (
    <Feather name="phone" size={20} color={color} style={styles.hangup} />
  ) : (
    <Feather name={name} size={20} color={color} />
  );
}

const BUTTONS = {
  primary: { background: colors.ink, pressed: "#35322D", text: colors.paper, border: "transparent" },
  outline: { background: "transparent", pressed: "rgba(13,13,13,0.08)", text: colors.ink, border: colors.ink },
  quiet: { background: "transparent", pressed: "rgba(13,13,13,0.08)", text: colors.ink, border: "transparent" },
  paper: { background: colors.paper, pressed: colors.sand, text: colors.ink, border: "transparent" },
  ghost: { background: "transparent", pressed: "rgba(244,240,234,0.12)", text: colors.paper, border: colors.onDarkSoft },
  danger: { background: colors.danger, pressed: "#A92C23", text: "#FFFFFF", border: "transparent" }
};

export function Button(props: {
  title?: string;
  onPress: () => void;
  variant?: keyof typeof BUTTONS;
  icon?: IconName;
  large?: boolean;
  disabled?: boolean;
  /** For toggles such as Speaker: filled while on. */
  selected?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { variant = "primary", selected, disabled } = props;
  const look = BUTTONS[selected ? "paper" : variant];
  const reduced = useReducedMotion();
  const [pressed, setPressed] = useState(false);
  const press = useToggle(pressed); // feedback starts on press, then springs back
  const scale = press.interpolate({ inputRange: [0, 1], outputRange: [1, reduced ? 1 : 0.97] });

  return (
    <Animated.View style={[props.style, { transform: [{ scale }] }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={props.accessibilityLabel ?? props.title}
        accessibilityState={{ disabled, selected }}
        disabled={disabled}
        onPress={props.onPress}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={[
          styles.button,
          props.large && styles.buttonLarge,
          variant === "quiet" && styles.buttonQuiet,
          { backgroundColor: pressed ? look.pressed : look.background, borderColor: look.border, opacity: disabled ? 0.45 : 1 }
        ]}
      >
        {props.icon && <Icon name={props.icon} color={look.text} />}
        {props.title !== undefined && (
          <Text style={[type.strong, styles.buttonText, { color: look.text }]} numberOfLines={1}>
            {props.title}
          </Text>
        )}
      </Pressable>
    </Animated.View>
  );
}

export function Field(props: TextInputProps & { label: string; hint?: string }) {
  const { label, hint, ...input } = props;
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.inkSoft}
        selectionColor={colors.line}
        cursorColor={colors.ink}
        autoCapitalize="none"
        autoCorrect={false}
        {...input}
        style={[styles.input, focused && styles.inputFocused]}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
      {hint && <Text style={[type.small, { color: colors.inkSoft }]}>{hint}</Text>}
    </View>
  );
}

/** Two choices with a black block that slides between them. */
export function Segmented(props: { options: [string, string]; second: boolean; onChange: (second: boolean) => void; disabled?: boolean }) {
  const [width, setWidth] = useState(0);
  const position = useToggle(props.second);
  const translateX = position.interpolate({ inputRange: [0, 1], outputRange: [0, width / 2] });
  return (
    <View style={styles.segmented} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Animated.View style={[styles.segmentBlock, { transform: [{ translateX }] }]} />
      {props.options.map((option, i) => {
        const selected = props.second === (i === 1);
        return (
          <Pressable
            key={option}
            accessibilityRole="button"
            accessibilityState={{ selected, disabled: props.disabled }}
            disabled={props.disabled}
            onPress={() => props.onChange(i === 1)}
            style={styles.segment}
          >
            <Text style={[type.strong, { color: selected ? colors.paper : colors.ink }]}>{option}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Square monogram, like the team slide. The large one is for black backgrounds. */
export function Monogram({ name, large }: { name: string; large?: boolean }) {
  const size = large ? 80 : 48;
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      style={[styles.monogram, { width: size, height: size, backgroundColor: large ? colors.paper : colors.ink }]}
    >
      <Text style={[type.heavy, { fontSize: large ? 36 : 20, color: large ? colors.ink : colors.paper }]}>{name.charAt(0).toUpperCase()}</Text>
    </View>
  );
}

/** The striped triangle from the project deck. */
export function Logo({ color, width = 36 }: { color: string; width?: number }) {
  const unit = width / 84;
  return (
    <View importantForAccessibility="no-hide-descendants" style={{ width, height: 76 * unit }}>
      {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
        const half = 4.7 * (i + 1) * unit;
        return (
          <View
            key={i}
            style={[styles.logoPart, { left: 42 * unit - half, top: (4.9 + i * 8.45) * unit, width: half * 2, height: 3 * unit, backgroundColor: color }]}
          />
        );
      })}
      <View
        style={[
          styles.logoPart,
          styles.logoTriangle,
          { left: 17 * unit, top: 27 * unit, borderLeftWidth: 25 * unit, borderRightWidth: 25 * unit, borderBottomWidth: 49 * unit, borderBottomColor: color }
        ]}
      />
    </View>
  );
}

export function Notice({ text, isError }: { text: string; isError?: boolean }) {
  if (!text) return null;
  return (
    <Rise key={text}>
      <View accessibilityLiveRegion="polite" style={[styles.notice, isError && styles.noticeError]}>
        <Text style={[type.strong, { color: isError ? colors.dangerText : colors.ink }]}>{text}</Text>
      </View>
    </Rise>
  );
}

/** Sand panel with a heading. */
export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={[type.heading, { color: colors.ink }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  hangup: { transform: [{ rotate: "135deg" }] },
  button: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderWidth: 1.5
  },
  buttonLarge: { minHeight: 58 },
  buttonQuiet: { paddingHorizontal: spacing.md },
  buttonText: { flexShrink: 1 },
  field: { gap: spacing.sm },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "600", color: colors.ink },
  input: { minHeight: 50, borderWidth: 1.5, borderColor: colors.line, paddingHorizontal: 14.5, paddingVertical: 10, color: colors.ink, fontSize: 16 },
  // Less padding makes up for the thicker border, so the text doesn't move
  inputFocused: { borderWidth: 3, borderColor: colors.ink, paddingHorizontal: 13, paddingVertical: 8.5 },
  segmented: { flexDirection: "row", backgroundColor: colors.sand },
  segmentBlock: { position: "absolute", left: 0, top: 0, bottom: 0, width: "50%", backgroundColor: colors.ink },
  segment: { flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center" },
  monogram: { alignItems: "center", justifyContent: "center" },
  logoPart: { position: "absolute" },
  logoTriangle: { width: 0, height: 0, borderLeftColor: "transparent", borderRightColor: "transparent" },
  notice: { backgroundColor: colors.sand, paddingHorizontal: spacing.lg, paddingVertical: 14 },
  noticeError: { backgroundColor: colors.dangerSoft },
  panel: { backgroundColor: colors.sand, padding: spacing.xl, gap: spacing.lg }
});
