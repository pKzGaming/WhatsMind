import { useEffect, useState, useMemo, type ReactNode } from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';

import { createId } from '../format';
import { imageUri } from '../storage';
import { spacing, useColors, type Palette } from '../theme';
import {
  BACKGROUNDS,
  RELATIONSHIPS,
  backgroundSelectionLabel,
  entryKey,
  normalizeBackgrounds,
  normalizeEntries,
  relationshipLabel,
  type AvatarChoice,
  type BackgroundId,
  type ChatSummary,
  type ProfileEntry,
  type RelationshipId,
} from '../types';

const EMPTY_BACKGROUNDS: BackgroundId[] = [];
const EMPTY_ENTRIES: ProfileEntry[] = [];

type FormProps = {
  visible: boolean;
  title: string;
  initialName?: string;
  initialContext?: string;
  initialRelationship?: RelationshipId;
  initialBackgrounds?: BackgroundId[];
  initialFacts?: ProfileEntry[];
  initialEvents?: ProfileEntry[];
  initialAvatar?: string | null;
  nameEditable?: boolean;
  confirmLabel: string;
  onCancel: () => void;
  onSubmit: (
    name: string,
    context: string,
    relationship: RelationshipId,
    backgrounds: BackgroundId[],
    facts: ProfileEntry[],
    events: ProfileEntry[],
    avatar: AvatarChoice,
  ) => void;
};

