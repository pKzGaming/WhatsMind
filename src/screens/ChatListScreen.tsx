import { useState, useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppSheet } from '../components/AppSheet';
import { Avatar } from '../components/Avatar';
import { AvatarPreview } from '../components/AvatarPreview';
import { ChatFormDialog } from '../components/ChatDialogs';
import { ChoiceDialog } from '../components/ChoiceDialog';
import { formatStamp } from '../format';
import { localizeStored, useI18n } from '../i18n';
import type { ChatAudioLanguage, ChatOutputLanguage } from '../languages';
import { useLibrary } from '../LibraryContext';
import { imageUri, resolveAvatar } from '../storage';
import { spacing, useColors, type Palette } from '../theme';
import {
  relationshipLabel,
  type AvatarChoice,
  type BackgroundId,
  type ChatRecord,
  type ChildEntry,
  type ProfileEntry,
  type RelationshipId,
} from '../types';

type Props = {
  onOpenChat: (chatId: string) => void;
};

export function ChatListScreen({ onOpenChat }: Props) {
  const { t } = useI18n();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { chats, createChat, deleteChat, loadChat, saveChat, setPinned } = useLibrary();
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [actionChat, setActionChat] = useState<{ id: string; name: string; pinned: boolean } | null>(null);
  const [deleteChatTarget, setDeleteChatTarget] = useState<{ id: string; name: string } | null>(null);
  const [preview, setPreview] = useState<{ name: string; imagePath: string } | null>(null);
  const [editing, setEditing] = useState<ChatRecord | null>(null);
  const needle = query.trim().toLowerCase();
  const visible = needle ? chats.filter((chat) => chat.haystack.includes(needle)) : chats;

  function askActions(id: string, name: string, pinned: boolean) {
    setActionChat({ id, name, pinned });
  }

  function onAvatar(chat: (typeof chats)[number]) {
    if (chat.avatarPath && imageUri(chat.avatarPath)) {
      setPreview({ name: chat.name, imagePath: chat.avatarPath });
      return;
    }
    void loadChat(chat.id)
      .then((record) => {
        if (record) setEditing(record);
        else setError(t('chat.contextOpenFailed'));
      })
      .catch(() => setError(t('chat.contextOpenFailed')));
  }

  async function saveContext(
    _name: string,
    context: string,
    relationship: RelationshipId,
    backgrounds: BackgroundId[],
    facts: ProfileEntry[],
    events: ProfileEntry[],
    avatar: AvatarChoice,
    memoAudioLanguage: ChatAudioLanguage,
    memoOutputLanguage: ChatOutputLanguage,
    birthDate: string,
    children: ChildEntry[],
  ) {
    if (!editing) return;
    setBusy(true);
    setError(null);
    try {
      const avatarPath = await resolveAvatar(editing.avatarPath, avatar);
      await saveChat({
        ...editing,
        context,
        relationship,
        backgrounds,
        facts,
        events,
        avatarPath,
        memoAudioLanguage,
        memoOutputLanguage,
        birthDate,
        children,
      });
      setEditing(null);
    } catch {
      setError(t('chat.contextSaveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function onCreate(
    name: string,
    context: string,
    relationship: RelationshipId,
    backgrounds: BackgroundId[],
    facts: ProfileEntry[],
    events: ProfileEntry[],
    avatar: AvatarChoice,
    memoAudioLanguage: ChatAudioLanguage,
    memoOutputLanguage: ChatOutputLanguage,
    birthDate: string,
    children: ChildEntry[],
  ) {
    setBusy(true);
    setError(null);
    try {
      const record = await createChat(
        name,
        context,
        relationship,
        backgrounds,
        facts,
        events,
        avatar,
        memoAudioLanguage,
        memoOutputLanguage,
        birthDate,
        children,
      );
      setCreating(false);
      onOpenChat(record.id);
    } catch {
      setError(t('chat.createFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>{t('chat.title')}</Text>
        <Text style={styles.lead}>{t('chat.lead')}</Text>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t('chat.search')}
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
          <Text style={styles.createText}>{t('chat.new')}</Text>
        </Pressable>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {chats.length === 0 ? (
          <Text style={styles.empty}>{t('chat.none')}</Text>
        ) : visible.length === 0 ? (
          <Text style={styles.empty}>{t('chat.noSearch')}</Text>
        ) : (
          visible.map((chat) => (
            <Pressable
              key={chat.id}
              style={styles.row}
              onPress={() => onOpenChat(chat.id)}
              onLongPress={() => askActions(chat.id, chat.name, chat.pinned)}
            >
              <Pressable
                onPress={() => onAvatar(chat)}
                onLongPress={() => onAvatar(chat)}
                accessibilityRole="button"
                accessibilityLabel={
                  chat.avatarPath ? t('chat.avatar', { name: chat.name }) : t('chat.avatarEdit', { name: chat.name })
                }
              >
                <Avatar name={chat.name} imagePath={chat.avatarPath} size={54} />
              </Pressable>
              <View style={styles.rowText}>
                <Text style={styles.name}>{chat.name}</Text>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{relationshipLabel(chat.relationship)}</Text>
                </View>
                <Text style={styles.preview}>{localizeStored(chat.preview)}</Text>
                <Text style={styles.time}>{formatStamp(chat.updatedAt)}</Text>
              </View>
              <Pressable
                onPress={() => {
                  void setPinned(chat.id, !chat.pinned).catch(() =>
                    setError(t('chat.pinFailed')),
                  );
                }}
                accessibilityRole="button"
                accessibilityLabel={chat.pinned ? t('chat.unpinA11y') : t('chat.pinA11y')}
                style={styles.trash}
              >
                <Ionicons
                  name={chat.pinned ? 'star' : 'star-outline'}
                  size={22}
                  color={chat.pinned ? colors.pin : colors.muted}
                />
              </Pressable>
            </Pressable>
          ))
        )}
      </ScrollView>
      <AppSheet
        visible={actionChat != null}
        title={actionChat?.name ?? 'Chat'}
        actions={[
          {
            id: 'pin',
            label: actionChat?.pinned ? t('chat.unpin') : t('chat.pin'),
            icon: actionChat?.pinned ? 'star' : 'star-outline',
            onPress: () => {
              const current = actionChat;
              setActionChat(null);
              if (!current) return;
              void setPinned(current.id, !current.pinned).catch(() =>
                setError('Der Chat konnte nicht angepinnt werden.'),
              );
            },
          },
          {
            id: 'delete',
            label: t('common.delete'),
            icon: 'trash-outline',
            destructive: true,
            onPress: () => {
              const current = actionChat;
              setActionChat(null);
              if (current) setDeleteChatTarget({ id: current.id, name: current.name });
            },
          },
        ]}
        onClose={() => setActionChat(null)}
      />
      <ChoiceDialog
        visible={deleteChatTarget != null}
        destructive
        message={t('chat.deleteTitle')}
        detail={
          deleteChatTarget
            ? t('chat.deleteDetail', { name: deleteChatTarget.name })
            : undefined
        }
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setDeleteChatTarget(null)}
        onConfirm={() => {
          const current = deleteChatTarget;
          setDeleteChatTarget(null);
          if (!current) return;
          void deleteChat(current.id).catch(() => setError(t('chat.deleteFailed')));
        }}
      />
      <ChatFormDialog
        visible={creating}
        title={t('form.newTitle')}
        confirmLabel={t('form.create')}
        onCancel={() => setCreating(false)}
        onSubmit={(name, context, relationship, backgrounds, facts, events, avatar, memoAudio, memoOutput, birthDate, children) =>
          void onCreate(name, context, relationship, backgrounds, facts, events, avatar, memoAudio, memoOutput, birthDate, children)
        }
      />
      <ChatFormDialog
        visible={editing != null}
        title={t('form.editTitle')}
        initialName={editing?.name}
        initialContext={editing?.context}
        initialRelationship={editing?.relationship}
        initialBackgrounds={editing?.backgrounds}
        initialFacts={editing?.facts}
        initialEvents={editing?.events}
        initialBirthDate={editing?.birthDate}
        initialChildren={editing?.children}
        initialAvatar={editing?.avatarPath}
        initialMemoAudio={editing?.memoAudioLanguage}
        initialMemoOutput={editing?.memoOutputLanguage}
        nameEditable={false}
        confirmLabel={t('common.save')}
        onCancel={() => setEditing(null)}
        onSubmit={(name, context, relationship, backgrounds, facts, events, avatar, memoAudio, memoOutput, birthDate, children) =>
          void saveContext(
            name,
            context,
            relationship,
            backgrounds,
            facts,
            events,
            avatar,
            memoAudio,
            memoOutput,
            birthDate,
            children,
          )
        }
      />
      <AvatarPreview
        visible={preview != null}
        name={preview?.name ?? ''}
        imagePath={preview?.imagePath ?? null}
        onClose={() => setPreview(null)}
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
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.accentSoft,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginTop: 2,
  },
  badgeText: { color: colors.accent, fontSize: 11, fontWeight: '700' },
  preview: { color: colors.muted, fontSize: 14 },
  time: { color: colors.muted, fontSize: 12, marginTop: 2 },
  trash: { paddingVertical: 8, paddingHorizontal: 4 },
});
}

