// Echo ("Vor- und Nachspielen"): the app plays a short chunk of the selection (one or two bars), the learner plays
// it back in the very next bar(s), over one continuous metronome. A chunk played right leads to the next one, a
// wrong one comes again (a few times at most); at the end the learner plays the whole selection in one go.
//
// This file is the pure part, shared by the page (src/web/pages/echoRun.ts, which does the sound and the timers)
// and the server (which scores the final pass again before it stores an echo run):
//   – the chunks of a selection and the slots they take on the run's beat grid,
//   – which recorded keys belong to a learner's turn, shifted onto the chunk's own timeline,
//   – the scoring of a turn (the play-mode windows) and what "right" means,
//   – the order of the turns: next chunk, the same chunk again, the final pass, done.
//
// Echo runs are practice, not exams: they never touch the tempo ladder, stars, clean streaks or passages.

import type { RawEvent } from '../midi.js';
import { EPS, measureLen, measureLength, measureStart, selectNotes, type HandSel, type Score } from '../score.js';
import { scoreAttempt } from './attempt.js';
import { windowsFor, type PlayResult } from './play.js';

/** Chunk lengths the learner can choose, in bars. */
export const ECHO_CHUNK_BARS = [1, 2] as const;
export type EchoChunkBars = (typeof ECHO_CHUNK_BARS)[number];

/** A wrong chunk comes again at most this many times; after that the run goes on and the chunk is marked. */
export const ECHO_MAX_REPEATS = 3;

/**
 * The decision about a learner's turn falls this long before the turn's end, so that the next chunk can be put on
 * the audio clock in time (the metronome never stops). Keys after it count towards nothing.
 */
export const ECHO_DECIDE_LEAD_MS = 60;

export interface EchoChunk {
  /** position in the list of chunks */
  index: number;
  /** played measures, inclusive */
  from: number;
  to: number;
  /** beat of the score where the chunk begins */
  origin: number;
  /** length of the chunk's music in beats */
  length: number;
  /** length of one turn in beats: whole bars, so that the metronome's accent stays on the downbeat */
  slotBeats: number;
  /** beats from the start of a turn to the chunk's first beat (a pickup leads into the bar line) */
  offset: number;
}

/**
 * The chunks of the measures `from`..`to`: `bars` measures each. A pickup measure goes with the bar it leads into;
 * chunks without a note for the chosen hands are left out (nothing to play back).
 */
export function echoChunks(score: Score, sel: { hands: HandSel; from: number; to: number }, bars: number): EchoChunk[] {
  const n = Math.max(1, Math.round(bars));
  const groups: [number, number][] = [];
  let m = sel.from;
  while (m <= sel.to) {
    // the pickup measure does not count as one of the group's bars
    const end = Math.min(sel.to, m + n - 1 + (isPickup(score, m) && m + n <= sel.to ? 1 : 0));
    groups.push([m, end]);
    m = end + 1;
  }
  const chunks: EchoChunk[] = [];
  for (const [from, to] of groups) {
    if (!selectNotes(score, { hands: sel.hands, fromMeasure: from, toMeasure: to }).length) continue;
    chunks.push({ index: chunks.length, ...turnShape(score, from, to) });
  }
  return chunks;
}

/** The whole selection as one chunk (the final pass). */
export function echoWhole(score: Score, from: number, to: number): EchoChunk {
  return { index: -1, ...turnShape(score, from, to) };
}

const isPickup = (score: Score, m: number) => m === 0 && (score.pickup ?? 0) > 0;

function turnShape(score: Score, from: number, to: number): Omit<EchoChunk, 'index'> {
  const bar = measureLen(score);
  const origin = measureStart(score, from);
  const length = measureStart(score, to) + measureLength(score, to) - origin;
  const slotBeats = Math.max(1, Math.ceil(length / bar - EPS)) * bar;
  // music that starts with the pickup ends at the end of the turn: it leads into the bar line
  const offset = isPickup(score, from) ? slotBeats - length : 0;
  return { from, to, origin, length, slotBeats, offset };
}

// ------------------------------------------------------------------ the beat grid of a run

/** One turn on the run's beat grid (beat 0 = the first beat of the count-in bar). */
export interface EchoSlot {
  kind: 'app' | 'user';
  chunk: EchoChunk;
  /** run beat where the turn begins */
  start: number;
  /** run beat where the chunk's first beat falls */
  content: number;
  /** run beat where the turn ends */
  end: number;
}

/** The app's turn and the learner's turn of a chunk, starting at run beat `at`. */
export function echoPair(chunk: EchoChunk, at: number): { app: EchoSlot; user: EchoSlot; end: number } {
  const app: EchoSlot = { kind: 'app', chunk, start: at, content: at + chunk.offset, end: at + chunk.slotBeats };
  const user: EchoSlot = { kind: 'user', chunk, start: app.end, content: app.end + chunk.offset, end: app.end + chunk.slotBeats };
  return { app, user, end: user.end };
}

/**
 * The final pass at run beat `at`: one bar in which the metronome goes on and the page says "now all of it", then
 * the learner's turn over the whole selection.
 */
export function echoFinal(whole: EchoChunk, at: number, barBeats: number): { cue: { start: number; end: number }; user: EchoSlot; end: number } {
  const start = at + barBeats;
  const user: EchoSlot = { kind: 'user', chunk: whole, start, content: start + whole.offset, end: start + whole.slotBeats };
  return { cue: { start: at, end: start }, user, end: user.end };
}

