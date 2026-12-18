import { useMemo, useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';

import { useI18n } from '../i18n';
import { spacing, useColors, type Palette } from '../theme';
import { formatVersion, installedVersion, type ReleaseInfo } from '../updates';

export function UpdateDialog({
  release,
  onClose,
}: {
  release: ReleaseInfo | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [progress, setProgress] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  if (!release) return null;

  const busy = progress != null;
  const percent = Math.max(0, Math.min(100, Math.round((progress ?? 0) * 100)));

  async function install() {
    const apkUrl = release?.apkUrl;
    if (!apkUrl) {
      if (release?.pageUrl) void Linking.openURL(release.pageUrl);
      return;
    }
    const cache = FileSystem.cacheDirectory;
    if (!cache) {
      setNotice(t('update.installFailed'));
      return;
    }
    const destination = `${cache}whatsmind-update.apk`;
    setNotice(null);
    setProgress(0);
    try {
      await FileSystem.deleteAsync(destination, { idempotent: true }).catch(() => undefined);
      const download = FileSystem.createDownloadResumable(apkUrl, destination, {}, (data) => {
        const total = data.totalBytesExpectedToWrite;
        if (total > 0) setProgress(data.totalBytesWritten / total);
      });
      const result = await download.downloadAsync();
      if (!result?.uri) throw new Error(t('update.installFailed'));
      setProgress(1);
      const contentUri = await FileSystem.getContentUriAsync(result.uri);
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
        data: contentUri,
        flags: 1,
        type: 'application/vnd.android.package-archive',
      });
    } catch {
      setNotice(t('update.installFailed'));
    } finally {
      setProgress(null);
    }
  }

  function openInBrowser() {
    const url = release?.apkUrl ?? release?.pageUrl;
    if (url) void Linking.openURL(url);
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={busy ? undefined : onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>{t('update.title')}</Text>
          <Text style={styles.version}>{t('update.installed', { version: formatVersion(installedVersion()) })}</Text>
          <Text style={[styles.version, styles.versionNew]}>{t('update.available', { version: formatVersion(release.version) })}</Text>
          <Text style={styles.notesLabel}>{t('update.notes')}</Text>
          <ScrollView style={styles.notes}>
            <Text style={styles.body}>{release.notes || t('update.noNotes')}</Text>
          </ScrollView>
          {busy ? (
            <View style={styles.progressBlock}>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${percent}%` }]} />
              </View>
              <Text style={styles.percent}>{t('update.percent', { percent })}</Text>
            </View>
          ) : null}
          {notice ? <Text style={styles.notice}>{notice}</Text> : null}
          <Pressable
            style={[styles.confirm, busy && styles.disabled]}
            disabled={busy}
            onPress={() => void install()}
            accessibilityRole="button"
          >
            <Text style={styles.confirmText}>{t('update.download')}</Text>
          </Pressable>
          {notice ? (
            <Pressable style={styles.cancel} onPress={openInBrowser} accessibilityRole="button">
              <Text style={styles.browserText}>{t('update.browser')}</Text>
            </Pressable>
          ) : null}
          <Pressable style={styles.cancel} onPress={onClose} disabled={busy} accessibilityRole="button">
            <Text style={styles.cancelText}>{t('update.later')}</Text>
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
      backgroundColor: 'rgba(20, 16, 12, 0.45)',
      justifyContent: 'center',
      padding: spacing.lg,
    },
    card: {
      backgroundColor: colors.card,
      borderRadius: 22,
      padding: spacing.lg,
      gap: spacing.sm,
      maxHeight: '80%',
    },
    title: { color: colors.ink, fontSize: 22, fontWeight: '700' },
    version: { color: colors.ink, fontSize: 15, lineHeight: 22, fontWeight: '700' },
    versionNew: { color: colors.accent },
    notesLabel: { color: colors.accent, fontSize: 14, fontWeight: '700', marginTop: spacing.xs },
    notes: { maxHeight: 220 },
    body: { color: colors.ink, fontSize: 15, lineHeight: 22 },
    progressBlock: { gap: 6, marginTop: spacing.xs },
    track: { height: 8, borderRadius: 999, backgroundColor: colors.line, overflow: 'hidden' },
    fill: { height: 8, borderRadius: 999, backgroundColor: colors.accent },
    percent: { color: colors.muted, fontSize: 13, fontWeight: '700' },
    notice: { color: colors.ink, fontSize: 14, lineHeight: 20 },
    confirm: {
      minHeight: 50,
      borderRadius: 14,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: spacing.sm,
    },
    disabled: { opacity: 0.65 },
    confirmText: { color: colors.white, fontSize: 16, fontWeight: '700' },
    cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    cancelText: { color: colors.muted, fontSize: 16, fontWeight: '700' },
    browserText: { color: colors.accent, fontSize: 16, fontWeight: '700' },
  });
}
