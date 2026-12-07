// Play mode ("Prüfung"): strict scoring of pitch, timing and note length against the score.
// The windows are fixed and versioned so that results stay comparable over months.

import { velocityMeasurable, type PedalInterval, type PlayedNote } from '../midi.js';
import type { ExpectedNote, Hand } from '../score.js';
import { pedalOk, scorePedal, type PedalResult, type PedalSpanMs } from './pedal.js';

/**
 * Version 2 (2026-12): windows as in the research notes (perfekt max(40 ms, 1/16 beat), gut max(90 ms, 1/8 beat),
 * ok max(140 ms, 20 %)), clean from 85 % "gut", ghost notes do not count as wrong notes. Attempts scored with
 * version 1 are kept as they are and never re-scored.
 */
export const SCORING_VERSION = 2;

/** share of notes that must be at least "gut" for a clean run */
export const CLEAN_GOOD_SHARE = 0.85;
/**
 * Exercises about note duration (rests, staccato, legato, ties – `Score.durationCounts`): share of the
 * notes that may be released too early or held into a rest in a clean run. One slip is always allowed.
 */
export const DURATION_TOLERANCE = 0.1;

/** How many duration errors a clean run of a duration exercise with `total` notes may have. */
export function durationErrorLimit(total: number): number {
  return Math.max(1, Math.floor(total * DURATION_TOLERANCE));
}

export type Judgment = 'perfekt' | 'gut' | 'ok' | 'verpasst';

/**
 * Fermata: the note should sound clearly longer than written (about 1.5–2×). Held for at least this share of
 * its written value it counts as held – lenient on purpose.
 */
export const FERMATA_HOLD_MIN = 1.3;

/** Longest pause after a fermata the timeline follows: twice the written value, at least two beats. */
export function fermataMaxPause(writtenMs: number, beatMs: number): number {
  return Math.max(2 * writtenMs, 2 * beatMs);
}

export interface Windows {
  perfekt: number;
  gut: number;
  ok: number;
  /** notes of the right pitch inside this window are attributed (as early/late) instead of counted as wrong notes */
  match: number;
}

/** Timing windows in ms for a given beat length (quarter note) in ms. */
export function windowsFor(beatMs: number): Windows {
  const ok = Math.max(140, 0.2 * beatMs);
  return {
    perfekt: Math.max(40, beatMs / 16),
    gut: Math.max(90, beatMs / 8),
    ok,
    match: Math.max(ok, Math.min(0.45 * beatMs, 450)),
  };
}

export function judge(absDeltaMs: number, w: Windows): Judgment {
  if (absDeltaMs <= w.perfekt) return 'perfekt';
  if (absDeltaMs <= w.gut) return 'gut';
  if (absDeltaMs <= w.ok) return 'ok';
  return 'verpasst';
}

export interface NoteResult {
  idx: number;
  pitch: number;
  hand: Hand;
  measure: number;
  judgment: Judgment;
  /** signed timing error in ms (+ = late); undefined when the note was not played at all */
  delta?: number;
  vel?: number;
  /** held duration relative to the written duration */
  heldRatio?: number;
  shortRelease?: boolean;
  /** held clearly into a rest that follows in the same hand (information only) */
  overHold?: boolean;
  /** position inside the measure in quarter notes, 1-based (when the caller knows the score) */
  beat?: number;
  /** why the note does not count as hit: a wrong key instead, nothing at all, or the right key far too early/late */
  errorClass?: 'neighbour' | 'octave' | 'accidental' | 'other' | 'missed' | 'early' | 'late';
  /** keys that were struck instead of this note */
  playedPitches?: number[];
  /** the note carries a fermata; `fermataHeld` says whether it sounded long enough (when it was played) */
  fermata?: true;
  fermataHeld?: boolean;
}

/** One fermata (all notes with a fermata that end together). */
export interface FermataPoint {
  /** score.notes index of its first note */
  idx: number;
  measure: number;
  beat?: number;
  /** longest sounding duration of its notes relative to the written value; null while still sounding at the end */
  heldRatio: number | null;
  /** at least one of its notes was played */
  played: boolean;
  held: boolean;
  /** extra time after the written end until the music went on; the notes after it are timed from there */
  pauseMs: number;
}

