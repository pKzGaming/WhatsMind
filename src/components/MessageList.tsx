import { useEffect, useMemo, useState } from 'react';
import { Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Speech from 'expo-speech';

import { formatStamp } from '../format';
import { imageUri } from '../storage';
import { spacing, useColors, type Palette } from '../theme';
import type { ChatMessage } from '../types';

type Props = {
  messages: ChatMessage[];
  onDelete?: (message: ChatMessage) => void;
  onRegenerate?: (message: ChatMessage) => void;
};

export function MessageList({ messages, onDelete, onRegenerate }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [menu, setMenu] = useState<ChatMessage | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      void Speech.stop();
    };
  }, []);

  function speak(message: ChatMessage) {
    if (!message.text.trim()) return;
    if (speakingId === message.id) {
      Speech.stop();
      setSpeakingId(null);
      return;
    }
    Speech.stop();
    setSpeakingId(message.id);
    Speech.speak(message.text, {
      language: 'de-DE',
      onDone: () => setSpeakingId((current) => (current === message.id ? null : current)),
      onStopped: () => setSpeakingId((current) => (current === message.id ? null : current)),
      onError: () => setSpeakingId((current) => (current === message.id ? null : current)),
    });
  }

  if (messages.length === 0) {
    return <Text style={styles.empty}>Schreib die erste Nachricht oder hänge einen Screenshot an.</Text>;
  }

  return (
    <View style={styles.list}>
      {messages.map((message) => {
        if (message.role === 'note') {
          return (
            <View key={message.id} style={styles.note}>
              <Text style={styles.noteText}>{message.text}</Text>
            </View>
          );
        }
        const mine = message.role === 'user';
        const uri = imageUri(message.imagePath);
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
                accessibilityLabel={speakingId === message.id ? 'Vorlesen stoppen' : 'Antwort vorlesen'}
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
            {message.imagePath ? (
              uri ? (
                <Image source={{ uri }} style={styles.image} resizeMode="cover" />
              ) : (
                <Text style={styles.missing}>Bild nicht mehr vorhanden</Text>
              )
            ) : null}
            {message.text ? (
              <Text style={[styles.text, mine && styles.mineText]} selectable>
                {message.text}
              </Text>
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
                  void Clipboard.setStringAsync(text);
                }}
              >
                <Text style={styles.menuLabel}>Text kopieren</Text>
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
                <Text style={styles.menuLabel}>Antwort neu generieren</Text>
              </Pressable>
            ) : null}
            {menu && onDelete ? (
              <Pressable
                style={styles.menuItem}
                onPress={() => {
                  const current = menu;
                  setMenu(null);
                  onDelete(current);
                }}
              >
                <Text style={styles.menuDanger}>Nachricht löschen</Text>
              </Pressable>
            ) : null}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
    list: { gap: spacing.sm, paddingBottom: spacing.md },
    empty: { color: colors.muted, fontSize: 15, lineHeight: 22 },
    note: {
      backgroundColor: colors.accentSoft,
      borderRadius: 14,
      padding: spacing.md,
    },
    noteText: { color: colors.accentPressed, fontSize: 14, lineHeight: 20 },
    bubble: {
      maxWidth: '88%',
      borderRadius: 18,
      padding: spacing.md,
      gap: 6,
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
    image: { width: 220, height: 160, borderRadius: 12, backgroundColor: colors.line },
    missing: { color: colors.muted, fontSize: 13 },
    speaker: { position: 'absolute', top: 8, right: 8, padding: 2 },
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(20, 16, 12, 0.45)',
      justifyContent: 'flex-end',
      padding: spacing.lg,
    },
    menu: {
      backgroundColor: colors.card,
      borderRadius: 18,
      overflow: 'hidden',
    },
    menuItem: { minHeight: 52, justifyContent: 'center', paddingHorizontal: spacing.lg },
    menuLabel: { color: colors.ink, fontSize: 16, fontWeight: '700' },
    menuDanger: { color: colors.danger, fontSize: 16, fontWeight: '700' },
  });
}
