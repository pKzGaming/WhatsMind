import * as FileSystem from 'expo-file-system/legacy';
import { unzip } from 'react-native-zip-archive';

import { extensionOf } from './audio';
import { tf } from './i18n';

const SKIPPED_MEDIA = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.mp4']);
const AUDIO_EXTENSIONS = new Set(['.opus', '.ogg', '.m4a']);
const HEADER =
  /^\[?(\d{1,4}[./]\d{1,2}[./]\d{1,4}),\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AaPp][Mm])?)\]?(?:\s[-–—]\s|\s)([\s\S]+)$/;
const AUDIO_NAME = /([^\s\\/]+\.(?:opus|ogg|m4a))/i;

export const MODEL_MESSAGE_LIMIT = 150;
export const VISIBLE_MESSAGE_LIMIT = 12;

export type WhatsAppMessage = {
  stamp: string;
  sender: string;
  text: string;
  audioName: string | null;
};

export type ExportAudio = {
  name: string;
  uri: string;
  mimeType: string;
};

export type WhatsAppExport = {
  messages: WhatsAppMessage[];
  audios: ExportAudio[];
};

export function isWhatsAppExport(mimeType: string, name: string): boolean {
  const mime = mimeType.toLowerCase().split(';')[0].trim();
  const ext = extensionOf(name);
  if (ext === '.txt' || ext === '.zip') return true;
  return mime === 'text/plain' || mime === 'application/zip' || mime === 'application/x-zip-compressed';
}

export function looksLikeWhatsAppChat(text: string): boolean {
  let hits = 0;
  for (const line of text.split(/\r?\n/)) {
    if (HEADER.test(normalizeExportText(line))) hits += 1;
    if (hits >= 3) return true;
  }
  return false;
}

export function parseWhatsAppChat(text: string): WhatsAppMessage[] {
  const messages: WhatsAppMessage[] = [];
  let current: WhatsAppMessage | null = null;
  for (const rawLine of normalizeExportText(text).split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    const header = HEADER.exec(line.trim());
    if (header) {
      const senderSplit = splitSender(header[3]);
      if (current) messages.push(current);
      if (!senderSplit) {
        current = null;
        continue;
      }
      current = {
        stamp: `${header[1]}, ${header[2]}`,
        sender: senderSplit.sender,
        text: senderSplit.text.trim(),
        audioName: audioNameIn(senderSplit.text),
      };
      continue;
    }
    if (current && line.trim()) {
      current.text = `${current.text}\n${line.trim()}`.trim();
      current.audioName = current.audioName ?? audioNameIn(line);
    }
  }
  if (current) messages.push(current);
  return messages.filter((message) => message.text.trim() || message.audioName);
}

export function formatVisibleHistory(messages: WhatsAppMessage[]): string {
  return messages
    .slice(-VISIBLE_MESSAGE_LIMIT)
    .map((message) => `${message.stamp} · ${message.sender}: ${message.text.trim()}`)
    .join('\n\n');
}

export function historyForModel(messages: WhatsAppMessage[], limit = MODEL_MESSAGE_LIMIT): string {
  return messages
    .slice(-limit)
    .map((message) => {
      const body = message.text.trim();
      const clipped = body.length > 600 ? `${body.slice(0, 600)}…` : body;
      return `[${message.stamp}] ${message.sender}: ${clipped}`;
    })
    .join('\n');
}

export function applyAudioTranscripts(
  messages: WhatsAppMessage[],
  transcripts: { name: string; text: string }[],
): WhatsAppMessage[] {
  const byName = new Map(transcripts.map((item) => [item.name.toLowerCase(), item.text.trim()]));
  return messages.map((message) => {
    if (!message.audioName) return message;
    const spoken = byName.get(message.audioName.toLowerCase());
    if (!spoken) return message;
    return { ...message, text: spoken };
  });
}

export function contextWithSummary(context: string, summary: string, english: boolean): string {
  const marker = english ? 'Current conversation:' : 'Aktuelle Gesprächslage:';
  const markers = ['Aktuelle Gesprächslage:', 'Current conversation:'];
  let base = context.trim();
  for (const item of markers) {
    const index = base.indexOf(item);
    if (index >= 0) base = base.slice(0, index).trim();
  }
  const block = `${marker}\n${summary.trim()}`;
  return base ? `${base}\n\n${block}` : block;
}

export async function assertSharedFile(uri: string): Promise<void> {
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists) throw new Error(tf('import.missing'));
}

