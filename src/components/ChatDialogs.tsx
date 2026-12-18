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

import { ageFromBirthDate, normalizeBirthDate, parseDayMonthYear, toIsoDate } from '../dates';
import { createId } from '../format';
import { localizeStored, useI18n } from '../i18n';
import {
  CHAT_AUDIO_OPTIONS,
  CHAT_OUTPUT_OPTIONS,
  normalizeChatAudio,
  normalizeChatOutput,
  type ChatAudioLanguage,
  type ChatOutputLanguage,
} from '../languages';
import { imageUri } from '../storage';
import { AvatarCropper } from './AvatarCropper';
import { LanguageField } from './LanguageField';
import { spacing, useColors, type Palette } from '../theme';
import {
  BACKGROUNDS,
  FATHER_RELATIONS,
  RELATIONSHIPS,
  backgroundSelectionLabel,
  entryKey,
  normalizeBackgrounds,
  normalizeChildren,
  normalizeEntries,
  normalizeEvents,
  relationshipLabel,
  type AvatarChoice,
  type BackgroundId,
  type ChatSummary,
  type ChildEntry,
  type FatherRelationId,
  type ProfileEntry,
  type RelationshipId,
} from '../types';

const EMPTY_BACKGROUNDS: BackgroundId[] = [];
const EMPTY_ENTRIES: ProfileEntry[] = [];
const EMPTY_CHILDREN: ChildEntry[] = [];

