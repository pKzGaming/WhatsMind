import { useMemo } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useI18n } from '../i18n';
import { spacing, useColors, type Palette } from '../theme';

export type SheetAction = {
  id: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  destructive?: boolean;
  onPress: () => void;
};

type Props = {
  visible: boolean;
  title: string;
  message?: string;
  actions: SheetAction[];
  onClose: () => void;
};

export function AppSheet({ visible, title, message, actions, onClose }: Props) {
  const { t } = useI18n();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('common.close')} />
        <View style={[styles.card, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
          <Text style={styles.title}>{title}</Text>
          {message ? <Text style={styles.message}>{message}</Text> : null}
          <View style={styles.actions}>
            {actions.map((action) => (
              <Pressable
                key={action.id}
                style={styles.action}
                onPress={action.onPress}
                accessibilityRole="button"
              >
                <Ionicons
                  name={action.icon}
                  size={22}
                  color={action.destructive ? '#EF4444' : '#10B981'}
                />
                <Text style={[styles.actionText, action.destructive && styles.actionDanger]}>{action.label}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable style={styles.cancel} onPress={onClose} accessibilityRole="button">
            <Text style={styles.cancelText}>{t('common.cancel')}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(15, 17, 21, 0.72)',
      justifyContent: 'flex-end',
    },
    card: {
      backgroundColor: '#181B20',
      borderWidth: 1,
      borderColor: '#262A33',
      borderTopLeftRadius: 22,
      borderTopRightRadius: 22,
      paddingTop: spacing.lg,
      paddingHorizontal: spacing.lg,
      gap: spacing.sm,
    },
    title: { color: colors.ink, fontSize: 20, lineHeight: 26, fontWeight: '700' },
    message: { color: colors.muted, fontSize: 15, lineHeight: 21 },
    actions: { marginTop: spacing.sm, gap: spacing.sm },
    action: {
      minHeight: 54,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: '#262A33',
      backgroundColor: colors.background,
      paddingHorizontal: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    actionText: { flex: 1, color: colors.ink, fontSize: 16, fontWeight: '700' },
    actionDanger: { color: '#EF4444' },
    cancel: {
      minHeight: 48,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cancelText: { color: colors.muted, fontSize: 16, fontWeight: '700' },
  });
}
