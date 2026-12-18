import { useEffect, useRef, useState, useMemo } from 'react';
import { ActivityIndicator, BackHandler, Platform, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as FileSystem from 'expo-file-system/legacy';
import { useShareIntent, type ShareIntent } from 'expo-share-intent';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { copyAudioToCache, discardCachedAudio, guessName, isSharedAudio, isSharedImage } from './src/audio';
import {
  copyExportToCache,
  discardExportFiles,
  isWhatsAppExport,
  looksLikeWhatsAppChat,
} from './src/whatsappImport';
import { AppSheet } from './src/components/AppSheet';
import { ChatFormDialog, ChatPickerDialog } from './src/components/ChatDialogs';
import { LockGate } from './src/components/LockGate';
import { TabBar, type TabId } from './src/components/TabBar';
import { UpdateDialog } from './src/components/UpdateDialog';
import { LibraryProvider, useLibrary } from './src/LibraryContext';
import { SettingsProvider, useSettings } from './src/SettingsContext';
import { BackupListScreen, BackupReaderScreen } from './src/screens/BackupScreen';
import { ChatListScreen } from './src/screens/ChatListScreen';
import { ChatThreadScreen } from './src/screens/ChatThreadScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { deleteStoredImage, storeCompressedImage } from './src/storage';
import { I18nProvider, useI18n } from './src/i18n';
import { ThemeProvider, useColors, useTheme, type Palette } from './src/theme';
import type { ChatAudioLanguage, ChatOutputLanguage } from './src/languages';
import type {
  AvatarChoice,
  BackgroundId,
  IncomingAudio,
  ChildEntry,
  LocalAudio,
  ProfileEntry,
  RelationshipId,
} from './src/types';
import { findNewerRelease, type ReleaseInfo } from './src/updates';

type ChatOverlay = 'none' | 'backups' | 'backup';
type ShareTarget =
  | { kind: 'text'; text: string }
  | { kind: 'image'; imageNames: string[] }
  | { kind: 'audio'; files: LocalAudio[] }
  | { kind: 'export'; uri: string; name: string };

type ExportJob = { uri: string; name: string };

export default function App() {
  const share = useShareIntent({
    resetOnBackground: false,
    disabled: Platform.OS === 'web',
  });

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <SettingsProvider>
          <LibraryProvider>
            <I18nProvider>
            <LockGate>
              <Navigator
                hasShareIntent={share.hasShareIntent}
                shareIntent={share.shareIntent}
                shareError={share.error}
                resetShareIntent={share.resetShareIntent}
              />
            </LockGate>
            </I18nProvider>
          </LibraryProvider>
        </SettingsProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

type NavigatorProps = {
  hasShareIntent: boolean;
  shareIntent: ShareIntent;
  shareError: string | null;
  resetShareIntent: (clearNativeModule?: boolean) => void;
};

function Navigator({ hasShareIntent, shareIntent, shareError, resetShareIntent }: NavigatorProps) {
  const { t } = useI18n();
  const colors = useColors();
  const { resolved, ready: themeReady } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [release, setRelease] = useState<ReleaseInfo | null>(null);
  const { ready: settingsReady } = useSettings();
  const { ready: libraryReady, chats, createChat } = useLibrary();
  const [tab, setTab] = useState<TabId>('memo');
  const [incoming, setIncoming] = useState<IncomingAudio | null>(null);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);
  const [threadToken, setThreadToken] = useState(0);
  const [draftText, setDraftText] = useState<string | undefined>();
  const [draftImages, setDraftImages] = useState<string[] | null>(null);
  const [draftAudio, setDraftAudio] = useState<LocalAudio[] | null>(null);
  const [pendingShare, setPendingShare] = useState<LocalAudio[] | null>(null);
  const [importJob, setImportJob] = useState<ExportJob | null>(null);
  const [overlay, setOverlay] = useState<ChatOverlay>('none');
  const [backupId, setBackupId] = useState<string | null>(null);
  const [target, setTarget] = useState<ShareTarget | null>(null);
  const [creating, setCreating] = useState(false);
  const composersRef = useRef<Record<string, { text: string; images: string[]; audio: LocalAudio[] }>>({});
  const seen = useRef<ShareIntent | null>(null);
  const resetRef = useRef(resetShareIntent);
  const targetRef = useRef<ShareTarget | null>(null);
  resetRef.current = resetShareIntent;
  targetRef.current = target;

  useEffect(() => {
    if (!hasShareIntent) return;
    if (seen.current === shareIntent) return;
    seen.current = shareIntent;

    const sharedFiles = (shareIntent.files ?? []).filter((file) => Boolean(file?.path));
    const exportFile = sharedFiles.find((file) =>
      isWhatsAppExport(file.mimeType || '', file.fileName?.trim() || ''),
    );
    if (exportFile?.path) {
      const exportName = exportFile.fileName?.trim() || (exportFile.mimeType?.includes('zip') ? 'chat.zip' : 'chat.txt');
      setShareNotice(null);
      void (async () => {
        try {
          const uri = await copyExportToCache(exportFile.path, exportName);
          setTarget({ kind: 'export', uri, name: exportName });
          setTab('chats');
          setChatId(null);
          setOverlay('none');
        } catch (caught) {
          setShareNotice(caught instanceof Error ? caught.message : t('import.failed'));
        } finally {
          resetRef.current();
        }
      })();
      return;
    }
    if (!sharedFiles.length) {
      const sharedText = shareIntent.text?.trim() ?? '';
      if (looksLikeWhatsAppChat(sharedText) && FileSystem.cacheDirectory) {
        const uri = `${FileSystem.cacheDirectory}whatsmind-export-${Date.now()}.txt`;
        void FileSystem.writeAsStringAsync(uri, sharedText)
          .then(() => {
            setTarget({ kind: 'export', uri, name: 'chat.txt' });
            setTab('chats');
            setChatId(null);
            setOverlay('none');
            setShareNotice(null);
          })
          .catch(() => setShareNotice(t('import.failed')))
          .finally(() => resetRef.current());
        return;
      }
      setShareNotice(t('share.none'));
      resetRef.current();
      return;
    }

    const audio = sharedFiles.filter((file) =>
      isSharedAudio(file.mimeType || '', file.fileName?.trim() || ''),
    );
    if (audio.length) {
      const files: LocalAudio[] = audio.map((file) => ({
        uri: file.path,
        name: file.fileName?.trim() || guessName(file.mimeType),
        mimeType: file.mimeType || 'application/octet-stream',
        size: typeof file.size === 'number' ? file.size : null,
      }));
      setShareNotice(null);
      void (async () => {
        try {
          const copies = await Promise.all(files.map((file) => copyAudioToCache(file)));
          setPendingShare(copies);
        } catch {
          setPendingShare(files);
        } finally {
          resetRef.current();
        }
      })();
      return;
    }

    const images = sharedFiles
      .filter((file) => isSharedImage(file.mimeType || '', file.fileName?.trim() || ''))
      .slice(0, 3);
    if (!images.length) {
      setShareNotice(t('share.unsupported'));
      resetRef.current();
      return;
    }

    void (async () => {
      try {
        const imageNames: string[] = [];
        for (const image of images) {
          if (!image.path) continue;
          imageNames.push(await storeCompressedImage(image.path));
        }
        if (!imageNames.length) throw new Error(t('share.imageFailed'));
        const previous = targetRef.current;
        if (previous?.kind === 'image') {
          for (const name of previous.imageNames) void deleteStoredImage(name);
        }
        setTarget({ kind: 'image', imageNames });
        setTab('chats');
        setShareNotice(null);
      } catch (caught) {
        setShareNotice(caught instanceof Error ? caught.message : t('share.imageFailed'));
      } finally {
        resetRef.current();
      }
    })();
  }, [hasShareIntent, shareIntent]);

  useEffect(() => {
    if (!settingsReady) return;
    let active = true;
    findNewerRelease()
      .then((found) => {
        if (active && found) setRelease(found);
      })
      .catch(() => {
        // Ein fehlender Release oder kein Netz bleibt beim Start still.
      });
    return () => {
      active = false;
    };
  }, [settingsReady]);

  useEffect(() => {
    if (!shareError) return;
    setShareNotice(t('share.unreadable'));
  }, [shareError]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tab === 'chats' && overlay === 'backup') {
        setOverlay('backups');
        return true;
      }
      if (tab === 'chats' && overlay === 'backups') {
        setOverlay('none');
        return true;
      }
      if (tab === 'chats' && chatId) {
        setChatId(null);
        setOverlay('none');
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [tab, overlay, chatId]);

  function openThread(id: string, text?: string, imageNames?: string[] | null, audio?: LocalAudio[] | null) {
    const pending = composersRef.current[id];
    const nextText = text?.trim()
      ? pending?.text.trim()
        ? `${pending.text.trim()}\n${text.trim()}`
        : text.trim()
      : pending?.text;
    const nextImages = [...(pending?.images ?? [])];
    for (const name of imageNames ?? []) {
      if (nextImages.length >= 3) break;
      if (!nextImages.includes(name)) nextImages.push(name);
    }
    const nextAudio = [...(pending?.audio ?? [])];
    const seenAudio = new Set(nextAudio.map((file) => file.uri));
    for (const file of audio ?? []) {
      if (seenAudio.has(file.uri)) continue;
      seenAudio.add(file.uri);
      nextAudio.push(file);
    }
    composersRef.current[id] = { text: nextText ?? '', images: nextImages, audio: nextAudio };
    setDraftText(nextText);
    setDraftImages(nextImages.length ? nextImages : null);
    setDraftAudio(nextAudio.length ? nextAudio : null);
    setThreadToken(Date.now());
    setChatId(id);
    setOverlay('none');
    setBackupId(null);
    setTab('chats');
  }

  function deliverTarget(id: string) {
    if (!target) return;
    if (target.kind === 'export') {
      setImportJob({ uri: target.uri, name: target.name });
      setTarget(null);
      setCreating(false);
      openThread(id);
      return;
    }
    const text = target.kind === 'text' ? target.text : undefined;
    const imageNames = target.kind === 'image' ? target.imageNames : null;
    const audio = target.kind === 'audio' ? target.files : null;
    setTarget(null);
    setCreating(false);
    openThread(id, text, imageNames, audio);
  }

  function transcribeShared() {
    if (!pendingShare?.length) return;
    setIncoming({ id: Date.now(), files: pendingShare });
    setPendingShare(null);
    setTab('memo');
  }

  function attachShared() {
    if (!pendingShare?.length) return;
    setTarget({ kind: 'audio', files: pendingShare });
    setPendingShare(null);
    setTab('chats');
    setChatId(null);
    setOverlay('none');
  }

  async function dismissPendingShare() {
    const files = pendingShare;
    setPendingShare(null);
    if (files) await discardCachedAudio(files);
  }

  async function cancelTarget() {
    if (target?.kind === 'image') {
      for (const name of target.imageNames) await deleteStoredImage(name);
    }
    if (target?.kind === 'audio') await discardCachedAudio(target.files);
    if (target?.kind === 'export') await discardExportFiles([target.uri]);
    setTarget(null);
    setCreating(false);
  }

  async function createAndDeliver(
    name: string,
    context: string,
    relationship: RelationshipId,
    backgrounds: BackgroundId[],
    facts: ProfileEntry[],
    events: ProfileEntry[],
    avatar: AvatarChoice,
    memoAudioLanguage: ChatAudioLanguage,
    memoOutputLanguage: ChatOutputLanguage,
    birthDate: string,
    children: ChildEntry[],
  ) {
    try {
      const record = await createChat(
        name,
        context,
        relationship,
        backgrounds,
        facts,
        events,
        avatar,
        memoAudioLanguage,
        memoOutputLanguage,
        birthDate,
        children,
      );
      deliverTarget(record.id);
    } catch {
      setShareNotice(t('chat.createFailed'));
      setCreating(false);
    }
  }

  function changeTab(next: TabId) {
    if (next === 'chats' && tab === 'chats') {
      setChatId(null);
      setOverlay('none');
    }
    setTab(next);
  }

  if (!settingsReady || !libraryReady || !themeReady) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }

  const showTabs = !(tab === 'chats' && chatId);

  return (
    <View style={styles.root}>
      <StatusBar style={resolved === 'dark' ? 'light' : 'dark'} />
      <View style={styles.pages}>
        <View style={[styles.page, tab !== 'memo' && styles.hidden]}>
          <HomeScreen
            incoming={incoming}
            shareNotice={shareNotice}
            onOpenSettings={() => setTab('settings')}
            onDismissShareNotice={() => setShareNotice(null)}
            onOpenInChat={(text) => setTarget({ kind: 'text', text })}
          />
        </View>
        <View style={[styles.page, tab !== 'chats' && styles.hidden]}>
          {chatId ? (
            <View style={styles.page}>
              <ChatThreadScreen
                key={`${chatId}-${threadToken}`}
                chatId={chatId}
                draftText={draftText}
                draftImages={draftImages}
                draftAudio={draftAudio}
                importSource={importJob}
                onComposerChange={(id, composer) => {
                  composersRef.current[id] = composer;
                }}
                onBack={() => {
                  setImportJob(null);
                  setChatId(null);
                  setOverlay('none');
                }}
                onOpenBackups={() => setOverlay('backups')}
                onMissing={() => {
                  setChatId(null);
                  setOverlay('none');
                }}
              />
              {overlay === 'backups' ? (
                <View style={styles.overlay}>
                  <BackupListScreen
                    chatId={chatId}
                    onBack={() => setOverlay('none')}
                    onOpen={(id) => {
                      setBackupId(id);
                      setOverlay('backup');
                    }}
                  />
                </View>
              ) : null}
              {overlay === 'backup' && backupId ? (
                <View style={styles.overlay}>
                  <BackupReaderScreen
                    chatId={chatId}
                    backupId={backupId}
                    onBack={() => setOverlay('backups')}
                  />
                </View>
              ) : null}
            </View>
          ) : (
            <ChatListScreen onOpenChat={(id) => openThread(id)} />
          )}
        </View>
        <View style={[styles.page, tab !== 'settings' && styles.hidden]}>
          <SettingsScreen />
        </View>
      </View>
      {showTabs ? <TabBar active={tab} onChange={changeTab} /> : null}
      <ChatPickerDialog
        visible={target != null && !creating}
        title={
          target?.kind === 'image'
            ? t('picker.image')
            : target?.kind === 'audio'
              ? target.files.length > 1
                ? t('picker.audios')
                : t('picker.audio')
              : target?.kind === 'export'
                ? t('import.title')
                : t('picker.text')
        }
        chats={chats}
        onSelect={deliverTarget}
        onCreate={() => setCreating(true)}
        onCancel={() => void cancelTarget()}
      />
      <ChatFormDialog
        visible={creating}
        title={t('form.newTitle')}
        confirmLabel={t('form.create')}
        onCancel={() => setCreating(false)}
        onSubmit={(name, context, relationship, backgrounds, facts, events, avatar, memoAudio, memoOutput, birthDate, children) =>
          void createAndDeliver(
            name,
            context,
            relationship,
            backgrounds,
            facts,
            events,
            avatar,
            memoAudio,
            memoOutput,
            birthDate,
            children,
          )
        }
      />
      <AppSheet
        visible={pendingShare != null}
        title={(pendingShare?.length ?? 0) > 1 ? t('share.receivedMany') : t('share.received')}
        message={t('share.question')}
        actions={[
          {
            id: 'text',
            label: t('share.toText'),
            icon: 'document-text-outline',
            onPress: transcribeShared,
          },
          {
            id: 'chat',
            label: t('share.toChat'),
            icon: 'chatbubble-outline',
            onPress: attachShared,
          },
        ]}
        onClose={() => void dismissPendingShare()}
      />
      <UpdateDialog release={release} onClose={() => setRelease(null)} />
    </View>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  pages: { flex: 1 },
  page: { flex: 1 },
  hidden: { display: 'none' },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.background,
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
});
}

