import Constants from 'expo-constants';

import { tf } from './i18n';

export type ReleaseInfo = {
  version: string;
  notes: string;
  apkUrl: string | null;
  pageUrl: string;
};

type GithubAsset = {
  name?: string;
  browser_download_url?: string;
};

type GithubRelease = {
  tag_name?: string;
  body?: string;
  html_url?: string;
  assets?: GithubAsset[];
};

export function installedVersion(): string {
  const extra = Constants.expoConfig?.extra as { appVersion?: string } | undefined;
  return extra?.appVersion?.trim() || Constants.expoConfig?.version || '1.3.1';
}

export function formatVersion(version: string): string {
  const clean = version.trim().replace(/^v/i, '');
  return clean ? `v${clean}` : 'v1.3.1';
}

export type ChangelogEntry = {
  version: string;
  notes: string[];
};

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '1.3.1',
    notes: ['notes.131.1'],
  },
  {
    version: '1.3.0',
    notes: ['notes.130.1', 'notes.130.2', 'notes.130.3'],
  },
  {
    version: '1.2.3',
    notes: ['notes.123.1', 'notes.123.2'],
  },
  {
    version: '1.2.2',
    notes: ['notes.122.1', 'notes.122.2'],
  },
  {
    version: '1.2.1',
    notes: ['notes.121.1', 'notes.121.2', 'notes.121.3'],
  },
  {
    version: '1.2.0',
    notes: ['notes.120.1', 'notes.120.2', 'notes.120.3', 'notes.120.4'],
  },
  {
    version: '1.1.2',
    notes: ['notes.112.1'],
  },
  {
    version: '1.1.1',
    notes: ['notes.111.1', 'notes.111.2', 'notes.111.3'],
  },
  {
    version: '1.1.0',
    notes: ['notes.102.1', 'notes.102.2', 'notes.102.3'],
  },
  {
    version: '1.0.1',
    notes: ['notes.101.1', 'notes.101.2', 'notes.101.3', 'notes.101.4', 'notes.101.5'],
  },
  {
    version: '1.0.0',
    notes: ['notes.100.1'],
  },
];

export function githubRepo(): string {
  const extra = Constants.expoConfig?.extra as { githubRepo?: string } | undefined;
  return extra?.githubRepo?.trim() || 'pKzGaming/WhatsMind';
}

function versionParts(value: string): number[] {
  return value
    .trim()
    .replace(/^v/i, '')
    .split('.')
    .map((part) => {
      const match = /^(\d+)/.exec(part);
      return match ? Number(match[1]) : 0;
    });
}

export function isNewerVersion(remote: string, local: string): boolean {
  const left = versionParts(remote);
  const right = versionParts(local);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff > 0) return true;
    if (diff < 0) return false;
  }
  return false;
}

export async function findNewerRelease(): Promise<ReleaseInfo | null> {
  const repo = githubRepo();
  const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'WhatsMind',
    },
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(tf('settings.updateFailed'));
  }

  const data = (await response.json()) as GithubRelease;
  const tag = data.tag_name ?? '';
  if (!tag || !isNewerVersion(tag, installedVersion())) return null;

  const apk = (data.assets ?? []).find((asset) => {
    const name = `${asset.name ?? ''} ${asset.browser_download_url ?? ''}`.toLowerCase();
    return name.endsWith('.apk');
  });

  return {
    version: tag.replace(/^v/i, ''),
    notes: data.body?.trim() ?? '',
    apkUrl: apk?.browser_download_url ?? null,
    pageUrl: data.html_url ?? `https://github.com/${repo}/releases/latest`,
  };
}
