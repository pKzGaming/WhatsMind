import Constants from 'expo-constants';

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
  return Constants.expoConfig?.version ?? '1.0.0';
}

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
    throw new Error('Die Update-Prüfung ist fehlgeschlagen.');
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
