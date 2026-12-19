import * as FileSystem from 'expo-file-system/legacy';

import { activeLocale, languageName, tf } from './i18n';
import {
  normalizeDetectedLanguage,
  type AudioLanguageSetting,
  type OutputLanguageSetting,
  type SpeechLanguageId,
} from './languages';
import { cleanServerMessage, errorFromResponse, friendlyStatus, ProviderRequestError } from './providerError';
import type { ProviderId, UploadPart } from './types';

export { ProviderRequestError };

const PROVIDERS = {
  groq: {
    url: 'https://api.groq.com/openai/v1/audio/transcriptions',
    model: 'whisper-large-v3',
  },
  openai: {
    url: 'https://api.openai.com/v1/audio/transcriptions',
    model: 'whisper-1',
  },
} as const;

const WHISPER_PROMPTS: Record<SpeechLanguageId, string> = {
  de: 'Hallo, hier ist eine deutsche Sprachnachricht mit korrekter Rechtschreibung und Zeichensetzung.',
  en: 'Hello, this is an English voice message with correct spelling and punctuation.',
  tr: 'Merhaba, bu doğru yazım ve noktalama içeren bir Türkçe sesli mesaj.',
  es: 'Hola, este es un mensaje de voz en español con ortografía y puntuación correctas.',
  fr: 'Bonjour, voici un message vocal en français avec une orthographe et une ponctuation correctes.',
  it: 'Ciao, questo è un messaggio vocale in italiano con ortografia e punteggiatura corrette.',
  pl: 'Cześć, to wiadomość głosowa po polsku z poprawną pisownią i interpunkcją.',
  ru: 'Привет, это голосовое сообщение на русском языке с правильной орфографией и пунктуацией.',
  ar: 'مرحبا، هذه رسالة صوتية بالعربية مع إملاء وعلامات ترقيم صحيحة.',
};

function whisperPrompt(language: AudioLanguageSetting): string {
  if (language !== 'auto') return WHISPER_PROMPTS[language];
  return WHISPER_PROMPTS[activeLocale()];
}

const MIME_BY_EXTENSION: Record<string, string> = {
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
};

function fileExtension(value: string): string {
  const clean = value.split('?')[0].split('#')[0];
  const match = /\.[a-z0-9]+$/i.exec(clean);
  return match ? match[0].toLowerCase() : '';
}

function stagedExtension(file: UploadPart): string {
  const fromUri = fileExtension(file.uri);
  const fromName = fileExtension(file.name);
  if (fromUri === '.opus' || fromName === '.opus') return '.ogg';
  return fromName || fromUri || '.m4a';
}

async function stageAudio(file: UploadPart): Promise<string> {
  const cache = FileSystem.cacheDirectory;
  if (!cache) {
    throw new ProviderRequestError(tf('error.noCache'), null);
  }
  const target = `${cache}whatsmind-upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${stagedExtension(file)}`;
  await FileSystem.copyAsync({ from: file.uri, to: target });
  return target;
}

function transcriptFromBody(body: string): { text: string; language: SpeechLanguageId | null } {
  const trimmed = body.trim();
  if (!trimmed) return { text: '', language: null };
  try {
    const parsed = JSON.parse(trimmed) as { text?: unknown; language?: unknown };
    if (typeof parsed.text === 'string' && parsed.text.trim()) {
      return { text: parsed.text.trim(), language: normalizeDetectedLanguage(parsed.language) };
    }
  } catch {
    // Manche Antworten enthalten den Text direkt.
  }
  return { text: trimmed, language: null };
}

export async function transcribeWithGemini(
  file: UploadPart,
  apiKey: string,
  audioLanguage: AudioLanguageSetting,
  outputLanguage: OutputLanguageSetting,
): Promise<{ text: string; language: SpeechLanguageId | null }> {
  let stagedUri = '';
  try {
    stagedUri = await stageAudio(file);
    const extension = fileExtension(stagedUri);
    const mimeType = MIME_BY_EXTENSION[extension] ?? file.mimeType ?? 'audio/mp4';
    const data = await FileSystem.readAsStringAsync(stagedUri, { encoding: FileSystem.EncodingType.Base64 });
    const locale = activeLocale();
    const target =
      outputLanguage !== 'original'
        ? languageName(outputLanguage, locale)
        : audioLanguage !== 'auto'
          ? languageName(audioLanguage, locale)
          : locale === 'en'
            ? 'English'
            : 'Deutsch';
    const instruction =
      locale === 'en'
        ? `Transcribe this audio verbatim. Return only the spoken text, without an introduction. Write the transcript in ${target}.`
        : `Transkribiere diese Audiodatei wortgetreu. Gib nur den gesprochenen Text zurück, ohne Einleitung. Schreibe das Transkript auf ${target}.`;
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: instruction }, { inlineData: { mimeType, data } }],
            },
          ],
        }),
      },
    );
    if (!response.ok) throw await errorFromResponse(response);
    const body = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = (body.candidates?.[0]?.content?.parts ?? [])
      .map((part) => part.text?.trim() ?? '')
      .filter(Boolean)
      .join('\n')
      .trim();
    if (!text) throw new ProviderRequestError(tf('error.empty'), response.status);
    return { text, language: null };
  } catch (caught) {
    if (caught instanceof ProviderRequestError) throw caught;
    const detail = caught instanceof Error ? caught.message.trim() : '';
    throw new ProviderRequestError(detail || tf('error.offline'), null);
  } finally {
    if (stagedUri) {
      await FileSystem.deleteAsync(stagedUri, { idempotent: true }).catch(() => undefined);
    }
  }
}

export async function transcribeAudio(
  file: UploadPart,
  provider: 'groq' | 'openai',
  apiKey: string,
  language: AudioLanguageSetting = 'auto',
): Promise<{ text: string; language: SpeechLanguageId | null }> {
  const endpoint = PROVIDERS[provider];
  const isGroq = provider === 'groq';
  let stagedUri = '';

  try {
    stagedUri = await stageAudio(file);
    const extension = fileExtension(stagedUri);
    const response = await FileSystem.uploadAsync(endpoint.url, stagedUri, {
      uploadType: FileSystem.FileSystemUploadType.MULTIPART,
      fieldName: 'file',
      mimeType: MIME_BY_EXTENSION[extension] ?? file.mimeType,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      parameters: {
        model: isGroq ? 'whisper-large-v3' : 'whisper-1',
        response_format: 'verbose_json',
        prompt: whisperPrompt(language),
        ...(language === 'auto' ? {} : { language }),
      },
    });

    if (response.status < 200 || response.status > 299) {
      const serverMessage = cleanServerMessage(response.body);
      throw new ProviderRequestError(
        serverMessage || friendlyStatus(response.status, ''),
        response.status,
      );
    }

    const transcript = transcriptFromBody(response.body);
    if (!transcript.text) {
      throw new ProviderRequestError(tf('error.empty'), response.status);
    }
    return transcript;
  } catch (caught) {
    if (caught instanceof ProviderRequestError) throw caught;
    const detail = caught instanceof Error ? caught.message.trim() : '';
    throw new ProviderRequestError(
      detail || tf('error.offline'),
      null,
    );
  } finally {
    if (stagedUri) {
      await FileSystem.deleteAsync(stagedUri, { idempotent: true }).catch(() => undefined);
    }
  }
}