export interface FermataResult {
  /** fermatas in the selection */
  total: number;
  held: number;
  /** played but not held long enough (a hint, unless the fermata is the topic) */
  short: number;
  /** the fermata is the topic of the exercise: a short one makes the run not clean */
  counts: boolean;
  /** with `counts`: notes and timing were clean, only a fermata was too short */
  failed?: boolean;
  points: FermataPoint[];
}

/** How a wrong key relates to the note it replaced. */
export type WrongNoteClass = 'neighbour' | 'octave' | 'accidental' | 'other' | 'extra' | 'ghost';

export interface ExtraNote {
  pitch: number;
  t: number;
  measure: number;
  vel: number;
  /** very soft and very short: a brushed key, shown but not counted */
  ghost: boolean;
  cls: WrongNoteClass;
  /** score.notes index of the expected note this key most likely replaced */
  insteadOf?: number;
  /** struck during the count-in */
  beforeStart?: boolean;
}

export interface HandStat {
  notes: number;
  missed: number;
  /** timing bias: mean signed error in ms (+ = late) */
  meanDelta: number | null;
  /** timing spread: standard deviation of the error in ms */
  stdDelta: number | null;
  velocityMean: number | null;
  velocityStd: number | null;
}

export interface MeasureStat {
  /** played measure, 0-based (with repeats a written measure comes up more than once) */
  measure: number;
  /** written measure, 0-based – the number printed in the music; set when the caller knows the score */
  written?: number;
  notes: number;
  missed: number;
  wrong: number;
  meanDelta: number | null;
}

export interface PlayResult {
  mode: 'play';
  version: number;
  totalNotes: number;
  counts: Record<Judgment, number>;
  wrongNotes: number;
  /** played too early / too late but recognisably meant (subset of "verpasst") */
  early: number;
  late: number;
  /** correct pitches / (expected + wrong) */
  accuracy: number;
  /** 0..1, weighted timing quality */
  timingScore: number;
  /** share of notes that are at least "gut" */
  goodShare: number;
  clean: boolean;
  /** brushed keys (soft and short) that were ignored for "clean" */
  ghostNotes: number;
  /** mean signed timing error of matched notes in ms (+ = dragging, − = rushing) */
  meanDelta: number | null;
  stdDelta: number | null;
  tendency: 'eilt' | 'schleppt' | 'ausgeglichen' | null;
  shortReleases: number;
  velocityMean: number | null;
  velocityStd: number | null;
  /** spread of the onsets inside chords (max − min per chord) in ms; null without chords */
  chordSpread: { chords: number; mean: number; max: number } | null;
  /** notes held clearly into a following rest of the same hand */
  overHolds: number;
  /** true when held durations counted towards `clean` (exercises about rests, staccato, legato, ties) */
  durationCounts?: boolean;
  /** with `durationCounts`: timing and notes were clean, only the durations were not */
  durationFailed?: boolean;
  /** only for selections with written pedal marks */
  pedal?: PedalResult;
  /** only for selections with fermatas */
  fermata?: FermataResult;
  /** mean velocity right − left when both hands play */
  handBalance: number | null;
  byHand: Partial<Record<Hand, HandStat>>;
  measures: MeasureStat[];
  notes: NoteResult[];
  extras: ExtraNote[];
}

export interface PlayOptions {
  /** quarter note length in ms at the played tempo */
  beatMs: number;
  /** maps a time in ms to a measure index (for attributing wrong notes) */
  measureAt?: (tMs: number) => number;
  /** rhythm drills: ignore pitch, match by time only */
  ignorePitch?: boolean;
  /** the topic is note duration: too short releases and notes held into rests count towards "clean" */
  durationCounts?: boolean;
  /** the topic is the fermata: a fermata held too short makes the run not clean */
  fermataCounts?: boolean;
  /**
   * Written pedal spans and the stretches without pedal, in ms on the written timeline (before fermata pauses),
   * and the pedal as played. Without it the pedal is not evaluated.
   */
  pedal?: { spans: PedalSpanMs[]; gaps: Omit<PedalSpanMs, 'change'>[]; intervals: PedalInterval[]; heard: boolean; counts: boolean };
}

