import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { CallContext, CallManager, CallState } from "@securecall/client-core";
import CallService from "../../modules/call-service";
import { colors, radius, spacing, type } from "../theme";
import { Avatar, CallButton, EncryptedBadge } from "../ui";

interface Props {
  calls: CallManager;
  state: CallState;
  context: CallContext | null;
  status: string;
}

export function CallScreen({ calls, state, context, status }: Props) {
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(false);
  const elapsed = useElapsed(state === "in-call" ? context?.startedAt : undefined);
  const name = context?.peerUsername ?? "Contact";

  const label =
    state === "in-call" ? elapsed : state === "ended" ? context?.endedReason ?? "Call ended" : status || "Connecting…";

  function toggleSpeaker() {
    CallService.setSpeakerOn(!speaker);
    setSpeaker(!speaker);
  }

  return (
    <View style={styles.container}>
      <View style={styles.peer}>
        <EncryptedBadge />
        <Avatar name={name} size={120} />
        <Text style={type.title}>{name}</Text>
        <Text style={[type.body, { color: state === "ended" ? colors.danger : colors.textMuted }]}>{label}</Text>
        {state === "in-call" && <SafetyCode code={context?.safetyCode} unavailable={context?.safetyCodeUnavailable} />}
      </View>

      <View style={styles.controls}>
        <View style={styles.row}>
          <CallButton icon={muted ? "mic-off" : "mic"} label={muted ? "Unmute" : "Mute"} active={muted} onPress={() => setMuted(calls.toggleMute())} />
          <CallButton icon="volume-high" label="Speaker" active={speaker} onPress={toggleSpeaker} />
        </View>
        <CallButton icon="call" label="End" color={colors.danger} onPress={() => calls.hangup()} />
      </View>
    </View>
  );
}

/** Never says "verified": only the two people can confirm the codes match. */
function SafetyCode({ code, unavailable }: { code?: string; unavailable?: boolean }) {
  if (code) {
    return (
      <View style={styles.safety}>
        <Text style={type.label}>Safety code</Text>
        <Text style={styles.safetyDigits} numberOfLines={1} adjustsFontSizeToFit accessibilityLabel={`Safety code ${code.split("").join(" ")}`}>
          {code}
        </Text>
        <Text style={[type.caption, styles.center]}>Read this code aloud. If it doesn't match, hang up.</Text>
      </View>
    );
  }
  if (unavailable) {
    return (
      <View style={styles.safety}>
        <Text style={[type.caption, styles.center, { color: colors.danger }]}>
          Safety code unavailable: this call can't be verified.
        </Text>
      </View>
    );
  }
  return null;
}

function useElapsed(startedAt: number | undefined): string {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!startedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);
  if (!startedAt) return "00:00";
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: "space-between", paddingVertical: spacing.xxl, paddingHorizontal: spacing.xl },
  peer: { alignItems: "center", gap: spacing.lg, marginTop: spacing.xxl },
  controls: { alignItems: "center", gap: spacing.xxl, marginBottom: spacing.xl },
  row: { flexDirection: "row", gap: 56 },
  safety: {
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignSelf: "stretch"
  },
  safetyDigits: { fontSize: 26, fontWeight: "700", color: colors.text, letterSpacing: 2, fontVariant: ["tabular-nums"] },
  center: { textAlign: "center" }
});
