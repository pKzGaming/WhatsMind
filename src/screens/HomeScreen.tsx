import { useEffect, useRef, useState, useMemo } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AUDIO_DOCUMENT_TYPES, describeAudio, toUploadPart } from '../audio';
import { completeChat } from '../chatApi';
import { ChoiceDialog } from '../components/ChoiceDialog';
import { LanguageField } from '../components/LanguageField';
import { HistoryModal } from '../components/HistoryModal';
import { RawTextDisclosure } from '../components/RawTextDisclosure';
import { languageName, useI18n } from '../i18n';
import {
  GLOBAL_AUDIO_OPTIONS,
  GLOBAL_OUTPUT_OPTIONS,
  aiReplyLanguage,
  normalizeAudioLanguage,
  normalizeOutputLanguage,
  type AudioLanguageSetting,
  type OutputLanguageSetting,
} from '../languages';
import { useLibrary } from '../LibraryContext';
import { ProviderRequestError } from '../providerError';
import { apiKeyForProvider, providerLabel } from '../providers';
import { useSettings } from '../SettingsContext';
import { transcribeForDisplay } from '../speech';
import { spacing, useColors, type Palette } from '../theme';
import type { IncomingAudio, LocalAudio, ProviderId } from '../types';

type Phase = 'idle' | 'working' | 'fallback' | 'done';

type Props = {
  incoming: IncomingAudio | null;
  shareNotice: string | null;
  onOpenSettings: () => void;
  onDismissShareNotice: () => void;
  onOpenInChat: (text: string) => void;
};

const QUICK_ACTION_IDS = ['summary', 'todos', 'reply'] as const;

