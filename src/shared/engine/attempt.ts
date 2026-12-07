// Scores a recorded play-mode attempt against a score selection. Shared by client (instant
// feedback) and server (authoritative result), so both always agree.

import { notesFromRaw, type RawEvent } from '../midi.js';
import { measureCount, measureOf, measureStart, selectNotes, type HandSel, type Score } from '../score.js';
import { writtenMeasureIndex } from '../repeats.js';
import { scorePlay, timeNotes, type PlayResult } from './play.js';

export interface AttemptSelection {
  hands: HandSel;
  fromMeasure: number;
  toMeasure: number;
  /** quarter notes per minute as played */
  bpm: number;
}

/** Raw event times are ms relative to the first beat of `fromMeasure`, latency already subtracted. */
export function scoreAttempt(score: Score, sel: AttemptSelection, events: RawEvent[], opts: { ignorePitch?: boolean } = {}): PlayResult {
  const beatMs = 60_000 / sel.bpm;
  const origin = measureStart(score, sel.fromMeasure);
  const expected = timeNotes(selectNotes(score, sel), beatMs, origin).map((n) => ({ ...n, beat: n.start - measureStart(score, n.measure) + 1 }));
  const last = measureCount(score) - 1;
  const result = scorePlay(expected, notesFromRaw(events), {
    beatMs,
    ignorePitch: opts.ignorePitch,
    durationCounts: score.durationCounts,
    // a wrong key struck slightly before a bar line belongs to the bar it anticipates
    measureAt: (t) => Math.min(last, Math.max(0, measureOf(score, origin + Math.max(0, t + beatMs * 0.25) / beatMs))),
  });
  // measures are counted as played; with repeats the written number goes along
  for (const m of result.measures) m.written = writtenMeasureIndex(score, m.measure);
  return result;
}
