import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, FlatList, KeyboardAvoidingView, RefreshControl, Share, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Contact } from "@securecall/shared";
import type { ConnectionState } from "@securecall/client-core";
import type { Clients } from "../client";
import { Reveal, Rise } from "../motion";
import { colors, gutter, spacing, type } from "../theme";
import { Button, Field, Logo, Monogram, Notice, Panel } from "../ui";

interface Props {
  clients: Clients;
  /** A call is on top of this screen, which stays mounted underneath. */
  covered: boolean;
  /** Why the last call could not start, if it couldn't. */
  callError: string;
  onCall: (contact: Contact) => void;
  onLogout: () => void;
}

const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

export function ContactsScreen({ clients, covered, callError, onCall, onLogout }: Props) {
  const { api, signaling, verifiedKeys } = clients;
  const insets = useSafeAreaInsets();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [verified, setVerified] = useState<Set<string>>(new Set());
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [connection, setConnection] = useState<ConnectionState>(signaling.getState());
  const [newContact, setNewContact] = useState("");
  const [adding, setAdding] = useState(false);
  const [invite, setInvite] = useState("");
  const [inviting, setInviting] = useState(false);
  const [notice, setNotice] = useState({ text: "", isError: false });
  // Only rows the user has not seen yet animate in
  const shownIds = useRef(new Set<string>()).current;

  const showError = (err: unknown, fallback: string) => setNotice({ text: errorText(err, fallback), isError: true });
  const clearNotice = () => setNotice({ text: "", isError: false });

  const loadVerified = useCallback(
    async (list: Contact[]) => {
      const result = new Set<string>();
      await Promise.all(
        list.map(async ({ userId }) => {
          try {
            if ((await verifiedKeys.get(userId)).length > 0) result.add(userId);
          } catch {
            // Unreadable: shown as not verified
          }
        })
      );
      setVerified(result);
    },
    [verifiedKeys]
  );

  const load = useCallback(async () => {
    try {
      const list = await api.getContacts();
      await loadVerified(list);
      setContacts(list);
    } catch (err) {
      showError(err, "Could not load contacts");
    } finally {
      setLoaded(true);
    }
  }, [api, loadVerified]);

  useEffect(() => {
    load();
    return signaling.onStateChange(setConnection);
  }, [load, signaling]);

  // A contact can be verified during a call
  useEffect(() => {
    if (!covered && contacts.length > 0) loadVerified(contacts);
  }, [covered]);

  async function refresh() {
    clearNotice();
    setRefreshing(true);
    await load();
    setRefreshing(false);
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
              setNotice({ text: "Could not reset the verification", isError: true });
            }
          }
        }
      ]
    );
  }

  async function addContact() {
    const username = newContact.trim();
    if (!username) return;
    clearNotice();
    setAdding(true);
    try {
      const contact = await api.addContact(username);
      setContacts((list) => [...list.filter((c) => c.userId !== contact.userId), contact]);
      setNewContact("");
      setNotice({ text: `Added @${contact.username} to contacts`, isError: false });
    } catch (err) {
      showError(err, "Could not add contact");
    } finally {
      setAdding(false);
    }
  }

  async function createInvite() {
    setInviting(true);
    try {
      setInvite((await api.createInvite()).code);
      clearNotice();
    } catch (err) {
      showError(err, "Could not create invite");
    } finally {
      setInviting(false);
    }
  }

  function shareInvite() {
    Share.share({ message: `Join me on SecureCall. Invite code: ${invite}` }).catch((err) => showError(err, "Could not share the invite"));
  }

  const online = connection === "authenticated";
  const shownNotice = notice.text ? notice : { text: callError, isError: true };

  const header = (
    <View>
      <View style={styles.topbar}>
        <View style={styles.brand}>
          <Logo color={colors.ink} />
          <Text style={[type.strong, styles.account]} numberOfLines={1}>
            @{api.getCurrentUser()?.username}
          </Text>
        </View>
        <Button title="Log out" variant="quiet" onPress={onLogout} style={styles.alignRight} />
      </View>
      <View style={styles.sectionHead}>
        <Text accessibilityRole="header" style={[type.displaySm, { color: colors.ink }]}>
          Contacts
        </Text>
        <Text accessibilityLiveRegion="polite" style={[type.strong, styles.connection]}>
          {online ? "Online" : "Connecting…"}
        </Text>
      </View>
      {shownNotice.text !== "" && (
        <View style={styles.notice}>
          <Notice text={shownNotice.text} isError={shownNotice.isError} />
        </View>
      )}
    </View>
  );

  const tools = (
    <View style={styles.tools}>
      <Panel title="Add a contact">
        <Field label="Username" value={newContact} onChangeText={setNewContact} onSubmitEditing={addContact} />
        <Button title="Add contact" onPress={addContact} disabled={adding} />
      </Panel>
      <Panel title="Invite someone">
        <Text style={[type.body, { color: colors.inkSoft }]}>Each person needs an invite code to register.</Text>
        <View>
          <Reveal open={invite !== ""}>
            <View style={styles.inviteSpace}>
              <View style={styles.invite}>
                <Text selectable style={styles.inviteCode}>
                  {invite}
                </Text>
                <Button title="Share" variant="quiet" onPress={shareInvite} />
              </View>
            </View>
          </Reveal>
          <Button title="Generate invite code" variant="outline" onPress={createInvite} disabled={inviting} />
        </View>
      </Panel>
    </View>
  );

  return (
    <KeyboardAvoidingView
      style={styles.page}
      behavior="padding"
      importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
    >
      <FlatList
        data={contacts}
        keyExtractor={(c) => c.userId}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: insets.top, paddingBottom: insets.bottom + spacing.xxl }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            colors={[colors.ink]}
            progressBackgroundColor={colors.sand}
            progressViewOffset={insets.top}
          />
        }
        ListHeaderComponent={header}
        ListFooterComponent={tools}
        ListEmptyComponent={
          <Text style={[type.lead, styles.empty]}>
            {loaded ? "No contacts yet. Add someone by username, or send them an invite code." : "Loading contacts…"}
          </Text>
        }
        renderItem={({ item, index }) => {
          const isNew = !shownIds.has(item.userId);
          return (
            <ContactRow
              contact={item}
              last={index === contacts.length - 1}
              verified={verified.has(item.userId)}
              online={online}
              enterDelay={isNew ? Math.min(index, 6) * 45 : null}
              onShown={() => shownIds.add(item.userId)}
              onCall={() => onCall(item)}
              onResetKey={() => resetKey(item)}
            />
          );
        }}
      />
    </KeyboardAvoidingView>
  );
}

