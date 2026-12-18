import { errorFromResponse, ProviderRequestError } from './providerError';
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

type ReactNativeFile = {
  uri: string;
  name: string;
  type: string;
};

export async function transcribeAudio(
  file: UploadPart,
  provider: ProviderId,
  apiKey: string,
): Promise<string> {
  const endpoint = PROVIDERS[provider];
  const body = new FormData();
  const payload: ReactNativeFile = {
    uri: file.uri,
    name: file.name,
    type: file.mimeType,
  };

  body.append('file', payload as unknown as Blob);
  body.append('model', endpoint.model);
  body.append('language', 'de');
  body.append('response_format', 'json');

  let response: Response;
  try {
    response = await fetch(endpoint.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      body,
    });
  } catch {
    throw new ProviderRequestError(
      'Keine Verbindung zum Dienst. Prüfe deine Internetverbindung.',
      null,
    );
  }

  if (!response.ok) {
    throw await errorFromResponse(response);
  }

  let data: { text?: unknown };
  try {
    data = (await response.json()) as { text?: unknown };
  } catch {
    throw new ProviderRequestError('Die Antwort des Dienstes konnte nicht gelesen werden.', response.status);
  }

  const text = typeof data.text === 'string' ? data.text.trim() : '';
  if (!text) {
    throw new ProviderRequestError('Die Antwort enthielt keinen Text.', response.status);
  }

  return text;
}
