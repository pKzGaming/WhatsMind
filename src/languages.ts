export const SPEECH_LANGUAGES = [
  { id: 'de', label: 'Deutsch' },
  { id: 'en', label: 'Englisch' },
  { id: 'tr', label: 'Türkisch' },
  { id: 'es', label: 'Spanisch' },
  { id: 'fr', label: 'Französisch' },
  { id: 'it', label: 'Italienisch' },
  { id: 'pl', label: 'Polnisch' },
  { id: 'ru', label: 'Russisch' },
  { id: 'ar', label: 'Arabisch' },
] as const;

export type SpeechLanguageId = (typeof SPEECH_LANGUAGES)[number]['id'];
export type AudioLanguageSetting = 'auto' | SpeechLanguageId;
export type OutputLanguageSetting = 'original' | SpeechLanguageId;
export type ChatAudioLanguage = 'global' | AudioLanguageSetting;
export type ChatOutputLanguage = 'default' | OutputLanguageSetting;

export type LanguageOption = { id: string; label: string };

const SPEECH_OPTIONS: LanguageOption[] = SPEECH_LANGUAGES.map((item) => ({
  id: item.id,
  label: `lang.${item.id}`,
}));

export const GLOBAL_AUDIO_OPTIONS: LanguageOption[] = [
  { id: 'auto', label: 'lang.auto' },
  ...SPEECH_OPTIONS,
];

export const GLOBAL_OUTPUT_OPTIONS: LanguageOption[] = [
  { id: 'original', label: 'lang.original' },
  ...SPEECH_OPTIONS,
];

export const CHAT_AUDIO_OPTIONS: LanguageOption[] = [
  { id: 'global', label: 'lang.useGlobal' },
  ...GLOBAL_AUDIO_OPTIONS,
];

export const CHAT_OUTPUT_OPTIONS: LanguageOption[] = [
  { id: 'default', label: 'lang.outputDefault' },
  ...GLOBAL_OUTPUT_OPTIONS,
];

const DETECTED_CODES: Record<string, SpeechLanguageId> = {
  de: 'de',
  german: 'de',
  deutsch: 'de',
  en: 'en',
  english: 'en',
  englisch: 'en',
  tr: 'tr',
  turkish: 'tr',
  türkisch: 'tr',
  turkisch: 'tr',
  es: 'es',
  spanish: 'es',
  spanisch: 'es',
  fr: 'fr',
  french: 'fr',
  französisch: 'fr',
  franzoesisch: 'fr',
  it: 'it',
  italian: 'it',
  italienisch: 'it',
  pl: 'pl',
  polish: 'pl',
  polnisch: 'pl',
  ru: 'ru',
  russian: 'ru',
  russisch: 'ru',
  ar: 'ar',
  arabic: 'ar',
  arabisch: 'ar',
};

function isSpeechLanguage(value: string): value is SpeechLanguageId {
  return SPEECH_LANGUAGES.some((item) => item.id === value);
}

export function speechLanguageLabel(id: SpeechLanguageId): string {
  return SPEECH_LANGUAGES.find((item) => item.id === id)?.label ?? 'Deutsch';
}

export function normalizeAudioLanguage(value: unknown): AudioLanguageSetting {
  if (value === 'auto') return 'auto';
  if (typeof value === 'string' && isSpeechLanguage(value)) return value;
  return 'auto';
}

export function normalizeOutputLanguage(value: unknown): OutputLanguageSetting {
  if (value === 'original') return 'original';
  if (typeof value === 'string' && isSpeechLanguage(value)) return value;
  return 'original';
}

export function normalizeChatAudio(value: unknown): ChatAudioLanguage {
  if (value === 'global') return 'global';
  if (value === 'auto') return 'auto';
  if (typeof value === 'string' && isSpeechLanguage(value)) return value;
  return 'global';
}

export function normalizeChatOutput(value: unknown): ChatOutputLanguage {
  if (value === 'default') return 'default';
  if (value === 'original') return 'original';
  if (typeof value === 'string' && isSpeechLanguage(value)) return value;
  return 'default';
}

export function normalizeDetectedLanguage(value: unknown): SpeechLanguageId | null {
  if (typeof value !== 'string') return null;
  return DETECTED_CODES[value.trim().toLowerCase()] ?? null;
}

export function resolveChatLanguages(
  chatAudio: ChatAudioLanguage,
  chatOutput: ChatOutputLanguage,
  globalAudio: AudioLanguageSetting,
  appLocale: 'de' | 'en',
): { audio: AudioLanguageSetting; output: OutputLanguageSetting } {
  return {
    audio: chatAudio === 'global' ? globalAudio : chatAudio,
    output: chatOutput === 'default' ? appLocale : chatOutput,
  };
}

export function aiReplyLanguage(output: OutputLanguageSetting, appLocale: 'de' | 'en'): SpeechLanguageId {
  return output === 'original' ? appLocale : output;
}

export function needsTranslation(
  audio: AudioLanguageSetting,
  detected: SpeechLanguageId | null,
  output: OutputLanguageSetting,
): boolean {
  if (output === 'original') return false;
  const recognized = detected ?? (audio === 'auto' ? null : audio);
  if (recognized === output) return false;
  return true;
}
