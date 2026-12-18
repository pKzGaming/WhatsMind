import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { loadTranscripts, saveTranscriptSnapshot } from './storage';
import type { ChatBackup, ChatRecord, TranscriptRecord } from './types';

type BackupBundle = {
  app: 'WhatsMind';
  format: 1;
  exportedAt: number;
  transcripts: TranscriptRecord[];
  chats: ChatRecord[];
  backups: ChatBackup[];
  images: Record<string, string>;
};

function rootDir(): Directory {
  return new Directory(Paths.document, 'whatsmind');
}

function isFile(entry: Directory | File): entry is File {
  return entry instanceof File;
}

async function readJsonFiles<T>(dir: Directory): Promise<T[]> {
  if (!dir.exists) return [];
  const items: T[] = [];
  for (const entry of dir.list()) {
    if (!isFile(entry) || !entry.name.endsWith('.json')) continue;
    try {
      items.push(JSON.parse(await entry.text()) as T);
    } catch {
      // Beschädigte Dateien bleiben beim Export außen vor.
    }
  }
  return items;
}

async function readBackups(): Promise<ChatBackup[]> {
  const root = new Directory(rootDir(), 'backups');
  if (!root.exists) return [];
  const backups: ChatBackup[] = [];
  for (const entry of root.list()) {
    if (isFile(entry)) continue;
    backups.push(...(await readJsonFiles<ChatBackup>(entry)));
  }
  return backups;
}

function collectImageNames(chats: ChatRecord[], backups: ChatBackup[]): string[] {
  const names = new Set<string>();
  for (const chat of chats) {
    if (chat.avatarPath) names.add(chat.avatarPath);
    for (const message of chat.messages ?? []) {
      if (message?.imagePath) names.add(message.imagePath);
    }
  }
  for (const backup of backups) {
    for (const message of backup.messages ?? []) {
      if (message.imagePath) names.add(message.imagePath);
    }
  }
  return [...names];
}

export async function exportBackup(): Promise<void> {
  const chats = await readJsonFiles<ChatRecord>(new Directory(rootDir(), 'chats'));
  const backups = await readBackups();
  const images: Record<string, string> = {};
  for (const name of collectImageNames(chats, backups)) {
    const file = new File(new Directory(rootDir(), 'images'), name);
    if (file.exists) images[name] = await file.base64();
  }

  const bundle: BackupBundle = {
    app: 'WhatsMind',
    format: 1,
    exportedAt: Date.now(),
    transcripts: await loadTranscripts(),
    chats,
    backups,
    images,
  };

  const cache = new Directory(Paths.cache, 'whatsmind');
  if (!cache.exists) cache.create({ intermediates: true, idempotent: true });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const file = new File(cache, `WhatsMind-Backup-${stamp}.json`);
  if (!file.exists) file.create({ overwrite: true });
  await file.write(JSON.stringify(bundle));

  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Teilen ist auf diesem Gerät nicht verfügbar.');
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/json',
    dialogTitle: 'WhatsMind-Backup speichern',
    UTI: 'public.json',
  });
}

function assertBundle(value: unknown): BackupBundle {
  if (!value || typeof value !== 'object') {
    throw new Error('Die Datei ist kein WhatsMind-Backup.');
  }
  const bundle = value as Partial<BackupBundle>;
  if (bundle.app !== 'WhatsMind' || bundle.format !== 1) {
    throw new Error('Die Datei ist kein WhatsMind-Backup.');
  }
  if (!Array.isArray(bundle.chats) || !Array.isArray(bundle.transcripts) || !Array.isArray(bundle.backups)) {
    throw new Error('Das Backup ist unvollständig.');
  }
  return {
    app: 'WhatsMind',
    format: 1,
    exportedAt: typeof bundle.exportedAt === 'number' ? bundle.exportedAt : Date.now(),
    transcripts: bundle.transcripts,
    chats: bundle.chats,
    backups: bundle.backups,
    images: bundle.images && typeof bundle.images === 'object' ? bundle.images : {},
  };
}

function clearDir(dir: Directory): void {
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
    return;
  }
  for (const entry of [...dir.list()]) entry.delete();
}

export async function importBackup(uri: string): Promise<void> {
  const bundle = assertBundle(JSON.parse(await new File(uri).text()));
  const root = rootDir();
  if (!root.exists) root.create({ intermediates: true, idempotent: true });
  const chatsDir = new Directory(root, 'chats');
  const imagesDir = new Directory(root, 'images');
  const backupsDir = new Directory(root, 'backups');
  clearDir(chatsDir);
  clearDir(imagesDir);
  clearDir(backupsDir);

  for (const [name, base64] of Object.entries(bundle.images)) {
    if (!name || name.includes('/') || name.includes('\\')) continue;
    const file = new File(imagesDir, name);
    if (!file.exists) file.create({ overwrite: true });
    await file.write(base64, { encoding: 'base64' });
  }

  for (const chat of bundle.chats) {
    if (!chat?.id) continue;
    const file = new File(chatsDir, `${chat.id}.json`);
    if (!file.exists) file.create({ overwrite: true });
    await file.write(JSON.stringify(chat));
  }

  for (const backup of bundle.backups) {
    if (!backup?.id || !backup.chatId) continue;
    const dir = new Directory(backupsDir, backup.chatId);
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const file = new File(dir, `${backup.id}.json`);
    if (!file.exists) file.create({ overwrite: true });
    await file.write(JSON.stringify(backup));
  }

  await saveTranscriptSnapshot(bundle.transcripts);
}
