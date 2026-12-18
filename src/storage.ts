import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

import { createId, previewText } from './format';
import { tf } from './i18n';
import { normalizeBirthDate } from './dates';
import { normalizeChatAudio, normalizeChatOutput, type ChatAudioLanguage, type ChatOutputLanguage } from './languages';
import {
  normalizeBackgrounds,
  normalizeChildren,
  normalizeEntries,
  messageImagePaths,
  normalizeEvents,
  normalizeRelationship,
  relationshipSearchText,
  backgroundSearchText,
  type AvatarChoice,
  type BackgroundId,
  type ChatBackup,
  type ChatMessage,
  type ChatRecord,
  type ChatSummary,
  type ChildEntry,
  type ProfileEntry,
  type RelationshipId,
  type TranscriptRecord,
} from './types';

const TRANSCRIPT_KEY = 'vtt_transcripts';
const CHAT_INDEX_KEY = 'vtt_chat_index';
const MAX_TRANSCRIPTS = 10;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

function rootDir(): Directory {
  return new Directory(Paths.document, 'whatsmind');
}

function childDir(name: string): Directory {
  return new Directory(rootDir(), name);
}

function ensureLayout(): void {
  const root = rootDir();
  if (!root.exists) root.create({ intermediates: true, idempotent: true });
  for (const name of ['chats', 'images', 'backups']) {
    const dir = childDir(name);
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  }
}

function isFile(entry: Directory | File): entry is File {
  return entry instanceof File;
}

async function writeText(file: File, contents: string): Promise<void> {
  if (!file.parentDirectory.exists) {
    file.parentDirectory.create({ intermediates: true, idempotent: true });
  }
  if (!file.exists) file.create({ intermediates: true, overwrite: true });
  await file.write(contents);
}

function fileSize(uri: string): number | null {
  try {
    const file = new File(uri);
    if (!file.exists) return null;
    return file.info().size ?? null;
  } catch {
    return null;
  }
}

export function imageUri(imagePath: string | null): string | null {
  if (!imagePath) return null;
  const file = new File(childDir('images'), imagePath);
  return file.exists ? file.uri : null;
}

export async function compressedImageBase64(sourceUri: string): Promise<string> {
  const compressedUri = await compressUnderLimit(sourceUri);
  return new File(compressedUri).base64();
}

export async function readImageBase64(imagePath: string): Promise<string> {
  const file = new File(childDir('images'), imagePath);
  if (!file.exists) {
    throw new Error(tf('error.imageMissing'));
  }
  return file.base64();
}

export async function deleteStoredImage(imagePath: string | null): Promise<void> {
  if (!imagePath) return;
  const file = new File(childDir('images'), imagePath);
  if (file.exists) file.delete();
}

export async function storeCompressedImage(sourceUri: string): Promise<string> {
  ensureLayout();
  const compressedUri = await compressUnderLimit(sourceUri);
  const name = `${createId()}.jpg`;
  const destination = new File(childDir('images'), name);
  const source = new File(compressedUri);
  await source.copy(destination, { overwrite: true });
  const size = fileSize(destination.uri);
  if (size != null && size > MAX_IMAGE_BYTES) {
    if (destination.exists) destination.delete();
    throw new Error(tf('error.imageCompress'));
  }
  return name;
}

async function compressUnderLimit(uri: string): Promise<string> {
  const steps: { width?: number; compress: number }[] = [
    { compress: 0.75 },
    { width: 1600, compress: 0.65 },
    { width: 1280, compress: 0.55 },
    { width: 1024, compress: 0.5 },
    { width: 800, compress: 0.4 },
  ];

  let lastUri = uri;
  for (const step of steps) {
    const result = await manipulateAsync(
      uri,
      step.width ? [{ resize: { width: step.width } }] : [],
      { compress: step.compress, format: SaveFormat.JPEG },
    );
    lastUri = result.uri;
    const size = fileSize(result.uri);
    if (size != null && size <= MAX_IMAGE_BYTES) return result.uri;
  }

  const lastSize = fileSize(lastUri);
  if (lastSize != null && lastSize <= MAX_IMAGE_BYTES) return lastUri;
  throw new Error(tf('error.imageCompress'));
}