export function ChatFormDialog({
  visible,
  title,
  initialName = '',
  initialContext = '',
  initialRelationship = 'unspecified',
  initialBackgrounds = EMPTY_BACKGROUNDS,
  initialFacts = EMPTY_ENTRIES,
  initialEvents = EMPTY_ENTRIES,
  initialAvatar = null,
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
  const [backgrounds, setBackgrounds] = useState<BackgroundId[]>(initialBackgrounds);
  const [facts, setFacts] = useState<ProfileEntry[]>(initialFacts);
  const [factDraft, setFactDraft] = useState('');
  const [events, setEvents] = useState<ProfileEntry[]>(initialEvents);
  const [eventDraft, setEventDraft] = useState('');
  const [openMenu, setOpenMenu] = useState<'relationship' | 'backgrounds' | null>(null);
  const [pickedUri, setPickedUri] = useState<string | null>(null);
  const [removedAvatar, setRemovedAvatar] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setName(initialName);
    setContext(initialContext);
    setRelationship(initialRelationship);
    setBackgrounds(normalizeBackgrounds(initialBackgrounds));
    setFacts(normalizeEntries(initialFacts));
    setFactDraft('');
    setEvents(normalizeEntries(initialEvents));
    setEventDraft('');
    setOpenMenu(null);
    setPickedUri(null);
    setRemovedAvatar(false);
    setError(null);
  }, [
    visible,
    initialName,
    initialContext,
    initialRelationship,
    initialBackgrounds,
    initialFacts,
    initialEvents,
    initialAvatar,
  ]);

  const avatarPreview = pickedUri || (!removedAvatar ? imageUri(initialAvatar) : null);

  async function pickAvatar() {
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 1,
      });
      if (picked.canceled || !picked.assets[0]) return;
      setPickedUri(picked.assets[0].uri);
      setRemovedAvatar(false);
    } catch {
      setError('Das Profilbild konnte nicht ausgewählt werden.');
    }
  }

  function submit() {
    if (nameEditable && !name.trim()) {
      setError('Bitte gib einen Namen für den Chat ein.');
      return;
    }
    const avatar: AvatarChoice = pickedUri
      ? { action: 'replace', uri: pickedUri }
      : removedAvatar
        ? { action: 'remove' }
        : { action: 'keep' };
    const nextFacts = appendEntry(facts, factDraft);
    const nextEvents = appendEntry(events, eventDraft);
    if (!nextFacts || !nextEvents) return;
    onSubmit(name.trim(), context.trim(), relationship, backgrounds, nextFacts, nextEvents, avatar);
  }

  function appendEntry(entries: ProfileEntry[], draft: string): ProfileEntry[] | null {
    const text = draft.replace(/\s+/g, ' ').trim();
    if (!text) return entries;
    if (text.length > 280) {
      setError('Bitte formuliere den Eintrag kürzer. Längere Texte gehören ins Notizfeld.');
      return null;
    }
    if (entries.some((entry) => entryKey(entry.text) === entryKey(text))) {
      setError('Dieser Eintrag steht schon in der Liste.');
      return null;
    }
    return [...entries, { id: createId(), text }];
  }

  function addFact() {
    if (!factDraft.trim()) {
      setFactDraft('');
      return;
    }
    const next = appendEntry(facts, factDraft);
    if (!next || next === facts) return;
    setFacts(next);
    setFactDraft('');
    setError(null);
  }

  function addEvent() {
    if (!eventDraft.trim()) {
      setEventDraft('');
      return;
    }
    const next = appendEntry(events, eventDraft);
    if (!next || next === events) return;
    setEvents(next);
    setEventDraft('');
    setError(null);
  }

  function toggleMenu(menu: 'relationship' | 'backgrounds') {
    setOpenMenu((current) => (current === menu ? null : menu));
  }

  function toggleBackground(id: BackgroundId) {
    setBackgrounds((current) =>
      normalizeBackgrounds(current.includes(id) ? current.filter((item) => item !== id) : [...current, id]),
    );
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
          <Text style={styles.label}>Profilbild (optional)</Text>
          <View style={styles.avatarRow}>
            {avatarPreview ? (
              <Image source={{ uri: avatarPreview }} style={styles.avatar} />
            ) : (
              <View style={styles.avatarEmpty}>
                <Text style={styles.avatarLetter}>{(name.trim().charAt(0) || '?').toUpperCase()}</Text>
              </View>
            )}
            <View style={styles.avatarActions}>
              <Pressable style={styles.avatarButton} onPress={() => void pickAvatar()} accessibilityRole="button">
                <Text style={styles.avatarButtonText}>Profilbild wählen</Text>
              </Pressable>
              {avatarPreview ? (
                <Pressable
                  onPress={() => {
                    setPickedUri(null);
                    setRemovedAvatar(true);
                  }}
                  accessibilityRole="button"
                >
                  <Text style={styles.avatarRemove}>Profilbild entfernen</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
          <Text style={styles.label}>Beziehungsstatus</Text>
          <Dropdown
            styles={styles}
            colors={colors}
            open={openMenu === 'relationship'}
            value={relationshipLabel(relationship)}
            onToggle={() => toggleMenu('relationship')}
          >
            {RELATIONSHIPS.map((item) => {
              const selected = relationship === item.id;
              return (
                <Pressable
                  key={item.id}
                  style={[styles.option, selected && styles.optionOn]}
                  onPress={() => {
                    setRelationship(item.id);
                    setOpenMenu(null);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.optionText, selected && styles.optionTextOn]}>{item.label}</Text>
                  {selected ? <Ionicons name="checkmark" size={18} color={colors.accent} /> : null}
                </Pressable>
              );
            })}
          </Dropdown>
          <Text style={styles.label}>Besondere Hintergründe & Bedürfnisse</Text>
          <Dropdown
            styles={styles}
            colors={colors}
            open={openMenu === 'backgrounds'}
            value={backgroundSelectionLabel(backgrounds)}
            onToggle={() => toggleMenu('backgrounds')}
          >
            {BACKGROUNDS.map((item) => {
              const selected = backgrounds.includes(item.id);
              return (
                <Pressable
                  key={item.id}
                  style={styles.option}
                  onPress={() => toggleBackground(item.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                >
                  <View style={[styles.box, selected && styles.boxOn]}>
                    {selected ? <Ionicons name="checkmark" size={14} color={colors.white} /> : null}
                  </View>
                  <Text style={styles.optionText}>{item.label}</Text>
                </Pressable>
              );
            })}
          </Dropdown>
          <Text style={styles.label}>Wichtige Fakten</Text>
          <EntryComposer
            styles={styles}
            colors={colors}
            value={factDraft}
            placeholder="Neuen Fakt eingeben (z. B. Vorlieben, Trigger)..."
            addLabel="Fakt hinzufügen"
            onChange={setFactDraft}
            onAdd={addFact}
          />
          <EntryList
            styles={styles}
            colors={colors}
            entries={facts}
            emptyLabel="Noch keine Fakten."
            removeLabel="Fakt löschen"
            onRemove={(id) => setFacts((current) => current.filter((entry) => entry.id !== id))}
          />
          <Text style={styles.label}>Termine & Ereignisse</Text>
          <EntryComposer
            styles={styles}
            colors={colors}
            value={eventDraft}
            placeholder="Neuen Termin eingeben (z. B. Arzttermin am Freitag)..."
            addLabel="Termin hinzufügen"
            onChange={setEventDraft}
            onAdd={addEvent}
          />
          <EntryList
            styles={styles}
            colors={colors}
            entries={events}
            calendar
            emptyLabel="Noch keine Termine."
            removeLabel="Termin löschen"
            onRemove={(id) => setEvents((current) => current.filter((entry) => entry.id !== id))}
          />
          <Text style={styles.label}>Eigene Notizen (optional)</Text>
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

function EntryComposer({
  styles,
  colors,
  value,
  placeholder,
  addLabel,
  onChange,
  onAdd,
}: {
  styles: ReturnType<typeof makeStyles>;
  colors: Palette;
  value: string;
  placeholder: string;
  addLabel: string;
  onChange: (value: string) => void;
  onAdd: () => void;
}) {
  return (
    <View style={styles.entryComposer}>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        style={[styles.input, styles.entryInput]}
        onSubmitEditing={onAdd}
      />
      <Pressable style={styles.plus} onPress={onAdd} accessibilityRole="button" accessibilityLabel={addLabel}>
        <Text style={styles.plusText}>+</Text>
      </Pressable>
    </View>
  );
}

function EntryList({
  styles,
  colors,
  entries,
  calendar = false,
  emptyLabel,
  removeLabel,
  onRemove,
}: {
  styles: ReturnType<typeof makeStyles>;
  colors: Palette;
  entries: ProfileEntry[];
  calendar?: boolean;
  emptyLabel: string;
  removeLabel: string;
  onRemove: (id: string) => void;
}) {
  if (entries.length === 0) {
    return <Text style={styles.entryEmpty}>{emptyLabel}</Text>;
  }
  return (
    <View style={styles.entryList}>
      {entries.map((entry) => (
        <View key={entry.id} style={styles.entry}>
          {calendar ? (
            <Ionicons name="calendar-outline" size={16} color={colors.accent} />
          ) : (
            <View style={styles.bullet} />
          )}
          <Text style={styles.entryText}>{entry.text}</Text>
          <Pressable
            onPress={() => onRemove(entry.id)}
            accessibilityRole="button"
            accessibilityLabel={removeLabel}
            hitSlop={8}
          >
            <Ionicons name="close" size={18} color={colors.muted} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

function Dropdown({
  styles,
  colors,
  open,
  value,
  onToggle,
  children,
}: {
  styles: ReturnType<typeof makeStyles>;
  colors: Palette;
  open: boolean;
  value: string;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <View>
      <Pressable
        style={styles.select}
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Text style={styles.selectValue} numberOfLines={1}>
          {value}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
      </Pressable>
      {open ? <View style={styles.menu}>{children}</View> : null}
    </View>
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
  avatarRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  avatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.line },
  avatarEmpty: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: { color: colors.accent, fontSize: 26, fontWeight: '700' },
  avatarActions: { flex: 1, gap: spacing.xs },
  avatarButton: {
    minHeight: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  avatarButtonText: { color: colors.ink, fontWeight: '700' },
  avatarRemove: { color: colors.danger, fontWeight: '700', fontSize: 14 },
  select: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  selectValue: { flex: 1, color: colors.ink, fontSize: 16 },
  menu: {
    marginTop: 6,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    backgroundColor: colors.background,
    overflow: 'hidden',
  },
  option: {
    minHeight: 46,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  optionOn: { backgroundColor: colors.accentSoft },
  optionText: { flex: 1, color: colors.ink, fontSize: 15, lineHeight: 20 },
  optionTextOn: { color: colors.accent, fontWeight: '700' },
  box: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
  },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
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
  entryComposer: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  entryInput: { flex: 1 },
  plus: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plusText: { color: colors.white, fontSize: 28, lineHeight: 30, fontWeight: '600' },
  entryList: { marginTop: spacing.sm, gap: spacing.xs },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.sm,
    paddingVertical: 10,
  },
  bullet: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.accent },
  entryText: { flex: 1, color: colors.ink, fontSize: 15, lineHeight: 20 },
  entryEmpty: { marginTop: spacing.xs, color: colors.muted, fontSize: 14 },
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

