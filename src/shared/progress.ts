// Tempo ladder, stars, passage ladders and spaced review per piece.
//
// Rules (scoring version 2):
// - The ladder never jumps: a clean full run above the step tempo counts as one run of the current step.
// - ★   = the notes are learned: a low-error learn run with few key hints, or a clean full run with metronome.
// - ★★  = the 80 % step is completed (three clean runs in a row), without note names.
// - ★★★ = the whole ladder is completed and clean 100 % runs exist on at least two different days (retention, not form of the day).
// - Review: only the first full play run of a day near the best clean tempo is the "cold" check. Passed: interval × 2.5,
//   failed: × 0.4 (at least 2 days). Runs below that tempo change nothing.
// - Loops and single hands climb a small ladder of their own per passage.

import { getUnit, lessonForScore } from './curriculum/index.js';
import { addDays } from './dates.js';

export const LADDER = [60, 70, 80, 90, 100] as const;
export const CLEAN_RUNS_PER_STEP = 3;
/** ladder index from which clean runs only count without note names (the 80 % step) */
export const NAMES_OFF_FROM_IDX = 2;
/** unclean runs on one step (on at least two days) after which the app offers to go one step back */
export const STEP_BACK_AFTER = 6;
export const MAX_PASSAGES = 12;

export interface PassageProgress {
  /** index into LADDER of the step being worked on; LADDER.length when the passage ladder is completed */
  ladderIdx: number;
  cleanStreak: number;
  plays: number;
  lastPlayed: string;
}

export interface PieceProgress {
  stars: 0 | 1 | 2 | 3;
  /** index into LADDER of the step currently being worked on */
  ladderIdx: number;
  /** consecutive clean runs on the current step */
  cleanStreak: number;
  /** highest tempo (%) with a clean full run */
  bestCleanTempo: number;
  learnDone: boolean;
  plays: number;
  cleanRuns: number;
  reviewIntervalDays: number;
  reviewDue: string | null;
  lastPlayed: string | null;
  firstPlayed: string | null;
  /** finished full runs in learn mode */
  learnRuns: number;
  /** full runs in play mode */
  fullPlays: number;
  lastFullPlayDay: string | null;
  /** different days with a counting clean run on the top step (at most two are kept) */
  topCleanDays: string[];
  /** unclean full runs on the current step since the last counting clean run, and the days they happened on */
  stepUnclean: number;
  stepUncleanDays: string[];
  /** small ladders for loops and single hands, keyed by passageKey() */
  passages: Record<string, PassageProgress>;
}

export function emptyProgress(): PieceProgress {
  return {
    stars: 0, ladderIdx: 0, cleanStreak: 0, bestCleanTempo: 0, learnDone: false, plays: 0, cleanRuns: 0,
    reviewIntervalDays: 0, reviewDue: null, lastPlayed: null, firstPlayed: null, learnRuns: 0, fullPlays: 0, lastFullPlayDay: null,
    topCleanDays: [], stepUnclean: 0, stepUncleanDays: [], passages: {},
  };
}

/** Which aids were visible during an attempt. Stored with every attempt. */
export interface AttemptAids {
  /** note names under the notes at any time during the run */
  noteNames: boolean;
  /** key marking switched on (learn mode) */
  keyHighlight: boolean;
  metronome: boolean;
  /** learn mode: events for which the key marking actually appeared (after hesitating or after a wrong key) */
  hintsShown: number;
  /** learn mode: delay before the marking appears; 0 = immediately, null = never */
  hintDelayMs: number | null;
}

export interface AttemptSummary {
  mode: 'learn' | 'play';
  /** whole piece with all of its hands */
  full: boolean;
  tempoPct: number;
  /** play mode: clean run; learn mode: finished with few mistakes */
  clean: boolean;
  day: string;
  /** learn mode: the run reached the end (default true) */
  finished?: boolean;
  aids?: Pick<AttemptAids, 'noteNames'>;
  /** learn mode: false when too many key hints were needed for the first star */
  hintsOk?: boolean;
  /** loops and single hands: passageKey() of the selection */
  passage?: string;
}

export type ProgressEvent =
  | 'star1' | 'star2' | 'star3' | 'ladderUp' | 'ladderDone' | 'cleanRun'
  /** the ladder is complete, the third star needs one more clean 100 % run on another day */
  | 'star3Pending'
  /** clean, but with note names on a step that only counts without them */
  | 'namesBlocked'
  /** low-error learn run, but with too many key hints for the first star */
  | 'hintsBlocked'
  | 'passageUp'
  /** the passage is as far as the whole piece: time to put it back into context */
  | 'passageReady'
  | 'reviewPassed' | 'reviewFailed';

