import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { defaultSettings, loadSettings, saveSettings } from './settingsStore';
import type { AppSettings } from './types';

type SettingsContextValue = {
  ready: boolean;
  loadError: string | null;
  settings: AppSettings;
  saveSettings: (next: AppSettings) => Promise<void>;
};

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(defaultSettings);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    loadSettings()
      .then((value) => {
        if (active) setSettings(value);
      })
      .catch(() => {
        if (active) {
          setLoadError('Die gespeicherten Einstellungen konnten nicht gelesen werden.');
        }
      })
      .finally(() => {
        if (active) setReady(true);
      });

    return () => {
      active = false;
    };
  }, []);

  const persist = useCallback(async (next: AppSettings) => {
    const saved = await saveSettings(next);
    setSettings(saved);
  }, []);

  const value = useMemo(
    () => ({
      ready,
      loadError,
      settings,
      saveSettings: persist,
    }),
    [ready, loadError, settings, persist],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const value = useContext(SettingsContext);
  if (!value) {
    throw new Error('useSettings must be used within SettingsProvider');
  }
  return value;
}
