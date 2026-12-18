import { useEffect, useMemo, useState } from 'react';
import { Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import * as Clipboard from 'expo-clipboard';
import * as Speech from 'expo-speech';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { stripCheckBlock } from '../chatCheck';
import { localizeStored, useI18n } from '../i18n';
import { ChoiceDialog } from './ChoiceDialog';
import { formatStamp } from '../format';
import { imageUri } from '../storage';
import { spacing, useColors, type Palette } from '../theme';
import { messageImagePaths, type ChatMessage } from '../types';

type Props = {
  messages: ChatMessage[];
  onDelete?: (message: ChatMessage) => void;
  onRegenerate?: (message: ChatMessage) => void;
};

export function MessageList({ messages, onDelete, onRegenerate }: Props) {
  const { t, locale } = useI18n();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [menu, setMenu] = useState<ChatMessage | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ChatMessage | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [previewUri, setPreviewUri] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      void Speech.stop();
    };
  }, []);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  function speak(message: ChatMessage) {
    if (!message.text.trim()) return;
    if (speakingId === message.id) {
      Speech.stop();
      setSpeakingId(null);
      return;
    }
    Speech.stop();
    setSpeakingId(message.id);
    Speech.speak(stripSuggestionMarkers(stripCheckBlock(localizeStored(message.text))), {
      language: locale === 'en' ? 'en-US' : 'de-DE',
      onDone: () => setSpeakingId((current) => (current === message.id ? null : current)),
      onStopped: () => setSpeakingId((current) => (current === message.id ? null : current)),
      onError: () => setSpeakingId((current) => (current === message.id ? null : current)),
    });
  }

  if (messages.length === 0) {
    return <Text style={styles.empty}>{t('message.empty')}</Text>;
  }

  return (
    <View style={styles.list}>
      {messages.map((message) => {
        if (message.role === 'note') {
          return (
            <View key={message.id} style={styles.note}>
              <Text style={styles.noteText}>{localizeStored(message.text)}</Text>
            </View>
          );
        }
        const mine = message.role === 'user';
        const imagePaths = messageImagePaths(message);
        return (
          <Pressable
            key={message.id}
            style={[styles.bubble, mine ? styles.mine : styles.theirs]}
            onLongPress={() => setMenu(message)}
            delayLongPress={280}
          >
            {message.role === 'assistant' && message.text.trim() ? (
              <Pressable
                onPress={() => speak(message)}
                accessibilityRole="button"
                accessibilityLabel={speakingId === message.id ? t('message.stopSpeech') : t('message.speak')}
                style={styles.speaker}
              >
                <Ionicons
                  name={speakingId === message.id ? 'stop' : 'volume-high-outline'}
                  size={16}
                  color={colors.muted}
                />
              </Pressable>
            ) : null}
            <Text style={[styles.time, mine && styles.timeMine]}>{formatStamp(message.createdAt)}</Text>
            {imagePaths.map((path) => {
              const uri = imageUri(path);
              return uri ? (
                <ChatImage
                  key={path}
                  uri={uri}
                  label={t('message.openImage')}
                  onPress={() => setPreviewUri(uri)}
                  onLongPress={() => setMenu(message)}
                />
              ) : (
                <Text key={path} style={styles.missing}>{t('message.imageMissing')}</Text>
              );
            })}
            {message.text ? (
              message.role === 'assistant' ? (
                <SuggestionText
                  text={stripCheckBlock(localizeStored(message.text))}
                  messageId={message.id}
                  copiedKey={copiedKey}
                  styles={styles}
                  colors={colors}
                  copyLabel={t('message.copySuggestion')}
                  copiedLabel={t('message.copied')}
                  onCopied={(key) => {
                    setCopiedKey(key);
                    setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 1600);
                  }}
                />
              ) : (
                <Text style={[styles.text, mine && styles.mineText]} selectable>
                  {localizeStored(message.text)}
                </Text>
              )
            ) : null}
          </Pressable>
        );
      })}
      <Modal visible={menu != null} transparent animationType="fade" onRequestClose={() => setMenu(null)}>
        <Pressable style={styles.backdrop} onPress={() => setMenu(null)}>
          <View style={styles.menu}>
            {menu?.text ? (
              <Pressable
                style={styles.menuItem}
                onPress={() => {
                  const text = menu.text;
                  setMenu(null);
                  void Clipboard.setStringAsync(stripSuggestionMarkers(stripCheckBlock(text)));
                }}
              >
                <Ionicons name="copy-outline" size={20} color="#10B981" />
                <Text style={styles.menuLabel}>{t('message.copy')}</Text>
              </Pressable>
            ) : null}
            {menu?.role === 'assistant' && onRegenerate ? (
              <Pressable
                style={styles.menuItem}
                onPress={() => {
                  const current = menu;
                  setMenu(null);
                  onRegenerate(current);
                }}
              >
                <Ionicons name="refresh-outline" size={20} color="#10B981" />
                <Text style={styles.menuLabel}>{t('message.regenerate')}</Text>
              </Pressable>
            ) : null}
            {menu && onDelete ? (
              <Pressable
                style={styles.menuItem}
                onPress={() => {
                  setPendingDelete(menu);
                  setMenu(null);
                }}
              >
                <Ionicons name="trash-outline" size={20} color="#EF4444" />
                <Text style={styles.menuDanger}>{t('message.delete')}</Text>
              </Pressable>
            ) : null}
          </View>
        </Pressable>
      </Modal>
      <ImagePreview uri={previewUri} onClose={() => setPreviewUri(null)} />
      <ChoiceDialog
        visible={pendingDelete != null}
        destructive
        message={t('message.delete')}
        detail={t('message.deleteDetail')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const current = pendingDelete;
          setPendingDelete(null);
          if (current && onDelete) onDelete(current);
        }}
      />
    </View>
  );
}

