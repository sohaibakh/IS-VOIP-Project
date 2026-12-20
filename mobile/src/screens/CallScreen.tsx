import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { CallContext, CallManager, CallState } from "@securecall/client-core";
import CallService from "../../modules/call-service";
import { colors, radius, spacing, type } from "../theme";
import { Avatar, CallButton, EncryptedBadge, PulseRings, StatusLine } from "../ui";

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

  const stateColor = state === "in-call" ? colors.accent : state === "ended" ? colors.danger : state === "calling" ? colors.warning : colors.info;
  const stateText = state === "in-call" ? "Connected" : state === "ended" ? label : state === "calling" ? "Calling…" : "Connecting…";

  return (
    <View style={styles.container}>
      <View style={styles.peer}>
        <EncryptedBadge />
        <PulseRings mode={state === "in-call" ? "steady" : state === "ended" ? "none" : "pulse"}>
          <Avatar name={name} size={120} />
        </PulseRings>
        <Text style={type.title}>{name}</Text>
        <StatusLine color={stateColor}>{stateText}</StatusLine>
        {state === "in-call" ? (
          <Text style={type.mono}>{label}</Text>
        ) : state !== "ended" && status ? (
          <Text style={[type.caption, { textAlign: "center" }]}>{status}</Text>
        ) : null}
        {state === "in-call" && (
          <SafetyCode
            code={context?.safetyCode}
            unavailable={context?.safetyCodeUnavailable}
            verified={context?.peerVerified}
            onCodesMatch={() => calls.markPeerVerified()}
          />
        )}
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

/**
 * "Verified" appears only after the user said the codes matched (now, or in an earlier call
 * with the same key). The app never decides it alone.
 */
function SafetyCode(props: { code?: string; unavailable?: boolean; verified?: boolean; onCodesMatch: () => Promise<boolean> }) {
  const { code, unavailable, verified } = props;
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function codesMatch() {
    setSaving(true);
    const saved = await props.onCodesMatch();
    setSaving(false);
    setFailed(!saved);
  }

  if (code) {
    return (
      <View style={styles.safety}>
        <Text style={type.label}>Safety code</Text>
        <Text style={styles.safetyDigits} numberOfLines={1} adjustsFontSizeToFit accessibilityLabel={`Safety code ${code.split("").join(" ")}`}>
          {code}
        </Text>
        {verified ? (
          <Text style={[type.caption, styles.center, { color: colors.accent, fontWeight: "600" }]}>
            ✓ Verified by you: same key as when you compared codes.
          </Text>
        ) : (
          <>
            <Text style={[type.caption, styles.center]}>Read this code aloud. If it doesn't match, hang up.</Text>
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={codesMatch}
              style={({ pressed }) => [styles.verifyButton, { opacity: saving ? 0.5 : pressed ? 0.8 : 1 }]}
            >
              <Text style={[type.caption, { color: colors.text, fontWeight: "600" }]}>
                {failed ? "Could not save. Try again" : "Codes match: remember this key"}
              </Text>
            </Pressable>
          </>
        )}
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
  peer: { alignItems: "center", gap: spacing.md, marginTop: spacing.lg },
  controls: {
    alignItems: "center",
    gap: spacing.xxl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border
  },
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
  center: { textAlign: "center" },
  verifyButton: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised
  }
});
