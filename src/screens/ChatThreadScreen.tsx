import { useEffect, useRef, useState, useMemo } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
} from 'react-native';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaView } from 'react-native-safe-area-context';

import { toUploadPart } from '../audio';
import { buildChatRequest, completeChat, summarizeConversation } from '../chatApi';
import { ChatFormDialog } from '../components/ChatDialogs';
import { ChoiceDialog } from '../components/ChoiceDialog';
import { MessageList } from '../components/MessageList';
import { createId } from '../format';
import { useLibrary } from '../LibraryContext';
import { isContextLimitError, ProviderRequestError } from '../providerError';
import { useSettings } from '../SettingsContext';
import {
  createBackup,
  deleteStoredImage,
  imageUri,
  readImageBase64,
  storeCompressedImage,
} from '../storage';
import { spacing, useColors, type Palette } from '../theme';
import { transcribeAudio } from '../transcribe';
import { COMPRESS_NOTE, type ChatMessage, type ChatRecord, type ProviderId, type RelationshipId } from '../types';

type Props = {
  chatId: string;
  draftText?: string;
  draftImage?: string | null;
  onBack: () => void;
  onOpenBackups: () => void;
  onMissing: () => void;
};

type Fallback =
  | { kind: 'send'; detail: string }
  | { kind: 'mic'; uri: string; detail: string }
  | { kind: 'compress'; detail: string; backedUp: boolean }
  | { kind: 'regenerate'; message: ChatMessage; detail: string };

