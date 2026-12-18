import { translateTranscript } from './chatApi';
import { needsTranslation, type AudioLanguageSetting, type OutputLanguageSetting } from './languages';
import { transcribeAudio } from './transcribe';
import type { ProviderId, UploadPart } from './types';

export async function transcribeForDisplay(options: {
  file: UploadPart;
  provider: ProviderId;
  apiKey: string;
  audioLanguage: AudioLanguageSetting;
  outputLanguage: OutputLanguageSetting;
}): Promise<string> {
  const transcript = await transcribeAudio(
    options.file,
    options.provider,
    options.apiKey,
    options.audioLanguage,
  );
  if (!needsTranslation(options.audioLanguage, transcript.language, options.outputLanguage)) {
    return transcript.text;
  }
  if (options.outputLanguage === 'original') return transcript.text;
  return translateTranscript({
    provider: options.provider,
    apiKey: options.apiKey,
    text: transcript.text,
    target: options.outputLanguage,
  });
}
