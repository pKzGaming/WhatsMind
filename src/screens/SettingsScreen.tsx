import { useEffect, useState, useMemo } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as LocalAuthentication from 'expo-local-authentication';
import { SafeAreaView } from 'react-native-safe-area-context';

import { exportBackup, importBackup } from '../backupBundle';
import { StyleAnalysisDialog } from '../components/StyleAnalysisDialog';
import { UpdateDialog } from '../components/UpdateDialog';
import { useLibrary } from '../LibraryContext';
import { loadAppLock, saveAppLock, type ThemeMode } from '../preferences';
import { useSettings } from '../SettingsContext';
import { spacing, useColors, useTheme, type Palette } from '../theme';
import type { ProviderId } from '../types';
import { CHANGELOG, findNewerRelease, formatVersion, installedVersion, type ReleaseInfo } from '../updates';

const PROVIDERS: { id: ProviderId; label: string; hint?: string }[] = [
  { id: 'groq', label: 'Groq', hint: 'Standard' },
  { id: 'openai', label: 'OpenAI' },
];

const THEMES: { id: ThemeMode; label: string }[] = [
  { id: 'light', label: 'Hell' },
  { id: 'dark', label: 'Dunkel' },
  { id: 'system', label: 'System' },
];

export function SettingsScreen() {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { settings, saveSettings } = useSettings();
  const { mode, setMode } = useTheme();
  const { reload } = useLibrary();
  const [groqApiKey, setGroqApiKey] = useState(settings.groqApiKey);
  const [openaiApiKey, setOpenaiApiKey] = useState(settings.openaiApiKey);
  const [provider, setProvider] = useState<ProviderId>(settings.provider);
  const [writingStyle, setWritingStyle] = useState(settings.writingStyle);
  const [analyzingStyle, setAnalyzingStyle] = useState(false);
  const [showGroq, setShowGroq] = useState(false);
  const [showOpenai, setShowOpenai] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appLock, setAppLock] = useState(false);
  const [extraBusy, setExtraBusy] = useState(false);
  const [extraMessage, setExtraMessage] = useState<string | null>(null);
  const [release, setRelease] = useState<ReleaseInfo | null>(null);

  useEffect(() => {
    void loadAppLock().then(setAppLock);
  }, []);

  async function onSave() {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await saveSettings({ groqApiKey, openaiApiKey, provider, writingStyle });
      setSaved(true);
    } catch {
      setError('Die Einstellungen konnten nicht gespeichert werden.');
    } finally {
      setSaving(false);
    }
  }

  async function applyWritingStyle(description: string) {
    setWritingStyle(description);
    setSaved(false);
    setError(null);
    try {
      await saveSettings({ groqApiKey, openaiApiKey, provider, writingStyle: description });
      setSaved(true);
    } catch {
      setError('Der Schreibstil konnte nicht gespeichert werden.');
    }
  }

  async function toggleLock(next: boolean) {
    setExtraMessage(null);
    if (!next) {
      await saveAppLock(false);
      setAppLock(false);
      return;
    }
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'App-Sperre aktivieren',
        cancelLabel: 'Abbrechen',
        disableDeviceFallback: false,
      });
      if (!result.success) return;
      await saveAppLock(true);
      setAppLock(true);
    } catch {
      setExtraMessage('Fingerabdruck oder Geräte-PIN ist auf diesem Gerät nicht verfügbar.');
    }
  }

  async function runExport() {
    setExtraBusy(true);
    setExtraMessage(null);
    try {
      await exportBackup();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : '';
      if (!/cancel|dismiss|abgebrochen/i.test(message)) {
        setExtraMessage(message || 'Das Backup konnte nicht erstellt werden.');
      }
    } finally {
      setExtraBusy(false);
    }
  }

  async function runImport() {
    const picked = await DocumentPicker.getDocumentAsync({
      type: ['application/json', 'application/octet-stream'],
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const uri = picked.assets[0].uri;
    Alert.alert(
      'Backup importieren',
      'Die aktuellen Chats, Steckbriefe, Verläufe und Bilder auf diesem Gerät werden ersetzt.',
      [
        { text: 'Abbrechen', style: 'cancel' },
        {
          text: 'Importieren',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setExtraBusy(true);
              setExtraMessage(null);
              try {
                await importBackup(uri);
                await reload();
                setExtraMessage('Backup wurde importiert.');
              } catch (caught) {
                setExtraMessage(caught instanceof Error ? caught.message : 'Das Backup konnte nicht gelesen werden.');
              } finally {
                setExtraBusy(false);
              }
            })();
          },
        },
      ],
    );
  }

  async function checkUpdates() {
    setExtraBusy(true);
    setExtraMessage(null);
    try {
      const found = await findNewerRelease();
      if (!found) setExtraMessage('Du verwendest bereits die aktuelle Version.');
      else setRelease(found);
    } catch (caught) {
      setExtraMessage(caught instanceof Error ? caught.message : 'Die Update-Prüfung ist fehlgeschlagen.');
    } finally {
      setExtraBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.title}>Einstellungen</Text>
          <Text style={styles.lead}>
            Die API-Keys bleiben verschlüsselt auf diesem Gerät. Der gewählte Dienst gilt für Sprachmemos und den KI-Chat.
          </Text>

          <Text style={styles.section}>Aktiver Dienst</Text>
          <View style={styles.segment}>
            {PROVIDERS.map((item) => {
              const selected = provider === item.id;
              return (
                <Pressable
                  key={item.id}
                  style={[styles.segmentItem, selected && styles.segmentItemOn]}
                  onPress={() => {
                    setProvider(item.id);
                    setSaved(false);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.segmentLabel, selected && styles.segmentLabelOn]}>
                    {item.label}
                  </Text>
                  {item.hint ? (
                    <Text style={[styles.segmentHint, selected && styles.segmentLabelOn]}>
                      {item.hint}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>

          <Field
            label="Groq API-Key"
            value={groqApiKey}
            placeholder="gsk_..."
            hidden={!showGroq}
            onToggle={() => setShowGroq((value) => !value)}
            onChange={(value) => {
              setGroqApiKey(value);
              setSaved(false);
            }}
          />
          <Field
            label="OpenAI API-Key"
            value={openaiApiKey}
            placeholder="sk-..."
            hidden={!showOpenai}
            onToggle={() => setShowOpenai((value) => !value)}
            onChange={(value) => {
              setOpenaiApiKey(value);
              setSaved(false);
            }}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}
          {saved ? <Text style={styles.saved}>Gespeichert</Text> : null}

          <Pressable
            style={({ pressed }) => [styles.save, pressed && styles.savePressed, saving && styles.disabled]}
            onPress={() => void onSave()}
            disabled={saving}
            accessibilityRole="button"
          >
            {saving ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.saveText}>Speichern</Text>
            )}
          </Pressable>

          <Text style={styles.section}>Mein persönlicher Schreibstil</Text>
          <Text style={styles.lead}>
            Beschreibe Begrüßungen, Emojis, Satzlänge und ob du locker oder direkt schreibst. Im Chat gilt das, solange „Mein Stil“ auf AN steht.
          </Text>
          <TextInput
            value={writingStyle}
            onChangeText={(value) => {
              setWritingStyle(value);
              setSaved(false);
            }}
            placeholder="Zum Beispiel: kurz und locker, oft „hey“, wenige Punkte, Emojis sparsam, direkt ohne Floskeln."
            placeholderTextColor={colors.muted}
            style={styles.styleInput}
            multiline
            textAlignVertical="top"
            onBlur={() => {
              if (writingStyle.trim() === settings.writingStyle) return;
              void applyWritingStyle(writingStyle);
            }}
          />
          <Pressable style={styles.secondary} onPress={() => setAnalyzingStyle(true)} accessibilityRole="button">
            <Text style={styles.secondaryText}>Stil aus Screenshot/Text analysieren</Text>
          </Pressable>

          <Text style={styles.section}>Schutz</Text>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>App mit Fingerabdruck / Geräte-PIN schützen</Text>
            <Switch
              value={appLock}
              onValueChange={(value) => void toggleLock(value)}
              trackColor={{ false: colors.line, true: colors.accent }}
              thumbColor={colors.white}
            />
          </View>

          <Text style={styles.section}>Design</Text>
          <View style={styles.segment}>
            {THEMES.map((item) => {
              const selected = mode === item.id;
              return (
                <Pressable
                  key={item.id}
                  style={[styles.segmentItem, selected && styles.segmentItemOn]}
                  onPress={() => setMode(item.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.segmentLabel, selected && styles.segmentLabelOn]}>{item.label}</Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.section}>Daten-Sicherung</Text>
          <Pressable style={styles.secondary} onPress={() => void runExport()} disabled={extraBusy} accessibilityRole="button">
            <Text style={styles.secondaryText}>Gesamtes Backup exportieren</Text>
          </Pressable>
          <Pressable style={styles.secondary} onPress={() => void runImport()} disabled={extraBusy} accessibilityRole="button">
            <Text style={styles.secondaryText}>Backup importieren</Text>
          </Pressable>

          <Text style={styles.section}>App-Updates</Text>
          <View style={styles.versionCard}>
            <Text style={styles.versionText}>
              Installierte Version: <Text style={styles.versionValue}>{formatVersion(installedVersion())}</Text>
            </Text>
          </View>
          <Pressable style={styles.secondary} onPress={() => void checkUpdates()} disabled={extraBusy} accessibilityRole="button">
            <Text style={styles.secondaryText}>Nach Updates suchen</Text>
          </Pressable>
          <PatchNotes />
          {extraBusy ? <ActivityIndicator color={colors.accent} style={styles.extraSpinner} /> : null}
          {extraMessage ? <Text style={styles.notice}>{extraMessage}</Text> : null}
          <UpdateDialog release={release} onClose={() => setRelease(null)} />
          <StyleAnalysisDialog
            visible={analyzingStyle}
            onClose={() => setAnalyzingStyle(false)}
            onApply={(description) => void applyWritingStyle(description)}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({
  label,
  value,
  placeholder,
  hidden,
  onChange,
  onToggle,
}: {
  label: string;
  value: string;
  placeholder: string;
  hidden: boolean;
  onChange: (value: string) => void;
  onToggle: () => void;
}) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={styles.field}>
      <Text style={styles.section}>{label}</Text>
      <View style={styles.fieldRow}>
        <TextInput
          value={value}
          onChangeText={onChange}
          secureTextEntry={hidden}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          style={styles.input}
        />
        <Pressable onPress={onToggle} accessibilityRole="button" style={styles.reveal}>
          <Text style={styles.revealText}>{hidden ? 'Anzeigen' : 'Verbergen'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
  },
  back: {
    alignSelf: 'flex-start',
    paddingVertical: spacing.md,
  },
  backText: {
    color: colors.accent,
    fontSize: 16,
    fontWeight: '700',
  },
  title: {
    color: colors.ink,
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '700',
  },
  lead: {
    marginTop: spacing.sm,
    color: colors.muted,
    fontSize: 16,
    lineHeight: 23,
  },
  section: {
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 4,
    gap: 4,
  },
  segmentItem: {
    flex: 1,
    minHeight: 58,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentItemOn: {
    backgroundColor: colors.accent,
  },
  segmentLabel: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  segmentHint: {
    marginTop: 2,
    color: colors.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  segmentLabelOn: {
    color: colors.white,
  },
  field: {
    marginTop: spacing.xs,
  },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    paddingLeft: spacing.md,
  },
  input: {
    flex: 1,
    color: colors.ink,
    fontSize: 16,
    minHeight: 52,
    paddingVertical: 12,
  },
  reveal: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  revealText: {
    color: colors.accent,
    fontSize: 14,
    fontWeight: '700',
  },
  error: {
    marginTop: spacing.md,
    color: colors.danger,
    fontSize: 15,
    lineHeight: 21,
  },
  saved: {
    marginTop: spacing.md,
    color: colors.accent,
    fontSize: 15,
    fontWeight: '700',
  },
  save: {
    marginTop: spacing.lg,
    minHeight: 54,
    borderRadius: 16,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savePressed: {
    backgroundColor: colors.accentPressed,
  },
  disabled: {
    opacity: 0.7,
  },
  saveText: {
    color: colors.white,
    fontSize: 17,
    fontWeight: '700',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
  },
  switchLabel: { flex: 1, color: colors.ink, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  secondary: {
    minHeight: 50,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  secondaryText: { color: colors.ink, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  styleInput: {
    minHeight: 140,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    color: colors.ink,
    fontSize: 16,
    lineHeight: 23,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  extraSpinner: { marginTop: spacing.md },
  notice: { marginTop: spacing.md, color: colors.ink, fontSize: 15, lineHeight: 21 },
  versionCard: {
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    marginBottom: spacing.sm,
  },
  versionText: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  versionValue: { color: colors.accent, fontWeight: '700' },
  notesCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    marginBottom: spacing.sm,
    overflow: 'hidden',
  },
  notesHeader: {
    minHeight: 50,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  notesTitle: { flex: 1, color: colors.ink, fontSize: 16, fontWeight: '700' },
  notesChevron: { color: colors.muted, fontSize: 18, fontWeight: '700' },
  notesBody: { paddingHorizontal: spacing.md, paddingBottom: spacing.md, gap: spacing.sm },
  changelogVersion: { color: colors.accent, fontSize: 14, fontWeight: '700' },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  bullet: { color: colors.accent, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  bulletText: { flex: 1, color: colors.ink, fontSize: 15, lineHeight: 22 },
});
}

function PatchNotes() {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const current = installedVersion().replace(/^v/i, '');

  return (
    <View style={styles.notesCard}>
      <Pressable
        style={styles.notesHeader}
        onPress={() => setOpen((value) => !value)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Text style={styles.notesTitle}>Patch Notes / Was ist neu</Text>
        <Text style={styles.notesChevron}>{open ? '▴' : '▾'}</Text>
      </Pressable>
      {open ? (
        <View style={styles.notesBody}>
          {CHANGELOG.map((entry) => (
            <View key={entry.version}>
              <Text style={styles.changelogVersion}>
                {formatVersion(entry.version)}
                {entry.version === current ? ' · aktuell' : ''}
              </Text>
              {entry.notes.map((note) => (
                <View key={note} style={styles.bulletRow}>
                  <Text style={styles.bullet}>•</Text>
                  <Text style={styles.bulletText}>{note}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

