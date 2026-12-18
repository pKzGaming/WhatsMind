export class ProviderRequestError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null) {
    super(message);
    this.name = 'ProviderRequestError';
    this.status = status;
  }
}

export function friendlyStatus(status: number, serverMessage: string): string {
  if (status === 401 || status === 403) {
    return serverMessage || 'Der API-Key wurde abgelehnt.';
  }
  if (status === 413) {
    return 'Die Datei ist zu groß.';
  }
  if (status === 429) {
    return serverMessage || 'Das Limit des Dienstes ist erreicht.';
  }
  return serverMessage || `Der Dienst hat mit Status ${status} geantwortet.`;
}

export function cleanServerMessage(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('<')) return '';

  try {
    const parsed = JSON.parse(trimmed) as {
      error?: { message?: string } | string;
      message?: string;
    };
    const message =
      typeof parsed.error === 'string'
        ? parsed.error
        : parsed.error?.message || parsed.message || '';
    return message.replace(/\s+/g, ' ').trim().slice(0, 240);
  } catch {
    return trimmed.replace(/\s+/g, ' ').trim().slice(0, 240);
  }
}

export function isContextLimitError(error: unknown): boolean {
  if (!(error instanceof ProviderRequestError)) return false;
  const text = error.message.toLowerCase();
  return (
    error.status === 413 ||
    text.includes('context length') ||
    text.includes('context_length') ||
    text.includes('context window') ||
    text.includes('maximum context') ||
    text.includes('max context') ||
    text.includes('too many tokens') ||
    text.includes('maximum tokens') ||
    text.includes('request too large') ||
    text.includes('payload too large') ||
    text.includes('input is too long') ||
    text.includes('prompt is too long')
  );
}

export async function errorFromResponse(response: Response): Promise<ProviderRequestError> {
  const serverMessage = cleanServerMessage(await response.text());
  return new ProviderRequestError(friendlyStatus(response.status, serverMessage), response.status);
}
