import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

import { normalizeBirthDate } from './dates';
import { normalizeAudioLanguage, normalizeOutputLanguage } from './languages';
import type { AppSettings, ProviderId } from './types';

const GROQ_KEY = 'vtt_groq_api_key';
const OPENAI_KEY = 'vtt_openai_api_key';
const GEMINI_KEY = 'vtt_gemini_api_key';
const PROVIDER_KEY = 'vtt_provider';
const STYLE_KEY = 'whatsmind_writing_style';
const PROFILE_NAME_KEY = 'whatsmind_profile_name';
const WHATSAPP_NAME_KEY = 'whatsmind_whatsapp_name';
const PROFILE_BIRTH_KEY = 'whatsmind_profile_birth_date';
const AUDIO_LANGUAGE_KEY = 'whatsmind_audio_language';
const OUTPUT_LANGUAGE_KEY = 'whatsmind_output_language';

export const defaultSettings: AppSettings = {
  groqApiKey: '',
  openaiApiKey: '',
  geminiApiKey: '',
  provider: 'groq',
  writingStyle: '',
  profileName: '',
  whatsappName: '',
  profileBirthDate: '',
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
  if (value === 'gemini' || value === 'openai') return value;
  return 'groq';
}

export async function loadSettings(): Promise<AppSettings> {
  const [groqApiKey, openaiApiKey, geminiApiKey, provider, writingStyle, profileName, whatsappName, profileBirthDate, audioLanguage, outputLanguage] = await Promise.all([
    readSecret(GROQ_KEY),
    readSecret(OPENAI_KEY),
    readSecret(GEMINI_KEY),
    SecureStore.getItemAsync(PROVIDER_KEY),
    AsyncStorage.getItem(STYLE_KEY),
    AsyncStorage.getItem(PROFILE_NAME_KEY),
    AsyncStorage.getItem(WHATSAPP_NAME_KEY),
    AsyncStorage.getItem(PROFILE_BIRTH_KEY),
    AsyncStorage.getItem(AUDIO_LANGUAGE_KEY),
    AsyncStorage.getItem(OUTPUT_LANGUAGE_KEY),
  ]);

  return {
    groqApiKey,
    openaiApiKey,
    geminiApiKey,
    provider: normalizeProvider(provider),
    writingStyle: writingStyle ?? '',
    profileName: profileName ?? '',
    whatsappName: whatsappName ?? '',
    profileBirthDate: normalizeBirthDate(profileBirthDate ?? ''),
    audioLanguage: normalizeAudioLanguage(audioLanguage),
    outputLanguage: normalizeOutputLanguage(outputLanguage),
  };
}

export async function saveSettings(settings: AppSettings): Promise<AppSettings> {
  const next: AppSettings = {
    groqApiKey: settings.groqApiKey.trim(),
    openaiApiKey: settings.openaiApiKey.trim(),
    geminiApiKey: settings.geminiApiKey.trim(),
    provider: normalizeProvider(settings.provider),
    writingStyle: settings.writingStyle.trim(),
    profileName: settings.profileName.trim(),
    whatsappName: settings.whatsappName.trim(),
    profileBirthDate: normalizeBirthDate(settings.profileBirthDate),
    audioLanguage: normalizeAudioLanguage(settings.audioLanguage),
    outputLanguage: normalizeOutputLanguage(settings.outputLanguage),
  };

  await Promise.all([
    writeSecret(GROQ_KEY, next.groqApiKey),
    writeSecret(OPENAI_KEY, next.openaiApiKey),
    writeSecret(GEMINI_KEY, next.geminiApiKey),
    SecureStore.setItemAsync(PROVIDER_KEY, next.provider),
    AsyncStorage.setItem(STYLE_KEY, next.writingStyle),
    AsyncStorage.setItem(PROFILE_NAME_KEY, next.profileName),
    AsyncStorage.setItem(WHATSAPP_NAME_KEY, next.whatsappName),
    AsyncStorage.setItem(PROFILE_BIRTH_KEY, next.profileBirthDate),
    AsyncStorage.setItem(AUDIO_LANGUAGE_KEY, next.audioLanguage),
    AsyncStorage.setItem(OUTPUT_LANGUAGE_KEY, next.outputLanguage),
  ]);

  return next;
}
