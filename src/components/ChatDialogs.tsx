import { useEffect, useState, useMemo } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { spacing, useColors, type Palette } from '../theme';
import { RELATIONSHIPS, type ChatSummary, type RelationshipId } from '../types';

type FormProps = {
  visible: boolean;
  title: string;
  initialName?: string;
  initialContext?: string;
  initialRelationship?: RelationshipId;
  nameEditable?: boolean;
  confirmLabel: string;
  onCancel: () => void;
  onSubmit: (name: string, context: string, relationship: RelationshipId) => void;
};

export function ChatFormDialog({
  visible,
  title,
  initialName = '',
  initialContext = '',
  initialRelationship = 'unspecified',
  nameEditable = true,
  confirmLabel,
  onCancel,
  onSubmit,
}: FormProps) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [name, setName] = useState(initialName);
  const [context, setContext] = useState(initialContext);
  const [relationship, setRelationship] = useState<RelationshipId>(initialRelationship);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setName(initialName);
    setContext(initialContext);
    setRelationship(initialRelationship);
    setError(null);
  }, [visible, initialName, initialContext, initialRelationship]);

  function submit() {
    if (nameEditable && !name.trim()) {
      setError('Bitte gib einen Namen für den Chat ein.');
      return;
    }
    onSubmit(name.trim(), context.trim(), relationship);
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
          <Text style={styles.title}>{title}</Text>
          {nameEditable ? (
            <>
              <Text style={styles.label}>Name des Chats</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="z. B. Lucienne"
                placeholderTextColor={colors.muted}
                style={styles.input}
              />
            </>
          ) : null}
          <Text style={styles.label}>Beziehungsstatus</Text>
          <View style={styles.chips}>
            {RELATIONSHIPS.map((item) => {
              const selected = relationship === item.id;
              return (
                <Pressable
                  key={item.id}
                  style={[styles.chip, selected && styles.chipOn]}
                  onPress={() => setRelationship(item.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextOn]}>{item.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.label}>Personen-Kontext & Regeln (optional)</Text>
          <TextInput
            value={context}
            onChangeText={setContext}
            placeholder="Besonderheiten, Kommunikationsstil, worauf die KI achten soll"
            placeholderTextColor={colors.muted}
            style={[styles.input, styles.multiline]}
            multiline
            textAlignVertical="top"
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.actions}>
            <Pressable style={styles.cancel} onPress={onCancel} accessibilityRole="button">
              <Text style={styles.cancelText}>Abbrechen</Text>
            </Pressable>
            <Pressable style={styles.confirm} onPress={submit} accessibilityRole="button">
              <Text style={styles.confirmText}>{confirmLabel}</Text>
            </Pressable>
          </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

type PickerProps = {
  visible: boolean;
  title: string;
  chats: ChatSummary[];
  onSelect: (chatId: string) => void;
  onCreate: () => void;
  onCancel: () => void;
};

export function ChatPickerDialog({ visible, title, chats, onSelect, onCreate, onCancel }: PickerProps) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>{title}</Text>
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {chats.length === 0 ? (
              <Text style={styles.empty}>Noch kein Chat vorhanden.</Text>
            ) : (
              chats.map((chat) => (
                <Pressable key={chat.id} style={styles.chatRow} onPress={() => onSelect(chat.id)}>
                  <Text style={styles.chatName}>{chat.name}</Text>
                  <Text style={styles.chatPreview}>{chat.preview}</Text>
                </Pressable>
              ))
            )}
          </ScrollView>
          <Pressable style={styles.create} onPress={onCreate} accessibilityRole="button">
            <Text style={styles.confirmText}>+ Neuer Chat</Text>
          </Pressable>
          <Pressable style={styles.cancelWide} onPress={onCancel} accessibilityRole="button">
            <Text style={styles.cancelText}>Abbrechen</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(27, 25, 20, 0.48)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: 22,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.line,
    maxHeight: '86%',
  },
  title: { color: colors.ink, fontSize: 20, lineHeight: 26, fontWeight: '700' },
  label: { marginTop: spacing.md, marginBottom: spacing.xs, color: colors.ink, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.background,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.ink, fontSize: 13, fontWeight: '700' },
  chipTextOn: { color: colors.white },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    backgroundColor: colors.background,
    color: colors.ink,
    fontSize: 16,
    paddingHorizontal: spacing.md,
    minHeight: 48,
  },
  multiline: { minHeight: 120, paddingTop: 12 },
  error: { marginTop: spacing.sm, color: colors.danger },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  cancel: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.line,
  },
  confirm: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  cancelText: { color: colors.ink, fontWeight: '700', fontSize: 16 },
  confirmText: { color: colors.white, fontWeight: '700', fontSize: 16 },
  list: { maxHeight: 280, marginTop: spacing.md },
  listContent: { gap: spacing.sm },
  empty: { color: colors.muted, fontSize: 15 },
  chatRow: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    padding: spacing.md,
    backgroundColor: colors.background,
  },
  chatName: { color: colors.ink, fontWeight: '700', fontSize: 16 },
  chatPreview: { color: colors.muted, marginTop: 2 },
  create: {
    marginTop: spacing.md,
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  cancelWide: {
    marginTop: spacing.sm,
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.line,
  },
});
}

