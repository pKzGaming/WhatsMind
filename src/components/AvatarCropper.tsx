import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { decode, encode } from 'jpeg-js';

import { useI18n } from '../i18n';
import { spacing, useColors, type Palette } from '../theme';

const CIRCLE = 240;
const OUTPUT = 512;
const MIN_ZOOM = 0.4;
const START_ZOOM = 0.65;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.1;
const FRAME_BG = '#0F1115';
const FRAME_RGB = { r: 0x0f, g: 0x11, b: 0x15 };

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
  return coverScale(size) * zoom;
}

function clampAxis(display: number, offset: number) {
  if (display <= CIRCLE) {
    const max = (CIRCLE - display) / 2;
    return clamp(offset, -max, max);
  }
  const max = (display - CIRCLE) / 2;
  return clamp(offset, -max, max);
}

function clampOffset(size: Size, zoom: number, x: number, y: number) {
  const scale = imageScale(size, zoom);
  return {
    x: clampAxis(size.width * scale, x),
    y: clampAxis(size.height * scale, y),
  };
}

function imageFrame(size: Size, zoom: number, x: number, y: number) {
  const scale = imageScale(size, zoom);
  const displayWidth = size.width * scale;
  const displayHeight = size.height * scale;
  return {
    scale,
    displayWidth,
    displayHeight,
    left: (CIRCLE - displayWidth) / 2 + x,
    top: (CIRCLE - displayHeight) / 2 + y,
  };
}

function coversCircle(size: Size, zoom: number, x: number, y: number) {
  const frame = imageFrame(size, zoom, x, y);
  return (
    frame.left <= 0.5 &&
    frame.top <= 0.5 &&
    frame.left + frame.displayWidth >= CIRCLE - 0.5 &&
    frame.top + frame.displayHeight >= CIRCLE - 0.5
  );
}

function cropRect(size: Size, zoom: number, x: number, y: number) {
  const frame = imageFrame(size, zoom, x, y);
  const side = CIRCLE / frame.scale;
  const width = Math.max(1, Math.min(size.width, Math.round(side)));
  const height = Math.max(1, Math.min(size.height, Math.round(side)));
  const originX = clamp(Math.round(-frame.left / frame.scale), 0, size.width - width);
  const originY = clamp(Math.round(-frame.top / frame.scale), 0, size.height - height);
  return { originX, originY, width, height };
}

function decodeBase64(base64: string) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  const bytes: number[] = [];
  for (let index = 0; index < clean.length; index += 4) {
    const a = alphabet.indexOf(clean[index] ?? 'A');
    const b = alphabet.indexOf(clean[index + 1] ?? 'A');
    const c = clean[index + 2] === '=' ? 0 : alphabet.indexOf(clean[index + 2] ?? 'A');
    const d = clean[index + 3] === '=' ? 0 : alphabet.indexOf(clean[index + 3] ?? 'A');
    const chunk = (a << 18) | (b << 12) | (c << 6) | d;
    bytes.push((chunk >> 16) & 255);
    if (clean[index + 2] !== '=') bytes.push((chunk >> 8) & 255);
    if (clean[index + 3] !== '=') bytes.push(chunk & 255);
  }
  return Uint8Array.from(bytes);
}

async function saveFramedAvatar(source: string, size: Size, zoom: number, x: number, y: number) {
  if (coversCircle(size, zoom, x, y)) {
    const crop = cropRect(size, zoom, x, y);
    const result = await manipulateAsync(
      source,
      [{ crop }, { resize: { width: OUTPUT } }],
      { compress: 0.9, format: SaveFormat.JPEG },
    );
    return result.uri;
  }

  const frame = imageFrame(size, zoom, x, y);
  const outScale = OUTPUT / CIRCLE;
  const imageWidth = Math.max(1, Math.round(frame.displayWidth * outScale));
  const imageHeight = Math.max(1, Math.round(frame.displayHeight * outScale));
  const resized = await manipulateAsync(
    source,
    [{ resize: { width: imageWidth, height: imageHeight } }],
    { compress: 0.92, format: SaveFormat.JPEG, base64: true },
  );
  if (!resized.base64) throw new Error('avatar-frame');
  const photo = decode(decodeBase64(resized.base64), { useTArray: true, formatAsRGBA: true });
  const pixels = new Uint8Array(OUTPUT * OUTPUT * 4);
  for (let index = 0; index < OUTPUT * OUTPUT; index += 1) {
    const offset = index * 4;
    pixels[offset] = FRAME_RGB.r;
    pixels[offset + 1] = FRAME_RGB.g;
    pixels[offset + 2] = FRAME_RGB.b;
    pixels[offset + 3] = 255;
  }

  const originX = Math.round(frame.left * outScale);
  const originY = Math.round(frame.top * outScale);
  for (let row = 0; row < photo.height; row += 1) {
    const targetY = originY + row;
    if (targetY < 0 || targetY >= OUTPUT) continue;
    for (let column = 0; column < photo.width; column += 1) {
      const targetX = originX + column;
      if (targetX < 0 || targetX >= OUTPUT) continue;
      const sourceIndex = (row * photo.width + column) * 4;
      const targetIndex = (targetY * OUTPUT + targetX) * 4;
      pixels[targetIndex] = photo.data[sourceIndex] ?? FRAME_RGB.r;
      pixels[targetIndex + 1] = photo.data[sourceIndex + 1] ?? FRAME_RGB.g;
      pixels[targetIndex + 2] = photo.data[sourceIndex + 2] ?? FRAME_RGB.b;
      pixels[targetIndex + 3] = 255;
    }
  }

  const encoded = encode({ data: pixels, width: OUTPUT, height: OUTPUT }, 90);
  const destination = new File(Paths.cache, `avatar-frame-${Date.now()}.jpg`);
  if (!destination.exists) destination.create({ overwrite: true });
  await destination.write(Uint8Array.from(encoded.data));
  return destination.uri;
}

export function AvatarCropper({ uri, onCancel, onApply }: Props) {
  const { t } = useI18n();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [source, setSource] = useState<string | null>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [zoom, setZoom] = useState(START_ZOOM);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [trackWidth, setTrackWidth] = useState(1);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const sizeRef = useRef<Size | null>(null);
  const zoomRef = useRef(START_ZOOM);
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
    setZoom(START_ZOOM);
    setOffset({ x: 0, y: 0 });
    zoomRef.current = START_ZOOM;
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
      const nextUri = await saveFramedAvatar(source, size, zoomRef.current, offsetRef.current.x, offsetRef.current.y);
      onApply(nextUri);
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
            <View pointerEvents="none" style={styles.ring} />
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
          <Text style={styles.zoomLabel}>{zoom.toFixed(2)}×</Text>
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
    stage: { width: CIRCLE, height: CIRCLE, alignSelf: 'center' },
    circle: {
      width: CIRCLE,
      height: CIRCLE,
      borderRadius: CIRCLE / 2,
      overflow: 'hidden',
      backgroundColor: FRAME_BG,
    },
    ring: {
      position: 'absolute',
      top: 0,
      left: 0,
      width: CIRCLE,
      height: CIRCLE,
      borderRadius: CIRCLE / 2,
      borderWidth: 3,
      borderColor: colors.accent,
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
