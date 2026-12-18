export type ProviderId = 'groq' | 'openai';

export type AppSettings = {
  groqApiKey: string;
  openaiApiKey: string;
  provider: ProviderId;
  writingStyle: string;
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
  return RELATIONSHIPS.find((item) => item.id === id)?.label ?? 'Sonstiges / Keine Angabe';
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

export type ChatRecord = {
  id: string;
  name: string;
  context: string;
  relationship: RelationshipId;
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
  messages: ChatMessage[];
};

export const COMPRESS_NOTE =
  'Chat wurde komprimiert und als Backup gesichert. Du kannst hier direkt weitermachen!';
