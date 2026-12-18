import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';

import { loadAppLock } from '../preferences';
import { spacing, useColors, type Palette } from '../theme';

export function LockGate({ children }: { children: ReactNode }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [locked, setLocked] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const prompting = useRef(false);
  const lockedRef = useRef<boolean | null>(null);

  function setLock(value: boolean) {
    lockedRef.current = value;
    setLocked(value);
  }

  async function unlock() {
    const enabled = await loadAppLock();
    if (!enabled) {
      setLock(false);
      setError(null);
      return;
    }
    if (prompting.current) return;
    prompting.current = true;
    setLock(true);
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'WhatsMind entsperren',
        cancelLabel: 'Abbrechen',
        disableDeviceFallback: false,
      });
      if (result.success) {
        setLock(false);
        setError(null);
      } else {
        setLock(true);
        setError('Die Entsperrung wurde abgebrochen.');
      }
    } catch {
      setLock(true);
      setError('Die Gerätesperre konnte nicht abgefragt werden.');
    } finally {
      prompting.current = false;
    }
  }

  useEffect(() => {
    void unlock();
    const subscription = AppState.addEventListener('change', (state) => {
      if (prompting.current) return;
      if (state === 'background') {
        void loadAppLock().then((enabled) => {
          if (enabled) setLock(true);
        });
      }
      if (state === 'active' && lockedRef.current) {
        void unlock();
      }
    });
    return () => subscription.remove();
  }, []);

  if (locked === null) {
    return (
      <View style={styles.screen}>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }

  if (!locked) return children;

  return (
    <View style={styles.screen}>
      <Text style={styles.title}>WhatsMind ist gesperrt</Text>
      <Text style={styles.body}>Zum Weiterarbeiten Fingerabdruck oder Geräte-PIN bestätigen.</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable style={styles.button} onPress={() => void unlock()} accessibilityRole="button">
        <Text style={styles.buttonText}>Entsperren</Text>
      </Pressable>
    </View>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.background,
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.lg,
      gap: spacing.md,
    },
    title: { color: colors.ink, fontSize: 28, fontWeight: '700', textAlign: 'center' },
    body: { color: colors.muted, fontSize: 16, lineHeight: 23, textAlign: 'center' },
    error: { color: colors.danger, fontSize: 15, textAlign: 'center' },
    button: {
      minHeight: 52,
      minWidth: 180,
      borderRadius: 16,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
    },
    buttonText: { color: colors.white, fontSize: 17, fontWeight: '700' },
  });
}
