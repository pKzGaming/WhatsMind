import { useState, useMemo } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ChatFormDialog } from '../components/ChatDialogs';
import { formatStamp } from '../format';
import { useLibrary } from '../LibraryContext';
import { spacing, useColors, type Palette } from '../theme';
import type { RelationshipId } from '../types';

type Props = {
  onOpenChat: (chatId: string) => void;
};

export function ChatListScreen({ onOpenChat }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { chats, createChat, deleteChat, setPinned } = useLibrary();
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const visible = needle ? chats.filter((chat) => chat.haystack.includes(needle)) : chats;

  function askActions(id: string, name: string, pinned: boolean) {
    Alert.alert(name, undefined, [
      {
        text: pinned ? 'Lösen' : 'Anpinnen',
        onPress: () => {
          void setPinned(id, !pinned).catch(() => setError('Der Chat konnte nicht angepinnt werden.'));
        },
      },
      { text: 'Löschen', style: 'destructive', onPress: () => askDelete(id, name) },
      { text: 'Abbrechen', style: 'cancel' },
    ]);
  }

  function askDelete(id: string, name: string) {
    Alert.alert(
      'Chat löschen',
      `Möchtest du „${name}“ löschen? Backups und Bilder dieses Chats werden ebenfalls entfernt.`,
      [
        { text: 'Abbrechen', style: 'cancel' },
        {
          text: 'Löschen',
          style: 'destructive',
          onPress: () => {
            void deleteChat(id).catch(() => setError('Der Chat konnte nicht gelöscht werden.'));
          },
        },
      ],
    );
  }

  async function onCreate(name: string, context: string, relationship: RelationshipId) {
    setBusy(true);
    setError(null);
    try {
      const record = await createChat(name, context, relationship);
      setCreating(false);
      onOpenChat(record.id);
    } catch {
      setError('Der Chat konnte nicht angelegt werden.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Chats</Text>
        <Text style={styles.lead}>Jeder Chat behält seinen eigenen Personen-Kontext.</Text>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Chats, Steckbriefe und Nachrichten durchsuchen"
          placeholderTextColor={colors.muted}
          style={styles.search}
          autoCorrect={false}
        />
        <Pressable
          style={[styles.create, busy && styles.disabled]}
          onPress={() => setCreating(true)}
          disabled={busy}
          accessibilityRole="button"
        >
          <Text style={styles.createText}>+ Neuer Chat</Text>
        </Pressable>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {chats.length === 0 ? (
          <Text style={styles.empty}>Noch keine Chats. Lege mit „+ Neuer Chat“ den ersten an.</Text>
        ) : visible.length === 0 ? (
          <Text style={styles.empty}>Keine Chats passen zu dieser Suche.</Text>
        ) : (
          visible.map((chat) => (
            <Pressable
              key={chat.id}
              style={styles.row}
              onPress={() => onOpenChat(chat.id)}
              onLongPress={() => askActions(chat.id, chat.name, chat.pinned)}
            >
              <View style={styles.rowText}>
                <Text style={styles.name}>
                  {chat.pinned ? '★ ' : ''}
                  {chat.name}
                </Text>
                <Text style={styles.preview}>{chat.preview}</Text>
                <Text style={styles.time}>{formatStamp(chat.updatedAt)}</Text>
              </View>
              <Pressable
                onPress={() => {
                  void setPinned(chat.id, !chat.pinned).catch(() =>
                    setError('Der Chat konnte nicht angepinnt werden.'),
                  );
                }}
                accessibilityRole="button"
                accessibilityLabel={chat.pinned ? 'Chat lösen' : 'Chat anpinnen'}
                style={styles.trash}
              >
                <Text style={[styles.pin, chat.pinned && styles.pinOn]}>{chat.pinned ? '★' : '☆'}</Text>
              </Pressable>
            </Pressable>
          ))
        )}
      </ScrollView>
      <ChatFormDialog
        visible={creating}
        title="Neuer Chat"
        confirmLabel="Anlegen"
        onCancel={() => setCreating(false)}
        onSubmit={(name, context, relationship) => void onCreate(name, context, relationship)}
      />
    </SafeAreaView>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.sm, paddingBottom: spacing.xl },
  title: { color: colors.ink, fontSize: 32, fontWeight: '700' },
  lead: { color: colors.muted, fontSize: 15, lineHeight: 21, marginBottom: spacing.sm },
  search: {
    minHeight: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    color: colors.ink,
    fontSize: 16,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.sm,
  },
  create: {
    minHeight: 52,
    borderRadius: 16,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  createText: { color: colors.white, fontSize: 17, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  error: { color: colors.danger, marginBottom: spacing.sm },
  empty: { color: colors.muted, fontSize: 15, lineHeight: 22, marginTop: spacing.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
  },
  rowText: { flex: 1, gap: 3 },
  name: { color: colors.ink, fontSize: 17, fontWeight: '700' },
  preview: { color: colors.muted, fontSize: 14 },
  time: { color: colors.muted, fontSize: 12, marginTop: 2 },
  trash: { paddingVertical: 8, paddingHorizontal: 4 },
  pin: { color: colors.muted, fontSize: 22 },
  pinOn: { color: colors.accent },
});
}