function transcriptsFile(): File {
  ensureLayout();
  return new File(rootDir(), 'transcripts.json');
}

function parseTranscripts(raw: string): TranscriptRecord[] {
  const parsed = JSON.parse(raw) as TranscriptRecord[];
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((item) => item && typeof item.text === 'string' && typeof item.id === 'string')
    .map((item) => ({
      ...item,
      ...(typeof item.rawText === 'string' && item.rawText.trim() ? { rawText: item.rawText } : { rawText: undefined }),
    }))
    .slice(0, MAX_TRANSCRIPTS);
}

export async function loadTranscripts(): Promise<TranscriptRecord[]> {
  try {
    const file = transcriptsFile();
    if (file.exists) return parseTranscripts(await file.text());
  } catch {
    // Die AsyncStorage-Kopie ist der Ersatz, wenn die Datei fehlt oder beschädigt ist.
  }

  const raw = await AsyncStorage.getItem(TRANSCRIPT_KEY);
  if (!raw) return [];
  try {
    return parseTranscripts(raw);
  } catch {
    return [];
  }
}

export async function saveTranscriptSnapshot(items: TranscriptRecord[]): Promise<void> {
  const json = JSON.stringify(items.slice(0, MAX_TRANSCRIPTS));
  await writeText(transcriptsFile(), json);
  await AsyncStorage.setItem(TRANSCRIPT_KEY, json);
}

export async function addTranscript(fileName: string, text: string, rawText?: string): Promise<TranscriptRecord[]> {
  const current = await loadTranscripts();
  const next: TranscriptRecord[] = [
    {
      id: createId(),
      createdAt: Date.now(),
      fileName,
      text,
      ...(rawText?.trim() ? { rawText } : {}),
    },
    ...current,
  ].slice(0, MAX_TRANSCRIPTS);
  const json = JSON.stringify(next);
  await writeText(transcriptsFile(), json);
  await AsyncStorage.setItem(TRANSCRIPT_KEY, json);
  return next;
}

function chatFile(id: string): File {
  return new File(childDir('chats'), `${id}.json`);
}

function backupDir(chatId: string): Directory {
  return new Directory(childDir('backups'), chatId);
}

function summaryFrom(record: ChatRecord): ChatSummary {
  const latest = [...record.messages]
    .reverse()
    .find((message) => message.role !== 'note' && (message.text.trim() || messageImagePaths(message).length));
  let preview = 'chat.emptyPreview';
  if (latest && messageImagePaths(latest).length && !latest.text.trim()) preview = 'chat.screenshot';
  else if (latest?.text.trim()) preview = previewText(latest.text);
  const haystack = [
    record.name,
    record.context,
    relationshipSearchText(normalizeRelationship(record.relationship)),
    ...normalizeBackgrounds(record.backgrounds).map((id) => backgroundSearchText(id)),
    ...normalizeEntries(record.facts).map((entry) => entry.text),
    ...normalizeEvents(record.events).map((entry) => `${entry.date ?? ''} ${entry.text}`),
    record.birthDate ?? '',
    ...normalizeChildren(record.children).flatMap((child) => [
      child.name,
      child.birthDate,
      child.age,
      child.fatherName,
      child.fatherRelation,
    ]),
    ...record.messages.flatMap((message) => [message.text, message.imageDescription ?? '']),
  ]
    .join('\n')
    .toLowerCase();
  return {
    id: record.id,
    name: record.name,
    context: record.context,
    relationship: normalizeRelationship(record.relationship),
    avatarPath: record.avatarPath ?? null,
    updatedAt: record.updatedAt,
    preview,
    pinned: Boolean(record.pinned),
    pinnedAt: record.pinnedAt ?? null,
    haystack,
  };
}

function sortSummaries(items: ChatSummary[]): ChatSummary[] {
  return [...items].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.pinned && b.pinned) return (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0);
    return b.updatedAt - a.updatedAt;
  });
}

