// Sustain pedal in play mode: was the pedal pressed (or changed) at each written pedal mark, kept down long
// enough, and lifted where nothing is written? Judged leniently – the learners are beginners.
//
// A written span that starts exactly where the previous one ends is a *pedal change* (legato pedal): the foot
// goes up with or just after the new harmony's attack and down again right after it. Going down before the
// attack catches the old harmony ("early"); never lifting at all is a missing change.

import type { PedalInterval } from '../midi.js';

export type PedalJudgment = 'ok' | 'late' | 'early' | 'missing';

/** Share of the written pedal spans that may go wrong (missing or early) in a clean run. One slip is always allowed. */
export const PEDAL_TOLERANCE = 0.2;

export function pedalErrorLimit(spans: number): number {
  return Math.max(1, Math.floor(spans * PEDAL_TOLERANCE));
}

/** Which pedal setting decides whether the pedal counts: 'auto' = when the run contains pedal messages. */
export type PedalMode = 'auto' | 'on' | 'off';

/** A written pedal span in ms (already on the played timeline, i.e. after fermata pauses). */
export interface PedalSpanMs {
  start: number;
  end: number;
  /** score beats, for display and storage */
  startBeat: number;
  endBeat: number;
  /** played measure of the start, 0-based */
  measure: number;
  /** starts where the previous written span ends: a pedal change */
  change: boolean;
}

export interface PedalSpanResult {
  startBeat: number;
  endBeat: number;
  measure: number;
  change: boolean;
  judgment: PedalJudgment;
  /** pedal down relative to the written start in ms (+ = after the attack); undefined when it never went down */
  downDelta?: number;
}

export interface PedalBlur {
  startBeat: number;
  endBeat: number;
  measure: number;
  /** how long the pedal was down where none is written, ms */
  ms: number;
}

export interface PedalResult {
  /** written pedal spans in the selection */
  total: number;
  /** the run contained sustain pedal messages */
  heard: boolean;
  /** the pedal counted towards "clean" (pedal heard, or the instrument profile says a pedal is connected) */
  counts: boolean;
  ok: number;
  late: number;
  early: number;
  missing: number;
  /** stretches without a pedal mark in which the pedal stayed down (a hint only, never counts) */
  blurred: number;
  spans: PedalSpanResult[];
  blurs: PedalBlur[];
  /** with `counts`: notes and timing were clean, only the pedal was not */
  failed?: boolean;
}

export interface PedalWindows {
  /** a change may go down this much before the attack without catching the old harmony */
  pre: number;
  /** down up to this long after the attack is right (legato pedal goes down just after the new notes) */
  okLate: number;
  /** the pedal has to be down again this long before the written end */
  endTol: number;
  /** grace after a span ends before holding on counts as blurring, and before the next span for pressing early */
  gapTol: number;
}

export function pedalWindowsFor(beatMs: number): PedalWindows {
  return {
    pre: Math.max(120, beatMs / 8),
    okLate: Math.max(400, 0.6 * beatMs),
    endTol: Math.max(250, 0.5 * beatMs),
    gapTol: Math.max(200, 0.3 * beatMs),
  };
}

function downAt(iv: PedalInterval[], t: number): PedalInterval | undefined {
  return iv.find((i) => i.down <= t && (i.up === null || i.up > t));
}

function downTimeIn(iv: PedalInterval[], a: number, b: number): number {
  let sum = 0;
  for (const i of iv) {
    const from = Math.max(a, i.down);
    const to = Math.min(b, i.up ?? Infinity);
    if (to > from) sum += to - from;
  }
  return sum;
}

/**
 * Judge every written span against the pedal as played. `gaps` are the stretches of the selection without a
 * pedal mark (ms, with their beats). `counts` only decides `failed`; the judgments are the same either way.
 */
export function scorePedal(spans: PedalSpanMs[], gaps: Omit<PedalSpanMs, 'change'>[], iv: PedalInterval[], beatMs: number, opts: { heard: boolean; counts: boolean }): PedalResult {
  const w = pedalWindowsFor(beatMs);
  const results: PedalSpanResult[] = [];
  spans.forEach((s, k) => {
    const len = s.end - s.start;
    const lateMax = Math.max(w.okLate, 0.5 * len);
    const r: PedalSpanResult = { startBeat: s.startBeat, endBeat: s.endBeat, measure: s.measure, change: s.change, judgment: 'missing' };
    let down: number | undefined;
    if (s.change) {
      // a fresh press around the attack
      const d = iv.find((i) => i.down >= s.start - w.pre && i.down <= s.start + lateMax);
      if (d) {
        down = d.down;
        r.judgment = d.down <= s.start + w.okLate ? 'ok' : 'late';
      } else {
        const held = downAt(iv, s.start + w.okLate);
        const prevStart = k > 0 ? spans[k - 1].start : -Infinity;
        // re-pressed inside the previous span (before the new notes): the old harmony is caught
        if (held && held.down > prevStart + w.okLate) {
          down = held.down;
          r.judgment = 'early';
        }
        // held straight through: the change is missing
      }
    } else {
      const held = downAt(iv, s.start + w.okLate);
      if (held) {
        down = held.down;
        r.judgment = 'ok';
      } else {
        const d = iv.find((i) => i.down > s.start + w.okLate && i.down <= s.start + lateMax);
        if (d) {
          down = d.down;
          r.judgment = 'late';
        }
      }
    }
    if (down !== undefined) r.downDelta = Math.round(down - s.start);
    // pressed, but let go long before the written end: the sound is cut
    if (r.judgment === 'ok' || r.judgment === 'late') {
      const holdPoint = Math.max(s.end - w.endTol, (s.start + s.end) / 2, down! + 1);
      if (holdPoint < s.end && !downAt(iv, holdPoint)) r.judgment = 'early';
    }
    results.push(r);
  });

  const blurs: PedalBlur[] = [];
  for (const g of gaps) {
    const a = g.start + w.gapTol;
    const b = g.end - w.gapTol;
    if (b - a <= 0) continue;
    const ms = downTimeIn(iv, a, b);
    if (ms > Math.max(200, 0.5 * (b - a))) blurs.push({ startBeat: g.startBeat, endBeat: g.endBeat, measure: g.measure, ms: Math.round(ms) });
  }

  const count = (j: PedalJudgment) => results.filter((r) => r.judgment === j).length;
  return {
    total: spans.length, heard: opts.heard, counts: opts.counts,
    ok: count('ok'), late: count('late'), early: count('early'), missing: count('missing'), blurred: blurs.length,
    spans: results, blurs,
  };
}

/** Faults that count against "clean": spans without pedal and spans with the pedal changed too early or let go too soon. */
export function pedalFaults(p: Pick<PedalResult, 'missing' | 'early'>): number {
  return p.missing + p.early;
}

export function pedalOk(p: PedalResult): boolean {
  return !p.counts || pedalFaults(p) <= pedalErrorLimit(p.total);
}