export function ladderTempo(p: Pick<PieceProgress, 'ladderIdx'>): number {
  return LADDER[Math.min(p.ladderIdx, LADDER.length - 1)];
}

export function ladderComplete(p: Pick<PieceProgress, 'ladderIdx' | 'cleanStreak'>): boolean {
  return p.ladderIdx >= LADDER.length - 1 && p.cleanStreak >= CLEAN_RUNS_PER_STEP;
}

/** Tempo for a review run: the highest ladder step that already had a clean run. */
export function reviewTempo(p: Pick<PieceProgress, 'bestCleanTempo'>): number {
  let t: number = LADDER[0];
  for (const step of LADDER) if (step <= p.bestCleanTempo) t = step;
  return t;
}

export function passageKey(hands: string, fromMeasure: number, toMeasure: number): string {
  return `${hands}|${fromMeasure}-${toMeasure}`;
}

export function passageTempo(ps: Pick<PassageProgress, 'ladderIdx'> | undefined, piece?: Pick<PieceProgress, 'ladderIdx'>): number {
  if (!ps) return LADDER[Math.max(0, Math.min(LADDER.length - 1, (piece?.ladderIdx ?? 0) - 1))];
  return LADDER[Math.min(ps.ladderIdx, LADDER.length - 1)];
}

/** The passage has completed the step the whole piece is working on. */
export function passageSits(piece: Pick<PieceProgress, 'ladderIdx'>, ps: PassageProgress | undefined): boolean {
  return !!ps && ps.ladderIdx - 1 >= Math.min(piece.ladderIdx, LADDER.length - 1);
}

function applyPassage(p: PieceProgress, a: AttemptSummary, events: ProgressEvent[]): void {
  if (!a.passage) return;
  const prev = p.passages[a.passage] ?? { ladderIdx: Math.max(0, Math.min(LADDER.length - 1, p.ladderIdx) - 1), cleanStreak: 0, plays: 0, lastPlayed: a.day };
  const ps: PassageProgress = { ...prev, plays: prev.plays + 1, lastPlayed: a.day };
  const open = ps.ladderIdx < LADDER.length;
  if (open && a.tempoPct >= passageTempo(ps)) {
    if (a.clean) {
      ps.cleanStreak++;
      if (ps.cleanStreak >= CLEAN_RUNS_PER_STEP) {
        ps.ladderIdx++;
        ps.cleanStreak = 0;
        events.push('passageUp');
        if (passageSits(p, ps)) events.push('passageReady');
      }
    } else {
      ps.cleanStreak = 0;
    }
  }
  p.passages[a.passage] = ps;
  const keys = Object.keys(p.passages);
  if (keys.length > MAX_PASSAGES) {
    keys.sort((x, y) => p.passages[x].lastPlayed.localeCompare(p.passages[y].lastPlayed));
    for (const k of keys.slice(0, keys.length - MAX_PASSAGES)) if (k !== a.passage) delete p.passages[k];
  }
}

