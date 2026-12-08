// Where the app tells the mascot what happened. Pages call one of these with data they already have; the
// mapping to reactions is pure (moves.ts) and the mascot on screen picks the moves.

import { useEffect, useRef } from 'react';
import { mascotBus } from './bus';
import { practiceEvent, scoreEvent, todayGreeting, type MascotEvent } from './moves';

/** A trainer finished a run or a round: share of right answers (0–1); `clean` for a flawless run. */
export function mascotDrillResult(ratio: number, opts: { clean?: boolean; levelUp?: boolean } = {}): void {
  if (opts.levelUp) return mascotBus.emit('star');
  mascotBus.emit(scoreEvent(ratio, { clean: opts.clean }));
}

/** The part of the practice page's result the mascot looks at. */
export interface PracticeResultLike {
  mode: 'play' | 'learn';
  full: boolean;
  play?: { clean: boolean; accuracy: number };
  learn?: { finished: boolean; lowError: boolean; accuracy: number };
  outcome?: { events: string[] };
}

/** How long to wait for the server's verdict (stars) before reacting to the local result alone. */
const OUTCOME_WAIT_MS = 2500;

function summaryEvent(r: PracticeResultLike): MascotEvent | null {
  const events = r.outcome?.events;
  if (r.mode === 'play' && r.play) return practiceEvent({ mode: 'play', clean: r.play.clean, full: r.full, accuracy: r.play.accuracy, events });
  if (r.mode === 'learn' && r.learn) return practiceEvent({ mode: 'learn', clean: r.learn.lowError, full: r.full, accuracy: r.learn.accuracy, finished: r.learn.finished, events });
  return null;
}

/**
 * Practice page: calm tail-metronome while a play-mode attempt runs, dancing while the app plays the piece,
 * and a reaction to every result (big moves only afterwards).
 */
export function usePracticeMascot({ phase, mode, beatMs, startEpoch, result }: {
  phase: string;
  mode: string;
  beatMs: number;
  startEpoch: number | null;
  result: PracticeResultLike | null;
}): void {
  const bpm = 60_000 / beatMs;
  // ambient loops follow the phase
  useEffect(() => {
    if ((phase === 'countin' || phase === 'running') && mode === 'play') {
      if (startEpoch === null) return;
      mascotBus.emit('playing', { bpm, beatEpoch: startEpoch, subtle: true });
      return () => mascotBus.emit('playing', { stop: true });
    }
    if (phase === 'demo' || phase === 'replay') {
      mascotBus.emit('listening', { bpm });
      return () => mascotBus.emit('listening', { stop: true });
    }
  }, [phase, mode, bpm, startEpoch]);

  // one reaction per result: wait briefly for the saved outcome (it knows about stars)
  const handled = useRef<{ done: boolean; reacted: MascotEvent | null; timer: number }>({ done: false, reacted: null, timer: 0 });
  useEffect(() => {
    const h = handled.current;
    if (!result) {
      window.clearTimeout(h.timer);
      h.done = false;
      h.reacted = null;
      return;
    }
    const fresh = !result.outcome;
    if (fresh) {
      // a new local result: react after a moment unless the outcome comes first
      window.clearTimeout(h.timer);
      h.done = false;
      h.reacted = null;
      h.timer = window.setTimeout(() => {
        const ev = summaryEvent(result);
        h.done = true;
        h.reacted = ev;
        if (ev) mascotBus.emit(ev);
      }, OUTCOME_WAIT_MS);
      return;
    }
    const ev = summaryEvent(result);
    if (!h.done) {
      window.clearTimeout(h.timer);
      h.done = true;
      h.reacted = ev;
      if (ev) mascotBus.emit(ev);
    } else if (ev === 'star' && h.reacted !== 'star') {
      // the verdict arrived late but brought a star: that is worth a second reaction
      h.reacted = ev;
      mascotBus.emit(ev);
    }
  }, [result]);
  useEffect(() => () => window.clearTimeout(handled.current.timer), []);
}

const GREETED_KEY = 'tastentier.mascot.greeted';
const GOAL_KEY = 'tastentier.mascot.goal';
const IDLE_LONG_MS = 90_000;

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function store(key: string, v: string): void {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* storage blocked */
  }
}

/** Today page: greeting once a day (sleepy after a long break), plan done, weekly goal, waiting for a review. */
export function useTodayMascot({ today, lastPracticeBefore, practisedToday, planDone, goalReachedToday, waiting, tip }: {
  today: string;
  lastPracticeBefore: string | null;
  practisedToday: boolean;
  planDone: boolean;
  goalReachedToday: boolean;
  waiting: boolean;
  tip: string | null;
}): void {
  // greeting (the hero mascot subscribes in its own effect, which runs before this one)
  useEffect(() => {
    const g = todayGreeting({ today, lastPracticeBefore, practisedToday, greetedOn: stored(GREETED_KEY) });
    if (!g) return;
    const id = window.setTimeout(() => {
      store(GREETED_KEY, today);
      mascotBus.emit(g);
    }, 350);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page visit
  }, []);

  // plan finished while the page is open
  const prevDone = useRef(planDone);
  useEffect(() => {
    if (planDone && !prevDone.current) mascotBus.emit('planDone');
    prevDone.current = planDone;
  }, [planDone]);

  // weekly goal reached: celebrated once
  useEffect(() => {
    if (!goalReachedToday || stored(GOAL_KEY) === today) return;
    const id = window.setTimeout(() => {
      store(GOAL_KEY, today);
      mascotBus.emit('goalReached');
    }, 1200);
    return () => window.clearTimeout(id);
  }, [goalReachedToday, today]);

  // drum roll while the review is being written, then the tip
  useEffect(() => {
    if (!waiting) return;
    mascotBus.emit('waiting');
    return () => mascotBus.emit('waiting', { stop: true });
  }, [waiting]);
  const prevTip = useRef(tip);
  useEffect(() => {
    if (tip && tip !== prevTip.current) mascotBus.emit('tip');
    prevTip.current = tip;
  }, [tip]);

  // nothing happens for a long while: a glance at the watch, once in a while (never a reminder text)
  useEffect(() => {
    let id = 0;
    const arm = () => {
      window.clearTimeout(id);
      id = window.setTimeout(() => mascotBus.emit('idleLong'), IDLE_LONG_MS);
    };
    const events = ['pointerdown', 'keydown', 'scroll'] as const;
    for (const e of events) window.addEventListener(e, arm, { passive: true });
    arm();
    return () => {
      window.clearTimeout(id);
      for (const e of events) window.removeEventListener(e, arm);
    };
  }, []);
}
