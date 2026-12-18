import * as FileSystem from 'expo-file-system/legacy';

import { tf } from './i18n';
import type { LocalAudio, UploadPart } from './types';

export const AUDIO_DOCUMENT_TYPES = ['audio/*', 'application/ogg'] as const;

const MAX_BYTES = 25 * 1024 * 1024;

const EXTENSION_MIME: Record<string, string> = {
  '.opus': 'audio/ogg',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
};

function cacheExtension(name: string, uri: string): string {
  const fromUri = extensionOf(uri.split('?')[0]);
  const fromName = extensionOf(name);
  if (fromUri === '.opus' || fromName === '.opus') return '.ogg';
  return fromName || fromUri || '.m4a';
}

export async function discardCachedAudio(files: LocalAudio[]): Promise<void> {
  await Promise.all(
    files.map((file) => FileSystem.deleteAsync(file.uri, { idempotent: true }).catch(() => undefined)),
  );
}

export async function copyAudioToCache(file: LocalAudio): Promise<LocalAudio> {
  const cache = FileSystem.cacheDirectory;
  if (!cache) return file;
  const extension = cacheExtension(file.name, file.uri);
  const target = `${cache}whatsmind-attach-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${extension}`;
  await FileSystem.copyAsync({ from: file.uri, to: target });
  const name = extensionOf(file.name) === '.opus' ? `${file.name.replace(/\.[a-z0-9]+$/i, '')}.ogg` : file.name;
  return { ...file, uri: target, name: name || `sprachnachricht${extension}` };
}

export function extensionOf(name: string): string {
  const match = /\.[a-z0-9]+$/i.exec(name.trim());
  return match ? match[0].toLowerCase() : '';
}

export function isSharedImage(mimeType: string, name: string): boolean {
  const mime = mimeType.toLowerCase();
  if (mime.startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif|heic|heif)$/i.test(name);
}

export function isSharedAudio(mimeType: string, name: string): boolean {
  const mime = mimeType.toLowerCase();
  if (mime.startsWith('audio/') || mime === 'application/ogg') return true;
  return /\.(opus|ogg|mp3|m4a)$/i.test(name);
}

export function guessName(mimeType: string | null | undefined): string {
  const mime = (mimeType ?? '').split(';')[0].trim().toLowerCase();
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'sprachnachricht.mp3';
  if (mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac')) {
    return 'sprachnachricht.m4a';
  }
  return 'sprachnachricht.ogg';
}

export function formatBytes(size: number | null): string | null {
  if (size == null || Number.isNaN(size) || size < 0) return null;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function describeAudio(file: LocalAudio): string {
  const size = formatBytes(file.size);
  return size ? `${file.name} · ${size}` : file.name;
}

function baseName(name: string): string {
  const stripped = name.replace(/\.[a-z0-9]+$/i, '').trim();
  return stripped || 'sprachnachricht';
}

export function toUploadPart(file: LocalAudio): UploadPart {
  if (file.size != null && file.size > MAX_BYTES) {
    throw new Error(tf('error.audioTooBig'));
  }

  const extension = extensionOf(file.name);
  if (extension && EXTENSION_MIME[extension]) {
    const name = extension === '.opus' ? `${baseName(file.name)}.ogg` : file.name;
    return {
      uri: file.uri,
      name,
      mimeType: EXTENSION_MIME[extension],
    };
  }

  const mime = file.mimeType.split(';')[0].trim().toLowerCase();
  if (mime === 'audio/opus' || mime === 'audio/ogg' || mime === 'application/ogg') {
    return { uri: file.uri, name: `${baseName(file.name)}.ogg`, mimeType: 'audio/ogg' };
  }
  if (mime === 'audio/mpeg' || mime === 'audio/mp3') {
    return { uri: file.uri, name: `${baseName(file.name)}.mp3`, mimeType: 'audio/mpeg' };
  }
  if (
    mime === 'audio/mp4' ||
    mime === 'audio/m4a' ||
    mime === 'audio/x-m4a' ||
    mime === 'audio/aac'
  ) {
    return { uri: file.uri, name: `${baseName(file.name)}.m4a`, mimeType: 'audio/mp4' };
  }

  throw new Error(tf('error.audioFormat'));
}
