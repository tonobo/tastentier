// The chat of the teacher page: thread list, the open thread and the runs on it. State changes go through the
// pure functions of chatState.ts; the hook only wires them to the server (transport.ts) and React.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../api';
import type { ChatEffort, ChatKind, ChatModelsResponse, ChatThread, PageContext, RunEvent, RunId, ThreadId } from '../../shared/teacherChat';
import { applyRunEvent, emptyChat, hasGap, isTerminal, loadMessages, openRuns, registerRun, watchRun, type ChatState, type SendRequest } from './chatState';
import { followRun } from './follow';
import { threadTransport, type ChatTransport } from './transport';

const STORAGE_KEY = 'tastentier.teacher.thread';

export interface SendError {
  message: string;
  request: SendRequest;
}

export interface ModelChoice {
  model: string | null;
  effort: ChatEffort | null;
}

export interface TeacherChat {
  mode: 'loading' | 'threads' | 'offline';
  threads: ChatThread[];
  currentId: ThreadId | null;
  current: ChatThread | null;
  chat: ChatState;
  /** the open thread's messages are loading */
  loadingMessages: boolean;
  sending: boolean;
  sendError: SendError | null;
  /** `context`: the page the learner is on (the floating chat sends it with a chat message) */
  send: (kind: ChatKind, message?: string, attachmentIds?: string[], context?: PageContext) => Promise<boolean>;
  /** what the server offers to choose from (null: no choice) */
  models: ChatModelsResponse | null;
  /**
   * Look again at what the server has (the chat lives as long as the app is open): the list of chats, and the open
   * chat when it changed elsewhere – a message from another device, a run that started there.
   */
  resync: () => Promise<void>;
  /** model and effort for the next message of the open chat */
  choice: ModelChoice;
  setChoice: (c: ModelChoice) => Promise<void>;
  stop: (runId?: RunId) => Promise<void>;
  /** an empty new chat; `continueFrom`: it continues the open chat (the teacher gets the gist of that one) */
  newThread: (opts?: { continueFrom?: boolean }) => void;
  /** the chat a new, still empty chat continues (shown above the empty conversation) */
  continuing: ChatThread | null;
  /** delete a chat for good; the other chats stay */
  deleteThread: (id: ThreadId) => Promise<void>;
  selectThread: (id: ThreadId) => void;
  rename: (id: ThreadId, title: string) => Promise<void>;
  setArchived: (id: ThreadId, archived: boolean) => Promise<void>;
  dismissError: () => void;
}

const remembered = () => {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};
const remember = (id: ThreadId | null) => {
  try {
    if (id) localStorage.setItem(STORAGE_KEY, id);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* private mode */
  }
};

const byUpdated = (a: ChatThread, b: ChatThread) => (b.updatedAt > a.updatedAt ? 1 : b.updatedAt < a.updatedAt ? -1 : 0);

