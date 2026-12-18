import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useI18n, type MessageKey } from '../i18n';
import { spacing, useColors, type Palette } from '../theme';

export type TabId = 'memo' | 'chats' | 'settings';

const TABS: {
  id: TabId;
  label: MessageKey;
  icon: keyof typeof Ionicons.glyphMap;
  iconOff: keyof typeof Ionicons.glyphMap;
}[] = [
  { id: 'memo', label: 'tab.memo' as MessageKey, icon: 'mic' as const, iconOff: 'mic-outline' as const },
  { id: 'chats', label: 'tab.chats' as MessageKey, icon: 'chatbubble' as const, iconOff: 'chatbubble-outline' as const },
  { id: 'settings', label: 'tab.settings' as MessageKey, icon: 'settings' as const, iconOff: 'settings-outline' as const },
];

type Props = {
  active: TabId;
  onChange: (tab: TabId) => void;
};

export function TabBar({ active, onChange }: Props) {
  const { t } = useI18n();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]}>
      {TABS.map((tab) => {
        const selected = tab.id === active;
        return (
          <Pressable
            key={tab.id}
            style={styles.item}
            onPress={() => onChange(tab.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
          >
            <Ionicons
              name={selected ? tab.icon : tab.iconOff}
              size={20}
              color={selected ? '#10B981' : '#8E95A2'}
            />
            <Text style={[styles.label, selected && styles.labelOn]}>{t(tab.label)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 1,
    borderColor: '#262A33',
    paddingTop: 6,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    minHeight: 42,
  },
  label: {
    color: '#8E95A2',
    fontSize: 11,
    fontWeight: '700',
  },
  labelOn: {
    color: '#10B981',
  },
});
}

