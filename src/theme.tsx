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
};

export const lightColors: Palette = {
  background: '#F3EEE4',
  ink: '#1B1914',
  muted: '#6F675C',
  card: '#FFFCF8',
  line: '#E4DCCE',
  accent: '#146C54',
  accentPressed: '#0E5340',
  accentSoft: '#E3F3EC',
  warningBg: '#F8EBD8',
  warningInk: '#6A4514',
  dangerBg: '#F8E6E2',
  danger: '#8E3D32',
  white: '#FFFFFF',
};

export const darkColors: Palette = {
  background: '#141210',
  ink: '#F6F1E8',
  muted: '#B7AB9C',
  card: '#241F1A',
  line: '#3C342C',
  accent: '#1F8F6E',
  accentPressed: '#8FE0C2',
  accentSoft: '#1B332B',
  warningBg: '#3A2C18',
  warningInk: '#F3D2A4',
  dangerBg: '#3C221E',
  danger: '#F3A89C',
  white: '#FFFFFF',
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