export interface TimedNote extends ExpectedNote {
  /** expected onset in ms relative to beat 0 */
  timeMs: number;
  durMs: number;
  /** position inside the measure in quarter notes, 1-based */
  beat?: number;
}

/** A soft, very short touch of a key: typical for a brushed neighbour key. */
export function isGhost(p: PlayedNote): boolean {
  return p.vel < 25 && p.off !== undefined && p.off - p.t < 80;
}

const BLACK = new Set([1, 3, 6, 8, 10]);

/** Relation between the key that was struck and the key that was meant. */
export function classifyWrong(expectedPitch: number, playedPitch: number): Exclude<WrongNoteClass, 'extra' | 'ghost'> {
  const diff = Math.abs(playedPitch - expectedPitch);
  if (diff > 0 && diff % 12 === 0) return 'octave';
  if (diff === 1 && BLACK.has(expectedPitch % 12) !== BLACK.has(playedPitch % 12)) return 'accidental';
  if (diff <= 2) return 'neighbour';
  return 'other';
}

/** Mean deviation below which the timing counts as balanced. */
export function tendencyLimit(beatMs: number): number {
  return Math.max(15, windowsFor(beatMs).perfekt * 0.6);
}

/** Sounding share of a staccato note (also used for the demo playback). */
export const STACCATO_RATIO = 0.5;

export function timeNotes(notes: ExpectedNote[], beatMs: number, originBeat = 0): TimedNote[] {
  // staccato: the note is expected to sound for half of its written value
  return notes.map((n) => ({ ...n, timeMs: (n.start - originBeat) * beatMs, durMs: n.dur * beatMs * (n.art === 'staccato' ? STACCATO_RATIO : 1) }));
}

const WEIGHT: Record<Judgment, number> = { perfekt: 1, gut: 0.8, ok: 0.5, verpasst: 0 };

function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
}

function std(xs: number[]): number | null {
  const m = mean(xs);
  if (m === null) return null;
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) * (x - m), 0) / xs.length);
}

const round1 = (x: number | null) => (x === null ? null : Math.round(x * 10) / 10);

/** A fermata on the written timeline: all notes with a fermata that end together (one hand may start later). */
export interface FermataStop {
  /** indices into the expected notes */
  notes: number[];
  /** the latest onset among its notes, ms */
  onset: number;
  /** written end, ms */
  end: number;
  /** no expected note follows: the fermata simply rings out */
  final: boolean;
  maxPauseMs: number;
}

/** The fermatas of a selection, in time order (times as in `expected`, i.e. on the written timeline). */
export function fermataStops(expected: Pick<TimedNote, 'timeMs' | 'dur' | 'fermata'>[], beatMs: number): FermataStop[] {
  const byEnd = new Map<number, FermataStop>();
  expected.forEach((e, i) => {
    if (!e.fermata) return;
    const end = e.timeMs + e.dur * beatMs;
    const key = Math.round(end);
    const g = byEnd.get(key) ?? { notes: [], onset: e.timeMs, end, final: false, maxPauseMs: 0 };
    g.notes.push(i);
    g.onset = Math.max(g.onset, e.timeMs);
    byEnd.set(key, g);
  });
  const stops = [...byEnd.values()].sort((a, b) => a.end - b.end);
  for (const g of stops) {
    g.final = !expected.some((e) => e.timeMs >= g.end - 1e-6);
    g.maxPauseMs = fermataMaxPause(g.end - g.onset, beatMs);
  }
  return stops;
}

/** From when on (played timeline) a key ends the pause of `stop`, given the shift of earlier fermatas. */
export function fermataResumeFrom(stop: FermataStop, shiftBefore: number, w: Windows): number {
  return Math.max(stop.end + shiftBefore - w.match, stop.onset + shiftBefore + w.match);
}

