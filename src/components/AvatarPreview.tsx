import { Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useI18n } from '../i18n';
import { imageUri } from '../storage';

type Props = {
  visible: boolean;
  name: string;
  imagePath: string | null;
  onClose: () => void;
};

export function AvatarPreview({ visible, name, imagePath, onClose }: Props) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const uri = imageUri(imagePath);
  if (!uri) return null;

  return (
    <Modal visible={visible} animationType="fade" transparent={false} statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.root}>
        <StatusBar style="light" />
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('common.close')} />
        <Image
          source={{ uri }}
          resizeMode="contain"
          pointerEvents="none"
          style={[styles.image, { marginTop: insets.top + 64, marginBottom: Math.max(insets.bottom, 24) }]}
        />
        <View style={[styles.bar, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          <Pressable
            onPress={onClose}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
            style={styles.close}
          >
            <Ionicons name="close" size={28} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  image: { flex: 1, width: '100%' },
  bar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  name: { flex: 1, color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
