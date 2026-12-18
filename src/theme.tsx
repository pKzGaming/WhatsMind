import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useColorScheme } from 'react-native';

import { loadThemeMode, saveThemeMode, type ThemeMode } from './preferences';

export type Palette = {
  background: string;
  ink: string;
  muted: string;
  card: string;
  line: string;
  accent: string;
  accentPressed: string;
  accentSoft: string;
  warningBg: string;
  warningInk: string;
  dangerBg: string;
  danger: string;
  white: string;
  pin: string;
  bubbleMine: string;
};

export const lightColors: Palette = {
  background: '#F5F7FA',
  ink: '#0F1115',
  muted: '#5E6772',
  card: '#FFFFFF',
  line: '#E2E6ED',
  accent: '#059669',
  accentPressed: '#047857',
  accentSoft: '#E6F7F1',
  warningBg: '#FBF3E4',
  warningInk: '#8A5A12',
  dangerBg: '#FDECEC',
  danger: '#B42318',
  white: '#FFFFFF',
  pin: '#F59E0B',
  bubbleMine: '#059669',
};

export const darkColors: Palette = {
  background: '#0F1115',
  ink: '#F4F7FB',
  muted: '#A7B0BE',
  card: '#181B20',
  line: '#262A33',
  accent: '#10B981',
  accentPressed: '#34D399',
  accentSoft: '#12352C',
  warningBg: '#2C2618',
  warningInk: '#F6D48A',
  dangerBg: '#2C1A1A',
  danger: '#F0A8A0',
  white: '#FFFFFF',
  pin: '#F59E0B',
  bubbleMine: '#10B981',
};

export const spacing = {
  xs: 6,
  sm: 10,
  md: 16,
  lg: 22,
  xl: 28,
};

type ThemeValue = {
  mode: ThemeMode;
  resolved: 'light' | 'dark';
  colors: Palette;
  setMode: (mode: ThemeMode) => void;
  ready: boolean;
};

const ThemeContext = createContext<ThemeValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>('system');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    loadThemeMode()
      .then((stored) => {
        if (active) setModeState(stored);
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const resolved = mode === 'system' ? (system === 'dark' ? 'dark' : 'light') : mode;
  const colors = resolved === 'dark' ? darkColors : lightColors;

  const setMode = (next: ThemeMode) => {
    setModeState(next);
    void saveThemeMode(next);
  };

  const value = useMemo(
    () => ({ mode, resolved, colors, setMode, ready }),
    [mode, resolved, colors, ready],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used within ThemeProvider');
  return value;
}

export function useColors(): Palette {
  return useTheme().colors;
}
