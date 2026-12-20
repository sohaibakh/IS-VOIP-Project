import { StyleSheet, Text, View } from "react-native";
import { colors, spacing, type } from "../theme";
import { Avatar, CallButton, EncryptedBadge, PulseRings } from "../ui";

interface Props {
  callerName: string;
  onAccept: () => void;
  onDecline: () => void;
}

export function IncomingCallScreen({ callerName, onAccept, onDecline }: Props) {
  return (
    <View style={styles.container}>
      <View style={styles.peer}>
        <EncryptedBadge />
        <PulseRings mode="pulse">
          <Avatar name={callerName} size={120} />
        </PulseRings>
        <Text style={type.title}>{callerName}</Text>
        <Text style={[type.body, { color: colors.textMuted }]}>Incoming voice call</Text>
      </View>
      <View style={styles.row}>
        <CallButton icon="close" label="Decline" color={colors.danger} onPress={onDecline} />
        <CallButton icon="call" label="Accept" color={colors.accent} onPress={onAccept} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: "space-between", paddingVertical: spacing.xxl, paddingHorizontal: spacing.xl },
  peer: { alignItems: "center", gap: spacing.md, marginTop: spacing.lg },
  row: { flexDirection: "row", justifyContent: "space-around", marginBottom: spacing.xxl, paddingHorizontal: spacing.lg }
});
