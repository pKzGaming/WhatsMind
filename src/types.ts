import { everyLocale, tf, type MessageKey } from './i18n';
import type { AudioLanguageSetting, ChatAudioLanguage, ChatOutputLanguage, OutputLanguageSetting } from './languages';

export type ProviderId = 'groq' | 'openai';

export type AppSettings = {
  groqApiKey: string;
  openaiApiKey: string;
  provider: ProviderId;
  writingStyle: string;
  audioLanguage: AudioLanguageSetting;
  outputLanguage: OutputLanguageSetting;
};

export type LocalAudio = {
  uri: string;
  name: string;
  mimeType: string;
  size: number | null;
};

export type UploadPart = {
  uri: string;
  name: string;
  mimeType: string;
};

export type IncomingAudio = {
  id: number;
  files: LocalAudio[];
};

export type TranscriptRecord = {
  id: string;
  createdAt: number;
  fileName: string;
  text: string;
  rawText?: string;
};

export const RELATIONSHIPS = [
  { id: 'dating', label: 'Kennenlernphase / Dating' },
  { id: 'partner', label: 'In einer Beziehung / Partner' },
  { id: 'friends', label: 'Gute Freunde / Freundschaft' },
  { id: 'family', label: 'Familie' },
  { id: 'acquaintance', label: 'Bekanntschaft / Kollege' },
  { id: 'unspecified', label: 'Sonstiges / Keine Angabe' },
] as const;

export type RelationshipId = (typeof RELATIONSHIPS)[number]['id'];

export function normalizeRelationship(value: unknown): RelationshipId {
  return RELATIONSHIPS.some((item) => item.id === value) ? (value as RelationshipId) : 'unspecified';
}

export function relationshipLabel(id: RelationshipId): string {
  return tf(`relationship.${id}` as MessageKey);
}

export function relationshipSearchText(id: RelationshipId): string {
  return everyLocale(`relationship.${id}` as MessageKey);
}

export const BACKGROUNDS = [
  { id: 'depression', label: 'Depression / Antriebslosigkeit' },
  { id: 'borderline', label: 'Borderline / Starke Gefühlsschwankungen' },
  { id: 'adhd', label: 'ADHS / Schnell überreizt' },
  { id: 'anxiety', label: 'Angststörung / Schnell verunsichert' },
  { id: 'highlySensitive', label: 'Hochsensibel / Braucht viel Rückzug' },
  { id: 'burnout', label: 'Burnout / Aktuell stark überlastet' },
  { id: 'abandonment', label: 'Verlustangst / Braucht viel Bestätigung' },
  { id: 'autism', label: 'Autismus-Spektrum / Braucht klare, direkte Worte' },
] as const;

export type BackgroundId = (typeof BACKGROUNDS)[number]['id'];

export function normalizeBackgrounds(value: unknown): BackgroundId[] {
  if (!Array.isArray(value)) return [];
  const picked = new Set<string>(value.filter((item) => typeof item === 'string'));
  return BACKGROUNDS.filter((item) => picked.has(item.id)).map((item) => item.id);
}

export function backgroundLabel(id: BackgroundId): string {
  return tf(`background.${id}` as MessageKey);
}

export function backgroundSearchText(id: BackgroundId): string {
  return everyLocale(`background.${id}` as MessageKey);
}

export function backgroundSelectionLabel(ids: BackgroundId[]): string {
  const selected = normalizeBackgrounds(ids);
  if (selected.length === 0) return tf('background.none');
  if (selected.length === 1) return backgroundLabel(selected[0]);
  return tf('background.count', { count: selected.length });
}

export type ProfileEntry = {
  id: string;
  text: string;
};

export function entryKey(text: string): string {
  return text.trim().toLocaleLowerCase('de');
}

export function normalizeEntries(value: unknown): ProfileEntry[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const entries: ProfileEntry[] = [];
  for (const item of value) {
    let id = '';
    let text = '';
    if (typeof item === 'string') {
      text = item.trim();
    } else if (item && typeof item === 'object') {
      const record = item as { id?: unknown; text?: unknown };
      text = typeof record.text === 'string' ? record.text.trim() : '';
      id = typeof record.id === 'string' ? record.id.trim() : '';
    }
    if (!text) continue;
    const key = entryKey(text);
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ id: id || `entry-${entries.length + 1}`, text });
  }
  return entries;
}

export type ChatRole = 'user' | 'assistant' | 'note';

export type ChatMessage = {
  id: string;
  role: ChatRole;
  text: string;
  createdAt: number;
  imagePath: string | null;
  imageDescription: string | null;
};

export type AvatarChoice =
  | { action: 'keep' }
  | { action: 'remove' }
  | { action: 'replace'; uri: string };

export type ChatRecord = {
  id: string;
  name: string;
  context: string;
  relationship: RelationshipId;
  backgrounds: BackgroundId[];
  facts: ProfileEntry[];
  events: ProfileEntry[];
  avatarPath: string | null;
  memoAudioLanguage: ChatAudioLanguage;
  memoOutputLanguage: ChatOutputLanguage;
  createdAt: number;
  updatedAt: number;
  pinned: boolean;
  pinnedAt: number | null;
  messages: ChatMessage[];
};

export type ChatSummary = {
  id: string;
  name: string;
  context: string;
  relationship: RelationshipId;
  avatarPath: string | null;
  updatedAt: number;
  preview: string;
  pinned: boolean;
  pinnedAt: number | null;
  haystack: string;
};

export type ChatBackup = {
  id: string;
  chatId: string;
  createdAt: number;
  context: string;
  relationship?: RelationshipId;
  backgrounds?: BackgroundId[];
  facts?: ProfileEntry[];
  events?: ProfileEntry[];
  messages: ChatMessage[];
};

export const COMPRESS_NOTE = 'thread.compressNote';
