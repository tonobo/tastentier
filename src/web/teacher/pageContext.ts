// What the learner sees, for the floating chat: each page describes itself (route, kind of page, its state) and the
// chat sends that along with a message, so "what am I doing wrong here?" can be answered. The builders are pure
// (unit-tested); pages publish their context with usePublishPageContext, the chat reads it with usePageContext.

import { useEffect, useSyncExternalStore } from 'react';
import { defineMessages, type Translate } from '../../shared/i18n/core';
import type { PageContext } from '../../shared/teacherChat';

export type { PageContext };

export const contextMsg = defineMessages({
  de: { barOne: 'Takt {a}', barRange: 'Takt {a}–{b}', level: 'Stufe {n}', leftHand: 'linke Hand', rightHand: 'rechte Hand' },
  en: { barOne: 'Bar {a}', barRange: 'Bars {a}–{b}', level: 'Level {n}', leftHand: 'left hand', rightHand: 'right hand' },
});
type T = Translate<typeof contextMsg.de>;

/** Kind of page by its path, for pages without anything more to say (Today, Progress, Settings …). */
export function pageOf(pathname: string): string {
  const p = pathname.replace(/\/+$/, '') || '/';
  if (p === '/') return 'today';
  if (p.startsWith('/ueben/')) return 'practice';
  if (p.startsWith('/lernpfad/')) return 'lesson';
  if (p === '/lernpfad') return 'path';
  if (p.startsWith('/trainer')) return 'trainer';
  const named: Record<string, string> = { '/stuecke': 'pieces', '/lehrer': 'teacher', '/fortschritt': 'progress', '/einstellungen': 'settings' };
  return named[p] ?? 'other';
}

/** The context of a page that publishes nothing: where the learner is, nothing more. */
export function routeContext(pathname: string): PageContext {
  return { route: pathname, page: pageOf(pathname), data: {} };
}

export interface PracticeResultSummary {
  mode: 'learn' | 'play';
  /** notes of the run */
  notes: number;
  wrong: number;
  /** play mode: notes not played (or far off the beat) */
  missed?: number;
  clean: boolean;
  tempoPct?: number;
  /** wrong keys per printed bar number, only bars with any */
  wrongPerBar: Record<string, number>;
}

export interface PracticeContextInput {
  route: string;
  scoreId: string;
  title: string;
  mode: 'learn' | 'play' | 'echo';
  hands: 'both' | 'L' | 'R';
  /** printed bar numbers of the loop; null: the whole piece */
  bars: { from: number; to: number } | null;
  tempoPct: number;
  lesson?: { id: string; title: string } | null;
  last?: PracticeResultSummary | null;
}

/** The practice page: piece, mode, hands, loop, tempo and the last result. */
export function practiceContext(i: PracticeContextInput): PageContext {
  return {
    route: i.route,
    page: 'practice',
    data: {
      scoreId: i.scoreId,
      title: i.title,
      mode: i.mode,
      hands: i.hands === 'L' ? 'left' : i.hands === 'R' ? 'right' : 'both',
      ...(i.bars ? { bars: i.bars } : { bars: 'all' }),
      tempoPct: i.tempoPct,
      ...(i.lesson ? { lesson: i.lesson.title, lessonId: i.lesson.id } : {}),
      ...(i.last ? { lastResult: i.last } : {}),
    },
  };
}

/**
 * Wrong keys per printed bar: from the played measures of a run (with repeats one printed bar can come up more than
 * once) – `written` maps a played measure to the number printed in the music.
 */
export function wrongPerBar(perMeasure: Iterable<[measure: number, wrong: number]>, written: (measure: number) => number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [m, n] of perMeasure) {
    if (!n) continue;
    const bar = String(written(m));
    out[bar] = (out[bar] ?? 0) + n;
  }
  return out;
}

export function lessonContext(i: { route: string; lessonId: string; title: string; unit?: string; completed?: boolean }): PageContext {
  return {
    route: i.route,
    page: 'lesson',
    data: { lessonId: i.lessonId, title: i.title, ...(i.unit ? { unit: i.unit } : {}), ...(i.completed !== undefined ? { completed: i.completed } : {}) },
  };
}

export function trainerContext(i: { route: string; trainer: string; title: string; level?: number | null }): PageContext {
  return { route: i.route, page: 'trainer', data: { trainer: i.trainer, title: i.title, ...(i.level ? { level: i.level } : {}) } };
}

/** What the chip above the message box says ("Alle C finden · Takt 3–4"); null: nothing worth a chip. */
export function contextLabel(ctx: PageContext | null, t: T): string | null {
  if (!ctx) return null;
  const d = ctx.data;
  const title = typeof d.title === 'string' && d.title ? d.title : null;
  if (!title) return null;
  const parts = [title];
  if (ctx.page === 'practice') {
    const bars = d.bars as { from: number; to: number } | 'all' | undefined;
    if (bars && bars !== 'all') parts.push(bars.from === bars.to ? t('barOne', { a: bars.from }) : t('barRange', { a: bars.from, b: bars.to }));
    if (d.hands === 'left') parts.push(t('leftHand'));
    else if (d.hands === 'right') parts.push(t('rightHand'));
  }
  if (ctx.page === 'trainer' && typeof d.level === 'number') parts.push(t('level', { n: d.level }));
  return parts.join(' · ');
}

/** Stable identity of a context: a new chip (after one was removed) only for a different page state. */
export const contextKey = (ctx: PageContext | null) => (ctx ? JSON.stringify(ctx) : '');

// ---------------------------------------------------------------- the store pages publish to

let current: PageContext | null = null;
const listeners = new Set<() => void>();
function set(ctx: PageContext | null) {
  if (contextKey(ctx) === contextKey(current)) return;
  current = ctx;
  for (const fn of listeners) fn();
}

/** A page says what the learner sees; it is taken back when the page goes. */
export function usePublishPageContext(ctx: PageContext | null): void {
  const key = contextKey(ctx);
  useEffect(() => {
    set(ctx);
    return () => {
      if (contextKey(current) === key) set(null);
    };
    // the key is the context
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

/** The context the current page published (null: none). */
export function usePageContext(): PageContext | null {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => current,
    () => null,
  );
}