export async function copyExportToCache(uri: string, name: string): Promise<string> {
  await assertSharedFile(uri);
  const cache = FileSystem.cacheDirectory;
  if (!cache) throw new Error(tf('import.failed'));
  const ext = extensionOf(name) || '.txt';
  const target = `${cache}whatsmind-export-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
  await FileSystem.copyAsync({ from: uri, to: target });
  return target;
}

export async function readWhatsAppExport(uri: string, name: string): Promise<WhatsAppExport> {
  await assertSharedFile(uri);
  if (extensionOf(name) === '.zip' || uri.toLowerCase().includes('.zip')) {
    return readZipExport(uri);
  }
  const text = await FileSystem.readAsStringAsync(uri);
  return { messages: parseWhatsAppChat(text), audios: [] };
}

export async function discardImportFolder(): Promise<void> {
  const cache = FileSystem.cacheDirectory;
  if (!cache) return;
  await FileSystem.deleteAsync(`${cache}wa_import`, { idempotent: true }).catch(() => undefined);
}

export async function discardExportFiles(uris: string[]): Promise<void> {
  await Promise.all(uris.map((uri) => FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined)));
}

function normalizeExportText(text: string): string {
  return text.replace(/\u202f/g, ' ').replace(/\u00a0/g, ' ').replace(/^\uFEFF/, '');
}

function splitSender(value: string): { sender: string; text: string } | null {
  const index = value.indexOf(': ');
  if (index <= 0 || index > 80) return null;
  const sender = value.slice(0, index).trim();
  if (!sender) return null;
  return { sender, text: value.slice(index + 2) };
}

function audioNameIn(text: string): string | null {
  const match = AUDIO_NAME.exec(text);
  return match ? match[1] : null;
}

function baseName(path: string): string {
  const parts = path.split(/[/\\]/);
  return parts[parts.length - 1] || path;
}

function audioRank(name: string): string {
  const base = baseName(name).toLowerCase();
  const digits = base.match(/\d{8}/)?.[0] ?? base.match(/\d{6,}/)?.[0] ?? '';
  return `${digits}-${base}`;
}

function mimeForAudio(name: string): string {
  const ext = extensionOf(name);
  if (ext === '.m4a') return 'audio/mp4';
  return 'audio/ogg';
}

function nativePath(uri: string): string {
  const decoded = decodeURI(uri);
  return decoded.startsWith('file://') ? decoded.slice('file://'.length) : decoded;
}

function fileUri(path: string): string {
  return path.startsWith('file://') ? path : `file://${path}`;
}

async function listFiles(dir: string): Promise<string[]> {
  const names = await FileSystem.readDirectoryAsync(dir);
  const files: string[] = [];
  for (const name of names) {
    const path = `${dir.replace(/\/$/, '')}/${name}`;
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) continue;
    if (info.isDirectory) files.push(...(await listFiles(path)));
    else files.push(path);
  }
  return files;
}

async function readZipExport(uri: string): Promise<WhatsAppExport> {
  await assertSharedFile(uri);
  const cache = FileSystem.cacheDirectory;
  if (!cache) throw new Error(tf('import.failed'));
  const folder = `${cache}wa_import`;
  await FileSystem.deleteAsync(folder, { idempotent: true }).catch(() => undefined);
  await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
  await unzip(nativePath(uri), nativePath(folder));
  const files = await listFiles(folder);
  const texts: { uri: string; size: number }[] = [];
  const audios: { uri: string; name: string }[] = [];
  for (const path of files) {
    const name = baseName(path);
    const ext = extensionOf(name);
    if (SKIPPED_MEDIA.has(ext)) continue;
    if (ext === '.txt') {
      const info = await FileSystem.getInfoAsync(path);
      texts.push({ uri: path, size: info.exists && 'size' in info ? info.size : 0 });
    } else if (AUDIO_EXTENSIONS.has(ext)) {
      const info = await FileSystem.getInfoAsync(path);
      if (info.exists && info.size > 25 * 1024 * 1024) continue;
      audios.push({ uri: path, name });
    }
  }
  if (!texts.length) throw new Error(tf('import.noTxt'));
  texts.sort((left, right) => right.size - left.size);
  const chatText = await FileSystem.readAsStringAsync(texts[0].uri);
  const newest = [...audios].sort((left, right) => audioRank(left.name).localeCompare(audioRank(right.name))).slice(-3);
  return {
    messages: parseWhatsAppChat(chatText),
    audios: newest.map((file) => ({
      name: file.name,
      uri: fileUri(file.uri),
      mimeType: mimeForAudio(file.name),
    })),
  };
}
