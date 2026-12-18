import { Image, StyleSheet, Text, View } from 'react-native';

import { imageUri } from '../storage';
import { useColors } from '../theme';

type Props = {
  name: string;
  imagePath: string | null;
  size: number;
};

export function Avatar({ name, imagePath, size }: Props) {
  const colors = useColors();
  const uri = imageUri(imagePath);
  const letter = (name.trim().charAt(0) || '?').toUpperCase();
  const radius = size / 2;

  if (uri) {
    return (
      <Image
        source={{ uri }}
        resizeMode="cover"
        style={{ width: size, height: size, borderRadius: radius, backgroundColor: colors.line }}
      />
    );
  }

  return (
    <View
      style={[
        styles.fallback,
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: colors.accentSoft,
        },
      ]}
    >
      <Text style={{ color: colors.accent, fontWeight: '700', fontSize: Math.round(size * 0.4) }}>{letter}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: { alignItems: 'center', justifyContent: 'center' },
});
