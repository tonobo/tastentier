// Learn mode ("Warten"): the cursor waits until every note of the current event has been
// freshly pressed. Wrong notes are counted but never block.

import { CC_SUSTAIN, type RawEvent } from '../midi.js';
import { EPS, type Score, type ScoreEvent } from '../score.js';

export interface WaitStep {
  /** index of the event that was just completed, if any */
  completed?: number;
  /** true when the pressed pitch was not part of the current event */
  wrong: boolean;
  finished: boolean;
}

export interface WaitResult {
  mode: 'learn';
  totalEvents: number;
  totalNotes: number;
  wrongNotes: number;
  /** wrong presses per event index */
  wrongByEvent: number[];
  /** score.notes indices that were only reached after at least one wrong key */
  troubleNotes: number[];
  wrongByMeasure: Record<number, number>;
  durationMs: number;
  /** few enough mistakes to count for the first star */
  lowError: boolean;
  accuracy: number;
  /** per event: ms from the previous event (or the first key) until this event was complete – the hesitation before each grip */
  eventMs?: number[];
  /** per event: the wrong keys that were pressed while it was waiting */
  wrongPitches?: number[][];
  /**
   * Written pedal marks that begin on an event of the run (except the last one), and how many of them got the pedal
   * (pressed, or changed: lifted and pressed again) between that event and the next. Only when a pedal was heard;
   * information only.
   */
  pedal?: { total: number; ok: number };
}

export interface WaitOptions {
  /** written pedal marks (beats), see `Score.pedals` */
  pedals?: Score['pedals'];
}

/** A pedal pressed this long before the chord is still meant for it. */
const PEDAL_EARLY_MS = 300;

export function lowErrorLimit(totalNotes: number): number {
  return Math.max(1, Math.floor(totalNotes * 0.06));
}

/** How many events may have needed a key hint for the run to still count for the first star. */
export function hintLimit(totalEvents: number): number {
  return Math.max(2, Math.floor(totalEvents * 0.15));
}

/**
 * Events for which the key marking appeared: after hesitating longer than the delay, or after a wrong key.
 * `delayMs` 0 = the marking is always on, null = switched off.
 */
export function hintedEvents(r: Pick<WaitResult, 'eventMs' | 'wrongByEvent'>, delayMs: number | null): number[] {
  if (delayMs === null) return [];
  const out: number[] = [];
  (r.eventMs ?? []).forEach((ms, i) => {
    if (ms === undefined) return;
    if (delayMs === 0 || ms >= delayMs || (r.wrongByEvent[i] ?? 0) > 0) out.push(i);
  });
  return out;
}

export class WaitSession {
  readonly events: ScoreEvent[];
  index = 0;
  private fresh = new Set<number>();
  private held = new Set<number>();
  private wrongByEvent: number[];
  private wrongPitches: number[][];
  private eventMs: number[];
  private eventStart: number | null = null;
  private startedAt: number | null = null;
  private lastAt = 0;
  /** keys of a fermata that was just completed: the next grip is timed from their release */
  private holding = new Set<number>();
  private completedAt: number[] = [];
  private pedals: NonNullable<Score['pedals']>;
  private pedalDown = false;
  private pedalHeard = false;
  private pedalIv: { down: number; up: number | null }[] = [];

  /** `startAt`: time the run started (same clock as noteOn); without it the first event is timed from the first key */
  constructor(events: ScoreEvent[], startAt?: number, opts: WaitOptions = {}) {
    this.events = events;
    this.pedals = opts.pedals ?? [];
    if (startAt !== undefined) this.eventStart = startAt;
    this.wrongByEvent = events.map(() => 0);
    this.wrongPitches = events.map(() => []);
    this.eventMs = [];
  }

  get finished(): boolean {
    return this.index >= this.events.length;
  }

  get current(): ScoreEvent | undefined {
    return this.events[this.index];
  }

  /** a fermata is being held: the next grip is not waited for until its keys are let go */
  get holdingFermata(): boolean {
    return this.holding.size > 0;
  }

  /** pitches of the current event that still need to be pressed */
  get missing(): number[] {
    const cur = this.current;
    if (!cur) return [];
    return cur.notes.map((n) => n.pitch).filter((p) => !this.fresh.has(p));
  }

