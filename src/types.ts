import { eventDates, normalizeBirthDate, stripLeadingDate } from './dates';
import { everyLocale, tf, type MessageKey } from './i18n';
import type { AudioLanguageSetting, ChatAudioLanguage, ChatOutputLanguage, OutputLanguageSetting } from './languages';

export type ProviderId = 'gemini' | 'groq' | 'openai';

export type AppSettings = {
  groqApiKey: string;
  openaiApiKey: string;
  geminiApiKey: string;
  provider: ProviderId;
  writingStyle: string;
  profileName: string;
  whatsappName: string;
  profileBirthDate: string;
  audioLanguage: AudioLanguageSetting;
  outputLanguage: OutputLanguageSetting;
};

export type LocalAudio = {
  uri: string;
  name: string;
  mimeType: string;
  size: number | null;
  fromMe?: boolean;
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
  date?: string;
  isoDate?: string;
};

export const FATHER_RELATIONS = [
  { id: 'ex', label: 'Ex-Partner / getrennt' },
  { id: 'partner', label: 'Aktueller Partner' },
  { id: 'user', label: 'Ich / Nutzer' },
] as const;

export type FatherRelationId = (typeof FATHER_RELATIONS)[number]['id'];

export function normalizeFatherRelation(value: unknown): FatherRelationId {
  return FATHER_RELATIONS.some((item) => item.id === value) ? (value as FatherRelationId) : 'ex';
}

export function fatherRelationLabel(id: FatherRelationId): string {
  return tf(`father.${id}` as MessageKey);
}

export type ChildEntry = {
  id: string;
  name: string;
  birthDate: string;
  age: string;
  fatherName: string;
  fatherRelation: FatherRelationId;
};

export type EventDraft = {
  text: string;
  date: string;
  isoDate: string;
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

export function sortEvents(entries: ProfileEntry[]): ProfileEntry[] {
  return [...entries].sort((left, right) => {
    const leftDate = left.isoDate ?? '';
    const rightDate = right.isoDate ?? '';
    if (!leftDate && !rightDate) return 0;
    if (!leftDate) return 1;
    if (!rightDate) return -1;
    return leftDate.localeCompare(rightDate);
  });
}

export function normalizeEvents(value: unknown): ProfileEntry[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const entries: ProfileEntry[] = [];
  for (const item of value) {
    let id = '';
    let text = '';
    let date = '';
    let isoDate = '';
    if (typeof item === 'string') {
      text = item.trim();
    } else if (item && typeof item === 'object') {
      const record = item as { id?: unknown; text?: unknown; date?: unknown; isoDate?: unknown };
      text = typeof record.text === 'string' ? record.text.trim() : '';
      id = typeof record.id === 'string' ? record.id.trim() : '';
      date = typeof record.date === 'string' ? record.date.trim() : '';
      isoDate = typeof record.isoDate === 'string' ? record.isoDate.trim() : '';
    }
    if (!text) continue;
    const dates = eventDates(date, isoDate, text);
    const description = dates.date ? stripLeadingDate(text) : text;
    const key = entryKey(`${dates.isoDate}|${description}`);
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({
      id: id || `event-${entries.length + 1}`,
      text: description,
      date: dates.date,
      isoDate: dates.isoDate,
    });
  }
  return sortEvents(entries);
}

export function normalizeChildren(value: unknown): ChildEntry[] {
  if (!Array.isArray(value)) return [];
  const children: ChildEntry[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Partial<ChildEntry>;
    const name = typeof record.name === 'string' ? record.name.trim() : '';
    const birthDate = typeof record.birthDate === 'string' ? normalizeBirthDate(record.birthDate) : '';
    const age = typeof record.age === 'string' ? record.age.trim() : '';
    const fatherName = typeof record.fatherName === 'string' ? record.fatherName.trim() : '';
    const fatherRelation = normalizeFatherRelation(record.fatherRelation);
    if (!name && !birthDate && !age && !fatherName) continue;
    const id = typeof record.id === 'string' && record.id.trim() ? record.id.trim() : `child-${children.length + 1}`;
    children.push({ id, name, birthDate, age: birthDate ? '' : age, fatherName, fatherRelation });
  }
  return children;
}

export type ChatRole = 'user' | 'assistant' | 'note';

export type ChatMessage = {
  id: string;
  role: ChatRole;
  text: string;
  createdAt: number;
  imagePath: string | null;
  imagePaths?: string[];
  imageDescription: string | null;
};

export function messageImagePaths(message: { imagePath?: string | null; imagePaths?: string[] | null }): string[] {
  if (Array.isArray(message.imagePaths)) {
    const paths = message.imagePaths.filter((path) => typeof path === 'string' && path.trim());
    if (paths.length) return paths;
  }
  return message.imagePath ? [message.imagePath] : [];
}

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
  birthDate: string;
  children: ChildEntry[];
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
  birthDate?: string;
  children?: ChildEntry[];
  messages: ChatMessage[];
};

export const COMPRESS_NOTE = 'thread.compressNote';