function ContactRow(props: {
  contact: Contact;
  last: boolean;
  verified: boolean;
  online: boolean;
  /** null: already seen, so it doesn't animate. */
  enterDelay: number | null;
  onShown: () => void;
  onCall: () => void;
  onResetKey: () => void;
}) {
  const { username } = props.contact;
  useEffect(props.onShown, []);
  return (
    <Rise play={props.enterDelay !== null} delay={props.enterDelay ?? 0} style={[styles.row, props.last && styles.rowLast]}>
      <Monogram name={username} />
      <View style={styles.name}>
        <Text style={[type.lead, { color: colors.ink }]} numberOfLines={1}>
          @{username}
        </Text>
        {props.verified && <Text style={[type.small, { color: colors.inkSoft }]}>✓ Verified</Text>}
      </View>
      {props.verified && <Button icon="key" variant="quiet" accessibilityLabel={`Reset ${username}'s key`} onPress={props.onResetKey} />}
      <Button title="Call" icon="phone" accessibilityLabel={`Call ${username}`} disabled={!props.online} onPress={props.onCall} />
    </Rise>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  topbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.lg,
    paddingVertical: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.line
  },
  brand: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.md },
  account: { flexShrink: 1, color: colors.ink },
  // Lines the text of the quiet button up with the page edge
  alignRight: { marginRight: -spacing.md },
  sectionHead: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", paddingTop: spacing.xxl, paddingBottom: spacing.xl },
  connection: { color: colors.inkSoft, paddingBottom: spacing.xs },
  notice: { paddingBottom: spacing.xl },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.line
  },
  rowLast: { borderBottomWidth: 1, borderBottomColor: colors.line },
  name: { flex: 1 },
  empty: { color: colors.inkSoft, fontWeight: "400", paddingVertical: spacing.lg },
  tools: { gap: spacing.lg, paddingTop: 40 },
  inviteSpace: { paddingBottom: spacing.lg },
  invite: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.paper, paddingLeft: 14, paddingRight: spacing.xs, paddingVertical: spacing.xs },
  inviteCode: { flex: 1, fontFamily: "monospace", fontSize: 14, color: colors.ink }
});
