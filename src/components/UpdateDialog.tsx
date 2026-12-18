import { useMemo } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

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
  if (!release) return null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>{t('update.title')}</Text>
          <Text style={styles.version}>{t('update.installed', { version: formatVersion(installedVersion()) })}</Text>
          <Text style={[styles.version, styles.versionNew]}>{t('update.available', { version: formatVersion(release.version) })}</Text>
          <Text style={styles.notesLabel}>{t('update.notes')}</Text>
          <ScrollView style={styles.notes}>
            <Text style={styles.body}>{release.notes || t('update.noNotes')}</Text>
          </ScrollView>
          <Pressable
            style={styles.confirm}
            onPress={() => {
              void Linking.openURL(release.apkUrl ?? release.pageUrl);
              onClose();
            }}
            accessibilityRole="button"
          >
            <Text style={styles.confirmText}>{t('update.download')}</Text>
          </Pressable>
          <Pressable style={styles.cancel} onPress={onClose} accessibilityRole="button">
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
    confirm: {
      minHeight: 50,
      borderRadius: 14,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: spacing.sm,
    },
    confirmText: { color: colors.white, fontSize: 16, fontWeight: '700' },
    cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    cancelText: { color: colors.muted, fontSize: 16, fontWeight: '700' },
  });
}
