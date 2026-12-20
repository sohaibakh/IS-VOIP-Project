import { useCallback, useEffect, useState } from "react";
import { Alert, FlatList, Pressable, RefreshControl, Share, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Contact } from "@securecall/shared";
import type { ConnectionState } from "@securecall/client-core";
import type { Clients } from "../client";
import { colors, radius, spacing, type } from "../theme";
import { Avatar, Button, ErrorText, Field } from "../ui";

interface Props {
  clients: Clients;
  onCall: (contact: Contact) => void;
  onLogout: () => void;
}

export function ContactsScreen({ clients, onCall, onLogout }: Props) {
  const { api, signaling, verifiedKeys } = clients;
  const [verified, setVerified] = useState<Set<string>>(new Set());
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [connection, setConnection] = useState<ConnectionState>(signaling.getState());
  const [newContact, setNewContact] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const list = await api.getContacts();
      setContacts(list);
      setVerified(await loadVerified(list.map((c) => c.userId)));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load contacts");
    } finally {
      setRefreshing(false);
    }
  }, [api]);

  async function loadVerified(userIds: string[]): Promise<Set<string>> {
    const result = new Set<string>();
    await Promise.all(
      userIds.map(async (id) => {
        try {
          if ((await verifiedKeys.get(id)).length > 0) result.add(id);
        } catch {
          // Unreadable: shown as not verified
        }
      })
    );
    return result;
  }

  function resetKey(contact: Contact) {
    Alert.alert(
      `Reset ${contact.username}'s key?`,
      `Do this only if ${contact.username} reinstalled the app or uses a new device. Compare safety codes again on your next call.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Reset",
          style: "destructive",
          onPress: async () => {
            try {
              await verifiedKeys.remove(contact.userId);
              setVerified((set) => new Set([...set].filter((id) => id !== contact.userId)));
            } catch {
              setError("Could not reset the verification");
            }
          }
        }
      ]
    );
  }

  useEffect(() => {
    refresh();
    return signaling.onStateChange(setConnection);
  }, [refresh, signaling]);

  async function addContact() {
    if (!newContact.trim()) return;
    setAdding(true);
    try {
      const contact = await api.addContact(newContact.trim());
      setContacts((list) => [...list.filter((c) => c.userId !== contact.userId), contact]);
      setNewContact("");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add contact");
    } finally {
      setAdding(false);
    }
  }

  async function shareInvite() {
    try {
      const { code } = await api.createInvite();
      await Share.share({ message: `Join me on SecureCall. Invite code: ${code}` });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create invite");
    }
  }

  const online = connection === "authenticated";

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={{ gap: spacing.xs, flex: 1 }}>
          <View style={styles.brandRow}>
            <Ionicons name="shield-checkmark" size={14} color={colors.accent} />
            <Text style={[type.label, { color: colors.accent }]}>SecureCall</Text>
          </View>
          <Text style={type.title}>Contacts</Text>
          <View style={styles.status}>
            <View style={[styles.dot, { backgroundColor: online ? colors.accent : colors.warning }]} />
            <Text style={type.caption}>
              {api.getCurrentUser()?.username} · {online ? "Online" : "Connecting…"}
            </Text>
          </View>
        </View>
        <View style={styles.headerActions}>
          <IconButton icon="person-add-outline" label="Share invite" onPress={shareInvite} />
          <IconButton icon="log-out-outline" label="Sign out" onPress={onLogout} />
        </View>
      </View>

      <View style={[styles.addRow, styles.card]}>
        <View style={{ flex: 1 }}>
          <Field label="Add contact" value={newContact} onChangeText={setNewContact} placeholder="Username" onSubmitEditing={addContact} />
        </View>
        <View style={{ justifyContent: "flex-end" }}>
          <Button title="Add" icon="person-add" variant="secondary" onPress={addContact} loading={adding} />
        </View>
      </View>
      <ErrorText>{error}</ErrorText>

      <FlatList
        data={contacts}
        keyExtractor={(c) => c.userId}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.accent]} />}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        style={styles.list}
        contentContainerStyle={contacts.length === 0 ? styles.emptyContainer : styles.listContent}
        ListEmptyComponent={
          refreshing ? undefined : (
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Ionicons name="people-outline" size={32} color={colors.accent} />
              </View>
              <Text style={type.heading}>No contacts yet</Text>
              <Text style={[type.caption, { textAlign: "center" }]}>Add someone by username, or share an invite code.</Text>
            </View>
          )
        }
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Avatar name={item.username} />
            <View style={{ flex: 1 }}>
              <Text style={[type.body, { fontWeight: "600" }]} numberOfLines={1}>{item.username}</Text>
              {verified.has(item.userId) ? (
                <Text style={[type.caption, { color: colors.accent }]}>✓ Verified</Text>
              ) : (
                <Text style={[type.caption, { color: colors.textFaint }]}>@{item.username}</Text>
              )}
            </View>
            {verified.has(item.userId) && (
              <IconButton icon="key-outline" label={`Reset ${item.username}'s key`} onPress={() => resetKey(item)} />
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Call ${item.username}`}
              disabled={!online}
              onPress={() => onCall(item)}
              style={({ pressed }) => [styles.callButton, { opacity: !online ? 0.4 : pressed ? 0.8 : 1 }]}
            >
              <Ionicons name="call" size={20} color={colors.accentText} />
            </Pressable>
          </View>
        )}
      />
    </View>
  );
}

function IconButton(props: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.7 : 1 }]}
    >
      <Ionicons name={props.icon} size={22} color={colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.lg, gap: spacing.lg },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", paddingHorizontal: spacing.xs },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg },
  list: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, marginBottom: spacing.lg },
  listContent: { paddingHorizontal: spacing.lg, paddingVertical: spacing.xs },
  headerActions: { flexDirection: "row", gap: spacing.sm },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center"
  },
  status: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  addRow: { flexDirection: "row", gap: spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  callButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  emptyContainer: { flexGrow: 1, padding: spacing.xl },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.accentSoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm
  },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.sm }
});
