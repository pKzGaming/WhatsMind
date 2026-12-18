import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

import type { AppSettings, ProviderId } from './types';

const GROQ_KEY = 'vtt_groq_api_key';
const OPENAI_KEY = 'vtt_openai_api_key';
const PROVIDER_KEY = 'vtt_provider';
const STYLE_KEY = 'whatsmind_writing_style';

export const defaultSettings: AppSettings = {
  groqApiKey: '',
  openaiApiKey: '',
  provider: 'groq',
  writingStyle: '',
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
  const [groqApiKey, openaiApiKey, provider, writingStyle] = await Promise.all([
    readSecret(GROQ_KEY),
    readSecret(OPENAI_KEY),
    SecureStore.getItemAsync(PROVIDER_KEY),
    AsyncStorage.getItem(STYLE_KEY),
  ]);

  return {
    groqApiKey,
    openaiApiKey,
    provider: normalizeProvider(provider),
    writingStyle: writingStyle ?? '',
  };
}

export async function saveSettings(settings: AppSettings): Promise<AppSettings> {
  const next: AppSettings = {
    groqApiKey: settings.groqApiKey.trim(),
    openaiApiKey: settings.openaiApiKey.trim(),
    provider: normalizeProvider(settings.provider),
    writingStyle: settings.writingStyle.trim(),
  };

  await Promise.all([
    writeSecret(GROQ_KEY, next.groqApiKey),
    writeSecret(OPENAI_KEY, next.openaiApiKey),
    SecureStore.setItemAsync(PROVIDER_KEY, next.provider),
    AsyncStorage.setItem(STYLE_KEY, next.writingStyle),
  ]);

  return next;
}
