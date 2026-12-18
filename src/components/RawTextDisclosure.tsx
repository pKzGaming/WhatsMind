import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { spacing, useColors, type Palette } from '../theme';

type Props = {
  raw: string;
};

export function RawTextDisclosure({ raw }: Props) {
  const { t } = useI18n();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  if (!raw.trim()) return null;

  return (
    <View style={styles.wrap}>
      <Pressable onPress={() => setOpen((current) => !current)} accessibilityRole="button">
        <Text style={styles.link}>{open ? t('home.hideRaw') : t('home.showRaw')}</Text>
      </Pressable>
      {open ? (
        <Text style={styles.raw} selectable>
          {raw}
        </Text>
      ) : null}
    </View>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
    wrap: { marginTop: spacing.md, gap: spacing.sm },
    link: { color: colors.muted, fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' },
    raw: { color: colors.muted, fontSize: 14, lineHeight: 21 },
  });
}
