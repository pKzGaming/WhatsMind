import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

import { normalizeAudioLanguage, normalizeOutputLanguage } from './languages';
import type { AppSettings, ProviderId } from './types';

const GROQ_KEY = 'vtt_groq_api_key';
const OPENAI_KEY = 'vtt_openai_api_key';
const PROVIDER_KEY = 'vtt_provider';
const STYLE_KEY = 'whatsmind_writing_style';
const AUDIO_LANGUAGE_KEY = 'whatsmind_audio_language';
const OUTPUT_LANGUAGE_KEY = 'whatsmind_output_language';

export const defaultSettings: AppSettings = {
  groqApiKey: '',
  openaiApiKey: '',
  provider: 'groq',
  writingStyle: '',
  audioLanguage: 'auto',
  outputLanguage: 'original',
};

async function readSecret(key: string): Promise<string> {
  const value = await SecureStore.getItemAsync(key);
  return value?.trim() ?? '';
}

async function writeSecret(key: string, value: string): Promise<void> {
  const trimmed = value.trim();
  if (!trimmed) {
    try {
      await SecureStore.deleteItemAsync(key);
    } catch {
      // Ein fehlender Eintrag ist bereits der gewünschte Zustand.
    }
    return;
  }
  await SecureStore.setItemAsync(key, trimmed);
}

function normalizeProvider(value: string | null): ProviderId {
  return value === 'openai' ? 'openai' : 'groq';
}

export async function loadSettings(): Promise<AppSettings> {
  const [groqApiKey, openaiApiKey, provider, writingStyle, audioLanguage, outputLanguage] = await Promise.all([
    readSecret(GROQ_KEY),
    readSecret(OPENAI_KEY),
    SecureStore.getItemAsync(PROVIDER_KEY),
    AsyncStorage.getItem(STYLE_KEY),
    AsyncStorage.getItem(AUDIO_LANGUAGE_KEY),
    AsyncStorage.getItem(OUTPUT_LANGUAGE_KEY),
  ]);

  return {
    groqApiKey,
    openaiApiKey,
    provider: normalizeProvider(provider),
    writingStyle: writingStyle ?? '',
    audioLanguage: normalizeAudioLanguage(audioLanguage),
    outputLanguage: normalizeOutputLanguage(outputLanguage),
  };
}

export async function saveSettings(settings: AppSettings): Promise<AppSettings> {
  const next: AppSettings = {
    groqApiKey: settings.groqApiKey.trim(),
    openaiApiKey: settings.openaiApiKey.trim(),
    provider: normalizeProvider(settings.provider),
    writingStyle: settings.writingStyle.trim(),
    audioLanguage: normalizeAudioLanguage(settings.audioLanguage),
    outputLanguage: normalizeOutputLanguage(settings.outputLanguage),
  };

  await Promise.all([
    writeSecret(GROQ_KEY, next.groqApiKey),
    writeSecret(OPENAI_KEY, next.openaiApiKey),
    SecureStore.setItemAsync(PROVIDER_KEY, next.provider),
    AsyncStorage.setItem(STYLE_KEY, next.writingStyle),
    AsyncStorage.setItem(AUDIO_LANGUAGE_KEY, next.audioLanguage),
    AsyncStorage.setItem(OUTPUT_LANGUAGE_KEY, next.outputLanguage),
  ]);

  return next;
}
