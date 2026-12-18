import { useState, useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { SafeAreaView } from 'react-native-safe-area-context';

import { RawTextDisclosure } from './RawTextDisclosure';
import { formatStamp, previewText } from '../format';
import { useI18n } from '../i18n';
import { spacing, useColors, type Palette } from '../theme';
import type { TranscriptRecord } from '../types';

type Props = {
  visible: boolean;
  transcripts: TranscriptRecord[];
  onClose: () => void;
};

export function HistoryModal({ visible, transcripts, onClose }: Props) {
  const { t } = useI18n();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [selected, setSelected] = useState<TranscriptRecord | null>(null);
  const [copied, setCopied] = useState(false);

  function closeAll() {
    setSelected(null);
    setCopied(false);
    onClose();
  }

  async function copyText() {
    if (!selected) return;
    await Clipboard.setStringAsync(selected.text);
    setCopied(true);
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={selected ? () => setSelected(null) : closeAll}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
        <View style={styles.header}>
          <Pressable
            onPress={selected ? () => { setSelected(null); setCopied(false); } : closeAll}
            accessibilityRole="button"
          >
            <Text style={styles.back}>{selected ? t('history.back') : t('history.close')}</Text>
          </Pressable>
          <Text style={styles.title}>{selected ? t('history.memo') : t('history.title')}</Text>
        </View>
        {selected ? (
          <ScrollView contentContainerStyle={styles.content}>
            <Text style={styles.meta}>
              {formatStamp(selected.createdAt)} · {selected.fileName}
            </Text>
            <Text style={styles.body} selectable>
              {selected.text}
            </Text>
            {selected.rawText ? <RawTextDisclosure key={selected.id} raw={selected.rawText} /> : null}
            <Pressable style={styles.copy} onPress={() => void copyText()} accessibilityRole="button">
              <Text style={styles.copyText}>{t('history.copy')}</Text>
            </Pressable>
            {copied ? <Text style={styles.copied}>{t('history.copied')}</Text> : null}
          </ScrollView>
        ) : transcripts.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>
              {t('history.empty')}
            </Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.list}>
            {transcripts.map((item) => (
              <Pressable key={item.id} style={styles.row} onPress={() => setSelected(item)}>
                <Text style={styles.rowTitle}>{item.fileName}</Text>
                <Text style={styles.rowMeta}>{formatStamp(item.createdAt)}</Text>
                <Text style={styles.rowPreview}>{previewText(item.text, 140)}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  header: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.xs },
  back: { color: colors.accent, fontSize: 16, fontWeight: '700', paddingVertical: spacing.sm },
  title: { color: colors.ink, fontSize: 28, fontWeight: '700' },
  content: { padding: spacing.lg, gap: spacing.md },
  meta: { color: colors.muted, fontSize: 14 },
  body: { color: colors.ink, fontSize: 15, lineHeight: 22 },
  copy: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyText: { color: colors.white, fontSize: 16, fontWeight: '700' },
  copied: { color: colors.accent, fontWeight: '700' },
  empty: { flex: 1, justifyContent: 'center', padding: spacing.lg },
  emptyText: { color: colors.muted, fontSize: 16, lineHeight: 23 },
  list: { padding: spacing.lg, gap: spacing.sm },
  row: {
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
    gap: 4,
  },
  rowTitle: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  rowMeta: { color: colors.muted, fontSize: 13 },
  rowPreview: { color: colors.ink, fontSize: 15, lineHeight: 21, marginTop: 4 },
});
}

