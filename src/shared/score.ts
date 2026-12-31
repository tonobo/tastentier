// Internal score model (see docs/SPEC.md) and timing helpers.
// "Beats" are always quarter notes, independent of the time signature.

export type Hand = 'R' | 'L';
export type Finger = 1 | 2 | 3 | 4 | 5;
export type Clef = 'treble' | 'bass';

export type Articulation = 'staccato' | 'accent' | 'tenuto';

export interface ScoreNote {
  pitch: number;
  start: number;
  dur: number;
  hand: Hand;
  finger?: Finger;
  tie?: boolean;
  /**
   * Spelling as written in the source: 1 = sharp (dis), -1 = flat (es). Undefined = natural or
   * unknown (then the key signature decides, see music.ts `spell`).
   */
  acc?: -1 | 1;
  art?: Articulation;
  fermata?: boolean;
}

/** Repeat signs and voltas. `Score.notes` is always the *played* (expanded) sequence. */
export interface RepeatInfo {
  /** written measure index for every played measure */
  order: number[];
  /** written measures that begin with a repeat sign */
  starts: number[];
  /** written measures that end with a repeat sign */
  ends: number[];
  /** volta brackets over written measures (inclusive) */
  voltas: { n: number; from: number; to: number }[];
}

export interface Score {
  id: string;
  title: string;
  composer?: string;
  license?: string;
  timeSig: [number, number];
  keySig: number;
  tempo: number;
  clefs: { R: Clef; L: Clef };
  notes: ScoreNote[];
  chords?: { start: number; symbol: string }[];
  lyrics?: { start: number; text: string }[];
  /** Dynamic marks (p, mf, f …) – extension of the spec model, used for velocity feedback. */
  dynamics?: { start: number; mark: string }[];
  /** Length of an incomplete first measure (Auftakt) in beats; 0/undefined = none. */
  pickup?: number;
  /** Slurs (Bindebögen): start beats of the first and the last note under the slur. */
  slurs?: { hand: Hand; start: number; end: number }[];
  /** Crescendo / decrescendo hairpins (Gabeln). */
  hairpins?: { start: number; end: number; type: 'cresc' | 'dim' }[];
  /** Sustain pedal held from start to end (beats). */
  pedals?: { start: number; end: number }[];
  /** Present when the written music has repeats; see shared/repeats.ts for the written form. */
  repeats?: RepeatInfo;
  /**
   * The topic of this exercise is how long notes are held (rests, staccato, legato, ties): in play mode
   * the held durations count towards a "clean" run (see engine/play.ts, `durationCounts`).
   */
  durationCounts?: boolean;
  /**
   * The topic of this exercise is the fermata: a fermata held too short makes the run not clean (elsewhere it
   * is only a hint, see engine/play.ts).
   */
  fermataCounts?: boolean;
}

export type HandSel = 'both' | 'R' | 'L';

export const EPS = 1e-6;

export function measureLen(score: Pick<Score, 'timeSig'>): number {
  return (score.timeSig[0] * 4) / score.timeSig[1];
}

/** Length of one metronome beat (denominator unit) in quarter notes. */
export function beatUnit(score: Pick<Score, 'timeSig'>): number {
  return 4 / score.timeSig[1];
}

export function scoreEnd(score: Score): number {
  let end = 0;
  for (const n of score.notes) end = Math.max(end, n.start + n.dur);
  return end;
}

export function measureCount(score: Score): number {
  const len = measureLen(score);
  const pickup = score.pickup ?? 0;
  const end = scoreEnd(score);
  if (pickup > 0) return 1 + Math.max(0, Math.ceil((end - pickup) / len - EPS));
  return Math.max(1, Math.ceil(end / len - EPS));
}

/** Start beat of measure `idx` (0-based; with a pickup, measure 0 is the pickup measure). */
export function measureStart(score: Score, idx: number): number {
  const len = measureLen(score);
  const pickup = score.pickup ?? 0;
  if (pickup > 0) return idx === 0 ? 0 : pickup + (idx - 1) * len;
  return idx * len;
}

