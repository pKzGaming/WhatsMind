import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import {
  addTranscript,
  createChat,
  deleteChat,
  loadChat,
  loadChatIndex,
  loadTranscripts,
  saveChat,
  setChatPinned,
} from './storage';
import type { ChatAudioLanguage, ChatOutputLanguage } from './languages';
import type {
  AvatarChoice,
  BackgroundId,
  ChatRecord,
  ChatSummary,
  ChildEntry,
  ProfileEntry,
  RelationshipId,
  TranscriptRecord,
} from './types';

type LibraryValue = {
  ready: boolean;
  transcripts: TranscriptRecord[];
  chats: ChatSummary[];
  addTranscript: (fileName: string, text: string, rawText?: string) => Promise<void>;
  createChat: (
    name: string,
    context: string,
    relationship: RelationshipId,
    backgrounds: BackgroundId[],
    facts: ProfileEntry[],
    events: ProfileEntry[],
    avatar: AvatarChoice,
    memoAudioLanguage?: ChatAudioLanguage,
    memoOutputLanguage?: ChatOutputLanguage,
    birthDate?: string,
    children?: ChildEntry[],
  ) => Promise<ChatRecord>;
  saveChat: (record: ChatRecord) => Promise<void>;
  deleteChat: (id: string) => Promise<void>;
  setPinned: (id: string, pinned: boolean) => Promise<void>;
  reload: () => Promise<void>;
  loadChat: (id: string) => Promise<ChatRecord | null>;
};

const LibraryContext = createContext<LibraryValue | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [transcripts, setTranscripts] = useState<TranscriptRecord[]>([]);
  const [chats, setChats] = useState<ChatSummary[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([loadTranscripts(), loadChatIndex()])
      .then(([history, index]) => {
        if (!active) return;
        setTranscripts(history);
        setChats(index);
      })
      .catch(() => {
        if (!active) return;
        setTranscripts([]);
        setChats([]);
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const rememberTranscript = useCallback(async (fileName: string, text: string, rawText?: string) => {
    const next = await addTranscript(fileName, text, rawText);
    setTranscripts(next);
  }, []);

  const makeChat = useCallback(async (
    name: string,
    context: string,
    relationship: RelationshipId,
    backgrounds: BackgroundId[],
    facts: ProfileEntry[],
    events: ProfileEntry[],
    avatar: AvatarChoice,
    memoAudioLanguage?: ChatAudioLanguage,
    memoOutputLanguage?: ChatOutputLanguage,
    birthDate?: string,
    children?: ChildEntry[],
  ) => {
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
    setChats(await loadChatIndex());
    return record;
  }, []);

  const persistChat = useCallback(async (record: ChatRecord) => {
    setChats(await saveChat(record));
  }, []);

  const removeChat = useCallback(async (id: string) => {
    await deleteChat(id);
    setChats(await loadChatIndex());
  }, []);

  const pinChat = useCallback(async (id: string, pinned: boolean) => {
    setChats(await setChatPinned(id, pinned));
  }, []);

  const reload = useCallback(async () => {
    const [history, index] = await Promise.all([loadTranscripts(), loadChatIndex()]);
    setTranscripts(history);
    setChats(index);
  }, []);

  const value = useMemo(
    () => ({
      ready,
      transcripts,
      chats,
      addTranscript: rememberTranscript,
      createChat: makeChat,
      saveChat: persistChat,
      deleteChat: removeChat,
      setPinned: pinChat,
      reload,
      loadChat,
    }),
    [ready, transcripts, chats, rememberTranscript, makeChat, persistChat, removeChat, pinChat, reload],
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): LibraryValue {
  const value = useContext(LibraryContext);
  if (!value) throw new Error('useLibrary must be used within LibraryProvider');
  return value;
}
