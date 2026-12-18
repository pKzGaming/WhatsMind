import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

import { useI18n } from '../i18n';
import { spacing, useColors, type Palette } from '../theme';

const CIRCLE = 240;
const MIN_ZOOM = 0.8;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.1;

type Props = {
  uri: string | null;
  onCancel: () => void;
  onApply: (uri: string) => void;
};

type Size = { width: number; height: number };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function coverScale(size: Size) {
  return CIRCLE / Math.min(size.width, size.height);
}

function imageScale(size: Size, zoom: number) {
  return coverScale(size) * (zoom / MIN_ZOOM);
}

function clampOffset(size: Size, zoom: number, x: number, y: number) {
  const scale = imageScale(size, zoom);
  const maxX = Math.max(0, (size.width * scale - CIRCLE) / 2);
  const maxY = Math.max(0, (size.height * scale - CIRCLE) / 2);
  return { x: clamp(x, -maxX, maxX), y: clamp(y, -maxY, maxY) };
}

function cropRect(size: Size, zoom: number, x: number, y: number) {
  const scale = imageScale(size, zoom);
  const displayWidth = size.width * scale;
  const displayHeight = size.height * scale;
  const left = (CIRCLE - displayWidth) / 2 + x;
  const top = (CIRCLE - displayHeight) / 2 + y;
  let side = CIRCLE / scale;
  side = Math.min(side, size.width, size.height);
  const width = Math.max(1, Math.min(size.width, Math.round(side)));
  const height = Math.max(1, Math.min(size.height, Math.round(side)));
  const originX = clamp(Math.round(-left / scale), 0, size.width - width);
  const originY = clamp(Math.round(-top / scale), 0, size.height - height);
  return { originX, originY, width, height };
}

