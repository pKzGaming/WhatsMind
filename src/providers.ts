import type { AppSettings, ProviderId } from './types';

export function apiKeyForProvider(settings: AppSettings, provider: ProviderId): string {
  if (provider === 'gemini') return settings.geminiApiKey.trim();
  if (provider === 'openai') return settings.openaiApiKey.trim();
  return settings.groqApiKey.trim();
}

export function providerLabel(provider: ProviderId): string {
  if (provider === 'gemini') return 'Gemini';
  if (provider === 'openai') return 'OpenAI';
  return 'Groq';
}

export function whisperRoute(
  settings: AppSettings,
  active: ProviderId,
): { provider: 'groq' | 'openai' | 'gemini'; apiKey: string } {
  if (active !== 'gemini') {
    return { provider: active, apiKey: apiKeyForProvider(settings, active) };
  }
  if (settings.groqApiKey.trim()) return { provider: 'groq', apiKey: settings.groqApiKey.trim() };
  if (settings.openaiApiKey.trim()) return { provider: 'openai', apiKey: settings.openaiApiKey.trim() };
  return { provider: 'gemini', apiKey: settings.geminiApiKey.trim() };
}
