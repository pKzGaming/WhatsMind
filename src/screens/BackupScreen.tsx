import { useEffect, useState, useMemo } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MessageList } from '../components/MessageList';
import { ageFromBirthDate } from '../dates';
import { formatStamp } from '../format';
import { useI18n } from '../i18n';
import { listBackups, loadBackup } from '../storage';
import { spacing, useColors, type Palette } from '../theme';
import {
  backgroundLabel,
  normalizeBackgrounds,
  fatherRelationLabel,
  normalizeChildren,
  normalizeEntries,
  normalizeEvents,
  relationshipLabel,
  type ChatBackup,
} from '../types';

type ListProps = {
  chatId: string;
  onBack: () => void;
  onOpen: (backupId: string) => void;
};

export function BackupListScreen({ chatId, onBack, onOpen }: ListProps) {
  const { t } = useI18n();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [backups, setBackups] = useState<ChatBackup[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    listBackups(chatId)
      .then((items) => {
        if (active) setBackups(items);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [chatId]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
      <Pressable onPress={onBack} accessibilityRole="button" style={styles.back}>
        <Text style={styles.backText}>{t('backup.back')}</Text>
      </Pressable>
      <Text style={styles.title}>{t('backup.title')}</Text>
      {loading ? (
        <ActivityIndicator color={colors.accent} style={styles.loader} />
      ) : backups.length === 0 ? (
        <Text style={styles.empty}>{t('backup.empty')}</Text>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {backups.map((backup) => (
            <Pressable key={backup.id} style={styles.row} onPress={() => onOpen(backup.id)}>
              <Text style={styles.rowTitle}>{t('backup.row', { date: formatStamp(backup.createdAt) })}</Text>
              <Text style={styles.rowMeta}>{t('backup.meta', { count: backup.messages.length })}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

type ReaderProps = {
  chatId: string;
  backupId: string;
  onBack: () => void;
};

export function BackupReaderScreen({ chatId, backupId, onBack }: ReaderProps) {
  const { t } = useI18n();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [backup, setBackup] = useState<ChatBackup | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    loadBackup(chatId, backupId)
      .then((item) => {
        if (active) setBackup(item);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [chatId, backupId]);

  const facts = normalizeEntries(backup?.facts);
  const events = normalizeEvents(backup?.events);
  const backgrounds = normalizeBackgrounds(backup?.backgrounds);
  const children = normalizeChildren(backup?.children);
  const birthAge = ageFromBirthDate(backup?.birthDate ?? '');

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
      <Pressable onPress={onBack} accessibilityRole="button" style={styles.back}>
        <Text style={styles.backText}>{t('backup.back')}</Text>
      </Pressable>
      <Text style={styles.title}>
        {backup ? t('backup.row', { date: formatStamp(backup.createdAt) }) : t('backup.fallback')}
      </Text>
      <Text style={styles.notice}>{t('backup.readonly')}</Text>
      {loading ? (
        <ActivityIndicator color={colors.accent} style={styles.loader} />
      ) : backup ? (
        <ScrollView contentContainerStyle={styles.reader}>
          {backup.relationship || backgrounds.length || facts.length || events.length || backup.context.trim() || backup.birthDate || children.length ? (
            <View style={styles.context}>
              <Text style={styles.contextLabel}>{t('backup.context')}</Text>
              {backup.relationship ? (
                <Text style={styles.contextBody}>{t('backup.relationship', { value: relationshipLabel(backup.relationship) })}</Text>
              ) : null}
              {backgrounds.length ? (
                <Text style={styles.contextBody}>
                  {t('backup.backgrounds', { value: backgrounds.map((id) => backgroundLabel(id)).join(', ') })}
                </Text>
              ) : null}
              {backup.birthDate && birthAge != null ? (
                <Text style={styles.contextBody}>
                  {t('backup.birth', {
                    date: backup.birthDate,
                    age: birthAge === 1 ? t('form.ageYear') : t('form.ageYears', { age: birthAge }),
                  })}
                </Text>
              ) : null}
              {children.length ? (
                <Text style={styles.contextBody} selectable>
                  {t('backup.children')}{'\n'}
                  {children
                    .map((child) => {
                      const age = ageFromBirthDate(child.birthDate);
                      const ageText = age != null ? (age === 1 ? t('form.ageYear') : t('form.ageYears', { age })) : child.age;
                      return `• ${[child.name, child.birthDate, ageText, child.fatherName, fatherRelationLabel(child.fatherRelation)].filter(Boolean).join(' · ')}`;
                    })
                    .join('\n')}
                </Text>
              ) : null}
              {facts.length ? (
                <Text style={styles.contextBody} selectable>
                  {t('backup.facts')}{'\n'}
                  {facts.map((entry) => `• ${entry.text}`).join('\n')}
                </Text>
              ) : null}
              {events.length ? (
                <Text style={styles.contextBody} selectable>
                  {t('backup.events')}{'\n'}
                  {events.map((entry) => `• ${entry.date ? `${entry.date} · ` : ''}${entry.text}`).join('\n')}
                </Text>
              ) : null}
              {backup.context.trim() ? (
                <Text style={styles.contextBody} selectable>
                  {backup.context}
                </Text>
              ) : null}
            </View>
          ) : null}
          <MessageList messages={backup.messages} />
        </ScrollView>
      ) : (
        <Text style={styles.empty}>Dieses Backup konnte nicht gelesen werden.</Text>
      )}
    </SafeAreaView>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  back: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  backText: { color: colors.accent, fontSize: 18, fontWeight: '700' },
  title: { color: colors.ink, fontSize: 26, fontWeight: '700', paddingHorizontal: spacing.lg, marginTop: spacing.xs },
  notice: { color: colors.muted, paddingHorizontal: spacing.lg, marginTop: spacing.xs, marginBottom: spacing.sm },
  loader: { marginTop: spacing.lg },
  empty: { color: colors.muted, padding: spacing.lg, fontSize: 15 },
  list: { padding: spacing.lg, gap: spacing.sm },
  row: {
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
  },
  rowTitle: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  rowMeta: { color: colors.muted, marginTop: 4 },
  reader: { padding: spacing.lg },
  context: {
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  contextLabel: { color: colors.muted, fontSize: 12, fontWeight: '700', marginBottom: 6 },
  contextBody: { color: colors.ink, fontSize: 15, lineHeight: 22 },
});
}

