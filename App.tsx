import { useEffect, useRef, useState, useMemo } from 'react';
import { ActivityIndicator, BackHandler, Platform, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useShareIntent, type ShareIntent } from 'expo-share-intent';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { guessName, isSharedAudio, isSharedImage } from './src/audio';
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
import { ThemeProvider, useColors, useTheme, type Palette } from './src/theme';
import type {
  AvatarChoice,
  BackgroundId,
  IncomingAudio,
  LocalAudio,
  ProfileEntry,
  RelationshipId,
} from './src/types';
import { findNewerRelease, type ReleaseInfo } from './src/updates';

type ChatOverlay = 'none' | 'backups' | 'backup';
type ShareTarget =
  | { kind: 'text'; text: string }
  | { kind: 'image'; imageName: string };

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
            <LockGate>
              <Navigator
                hasShareIntent={share.hasShareIntent}
                shareIntent={share.shareIntent}
                shareError={share.error}
                resetShareIntent={share.resetShareIntent}
              />
            </LockGate>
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
  const [draftImage, setDraftImage] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<ChatOverlay>('none');
  const [backupId, setBackupId] = useState<string | null>(null);
  const [target, setTarget] = useState<ShareTarget | null>(null);
  const [creating, setCreating] = useState(false);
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
    if (!sharedFiles.length) {
      setShareNotice('Es wurde keine Audiodatei oder kein Bild geteilt.');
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
      setTab('memo');
      setIncoming({ id: Date.now(), files });
      resetRef.current();
      return;
    }

    const image = sharedFiles.find((file) => isSharedImage(file.mimeType || '', file.fileName?.trim() || ''));
    if (!image?.path) {
      setShareNotice('Diese Datei ist kein unterstütztes Audio oder Bild.');
      resetRef.current();
      return;
    }

    void (async () => {
      try {
        const imageName = await storeCompressedImage(image.path);
        const previous = targetRef.current;
        if (previous?.kind === 'image') void deleteStoredImage(previous.imageName);
        setTarget({ kind: 'image', imageName });
        setTab('chats');
        setShareNotice(null);
      } catch (caught) {
        setShareNotice(caught instanceof Error ? caught.message : 'Das Bild konnte nicht übernommen werden.');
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
    setShareNotice('Die geteilte Datei konnte nicht gelesen werden.');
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

  function openThread(id: string, text?: string, imageName?: string | null) {
    setDraftText(text);
    setDraftImage(imageName ?? null);
    setThreadToken(Date.now());
    setChatId(id);
    setOverlay('none');
    setBackupId(null);
    setTab('chats');
  }

  function deliverTarget(id: string) {
    if (!target) return;
    const text = target.kind === 'text' ? target.text : undefined;
    const imageName = target.kind === 'image' ? target.imageName : null;
    setTarget(null);
    setCreating(false);
    openThread(id, text, imageName);
  }

  async function cancelTarget() {
    if (target?.kind === 'image') await deleteStoredImage(target.imageName);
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
  ) {
    try {
      const record = await createChat(name, context, relationship, backgrounds, facts, events, avatar);
      deliverTarget(record.id);
    } catch {
      setShareNotice('Der Chat konnte nicht angelegt werden.');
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
                draftImage={draftImage}
                onBack={() => {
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
        title={target?.kind === 'image' ? 'In welchen Chat soll das Bild?' : 'In welchen Chat soll der Text?'}
        chats={chats}
        onSelect={deliverTarget}
        onCreate={() => setCreating(true)}
        onCancel={() => void cancelTarget()}
      />
      <ChatFormDialog
        visible={creating}
        title="Neuer Chat"
        confirmLabel="Anlegen"
        onCancel={() => setCreating(false)}
        onSubmit={(name, context, relationship, backgrounds, facts, events, avatar) =>
          void createAndDeliver(name, context, relationship, backgrounds, facts, events, avatar)
        }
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

