import { useEffect, useRef, useState, useMemo } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  Keyboard,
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
import { Ionicons } from '@expo/vector-icons';
import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AUDIO_DOCUMENT_TYPES, discardCachedAudio, toUploadPart } from '../audio';
import { buildChatRequest, completeChat, extractProfileMemories, mergeEntries, mergeEvents, summarizeConversation, summarizeWhatsAppExport } from '../chatApi';
import { visibleChatReply } from '../chatCheck';
import { Avatar } from '../components/Avatar';
import { AvatarPreview } from '../components/AvatarPreview';
import { ChatFormDialog } from '../components/ChatDialogs';
import { ChoiceDialog } from '../components/ChoiceDialog';
import { MessageList } from '../components/MessageList';
import { createId } from '../format';
import { tf, useI18n } from '../i18n';
import { aiReplyLanguage, resolveChatLanguages, type ChatAudioLanguage, type ChatOutputLanguage } from '../languages';
import { useLibrary } from '../LibraryContext';
import { isContextLimitError, ProviderRequestError } from '../providerError';
import { apiKeyForProvider } from '../providers';
import { useSettings } from '../SettingsContext';
import {
  createBackup,
  deleteStoredImage,
  imageUri,
  readImageBase64,
  resolveAvatar,
  storeCompressedImage,
} from '../storage';
import { spacing, useColors, type Palette } from '../theme';
import { transcribeForDisplay } from '../speech';
import {
  applyAudioTranscripts,
  contextWithSummary,
  discardExportFiles,
  discardImportFolder,
  formatVisibleHistory,
  historyForModel,
  isWhatsAppExport,
  readWhatsAppExport,
} from '../whatsappImport';
import {
  type AvatarChoice,
  type BackgroundId,
  type ChatMessage,
  messageImagePaths,
  type ChatRecord,
  type ChildEntry,
  type LocalAudio,
  type ProfileEntry,
  type ProviderId,
  type RelationshipId,
} from '../types';

type Props = {
  chatId: string;
  draftText?: string;
  draftImages?: string[] | null;
  draftAudio?: LocalAudio[] | null;
  importSource?: { uri: string; name: string } | null;
  onBack: () => void;
  onOpenBackups: () => void;
  onMissing: () => void;
  onComposerChange?: (chatId: string, composer: { text: string; images: string[]; audio: LocalAudio[] }) => void;
};

const VOICE_RECORDING: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 44100,
  numberOfChannels: 1,
  bitRate: 128000,
  android: {
    extension: '.m4a',
    outputFormat: 'mpeg4',
    audioEncoder: 'aac',
  },
  ios: {
    extension: '.m4a',
    outputFormat: IOSOutputFormat.MPEG4AAC,
    audioQuality: AudioQuality.HIGH,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {
    mimeType: 'audio/mp4',
    bitsPerSecond: 128000,
  },
};

type Fallback =
  | { kind: 'send'; detail: string }
  | { kind: 'mic'; uri: string; detail: string }
  | { kind: 'compress'; detail: string; backedUp: boolean }
  | { kind: 'remember'; detail: string }
  | { kind: 'regenerate'; message: ChatMessage; detail: string }
  | { kind: 'import'; detail: string };

