import { StyleSheet, Text, View } from "react-native";
import { colors, spacing, type } from "../theme";
import { Avatar, CallButton, EncryptedBadge } from "../ui";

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
        <Avatar name={callerName} size={120} />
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
  peer: { alignItems: "center", gap: spacing.lg, marginTop: spacing.xxl },
  row: { flexDirection: "row", justifyContent: "space-around", marginBottom: spacing.xl }
});