function suggestionPattern(): RegExp {
  return /\[VORSCHLAG\]([\s\S]*?)\[\/VORSCHLAG\]/g;
}

function stripSuggestionMarkers(text: string): string {
  return text.replace(suggestionPattern(), '$1').trim();
}

function splitSuggestions(text: string): { kind: 'text' | 'suggestion'; value: string }[] {
  const parts: { kind: 'text' | 'suggestion'; value: string }[] = [];
  let last = 0;
  for (const match of text.matchAll(suggestionPattern())) {
    const index = match.index ?? 0;
    if (index > last) parts.push({ kind: 'text', value: text.slice(last, index) });
    const suggestion = match[1].trim();
    if (suggestion) parts.push({ kind: 'suggestion', value: suggestion });
    last = index + match[0].length;
  }
  if (last < text.length) parts.push({ kind: 'text', value: text.slice(last) });
  return parts.length ? parts : [{ kind: 'text', value: text }];
}

function SuggestionText({
  text,
  messageId,
  copiedKey,
  styles,
  colors,
  copyLabel,
  copiedLabel,
  onCopied,
}: {
  text: string;
  messageId: string;
  copiedKey: string | null;
  styles: ReturnType<typeof makeStyles>;
  colors: Palette;
  copyLabel: string;
  copiedLabel: string;
  onCopied: (key: string) => void;
}) {
  const parts = splitSuggestions(text);
  if (!parts.some((part) => part.kind === 'suggestion')) {
    return (
      <Text style={styles.text} selectable>
        {text}
      </Text>
    );
  }
  return (
    <View style={styles.parts}>
      {parts.map((part, index) => {
        if (part.kind === 'text') {
          const value = part.value.trim();
          if (!value) return null;
          return (
            <Text key={`${messageId}-text-${index}`} style={styles.text} selectable>
              {value}
            </Text>
          );
        }
        const key = `${messageId}-suggestion-${index}`;
        const copied = copiedKey === key;
        return (
          <View key={key} style={styles.suggestion}>
            <Text style={styles.suggestionText} selectable>
              {part.value}
            </Text>
            <Pressable
              style={styles.copyButton}
              onPress={() => {
                void Clipboard.setStringAsync(part.value).then(() => onCopied(key));
              }}
              accessibilityRole="button"
              accessibilityLabel={copied ? copiedLabel : copyLabel}
            >
              <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={16} color={colors.accent} />
              <Text style={styles.copyLabel}>{copied ? copiedLabel : copyLabel}</Text>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

function ChatImage({
  uri,
  label,
  onPress,
  onLongPress,
}: {
  uri: string;
  label: string;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const [ratio, setRatio] = useState(3 / 4);
  const size = previewSize(ratio);
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={280}
      accessibilityRole="imagebutton"
      accessibilityLabel={label}
    >
      <Image
        source={{ uri }}
        resizeMode="contain"
        style={[imageStyles.bubble, size]}
        onLoad={(event) => {
          const { width, height } = event.nativeEvent.source;
          if (width > 0 && height > 0) setRatio(width / height);
        }}
      />
    </Pressable>
  );
}

function ImagePreview({ uri, onClose }: { uri: string | null; onClose: () => void }) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={uri != null} animationType="fade" transparent={false} statusBarTranslucent onRequestClose={onClose}>
      <View style={imageStyles.root}>
        <StatusBar style="light" />
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('common.close')} />
        {uri ? (
          <Image
            source={{ uri }}
            resizeMode="contain"
            pointerEvents="none"
            style={[imageStyles.full, { marginTop: insets.top + 64, marginBottom: Math.max(insets.bottom, 24) }]}
          />
        ) : null}
        <View style={[imageStyles.bar, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
          <Pressable
            onPress={onClose}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
            style={imageStyles.close}
          >
            <Ionicons name="close" size={28} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const PREVIEW_MAX_WIDTH = 180;
const PREVIEW_MAX_HEIGHT = 220;

function previewSize(ratio: number): { width: number; height: number } {
  const safe = ratio > 0 ? ratio : 3 / 4;
  let width = PREVIEW_MAX_WIDTH;
  let height = width / safe;
  if (height > PREVIEW_MAX_HEIGHT) {
    height = PREVIEW_MAX_HEIGHT;
    width = height * safe;
  }
  return { width, height };
}

const imageStyles = StyleSheet.create({
  bubble: { borderRadius: 10, backgroundColor: '#111318' },
  root: { flex: 1, backgroundColor: '#000000' },
  full: { flex: 1, width: '100%' },
  bar: { position: 'absolute', top: 0, right: 0, paddingHorizontal: 8, paddingBottom: 12 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});

function makeStyles(colors: Palette) {
  return StyleSheet.create({
    list: { gap: 6, paddingBottom: spacing.sm },
    empty: {
      color: colors.muted,
      fontSize: 14,
      lineHeight: 20,
      textAlign: 'center',
      marginTop: spacing.lg,
      paddingHorizontal: spacing.md,
    },
    note: {
      backgroundColor: colors.accentSoft,
      borderRadius: 14,
      padding: spacing.md,
    },
    noteText: { color: colors.accentPressed, fontSize: 14, lineHeight: 20 },
    bubble: {
      maxWidth: '88%',
      borderRadius: 18,
      paddingHorizontal: 14,
      paddingVertical: 10,
      gap: 4,
    },
    mine: { alignSelf: 'flex-end', backgroundColor: colors.bubbleMine, borderBottomRightRadius: 6 },
    theirs: {
      alignSelf: 'flex-start',
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.line,
      borderBottomLeftRadius: 6,
      paddingRight: 34,
    },
    time: { color: colors.muted, fontSize: 11 },
    timeMine: { color: 'rgba(255,255,255,0.82)' },
    mineText: { color: colors.white },
    text: { color: colors.ink, fontSize: 16, lineHeight: 23 },
    parts: { gap: 8 },
    suggestion: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
      paddingHorizontal: 12,
      paddingVertical: 10,
      gap: 8,
    },
    suggestionText: { color: colors.ink, fontSize: 16, lineHeight: 23 },
    copyButton: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 32,
    },
    copyLabel: { color: colors.accent, fontSize: 13, fontWeight: '700' },
    missing: { color: colors.muted, fontSize: 13 },
    speaker: { position: 'absolute', top: 8, right: 8, padding: 2 },
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(15, 17, 21, 0.72)',
      justifyContent: 'flex-end',
      padding: spacing.lg,
    },
    menu: {
      backgroundColor: '#181B20',
      borderRadius: 22,
      borderWidth: 1,
      borderColor: '#262A33',
      overflow: 'hidden',
    },
    menuItem: {
      minHeight: 54,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
    },
    menuLabel: { color: colors.ink, fontSize: 16, fontWeight: '700' },
    menuDanger: { color: '#EF4444', fontSize: 16, fontWeight: '700' },
  });
}
