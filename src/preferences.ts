import AsyncStorage from '@react-native-async-storage/async-storage';

const THEME_KEY = 'whatsmind_theme';
const LOCK_KEY = 'whatsmind_app_lock';

export type ThemeMode = 'light' | 'dark' | 'system';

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