export function AvatarCropper({ uri, onCancel, onApply }: Props) {
  const { t } = useI18n();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [source, setSource] = useState<string | null>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [trackWidth, setTrackWidth] = useState(1);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const sizeRef = useRef<Size | null>(null);
  const zoomRef = useRef(1);
  const offsetRef = useRef({ x: 0, y: 0 });
  const startRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    if (!uri) {
      setSource(null);
      setSize(null);
      return;
    }
    let active = true;
    setFailed(false);
    setSaving(false);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    zoomRef.current = 1;
    offsetRef.current = { x: 0, y: 0 };
    void manipulateAsync(uri, [], { compress: 1, format: SaveFormat.JPEG })
      .then((result) => {
        if (!active) return;
        const next = { width: result.width, height: result.height };
        sizeRef.current = next;
        setSource(result.uri);
        setSize(next);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [uri]);

  function applyZoom(nextZoom: number) {
    const currentSize = sizeRef.current;
    if (!currentSize) return;
    const zoomValue = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
    const nextOffset = clampOffset(currentSize, zoomValue, offsetRef.current.x, offsetRef.current.y);
    zoomRef.current = zoomValue;
    offsetRef.current = nextOffset;
    setZoom(zoomValue);
    setOffset(nextOffset);
  }

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          startRef.current = { ...offsetRef.current };
        },
        onPanResponderMove: (_event, gesture) => {
          const currentSize = sizeRef.current;
          if (!currentSize) return;
          const next = clampOffset(
            currentSize,
            zoomRef.current,
            startRef.current.x + gesture.dx,
            startRef.current.y + gesture.dy,
          );
          offsetRef.current = next;
          setOffset(next);
        },
      }),
    [],
  );

  const slider = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (event) => {
          const ratio = clamp(event.nativeEvent.locationX / trackWidth, 0, 1);
          applyZoom(MIN_ZOOM + ratio * (MAX_ZOOM - MIN_ZOOM));
        },
        onPanResponderMove: (event) => {
          const ratio = clamp(event.nativeEvent.locationX / trackWidth, 0, 1);
          applyZoom(MIN_ZOOM + ratio * (MAX_ZOOM - MIN_ZOOM));
        },
      }),
    [trackWidth],
  );

  async function apply() {
    if (!source || !size || saving) return;
    setSaving(true);
    try {
      const crop = cropRect(size, zoomRef.current, offsetRef.current.x, offsetRef.current.y);
      const result = await manipulateAsync(
        source,
        [{ crop }, { resize: { width: 512 } }],
        { compress: 0.9, format: SaveFormat.JPEG },
      );
      onApply(result.uri);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  if (!uri) return null;

  const scale = size ? imageScale(size, zoom) : 1;
  const displayWidth = size ? size.width * scale : CIRCLE;
  const displayHeight = size ? size.height * scale : CIRCLE;
  const thumb = ((zoom - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM)) * trackWidth;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>{t('form.alignTitle')}</Text>
          <View style={styles.stage}>
            <View style={styles.circle} {...pan.panHandlers}>
              {source && size ? (
                <Image
                  source={{ uri: source }}
                  style={{
                    position: 'absolute',
                    width: displayWidth,
                    height: displayHeight,
                    left: (CIRCLE - displayWidth) / 2 + offset.x,
                    top: (CIRCLE - displayHeight) / 2 + offset.y,
                  }}
                />
              ) : null}
            </View>
          </View>
          <View style={styles.zoomRow}>
            <Pressable
              style={styles.zoomButton}
              onPress={() => applyZoom(zoom - ZOOM_STEP)}
              accessibilityRole="button"
              accessibilityLabel={t('form.zoomOut')}
            >
              <Text style={styles.zoomButtonText}>−</Text>
            </Pressable>
            <View
              style={styles.track}
              onLayout={(event) => setTrackWidth(Math.max(1, event.nativeEvent.layout.width))}
              {...slider.panHandlers}
            >
              <View style={styles.trackFill} />
              <View style={[styles.thumb, { left: clamp(thumb - 11, 0, Math.max(0, trackWidth - 22)) }]} />
            </View>
            <Pressable
              style={styles.zoomButton}
              onPress={() => applyZoom(zoom + ZOOM_STEP)}
              accessibilityRole="button"
              accessibilityLabel={t('form.zoomIn')}
            >
              <Text style={styles.zoomButtonText}>+</Text>
            </Pressable>
          </View>
          <Text style={styles.zoomLabel}>{zoom.toFixed(1)}×</Text>
          {failed ? <Text style={styles.error}>{t('form.avatarFailed')}</Text> : null}
          <View style={styles.actions}>
            <Pressable style={styles.cancel} onPress={onCancel} accessibilityRole="button">
              <Text style={styles.cancelText}>{t('common.cancel')}</Text>
            </Pressable>
            <Pressable
              style={[styles.confirm, (!source || saving) && styles.confirmOff]}
              onPress={() => void apply()}
              disabled={!source || saving}
              accessibilityRole="button"
            >
              <Text style={styles.confirmText}>{t('form.alignApply')}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(8, 10, 14, 0.72)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.lg,
    },
    card: {
      width: '100%',
      maxWidth: 360,
      borderRadius: 20,
      backgroundColor: colors.card,
      padding: spacing.lg,
      gap: spacing.md,
    },
    title: { color: colors.ink, fontSize: 20, fontWeight: '700', textAlign: 'center' },
    stage: { alignItems: 'center', justifyContent: 'center' },
    circle: {
      width: CIRCLE,
      height: CIRCLE,
      borderRadius: CIRCLE / 2,
      overflow: 'hidden',
      borderWidth: 3,
      borderColor: colors.accent,
      backgroundColor: colors.background,
    },
    zoomRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    zoomButton: {
      width: 40,
      height: 40,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.line,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.background,
    },
    zoomButtonText: { color: colors.ink, fontSize: 22, fontWeight: '700', lineHeight: 24 },
    track: {
      flex: 1,
      height: 28,
      justifyContent: 'center',
    },
    trackFill: {
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.line,
    },
    thumb: {
      position: 'absolute',
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: colors.accent,
    },
    zoomLabel: { color: colors.muted, textAlign: 'center', fontSize: 14, fontWeight: '700' },
    error: { color: colors.danger, textAlign: 'center' },
    actions: { flexDirection: 'row', gap: spacing.sm },
    cancel: {
      flex: 1,
      minHeight: 48,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.line,
    },
    confirm: {
      flex: 1,
      minHeight: 48,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent,
    },
    confirmOff: { opacity: 0.5 },
    cancelText: { color: colors.ink, fontWeight: '700', fontSize: 16 },
    confirmText: { color: colors.white, fontWeight: '700', fontSize: 16 },
  });
}
