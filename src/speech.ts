import { proofreadTranscript } from './chatApi';
import type { AudioLanguageSetting, OutputLanguageSetting } from './languages';
import { transcribeAudio } from './transcribe';
import type { ProviderId, UploadPart } from './types';

export async function transcribeForDisplay(options: {
  file: UploadPart;
  provider: ProviderId;
  apiKey: string;
  audioLanguage: AudioLanguageSetting;
  outputLanguage: OutputLanguageSetting;
  personName?: string;
}): Promise<{ text: string; raw: string }> {
  const transcript = await transcribeAudio(
    options.file,
    options.provider,
    options.apiKey,
    options.audioLanguage,
  );
  const text = await proofreadTranscript({
    provider: options.provider,
    apiKey: options.apiKey,
    text: transcript.text,
    audioLanguage: options.audioLanguage,
    detected: transcript.language,
    outputLanguage: options.outputLanguage,
    personName: options.personName,
  });
  return { text, raw: transcript.text };
}