/** The pause a key at `t` (played timeline) means: time after the written end, bounded. */
export function fermataPause(stop: FermataStop, shiftBefore: number, t: number): number {
  return Math.round(Math.min(stop.maxPauseMs, Math.max(0, t - (stop.end + shiftBefore))) * 10) / 10;
}

interface FermataGroup extends FermataStop {
  pauseMs: number;
}

/**
 * Fermatas stretch time: the music goes on when the learner plays the next key after the fermata's written end,
 * at most `fermataMaxPause` later. Every expected note (and pedal mark) from that point on moves by the pause, so
 * neither the pause nor the timing after it is punished. The practice page runs its metronome by the same rule.
 * Returns the groups and the shift for a written time.
 */
function fermataTimeline(expected: TimedNote[], played: PlayedNote[], beatMs: number, w: Windows): { groups: FermataGroup[]; shiftAt: (t: number) => number } {
  const groups: FermataGroup[] = fermataStops(expected, beatMs).map((g) => ({ ...g, pauseMs: 0 }));
  const shiftAt = (t: number) => groups.reduce((s, g) => (g.end <= t + 1e-6 ? s + g.pauseMs : s), 0);
  const onsets = played.map((p) => p.t).sort((a, b) => a - b);
  for (const g of groups) {
    if (g.final) continue;
    const before = shiftAt(g.onset);
    const from = fermataResumeFrom(g, before, w);
    const next = onsets.find((t) => t >= from);
    if (next !== undefined) g.pauseMs = fermataPause(g, before, next);
  }
  return { groups, shiftAt };
}