async function readChatFile(file: File): Promise<ChatRecord | null> {
  try {
    const parsed = JSON.parse(await file.text()) as ChatRecord;
    if (!parsed?.id || typeof parsed.name !== 'string' || !Array.isArray(parsed.messages)) return null;
    return {
      ...parsed,
      context: parsed.context ?? '',
      relationship: normalizeRelationship(parsed.relationship),
      backgrounds: normalizeBackgrounds(parsed.backgrounds),
      facts: normalizeEntries(parsed.facts),
      events: normalizeEvents(parsed.events),
      birthDate: normalizeBirthDate(typeof parsed.birthDate === 'string' ? parsed.birthDate : ''),
      children: normalizeChildren(parsed.children),
      avatarPath: typeof parsed.avatarPath === 'string' && parsed.avatarPath ? parsed.avatarPath : null,
      memoAudioLanguage: normalizeChatAudio(parsed.memoAudioLanguage),
      memoOutputLanguage: normalizeChatOutput(parsed.memoOutputLanguage),
      pinned: Boolean(parsed.pinned),
      pinnedAt: typeof parsed.pinnedAt === 'number' ? parsed.pinnedAt : null,
    };
  } catch {
    return null;
  }
}

export async function loadChatIndex(): Promise<ChatSummary[]> {
  ensureLayout();
  const dir = childDir('chats');
  const summaries: ChatSummary[] = [];
  if (dir.exists) {
    for (const entry of dir.list()) {
      if (!isFile(entry) || !entry.name.endsWith('.json')) continue;
      const record = await readChatFile(entry);
      if (record) summaries.push(summaryFrom(record));
    }
  }
  const sorted = sortSummaries(summaries);
  const stored = sorted.map(({ haystack, ...summary }) => summary);
  await AsyncStorage.setItem(CHAT_INDEX_KEY, JSON.stringify(stored));
  return sorted;
}

export async function loadChat(id: string): Promise<ChatRecord | null> {
  ensureLayout();
  const file = chatFile(id);
  if (!file.exists) return null;
  return readChatFile(file);
}

export async function saveChat(
  record: ChatRecord,
  options?: { touch?: boolean },
): Promise<ChatSummary[]> {
  ensureLayout();
  const next: ChatRecord = {
    ...record,
    relationship: normalizeRelationship(record.relationship),
    backgrounds: normalizeBackgrounds(record.backgrounds),
    facts: normalizeEntries(record.facts),
    events: normalizeEvents(record.events),
    birthDate: normalizeBirthDate(record.birthDate ?? ''),
    children: normalizeChildren(record.children),
    avatarPath: typeof record.avatarPath === 'string' && record.avatarPath ? record.avatarPath : null,
    memoAudioLanguage: normalizeChatAudio(record.memoAudioLanguage),
    memoOutputLanguage: normalizeChatOutput(record.memoOutputLanguage),
    pinned: Boolean(record.pinned),
    pinnedAt: record.pinnedAt ?? null,
    updatedAt: options?.touch === false ? record.updatedAt : Date.now(),
  };
  await writeText(chatFile(next.id), JSON.stringify(next));
  return loadChatIndex();
}

export async function setChatPinned(id: string, pinned: boolean): Promise<ChatSummary[]> {
  const record = await loadChat(id);
  if (!record) return loadChatIndex();
  return saveChat(
    { ...record, pinned, pinnedAt: pinned ? Date.now() : null },
    { touch: false },
  );
}

export async function resolveAvatar(current: string | null, choice: AvatarChoice): Promise<string | null> {
  if (choice.action === 'keep') return current;
  if (choice.action === 'remove') {
    await deleteStoredImage(current);
    return null;
  }
  const next = await storeCompressedImage(choice.uri);
  if (current && current !== next) await deleteStoredImage(current);
  return next;
}

