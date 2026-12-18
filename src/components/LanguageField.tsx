import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useI18n, type MessageKey } from '../i18n';
import type { LanguageOption } from '../languages';
import { spacing, useColors, type Palette } from '../theme';

type Props = {
  label: string;
  selectedId: string;
  open: boolean;
  options: LanguageOption[];
  onToggle: () => void;
  onSelect: (id: string) => void;
};

export function LanguageField({ label, selectedId, open, options, onToggle, onSelect }: Props) {
  const colors = useColors();
  const { t } = useI18n();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const selected = options.find((option) => option.id === selectedId);
  const value = selected ? t(selected.label as MessageKey) : '';

  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        style={styles.select}
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Text style={styles.value} numberOfLines={1}>
          {value}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
      </Pressable>
      {open ? (
        <View style={styles.menu}>
          {options.map((option) => {
            const isSelected = option.id === selectedId;
            return (
              <Pressable
                key={option.id}
                style={[styles.option, isSelected && styles.optionOn]}
                onPress={() => onSelect(option.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
              >
                <Text style={[styles.optionText, isSelected && styles.optionTextOn]}>{t(option.label as MessageKey)}</Text>
                {isSelected ? <Ionicons name="checkmark" size={18} color="#10B981" /> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
    label: { marginBottom: 6, color: colors.ink, fontSize: 13, fontWeight: '700' },
    select: {
      minHeight: 44,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: 14,
      backgroundColor: colors.card,
      paddingHorizontal: spacing.sm,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    value: { flex: 1, color: colors.ink, fontSize: 15, fontWeight: '600' },
    menu: {
      marginTop: 6,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: 14,
      backgroundColor: colors.card,
      overflow: 'hidden',
    },
    option: {
      minHeight: 42,
      paddingHorizontal: spacing.sm,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      borderBottomWidth: 1,
      borderBottomColor: colors.line,
    },
    optionOn: { backgroundColor: colors.accentSoft },
    optionText: { flex: 1, color: colors.ink, fontSize: 15 },
    optionTextOn: { color: '#10B981', fontWeight: '700' },
  });
}
