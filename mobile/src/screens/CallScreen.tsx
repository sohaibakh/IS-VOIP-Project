import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { CallContext, CallManager, CallState } from "@securecall/client-core";
import CallService from "../../modules/call-service";
import { Rise, Waveform } from "../motion";
import { colors, gutter, spacing, type } from "../theme";
import { Button, Monogram } from "../ui";

interface Props {
  calls: CallManager;
  state: CallState;
  context: CallContext | null;
  status: { text: string; isError: boolean };
}

/** Stays in place for the whole call; only its contents change. Shown inside WipeLayer. */
export function CallScreen({ calls, state, context, status }: Props) {
  const insets = useSafeAreaInsets();
  const [muted, setMuted] = useState(calls.isMuted());
  const [speaker, setSpeaker] = useState(false);
  const elapsed = useElapsed(context?.startedAt, state === "in-call");
  const name = context?.peerUsername ?? "Contact";

  let label = "Connecting…";
  if (state === "calling") label = "Calling…";
  else if (state === "in-call") label = "Connected";
  else if (state === "ended") label = context?.endedReason ?? "Call ended";
  // Other states already say the same thing in the label
  const note = status.isError || state === "in-call" ? status.text : "";

  function toggleSpeaker() {
    CallService.setSpeakerOn(!speaker);
    setSpeaker(!speaker);
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl }]}>
      <View style={styles.top}>
        <Text accessibilityLiveRegion="polite" style={[type.lead, styles.label]}>
          {label}
        </Text>
        <Text style={[type.lead, styles.timer]}>{elapsed}</Text>
      </View>

      <ScrollView style={styles.flex} contentContainerStyle={styles.main} overScrollMode="never">
        <Monogram name={name} large />
        <Text accessibilityRole="header" style={[type.displaySm, { color: colors.paper }]} numberOfLines={2} adjustsFontSizeToFit>
          @{name}
        </Text>
        <Waveform height={88} live={state === "in-call"} flat={muted || state === "ended"} />
        <Text accessibilityLiveRegion="polite" style={[type.body, { color: status.isError ? colors.errorOnDark : colors.onDarkSoft }]}>
          {note}
        </Text>
        {state === "in-call" && (
          <SafetyCode
            code={context?.safetyCode}
            unavailable={context?.safetyCodeUnavailable}
            verified={context?.peerVerified}
            onCodesMatch={() => calls.markPeerVerified()}
          />
        )}
      </ScrollView>

      <View style={styles.controls}>
        <View style={styles.row}>
          <Button
            title={muted ? "Unmute" : "Mute"}
            icon={muted ? "mic-off" : "mic"}
            variant="ghost"
            selected={muted}
            large
            disabled={state !== "in-call" && state !== "connecting"}
            onPress={() => setMuted(calls.toggleMute())}
            style={styles.flex}
          />
          <Button
            title="Speaker"
            icon="volume-2"
            variant="ghost"
            selected={speaker}
            large
            disabled={state === "ended"}
            onPress={toggleSpeaker}
            style={styles.flex}
          />
        </View>
        <Button title="Hang Up" icon="hangup" variant="danger" large disabled={state === "ended"} onPress={() => calls.hangup()} />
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
      <Rise style={styles.safety}>
        <Text style={[type.strong, { color: colors.paper }]}>Safety code</Text>
        <Text style={styles.digits} numberOfLines={1} adjustsFontSizeToFit accessibilityLabel={`Safety code ${code.split("").join(" ")}`}>
          {code}
        </Text>
        {verified ? (
          <Text style={[type.small, { color: colors.paper }]}>✓ Verified by you: same key as when you compared codes.</Text>
        ) : (
          <>
            <Text style={[type.small, { color: colors.onDarkSoft }]}>Read this code aloud. If it doesn't match, hang up.</Text>
            <Button
              title={failed ? "Could not save. Try again" : "Codes match: remember this key"}
              variant="paper"
              disabled={saving}
              onPress={codesMatch}
            />
          </>
        )}
      </Rise>
    );
  }
  if (unavailable) {
    return (
      <View style={styles.safety}>
        <Text style={[type.small, { color: colors.errorOnDark }]}>Safety code unavailable: this call can't be verified.</Text>
      </View>
    );
  }
  return null;
}

/** Empty before the call connects. After the call the last time stays on screen. */
function useElapsed(startedAt: number | undefined, running: boolean): string {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!startedAt || !running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt, running]);
  if (!startedAt) return "";
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, paddingHorizontal: gutter, gap: spacing.xl },
  top: { flexDirection: "row", justifyContent: "space-between", gap: spacing.lg },
  label: { flex: 1, color: colors.paper },
  timer: { color: colors.paper, fontVariant: ["tabular-nums"] },
  main: { flexGrow: 1, justifyContent: "center", alignItems: "flex-start", gap: spacing.lg },
  safety: { alignSelf: "stretch", gap: spacing.md, paddingTop: spacing.lg, borderTopWidth: 1, borderTopColor: colors.inkSoft },
  digits: { ...type.heavy, fontSize: 26, color: colors.paper, letterSpacing: 1.5, fontVariant: ["tabular-nums"] },
  controls: { gap: spacing.md },
  row: { flexDirection: "row", gap: spacing.md }
});
