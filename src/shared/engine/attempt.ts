// Scores a recorded play-mode attempt against a score selection. Shared by client (instant
// feedback) and server (authoritative result), so both always agree.

import { hasPedalEvents, notesFromRaw, pedalIntervals, type RawEvent } from '../midi.js';
import { EPS, measureCount, measureLength, measureOf, measureStart, selectNotes, type HandSel, type Score } from '../score.js';
import { writtenMeasureIndex } from '../repeats.js';
import type { PedalMode, PedalSpanMs } from './pedal.js';
import { scorePlay, timeNotes, type PlayOptions, type PlayResult } from './play.js';

export interface AttemptSelection {
  hands: HandSel;
  fromMeasure: number;
  toMeasure: number;
  /** quarter notes per minute as played */
  bpm: number;
}

export interface AttemptOptions {
  ignorePitch?: boolean;
  /**
   * Does the sustain pedal count? 'auto' (default): when the run contains pedal messages – a keyboard without a
   * pedal (or the on-screen keys) never sends any, so the pedal marks cannot make such a run fail. 'on': a pedal is
   * connected, a run without pedal misses every mark. 'off': never evaluated.
   */
  pedal?: PedalMode;
}

/**
 * The written pedal marks of a selection on its written timeline (ms from the first beat of `fromMeasure`), and the
 * stretches in between without pedal. Marks that begin before the selection are left out but are no gap either.
 */
export function pedalMarks(score: Score, sel: Pick<AttemptSelection, 'fromMeasure' | 'toMeasure'>, beatMs: number): Pick<NonNullable<PlayOptions['pedal']>, 'spans' | 'gaps'> {
  const origin = measureStart(score, sel.fromMeasure);
  const end = measureStart(score, sel.toMeasure) + measureLength(score, sel.toMeasure);
  const ms = (beat: number) => (beat - origin) * beatMs;
  const all = [...(score.pedals ?? [])].sort((a, b) => a.start - b.start).filter((p) => p.end > origin + EPS && p.start < end - EPS);
  const spans: PedalSpanMs[] = [];
  const gaps: Omit<PedalSpanMs, 'change'>[] = [];
  let cursor = origin;
  let prevEnd = -Infinity;
  for (const p of all) {
    if (p.start > cursor + EPS) gaps.push({ start: ms(cursor), end: ms(p.start), startBeat: cursor, endBeat: p.start, measure: measureOf(score, cursor) });
    const e = Math.min(p.end, end);
    if (p.start >= origin - EPS) {
      spans.push({ start: ms(p.start), end: ms(e), startBeat: p.start, endBeat: e, measure: measureOf(score, p.start), change: Math.abs(p.start - prevEnd) < EPS });
    }
    prevEnd = p.end;
    cursor = Math.max(cursor, e);
  }
  if (all.length && cursor < end - EPS) gaps.push({ start: ms(cursor), end: ms(end), startBeat: cursor, endBeat: end, measure: measureOf(score, cursor) });
  return { spans, gaps };
}

/** Raw event times are ms relative to the first beat of `fromMeasure`, latency already subtracted. */
export function scoreAttempt(score: Score, sel: AttemptSelection, events: RawEvent[], opts: AttemptOptions = {}): PlayResult {
  const beatMs = 60_000 / sel.bpm;
  const origin = measureStart(score, sel.fromMeasure);
  const expected = timeNotes(selectNotes(score, sel), beatMs, origin).map((n) => ({ ...n, beat: n.start - measureStart(score, n.measure) + 1 }));
  const last = measureCount(score) - 1;
  const mode = opts.pedal ?? 'auto';
  const heard = hasPedalEvents(events);
  const marks = score.pedals?.length && mode !== 'off' ? pedalMarks(score, sel, beatMs) : null;
  const result = scorePlay(expected, notesFromRaw(events), {
    beatMs,
    ignorePitch: opts.ignorePitch,
    durationCounts: score.durationCounts,
    fermataCounts: score.fermataCounts,
    pedal: marks?.spans.length ? { ...marks, intervals: pedalIntervals(events), heard, counts: mode === 'on' || heard } : undefined,
    // a wrong key struck slightly before a bar line belongs to the bar it anticipates
    measureAt: (t) => Math.min(last, Math.max(0, measureOf(score, origin + Math.max(0, t + beatMs * 0.25) / beatMs))),
  });
  // measures are counted as played; with repeats the written number goes along
  for (const m of result.measures) m.written = writtenMeasureIndex(score, m.measure);
  return result;
}