export function ChatThreadScreen({
  chatId,
  draftText,
  draftImage,
  onBack,
  onOpenBackups,
  onMissing,
}: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { settings } = useSettings();
  const { loadChat, saveChat } = useLibrary();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [chat, setChat] = useState<ChatRecord | null>(null);
  const [draft, setDraft] = useState(draftText ?? '');
  const [attachment, setAttachment] = useState<string | null>(draftImage ?? null);
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmCompress, setConfirmCompress] = useState(false);
  const [myStyle, setMyStyle] = useState(true);
  const [limitPrompt, setLimitPrompt] = useState(false);
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fallback, setFallback] = useState<Fallback | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const attachmentRef = useRef<string | null>(attachment);
  const keptImages = useRef(new Set<string>());
  const recordingRef = useRef(false);
  const onMissingRef = useRef(onMissing);
  attachmentRef.current = attachment;
  recordingRef.current = recording;
  onMissingRef.current = onMissing;

  useEffect(() => {
    let active = true;
    loadChat(chatId).then((record) => {
      if (!active) return;
      if (!record) {
        onMissingRef.current();
        return;
      }
      setChat(record);
    });
    return () => {
      active = false;
    };
  }, [chatId, loadChat]);

  useEffect(() => {
    return () => {
      const pending = attachmentRef.current;
      if (pending && !keptImages.current.has(pending)) void deleteStoredImage(pending);
      if (recordingRef.current) void recorder.stop();
    };
  }, [recorder]);

  function apiKeyFor(provider: ProviderId): string {
    const key = provider === 'groq' ? settings.groqApiKey.trim() : settings.openaiApiKey.trim();
    if (!key) {
      throw new Error(
        provider === 'groq'
          ? 'Bitte hinterlege zuerst einen Groq API-Key in den Einstellungen.'
          : 'Bitte hinterlege zuerst einen OpenAI API-Key in den Einstellungen.',
      );
    }
    return key;
  }

  async function send(provider: ProviderId) {
    if (!chat || sending) return;
    const text = draft.trim();
    const imageName = attachment;
    if (!text && !imageName) return;
    setSending(true);
    setError(null);
    try {
      const imageBase64 = imageName ? await readImageBase64(imageName) : null;
      const reply = await completeChat({
        provider,
        apiKey: apiKeyFor(provider),
        vision: Boolean(imageBase64),
        messages: buildChatRequest({
          context: chat.context,
          relationship: chat.relationship,
          history: chat.messages,
          text,
          imageBase64,
          writingStyle: settings.writingStyle,
          useOwnStyle: myStyle,
        }),
      });
      const now = Date.now();
      const userMessage: ChatMessage = {
        id: createId(),
        role: 'user',
        text,
        createdAt: now,
        imagePath: imageName,
        imageDescription: imageName ? reply : null,
      };
      const assistant: ChatMessage = {
        id: createId(),
        role: 'assistant',
        text: reply,
        createdAt: now + 1,
        imagePath: null,
        imageDescription: null,
      };
      const next: ChatRecord = { ...chat, messages: [...chat.messages, userMessage, assistant] };
      if (imageName) keptImages.current.add(imageName);
      setChat(next);
      setDraft('');
      setAttachment(null);
      await saveChat(next);
    } catch (caught) {
      if (isContextLimitError(caught)) {
        setLimitPrompt(true);
        return;
      }
      if (provider === 'groq' && caught instanceof ProviderRequestError && settings.openaiApiKey.trim()) {
        setFallback({ kind: 'send', detail: caught.message });
        return;
      }
      setError(caught instanceof Error ? caught.message : 'Die Nachricht konnte nicht gesendet werden.');
    } finally {
      setSending(false);
    }
  }

  async function pickImage() {
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 1,
      });
      if (picked.canceled || !picked.assets[0]) return;
      const name = await storeCompressedImage(picked.assets[0].uri);
      if (attachment && !keptImages.current.has(attachment)) await deleteStoredImage(attachment);
      setAttachment(name);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Das Bild konnte nicht ausgewählt werden.');
    }
  }

  function removeAttachment() {
    if (attachment && !keptImages.current.has(attachment)) void deleteStoredImage(attachment);
    setAttachment(null);
  }

  async function toggleMic(provider: ProviderId = settings.provider) {
    if (transcribing || sending) return;
    if (recording) {
      setRecording(false);
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) {
        setError('Die Aufnahme konnte nicht gespeichert werden.');
        return;
      }
      await transcribeClip(uri, provider);
      return;
    }

    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setError('Mikrofonzugriff wurde nicht erlaubt.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecording(true);
      setError(null);
    } catch {
      setRecording(false);
      setError('Die Aufnahme konnte nicht gestartet werden.');
    }
  }

  async function transcribeClip(uri: string, provider: ProviderId) {
    setTranscribing(true);
    setError(null);
    try {
      const text = await transcribeAudio(
        toUploadPart({
          uri,
          name: 'sprachnachricht.m4a',
          mimeType: 'audio/mp4',
          size: null,
        }),
        provider,
        apiKeyFor(provider),
      );
      setDraft((current) => (current.trim() ? `${current.trim()} ${text}` : text));
    } catch (caught) {
      if (provider === 'groq' && caught instanceof ProviderRequestError && settings.openaiApiKey.trim()) {
        setFallback({ kind: 'mic', uri, detail: caught.message });
        return;
      }
      setError(caught instanceof Error ? caught.message : 'Die Aufnahme konnte nicht umgewandelt werden.');
    } finally {
      setTranscribing(false);
    }
  }

  async function compress(provider: ProviderId, backedUp: boolean) {
    if (!chat || compressing) return;
    const hasContent = chat.messages.some((message) => message.role !== 'note');
    if (!hasContent) {
      setError('Es gibt noch nichts zum Komprimieren.');
      return;
    }
    setCompressing(true);
    setError(null);
    let didBackup = backedUp;
    try {
      if (!didBackup) {
        await createBackup(chat);
        didBackup = true;
      }
      const summary = await summarizeConversation({
        context: chat.context,
        relationship: chat.relationship,
        messages: chat.messages,
        provider,
        apiKey: apiKeyFor(provider),
      });
      const now = Date.now();
      const next: ChatRecord = {
        ...chat,
        context: chat.context,
        messages: [
          {
            id: createId(),
            role: 'assistant',
            text: summary,
            createdAt: now,
            imagePath: null,
            imageDescription: null,
          },
          {
            id: createId(),
            role: 'note',
            text: COMPRESS_NOTE,
            createdAt: now + 1,
            imagePath: null,
            imageDescription: null,
          },
        ],
      };
      setChat(next);
      await saveChat(next);
    } catch (caught) {
      if (isContextLimitError(caught)) {
        setError(
          didBackup
            ? 'Die Zusammenfassung ist trotz Aufteilung zu groß. Der bisherige Verlauf bleibt erhalten. Ein Backup wurde gesichert.'
            : 'Die Zusammenfassung ist trotz Aufteilung zu groß. Der bisherige Verlauf bleibt erhalten.',
        );
        return;
      }
      if (provider === 'groq' && caught instanceof ProviderRequestError && settings.openaiApiKey.trim()) {
        setFallback({ kind: 'compress', detail: caught.message, backedUp: didBackup });
        return;
      }
      const message = caught instanceof Error ? caught.message : 'Die Zusammenfassung ist fehlgeschlagen.';
      setError(
        didBackup
          ? `${message} Der bisherige Verlauf bleibt erhalten. Ein Backup wurde gesichert.`
          : message,
      );
    } finally {
      setCompressing(false);
    }
  }

  async function saveContext(_name: string, context: string, relationship: RelationshipId) {
    if (!chat) return;
    const next = { ...chat, context, relationship };
    setChat(next);
    setEditing(false);
    try {
      await saveChat(next);
    } catch {
      setError('Der Personen-Kontext konnte nicht gespeichert werden.');
    }
  }

  async function removeMessage(message: ChatMessage) {
    if (!chat) return;
    const next = { ...chat, messages: chat.messages.filter((item) => item.id !== message.id) };
    setChat(next);
    try {
      await saveChat(next);
    } catch {
      setError('Die Nachricht konnte nicht gelöscht werden.');
    }
  }

  async function regenerate(message: ChatMessage, provider: ProviderId) {
    if (!chat || sending) return;
    const index = chat.messages.findIndex((item) => item.id === message.id);
    let userIndex = -1;
    for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
      if (chat.messages[cursor].role === 'user') {
        userIndex = cursor;
        break;
      }
    }
    if (userIndex < 0) {
      setError('Zu dieser Antwort gibt es keine vorherige Nachricht.');
      return;
    }
    const user = chat.messages[userIndex];
    setSending(true);
    setError(null);
    try {
      const imageBase64 = user.imagePath ? await readImageBase64(user.imagePath) : null;
      const reply = await completeChat({
        provider,
        apiKey: apiKeyFor(provider),
        vision: Boolean(imageBase64),
        messages: buildChatRequest({
          context: chat.context,
          relationship: chat.relationship,
          history: chat.messages.slice(0, userIndex),
          text: user.text,
          imageBase64,
          writingStyle: settings.writingStyle,
          useOwnStyle: myStyle,
        }),
      });
      const next: ChatRecord = {
        ...chat,
        messages: chat.messages.map((item) => {
          if (item.id === user.id) {
            return { ...item, imageDescription: item.imagePath ? reply : item.imageDescription };
          }
          if (item.id === message.id) return { ...item, text: reply };
          return item;
        }),
      };
      setChat(next);
      await saveChat(next);
    } catch (caught) {
      if (isContextLimitError(caught)) {
        setLimitPrompt(true);
        return;
      }
      if (provider === 'groq' && caught instanceof ProviderRequestError && settings.openaiApiKey.trim()) {
        setFallback({ kind: 'regenerate', message, detail: caught.message });
        return;
      }
      setError(caught instanceof Error ? caught.message : 'Die Antwort konnte nicht neu erzeugt werden.');
    } finally {
      setSending(false);
    }
  }

  function retryFallback() {
    const job = fallback;
    setFallback(null);
    if (!job) return;
    if (job.kind === 'send') void send('openai');
    if (job.kind === 'mic') void transcribeClip(job.uri, 'openai');
    if (job.kind === 'compress') void compress('openai', job.backedUp);
    if (job.kind === 'regenerate') void regenerate(job.message, 'openai');
  }

  if (!chat) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }

  const preview = imageUri(attachment);
  const busy = sending || transcribing || compressing || recording;
  const longChat = chat.messages.filter((message) => message.role !== 'note').length > 25;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Zurück" style={styles.iconButton}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>
          {chat.name}
        </Text>
        <Pressable
          onPress={() => setMenu(true)}
          accessibilityRole="button"
          accessibilityLabel="Menü"
          style={styles.iconButton}
        >
          <Text style={styles.menuIcon}>⋮</Text>
        </Pressable>
      </View>
      {longChat ? (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>Chat wird sehr lang – empfehle jetzt zu komprimieren.</Text>
          <Pressable onPress={() => setConfirmCompress(true)} accessibilityRole="button">
            <Text style={styles.bannerAction}>Komprimieren</Text>
          </Pressable>
        </View>
      ) : null}

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.messages}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
        >
          <MessageList
            messages={chat.messages}
            onDelete={(message) => void removeMessage(message)}
            onRegenerate={(message) => void regenerate(message, settings.provider)}
          />
          {sending ? <Text style={styles.status}>Antwort wird erstellt …</Text> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>

        {preview ? (
          <View style={styles.previewWrap}>
            <Image source={{ uri: preview }} style={styles.preview} />
            <Pressable style={styles.remove} onPress={removeAttachment} accessibilityLabel="Bild entfernen">
              <Text style={styles.removeText}>X</Text>
            </Pressable>
          </View>
        ) : null}
        {recording ? <Text style={styles.recording}>Aufnahme läuft. Tippe erneut auf das Mikrofon.</Text> : null}
        {transcribing ? <Text style={styles.recording}>Sprachnachricht wird in Text umgewandelt …</Text> : null}

        <Pressable
          style={[styles.styleChip, myStyle ? styles.styleChipOn : styles.styleChipOff]}
          onPress={() => setMyStyle((value) => !value)}
          accessibilityRole="switch"
          accessibilityState={{ checked: myStyle }}
          accessibilityLabel={myStyle ? 'Mein Stil ist an' : 'Mein Stil ist aus'}
        >
          <Text style={[styles.styleChipText, myStyle ? styles.styleChipTextOn : styles.styleChipTextOff]}>
            Mein Stil: {myStyle ? 'AN' : 'AUS'}
          </Text>
        </Pressable>

        <View style={styles.composer}>
          <Pressable onPress={() => void pickImage()} disabled={busy} accessibilityLabel="Bild auswählen">
            <Text style={[styles.tool, busy && styles.dim]}>Bild</Text>
          </Pressable>
          <Pressable onPress={() => void toggleMic()} disabled={sending || transcribing || compressing} accessibilityLabel="Mikrofon">
            <Text style={[styles.tool, recording && styles.toolLive]}>{recording ? 'Stopp' : 'Mikro'}</Text>
          </Pressable>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Nachricht"
            placeholderTextColor={colors.muted}
            style={styles.input}
            multiline
          />
          <Pressable
            style={[styles.send, (!draft.trim() && !attachment) || busy ? styles.dim : null]}
            disabled={(!draft.trim() && !attachment) || busy}
            onPress={() => void send(settings.provider)}
            accessibilityRole="button"
          >
            <Text style={styles.sendText}>Senden</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      {menu ? (
        <Pressable style={styles.menuBackdrop} onPress={() => setMenu(false)}>
          <View style={styles.menuCard}>
            <MenuItem
              label="Personen-Kontext bearbeiten"
              onPress={() => {
                setMenu(false);
                setEditing(true);
              }}
            />
            <MenuItem
              label="Chat komprimieren"
              onPress={() => {
                setMenu(false);
                setConfirmCompress(true);
              }}
            />
            <MenuItem
              label="Backups"
              onPress={() => {
                setMenu(false);
                onOpenBackups();
              }}
            />
          </View>
        </Pressable>
      ) : null}

      <ChatFormDialog
        visible={editing}
        title="Personen-Kontext bearbeiten"
        initialName={chat.name}
        initialContext={chat.context}
        initialRelationship={chat.relationship}
        nameEditable={false}
        confirmLabel="Speichern"
        onCancel={() => setEditing(false)}
        onSubmit={(name, context, relationship) => void saveContext(name, context, relationship)}
      />
      <ChoiceDialog
        visible={confirmCompress}
        message="Der komplette Verlauf wird zuerst als Backup gesichert. Danach ersetzt eine Zusammenfassung den aktiven Chat. Der Personen-Kontext bleibt erhalten."
        confirmLabel="Ja"
        cancelLabel="Abbrechen"
        onCancel={() => setConfirmCompress(false)}
        onConfirm={() => {
          setConfirmCompress(false);
          void compress(settings.provider, false);
        }}
      />
      <ChoiceDialog
        visible={limitPrompt}
        message="Der Chatverlauf ist zu lang für eine Anfrage. Soll ich ihn jetzt automatisch komprimieren und als Backup sichern?"
        confirmLabel="Ja"
        cancelLabel="Abbrechen"
        onCancel={() => setLimitPrompt(false)}
        onConfirm={() => {
          setLimitPrompt(false);
          void compress(settings.provider, false);
        }}
      />
      <ChoiceDialog
        visible={fallback != null}
        message="Groq hat einen Fehler zurückgegeben. Möchtest du es stattdessen über OpenAI versuchen?"
        detail={fallback?.detail}
        confirmLabel="Ja"
        cancelLabel="Abbrechen"
        onConfirm={retryFallback}
        onCancel={() => {
          const detail = fallback?.detail;
          setFallback(null);
          if (detail) setError(detail);
        }}
      />
      {compressing ? (
        <View style={styles.busyCover}>
          <ActivityIndicator color={colors.white} />
          <Text style={styles.busyText}>Chat wird komprimiert …</Text>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function MenuItem({ label, onPress }: { label: string; onPress: () => void }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <Pressable style={styles.menuItem} onPress={onPress} accessibilityRole="button">
      <Text style={styles.menuLabel}>{label}</Text>
    </Pressable>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingBottom: spacing.sm,
    gap: spacing.xs,
  },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  back: { color: colors.accent, fontSize: 34, lineHeight: 36, fontWeight: '500' },
  title: { flex: 1, textAlign: 'center', color: colors.ink, fontSize: 18, fontWeight: '700' },
  menuIcon: { color: colors.ink, fontSize: 26, fontWeight: '700' },
  banner: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    padding: spacing.sm,
    borderRadius: 14,
    backgroundColor: colors.warningBg,
    gap: 4,
  },
  bannerText: { color: colors.warningInk, fontSize: 14, lineHeight: 20 },
  bannerAction: { color: colors.warningInk, fontSize: 14, fontWeight: '700' },
  messages: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  status: { color: colors.muted, marginTop: spacing.sm },
  error: { color: colors.danger, marginTop: spacing.sm, lineHeight: 20 },
  previewWrap: { marginHorizontal: spacing.lg, marginBottom: spacing.sm, width: 92 },
  preview: { width: 92, height: 72, borderRadius: 12, backgroundColor: colors.line },
  remove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeText: { color: colors.white, fontSize: 12, fontWeight: '700' },
  recording: { color: colors.accent, paddingHorizontal: spacing.lg, marginBottom: spacing.xs, fontWeight: '700' },
  styleChip: {
    alignSelf: 'flex-start',
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    minHeight: 36,
    borderRadius: 999,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  styleChipOn: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  styleChipOff: { backgroundColor: colors.card, borderColor: colors.line },
  styleChipText: { fontSize: 14, fontWeight: '700' },
  styleChipTextOn: { color: colors.accentPressed },
  styleChipTextOff: { color: colors.muted },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    backgroundColor: colors.card,
  },
  tool: {
    minWidth: 52,
    minHeight: 40,
    textAlign: 'center',
    textAlignVertical: 'center',
    color: colors.accent,
    fontWeight: '700',
    paddingTop: 10,
  },
  toolLive: { color: colors.danger },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 120,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: colors.ink,
    backgroundColor: colors.background,
    fontSize: 16,
  },
  send: {
    minHeight: 42,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendText: { color: colors.white, fontWeight: '700' },
  dim: { opacity: 0.45 },
  menuBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(27, 25, 20, 0.28)',
    alignItems: 'flex-end',
    paddingTop: 64,
    paddingRight: spacing.md,
  },
  menuCard: {
    width: 280,
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: 'hidden',
  },
  menuItem: { paddingHorizontal: spacing.md, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: colors.line },
  menuLabel: { color: colors.ink, fontSize: 16, fontWeight: '600' },
  busyCover: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(27, 25, 20, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  busyText: { color: colors.white, fontWeight: '700' },
});
}

