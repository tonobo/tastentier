import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CURRICULUM_SCORES, localizedScore } from '../shared/curriculum';
import type { DailyPlan } from '../shared/plan';
import type { Score } from '../shared/score';
import type { Lang } from '../shared/i18n/core';
import type { Settings } from '../shared/settings';
import { useLang, useSetLang, useT } from './i18n';
import { shellMsg } from './shell.i18n';
import { localDay } from '../shared/dates';
import { api, ApiError, uploads, type AppState, type MilestoneRow, type TeacherStatus } from './api';
import { mascotBus } from './mascot/bus';

export interface Toast {
  id: number;
  kind: 'milestone' | 'info' | 'error' | 'success';
  title: string;
  text?: string;
}

interface AppContextValue {
  state: AppState;
  plan: DailyPlan | null;
  teacher: TeacherStatus | null;
  refresh: () => Promise<void>;
  refreshPlan: () => Promise<void>;
  setPlan: (p: DailyPlan) => void;
  saveSettings: (patch: Partial<Settings>) => Promise<void>;
  toast: (t: Omit<Toast, 'id'>) => void;
  celebrate: (milestones: MilestoneRow[]) => void;
  /** curriculum or custom score, with title and licence line in the current language */
  findScore: (id: string) => Score | undefined;
  scoreTitle: (id: string) => string;
}

const Ctx = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState | null>(null);
  const [plan, setPlan] = useState<DailyPlan | null>(null);
  const [teacher, setTeacher] = useState<TeacherStatus | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const t = useT(shellMsg);

  const toast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = nextId.current++;
    setToasts((ts) => [...ts, { ...t, id }]);
    window.setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), t.kind === 'milestone' || t.kind === 'error' ? 7000 : 4500);
  }, []);

  const refresh = useCallback(async () => {
    try {
      setState(await api.state());
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, 'error', String(e)));
    }
  }, []);

  const refreshPlan = useCallback(async () => {
    try {
      setPlan(await api.plan());
    } catch {
      /* the page shows its own fallback */
    }
  }, []);

  useEffect(() => {
    void refresh();
    void refreshPlan();
    api.teacherStatus().then(setTeacher, () => setTeacher(null));
  }, [refresh, refreshPlan]);

  // Runs that could not be sent (no connection, a deploy, an expired login) wait on this device: send them on
  // load, when the connection comes back and when the tab is shown again. They belong to the signed-in user only.
  const userId = state?.user.id ?? null;
  useEffect(() => {
    uploads.setOwner(userId);
    if (!userId) return;
    const flush = () => {
      void uploads.flush().then((n) => {
        if (!n) return;
        toast({ kind: 'info', title: t('uploadedLater', { n }) });
        void refresh();
        void refreshPlan();
      }, () => {});
    };
    flush();
    const onVisible = () => document.visibilityState === 'visible' && flush();
    window.addEventListener('online', flush);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', flush);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, toast, refresh, refreshPlan, t]);

  // A tab left open overnight: when the local day has changed, "today" (plan, streak, due cards) is loaded again
  // as soon as the tab is visible or focused, or within a minute while it stays in front.
  const loadedDay = useRef(localDay());
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'hidden') return;
      const today = localDay();
      if (today === loadedDay.current) return;
      loadedDay.current = today;
      void refresh();
      void refreshPlan();
    };
    const timer = window.setInterval(check, 60_000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [refresh, refreshPlan]);

  // Language: the stored setting wins; on the first load it is not set yet, so the browser's language is saved.
  const lang = useLang();
  const setLang = useSetLang();
  const storedLang = state?.settings.language;
  const hasState = state !== null;
  useEffect(() => {
    if (!hasState) return;
    if (storedLang) setLang(storedLang);
    else void api.saveSettings({ language: lang }).then((r) => setState((s) => (s ? { ...s, settings: r.settings } : s)), () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the stored value changes
  }, [hasState, storedLang, setLang]);

  // Texts the server renders (plan items, milestones, statistics) follow the language: load them again after a switch.
  // `storedLang` changes when the server has saved the choice, so the reload never races the save.
  const loadedLang = useRef<string | null>(null);
  useEffect(() => {
    if (!storedLang) return;
    const first = loadedLang.current === null;
    if (loadedLang.current === storedLang) return;
    loadedLang.current = storedLang;
    if (first) return;
    void refresh();
    void refreshPlan();
  }, [storedLang, refresh, refreshPlan]);

  const saveSettings = useCallback(
    async (patch: Partial<Settings>) => {
      try {
        const r = await api.saveSettings(patch);
        setState((s) => (s ? { ...s, settings: r.settings } : s));
        if (r.newMilestones.length) {
          for (const m of r.newMilestones) toast({ kind: 'milestone', title: t('milestoneToast', { title: m.title }), text: m.description });
          mascotBus.emit('milestone');
          void refresh();
        }
      } catch (e) {
        toast({ kind: 'error', title: t('settingsNotSaved'), text: e instanceof Error ? e.message : undefined });
      }
    },
    [toast, refresh, t],
  );

  const celebrate = useCallback(
    (ms: MilestoneRow[]) => {
      for (const m of ms) toast({ kind: 'milestone', title: t('milestoneToast', { title: m.title }), text: m.description });
      if (ms.length) mascotBus.emit('milestone');
    },
    [toast, t],
  );

  const value = useMemo<AppContextValue | null>(() => {
    if (!state) return null;
    const custom = new Map(state.customScores.map((c) => [c.id, c.score]));
    const findScore = (id: string) => {
      const score = CURRICULUM_SCORES.get(id)?.score ?? custom.get(id);
      return score && localizedScore(score, lang);
    };
    return {
      state, plan, teacher, refresh, refreshPlan, setPlan, saveSettings, toast, celebrate, findScore,
      scoreTitle: (id: string) => findScore(id)?.title ?? id,
    };
  }, [state, plan, teacher, refresh, refreshPlan, saveSettings, toast, celebrate, lang]);

  const dismiss = (id: number) => setToasts((ts) => ts.filter((x) => x.id !== id));
  const closeLabel = t('close');
  if (!value) {
    return (
      <div className="boot">
        {error ? (
          <div className="card boot-card" role="alert">
            <h1>Tastentier</h1>
            <p data-testid="boot-error">{error.status === 401 ? t('notLoggedInPortal') : error.message}</p>
            <button className="btn primary" onClick={() => window.location.reload()}>{t('reload')}</button>
          </div>
        ) : (
          <div className="boot-spinner" aria-label={t('loading')} />
        )}
      </div>
    );
  }
  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`} data-testid={`toast-${t.kind}`} role={t.kind === 'error' ? 'alert' : undefined}>
            <strong>{t.title}</strong>
            {t.text && <span>{t.text}</span>}
            <button type="button" className="toast-close" aria-label={closeLabel} onClick={() => dismiss(t.id)} data-testid="toast-close" />
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

/**
 * Language of the texts the server renders for this learner. Unlike `useLang()` it changes only after the server
 * has stored a new choice: use it as the dependency of effects that load server-rendered text.
 */
export function useDataLang(): Lang {
  const lang = useLang();
  return useApp().state.settings.language ?? lang;
}

export function useApp(): AppContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('AppProvider missing');
  return v;
}
