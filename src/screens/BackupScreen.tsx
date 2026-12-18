import { useEffect, useState, useMemo } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MessageList } from '../components/MessageList';
import { formatStamp } from '../format';
import { listBackups, loadBackup } from '../storage';
import { spacing, useColors, type Palette } from '../theme';
import {
  backgroundLabel,
  normalizeBackgrounds,
  normalizeEntries,
  relationshipLabel,
  type ChatBackup,
} from '../types';

type ListProps = {
  chatId: string;
  onBack: () => void;
  onOpen: (backupId: string) => void;
};

export function BackupListScreen({ chatId, onBack, onOpen }: ListProps) {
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
        <Text style={styles.backText}>‹ Zurück</Text>
      </Pressable>
      <Text style={styles.title}>Backups</Text>
      {loading ? (
        <ActivityIndicator color={colors.accent} style={styles.loader} />
      ) : backups.length === 0 ? (
        <Text style={styles.empty}>Für diesen Chat gibt es noch kein Backup.</Text>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {backups.map((backup) => (
            <Pressable key={backup.id} style={styles.row} onPress={() => onOpen(backup.id)}>
              <Text style={styles.rowTitle}>Backup vom {formatStamp(backup.createdAt)}</Text>
              <Text style={styles.rowMeta}>{backup.messages.length} Einträge · nur lesen</Text>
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
  const events = normalizeEntries(backup?.events);
  const backgrounds = normalizeBackgrounds(backup?.backgrounds);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
      <Pressable onPress={onBack} accessibilityRole="button" style={styles.back}>
        <Text style={styles.backText}>‹ Zurück</Text>
      </Pressable>
      <Text style={styles.title}>
        {backup ? `Backup vom ${formatStamp(backup.createdAt)}` : 'Backup'}
      </Text>
      <Text style={styles.notice}>Schreibgeschützte Ansicht. Der aktuelle Chat bleibt unverändert.</Text>
      {loading ? (
        <ActivityIndicator color={colors.accent} style={styles.loader} />
      ) : backup ? (
        <ScrollView contentContainerStyle={styles.reader}>
          {backup.relationship || backgrounds.length || facts.length || events.length || backup.context.trim() ? (
            <View style={styles.context}>
              <Text style={styles.contextLabel}>Personen-Kontext zu diesem Zeitpunkt</Text>
              {backup.relationship ? (
                <Text style={styles.contextBody}>Beziehungsstatus: {relationshipLabel(backup.relationship)}</Text>
              ) : null}
              {backgrounds.length ? (
                <Text style={styles.contextBody}>
                  Hintergründe: {backgrounds.map((id) => backgroundLabel(id)).join(', ')}
                </Text>
              ) : null}
              {facts.length ? (
                <Text style={styles.contextBody} selectable>
                  Wichtige Fakten:{'\n'}
                  {facts.map((entry) => `• ${entry.text}`).join('\n')}
                </Text>
              ) : null}
              {events.length ? (
                <Text style={styles.contextBody} selectable>
                  Termine und Ereignisse:{'\n'}
                  {events.map((entry) => `• ${entry.text}`).join('\n')}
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

