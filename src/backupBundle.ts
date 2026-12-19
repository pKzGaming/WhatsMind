import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { tf } from './i18n';
import { loadSettings, saveSettings } from './settingsStore';
import { loadTranscripts, saveTranscriptSnapshot } from './storage';
import { messageImagePaths, type ChatBackup, type ChatRecord, type TranscriptRecord } from './types';

type BackupProfile = {
  profileName: string;
  whatsappName: string;
  profileBirthDate?: string;
};

type BackupBundle = {
  app: 'WhatsMind';
  format: 1;
  exportedAt: number;
  transcripts: TranscriptRecord[];
  chats: ChatRecord[];
  backups: ChatBackup[];
  images: Record<string, string>;
  profile?: BackupProfile;
  keys?: {
    groqApiKey?: string;
    openaiApiKey?: string;
    geminiApiKey?: string;
  };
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
      for (const path of messageImagePaths(message ?? {})) names.add(path);
    }
  }
  for (const backup of backups) {
    for (const message of backup.messages ?? []) {
      for (const path of messageImagePaths(message)) names.add(path);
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

  const settings = await loadSettings();
  const bundle: BackupBundle = {
    app: 'WhatsMind',
    format: 1,
    exportedAt: Date.now(),
    transcripts: await loadTranscripts(),
    chats,
    backups,
    images,
    profile: {
      profileName: settings.profileName,
      whatsappName: settings.whatsappName,
      profileBirthDate: settings.profileBirthDate,
    },
    keys: {
      groqApiKey: settings.groqApiKey,
      openaiApiKey: settings.openaiApiKey,
      geminiApiKey: settings.geminiApiKey,
    },
  };

  const cache = new Directory(Paths.cache, 'whatsmind');
  if (!cache.exists) cache.create({ intermediates: true, idempotent: true });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const file = new File(cache, `WhatsMind-Backup-${stamp}.json`);
  if (!file.exists) file.create({ overwrite: true });
  await file.write(JSON.stringify(bundle));

  if (!(await Sharing.isAvailableAsync())) {
    throw new Error(tf('error.shareUnavailable'));
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/json',
    dialogTitle: 'WhatsMind-Backup speichern',
    UTI: 'public.json',
  });
}

function assertBundle(value: unknown): BackupBundle {
  if (!value || typeof value !== 'object') {
    throw new Error(tf('error.notBackup'));
  }
  const bundle = value as Partial<BackupBundle>;
  if (bundle.app !== 'WhatsMind' || bundle.format !== 1) {
    throw new Error(tf('error.notBackup'));
  }
  if (!Array.isArray(bundle.chats) || !Array.isArray(bundle.transcripts) || !Array.isArray(bundle.backups)) {
    throw new Error(tf('error.backupIncomplete'));
  }
  return {
    app: 'WhatsMind',
    format: 1,
    exportedAt: typeof bundle.exportedAt === 'number' ? bundle.exportedAt : Date.now(),
    transcripts: bundle.transcripts,
    chats: bundle.chats,
    backups: bundle.backups,
    images: bundle.images && typeof bundle.images === 'object' ? bundle.images : {},
    profile: normalizeProfile(bundle.profile),
  };
}

function normalizeProfile(value: unknown): BackupProfile | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const profile = value as Partial<BackupProfile>;
  return {
    profileName: typeof profile.profileName === 'string' ? profile.profileName : '',
    whatsappName: typeof profile.whatsappName === 'string' ? profile.whatsappName : '',
    profileBirthDate: typeof profile.profileBirthDate === 'string' ? profile.profileBirthDate : undefined,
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
  if (bundle.profile || bundle.keys) {
    const settings = await loadSettings();
    await saveSettings({
      ...settings,
      profileName: bundle.profile?.profileName ?? settings.profileName,
      whatsappName: bundle.profile?.whatsappName ?? settings.whatsappName,
      profileBirthDate:
        typeof bundle.profile?.profileBirthDate === 'string'
          ? bundle.profile.profileBirthDate
          : settings.profileBirthDate,
      groqApiKey: bundle.keys?.groqApiKey?.trim() || settings.groqApiKey,
      openaiApiKey: bundle.keys?.openaiApiKey?.trim() || settings.openaiApiKey,
      geminiApiKey: bundle.keys?.geminiApiKey?.trim() || settings.geminiApiKey,
    });
  }
}