  noteOn(pitch: number, t: number): WaitStep {
    if (this.finished) return { wrong: false, finished: true };
    if (this.startedAt === null) this.startedAt = t;
    if (this.eventStart === null) this.eventStart = t;
    this.lastAt = t;
    this.held.add(pitch);
    const cur = this.events[this.index];
    const expected = cur.notes.some((n) => n.pitch === pitch);
    if (!expected) {
      this.wrongByEvent[this.index]++;
      this.wrongPitches[this.index].push(pitch);
      return { wrong: true, finished: false };
    }
    this.fresh.add(pitch);
    const done = cur.notes.every((n) => this.fresh.has(n.pitch) && this.held.has(n.pitch));
    if (!done) return { wrong: false, finished: false };
    const completed = this.index;
    this.eventMs[completed] = Math.round(t - this.eventStart);
    this.eventStart = t;
    this.completedAt[completed] = t;
    this.index++;
    this.fresh.clear();
    // a fermata is held as long as the learner likes: the time until the next grip starts when it is let go
    this.holding = new Set(cur.notes.filter((n) => n.fermata).map((n) => n.pitch));
    return { completed, wrong: false, finished: this.finished };
  }

  /** Returns true when this release ended the hold of a fermata (the wait for the next grip starts now). */
  noteOff(pitch: number, t?: number): boolean {
    this.held.delete(pitch);
    // a chord must sound together: releasing a key before the chord is complete un-presses it
    this.fresh.delete(pitch);
    if (!this.holding.delete(pitch) || this.holding.size > 0) return false;
    if (t !== undefined && this.eventStart !== null) this.eventStart = Math.max(this.eventStart, t);
    return true;
  }

  /** Sustain pedal down/up (CC 64). */
  pedal(down: boolean, t: number): void {
    this.pedalHeard = true;
    if (down && !this.pedalDown) this.pedalIv.push({ down: t, up: null });
    if (!down && this.pedalDown) this.pedalIv[this.pedalIv.length - 1].up = t;
    this.pedalDown = down;
  }

  /** Pedal marks that begin on an event: pressed (or changed) between that grip and the next? */
  private pedalResult(): WaitResult['pedal'] {
    if (!this.pedalHeard || !this.pedals.length) return undefined;
    let total = 0;
    let ok = 0;
    const sorted = [...this.pedals].sort((a, b) => a.start - b.start);
    sorted.forEach((p, k) => {
      const i = this.events.findIndex((e) => Math.abs(e.start - p.start) < EPS);
      // the run ends with the last grip: there is no time left to press the pedal after it
      if (i < 0 || i === this.events.length - 1 || this.completedAt[i] === undefined) return;
      total++;
      const from = this.completedAt[i] - PEDAL_EARLY_MS;
      const to = this.completedAt[i + 1] ?? Infinity;
      const change = k > 0 && Math.abs(sorted[k - 1].end - p.start) < EPS;
      const pressed = this.pedalIv.some((v) => v.down >= from && v.down <= to);
      // a fresh mark is also fine when the pedal went down earlier and is still down
      const alreadyDown = this.pedalIv.some((v) => v.down < from && (v.up === null || v.up > from));
      if (pressed || (!change && alreadyDown)) ok++;
    });
    return { total, ok };
  }

  result(): WaitResult {
    const pedal = this.pedalResult();
    const totalNotes = this.events.reduce((s, e) => s + e.notes.length, 0);
    const wrongNotes = this.wrongByEvent.reduce((s, n) => s + n, 0);
    const wrongByMeasure: Record<number, number> = {};
    const troubleNotes: number[] = [];
    this.events.forEach((e, i) => {
      if (this.wrongByEvent[i] > 0) {
        const m = e.notes[0].measure;
        wrongByMeasure[m] = (wrongByMeasure[m] ?? 0) + this.wrongByEvent[i];
        for (const n of e.notes) troubleNotes.push(n.idx);
      }
    });
    return {
      mode: 'learn',
      totalEvents: this.events.length,
      totalNotes,
      wrongNotes,
      wrongByEvent: [...this.wrongByEvent],
      troubleNotes,
      wrongByMeasure,
      durationMs: this.startedAt === null ? 0 : Math.round(this.lastAt - this.startedAt),
      lowError: this.finished && wrongNotes <= lowErrorLimit(totalNotes),
      accuracy: totalNotes === 0 ? 0 : totalNotes / (totalNotes + wrongNotes),
      eventMs: [...this.eventMs],
      wrongPitches: this.wrongPitches.map((w) => [...w]),
      ...(pedal ? { pedal } : {}),
    };
  }
}

/** Replay a stored learn-mode event log; gives the server the per-event details without trusting the client. */
export function replayWait(events: ScoreEvent[], raw: RawEvent[], opts: WaitOptions = {}): WaitResult & { finished: boolean } {
  const session = new WaitSession(events, 0, opts);
  for (const [t, kind, a, b] of [...raw].sort((x, y) => x[0] - y[0])) {
    if (session.finished) break;
    if (kind === 1) session.noteOn(a, t);
    else if (kind === 0) session.noteOff(a, t);
    else if (kind === 2 && a === CC_SUSTAIN) session.pedal(b >= 64, t);
  }
  return { ...session.result(), finished: session.finished };
}
