import { useEffect, useRef, useState, useMemo } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { SafeAreaView } from 'react-native-safe-area-context';

import { describeAudio, toUploadPart } from '../audio';
import { completeChat } from '../chatApi';
import { ChoiceDialog } from '../components/ChoiceDialog';
import { HistoryModal } from '../components/HistoryModal';
import { useLibrary } from '../LibraryContext';
import { ProviderRequestError } from '../providerError';
import { useSettings } from '../SettingsContext';
import { spacing, useColors, type Palette } from '../theme';
import { transcribeAudio } from '../transcribe';
import type { IncomingAudio, LocalAudio, ProviderId } from '../types';

type Phase = 'idle' | 'working' | 'fallback' | 'done';

type Props = {
  incoming: IncomingAudio | null;
  shareNotice: string | null;
  onOpenSettings: () => void;
  onDismissShareNotice: () => void;
  onOpenInChat: (text: string) => void;
};

const QUICK_ACTIONS = [
  {
    id: 'summary',
    label: 'Kurz zusammenfassen',
    instruction:
      'Fasse den folgenden Text auf Deutsch in 3 bis 5 kurzen Stichpunkten zusammen. Gib nur die Stichpunkte aus.',
  },
  {
    id: 'todos',
    label: 'To-Dos extrahieren',
    instruction:
      'Liste aus dem folgenden Text auf Deutsch nur Aufgaben und Termine als Stichpunkte auf. Wenn keine enthalten sind, antworte genau: Keine Aufgaben oder Termine erkannt.',
  },
  {
    id: 'reply',
    label: 'Antwort formulieren',
    instruction:
      'Formuliere eine passende, natürliche WhatsApp-Antwort auf Deutsch. Gib nur den Antworttext aus, ohne Anführungszeichen und ohne Erklärung.',
  },
] as const;

const PICKER_TYPES = [
  'audio/ogg',
  'audio/opus',
  'audio/mpeg',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'application/ogg',
  'audio/*',
];

