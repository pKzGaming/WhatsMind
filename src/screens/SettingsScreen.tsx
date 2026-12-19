import { useEffect, useState, useMemo } from 'react';
import {
  ActivityIndicator,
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
import { ageFromBirthDate, normalizeBirthDate, parseDayMonthYear } from '../dates';
import { loadSettings } from '../settingsStore';
import { ChoiceDialog } from '../components/ChoiceDialog';
import { StyleAnalysisDialog } from '../components/StyleAnalysisDialog';
import { UpdateDialog } from '../components/UpdateDialog';
import { useI18n, type MessageKey } from '../i18n';
import { useLibrary } from '../LibraryContext';
import { loadAppLock, loadLastBackupDate, saveAppLock, saveLastBackupDate, type ThemeMode } from '../preferences';
import { useSettings } from '../SettingsContext';
import { spacing, useColors, useTheme, type Palette } from '../theme';
import type { ProviderId } from '../types';
import { CHANGELOG, findNewerRelease, formatVersion, installedVersion, type ReleaseInfo } from '../updates';

const PROVIDERS: { id: ProviderId; label: MessageKey; hint?: MessageKey }[] = [
  { id: 'gemini', label: 'settings.gemini', hint: 'settings.recommended' },
  { id: 'groq', label: 'settings.groq' },
  { id: 'openai', label: 'settings.openai' },
];

const THEMES: { id: ThemeMode; label: MessageKey }[] = [
  { id: 'light', label: 'settings.themeLight' },
  { id: 'dark', label: 'settings.themeDark' },
  { id: 'system', label: 'settings.themeSystem' },
];

const APP_LANGUAGES: { id: 'system' | 'de' | 'en'; label: MessageKey }[] = [
  { id: 'system', label: 'settings.languageSystem' },
  { id: 'de', label: 'settings.languageGerman' },
  { id: 'en', label: 'settings.languageEnglish' },
];

export function SettingsScreen() {
  const { t, preference, setPreference } = useI18n();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { settings, saveSettings } = useSettings();
  const { mode, setMode } = useTheme();
  const { reload } = useLibrary();
  const [groqApiKey, setGroqApiKey] = useState(settings.groqApiKey);
  const [openaiApiKey, setOpenaiApiKey] = useState(settings.openaiApiKey);
  const [geminiApiKey, setGeminiApiKey] = useState(settings.geminiApiKey);
  const [provider, setProvider] = useState<ProviderId>(settings.provider);
  const [writingStyle, setWritingStyle] = useState(settings.writingStyle);
  const [profileName, setProfileName] = useState(settings.profileName);
  const [whatsappName, setWhatsappName] = useState(settings.whatsappName);
  const [profileBirthDate, setProfileBirthDate] = useState(settings.profileBirthDate);
  const [analyzingStyle, setAnalyzingStyle] = useState(false);
  const [showGroq, setShowGroq] = useState(false);
  const [showOpenai, setShowOpenai] = useState(false);
  const [showGemini, setShowGemini] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appLock, setAppLock] = useState(false);
  const [extraBusy, setExtraBusy] = useState(false);
  const [extraMessage, setExtraMessage] = useState<string | null>(null);
  const [release, setRelease] = useState<ReleaseInfo | null>(null);
  const [importUri, setImportUri] = useState<string | null>(null);
  const [lastBackup, setLastBackup] = useState('');

  useEffect(() => {
    void loadAppLock().then(setAppLock);
    void loadLastBackupDate().then(setLastBackup);
  }, []);

  async function onSave() {
    setSaving(true);
    setSaved(false);
    setError(null);
    if (profileBirthDate.trim() && !parseDayMonthYear(profileBirthDate)) {
      setError(t('settings.birthInvalid'));
      setSaving(false);
      return;
    }
    try {
      await saveSettings({
        groqApiKey,
        openaiApiKey,
        geminiApiKey,
        provider,
        writingStyle,
        profileName,
        whatsappName,
        profileBirthDate,
        audioLanguage: settings.audioLanguage,
        outputLanguage: settings.outputLanguage,
      });
      setSaved(true);
    } catch {
      setError(t('settings.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function applyWritingStyle(description: string) {
    setWritingStyle(description);
    setSaved(false);
    setError(null);
    try {
      await saveSettings({
        groqApiKey,
        openaiApiKey,
        geminiApiKey,
        provider,
        writingStyle: description,
        profileName,
        whatsappName,
        profileBirthDate:
          profileBirthDate.trim() && !parseDayMonthYear(profileBirthDate)
            ? settings.profileBirthDate
            : profileBirthDate,
        audioLanguage: settings.audioLanguage,
        outputLanguage: settings.outputLanguage,
      });
      setSaved(true);
    } catch {
      setError(t('settings.styleSaveFailed'));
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
        promptMessage: t('settings.lockPrompt'),
        cancelLabel: t('common.cancel'),
        disableDeviceFallback: false,
      });
      if (!result.success) return;
      await saveAppLock(true);
      setAppLock(true);
    } catch {
      setExtraMessage(t('settings.lockUnavailable'));
    }
  }

  async function runExport() {
    setExtraBusy(true);
    setExtraMessage(null);
    try {
      setLastBackup(await saveLastBackupDate());
      await exportBackup();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : '';
      if (!/cancel|dismiss|abgebrochen/i.test(message)) {
        setExtraMessage(message || t('settings.exportFailed'));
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
    setImportUri(picked.assets[0].uri);
  }

  async function confirmImport() {
    const uri = importUri;
    setImportUri(null);
    if (!uri) return;
    setExtraBusy(true);
    setExtraMessage(null);
    try {
      await importBackup(uri);
      const loaded = await loadSettings();
      await saveSettings(loaded);
      setProfileName(loaded.profileName);
      setWhatsappName(loaded.whatsappName);
      setProfileBirthDate(loaded.profileBirthDate);
      setGroqApiKey(loaded.groqApiKey);
      setOpenaiApiKey(loaded.openaiApiKey);
      setGeminiApiKey(loaded.geminiApiKey);
      setProvider(loaded.provider);
      await reload();
      setExtraMessage(t('settings.imported'));
    } catch (caught) {
      setExtraMessage(caught instanceof Error ? caught.message : t('settings.importFailed'));
    } finally {
      setExtraBusy(false);
    }
  }

  async function checkUpdates() {
    setExtraBusy(true);
    setExtraMessage(null);
    try {
      const found = await findNewerRelease();
      if (!found) setExtraMessage(t('settings.upToDate'));
      else setRelease(found);
    } catch (caught) {
      setExtraMessage(caught instanceof Error ? caught.message : t('settings.updateFailed'));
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
          <Text style={styles.title}>{t('settings.title')}</Text>
          <Text style={styles.lead}>{t('settings.lead')}</Text>

          <Text style={styles.section}>{t('settings.provider')}</Text>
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
                  <Text style={[styles.segmentLabel, styles.providerLabel, selected && styles.segmentLabelOn]}>
                    {t(item.label)}
                  </Text>
                  {item.hint ? (
                    <Text style={[styles.segmentHint, selected && styles.segmentLabelOn]}>
                      {t(item.hint)}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>

          <Field
            label={t('settings.geminiKey')}
            value={geminiApiKey}
            placeholder="AIza..."
            hidden={!showGemini}
            onToggle={() => setShowGemini((value) => !value)}
            onChange={(value) => {
              setGeminiApiKey(value);
              setSaved(false);
            }}
          />
          <Text style={styles.geminiHint}>{t('settings.geminiHint')}</Text>
          <Field
            label={t('settings.groqKey')}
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
            label={t('settings.openaiKey')}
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
          {saved ? <Text style={styles.saved}>{t('settings.saved')}</Text> : null}

          <Pressable
            style={({ pressed }) => [styles.save, pressed && styles.savePressed, saving && styles.disabled]}
            onPress={() => void onSave()}
            disabled={saving}
            accessibilityRole="button"
          >
            {saving ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.saveText}>{t('common.save')}</Text>
            )}
          </Pressable>

          <Text style={styles.section}>{t('settings.style')}</Text>
          <Text style={styles.fieldLabel}>{t('settings.profileName')}</Text>
          <TextInput
            value={profileName}
            onChangeText={(value) => {
              setProfileName(value);
              setSaved(false);
            }}
            placeholder={t('settings.profileName')}
            placeholderTextColor={colors.muted}
            style={styles.profileInput}
            autoCorrect={false}
            onBlur={() => {
              if (profileName.trim() === settings.profileName && whatsappName.trim() === settings.whatsappName) return;
              void saveSettings({
                ...settings,
                groqApiKey,
                openaiApiKey,
                geminiApiKey,
                provider,
                writingStyle,
                profileName,
                whatsappName,
                profileBirthDate:
                  profileBirthDate.trim() && !parseDayMonthYear(profileBirthDate)
                    ? settings.profileBirthDate
                    : profileBirthDate,
              }).catch(() => setError(t('settings.saveFailed')));
            }}
          />
          <Text style={styles.fieldLabel}>{t('settings.whatsappName')}</Text>
          <TextInput
            value={whatsappName}
            onChangeText={(value) => {
              setWhatsappName(value);
              setSaved(false);
            }}
            placeholder="pKz."
            placeholderTextColor={colors.muted}
            style={styles.profileInput}
            autoCorrect={false}
            onBlur={() => {
              if (profileName.trim() === settings.profileName && whatsappName.trim() === settings.whatsappName) return;
              void saveSettings({
                ...settings,
                groqApiKey,
                openaiApiKey,
                geminiApiKey,
                provider,
                writingStyle,
                profileName,
                whatsappName,
                profileBirthDate:
                  profileBirthDate.trim() && !parseDayMonthYear(profileBirthDate)
                    ? settings.profileBirthDate
                    : profileBirthDate,
              }).catch(() => setError(t('settings.saveFailed')));
            }}
          />
          <Text style={styles.fieldLabel}>{t('settings.birthDate')}</Text>
          <View style={styles.birthRow}>
            <TextInput
              value={profileBirthDate}
              onChangeText={(value) => {
                setProfileBirthDate(value);
                setSaved(false);
              }}
              placeholder="TT.MM.JJJJ"
              placeholderTextColor={colors.muted}
              style={[styles.profileInput, styles.birthInput]}
              keyboardType="numbers-and-punctuation"
              onBlur={() => {
                if (profileBirthDate.trim() && !parseDayMonthYear(profileBirthDate)) {
                  setError(t('settings.birthInvalid'));
                  return;
                }
                const nextBirth = normalizeBirthDate(profileBirthDate);
                if (nextBirth === settings.profileBirthDate) return;
                void saveSettings({
                  ...settings,
                  groqApiKey,
                  openaiApiKey,
                  geminiApiKey,
                  provider,
                  writingStyle,
                  profileName,
                  whatsappName,
                  profileBirthDate: nextBirth,
                })
                  .then(() => setProfileBirthDate(nextBirth))
                  .catch(() => setError(t('settings.saveFailed')));
              }}
            />
            {ageFromBirthDate(profileBirthDate) != null ? (
              <Text style={styles.ageText}>
                {ageFromBirthDate(profileBirthDate) === 1
                  ? t('form.ageYear')
                  : t('form.ageYears', { age: ageFromBirthDate(profileBirthDate) ?? 0 })}
              </Text>
            ) : null}
          </View>
          <Text style={styles.lead}>{t('settings.whatsappHint')}</Text>
          <Text style={styles.lead}>{t('settings.styleLead')}</Text>
          <TextInput
            value={writingStyle}
            onChangeText={(value) => {
              setWritingStyle(value);
              setSaved(false);
            }}
            placeholder={t('settings.stylePlaceholder')}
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
            <Text style={styles.secondaryText}>{t('settings.analyze')}</Text>
          </Pressable>

          <Text style={styles.section}>{t('settings.protection')}</Text>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>{t('settings.lock')}</Text>
            <Switch
              value={appLock}
              onValueChange={(value) => void toggleLock(value)}
              trackColor={{ false: colors.line, true: colors.accent }}
              thumbColor={colors.white}
            />
          </View>

          <Text style={styles.section}>{t('settings.design')}</Text>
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
                  <Text style={[styles.segmentLabel, selected && styles.segmentLabelOn]}>{t(item.label)}</Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.section}>{t('settings.language')}</Text>
          <View style={styles.segment}>
            {APP_LANGUAGES.map((item) => {
              const selected = preference === item.id;
              return (
                <Pressable
                  key={item.id}
                  style={[styles.segmentItem, selected && styles.segmentItemOn]}
                  onPress={() => setPreference(item.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.segmentLabel, selected && styles.segmentLabelOn]}>{t(item.label)}</Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.section}>{t('settings.data')}</Text>
          <Text style={styles.lastBackup}>
            {lastBackup ? t('settings.lastBackup', { date: lastBackup }) : t('settings.noBackup')}
          </Text>
          <Pressable style={styles.secondary} onPress={() => void runExport()} disabled={extraBusy} accessibilityRole="button">
            <Text style={styles.secondaryText}>{t('settings.export')}</Text>
          </Pressable>
          <Pressable style={styles.secondary} onPress={() => void runImport()} disabled={extraBusy} accessibilityRole="button">
            <Text style={styles.secondaryText}>{t('settings.import')}</Text>
          </Pressable>

          <Text style={styles.section}>{t('settings.updates')}</Text>
          <View style={styles.versionCard}>
            <Text style={styles.versionText}>
              {t('settings.installed')} <Text style={styles.versionValue}>{formatVersion(installedVersion())}</Text>
            </Text>
          </View>
          <Pressable style={styles.secondary} onPress={() => void checkUpdates()} disabled={extraBusy} accessibilityRole="button">
            <Text style={styles.secondaryText}>{t('settings.check')}</Text>
          </Pressable>
          <PatchNotes />
          {extraBusy ? <ActivityIndicator color={colors.accent} style={styles.extraSpinner} /> : null}
          {extraMessage ? <Text style={styles.notice}>{extraMessage}</Text> : null}
          <ChoiceDialog
            visible={importUri != null}
            destructive
            message={t('settings.importTitle')}
            detail={t('settings.importDetail')}
            confirmLabel={t('settings.importAction')}
            cancelLabel={t('common.cancel')}
            onCancel={() => setImportUri(null)}
            onConfirm={() => void confirmImport()}
          />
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
  const { t } = useI18n();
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
          <Text style={styles.revealText}>{hidden ? t('settings.show') : t('settings.hide')}</Text>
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
  lastBackup: {
    marginBottom: spacing.sm,
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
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
  providerLabel: {
    fontSize: 13,
    textAlign: 'center',
  },
  geminiHint: {
    marginTop: spacing.xs,
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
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
  fieldLabel: {
    marginTop: spacing.md,
    marginBottom: spacing.xs,
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  birthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  birthInput: {
    flex: 1,
  },
  ageText: {
    color: colors.accent,
    fontWeight: '700',
    fontSize: 15,
    minWidth: 72,
  },
  profileInput: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    color: colors.ink,
    fontSize: 16,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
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
  const { t } = useI18n();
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
        <Text style={styles.notesTitle}>{t('settings.patchNotes')}</Text>
        <Text style={styles.notesChevron}>{open ? '▴' : '▾'}</Text>
      </Pressable>
      {open ? (
        <View style={styles.notesBody}>
          {CHANGELOG.map((entry) => (
            <View key={entry.version}>
              <Text style={styles.changelogVersion}>
                {formatVersion(entry.version)}
                {entry.version === current ? ` · ${t('settings.current')}` : ''}
              </Text>
              {entry.notes.map((note) => (
                <View key={note} style={styles.bulletRow}>
                  <Text style={styles.bullet}>•</Text>
                  <Text style={styles.bulletText}>{t(note as MessageKey)}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