type FormProps = {
  visible: boolean;
  title: string;
  initialName?: string;
  initialContext?: string;
  initialRelationship?: RelationshipId;
  initialBackgrounds?: BackgroundId[];
  initialFacts?: ProfileEntry[];
  initialEvents?: ProfileEntry[];
  initialBirthDate?: string;
  initialChildren?: ChildEntry[];
  initialAvatar?: string | null;
  initialMemoAudio?: ChatAudioLanguage;
  initialMemoOutput?: ChatOutputLanguage;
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
    memoAudioLanguage: ChatAudioLanguage,
    memoOutputLanguage: ChatOutputLanguage,
    birthDate: string,
    children: ChildEntry[],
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
  initialBirthDate = '',
  initialChildren = EMPTY_CHILDREN,
  initialAvatar = null,
  initialMemoAudio = 'global',
  initialMemoOutput = 'default',
  nameEditable = true,
  confirmLabel,
  onCancel,
  onSubmit,
}: FormProps) {
  const { t } = useI18n();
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
  const [eventDate, setEventDate] = useState('');
  const [birthDate, setBirthDate] = useState(initialBirthDate);
  const [children, setChildren] = useState<ChildEntry[]>(initialChildren);
  const [sheet, setSheet] = useState<'facts' | 'events' | null>(null);
  const [memoAudio, setMemoAudio] = useState<ChatAudioLanguage>(initialMemoAudio);
  const [memoOutput, setMemoOutput] = useState<ChatOutputLanguage>(initialMemoOutput);
  const [openMenu, setOpenMenu] = useState<'relationship' | 'backgrounds' | 'memoAudio' | 'memoOutput' | null>(null);
  const [pickedUri, setPickedUri] = useState<string | null>(null);
  const [cropUri, setCropUri] = useState<string | null>(null);
  const [openChildren, setOpenChildren] = useState<string[]>([]);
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
    setEvents(normalizeEvents(initialEvents));
    setEventDraft('');
    setEventDate('');
    setBirthDate(initialBirthDate);
    setChildren(normalizeChildren(initialChildren));
    setSheet(null);
    setMemoAudio(normalizeChatAudio(initialMemoAudio));
    setMemoOutput(normalizeChatOutput(initialMemoOutput));
    setOpenMenu(null);
    setPickedUri(null);
    setCropUri(null);
    setOpenChildren([]);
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
    initialBirthDate,
    initialChildren,
    initialAvatar,
    initialMemoAudio,
    initialMemoOutput,
  ]);

  const avatarPreview = pickedUri || (!removedAvatar ? imageUri(initialAvatar) : null);

  async function pickAvatar() {
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.9,
      });
      if (picked.canceled || !picked.assets[0]) return;
      setCropUri(picked.assets[0].uri);
      setError(null);
    } catch {
      setError(t('form.avatarFailed'));
    }
  }

  function submit() {
    if (nameEditable && !name.trim()) {
      setError(t('form.nameRequired'));
      return;
    }
    const avatar: AvatarChoice = pickedUri
      ? { action: 'replace', uri: pickedUri }
      : removedAvatar
        ? { action: 'remove' }
        : { action: 'keep' };
    if (birthDate.trim() && !parseDayMonthYear(birthDate)) {
      setError(t('form.birthInvalid'));
      return;
    }
    if (children.some((child) => child.birthDate.trim() && !parseDayMonthYear(child.birthDate))) {
      setError(t('form.birthInvalid'));
      return;
    }
    const nextFacts = appendEntry(facts, factDraft);
    const nextEvents = appendEvent(events, eventDraft, eventDate);
    if (!nextFacts || !nextEvents) return;
    onSubmit(
      name.trim(),
      context.trim(),
      relationship,
      backgrounds,
      nextFacts,
      nextEvents,
      avatar,
      memoAudio,
      memoOutput,
      normalizeBirthDate(birthDate),
      normalizeChildren(children),
    );
  }

  function appendEntry(entries: ProfileEntry[], draft: string): ProfileEntry[] | null {
    const text = draft.replace(/\s+/g, ' ').trim();
    if (!text) return entries;
    if (text.length > 280) {
      setError(t('form.entryTooLong'));
      return null;
    }
    if (entries.some((entry) => entryKey(entry.text) === entryKey(text))) {
      setError(t('form.entryDuplicate'));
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

  function appendEvent(entries: ProfileEntry[], draft: string, dateValue: string): ProfileEntry[] | null {
    const text = draft.replace(/\s+/g, ' ').trim();
    if (!text && !dateValue.trim()) return entries;
    const parsed = parseDayMonthYear(dateValue);
    if (!parsed) {
      setError(t('form.eventDateInvalid'));
      return null;
    }
    if (!text) {
      setError(t('form.eventDateInvalid'));
      return null;
    }
    if (text.length > 280) {
      setError(t('form.entryTooLong'));
      return null;
    }
    const isoDate = toIsoDate(parsed);
    const date = normalizeBirthDate(dateValue);
    if (entries.some((entry) => entryKey(`${entry.isoDate ?? ''}|${entry.text}`) === entryKey(`${isoDate}|${text}`))) {
      setError(t('form.entryDuplicate'));
      return null;
    }
    return normalizeEvents([...entries, { id: createId(), text, date, isoDate }]);
  }

  function addEvent() {
    if (!eventDraft.trim() && !eventDate.trim()) {
      setEventDraft('');
      setEventDate('');
      return;
    }
    const next = appendEvent(events, eventDraft, eventDate);
    if (!next || next === events) return;
    setEvents(next);
    setEventDraft('');
    setEventDate('');
    setError(null);
  }

  function updateChild(id: string, patch: Partial<ChildEntry>) {
    setChildren((current) => current.map((child) => (child.id === id ? { ...child, ...patch } : child)));
  }

  function toggleMenu(menu: 'relationship' | 'backgrounds' | 'memoAudio' | 'memoOutput') {
    setOpenMenu((current) => (current === menu ? null : menu));
  }

  function toggleBackground(id: BackgroundId) {
    setBackgrounds((current) =>
      normalizeBackgrounds(current.includes(id) ? current.filter((item) => item !== id) : [...current, id]),
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={cropUri ? () => setCropUri(null) : onCancel}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
          <Text style={styles.title}>{title}</Text>
          {nameEditable ? (
            <>
              <Text style={styles.label}>{t('form.name')}</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder={t('form.namePlaceholder')}
                placeholderTextColor={colors.muted}
                style={styles.input}
              />
            </>
          ) : null}
          <Text style={styles.label}>{t('form.avatar')}</Text>
          <View style={styles.avatarRow}>
            {avatarPreview ? (
              <Image source={{ uri: avatarPreview }} resizeMode="cover" style={styles.avatar} />
            ) : (
              <View style={styles.avatarEmpty}>
                <Text style={styles.avatarLetter}>{(name.trim().charAt(0) || '?').toUpperCase()}</Text>
              </View>
            )}
            <View style={styles.avatarActions}>
              <Pressable style={styles.avatarButton} onPress={() => void pickAvatar()} accessibilityRole="button">
                <Text style={styles.avatarButtonText}>{t('form.pickAvatar')}</Text>
              </Pressable>
              {avatarPreview ? (
                <Pressable
                  onPress={() => {
                    setPickedUri(null);
                    setRemovedAvatar(true);
                  }}
                  accessibilityRole="button"
                >
                  <Text style={styles.avatarRemove}>{t('form.removeAvatar')}</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
          <Text style={styles.label}>{t('form.relationship')}</Text>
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
          <View style={styles.languageBlock}>
            <LanguageField
              label={t('form.audio')}
              selectedId={memoAudio}
              open={openMenu === 'memoAudio'}
              options={CHAT_AUDIO_OPTIONS}
              onToggle={() => toggleMenu('memoAudio')}
              onSelect={(id) => {
                setMemoAudio(normalizeChatAudio(id));
                setOpenMenu(null);
              }}
            />
            <LanguageField
              label={t('form.output')}
              selectedId={memoOutput}
              open={openMenu === 'memoOutput'}
              options={CHAT_OUTPUT_OPTIONS}
              onToggle={() => toggleMenu('memoOutput')}
              onSelect={(id) => {
                setMemoOutput(normalizeChatOutput(id));
                setOpenMenu(null);
              }}
            />
          </View>
          <Text style={styles.label}>{t('form.backgrounds')}</Text>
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
          <Text style={styles.label}>{t('form.birthDate')}</Text>
          <View style={styles.birthRow}>
            <TextInput
              value={birthDate}
              onChangeText={setBirthDate}
              placeholder="TT.MM.JJJJ"
              placeholderTextColor={colors.muted}
              style={[styles.input, styles.birthInput]}
              keyboardType="numbers-and-punctuation"
            />
            <AgeText birthDate={birthDate} styles={styles} />
          </View>
          <View style={styles.childHead}>
            <Text style={styles.label}>{t('form.children')}</Text>
            <Pressable
              style={styles.childPlus}
              onPress={() => {
                const id = createId();
                setChildren((current) => [
                  ...current,
                  { id, name: '', birthDate: '', age: '', fatherName: '', fatherRelation: 'ex' },
                ]);
                setOpenChildren((current) => [...current, id]);
              }}
              accessibilityRole="button"
              accessibilityLabel={t('form.addChild')}
            >
              <Text style={styles.plusText}>+</Text>
            </Pressable>
          </View>
          {children.map((child) => {
            const open = openChildren.includes(child.id);
            const summary = childSummary(child, t);
            return (
              <View key={child.id} style={styles.childCard}>
                <Pressable
                  style={styles.childToggle}
                  onPress={() =>
                    setOpenChildren((current) =>
                      current.includes(child.id) ? current.filter((id) => id !== child.id) : [...current, child.id],
                    )
                  }
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open }}
                  accessibilityLabel={open ? t('form.collapseChild') : summary}
                >
                  <Text style={styles.childToggleText} numberOfLines={1}>
                    {summary}
                  </Text>
                  {open ? <Text style={styles.childCollapse}>{t('form.collapseChild')}</Text> : null}
                  <Text style={styles.childArrow}>{open ? '▲' : '▼'}</Text>
                </Pressable>
                {open ? (
                  <>
                    <TextInput
                      value={child.name}
                      onChangeText={(value) => updateChild(child.id, { name: value })}
                      placeholder={t('form.childName')}
                      placeholderTextColor={colors.muted}
                      style={styles.input}
                    />
                    <View style={styles.birthRow}>
                      <TextInput
                        value={child.birthDate}
                        onChangeText={(value) => updateChild(child.id, { birthDate: value, age: value.trim() ? '' : child.age })}
                        placeholder={t('form.childBirth')}
                        placeholderTextColor={colors.muted}
                        style={[styles.input, styles.birthInput]}
                        keyboardType="numbers-and-punctuation"
                      />
                      <AgeText birthDate={child.birthDate} styles={styles} />
                    </View>
                    {ageFromBirthDate(child.birthDate) == null ? (
                      <TextInput
                        value={child.age}
                        onChangeText={(value) => updateChild(child.id, { age: value })}
                        placeholder={t('form.childAge')}
                        placeholderTextColor={colors.muted}
                        style={styles.input}
                      />
                    ) : null}
                    <TextInput
                      value={child.fatherName}
                      onChangeText={(value) => updateChild(child.id, { fatherName: value })}
                      placeholder={t('form.fatherPlaceholder')}
                      placeholderTextColor={colors.muted}
                      style={styles.input}
                      accessibilityLabel={t('form.fatherName')}
                    />
                    <Text style={styles.relationLabel}>{t('form.fatherRelation')}</Text>
                    <View style={styles.relationRow}>
                      {FATHER_RELATIONS.map((item) => {
                        const selected = (child.fatherRelation ?? 'ex') === item.id;
                        return (
                          <Pressable
                            key={item.id}
                            style={[styles.relationChip, selected && styles.relationChipOn]}
                            onPress={() => updateChild(child.id, { fatherRelation: item.id as FatherRelationId })}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                          >
                            <Text style={[styles.relationChipText, selected && styles.relationChipTextOn]}>{t(`father.${item.id}`)}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    <Text style={styles.childSummary}>
                      {t('form.childFatherLine', {
                        child: child.name.trim() || t('form.children'),
                        father: child.fatherName.trim() || ((child.fatherRelation ?? 'ex') === 'user' ? t('father.user') : t('form.fatherName')),
                        relation:
                          (child.fatherRelation ?? 'ex') === 'ex'
                            ? t('father.exNote')
                            : t(`father.${child.fatherRelation ?? 'ex'}`),
                      })}
                    </Text>
                    <Pressable
                      onPress={() => {
                        setChildren((current) => current.filter((item) => item.id !== child.id));
                        setOpenChildren((current) => current.filter((id) => id !== child.id));
                      }}
                      accessibilityRole="button"
                    >
                      <Text style={styles.avatarRemove}>{t('form.removeChild')}</Text>
                    </Pressable>
                  </>
                ) : null}
              </View>
            );
          })}
          <Pressable style={styles.menuCard} onPress={() => setSheet('facts')} accessibilityRole="button">
            <Text style={styles.menuCardText}>{t('form.factsCount', { count: facts.length })}</Text>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{facts.length}</Text>
            </View>
          </Pressable>
          <Pressable style={styles.menuCard} onPress={() => setSheet('events')} accessibilityRole="button">
            <Text style={styles.menuCardText}>{t('form.eventsCount', { count: events.length })}</Text>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{events.length}</Text>
            </View>
          </Pressable>
          <Text style={styles.label}>{t('form.notes')}</Text>
          <TextInput
            value={context}
            onChangeText={setContext}
            placeholder={t('form.notesPlaceholder')}
            placeholderTextColor={colors.muted}
            style={[styles.input, styles.multiline]}
            multiline
            textAlignVertical="top"
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.actions}>
            <Pressable style={styles.cancel} onPress={onCancel} accessibilityRole="button">
              <Text style={styles.cancelText}>{t('common.cancel')}</Text>
            </Pressable>
            <Pressable style={styles.confirm} onPress={submit} accessibilityRole="button">
              <Text style={styles.confirmText}>{confirmLabel}</Text>
            </Pressable>
          </View>
          </ScrollView>
        </View>
      </View>
      <Modal visible={sheet != null} transparent animationType="fade" onRequestClose={() => setSheet(null)} statusBarTranslucent>
        <View style={styles.backdrop}>
          <View style={styles.card}>
            <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
              <Text style={styles.title}>{sheet === 'events' ? t('form.events') : t('form.facts')}</Text>
              {sheet === 'events' ? (
                <>
                  <TextInput
                    value={eventDate}
                    onChangeText={setEventDate}
                    placeholder={t('form.eventDate')}
                    placeholderTextColor={colors.muted}
                    style={[styles.input, styles.sheetField]}
                    keyboardType="numbers-and-punctuation"
                  />
                  <EntryComposer
                    styles={styles}
                    colors={colors}
                    value={eventDraft}
                    placeholder={t('form.eventPlaceholder')}
                    addLabel={t('form.addEvent')}
                    onChange={setEventDraft}
                    onAdd={addEvent}
                  />
                  <EntryList
                    styles={styles}
                    colors={colors}
                    entries={events}
                    calendar
                    emptyLabel={t('form.noEvents')}
                    removeLabel={t('form.removeEvent')}
                    onRemove={(id) => setEvents((current) => current.filter((entry) => entry.id !== id))}
                  />
                </>
              ) : (
                <>
                  <EntryComposer
                    styles={styles}
                    colors={colors}
                    value={factDraft}
                    placeholder={t('form.factPlaceholder')}
                    addLabel={t('form.addFact')}
                    onChange={setFactDraft}
                    onAdd={addFact}
                  />
                  <EntryList
                    styles={styles}
                    colors={colors}
                    entries={facts}
                    emptyLabel={t('form.noFacts')}
                    removeLabel={t('form.removeFact')}
                    onRemove={(id) => setFacts((current) => current.filter((entry) => entry.id !== id))}
                  />
                </>
              )}
              {error ? <Text style={styles.error}>{error}</Text> : null}
              <Pressable style={styles.confirmWide} onPress={() => setSheet(null)} accessibilityRole="button">
                <Text style={styles.confirmText}>{t('form.done')}</Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
      <AvatarCropper
        uri={cropUri}
        onCancel={() => setCropUri(null)}
        onApply={(nextUri) => {
          setPickedUri(nextUri);
          setRemovedAvatar(false);
          setCropUri(null);
        }}
      />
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
  const { t } = useI18n();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>{title}</Text>
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {chats.length === 0 ? (
              <Text style={styles.empty}>{t('form.noChats')}</Text>
            ) : (
              chats.map((chat) => (
                <Pressable key={chat.id} style={styles.chatRow} onPress={() => onSelect(chat.id)}>
                  <Text style={styles.chatName}>{chat.name}</Text>
                  <Text style={styles.chatPreview}>{localizeStored(chat.preview)}</Text>
                </Pressable>
              ))
            )}
          </ScrollView>
          <Pressable style={styles.create} onPress={onCreate} accessibilityRole="button">
            <Text style={styles.confirmText}>{t('chat.new')}</Text>
          </Pressable>
          <Pressable style={styles.cancelWide} onPress={onCancel} accessibilityRole="button">
            <Text style={styles.cancelText}>{t('common.cancel')}</Text>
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
          <Text style={styles.entryText}>{entry.date ? `${entry.date} · ${entry.text}` : entry.text}</Text>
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

function childSummary(child: ChildEntry, t: (key: 'form.children' | 'form.ageYear' | 'form.ageYears' | 'form.childFatherShort', vars?: Record<string, string | number>) => string) {
  const name = child.name.trim() || t('form.children');
  const years = ageFromBirthDate(child.birthDate);
  const manualAge = Number(child.age.trim());
  const age = years ?? (child.age.trim() && Number.isFinite(manualAge) ? manualAge : null);
  const ageLabel = age == null ? '' : age === 1 ? ` (${t('form.ageYear')})` : ` (${t('form.ageYears', { age })})`;
  const father = child.fatherName.trim();
  const fatherLabel = father ? ` • ${t('form.childFatherShort', { father })}` : '';
  return `${name}${ageLabel}${fatherLabel}`;
}

function AgeText({
  birthDate,
  styles,
}: {
  birthDate: string;
  styles: ReturnType<typeof makeStyles>;
}) {
  const { t } = useI18n();
  const age = ageFromBirthDate(birthDate);
  if (age == null) return null;
  return <Text style={styles.ageText}>{age === 1 ? t('form.ageYear') : t('form.ageYears', { age })}</Text>;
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
  languageBlock: { marginTop: spacing.md, gap: spacing.sm },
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
  birthRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  birthInput: { flex: 1 },
  ageText: { color: colors.accent, fontWeight: '700', fontSize: 15, minWidth: 72 },
  childHead: { marginTop: spacing.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  childPlus: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  relationLabel: { color: colors.ink, fontSize: 13, fontWeight: '700' },
  relationRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  relationChip: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: colors.card,
  },
  relationChipOn: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  relationChipText: { color: colors.ink, fontSize: 13, fontWeight: '600' },
  relationChipTextOn: { color: colors.accent },
  childSummary: { color: colors.ink, fontSize: 13, lineHeight: 18 },
  childToggle: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  childToggleText: { flex: 1, color: colors.ink, fontSize: 15, fontWeight: '700' },
  childCollapse: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  childArrow: { color: colors.accent, fontSize: 14, fontWeight: '700' },
  childCard: {
    marginTop: spacing.sm,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    padding: spacing.sm,
    backgroundColor: colors.background,
  },
  menuCard: {
    marginTop: spacing.md,
    minHeight: 52,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  menuCardText: { flex: 1, color: colors.ink, fontSize: 16, fontWeight: '700' },
  badge: {
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    paddingHorizontal: 8,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.white, fontWeight: '700', fontSize: 13 },
  sheetField: { marginTop: spacing.md },
  confirmWide: {
    marginTop: spacing.lg,
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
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

