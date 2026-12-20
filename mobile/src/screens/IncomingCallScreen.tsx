import { StyleSheet, Text, View } from "react-native";
import { colors, gutter, spacing, type } from "../theme";
import { Button, Monogram } from "../ui";

interface Props {
  callerName: string;
  onAccept: () => void;
  onDecline: () => void;
}

/** The black block shown inside SheetLayer. */
export function IncomingCallScreen({ callerName, onAccept, onDecline }: Props) {
  return (
    <View style={styles.sheet} accessibilityLiveRegion="assertive">
      <Text style={[type.strong, { color: colors.paper }]}>Incoming Voice Call</Text>
      <View style={styles.caller}>
        <Monogram name={callerName} large />
        <View style={styles.name}>
          <Text style={[type.title, { color: colors.paper }]} numberOfLines={2}>
            @{callerName}
          </Text>
          <Text style={[type.strong, { color: colors.onDarkSoft }]}>is calling you…</Text>
        </View>
      </View>
      <View style={styles.actions}>
        <Button title="Decline" icon="hangup" variant="danger" large onPress={onDecline} style={styles.action} />
        <Button title="Accept" icon="phone" variant="paper" large onPress={onAccept} style={styles.action} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { marginHorizontal: gutter, padding: spacing.xl, gap: spacing.xxl, backgroundColor: colors.ink, boxShadow: "0 24px 60px rgba(13,13,13,0.35)" },
  caller: { flexDirection: "row", alignItems: "center", gap: spacing.lg },
  name: { flex: 1, gap: spacing.xs },
  actions: { flexDirection: "row", gap: spacing.md },
  action: { flex: 1 }
});