export function applyAttempt(prev: PieceProgress, a: AttemptSummary): { progress: PieceProgress; events: ProgressEvent[] } {
  const p: PieceProgress = {
    ...emptyProgress(), ...prev, plays: prev.plays + 1, lastPlayed: a.day, firstPlayed: prev.firstPlayed ?? a.day,
    topCleanDays: [...(prev.topCleanDays ?? [])], stepUncleanDays: [...(prev.stepUncleanDays ?? [])], passages: { ...(prev.passages ?? {}) },
  };
  const events: ProgressEvent[] = [];
  const star = (n: 1 | 2 | 3) => {
    if (p.stars < n) {
      p.stars = n;
      events.push(`star${n}` as ProgressEvent);
    }
  };
  if (!a.full) {
    if (a.mode === 'play') applyPassage(p, a, events);
    return { progress: p, events };
  }

  if (a.mode === 'learn') {
    if (a.finished !== false) p.learnRuns++;
    if (a.clean) {
      if (a.hintsOk === false) {
        events.push('hintsBlocked');
      } else {
        p.learnDone = true;
        star(1);
      }
    }
    return { progress: p, events };
  }

  const top = LADDER.length - 1;
  const firstToday = prev.lastFullPlayDay !== a.day;
  const wasComplete = ladderComplete(prev);
  const stepTempo = ladderTempo(p);
  const atStep = a.tempoPct >= stepTempo;
  const coldTempo = reviewTempo(prev) - 10;
  p.fullPlays++;
  p.lastFullPlayDay = a.day;

  if (a.clean) {
    events.push('cleanRun');
    p.cleanRuns++;
    p.bestCleanTempo = Math.max(p.bestCleanTempo, a.tempoPct);
    // a clean run with metronome proves more than a learn run
    p.learnDone = true;
    star(1);
    if (atStep && a.aids?.noteNames && p.ladderIdx >= NAMES_OFF_FROM_IDX) {
      events.push('namesBlocked');
    } else if (atStep) {
      p.stepUnclean = 0;
      p.stepUncleanDays = [];
      if (p.ladderIdx < top) {
        // no jumps: a clean run at a faster tempo is one clean run of the current step
        p.cleanStreak++;
        if (p.cleanStreak >= CLEAN_RUNS_PER_STEP) {
          p.ladderIdx++;
          p.cleanStreak = 0;
          events.push('ladderUp');
        }
      } else {
        if (!p.topCleanDays.includes(a.day) && p.topCleanDays.length < 2) p.topCleanDays.push(a.day);
        if (p.cleanStreak < CLEAN_RUNS_PER_STEP) {
          p.cleanStreak++;
          if (p.cleanStreak >= CLEAN_RUNS_PER_STEP) events.push('ladderDone');
        }
      }
    }
    if (p.ladderIdx > NAMES_OFF_FROM_IDX) star(2);
    if (ladderComplete(p)) {
      star(2);
      if (p.topCleanDays.length >= 2) star(3);
      else if (!wasComplete) events.push('star3Pending');
    }
  } else if (atStep && !wasComplete) {
    p.cleanStreak = 0;
    p.stepUnclean++;
    if (!p.stepUncleanDays.includes(a.day)) p.stepUncleanDays = [...p.stepUncleanDays, a.day].slice(-3);
  }

  // spaced review
  if (!p.reviewDue) {
    if (a.clean) {
      p.reviewIntervalDays = 2;
      p.reviewDue = addDays(a.day, 2);
    }
  } else if (firstToday && a.tempoPct >= coldTempo) {
    const due = a.day >= p.reviewDue;
    if (a.clean && due) {
      p.reviewIntervalDays = p.reviewIntervalDays <= 0 ? 2 : Math.min(60, Math.round(p.reviewIntervalDays * 2.5));
      p.reviewDue = addDays(a.day, p.reviewIntervalDays);
      events.push('reviewPassed');
    } else if (!a.clean && (due || p.reviewIntervalDays > 2)) {
      // a slip at the cold check shortens the interval, it does not start over
      p.reviewIntervalDays = Math.max(2, Math.round(p.reviewIntervalDays * 0.4));
      p.reviewDue = addDays(a.day, p.reviewIntervalDays);
      events.push('reviewFailed');
    }
  }
  return { progress: p, events };
}

/** Many unclean runs on one step over at least two days: going one step back is the faster way. */
export function stepBackOffer(p: PieceProgress | undefined): boolean {
  return !!p && p.ladderIdx > 0 && !ladderComplete(p) && p.stepUnclean >= STEP_BACK_AFTER && (p.stepUncleanDays?.length ?? 0) >= 2;
}

export function stepBack(prev: PieceProgress): PieceProgress {
  if (prev.ladderIdx <= 0) return prev;
  return { ...prev, ladderIdx: prev.ladderIdx - 1, cleanStreak: 0, stepUnclean: 0, stepUncleanDays: [] };
}

/** Pieces of unit 1 are played before reading starts: the key marking stays on and does not cost the star. */
export function isGuidedScore(scoreId: string): boolean {
  const lesson = lessonForScore(scoreId);
  return !!lesson && getUnit(lesson.unitId)?.n === 1;
}

export const KEY_HINT_DELAY_MS = 2000;
export const KEY_HINT_DELAY_LEARNED_MS = 3500;

export interface Guidance {
  noteNames: boolean;
  keyHighlight: boolean;
  /** learn mode: the key marking appears after this hesitation or after a wrong key; 0 = immediately */
  keyHintDelayMs: number;
}

/** How much guidance to show by default: fades with progress ("guidance fading"). */
export function guidanceFor(p: PieceProgress | undefined, opts: { guided?: boolean } = {}): Guidance {
  const delay = opts.guided ? 0 : p?.learnDone ? KEY_HINT_DELAY_LEARNED_MS : KEY_HINT_DELAY_MS;
  if (!p || (!p.learnDone && p.plays < 3)) return { noteNames: true, keyHighlight: true, keyHintDelayMs: delay };
  // unit 1 is played before reading starts: the key marking stays on by default however far the piece has come
  if ((p.stars < 2 && p.ladderIdx < 2) || opts.guided) return { noteNames: false, keyHighlight: true, keyHintDelayMs: delay };
  return { noteNames: false, keyHighlight: false, keyHintDelayMs: delay };
}
