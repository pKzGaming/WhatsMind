import AsyncStorage from '@react-native-async-storage/async-storage';

const THEME_KEY = 'whatsmind_theme';
const LOCK_KEY = 'whatsmind_app_lock';
const LANGUAGE_KEY = 'whatsmind_app_language';
const LAST_BACKUP_KEY = 'whatsmind_last_backup';

export type ThemeMode = 'light' | 'dark' | 'system';
export type AppLanguagePreference = 'system' | 'de' | 'en';

export async function loadThemeMode(): Promise<ThemeMode> {
  const value = await AsyncStorage.getItem(THEME_KEY);
  if (value === 'light' || value === 'dark' || value === 'system') return value;
  return 'system';
}

export async function saveThemeMode(mode: ThemeMode): Promise<void> {
  await AsyncStorage.setItem(THEME_KEY, mode);
}

export async function loadAppLock(): Promise<boolean> {
  return (await AsyncStorage.getItem(LOCK_KEY)) === '1';
}

export async function saveAppLock(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(LOCK_KEY, enabled ? '1' : '0');
}

export async function loadAppLanguage(): Promise<AppLanguagePreference> {
  const value = await AsyncStorage.getItem(LANGUAGE_KEY);
  if (value === 'de' || value === 'en' || value === 'system') return value;
  return 'system';
}

export async function saveAppLanguage(preference: AppLanguagePreference): Promise<void> {
  await AsyncStorage.setItem(LANGUAGE_KEY, preference);
}

export async function loadLastBackupDate(): Promise<string> {
  const value = await AsyncStorage.getItem(LAST_BACKUP_KEY);
  return value && /^\d{2}\.\d{2}\.\d{4}$/.test(value) ? value : '';
}

export async function saveLastBackupDate(date = new Date()): Promise<string> {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const stamp = `${day}.${month}.${date.getFullYear()}`;
  await AsyncStorage.setItem(LAST_BACKUP_KEY, stamp);
  return stamp;
}
