import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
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
  row: { flexDirection: "row", gap: 56 }
});