export function useTeacherChat(opts: { onRunDone?: () => void; transport?: ChatTransport } = {}): TeacherChat {
  const [mode, setMode] = useState<TeacherChat['mode']>('loading');
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [currentId, setCurrentId] = useState<ThreadId | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<SendError | null>(null);
  const [models, setModels] = useState<ChatModelsResponse | null>(null);
  /** a choice made before the chat exists (new chat): set on the thread when the first message creates it */
  const [pendingChoice, setPendingChoice] = useState<ModelChoice>({ model: null, effort: null });
  const pendingRef = useRef(pendingChoice);
  pendingRef.current = pendingChoice;
  /** the chat a new one continues (set by newThread({ continueFrom }), used when the first message creates it) */
  const [continueFrom, setContinueFrom] = useState<ThreadId | null>(null);
  const continueRef = useRef<ThreadId | null>(null);
  continueRef.current = continueFrom;
  const transportRef = useRef<ChatTransport | null>(null);
  // the chat state lives in a ref so stream callbacks always see the latest version; render reads the copy
  const chatRef = useRef<ChatState>(emptyChat());
  const [chat, setChat] = useState<ChatState>(chatRef.current);
  const followers = useRef(new Map<RunId, AbortController>());
  const currentRef = useRef<ThreadId | null>(null);
  const threadsRef = useRef(threads);
  threadsRef.current = threads;
  /** the first load is through (resync has something to compare with) */
  const readyRef = useRef(false);
  const onRunDone = useRef(opts.onRunDone);
  onRunDone.current = opts.onRunDone;

  const update = useCallback((fn: (s: ChatState) => ChatState) => {
    chatRef.current = fn(chatRef.current);
    setChat(chatRef.current);
  }, []);

  const refreshThreads = useCallback(async () => {
    const tr = transportRef.current;
    if (!tr) return [];
    const list = (await tr.listThreads().catch(() => null)) ?? null;
    if (list) setThreads(list.slice().sort(byUpdated));
    return list ?? [];
  }, []);

  const follow = useCallback(
    (runId: RunId) => {
      const tr = transportRef.current;
      if (!tr || followers.current.has(runId)) return;
      const ctl = new AbortController();
      followers.current.set(runId, ctl);
      const thread = currentRef.current;
      void followRun({
        transport: tr,
        runId,
        signal: ctl.signal,
        lastSeq: () => chatRef.current.runs[runId]?.lastSeq ?? 0,
        finished: () => {
          const r = chatRef.current.runs[runId];
          return !!r && isTerminal(r.status);
        },
        onEvent: (e: RunEvent) => {
          if (currentRef.current !== thread) return false;
          update((s) => applyRunEvent(s, e));
          return hasGap(chatRef.current, runId);
        },
      }).then(async (how) => {
        followers.current.delete(runId);
        if (how === 'aborted' || currentRef.current !== thread) return;
        onRunDone.current?.();
        // the next question in line, a new title: the thread list knows
        const list = await refreshThreads();
        const next = list.find((t) => t.id === thread)?.activeRunId;
        if (next && currentRef.current === thread && !isTerminal(chatRef.current.runs[next]?.status ?? 'running')) {
          update((s) => watchRun(s, next));
          follow(next);
        }
      });
    },
    [refreshThreads, update],
  );

  const stopFollowing = useCallback(() => {
    for (const c of followers.current.values()) c.abort();
    followers.current.clear();
  }, []);

  /** Open a thread: load its messages and pick up a run that is still going (reload, other device). */
  const open = useCallback(
    async (id: ThreadId | null) => {
      stopFollowing();
      currentRef.current = id;
      setCurrentId(id);
      setSendError(null);
      remember(id);
      chatRef.current = emptyChat();
      setChat(chatRef.current);
      const tr = transportRef.current;
      setLoadingMessages(!!id && !!tr);
      if (!id || !tr) return;
      try {
        const { messages, runIds } = await tr.open(id);
        if (currentRef.current !== id) return;
        update((s) => loadMessages(s, messages));
        // runs still working or waiting (after a reload, or started on another device): follow each of them
        for (const runId of runIds) {
          update((s) => watchRun(s, runId));
          follow(runId);
        }
      } catch {
        /* the list stays empty; sending still works */
      } finally {
        if (currentRef.current === id) setLoadingMessages(false);
      }
    },
    [follow, stopFollowing, update],
  );

  useEffect(() => {
    let alive = true;
    const tr = opts.transport ?? threadTransport;
    transportRef.current = tr;
    void tr.models().then((m) => alive && setModels(m));
    tr.listThreads()
      .then(async (found) => {
        if (!alive) return;
        const list = found.slice().sort(byUpdated);
        setThreads(list);
        setMode('threads');
        const live = list.filter((t) => !t.archived);
        const want = remembered();
        const pick = list.find((t) => t.id === want) ?? live[0] ?? null;
        await open(pick?.id ?? null);
        readyRef.current = true;
      })
      .catch(() => {
        if (!alive) return;
        setMode('offline');
        setLoadingMessages(false);
      });
    return () => {
      alive = false;
      stopFollowing();
    };
    // once per page visit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // messages go out one after the other, in the order they were typed: a second message must not overtake the
  // first while that one is still creating the thread
  const sendChain = useRef<Promise<unknown>>(Promise.resolve());
  const inFlight = useRef(0);
  const sendNow = useCallback(
    async (kind: ChatKind, message?: string, attachmentIds?: string[], context?: PageContext): Promise<boolean> => {
      const req: SendRequest = { kind, ...(message !== undefined ? { message } : {}), ...(attachmentIds?.length ? { attachmentIds } : {}), ...(context ? { context } : {}) };
      const tr = transportRef.current;
      if (!tr) return false;
      setSendError(null);
      try {
        let id = currentRef.current;
        if (!id) {
          let thread = await tr.createThread(continueRef.current ?? undefined);
          setContinueFrom(null);
          const pick = pendingRef.current;
          if (pick.model || pick.effort) thread = await tr.updateThread(thread.id, { model: pick.model, effort: pick.effort }).catch(() => thread);
          setThreads((ts) => [thread, ...ts.filter((t) => t.id !== thread.id)]);
          await open(thread.id);
          id = thread.id;
        }
        const { runId, userMessage } = await tr.send(id, kind, message, attachmentIds, context);
        if (currentRef.current !== id) return true;
        update((s) => registerRun(s, runId, userMessage, req));
        follow(runId);
        void refreshThreads();
        return true;
      } catch (e) {
        setSendError({ message: e instanceof ApiError ? e.message : String(e), request: req });
        return false;
      }
    },
    [follow, open, refreshThreads, update],
  );

  const send = useCallback(
    (kind: ChatKind, message?: string, attachmentIds?: string[], context?: PageContext): Promise<boolean> => {
      inFlight.current += 1;
      setSending(true);
      const done = sendChain.current.then(() => sendNow(kind, message, attachmentIds, context)).finally(() => {
        inFlight.current -= 1;
        if (inFlight.current === 0) setSending(false);
      });
      sendChain.current = done.catch(() => false);
      return done;
    },
    [sendNow],
  );

  const resync = useCallback(async () => {
    const tr = transportRef.current;
    if (!tr || !readyRef.current) return;
    const quiet = () => inFlight.current === 0 && openRuns(chatRef.current).length === 0;
    const before = threadsRef.current;
    const list = await refreshThreads();
    const id = currentRef.current;
    if (!id || !quiet()) return;
    const was = before.find((t) => t.id === id);
    const now = list.find((t) => t.id === id);
    // nothing new in the open chat: leave it alone
    if (!now || (was && was.updatedAt === now.updatedAt && !now.activeRunId)) return;
    try {
      const { messages, runIds } = await tr.open(id);
      if (currentRef.current !== id || !quiet()) return;
      update((s) => loadMessages(s, messages));
      for (const runId of runIds) {
        update((s) => watchRun(s, runId));
        follow(runId);
      }
    } catch {
      /* the chat stays as it was */
    }
  }, [follow, refreshThreads, update]);

  const stop = useCallback(async (runId?: RunId) => {
    const tr = transportRef.current;
    const target = runId ?? openRuns(chatRef.current).find((r) => r.status === 'running')?.id ?? openRuns(chatRef.current)[0]?.id;
    if (!tr || !target) return;
    await tr.stop(target).catch(() => {});
  }, []);

  const newThread = useCallback((o: { continueFrom?: boolean } = {}) => {
    // the thread is created with the first message, so an empty "new chat" leaves nothing behind
    setContinueFrom(o.continueFrom ? currentRef.current : null);
    void open(null);
  }, [open]);

  const selectThread = useCallback(
    (id: ThreadId) => {
      if (id === currentRef.current) return;
      setContinueFrom(null);
      void open(id);
    },
    [open],
  );

  const deleteThread = useCallback(
    async (id: ThreadId) => {
      const tr = transportRef.current;
      if (!tr) return;
      await tr.deleteThread(id);
      setThreads((ts) => ts.filter((x) => x.id !== id));
      if (continueRef.current === id) setContinueFrom(null);
      if (id === currentRef.current) void open(null);
    },
    [open],
  );

  const rename = useCallback(async (id: ThreadId, title: string) => {
    const tr = transportRef.current;
    if (!tr) return;
    const t = await tr.updateThread(id, { title });
    setThreads((ts) => ts.map((x) => (x.id === id ? { ...x, ...t } : x)));
  }, []);

  const setArchived = useCallback(
    async (id: ThreadId, archived: boolean) => {
      const tr = transportRef.current;
      if (!tr) return;
      const t = await tr.updateThread(id, { archived });
      setThreads((ts) => ts.map((x) => (x.id === id ? { ...x, ...t, archived } : x)));
      if (archived && id === currentRef.current) void open(null);
    },
    [open],
  );

  const current = useMemo(() => threads.find((t) => t.id === currentId) ?? null, [threads, currentId]);
  const continuing = useMemo(() => (!currentId && continueFrom ? threads.find((t) => t.id === continueFrom) ?? null : null), [threads, currentId, continueFrom]);
  const choice = useMemo<ModelChoice>(() => (current ? { model: current.model ?? null, effort: current.effort ?? null } : pendingChoice), [current, pendingChoice]);

  const setChoice = useCallback(async (c: ModelChoice) => {
    const tr = transportRef.current;
    const id = currentRef.current;
    if (!tr || !id) return setPendingChoice(c);
    // shown at once; the server's answer is the truth
    setThreads((ts) => ts.map((x) => (x.id === id ? { ...x, ...c } : x)));
    const t = await tr.updateThread(id, { model: c.model, effort: c.effort });
    setThreads((ts) => ts.map((x) => (x.id === id ? { ...x, ...t } : x)));
  }, []);

  return {
    mode, threads, currentId, current, chat, loadingMessages, sending, sendError,
    send, resync, models, choice, setChoice, stop, newThread, continuing, deleteThread, selectThread, rename, setArchived, dismissError: () => setSendError(null),
  };
}
