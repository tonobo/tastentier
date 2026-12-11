// The guided flow of the practice page, as pure functions (unit-tested): the one sentence that says what to
// do now, the buttons that lead on from a result, and whether a piece looks memorized (played from memory rather
// than read). Only reads progress and stored attempts; nothing here changes what an attempt means.

import { playedLoop, writtenBarCount } from '../../shared/excerpt';
import { CLEAN_RUNS_PER_STEP, ladderComplete, ladderTempo, type PieceProgress } from '../../shared/progress';
import { handsOf, measureCount, type HandSel, type Score } from '../../shared/score';

export type Mode = 'learn' | 'play';

/** The sentence above the start button: what to do now. Keys of practiceMsg. */
export type NowKey =
  | 'nowLearnGuided' | 'nowLearnFirst' | 'nowLearnAgain'
  | 'nowPlayFirst' | 'nowPlay' | 'nowPlayBelow' | 'nowPlayStar3' | 'nowPlayDone' | 'nowPassage';

export interface NowInput {
  mode: Mode;
  progress?: PieceProgress;
  guided: boolean;
  /** whole piece, both hands */
  full: boolean;
  tempoPct: number;
}

export function nowAdvice({ mode, progress, guided, full, tempoPct }: NowInput): { key: NowKey; pct: number; n: number } {
  const step = progress ? ladderTempo(progress) : 60;
  const left = Math.max(1, CLEAN_RUNS_PER_STEP - (progress?.cleanStreak ?? 0));
  const out = (key: NowKey, pct = tempoPct) => ({ key, pct, n: left });
  if (mode === 'learn') {
    if (progress?.learnDone) return out('nowLearnAgain');
    return out(guided ? 'nowLearnGuided' : 'nowLearnFirst');
  }
  if (!full) return out('nowPassage');
  if (!progress?.learnDone) return out('nowPlayFirst');
  if (progress.stars >= 3) return out('nowPlayDone');
  if (ladderComplete(progress)) return out('nowPlayStar3');
  if (tempoPct < step) return out('nowPlayBelow', step);
  return out('nowPlay');
}

/** A button under a result. `tempo` is the tempo (%) the next run uses. */
export type ResultAction =
  | { kind: 'again'; tempo: number }
  | { kind: 'play'; tempo: number }
  | { kind: 'tempo'; tempo: number }
  | { kind: 'slower'; tempo: number }
  | { kind: 'noNames'; tempo: number }
  | { kind: 'whole'; tempo: number }
  | { kind: 'plan' };

export interface ResultInput {
  mode: Mode;
  /** learn mode: wrong keys in the run – with any, playing it once more without a slip comes before the metronome */
  wrong?: number;
  /** the run counted as clean (play) or low-error and finished (learn) */
  clean: boolean;
  finished: boolean;
  full: boolean;
  tempoPct: number;
  /** progress after the run (undefined while it is being saved) */
  progress?: PieceProgress;
  events: string[];
}

/** The way on from a result: the first action is the primary one; "back to the plan" is always last. */
export function resultActions({ mode, wrong = 0, clean, finished, full, tempoPct, progress, events }: ResultInput): ResultAction[] {
  const step = progress ? ladderTempo(progress) : tempoPct;
  const acts: ResultAction[] = [];
  const again = { kind: 'again' as const, tempo: tempoPct };
  if (mode === 'learn') {
    if (finished && clean && full && !events.includes('hintsBlocked')) {
      // a slip or two still counts as low-error, but the keys are not found yet: once more first, the metronome stays on offer
      if (wrong > 0) acts.push(again, { kind: 'play', tempo: step });
      else acts.push({ kind: 'play', tempo: step }, again);
    }
    else acts.push(again);
  } else if (!full) {
    if (events.includes('passageReady')) acts.push({ kind: 'whole', tempo: step }, again);
    else acts.push(again);
    if (!clean && tempoPct > 40) acts.push({ kind: 'slower', tempo: Math.max(40, tempoPct - 10) });
  } else if (!clean) {
    acts.push(again);
    if (tempoPct > 40) acts.push({ kind: 'slower', tempo: Math.max(40, tempoPct - 10) });
  } else if (events.includes('namesBlocked')) {
    acts.push({ kind: 'noNames', tempo: tempoPct });
  } else if (events.includes('ladderUp') && progress && !ladderComplete(progress)) {
    acts.push({ kind: 'tempo', tempo: step }, again);
  } else if (progress && (progress.stars >= 3 || ladderComplete(progress))) {
    acts.push({ kind: 'plan' }, again);
    return acts;
  } else if (progress && tempoPct < step) {
    acts.push({ kind: 'tempo', tempo: step }, again);
  } else {
    acts.push(again);
  }
  acts.push({ kind: 'plan' });
  return acts;
}

