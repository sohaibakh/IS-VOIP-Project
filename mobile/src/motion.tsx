import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import { colors } from "./theme";

/** Critically damped spring (no overshoot), response 0.4s: the same curve as --spring on the web. */
const SPRING = { stiffness: 247, damping: 31.4, mass: 1 };

const ReducedMotion = createContext(false);
export const useReducedMotion = () => useContext(ReducedMotion);

export function ReducedMotionProvider({ children }: { children: ReactNode }) {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced, () => {});
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => subscription.remove();
  }, []);
  return <ReducedMotion.Provider value={reduced}>{children}</ReducedMotion.Provider>;
}

/** 0 to 1 while `on`, and back. Starts from wherever it is, so it can be reversed midway. */
export function useToggle(on: boolean, options: { native?: boolean; onSettled?: (on: boolean) => void } = {}): Animated.Value {
  const { native = true } = options;
  const value = useRef(new Animated.Value(on ? 1 : 0)).current;
  const onSettled = useRef(options.onSettled);
  onSettled.current = options.onSettled;

  useEffect(() => {
    const animation = Animated.spring(value, { toValue: on ? 1 : 0, ...SPRING, overshootClamping: true, useNativeDriver: native });
    animation.start(({ finished }) => {
      if (finished) onSettled.current?.(on);
    });
    return () => animation.stop();
  }, [on, native, value]);

  return value;
}

/** Fades in while moving up a little. Plays once, when it appears. */
export function Rise(props: { delay?: number; play?: boolean; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const { delay = 0, play = true } = props;
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(play ? 0 : 1)).current;

  useEffect(() => {
    if (!play) return;
    const animation = Animated.spring(progress, { toValue: 1, ...SPRING, delay, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
    // Empty on purpose: only when it appears
  }, []);

  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [reduced ? 0 : 16, 0] });
  return <Animated.View style={[props.style, { opacity: progress, transform: [{ translateY }] }]}>{props.children}</Animated.View>;
}

/** Opens to the height of its content and closes the same way. */
export function Reveal({ open, children }: { open: boolean; children: ReactNode }) {
  const [contentHeight, setContentHeight] = useState(0);
  const progress = useToggle(open, { native: false }); // height can't use the native driver

  return (
    <Animated.View
      pointerEvents={open ? "auto" : "none"}
      importantForAccessibility={open ? "auto" : "no-hide-descendants"}
      style={{
        overflow: "hidden",
        opacity: progress,
        height: progress.interpolate({ inputRange: [0, 1], outputRange: [0, contentHeight] })
      }}
    >
      <View style={styles.revealContent} onLayout={(e) => setContentHeight(e.nativeEvent.layout.height)}>
        {children}
      </View>
    </Animated.View>
  );
}

/** Keeps a layer mounted, with its last contents, until its closing animation is done. */
function useLayer(open: boolean, children: ReactNode) {
  const [mounted, setMounted] = useState(false);
  const last = useRef(children);
  if (open) last.current = children;

  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  const progress = useToggle(open && mounted, {
    onSettled: (on) => {
      if (!on && !open) setMounted(false);
    }
  });
  return { visible: open || mounted, progress, content: last.current };
}

interface LayerProps {
  open: boolean;
  children: ReactNode;
}

/** Full-screen black block that wipes up from the bottom edge and leaves the same way. */
export function WipeLayer({ open, children }: LayerProps) {
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const { visible, progress, content } = useLayer(open, children);
  if (!visible) return null;

  // A window sliding up over contents that (almost) stay still, like clip-path on the web
  const distance = height * 1.2; // the window height can leave out the system bars
  const windowY = progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] });
  const contentY = progress.interpolate({ inputRange: [0, 1], outputRange: [48 - distance, 0] });

  return (
    <Animated.View
      pointerEvents={open ? "auto" : "none"}
      style={[StyleSheet.absoluteFill, styles.wipe, reduced ? { opacity: progress } : { transform: [{ translateY: windowY }] }]}
    >
      <Animated.View style={[styles.fill, !reduced && { transform: [{ translateY: contentY }] }]}>{content}</Animated.View>
    </Animated.View>
  );
}

/** The page dims and a black block drops in. */
export function SheetLayer({ open, children }: LayerProps) {
  const reduced = useReducedMotion();
  const { visible, progress, content } = useLayer(open, children);
  if (!visible) return null;

  const move = (from: number, to: number) => progress.interpolate({ inputRange: [0, 1], outputRange: [reduced ? to : from, to] });
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={open ? "auto" : "none"}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.veil, { opacity: progress }]} />
      <Animated.View style={[styles.sheet, { opacity: progress, transform: [{ translateY: move(-40, 0) }, { scale: move(0.97, 1) }] }]}>
        {content}
      </Animated.View>
    </View>
  );
}

const BARS = [20, 34, 22, 56, 30, 74, 46, 92, 60, 100, 52, 84, 40, 66, 28, 48, 24, 36, 18];

/** Decorative bars from the cover slide. They show the state of the call, not the real sound level. */
export function Waveform({ height, live, flat }: { height: number; live: boolean; flat: boolean }) {
  const reduced = useReducedMotion();
  const waves = useRef(BARS.map(() => new Animated.Value(0))).current;
  const level = useToggle(!flat);
  const brightness = useToggle(live);

  useEffect(() => {
    if (reduced) {
      waves.forEach((wave) => wave.setValue(1));
      return;
    }
    const animations = waves.map((wave, i) => {
      const beat = { duration: 900 + ((i * 370) % 700), easing: Easing.inOut(Easing.ease), useNativeDriver: true };
      wave.setValue(0);
      // Different lengths and starting points, so the bars never move together
      return Animated.sequence([
        Animated.delay((i * 230) % 1300),
        Animated.loop(Animated.sequence([Animated.timing(wave, { toValue: 1, ...beat }), Animated.timing(wave, { toValue: 0, ...beat })]))
      ]);
    });
    animations.forEach((animation) => animation.start());
    return () => animations.forEach((animation) => animation.stop());
  }, [reduced, waves]);

  const levelScale = level.interpolate({ inputRange: [0, 1], outputRange: [0.08, 1] });
  return (
    <Animated.View
      importantForAccessibility="no-hide-descendants"
      style={[styles.waveform, { height, opacity: brightness.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }) }]}
    >
      {waves.map((wave, i) => {
        const waveScale = wave.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] });
        return (
          <Animated.View
            key={i}
            style={[styles.bar, { height: (height * (BARS[i] ?? 0)) / 100, transform: [{ scaleY: Animated.multiply(waveScale, levelScale) }] }]}
          />
        );
      })}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  revealContent: { position: "absolute", left: 0, right: 0, top: 0 },
  wipe: { backgroundColor: colors.ink, overflow: "hidden" },
  veil: { backgroundColor: "rgba(244,240,234,0.88)" },
  sheet: { flex: 1, justifyContent: "center" },
  waveform: { flexDirection: "row", alignItems: "center", gap: 7 },
  bar: { width: 5, borderRadius: 8, backgroundColor: colors.paper }
});
