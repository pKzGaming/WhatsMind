import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';

import { completeChat } from '../chatApi';
import { isContextLimitError, ProviderRequestError } from '../providerError';
import { useSettings } from '../SettingsContext';
import { compressedImageBase64 } from '../storage';
import { spacing, useColors, type Palette } from '../theme';
import type { ProviderId } from '../types';

const ANALYSIS_PROMPT =
  'Du analysierst nur den Schreibstil der Person, deren eigene Nachrichten du siehst. Beschreibe auf Deutsch in knappen Stichpunkten: typische Begrüßungen und Verabschiedungen, Emojis, Satzlänge, Wortwahl, ob der Ton locker oder direkt ist, Anrede und Rhythmus. Erfinde keine biografischen Fakten. Gib nur diese Stilbeschreibung aus, keine Beispielantworten und keine Zitate. Steht ein Screenshot zur Verfügung, lies nur die eigenen Nachrichten dieser Person, soweit sie von den Nachrichten der anderen Seite unterscheidbar sind.';

type Props = {
  visible: boolean;
  onClose: () => void;
  onApply: (description: string) => void;
};

export function StyleAnalysisDialog({ visible, onClose, onApply }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { settings } = useSettings();
  const [sample, setSample] = useState('');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fallbackDetail, setFallbackDetail] = useState<string | null>(null);

  function close() {
    if (busy) return;
    setSample('');
    setImageUri(null);
    setError(null);
    setFallbackDetail(null);
    onClose();
  }

  async function pickImage() {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 1,
    });
    if (picked.canceled || !picked.assets[0]) return;
    setImageUri(picked.assets[0].uri);
    setError(null);
  }

  async function analyze(provider: ProviderId) {
    if (!sample.trim() && !imageUri) {
      setError('Kopiere 2–3 eigene Nachrichten oder wähle einen Screenshot.');
      return;
    }
    const apiKey = provider === 'groq' ? settings.groqApiKey.trim() : settings.openaiApiKey.trim();
    if (!apiKey) {
      setError(
        provider === 'groq'
          ? 'Bitte hinterlege zuerst einen Groq API-Key.'
          : 'Bitte hinterlege zuerst einen OpenAI API-Key.',
      );
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const imageBase64 = imageUri ? await compressedImageBase64(imageUri) : null;
      const instruction = sample.trim()
        ? `Das sind eigene Nachrichten:\n\n${sample.trim()}`
        : 'Analysiere den Schreibstil der eigenen Nachrichten auf dem Bild.';
      const description = await completeChat({
        provider,
        apiKey,
        vision: Boolean(imageBase64),
        messages: [
          { role: 'system', content: ANALYSIS_PROMPT },
          imageBase64
            ? {
                role: 'user',
                content: [
                  { type: 'text', text: instruction },
                  { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } },
                ],
              }
            : { role: 'user', content: instruction },
        ],
      });
      setSample('');
      setImageUri(null);
      setFallbackDetail(null);
      onApply(description);
      onClose();
    } catch (caught) {
      if (provider === 'groq' && caught instanceof ProviderRequestError && settings.openaiApiKey.trim() && !isContextLimitError(caught)) {
        setFallbackDetail(caught.message);
        return;
      }
      setError(caught instanceof Error ? caught.message : 'Der Schreibstil konnte nicht erkannt werden.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>Stil aus Screenshot/Text analysieren</Text>
          <Text style={styles.lead}>
            Kopiere 2–3 eigene Nachrichten oder lade einen Screenshot deiner eigenen Nachrichten hoch.
          </Text>
          <TextInput
            value={sample}
            onChangeText={setSample}
            placeholder="Eigene Nachrichten hier einfügen"
            placeholderTextColor={colors.muted}
            style={styles.input}
            multiline
            textAlignVertical="top"
            editable={!busy}
          />
          {imageUri ? <Image source={{ uri: imageUri }} style={styles.preview} /> : null}
          <Pressable style={styles.secondary} onPress={() => void pickImage()} disabled={busy} accessibilityRole="button">
            <Text style={styles.secondaryText}>{imageUri ? 'Anderen Screenshot wählen' : 'Screenshot auswählen'}</Text>
          </Pressable>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {fallbackDetail ? (
            <View style={styles.fallback}>
              <Text style={styles.fallbackText}>
                Groq hat einen Fehler zurückgegeben. Möchtest du die Stil-Analyse stattdessen über OpenAI versuchen?
              </Text>
              <Text style={styles.fallbackDetail}>{fallbackDetail}</Text>
              <Pressable
                style={styles.confirm}
                onPress={() => {
                  setFallbackDetail(null);
                  void analyze('openai');
                }}
                accessibilityRole="button"
              >
                <Text style={styles.confirmText}>Ja</Text>
              </Pressable>
              <Pressable
                style={styles.cancel}
                onPress={() => {
                  setError(fallbackDetail);
                  setFallbackDetail(null);
                }}
                accessibilityRole="button"
              >
                <Text style={styles.cancelText}>Abbrechen</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <Pressable
                style={[styles.confirm, busy && styles.disabled]}
                onPress={() => void analyze(settings.provider)}
                disabled={busy}
                accessibilityRole="button"
              >
                {busy ? <ActivityIndicator color={colors.white} /> : <Text style={styles.confirmText}>Analysieren</Text>}
              </Pressable>
              <Pressable style={styles.cancel} onPress={close} disabled={busy} accessibilityRole="button">
                <Text style={styles.cancelText}>Abbrechen</Text>
              </Pressable>
            </>
          )}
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
    },
    title: { color: colors.ink, fontSize: 20, fontWeight: '700' },
    lead: { color: colors.muted, fontSize: 14, lineHeight: 20 },
    input: {
      minHeight: 120,
      maxHeight: 180,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.background,
      color: colors.ink,
      fontSize: 16,
      lineHeight: 22,
      padding: spacing.md,
    },
    preview: { width: 120, height: 90, borderRadius: 12, backgroundColor: colors.line },
    secondary: {
      minHeight: 46,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.line,
      alignItems: 'center',
      justifyContent: 'center',
    },
    secondaryText: { color: colors.ink, fontSize: 15, fontWeight: '700' },
    error: { color: colors.danger, fontSize: 14, lineHeight: 20 },
    fallback: { gap: spacing.xs },
    fallbackText: { color: colors.ink, fontSize: 15, lineHeight: 21 },
    fallbackDetail: { color: colors.muted, fontSize: 13, lineHeight: 18 },
    confirm: {
      minHeight: 50,
      borderRadius: 14,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    confirmText: { color: colors.white, fontSize: 16, fontWeight: '700' },
    cancel: { minHeight: 42, alignItems: 'center', justifyContent: 'center' },
    cancelText: { color: colors.muted, fontSize: 16, fontWeight: '700' },
    disabled: { opacity: 0.6 },
  });
}