/** Metronome clicks from run beat `from` up to (excluding) `to`; the accent on every bar's first beat. */
export function echoClicks(from: number, to: number, barBeats: number, unit: number): { beat: number; accent: boolean }[] {
  const out: { beat: number; accent: boolean }[] = [];
  for (let k = Math.ceil(from / unit - EPS); k * unit < to - EPS; k++) {
    const beat = k * unit + 0; // + 0: never -0
    const inBar = ((beat % barBeats) + barBeats) % barBeats;
    out.push({ beat, accent: inBar < EPS || barBeats - inBar < EPS });
  }
  return out;
}

// ------------------------------------------------------------------ the learner's turn

/**
 * The keys of a learner's turn, on the chunk's timeline (ms from the chunk's first beat). `raw` is recorded on the
 * run's timeline (ms from run beat 0, latency already subtracted). Keys from a little before the first beat (an early
 * first note) up to the decision count; whatever was played while the app played is not the learner's turn.
 */
export function turnEvents(raw: RawEvent[], slot: EchoSlot, beatMs: number, decideLeadMs = ECHO_DECIDE_LEAD_MS): RawEvent[] {
  const origin = slot.content * beatMs;
  const from = slot.start * beatMs - windowsFor(beatMs).match;
  const until = slot.end * beatMs - decideLeadMs;
  return raw.filter((e) => e[0] >= from && e[0] < until).map((e) => [Math.round((e[0] - origin) * 10) / 10, e[1], e[2], e[3]] as RawEvent);
}

/**
 * The score as an echo turn is judged: the metronome never waits, so a fermata is an ordinary note (no pause, no
 * hold to judge); pedal marks are not judged either.
 */
export function echoScoreView(score: Score): Score {
  if (!score.notes.some((n) => n.fermata) && !score.fermataCounts) return score;
  return { ...score, fermataCounts: false, notes: score.notes.map((n) => (n.fermata ? { ...n, fermata: undefined } : n)) };
}

/** Right: every note of the chunk played, none outside the play-mode windows, no wrong key. */
export function echoRight(r: Pick<PlayResult, 'totalNotes' | 'counts' | 'wrongNotes'>): boolean {
  return r.totalNotes > 0 && r.counts.verpasst === 0 && r.wrongNotes === 0;
}

/** Score one turn (`events` on the chunk's timeline) with the play-mode windows. */
export function scoreEchoTurn(score: Score, sel: { hands: HandSel; from: number; to: number; bpm: number }, events: RawEvent[]): { play: PlayResult; right: boolean } {
  const play = scoreAttempt(echoScoreView(score), { hands: sel.hands, fromMeasure: sel.from, toMeasure: sel.to, bpm: sel.bpm }, events, { pedal: 'off' });
  return { play, right: echoRight(play) };
}

// ------------------------------------------------------------------ the order of the turns

export type EchoStep = { kind: 'chunk'; index: number; attempt: number } | { kind: 'final' } | { kind: 'done' };

export interface EchoChunkRecord {
  index: number;
  from: number;
  to: number;
  /** turns the learner played on this chunk */
  tries: number;
  /** the last try was right */
  right: boolean;
}

/**
 * Which turn comes next. Starts at the first chunk; `record` takes the verdict of the learner's turn and moves on:
 * right → the next chunk; wrong → the same chunk again, at most `maxRepeats` times, then on anyway (marked). After
 * the last chunk the final pass over the whole selection, when there is more than one chunk.
 */
export class EchoProgress {
  private step: EchoStep;
  private records: EchoChunkRecord[];
  finalRight: boolean | null = null;

  constructor(private chunks: Pick<EchoChunk, 'index' | 'from' | 'to'>[], private maxRepeats = ECHO_MAX_REPEATS) {
    this.records = chunks.map((c) => ({ index: c.index, from: c.from, to: c.to, tries: 0, right: false }));
    this.step = chunks.length ? { kind: 'chunk', index: 0, attempt: 1 } : { kind: 'done' };
  }

  get current(): EchoStep {
    return this.step;
  }

  /**
   * The verdict of the turn just played. Returns how it went for that chunk – right, wrong and once more, wrong for
   * the last time (the run goes on, the chunk stays marked) – and what comes now.
   */
  record(right: boolean): { verdict: 'right' | 'repeat' | 'giveUp' | 'wrong'; step: EchoStep } {
    const s = this.step;
    if (s.kind === 'final') {
      this.finalRight = right;
      this.step = { kind: 'done' };
      return { verdict: right ? 'right' : 'wrong', step: this.step };
    }
    if (s.kind !== 'chunk') return { verdict: right ? 'right' : 'wrong', step: s };
    const rec = this.records[s.index];
    rec.tries++;
    rec.right = right;
    if (!right && s.attempt <= this.maxRepeats) {
      this.step = { kind: 'chunk', index: s.index, attempt: s.attempt + 1 };
      return { verdict: 'repeat', step: this.step };
    }
    if (s.index + 1 < this.chunks.length) this.step = { kind: 'chunk', index: s.index + 1, attempt: 1 };
    else this.step = this.chunks.length > 1 ? { kind: 'final' } : { kind: 'done' };
    return { verdict: right ? 'right' : 'giveUp', step: this.step };
  }

  summary(): EchoChunkRecord[] {
    return this.records.map((r) => ({ ...r }));
  }
}