export async function createChat(
  name: string,
  context: string,
  relationship: RelationshipId = 'unspecified',
  backgrounds: BackgroundId[] = [],
  facts: ProfileEntry[] = [],
  events: ProfileEntry[] = [],
  avatar: AvatarChoice = { action: 'keep' },
  memoAudioLanguage: ChatAudioLanguage = 'global',
  memoOutputLanguage: ChatOutputLanguage = 'default',
  birthDate = '',
  children: ChildEntry[] = [],
): Promise<ChatRecord> {
  const now = Date.now();
  const avatarPath = await resolveAvatar(null, avatar);
  const record: ChatRecord = {
    id: createId(),
    name: name.trim(),
    context: context.trim(),
    relationship: normalizeRelationship(relationship),
    backgrounds: normalizeBackgrounds(backgrounds),
    facts: normalizeEntries(facts),
    events: normalizeEvents(events),
    birthDate: normalizeBirthDate(birthDate),
    children: normalizeChildren(children),
    avatarPath,
    memoAudioLanguage: normalizeChatAudio(memoAudioLanguage),
    memoOutputLanguage: normalizeChatOutput(memoOutputLanguage),
    createdAt: now,
    updatedAt: now,
    pinned: false,
    pinnedAt: null,
    messages: [],
  };
  await saveChat(record);
  return record;
}

function collectImagePaths(messages: ChatMessage[]): string[] {
  return messages.flatMap((message) => messageImagePaths(message));
}

export async function deleteChat(id: string): Promise<void> {
  ensureLayout();
  const record = await loadChat(id);
  const imagePaths = new Set<string>(record ? collectImagePaths(record.messages) : []);
  if (record?.avatarPath) imagePaths.add(record.avatarPath);
  const backups = backupDir(id);
  if (backups.exists) {
    for (const entry of backups.list()) {
      if (!isFile(entry)) continue;
      try {
        const backup = JSON.parse(await entry.text()) as ChatBackup;
        for (const path of collectImagePaths(backup.messages ?? [])) imagePaths.add(path);
      } catch {
        // Eine beschädigte Backup-Datei wird trotzdem mit dem Ordner entfernt.
      }
      entry.delete();
    }
    backups.delete();
  }
  for (const path of imagePaths) await deleteStoredImage(path);
  const file = chatFile(id);
  if (file.exists) file.delete();
  await loadChatIndex();
}

export async function createBackup(record: ChatRecord): Promise<ChatBackup> {
  ensureLayout();
  const backup: ChatBackup = {
    id: createId(),
    chatId: record.id,
    createdAt: Date.now(),
    context: record.context,
    relationship: normalizeRelationship(record.relationship),
    backgrounds: normalizeBackgrounds(record.backgrounds),
    facts: normalizeEntries(record.facts),
    events: normalizeEvents(record.events),
    birthDate: normalizeBirthDate(record.birthDate ?? ''),
    children: normalizeChildren(record.children),
    messages: record.messages,
  };
  const dir = backupDir(record.id);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  await writeText(new File(dir, `${backup.id}.json`), JSON.stringify(backup));
  return backup;
}

export async function listBackups(chatId: string): Promise<ChatBackup[]> {
  ensureLayout();
  const dir = backupDir(chatId);
  if (!dir.exists) return [];
  const backups: ChatBackup[] = [];
  for (const entry of dir.list()) {
    if (!isFile(entry) || !entry.name.endsWith('.json')) continue;
    try {
      const parsed = JSON.parse(await entry.text()) as ChatBackup;
      if (parsed?.id && Array.isArray(parsed.messages)) backups.push(parsed);
    } catch {
      // Überspringe unlesbare Dateien.
    }
  }
  backups.sort((a, b) => b.createdAt - a.createdAt);
  return backups;
}

export async function loadBackup(chatId: string, backupId: string): Promise<ChatBackup | null> {
  const file = new File(backupDir(chatId), `${backupId}.json`);
  if (!file.exists) return null;
  try {
    const parsed = JSON.parse(await file.text()) as ChatBackup;
    if (!parsed?.id || !Array.isArray(parsed.messages)) return null;
    return parsed;
  } catch {
    return null;
  }
}