/** What the memorization check needs of a stored attempt (AttemptListItem). */
export interface AttemptLite {
  mode: Mode;
  full: boolean;
  clean: boolean;
  finished: boolean;
  durationMs: number;
  day: string;
}

/** Learn runs faster than this per grip are not read note by note: the hands know the way. */
export const FLUENT_MS_PER_GRIP = 1100;
/** Fluent clean full runs (on at least two days) after which a piece counts as memorized. */
export const MEMORIZED_RUNS = 3;

/**
 * The piece is probably played from memory: several fluent, clean runs of the whole piece on different days
 * (a learn run counts as fluent when it hardly waited for the cursor), or three stars. Only a hint – the app
 * cannot see where the eyes are.
 */
export function looksMemorized(progress: PieceProgress | undefined, recent: AttemptLite[], grips: number): boolean {
  if (!progress) return false;
  if (progress.stars >= 3) return true;
  const fluent = recent.filter((a) => a.full && a.clean && a.finished && (a.mode === 'play' || (grips > 0 && a.durationMs / grips <= FLUENT_MS_PER_GRIP)));
  return fluent.length >= MEMORIZED_RUNS && new Set(fluent.map((a) => a.day)).size >= 2;
}

/**
 * Presets of a link into the practice page:
 *   mode=play|learn, hands=L|R, tempo=60, bars=7-8 (bars as printed in the music – also with repeat signs),
 *   preset=teacher (the page says what was preset; the teacher's "practise now" button).
 * Plan links, tips and the skill overview still emit the older names, which stay accepted: modus=spiel|lern,
 * haende=R|L, von=1 &bis=4 (played measures, 1-based), hilfen=aus. `bars` wins over von/bis.
 */
export interface PracticePresets {
  mode?: Mode;
  hands?: HandSel;
  /** played measures to loop (0-based, inclusive) */
  loop?: [number, number];
  /** the printed bars of `bars` */
  bars?: [number, number];
  tempoPct?: number;
  aidsOff: boolean;
  fromTeacher: boolean;
}

export function practicePresets(params: URLSearchParams, score: Score): PracticePresets {
  const out: PracticePresets = { aidsOff: params.get('hilfen') === 'aus', fromTeacher: params.get('preset') === 'teacher' };
  const mode = params.get('mode') ?? params.get('modus');
  if (mode === 'play' || mode === 'spiel') out.mode = 'play';
  else if (mode === 'learn' || mode === 'lern') out.mode = 'learn';
  const h = params.get('hands') ?? params.get('haende');
  if ((h === 'R' || h === 'L') && handsOf(score).length === 2) out.hands = h;
  const q = Number(params.get('tempo'));
  if (params.get('tempo') && Number.isFinite(q) && q >= 40 && q <= 150) out.tempoPct = q;
  const mCount = measureCount(score);
  const bars = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(params.get('bars') ?? '');
  if (bars) {
    const count = writtenBarCount(score);
    const a = Math.min(count, Math.max(1, Number(bars[1])));
    const b = Math.min(count, Math.max(a, Number(bars[2] ?? bars[1])));
    out.bars = [a, b];
    out.loop = playedLoop(score, a, b);
  } else if (params.get('von') || params.get('bis')) {
    const m = (name: string, fallback: number) => {
      const v = Number(params.get(name));
      return Number.isInteger(v) && v >= 1 ? Math.min(mCount, v) - 1 : fallback;
    };
    const a = m('von', 0);
    const b = m('bis', mCount - 1);
    out.loop = [Math.min(a, b), Math.max(a, b)];
  }
  return out;
}