export function HomeScreen({
  incoming,
  shareNotice,
  onOpenSettings,
  onDismissShareNotice,
  onOpenInChat,
}: Props) {
  const { t, locale } = useI18n();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { settings, loadError, saveSettings } = useSettings();
  const { transcripts, addTranscript } = useLibrary();
  const [candidate, setCandidate] = useState<LocalAudio[] | null>(null);
  const [batch, setBatch] = useState<{
    files: LocalAudio[];
    index: number;
    parts: string[];
    rawParts: string[];
  } | null>(null);
  const [progress, setProgress] = useState('');
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [activeFile, setActiveFile] = useState<LocalAudio | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [result, setResult] = useState('');
  const [resultRaw, setResultRaw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fallbackDetail, setFallbackDetail] = useState('');
  const [copied, setCopied] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionResult, setActionResult] = useState<{ title: string; text: string } | null>(null);
  const [actionFallback, setActionFallback] = useState<{
    id: (typeof QUICK_ACTION_IDS)[number];
    detail: string;
  } | null>(null);
  const [audioLanguage, setAudioLanguage] = useState<AudioLanguageSetting>(settings.audioLanguage);
  const [outputLanguage, setOutputLanguage] = useState<OutputLanguageSetting>(settings.outputLanguage);
  const [openLanguage, setOpenLanguage] = useState<'audio' | 'output' | null>(null);
  const phaseRef = useRef<Phase>('idle');
  phaseRef.current = phase;

  useEffect(() => {
    setAudioLanguage(settings.audioLanguage);
    setOutputLanguage(settings.outputLanguage);
  }, [settings.audioLanguage, settings.outputLanguage]);

  useEffect(() => {
    if (!incoming) return;
    if (phaseRef.current === 'working') {
      setError(t('home.busy'));
      return;
    }
    setCandidate(incoming.files);
    setConfirmVisible(true);
  }, [incoming]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2200);
    return () => clearTimeout(timer);
  }, [copied]);

  const activeKey = apiKeyForProvider(settings, settings.provider);
  const activeProviderLabel = providerLabel(settings.provider);

  async function pickFile() {
    if (phaseRef.current === 'working') return;
    onDismissShareNotice();
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: [...AUDIO_DOCUMENT_TYPES],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets[0]) return;
      const asset = picked.assets[0];
      setCandidate([
        {
          uri: asset.uri,
          name: asset.name || 'sprachnachricht',
          mimeType: asset.mimeType || 'application/octet-stream',
          size: asset.size ?? null,
        },
      ]);
      setConfirmVisible(true);
    } catch {
      setError(t('home.pickFailed'));
    }
  }

  function onCancelConfirm() {
    setConfirmVisible(false);
    setCandidate(null);
  }

  function onConfirmConvert() {
    if (!candidate?.length || phaseRef.current === 'working') return;
    const files = candidate;
    setConfirmVisible(false);
    setCandidate(null);
    onDismissShareNotice();
    void convertFiles(files, settings.provider);
  }

  function keepPartial(parts: string[], rawParts: string[], message: string) {
    setProgress('');
    if (parts.length) {
      setResult(parts.join('\n\n'));
      setResultRaw(rawParts.join('\n\n'));
      setActionResult(null);
      setPhase('done');
      setError(t('home.partial', { message }));
      return;
    }
    setError(message);
    setPhase('idle');
  }

  async function convertFiles(
    files: LocalAudio[],
    provider: ProviderId,
    resume?: { files: LocalAudio[]; index: number; parts: string[]; rawParts: string[] },
  ) {
    const apiKey = apiKeyForProvider(settings, provider);
    if (!apiKey) {
      setError(
        provider === 'gemini' ? t('thread.needGemini') : provider === 'groq' ? t('thread.needGroq') : t('thread.needOpenai'),
      );
      setPhase('idle');
      return;
    }

    const job = resume ?? { files, index: 0, parts: [] as string[], rawParts: [] as string[] };
    setBatch(job);
    setActiveFile({
      uri: files[0].uri,
      name: files.length > 1 ? t('home.memos', { count: files.length }) : files[0].name,
      mimeType: files[0].mimeType,
      size: files.length === 1 ? files[0].size : null,
    });
    if (!resume) {
      setResult('');
      setResultRaw('');
    }
    setCopied(false);
    setError(null);
    setPhase('working');

    for (let index = job.index; index < files.length; index += 1) {
      const file = files[index];
      setProgress(files.length > 1 ? t('home.convertingPart', { current: index + 1, total: files.length }) : '');
      let upload;
      try {
        upload = toUploadPart(file);
      } catch (caught) {
        keepPartial(job.parts, job.rawParts, caught instanceof Error ? caught.message : t('home.fileUnusable'));
        return;
      }

      try {
        const converted = await transcribeForDisplay({
          file: upload,
          provider,
          apiKey,
          audioLanguage,
          outputLanguage,
        });
        const text = converted.text;
        const raw = converted.raw;
        job.parts.push(files.length > 1 ? `Teil ${index + 1}:\n${text}` : text);
        job.rawParts.push(files.length > 1 ? `Teil ${index + 1}:\n${raw}` : raw);
        job.index = index + 1;
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : t('home.convertFailed');
        if (provider === 'groq' && caught instanceof ProviderRequestError && settings.openaiApiKey.trim()) {
          setBatch({ files, index, parts: [...job.parts], rawParts: [...job.rawParts] });
          setFallbackDetail(message);
          setProgress('');
          setPhase('fallback');
          return;
        }
        keepPartial(job.parts, job.rawParts, message);
        return;
      }
    }

    const text = job.parts.join('\n\n');
    const raw = job.rawParts.join('\n\n');
    setResult(text);
    setResultRaw(raw);
    setProgress('');
    setActionResult(null);
    setPhase('done');
    setBatch(null);
    try {
      await addTranscript(
        files.length > 1 ? t('home.memos', { count: files.length }) : files[0].name,
        text,
        raw,
      );
    } catch {
      setError(t('home.historySaveFailed'));
    }
  }

  function onCancelFallback() {
    const parts = batch?.parts ?? [];
    const rawParts = batch?.rawParts ?? [];
    setBatch(null);
    keepPartial(parts, rawParts, fallbackDetail || t('home.groqFailed'));
  }

  function onConfirmFallback() {
    if (!batch) {
      setPhase('idle');
      return;
    }
    void convertFiles(batch.files, 'openai', batch);
  }

  async function copyResult() {
    if (!result) return;
    await Clipboard.setStringAsync(result);
    setCopied(true);
  }

  function quickActions() {
    const language = languageName(aiReplyLanguage(outputLanguage, locale), locale);
    return [
      { id: 'summary' as const, label: t('home.summary'), instruction: t('home.summaryPrompt', { language }) },
      { id: 'todos' as const, label: t('home.todos'), instruction: t('home.todosPrompt', { language }) },
      { id: 'reply' as const, label: t('home.reply'), instruction: t('home.replyPrompt', { language }) },
    ];
  }

  async function runQuickAction(
    action: ReturnType<typeof quickActions>[number],
    provider: ProviderId,
  ) {
    const apiKey = apiKeyForProvider(settings, provider);
    if (!apiKey) {
      setError(
        provider === 'gemini' ? t('thread.needGemini') : provider === 'groq' ? t('thread.needGroq') : t('thread.needOpenai'),
      );
      return;
    }
    setActionBusy(action.id);
    setError(null);
    try {
      const text = await completeChat({
        provider,
        apiKey,
        vision: false,
        messages: [
          { role: 'system', content: action.instruction },
          { role: 'user', content: result },
        ],
      });
      setActionResult({ title: action.label, text });
    } catch (caught) {
      if (provider === 'groq' && caught instanceof ProviderRequestError && settings.openaiApiKey.trim()) {
        setActionFallback({ id: action.id, detail: caught.message });
        return;
      }
      setError(caught instanceof Error ? caught.message : t('home.actionFailed'));
    } finally {
      setActionBusy(null);
    }
  }

  const visibleError = error || shareNotice || loadError;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <View style={styles.brand}>
            <Image source={require('../../assets/icon.png')} style={styles.mark} accessibilityLabel="WhatsMind" />
            <View style={styles.brandText}>
              <Text style={styles.title}>WhatsMind</Text>
              <Text style={styles.subtitle}>{t('home.subtitle')}</Text>
            </View>
          </View>
          <Pressable onPress={() => setHistoryOpen(true)} accessibilityRole="button" style={styles.settings}>
            <Text style={styles.settingsText}>{t('home.history')}</Text>
          </Pressable>
        </View>

        <View style={styles.providerCard}>
          <Text style={styles.providerLabel}>{t('home.provider')}</Text>
          <Text style={styles.providerValue}>
            {activeProviderLabel}
            {settings.provider === 'gemini' ? ` · ${t('settings.recommended')}` : ''}
          </Text>
        </View>

        {!activeKey ? (
          <View style={styles.warning}>
            <Text style={styles.warningText}>
              {t('home.missingKey', { provider: activeProviderLabel })}
            </Text>
            <Pressable onPress={onOpenSettings} accessibilityRole="button">
              <Text style={styles.warningLink}>{t('home.addKey')}</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.languages}>
          <LanguageField
            label={t('home.audioLanguage')}
            selectedId={audioLanguage}
            open={openLanguage === 'audio'}
            options={GLOBAL_AUDIO_OPTIONS}
            onToggle={() => setOpenLanguage((current) => (current === 'audio' ? null : 'audio'))}
            onSelect={(id) => {
              const next = normalizeAudioLanguage(id);
              setAudioLanguage(next);
              setOpenLanguage(null);
              void saveSettings({ ...settings, audioLanguage: next, outputLanguage }).catch(() =>
                setError(t('home.languageSaveFailed')),
              );
            }}
          />
          <LanguageField
            label={t('home.outputLanguage')}
            selectedId={outputLanguage}
            open={openLanguage === 'output'}
            options={GLOBAL_OUTPUT_OPTIONS}
            onToggle={() => setOpenLanguage((current) => (current === 'output' ? null : 'output'))}
            onSelect={(id) => {
              const next = normalizeOutputLanguage(id);
              setOutputLanguage(next);
              setOpenLanguage(null);
              void saveSettings({ ...settings, audioLanguage, outputLanguage: next }).catch(() =>
                setError(t('home.languageSaveFailed')),
              );
            }}
          />
        </View>

        <Pressable
          style={({ pressed }) => [
            styles.primary,
            pressed && styles.primaryPressed,
            phase === 'working' && styles.disabled,
          ]}
          onPress={() => void pickFile()}
          disabled={phase === 'working'}
          accessibilityRole="button"
        >
          <Text style={styles.primaryText}>{t('home.pickAudio')}</Text>
        </Pressable>
        <Text style={styles.hint}>
          {t('home.pickHint')}
        </Text>

        {phase === 'working' ? (
          <View style={styles.statusCard}>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.statusTitle}>{progress || t('home.converting')}</Text>
            <Text style={styles.statusBody}>{t('home.pleaseWait')}</Text>
          </View>
        ) : null}

        {visibleError && phase !== 'working' && phase !== 'fallback' ? (
          <View style={styles.errorCard}>
            <Text style={styles.errorText}>{visibleError}</Text>
          </View>
        ) : null}

        {phase === 'done' && result ? (
          <View style={styles.resultCard}>
            <Text style={styles.resultLabel}>{t('home.result')}</Text>
            {activeFile ? <Text style={styles.resultSource}>{activeFile.name}</Text> : null}
            <Text style={styles.resultText} selectable>
              {result}
            </Text>
            {resultRaw ? <RawTextDisclosure raw={resultRaw} /> : null}
            <Pressable
              style={({ pressed }) => [styles.copy, pressed && styles.primaryPressed]}
              onPress={() => void copyResult()}
              accessibilityRole="button"
            >
              <Text style={styles.copyText}>{t('home.copy')}</Text>
            </Pressable>
            {copied ? <Text style={styles.copied}>{t('home.copied')}</Text> : null}
            <View style={styles.actions}>
              {quickActions().map((action) => (
                <Pressable
                  key={action.id}
                  style={[styles.action, actionBusy === action.id && styles.disabled]}
                  disabled={Boolean(actionBusy)}
                  onPress={() => void runQuickAction(action, settings.provider)}
                >
                  <Text style={styles.actionText}>{action.label}</Text>
                </Pressable>
              ))}
              <Pressable
                style={styles.action}
                disabled={Boolean(actionBusy)}
                onPress={() => onOpenInChat(result)}
              >
                <Text style={styles.actionText}>{t('home.openChat')}</Text>
              </Pressable>
            </View>
            {actionResult ? (
              <View style={styles.actionResult}>
                <Text style={styles.resultLabel}>{actionResult.title}</Text>
                <Text style={styles.actionBody} selectable>
                  {actionResult.text}
                </Text>
                <Pressable
                  onPress={() => void Clipboard.setStringAsync(actionResult.text)}
                  accessibilityRole="button"
                >
                  <Text style={styles.warningLink}>{t('home.copy')}</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      <ChoiceDialog
        visible={confirmVisible && candidate != null}
        message={
          (candidate?.length ?? 0) > 1
            ? t('home.confirmMany', { count: candidate?.length ?? 0 })
            : t('home.confirmOne')
        }
        detail={
          candidate && candidate.length > 1
            ? candidate.map((file) => file.name).join('\n')
            : candidate?.[0]
              ? describeAudio(candidate[0])
              : undefined
        }
        confirmLabel={t('common.yes')}
        cancelLabel={t('common.cancel')}
        onConfirm={onConfirmConvert}
        onCancel={onCancelConfirm}
      />
      <ChoiceDialog
        visible={phase === 'fallback'}
        message={t('thread.groqFallback')}
        detail={fallbackDetail}
        confirmLabel={t('common.yes')}
        cancelLabel={t('common.cancel')}
        onConfirm={onConfirmFallback}
        onCancel={onCancelFallback}
      />
      <ChoiceDialog
        visible={actionFallback != null}
        message={t('thread.groqFallback')}
        detail={actionFallback?.detail}
        confirmLabel={t('common.yes')}
        cancelLabel={t('common.cancel')}
        onCancel={() => {
          const detail = actionFallback?.detail;
          setActionFallback(null);
          if (detail) setError(detail);
        }}
        onConfirm={() => {
          const id = actionFallback?.id;
          setActionFallback(null);
          const action = quickActions().find((item) => item.id === id);
          if (action) void runQuickAction(action, 'openai');
        }}
      />
      <HistoryModal visible={historyOpen} transcripts={transcripts} onClose={() => setHistoryOpen(false)} />
    </SafeAreaView>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
  },
  header: {
    gap: spacing.sm,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  mark: {
    width: 48,
    height: 48,
    borderRadius: 16,
  },
  brandText: {
    flex: 1,
  },
  title: {
    color: colors.ink,
    fontSize: 28,
    lineHeight: 32,
    fontWeight: '700',
  },
  subtitle: {
    marginTop: 2,
    color: colors.muted,
    fontSize: 15,
  },
  settings: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
  },
  settingsText: {
    color: colors.accent,
    fontSize: 16,
    fontWeight: '700',
  },
  providerCard: {
    marginTop: spacing.lg,
    backgroundColor: colors.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
  },
  providerLabel: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  providerValue: {
    marginTop: 4,
    color: colors.ink,
    fontSize: 18,
    fontWeight: '700',
  },
  warning: {
    marginTop: spacing.md,
    backgroundColor: colors.warningBg,
    borderRadius: 16,
    padding: spacing.md,
  },
  warningText: {
    color: colors.warningInk,
    fontSize: 15,
    lineHeight: 21,
  },
  warningLink: {
    marginTop: spacing.sm,
    color: colors.warningInk,
    fontSize: 15,
    fontWeight: '700',
  },
  languages: { gap: spacing.sm, marginTop: spacing.lg },
  primary: {
    marginTop: spacing.sm,
    minHeight: 56,
    borderRadius: 16,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryPressed: {
    backgroundColor: colors.accentPressed,
  },
  disabled: {
    opacity: 0.65,
  },
  primaryText: {
    color: colors.white,
    fontSize: 17,
    fontWeight: '700',
  },
  hint: {
    marginTop: spacing.sm,
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
  },
  statusCard: {
    marginTop: spacing.lg,
    backgroundColor: colors.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.lg,
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  statusTitle: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '700',
  },
  statusBody: {
    color: colors.muted,
    fontSize: 15,
  },
  errorCard: {
    marginTop: spacing.lg,
    backgroundColor: colors.dangerBg,
    borderRadius: 16,
    padding: spacing.md,
  },
  errorText: {
    color: colors.danger,
    fontSize: 15,
    lineHeight: 22,
  },
  resultCard: {
    marginTop: spacing.lg,
    backgroundColor: colors.card,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.lg,
  },
  resultLabel: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  resultSource: {
    marginTop: spacing.xs,
    color: colors.muted,
    fontSize: 14,
  },
  resultText: {
    marginTop: spacing.md,
    color: colors.ink,
    fontSize: 15,
    lineHeight: 22,
  },
  copy: {
    marginTop: spacing.lg,
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '700',
  },
  copied: {
    marginTop: spacing.sm,
    color: colors.accent,
    fontSize: 14,
    fontWeight: '700',
  },
  actions: {
    marginTop: spacing.md,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  action: {
    width: '48%',
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  actionText: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  actionResult: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  actionBody: {
    color: colors.ink,
    fontSize: 16,
    lineHeight: 24,
  },
});
}

