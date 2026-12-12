// One teacher chat for the whole app: the /lehrer page and the floating panel show the same threads and runs, and a
// run goes on when the panel closes or the learner moves to another page. Mounted once in the shell.
//
// It also knows whether anyone is looking: an answer that ends while neither the page nor the panel is open is
// "unseen" (a dot on the mascot) until the learner opens the chat again.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useApp } from '../state';
import { openRuns } from './chatState';
import { useTeacherChat, type TeacherChat } from './useTeacherChat';

const WIDE_KEY = 'tastentier.chatPanel.wide';

export interface SharedTeacherChat {
  chat: TeacherChat;
  /** a run is working or waiting */
  active: boolean;
  /** an answer arrived while no chat was on screen */
  unseen: boolean;
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
  /** the wider panel (desktop) */
  wide: boolean;
  setWide: (wide: boolean) => void;
  /** called when a run ends (the page reloads its notes) */
  onRunDone: (fn: () => void) => () => void;
  /** a chat is on screen until the returned function is called: answers are seen */
  registerViewer: () => () => void;
}

const Ctx = createContext<SharedTeacherChat | null>(null);

function readWide(): boolean {
  try {
    return localStorage.getItem(WIDE_KEY) === '1';
  } catch {
    return false;
  }
}

export function TeacherChatProvider({ children }: { children: ReactNode }) {
  const { refresh, refreshPlan } = useApp();
  const { pathname } = useLocation();
  const listeners = useRef(new Set<() => void>());
  const viewers = useRef(0);
  const [unseen, setUnseen] = useState(false);
  const [panelOpen, setPanelOpenState] = useState(false);
  const [wide, setWideState] = useState(readWide);

  const chat = useTeacherChat({
    onRunDone: () => {
      void refresh();
      void refreshPlan();
      for (const fn of listeners.current) fn();
      if (viewers.current === 0) setUnseen(true);
    },
  });
  const active = openRuns(chat.chat).length > 0 || chat.sending;
  const resync = useRef(chat.resync);
  resync.current = chat.resync;

  const onRunDone = useCallback((fn: () => void) => {
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, []);

  const registerViewer = useCallback(() => {
    viewers.current += 1;
    setUnseen(false);
    // the chat comes on screen: what was written elsewhere since (another device) shows up
    if (viewers.current === 1) void resync.current();
    return () => {
      viewers.current -= 1;
    };
  }, []);

  const setPanelOpen = useCallback((open: boolean) => setPanelOpenState(open), []);
  const setWide = useCallback((v: boolean) => {
    setWideState(v);
    try {
      localStorage.setItem(WIDE_KEY, v ? '1' : '0');
    } catch {
      /* private mode */
    }
  }, []);

  // the full chat page is the chat: the panel gives way to it
  useEffect(() => {
    if (pathname === '/lehrer') setPanelOpenState(false);
  }, [pathname]);

  const value = useMemo<SharedTeacherChat>(
    () => ({ chat, active, unseen, panelOpen, setPanelOpen, wide, setWide, onRunDone, registerViewer }),
    [chat, active, unseen, panelOpen, setPanelOpen, wide, setWide, onRunDone, registerViewer],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSharedTeacherChat(): SharedTeacherChat {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSharedTeacherChat outside TeacherChatProvider');
  return v;
}

/** The chat is on screen while `on` (the page, the open panel): answers that arrive are seen. */
export function useChatViewer(on: boolean): void {
  const { registerViewer } = useSharedTeacherChat();
  useEffect(() => (on ? registerViewer() : undefined), [on, registerViewer]);
}