export function HomeScreen({
  incoming,
  shareNotice,
  onOpenSettings,
  onDismissShareNotice,
  onOpenInChat,
}: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { settings, loadError } = useSettings();
  const { transcripts, addTranscript } = useLibrary();
  const [candidate, setCandidate] = useState<LocalAudio[] | null>(null);
  const [batch, setBatch] = useState<{ files: LocalAudio[]; index: number; parts: string[] } | null>(null);
  const [progress, setProgress] = useState('');
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [activeFile, setActiveFile] = useState<LocalAudio | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [result, setResult] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fallbackDetail, setFallbackDetail] = useState('');
  const [copied, setCopied] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionResult, setActionResult] = useState<{ title: string; text: string } | null>(null);
  const [actionFallback, setActionFallback] = useState<{
    id: (typeof QUICK_ACTIONS)[number]['id'];
    detail: string;
  } | null>(null);
  const phaseRef = useRef<Phase>('idle');
  phaseRef.current = phase;

  useEffect(() => {
    if (!incoming) return;
    if (phaseRef.current === 'working') {
      setError('Eine Umwandlung läuft bereits. Teile die Datei danach erneut.');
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

  const activeKey = settings.provider === 'groq' ? settings.groqApiKey : settings.openaiApiKey;
  const providerLabel = settings.provider === 'groq' ? 'Groq' : 'OpenAI';

  async function pickFile() {
    if (phaseRef.current === 'working') return;
    onDismissShareNotice();
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: PICKER_TYPES,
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
      setError('Die Datei konnte nicht ausgewählt werden.');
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

  function keepPartial(parts: string[], message: string) {
    setProgress('');
    if (parts.length) {
      setResult(parts.join('\n\n'));
      setActionResult(null);
      setPhase('done');
      setError(`${message} Die bereits umgewandelten Teile bleiben sichtbar.`);
      return;
    }
    setError(message);
    setPhase('idle');
  }

  async function convertFiles(
    files: LocalAudio[],
    provider: ProviderId,
    resume?: { files: LocalAudio[]; index: number; parts: string[] },
  ) {
    const apiKey = provider === 'groq' ? settings.groqApiKey.trim() : settings.openaiApiKey.trim();
    if (!apiKey) {
      setError(
        provider === 'groq'
          ? 'Bitte hinterlege zuerst einen Groq API-Key in den Einstellungen.'
          : 'Bitte hinterlege zuerst einen OpenAI API-Key in den Einstellungen.',
      );
      setPhase('idle');
      return;
    }

    const job = resume ?? { files, index: 0, parts: [] as string[] };
    setBatch(job);
    setActiveFile({
      uri: files[0].uri,
      name: files.length > 1 ? `${files.length} Sprachmemos` : files[0].name,
      mimeType: files[0].mimeType,
      size: files.length === 1 ? files[0].size : null,
    });
    if (!resume) setResult('');
    setCopied(false);
    setError(null);
    setPhase('working');

    for (let index = job.index; index < files.length; index += 1) {
      const file = files[index];
      setProgress(files.length > 1 ? `Teil ${index + 1} von ${files.length} wird umgewandelt.` : '');
      let upload;
      try {
        upload = toUploadPart(file);
      } catch (caught) {
        keepPartial(job.parts, caught instanceof Error ? caught.message : 'Die Datei kann nicht verwendet werden.');
        return;
      }

      try {
        const text = await transcribeAudio(upload, provider, apiKey);
        job.parts.push(files.length > 1 ? `Teil ${index + 1}:\n${text}` : text);
        job.index = index + 1;
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : 'Die Umwandlung ist fehlgeschlagen.';
        if (provider === 'groq' && caught instanceof ProviderRequestError && settings.openaiApiKey.trim()) {
          setBatch({ files, index, parts: [...job.parts] });
          setFallbackDetail(message);
          setProgress('');
          setPhase('fallback');
          return;
        }
        keepPartial(job.parts, message);
        return;
      }
    }

    const text = job.parts.join('\n\n');
    setResult(text);
    setProgress('');
    setActionResult(null);
    setPhase('done');
    setBatch(null);
    try {
      await addTranscript(files.length > 1 ? `${files.length} Sprachmemos` : files[0].name, text);
    } catch {
      setError('Der Text ist da. Der Verlauf konnte nicht gespeichert werden.');
    }
  }

  function onCancelFallback() {
    const parts = batch?.parts ?? [];
    setBatch(null);
    keepPartial(parts, fallbackDetail || 'Groq hat einen Fehler zurückgegeben.');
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

  async function runQuickAction(
    action: (typeof QUICK_ACTIONS)[number],
    provider: ProviderId,
  ) {
    const apiKey = provider === 'groq' ? settings.groqApiKey.trim() : settings.openaiApiKey.trim();
    if (!apiKey) {
      setError(
        provider === 'groq'
          ? 'Bitte hinterlege zuerst einen Groq API-Key in den Einstellungen.'
          : 'Bitte hinterlege zuerst einen OpenAI API-Key in den Einstellungen.',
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
      setError(caught instanceof Error ? caught.message : 'Die Aktion ist fehlgeschlagen.');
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
            <View style={styles.mark}>
              <Text style={styles.markText}>W</Text>
            </View>
            <View style={styles.brandText}>
              <Text style={styles.title}>WhatsMind</Text>
              <Text style={styles.subtitle}>Sprachmemos in deutschen Text</Text>
            </View>
          </View>
          <Pressable onPress={() => setHistoryOpen(true)} accessibilityRole="button" style={styles.settings}>
            <Text style={styles.settingsText}>Verlauf</Text>
          </Pressable>
        </View>

        <View style={styles.providerCard}>
          <Text style={styles.providerLabel}>Aktiver Dienst</Text>
          <Text style={styles.providerValue}>
            {providerLabel}
            {settings.provider === 'groq' ? ' · Standard' : ''}
          </Text>
        </View>

        {!activeKey ? (
          <View style={styles.warning}>
            <Text style={styles.warningText}>
              Für {providerLabel} ist noch kein API-Key hinterlegt.
            </Text>
            <Pressable onPress={onOpenSettings} accessibilityRole="button">
              <Text style={styles.warningLink}>Schlüssel hinterlegen</Text>
            </Pressable>
          </View>
        ) : null}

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
          <Text style={styles.primaryText}>Audiodatei auswählen</Text>
        </Pressable>
        <Text style={styles.hint}>
          Wähle eine .opus-, .ogg-, .mp3- oder .m4a-Datei. Du kannst eine oder mehrere WhatsApp-Sprachnachrichten auch direkt an WhatsMind teilen.
        </Text>

        {phase === 'working' ? (
          <View style={styles.statusCard}>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.statusTitle}>{progress || 'Die Sprachmemo wird umgewandelt.'}</Text>
            <Text style={styles.statusBody}>Das kann einen Moment dauern.</Text>
          </View>
        ) : null}

        {visibleError && phase !== 'working' && phase !== 'fallback' ? (
          <View style={styles.errorCard}>
            <Text style={styles.errorText}>{visibleError}</Text>
          </View>
        ) : null}

        {phase === 'done' && result ? (
          <View style={styles.resultCard}>
            <Text style={styles.resultLabel}>Umgewandelter Text</Text>
            {activeFile ? <Text style={styles.resultSource}>{activeFile.name}</Text> : null}
            <Text style={styles.resultText} selectable>
              {result}
            </Text>
            <Pressable
              style={({ pressed }) => [styles.copy, pressed && styles.primaryPressed]}
              onPress={() => void copyResult()}
              accessibilityRole="button"
            >
              <Text style={styles.copyText}>Text kopieren</Text>
            </Pressable>
            {copied ? <Text style={styles.copied}>In die Zwischenablage kopiert.</Text> : null}
            <View style={styles.actions}>
              {QUICK_ACTIONS.map((action) => (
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
                <Text style={styles.actionText}>Im Chat öffnen</Text>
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
                  <Text style={styles.warningLink}>Text kopieren</Text>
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
            ? `Möchtest du diese ${candidate?.length} Sprachmemos in Text umwandeln?`
            : 'Möchtest du diese Sprachmemo in Text umwandeln?'
        }
        detail={
          candidate && candidate.length > 1
            ? candidate.map((file) => file.name).join('\n')
            : candidate?.[0]
              ? describeAudio(candidate[0])
              : undefined
        }
        confirmLabel="Ja"
        cancelLabel="Abbrechen"
        onConfirm={onConfirmConvert}
        onCancel={onCancelConfirm}
      />
      <ChoiceDialog
        visible={phase === 'fallback'}
        message="Groq hat einen Fehler zurückgegeben. Möchtest du es stattdessen über OpenAI versuchen?"
        detail={fallbackDetail}
        confirmLabel="Ja"
        cancelLabel="Abbrechen"
        onConfirm={onConfirmFallback}
        onCancel={onCancelFallback}
      />
      <ChoiceDialog
        visible={actionFallback != null}
        message="Groq hat einen Fehler zurückgegeben. Möchtest du es stattdessen über OpenAI versuchen?"
        detail={actionFallback?.detail}
        confirmLabel="Ja"
        cancelLabel="Abbrechen"
        onCancel={() => {
          const detail = actionFallback?.detail;
          setActionFallback(null);
          if (detail) setError(detail);
        }}
        onConfirm={() => {
          const id = actionFallback?.id;
          setActionFallback(null);
          const action = QUICK_ACTIONS.find((item) => item.id === id);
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
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markText: {
    color: colors.white,
    fontSize: 22,
    fontWeight: '700',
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
  primary: {
    marginTop: spacing.lg,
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
    fontSize: 20,
    lineHeight: 30,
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

