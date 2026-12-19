import { proofreadTranscript } from './chatApi';
import type { AudioLanguageSetting, OutputLanguageSetting } from './languages';
import { apiKeyForProvider, whisperRoute } from './providers';
import { loadSettings } from './settingsStore';
import { transcribeAudio, transcribeWithGemini } from './transcribe';
import type { ProviderId, UploadPart } from './types';

export async function transcribeForDisplay(options: {
  file: UploadPart;
  provider: ProviderId;
  apiKey: string;
  audioLanguage: AudioLanguageSetting;
  outputLanguage: OutputLanguageSetting;
  personName?: string;
}): Promise<{ text: string; raw: string }> {
  const settings = await loadSettings();
  const route = whisperRoute(settings, options.provider);
  const transcript =
    route.provider === 'gemini'
      ? await transcribeWithGemini(options.file, route.apiKey, options.audioLanguage, options.outputLanguage)
      : await transcribeAudio(options.file, route.provider, route.apiKey, options.audioLanguage);
  const proofProvider = options.provider;
  const proofKey = options.provider === 'gemini' ? apiKeyForProvider(settings, 'gemini') : options.apiKey;
  const text = await proofreadTranscript({
    provider: proofProvider,
    apiKey: proofKey,
    text: transcript.text,
    audioLanguage: options.audioLanguage,
    detected: transcript.language,
    outputLanguage: options.outputLanguage,
    personName: options.personName,
  });
  return { text, raw: transcript.text };
}