export function measureLength(score: Score, idx: number): number {
  const pickup = score.pickup ?? 0;
  const len = measureLen(score);
  if (pickup <= 0) return len;
  if (idx === 0) return pickup;
  // the last measure after a pickup is shorter by the pickup when the music ends there
  if (idx === measureCount(score) - 1 && scoreEnd(score) <= measureStart(score, idx) + len - pickup + EPS) return len - pickup;
  return len;
}

export function measureOf(score: Score, beat: number): number {
  const len = measureLen(score);
  const pickup = score.pickup ?? 0;
  if (pickup > 0) return beat < pickup - EPS ? 0 : 1 + Math.floor((beat - pickup) / len + EPS);
  return Math.floor(beat / len + EPS);
}

/** Metronome beat of its bar on which `beat` falls, counted from 1 (2.5 = the "and" after 2); a pickup counts as the end of a bar. */
export function beatInBar(score: Score, beat: number): number {
  const idx = measureOf(score, beat);
  const lead = idx === 0 && score.pickup ? measureLen(score) - score.pickup : 0;
  return Math.round(((beat - measureStart(score, idx) + lead) / beatUnit(score) + 1) * 100) / 100;
}

export function totalBeats(score: Score): number {
  const n = measureCount(score);
  return measureStart(score, n - 1) + measureLength(score, n - 1);
}

export function handsOf(score: Score): Hand[] {
  const hs: Hand[] = [];
  if (score.notes.some((n) => n.hand === 'R')) hs.push('R');
  if (score.notes.some((n) => n.hand === 'L')) hs.push('L');
  return hs;
}

export interface ExpectedNote {
  idx: number;
  pitch: number;
  start: number;
  dur: number;
  hand: Hand;
  finger?: Finger;
  measure: number;
  acc?: -1 | 1;
  art?: Articulation;
  fermata?: boolean;
}

export interface ScoreEvent {
  start: number;
  notes: ExpectedNote[];
}

export interface Selection {
  hands?: HandSel;
  /** inclusive measure range (0-based) */
  fromMeasure?: number;
  toMeasure?: number;
}

/** Notes selected by hand and measure range, sorted by start then pitch. */
export function selectNotes(score: Score, sel: Selection = {}): ExpectedNote[] {
  const hands = sel.hands ?? 'both';
  const from = sel.fromMeasure ?? 0;
  const to = sel.toMeasure ?? measureCount(score) - 1;
  const out: ExpectedNote[] = [];
  score.notes.forEach((n, idx) => {
    if (n.tie) return;
    if (hands !== 'both' && n.hand !== hands) return;
    const m = measureOf(score, n.start);
    if (m < from || m > to) return;
    const e: ExpectedNote = { idx, pitch: n.pitch, start: n.start, dur: n.dur, hand: n.hand, finger: n.finger, measure: m };
    if (n.acc) e.acc = n.acc;
    if (n.art) e.art = n.art;
    if (n.fermata) e.fermata = true;
    out.push(e);
  });
  out.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  return out;
}

/** Group selected notes into simultaneous events (chords). */
export function buildEvents(score: Score, sel: Selection = {}): ScoreEvent[] {
  const events: ScoreEvent[] = [];
  for (const n of selectNotes(score, sel)) {
    const last = events[events.length - 1];
    if (last && Math.abs(last.start - n.start) < EPS) last.notes.push(n);
    else events.push({ start: n.start, notes: [n] });
  }
  return events;
}

export function isFullSelection(score: Score, sel: Selection): boolean {
  const hands = handsOf(score);
  const handsOk = (sel.hands ?? 'both') === 'both' || (hands.length === 1 && hands[0] === sel.hands);
  return handsOk && (sel.fromMeasure ?? 0) === 0 && (sel.toMeasure ?? measureCount(score) - 1) >= measureCount(score) - 1;
}