export function ChatThreadScreen({
  chatId,
  draftText,
  draftImages,
  draftAudio,
  importSource,
  onBack,
  onOpenBackups,
  onMissing,
  onComposerChange,
}: Props) {
  const { t, locale } = useI18n();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const { settings } = useSettings();
  const { loadChat, saveChat } = useLibrary();
  const recorder = useAudioRecorder(VOICE_RECORDING);
  const recorderState = useAudioRecorderState(recorder, 250);
  const blink = useRef(new Animated.Value(1)).current;
  const [chat, setChat] = useState<ChatRecord | null>(null);
  const [draft, setDraft] = useState(draftText ?? '');
  const [attachments, setAttachments] = useState<string[]>(draftImages ?? []);
  const [audioFiles, setAudioFiles] = useState<LocalAudio[]>(draftAudio ?? []);
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState(false);
  const [confirmCompress, setConfirmCompress] = useState(false);
  const [myStyle, setMyStyle] = useState(true);
  const [limitPrompt, setLimitPrompt] = useState(false);
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [remembering, setRemembering] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fallback, setFallback] = useState<Fallback | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const attachmentRef = useRef<string[]>(attachments);
  const keptImages = useRef(new Set<string>());
  const recordingRef = useRef(false);
  const onMissingRef = useRef(onMissing);
  const onComposerChangeRef = useRef(onComposerChange);
  const importStarted = useRef(false);
  attachmentRef.current = attachments;
  recordingRef.current = recording;
  onMissingRef.current = onMissing;
  onComposerChangeRef.current = onComposerChange;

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
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, () => setKeyboardOpen(true));
    const hide = Keyboard.addListener(hideEvent, () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  useEffect(() => {
    if (!recording) {
      blink.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(blink, { toValue: 0.25, duration: 450, useNativeDriver: true }),
        Animated.timing(blink, { toValue: 1, duration: 450, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [blink, recording]);

  useEffect(() => {
    onComposerChangeRef.current?.(chatId, { text: draft, images: attachments, audio: audioFiles });
  }, [chatId, draft, attachments, audioFiles]);

  useEffect(() => {
    return () => {
      if (recordingRef.current) void recorder.stop();
    };
  }, [recorder]);

  function apiKeyFor(provider: ProviderId): string {
    const key = apiKeyForProvider(settings, provider);
    if (!key) {
      throw new Error(
        provider === 'gemini' ? t('thread.needGemini') : provider === 'groq' ? t('thread.needGroq') : t('thread.needOpenai'),
      );
    }
    return key;
  }

  useEffect(() => {
    if (!chat || !importSource || importStarted.current) return;
    importStarted.current = true;
    void importWhatsApp(importSource, settings.provider);
  }, [chat, importSource]);

  async function importWhatsApp(source: { uri: string; name: string }, provider: ProviderId) {
    setImporting(true);
    setError(null);
    const extracted: string[] = [];
    try {
      const current = await loadChat(chatId);
      if (!current) return;
      const exported = await readWhatsAppExport(source.uri, source.name);
      extracted.push(...exported.audios.map((file) => file.uri));
      if (!exported.messages.length) throw new Error(t('import.empty'));
      const transcripts: { name: string; text: string }[] = [];
      const languages = resolveChatLanguages(
        current.memoAudioLanguage,
        current.memoOutputLanguage,
        settings.audioLanguage,
        locale,
      );
      for (const file of exported.audios) {
        try {
          const spoken = await transcribeForDisplay({
            file: toUploadPart({ uri: file.uri, name: file.name, mimeType: file.mimeType, size: null }),
            provider,
            apiKey: apiKeyFor(provider),
            audioLanguage: languages.audio,
            outputLanguage: languages.output,
            personName: current.name,
          });
          transcripts.push({ name: file.name, text: spoken.text });
        } catch (caught) {
          if (provider === 'groq' && caught instanceof ProviderRequestError && settings.openaiApiKey.trim()) {
            const spoken = await transcribeForDisplay({
              file: toUploadPart({ uri: file.uri, name: file.name, mimeType: file.mimeType, size: null }),
              provider: 'openai',
              apiKey: apiKeyFor('openai'),
              audioLanguage: languages.audio,
              outputLanguage: languages.output,
              personName: current.name,
            });
            transcripts.push({ name: file.name, text: spoken.text });
            continue;
          }
          throw caught;
        }
      }
      const messages = applyAudioTranscripts(exported.messages, transcripts);
      const english = locale !== 'de';
      let prepared;
      try {
        prepared = await summarizeWhatsAppExport({
          provider,
          apiKey: apiKeyFor(provider),
          personName: current.name,
          history: historyForModel(messages),
          shorterHistory: historyForModel(messages, 60),
          birthDate: current.birthDate,
          children: current.children,
          facts: current.facts,
          events: current.events,
          relationship: current.relationship,
        });
      } catch (caught) {
        if (provider === 'groq' && caught instanceof ProviderRequestError && settings.openaiApiKey.trim()) {
          prepared = await summarizeWhatsAppExport({
            provider: 'openai',
            apiKey: apiKeyFor('openai'),
            personName: current.name,
            history: historyForModel(messages),
            shorterHistory: historyForModel(messages, 60),
            birthDate: current.birthDate,
            children: current.children,
            facts: current.facts,
            events: current.events,
            relationship: current.relationship,
          });
        } else {
          throw caught;
        }
      }
      const now = Date.now();
      const next = {
        ...current,
        context: contextWithSummary(current.context, prepared.summary, english),
        facts: mergeEntries(current.facts, prepared.facts),
        events: mergeEvents(current.events, prepared.events),
        messages: [
          ...current.messages,
          {
            id: createId(),
            role: 'note' as const,
            text: formatVisibleHistory(messages),
            createdAt: now,
            imagePath: null,
            imageDescription: null,
          },
          {
            id: createId(),
            role: 'assistant' as const,
            text: 'import.done',
            createdAt: now + 1,
            imagePath: null,
            imageDescription: null,
          },
        ],
      };
      setChat(next);
      await saveChat(next);
      await discardExportFiles([source.uri, ...extracted]);
      await discardImportFolder();
    } catch (caught) {
      await discardExportFiles(extracted);
      await discardImportFolder();
      if (provider === 'groq' && caught instanceof ProviderRequestError && settings.openaiApiKey.trim()) {
        setFallback({ kind: 'import', detail: caught.message });
        importStarted.current = false;
        return;
      }
      setError(caught instanceof Error ? caught.message : t('import.failed'));
    } finally {
      setImporting(false);
    }
  }

  async function pickWhatsAppExport() {
    setMenu(false);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['text/plain', 'text/*', 'application/zip', 'application/x-zip-compressed', 'application/octet-stream'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets[0]) return;
      const asset = picked.assets[0];
      const name = asset.name || 'chat.txt';
      if (!isWhatsAppExport(asset.mimeType || '', name)) {
        setError(t('import.badFile'));
        return;
      }
      importStarted.current = true;
      await importWhatsApp({ uri: asset.uri, name }, settings.provider);
    } catch {
      setError(t('import.failed'));
    }
  }

  async function send(provider: ProviderId) {
    if (!chat || sending) return;
    const note = draft.trim();
    const imageNames = attachments;
    if (!note && imageNames.length === 0 && audioFiles.length === 0) return;
    setSending(true);
    setError(null);
    try {
      const languages = resolveChatLanguages(
        chat.memoAudioLanguage,
        chat.memoOutputLanguage,
        settings.audioLanguage,
        locale,
      );
      let spoken = '';
      if (audioFiles.length) {
        const parts: string[] = [];
        for (let index = 0; index < audioFiles.length; index += 1) {
          const file = audioFiles[index];
          const transcript = await transcribeForDisplay({
            file: toUploadPart(file),
            provider,
            apiKey: apiKeyFor(provider),
            audioLanguage: languages.audio,
            outputLanguage: languages.output,
            personName: chat.name,
          });
          const sender = file.fromMe ? t('thread.fromMe') : t('thread.fromPerson', { name: chat.name });
          parts.push(t('thread.memoLabeled', { index: index + 1, sender, text: transcript.text }));
        }
        spoken = parts.join('\n\n');
      }
      const spokenBlock = spoken
        ? locale === 'de'
          ? `Transkribierte Sprachmemos:\n${spoken}`
          : `Transcribed voice memos:\n${spoken}`
        : '';
      const text = [note, spokenBlock].filter(Boolean).join('\n\n');
      const imageBase64s = await Promise.all(imageNames.map((name) => readImageBase64(name)));
      const reply = visibleChatReply(await completeChat({
        provider,
        apiKey: apiKeyFor(provider),
        vision: imageBase64s.length > 0,
        maxTokens: 1500,
        partnerName: chat.name,
        messages: buildChatRequest({
          context: chat.context,
          relationship: chat.relationship,
          backgrounds: chat.backgrounds,
          facts: chat.facts,
          events: chat.events,
          birthDate: chat.birthDate,
          children: chat.children,
          history: chat.messages,
          text,
          imageBase64s,
          includesVoiceMemos: Boolean(spoken),
          writingStyle: settings.writingStyle,
          useOwnStyle: myStyle,
          replyLanguage: aiReplyLanguage(languages.output, locale),
          provider,
        }),
      }));
      const now = Date.now();
      const userMessage: ChatMessage = {
        id: createId(),
        role: 'user',
        text,
        createdAt: now,
        imagePath: imageNames[0] ?? null,
        imagePaths: imageNames,
        imageDescription: imageNames.length ? reply : null,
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
      for (const imageName of imageNames) keptImages.current.add(imageName);
      const sentAudio = audioFiles;
      setChat(next);
      setDraft('');
      setAttachments([]);
      setAudioFiles([]);
      void discardCachedAudio(sentAudio);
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
      setError(caught instanceof Error ? caught.message : t('thread.sendFailed'));
    } finally {
      setSending(false);
    }
  }

  async function pickAudio() {
    if (busy) return;
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: [...AUDIO_DOCUMENT_TYPES],
        copyToCacheDirectory: true,
        multiple: true,
      });
      if (picked.canceled || !picked.assets.length) return;
      const next = picked.assets.map((asset) => ({
        uri: asset.uri,
        name: asset.name || 'sprachnachricht',
        mimeType: asset.mimeType || 'application/octet-stream',
        size: asset.size ?? null,
        fromMe: false,
      }));
      setAudioFiles((current) => {
        const seen = new Set(current.map((file) => file.uri));
        return [...current, ...next.filter((file) => !seen.has(file.uri))];
      });
      setError(null);
    } catch {
      setError(t('thread.audioPickFailed'));
    }
  }

  function toggleAudioSender(uri: string) {
    setAudioFiles((current) =>
      current.map((file) => (file.uri === uri ? { ...file, fromMe: !file.fromMe } : file)),
    );
  }

  function removeAudio(uri: string) {
    const file = audioFiles.find((item) => item.uri === uri);
    setAudioFiles((current) => current.filter((item) => item.uri !== uri));
    if (file) void discardCachedAudio([file]);
  }

  async function pickImage() {
    try {
      const remaining = Math.max(0, 3 - attachments.length);
      if (!remaining) return;
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 1,
        allowsMultipleSelection: true,
        selectionLimit: remaining,
      });
      if (picked.canceled || !picked.assets.length) return;
      const names: string[] = [];
      for (const asset of picked.assets.slice(0, remaining)) {
        names.push(await storeCompressedImage(asset.uri));
      }
      setAttachments((current) => [...current, ...names].slice(0, 3));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('thread.imagePickFailed'));
    }
  }

  function removeAttachment(name: string) {
    if (!keptImages.current.has(name)) void deleteStoredImage(name);
    setAttachments((current) => current.filter((item) => item !== name));
  }

  async function toggleMic(provider: ProviderId = settings.provider) {
    if (transcribing || sending) return;
    if (recording) {
      setRecording(false);
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) {
        setError(t('thread.recordSaveFailed'));
        return;
      }
      await transcribeClip(uri, provider);
      return;
    }

    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setError(t('thread.micDenied'));
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync(VOICE_RECORDING);
      recorder.record();
      setRecording(true);
      setError(null);
    } catch {
      setRecording(false);
      setError(t('thread.recordStartFailed'));
    }
  }

  async function cancelRecording() {
    setRecording(false);
    try {
      await recorder.stop();
    } catch {
      // Eine abgebrochene Aufnahme muss nicht umgewandelt werden.
    }
    setError(null);
  }

  async function transcribeClip(uri: string, provider: ProviderId) {
    setTranscribing(true);
    setError(null);
    try {
      const languages = chat
        ? resolveChatLanguages(chat.memoAudioLanguage, chat.memoOutputLanguage, settings.audioLanguage, locale)
        : { audio: settings.audioLanguage, output: settings.outputLanguage };
      const text = await transcribeForDisplay({
        file: toUploadPart({
          uri,
          name: 'sprachnachricht.m4a',
          mimeType: 'audio/mp4',
          size: null,
        }),
        provider,
        apiKey: apiKeyFor(provider),
        audioLanguage: languages.audio,
        outputLanguage: languages.output,
        personName: chat?.name,
      });
      setDraft((current) => (current.trim() ? `${current.trim()} ${text.text}` : text.text));
    } catch (caught) {
      if (provider === 'groq' && caught instanceof ProviderRequestError && settings.openaiApiKey.trim()) {
        setFallback({ kind: 'mic', uri, detail: caught.message });
        return;
      }
      setError(caught instanceof Error ? caught.message : t('thread.recordConvertFailed'));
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
    setNotice(null);
    let didBackup = backedUp;
    let working = chat;
    try {
      const remembered = await rememberQuietly(working, provider);
      if (remembered !== working) {
        const addedFacts = remembered.facts.length - working.facts.length;
        const addedEvents = remembered.events.length - working.events.length;
        working = remembered;
        setChat(working);
        await saveChat(working);
        if (addedFacts > 0 || addedEvents > 0) {
          setNotice(memoryNotice(addedFacts, addedEvents));
        }
      }
      if (!didBackup) {
        await createBackup(working);
        didBackup = true;
      }
      const summary = await summarizeConversation({
        context: working.context,
        relationship: working.relationship,
        backgrounds: working.backgrounds,
        facts: working.facts,
        events: working.events,
        birthDate: working.birthDate,
        children: working.children,
        messages: working.messages,
        provider,
        apiKey: apiKeyFor(provider),
        partnerName: working.name,
        replyLanguage: aiReplyLanguage(
          resolveChatLanguages(working.memoAudioLanguage, working.memoOutputLanguage, settings.audioLanguage, locale).output,
          locale,
        ),
      });
      const now = Date.now();
      const next: ChatRecord = {
        ...working,
        context: working.context,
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
            text: t('thread.compressNote'),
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
            ? t('thread.summaryTooBigBackup')
            : t('thread.summaryTooBig'),
        );
        return;
      }
      if (provider === 'groq' && caught instanceof ProviderRequestError && settings.openaiApiKey.trim()) {
        setFallback({ kind: 'compress', detail: caught.message, backedUp: didBackup });
        return;
      }
      const message = caught instanceof Error ? caught.message : t('thread.summaryFailed');
      setError(
        didBackup
          ? `${message} Der bisherige Verlauf bleibt erhalten. Ein Backup wurde gesichert.`
          : message,
      );
    } finally {
      setCompressing(false);
    }
  }

  async function applyMemories(current: ChatRecord, provider: ProviderId): Promise<ChatRecord> {
    const found = await extractProfileMemories({
      provider,
      apiKey: apiKeyFor(provider),
      messages: current.messages,
      facts: current.facts,
      events: current.events,
      birthDate: current.birthDate,
      children: current.children,
      relationship: current.relationship,
      partnerName: current.name,
      replyLanguage: aiReplyLanguage(
        resolveChatLanguages(current.memoAudioLanguage, current.memoOutputLanguage, settings.audioLanguage, locale).output,
        locale,
      ),
    });
    const facts = mergeEntries(current.facts, found.facts);
    const events = mergeEvents(current.events, found.events);
    const unchanged =
      facts.length === current.facts.length &&
      events.length === current.events.length &&
      facts.every((entry, index) => entry.text === current.facts[index]?.text) &&
      events.every(
        (entry, index) =>
          entry.text === current.events[index]?.text && entry.isoDate === current.events[index]?.isoDate,
      );
    return unchanged ? current : { ...current, facts, events };
  }

  async function rememberQuietly(current: ChatRecord, provider: ProviderId): Promise<ChatRecord> {
    try {
      return await applyMemories(current, provider);
    } catch (caught) {
      if (provider === 'groq' && caught instanceof ProviderRequestError && settings.openaiApiKey.trim()) {
        try {
          return await applyMemories(current, 'openai');
        } catch {
          return current;
        }
      }
      return current;
    }
  }

  async function remember(provider: ProviderId) {
    if (!chat || remembering || compressing || sending) return;
    const hasContent = chat.messages.some(
      (message) => message.role !== 'note' && (message.text.trim() || message.imageDescription),
    );
    if (!hasContent) {
      setNotice(null);
      setError(t('thread.nothingToRemember'));
      return;
    }
    setRemembering(true);
    setError(null);
    setNotice(null);
    try {
      const next = await applyMemories(chat, provider);
      if (next === chat) {
        setNotice(t('thread.memoryNone'));
        return;
      }
      setChat(next);
      await saveChat(next);
      setNotice(memoryNotice(next.facts.length - chat.facts.length, next.events.length - chat.events.length));
    } catch (caught) {
      if (provider === 'groq' && caught instanceof ProviderRequestError && settings.openaiApiKey.trim()) {
        setFallback({ kind: 'remember', detail: caught.message });
        return;
      }
      setError(caught instanceof Error ? caught.message : t('thread.rememberFailed'));
    } finally {
      setRemembering(false);
    }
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
    if (!chat) return;
    try {
      const avatarPath = await resolveAvatar(chat.avatarPath, avatar);
      const next = {
        ...chat,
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
      };
      setChat(next);
      setEditing(false);
      await saveChat(next);
    } catch {
      setError(t('chat.contextSaveFailed'));
    }
  }

  async function removeMessage(message: ChatMessage) {
    if (!chat) return;
    const next = { ...chat, messages: chat.messages.filter((item) => item.id !== message.id) };
    setChat(next);
    try {
      await saveChat(next);
    } catch {
      setError(t('thread.deleteFailed'));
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
      const imageBase64s = await Promise.all(messageImagePaths(user).map((name) => readImageBase64(name)));
      const reply = visibleChatReply(await completeChat({
        provider,
        apiKey: apiKeyFor(provider),
        vision: imageBase64s.length > 0,
        maxTokens: 1500,
        partnerName: chat.name,
        messages: buildChatRequest({
          context: chat.context,
          relationship: chat.relationship,
          backgrounds: chat.backgrounds,
          facts: chat.facts,
          events: chat.events,
          birthDate: chat.birthDate,
          children: chat.children,
          history: chat.messages.slice(0, userIndex),
          text: user.text,
          imageBase64s,
          writingStyle: settings.writingStyle,
          useOwnStyle: myStyle,
          replyLanguage: aiReplyLanguage(
            resolveChatLanguages(chat.memoAudioLanguage, chat.memoOutputLanguage, settings.audioLanguage, locale).output,
            locale,
          ),
          provider,
        }),
      }));
      const next: ChatRecord = {
        ...chat,
        messages: chat.messages.map((item) => {
          if (item.id === user.id) {
            return { ...item, imageDescription: messageImagePaths(item).length ? reply : item.imageDescription };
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
      setError(caught instanceof Error ? caught.message : t('thread.regenerateFailed'));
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
    if (job.kind === 'remember') void remember('openai');
    if (job.kind === 'regenerate') void regenerate(job.message, 'openai');
    if (job.kind === 'import' && importSource) void importWhatsApp(importSource, 'openai');
  }

  if (!chat) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }

  const busy = sending || transcribing || compressing || recording || remembering || importing;
  const canSend = Boolean(draft.trim() || attachments.length || audioFiles.length) && !busy;
  const longChat = chat.messages.filter((message) => message.role !== 'note').length > 25;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={t('thread.back')} style={styles.iconButton}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        <View style={styles.titleBlock}>
          <Pressable
            onPress={() => {
              if (imageUri(chat.avatarPath)) setAvatarPreview(true);
              else setEditing(true);
            }}
            accessibilityRole="button"
            accessibilityLabel={
              imageUri(chat.avatarPath) ? t('chat.showAvatar') : t('chat.editContext')
            }
            hitSlop={6}
          >
            <Avatar name={chat.name} imagePath={chat.avatarPath} size={38} />
          </Pressable>
          <Text style={styles.title} numberOfLines={1}>
            {chat.name}
          </Text>
        </View>
        <Pressable
          onPress={() => setMenu(true)}
          accessibilityRole="button"
          accessibilityLabel={t('thread.menu')}
          style={styles.iconButton}
        >
          <Text style={styles.menuIcon}>⋮</Text>
        </Pressable>
      </View>
      {longChat ? (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>{t('thread.long')}</Text>
          <Pressable onPress={() => setConfirmCompress(true)} accessibilityRole="button">
            <Text style={styles.bannerAction}>{t('thread.compress')}</Text>
          </Pressable>
        </View>
      ) : null}

      <KeyboardAvoidingView
        style={styles.flex}
        behavior="padding"
        keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top : 0}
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
          {sending ? <Text style={styles.status}>{t('thread.replying')}</Text> : null}
          {notice ? <Text style={styles.notice}>{notice}</Text> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>

        {attachments.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.previewRow}>
            {attachments.map((name) => {
              const uri = imageUri(name);
              return (
                <View key={name} style={styles.previewWrap}>
                  {uri ? <Image source={{ uri }} style={styles.preview} /> : null}
                  <Pressable
                    style={styles.remove}
                    onPress={() => removeAttachment(name)}
                    accessibilityLabel={t('thread.removeImage')}
                  >
                    <Text style={styles.removeText}>X</Text>
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>
        ) : null}
        {transcribing || (sending && audioFiles.length > 0) ? (
          <Text style={styles.recording}>{t('thread.transcribing')}</Text>
        ) : null}

        <View style={styles.styleRow}>
          <Pressable
            style={[styles.styleChip, myStyle ? styles.styleChipOn : styles.styleChipOff]}
            onPress={() => setMyStyle((value) => !value)}
            accessibilityRole="switch"
            accessibilityState={{ checked: myStyle }}
            accessibilityLabel={myStyle ? t('thread.styleOnA11y') : t('thread.styleOffA11y')}
          >
            <Text style={[styles.styleChipText, myStyle ? styles.styleChipTextOn : styles.styleChipTextOff]}>
              {myStyle ? t('thread.styleOn') : t('thread.styleOff')}
            </Text>
          </Pressable>
        </View>

        {audioFiles.map((file) => {
          const fromMe = Boolean(file.fromMe);
          const sender = fromMe ? t('thread.fromMe') : t('thread.fromPerson', { name: chat?.name ?? '' });
          return (
            <View key={file.uri} style={styles.audioPill}>
              <Ionicons name="musical-notes" size={16} color="#10B981" />
              <Text style={styles.audioName} numberOfLines={1}>
                {file.name}
              </Text>
              <Pressable
                onPress={() => toggleAudioSender(file.uri)}
                accessibilityRole="button"
                accessibilityLabel={sender}
                style={[styles.senderBadge, fromMe ? styles.senderBadgeMine : styles.senderBadgeTheirs]}
              >
                <Text style={[styles.senderBadgeText, fromMe ? styles.senderBadgeTextMine : styles.senderBadgeTextTheirs]} numberOfLines={1}>
                  {sender}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => removeAudio(file.uri)}
                accessibilityRole="button"
                accessibilityLabel={t('thread.removeAudio')}
                hitSlop={8}
              >
                <Ionicons name="close" size={18} color="#8E95A2" />
              </Pressable>
            </View>
          );
        })}

        <View style={[styles.composer, { paddingBottom: keyboardOpen ? 10 : Math.max(insets.bottom, 14) }]}>
          {recording ? (
            <View style={styles.recordBar}>
              <Animated.View style={[styles.recordDot, { opacity: blink }]} />
              <Text style={styles.recordTime}>{formatClock(recorderState.durationMillis)}</Text>
              <View style={styles.recordSpacer} />
              <Pressable
                onPress={() => void cancelRecording()}
                accessibilityRole="button"
                accessibilityLabel={t('thread.cancelRecording')}
                style={styles.iconButton}
              >
                <Ionicons name="trash-outline" size={22} color="#8E95A2" />
              </Pressable>
              <Pressable
                style={styles.send}
                onPress={() => void toggleMic()}
                accessibilityRole="button"
                accessibilityLabel={t('thread.finishRecording')}
              >
                <Ionicons name="checkmark" size={26} color={colors.white} />
              </Pressable>
            </View>
          ) : (
            <>
              <View style={styles.inputPill}>
                <Pressable
                  onPress={() => void pickImage()}
                  disabled={busy}
                  accessibilityLabel={t('thread.pickImage')}
                  style={styles.composerIcon}
                >
                  <Ionicons name="image-outline" size={22} color={busy ? colors.muted : colors.ink} />
                </Pressable>
                <Pressable
                  onPress={() => void pickAudio()}
                  disabled={busy}
                  accessibilityLabel={t('thread.pickAudio')}
                  style={styles.composerIcon}
                >
                  <Ionicons name="musical-notes-outline" size={22} color={busy ? colors.muted : colors.ink} />
                </Pressable>
                <TextInput
                  value={draft}
                  onChangeText={setDraft}
                  placeholder={t('thread.message')}
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                  multiline
                />
                <Pressable
                  onPress={() => void toggleMic()}
                  disabled={sending || transcribing || compressing}
                  accessibilityLabel={t('thread.mic')}
                  style={styles.iconButton}
                >
                  <Ionicons name="mic-outline" size={22} color={colors.ink} />
                </Pressable>
              </View>
              <Pressable
                style={[styles.send, !canSend && styles.dim]}
                disabled={!canSend}
                onPress={() => void send(settings.provider)}
                accessibilityRole="button"
                accessibilityLabel={t('thread.send')}
              >
                <Ionicons name="send" size={20} color={colors.white} />
              </Pressable>
            </>
          )}
        </View>
      </KeyboardAvoidingView>

      {menu ? (
        <Pressable style={styles.menuBackdrop} onPress={() => setMenu(false)}>
          <View style={styles.menuCard}>
            <MenuItem
              label={t('chat.editContext')}
              onPress={() => {
                setMenu(false);
                setEditing(true);
              }}
            />
            <MenuItem
              label={t('import.menu')}
              onPress={() => void pickWhatsAppExport()}
            />
            <MenuItem
              label={t('thread.remember')}
              onPress={() => {
                setMenu(false);
                void remember(settings.provider);
              }}
            />
            <MenuItem
              label={t('thread.compressMenu')}
              onPress={() => {
                setMenu(false);
                setConfirmCompress(true);
              }}
            />
            <MenuItem
              label={t('thread.backups')}
              onPress={() => {
                setMenu(false);
                onOpenBackups();
              }}
            />
          </View>
        </Pressable>
      ) : null}

      <AvatarPreview
        visible={avatarPreview}
        name={chat.name}
        imagePath={chat.avatarPath}
        onClose={() => setAvatarPreview(false)}
      />
      <ChatFormDialog
        visible={editing}
        title="Personen-Kontext bearbeiten"
        initialName={chat.name}
        initialContext={chat.context}
        initialRelationship={chat.relationship}
        initialBackgrounds={chat.backgrounds}
        initialFacts={chat.facts}
        initialEvents={chat.events}
        initialBirthDate={chat.birthDate}
        initialChildren={chat.children}
        initialAvatar={chat.avatarPath}
        initialMemoAudio={chat.memoAudioLanguage}
        initialMemoOutput={chat.memoOutputLanguage}
        nameEditable={false}
        confirmLabel={t('common.save')}
        onCancel={() => setEditing(false)}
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
      <ChoiceDialog
        visible={confirmCompress}
        message={t('thread.compressConfirm')}
        confirmLabel={t('common.yes')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setConfirmCompress(false)}
        onConfirm={() => {
          setConfirmCompress(false);
          void compress(settings.provider, false);
        }}
      />
      <ChoiceDialog
        visible={limitPrompt}
        message={t('thread.limitConfirm')}
        confirmLabel={t('common.yes')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setLimitPrompt(false)}
        onConfirm={() => {
          setLimitPrompt(false);
          void compress(settings.provider, false);
        }}
      />
      <ChoiceDialog
        visible={fallback != null}
        message={t('thread.groqFallback')}
        detail={fallback?.detail}
        confirmLabel={t('common.yes')}
        cancelLabel={t('common.cancel')}
        onConfirm={retryFallback}
        onCancel={() => {
          const detail = fallback?.detail;
          setFallback(null);
          if (detail) setError(detail);
        }}
      />
      {compressing || remembering || importing ? (
        <View style={styles.busyCover}>
          <ActivityIndicator color={colors.white} />
          <Text style={styles.busyText}>
            {importing ? t('import.working') : compressing ? t('thread.compressing') : t('thread.remembering')}
          </Text>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function formatClock(millis: number): string {
  const total = Math.max(0, Math.floor(millis / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function memoryNotice(facts: number, events: number): string {
  const parts: string[] = [];
  if (facts > 0) parts.push(facts === 1 ? tf('thread.factOne') : tf('thread.facts', { count: facts }));
  if (events > 0) parts.push(events === 1 ? tf('thread.eventOne') : tf('thread.events', { count: events }));
  return parts.length ? tf('thread.memoryAdded', { items: parts.join(tf('thread.memoryJoin')) }) : tf('thread.memoryNone');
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
  titleBlock: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  title: { flexShrink: 1, textAlign: 'center', color: colors.ink, fontSize: 18, fontWeight: '700' },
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
  notice: { color: colors.muted, marginTop: spacing.sm, lineHeight: 20 },
  error: { color: colors.danger, marginTop: spacing.sm, lineHeight: 20 },
  previewRow: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, gap: spacing.sm },
  previewWrap: { width: 92 },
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
  audioPill: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.xs,
    minHeight: 40,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  audioName: { flex: 1, color: colors.ink, fontSize: 14, fontWeight: '600' },
  senderBadge: {
    maxWidth: 132,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  senderBadgeTheirs: { backgroundColor: colors.line },
  senderBadgeMine: { backgroundColor: '#10B981' },
  senderBadgeText: { fontSize: 12, fontWeight: '700' },
  senderBadgeTextTheirs: { color: colors.muted },
  senderBadgeTextMine: { color: '#FFFFFF' },
  composerIcon: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  styleRow: { alignItems: 'center', marginBottom: spacing.sm },
  styleChip: {
    minHeight: 34,
    borderRadius: 999,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  styleChipOn: { backgroundColor: '#10B981' },
  styleChipOff: { backgroundColor: '#181B20' },
  styleChipText: { fontSize: 14, fontWeight: '700' },
  styleChipTextOn: { color: '#FFFFFF' },
  styleChipTextOff: { color: '#8E95A2' },
  recordBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    paddingLeft: 16,
    paddingRight: 4,
  },
  recordDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#EF4444',
    marginRight: 10,
  },
  recordTime: { color: colors.ink, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  recordSpacer: { flex: 1 },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    backgroundColor: colors.background,
  },
  inputPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    minHeight: 52,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    paddingLeft: 4,
    paddingRight: 4,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    paddingHorizontal: 6,
    paddingVertical: 10,
    color: colors.ink,
    fontSize: 16,
  },
  send: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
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