export function scorePlay(input: TimedNote[], played: PlayedNote[], opts: PlayOptions): PlayResult {
  const w = windowsFor(opts.beatMs);
  const fermata = fermataTimeline(input, played, opts.beatMs, w);
  // the expected notes on the played timeline (after fermata pauses); input order is kept
  const expected = fermata.groups.length ? input.map((e) => ({ ...e, timeMs: e.timeMs + fermata.shiftAt(e.timeMs) })) : input;
  // notes that end where a fermata pauses: the pause is not a rest to hold into
  const endsAtPause = new Set<number>();
  for (const g of fermata.groups) {
    if (!g.pauseMs) continue;
    input.forEach((e, i) => {
      if (Math.abs(e.timeMs + e.dur * opts.beatMs - g.end) < 1) endsAtPause.add(i);
    });
  }
  const shifted = <T extends { start: number; end: number }>(x: T): T => ({ ...x, start: x.start + fermata.shiftAt(x.start), end: x.end + fermata.shiftAt(x.end) });
  const pedalSpans = opts.pedal?.spans.map(shifted) ?? [];
  const inWrittenPedal = (t: number) => pedalSpans.some((s) => s.start <= t && t < s.end);

  // Greedy matching: all candidate pairs of equal pitch inside the match window, closest first.
  const pairs: { e: number; p: number; d: number }[] = [];
  for (let e = 0; e < expected.length; e++) {
    for (let p = 0; p < played.length; p++) {
      if (!opts.ignorePitch && played[p].pitch !== expected[e].pitch) continue;
      const d = played[p].t - expected[e].timeMs;
      if (Math.abs(d) <= w.match) pairs.push({ e, p, d });
    }
  }
  pairs.sort((a, b) => Math.abs(a.d) - Math.abs(b.d));
  const matchOfExpected = new Map<number, number>();
  const usedPlayed = new Set<number>();
  for (const pair of pairs) {
    if (matchOfExpected.has(pair.e) || usedPlayed.has(pair.p)) continue;
    matchOfExpected.set(pair.e, pair.p);
    usedPlayed.add(pair.p);
  }

  // Without touch response (every note with the same velocity) loudness says nothing: no ghost notes, no evenness.
  const touch = velocityMeasurable(played.map((p) => p.vel));
  const counts: Record<Judgment, number> = { perfekt: 0, gut: 0, ok: 0, verpasst: 0 };
  const notes: NoteResult[] = [];
  const deltas: number[] = [];
  const vels: number[] = [];
  let early = 0;
  let late = 0;
  let shortReleases = 0;
  let overHolds = 0;
  // onset of the next later note in the same hand, per expected note
  const nextStartOfHand = new Map<number, number>();
  {
    const later: Partial<Record<Hand, number>> = {};
    const lastStart: Partial<Record<Hand, number>> = {};
    for (let i = expected.length - 1; i >= 0; i--) {
      const e = expected[i];
      if (lastStart[e.hand] !== undefined && lastStart[e.hand]! > e.timeMs + 1e-6) later[e.hand] = lastStart[e.hand];
      if (later[e.hand] !== undefined) nextStartOfHand.set(i, later[e.hand]!);
      if (lastStart[e.hand] === undefined || e.timeMs < lastStart[e.hand]! - 1e-6) lastStart[e.hand] = e.timeMs;
    }
  }

  expected.forEach((e, i) => {
    const pi = matchOfExpected.get(i);
    const r: NoteResult = { idx: e.idx, pitch: e.pitch, hand: e.hand, measure: e.measure, judgment: 'verpasst' };
    if (e.beat !== undefined) r.beat = Math.round(e.beat * 1000) / 1000;
    if (pi !== undefined) {
      const p = played[pi];
      const d = p.t - e.timeMs;
      r.delta = Math.round(d * 10) / 10;
      r.vel = p.vel;
      r.judgment = judge(Math.abs(d), w);
      deltas.push(d);
      vels.push(p.vel);
      if (r.judgment === 'verpasst') {
        if (d < 0) early++;
        else late++;
        r.errorClass = d < 0 ? 'early' : 'late';
      }
      // the sound ends when the key is let go, or later when the sustain pedal holds it (`sustained`: to the end)
      const end = p.soundOff ?? (p.sustained ? Infinity : p.off);
      if (end !== undefined && e.durMs > 0) {
        if (Number.isFinite(end)) {
          r.heldRatio = Math.round(((end - p.t) / e.durMs) * 100) / 100;
          // with the pedal down a short key release is no duration error: the note still sounds
          if (r.heldRatio < 0.5) {
            r.shortRelease = true;
            shortReleases++;
          }
        }
        // held into a rest: the next note of the same hand starts clearly after this one ends. Sound that only a
        // written pedal mark carries on is meant to ring; a fermata and the notes ending with it may ring into its pause.
        const holdEnd = p.off !== undefined && end > p.off && inWrittenPedal(p.off) ? p.off : end;
        const next = nextStartOfHand.get(i);
        const restMs = next === undefined ? 0 : next - (e.timeMs + e.durMs); // the last note may ring
        if (!e.fermata && !endsAtPause.has(i) && restMs > 0.25 * opts.beatMs && holdEnd - (e.timeMs + e.durMs) > Math.max(150, 0.25 * opts.beatMs)) {
          r.overHold = true;
          overHolds++;
        }
      }
    }
    if (e.fermata) r.fermata = true;
    counts[r.judgment]++;
    notes.push(r);
  });

  // Fermatas: held long enough? The longest sounding note of the group decides (one hand letting go is fine).
  let fermataResult: FermataResult | undefined;
  if (fermata.groups.length) {
    const points: FermataPoint[] = fermata.groups.map((g) => {
      let ratio: number | null = 0;
      let playedAny = false;
      for (const i of g.notes) {
        const pi = matchOfExpected.get(i);
        if (pi === undefined) continue;
        playedAny = true;
        const p = played[pi];
        const end = p.soundOff ?? (p.sustained ? undefined : p.off);
        const written = expected[i].dur * opts.beatMs;
        if (end === undefined) ratio = null; // still sounding when the recording ended
        else if (ratio !== null && written > 0) ratio = Math.max(ratio, (end - p.t) / written);
      }
      const held = playedAny && (ratio === null || ratio >= FERMATA_HOLD_MIN);
      for (const i of g.notes) if (matchOfExpected.has(i)) notes[i].fermataHeld = held;
      const first = expected[g.notes[0]];
      const point: FermataPoint = { idx: first.idx, measure: first.measure, heldRatio: playedAny && ratio !== null ? Math.round(ratio * 100) / 100 : null, played: playedAny, held, pauseMs: g.pauseMs };
      if (first.beat !== undefined) point.beat = Math.round(first.beat * 1000) / 1000;
      return point;
    });
    const held = points.filter((p) => p.held).length;
    fermataResult = { total: points.length, held, short: points.filter((p) => p.played && !p.held).length, counts: !!opts.fermataCounts, points };
  }

  // Wrong keys: pair each with the unplayed expected note closest in time (the note it most likely replaced).
  const extras: ExtraNote[] = [];
  const unplayed = expected.map((_, i) => i).filter((i) => !matchOfExpected.has(i));
  const replaced = new Set<number>();
  const extraIdx = played.map((_, i) => i).filter((i) => !usedPlayed.has(i));
  const subs: { x: number; e: number; d: number }[] = [];
  if (!opts.ignorePitch) {
    for (const x of extraIdx) {
      if (touch && isGhost(played[x])) continue;
      for (const e of unplayed) {
        const d = Math.abs(played[x].t - expected[e].timeMs);
        if (d <= w.match) subs.push({ x, e, d });
      }
    }
  }
  subs.sort((a, b) => a.d - b.d);
  const subOf = new Map<number, number>();
  for (const s of subs) {
    if (subOf.has(s.x) || replaced.has(s.e)) continue;
    subOf.set(s.x, s.e);
    replaced.add(s.e);
  }
  for (const x of extraIdx) {
    const p = played[x];
    const ghost = touch && isGhost(p);
    const e = subOf.get(x);
    const extra: ExtraNote = {
      pitch: p.pitch, t: Math.round(p.t), measure: opts.measureAt ? opts.measureAt(p.t) : 0, vel: p.vel, ghost,
      cls: ghost ? 'ghost' : e !== undefined ? classifyWrong(expected[e].pitch, p.pitch) : 'extra',
    };
    if (p.t < -w.match) extra.beforeStart = true;
    if (e !== undefined) {
      extra.insteadOf = expected[e].idx;
      const r = notes[e];
      r.errorClass = extra.cls as NoteResult['errorClass'];
      r.playedPitches = [...(r.playedPitches ?? []), p.pitch];
    }
    extras.push(extra);
  }
  for (const e of unplayed) if (!notes[e].errorClass) notes[e].errorClass = 'missed';
  const realExtras = extras.filter((x) => !x.ghost).length;

  // Chords: spread of the onsets of notes that are written together.
  const chordOnsets = new Map<number, number[]>();
  expected.forEach((e, i) => {
    const pi = matchOfExpected.get(i);
    const key = Math.round(e.timeMs);
    if (!chordOnsets.has(key)) chordOnsets.set(key, []);
    if (pi !== undefined) chordOnsets.get(key)!.push(played[pi].t);
  });
  const chordSizes = new Map<number, number>();
  for (const e of expected) chordSizes.set(Math.round(e.timeMs), (chordSizes.get(Math.round(e.timeMs)) ?? 0) + 1);
  const spreads = [...chordOnsets].filter(([k, ts]) => (chordSizes.get(k) ?? 0) >= 2 && ts.length >= 2).map(([, ts]) => Math.max(...ts) - Math.min(...ts));

  const total = expected.length;
  const hits = total - counts.verpasst;
  const goodShare = total ? (counts.perfekt + counts.gut) / total : 0;
  const timingScore = total ? notes.reduce((s, n) => s + WEIGHT[n.judgment], 0) / total : 0;
  const accuracy = total + realExtras ? matchOfExpected.size / (total + realExtras) : 0;
  const meanDelta = mean(deltas);

  const byMeasure = new Map<number, MeasureStat & { deltas: number[] }>();
  const stat = (m: number) => {
    let s = byMeasure.get(m);
    if (!s) {
      s = { measure: m, notes: 0, missed: 0, wrong: 0, meanDelta: null, deltas: [] };
      byMeasure.set(m, s);
    }
    return s;
  };
  for (const n of notes) {
    const s = stat(n.measure);
    s.notes++;
    if (n.judgment === 'verpasst') s.missed++;
    if (n.delta !== undefined) s.deltas.push(n.delta);
  }
  for (const x of extras) if (!x.ghost) stat(x.measure).wrong++;
  const measures = [...byMeasure.values()]
    .sort((a, b) => a.measure - b.measure)
    .map(({ deltas: ds, ...s }) => ({ ...s, meanDelta: round1(mean(ds)) }));

  const byHand: PlayResult['byHand'] = {};
  for (const hand of ['R', 'L'] as const) {
    const hn = notes.filter((n) => n.hand === hand);
    if (!hn.length) continue;
    const hd = hn.filter((n) => n.delta !== undefined).map((n) => n.delta!);
    const hv = hn.filter((n) => n.vel !== undefined).map((n) => n.vel!);
    byHand[hand] = {
      notes: hn.length,
      missed: hn.filter((n) => n.judgment === 'verpasst').length,
      meanDelta: round1(mean(hd)),
      stdDelta: round1(std(hd)),
      velocityMean: round1(mean(hv)),
      velocityStd: touch ? round1(std(hv)) : null,
    };
  }
  const balance = byHand.R?.velocityMean != null && byHand.L?.velocityMean != null ? round1(byHand.R.velocityMean - byHand.L.velocityMean) : null;

  const limit = tendencyLimit(opts.beatMs);
  const cleanNotes = total > 0 && hits === total && realExtras === 0 && goodShare >= CLEAN_GOOD_SHARE;
  const durationOk = !opts.durationCounts || shortReleases + overHolds <= durationErrorLimit(total);
  // without a pedal (nothing heard, not declared) the marks are only counted, not judged
  const pedal = !opts.pedal?.spans.length ? undefined
    : opts.pedal.heard || opts.pedal.counts ? scorePedal(pedalSpans, opts.pedal.gaps.map(shifted), opts.pedal.intervals, opts.beatMs, { heard: opts.pedal.heard, counts: opts.pedal.counts })
    : { total: pedalSpans.length, heard: false, counts: false, ok: 0, late: 0, early: 0, missing: 0, blurred: 0, spans: [], blurs: [] };
  const pedalGood = !pedal || pedalOk(pedal);
  if (pedal?.counts) pedal.failed = cleanNotes && durationOk && !pedalGood;
  const fermataOk = !fermataResult?.counts || fermataResult.short === 0;
  if (fermataResult?.counts) fermataResult.failed = cleanNotes && durationOk && pedalGood && !fermataOk;
  return {
    mode: 'play',
    version: SCORING_VERSION,
    totalNotes: total,
    counts,
    wrongNotes: realExtras,
    early,
    late,
    accuracy: Math.round(accuracy * 1000) / 1000,
    timingScore: Math.round(timingScore * 1000) / 1000,
    goodShare: Math.round(goodShare * 1000) / 1000,
    clean: cleanNotes && durationOk && pedalGood && fermataOk,
    ghostNotes: extras.length - realExtras,
    meanDelta: round1(meanDelta),
    stdDelta: round1(std(deltas)),
    tendency: meanDelta === null ? null : meanDelta > limit ? 'schleppt' : meanDelta < -limit ? 'eilt' : 'ausgeglichen',
    shortReleases,
    velocityMean: round1(mean(vels)),
    velocityStd: touch ? round1(std(vels)) : null,
    chordSpread: spreads.length ? { chords: spreads.length, mean: round1(mean(spreads))!, max: round1(Math.max(...spreads))! } : null,
    overHolds,
    ...(opts.durationCounts ? { durationCounts: true, durationFailed: cleanNotes && !durationOk } : {}),
    ...(pedal ? { pedal } : {}),
    ...(fermataResult ? { fermata: fermataResult } : {}),
    handBalance: balance,
    byHand,
    measures,
    notes,
    extras,
  };
}
