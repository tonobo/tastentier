// Turns a Score into per-measure, per-hand "tickables" for engraving:
// chords are grouped, notes are split at bar lines (tied), gaps are filled with rests.

import { EPS, handsOf, measureCount, measureLen, measureLength, measureStart, type Articulation, type Finger, type Hand, type Score } from './score.js';

export interface Tick {
  /** absolute start in beats */
  start: number;
  dur: number;
  rest: boolean;
  pitches: number[];
  /** index into score.notes for each pitch */
  noteIdx: number[];
  fingers: (Finger | undefined)[];
  /** true when this piece is tied to the following piece (same pitches) */
  tieNext: boolean;
  /** true when this piece is the continuation of a tie (not struck again) */
  tied: boolean;
  /** VexFlow duration without dots: w h q 8 16 32 */
  vexDur: string;
  dots: number;
  /** source spelling per pitch (ScoreNote.acc) */
  accs?: (-1 | 1 | undefined)[];
  art?: Articulation;
  fermata?: boolean;
  /** a whole rest that stands for an entire empty measure (centred, whatever the meter) */
  fullRest?: boolean;
}

export interface MeasureLayout {
  index: number;
  start: number;
  len: number;
  hands: Partial<Record<Hand, Tick[]>>;
}

const VALUES: [number, string, number][] = [
  [4, 'w', 0], [3, 'h', 1], [2, 'h', 0], [1.5, 'q', 1], [1, 'q', 0], [0.75, '8', 1], [0.5, '8', 0],
  [0.375, '16', 1], [0.25, '16', 0], [0.125, '32', 0],
];

/**
 * Split a duration into engravable note values. Pieces that start off the beat never
 * cross the next beat, so the beat structure stays readable.
 * @param origin start of the measure (beats)
 * @param beatLen length of one felt beat (1, or 1.5 in compound meters)
 */
export function splitDuration(start: number, dur: number, origin = 0, beatLen = 1): { start: number; dur: number; vexDur: string; dots: number }[] {
  const out: { start: number; dur: number; vexDur: string; dots: number }[] = [];
  let pos = start;
  let rest = dur;
  let guard = 0;
  while (rest > EPS && guard++ < 64) {
    const rel = (pos - origin) / beatLen;
    const frac = (rel - Math.floor(rel + EPS)) * beatLen;
    const limit = frac > EPS ? Math.min(rest, beatLen - frac) : rest;
    let chosen = VALUES[VALUES.length - 1];
    for (const v of VALUES) {
      if (v[0] <= limit + EPS) {
        chosen = v;
        break;
      }
    }
    out.push({ start: pos, dur: chosen[0], vexDur: chosen[1], dots: chosen[2] });
    pos += chosen[0];
    rest -= chosen[0];
  }
  return out;
}

interface Group {
  start: number;
  dur: number;
  pitches: number[];
  noteIdx: number[];
  fingers: (Finger | undefined)[];
  accs: (-1 | 1 | undefined)[];
  art?: Articulation;
  fermata?: boolean;
}

function groupHand(score: Score, hand: Hand): Group[] {
  const groups: Group[] = [];
  const idxs = score.notes
    .map((n, i) => ({ n, i }))
    .filter((x) => x.n.hand === hand)
    .sort((a, b) => a.n.start - b.n.start || a.n.pitch - b.n.pitch);
  for (const { n, i } of idxs) {
    const last = groups[groups.length - 1];
    if (last && Math.abs(last.start - n.start) < EPS) {
      last.pitches.push(n.pitch);
      last.noteIdx.push(i);
      last.fingers.push(n.finger);
      last.accs.push(n.acc);
      last.dur = Math.min(last.dur, n.dur);
      last.art ??= n.art;
      if (n.fermata) last.fermata = true;
    } else {
      const g: Group = { start: n.start, dur: n.dur, pitches: [n.pitch], noteIdx: [i], fingers: [n.finger], accs: [n.acc] };
      if (n.art) g.art = n.art;
      if (n.fermata) g.fermata = true;
      groups.push(g);
    }
  }
  // a single voice per staff: truncate overlapping groups for display
  for (let g = 0; g + 1 < groups.length; g++) {
    const gap = groups[g + 1].start - groups[g].start;
    if (groups[g].dur > gap + EPS) groups[g].dur = gap;
  }
  return groups;
}

export function layoutScore(score: Score): MeasureLayout[] {
  const count = measureCount(score);
  const hands = handsOf(score);
  const beatLen = score.timeSig[1] === 8 && score.timeSig[0] % 3 === 0 ? 1.5 : 1;
  const fullLen = measureLen(score);
  const measures: MeasureLayout[] = [];
  for (let m = 0; m < count; m++) {
    measures.push({ index: m, start: measureStart(score, m), len: measureLength(score, m), hands: {} });
  }
  for (const hand of hands) {
    const groups = groupHand(score, hand);
    let gi = 0;
    // carry: remainder of a group that crosses a bar line
    let carry: (Group & { tied: boolean }) | null = null;
    for (const meas of measures) {
      const ticks: Tick[] = [];
      const mEnd = meas.start + meas.len;
      let pos = meas.start;
      const pushRest = (to: number) => {
        if (to - pos <= EPS) return;
        for (const p of splitDuration(pos, to - pos, meas.start, beatLen)) {
          ticks.push({ start: p.start, dur: p.dur, rest: true, pitches: [], noteIdx: [], fingers: [], tieNext: false, tied: false, vexDur: p.vexDur, dots: p.dots });
        }
        pos = to;
      };
      const pushGroup = (g: Group, tiedIn: boolean): (Group & { tied: boolean }) | null => {
        pushRest(g.start);
        const end = Math.min(g.start + g.dur, mEnd);
        const pieces = splitDuration(g.start, end - g.start, meas.start, beatLen);
        const crosses = g.start + g.dur > mEnd + EPS;
        pieces.forEach((p, k) => {
          const t: Tick = {
            start: p.start, dur: p.dur, rest: false, pitches: g.pitches, noteIdx: g.noteIdx,
            fingers: k === 0 && !tiedIn ? g.fingers : g.fingers.map(() => undefined),
            tieNext: k < pieces.length - 1 || crosses, tied: tiedIn || k > 0, vexDur: p.vexDur, dots: p.dots,
          };
          if (g.accs.some(Boolean)) t.accs = g.accs;
          if (k === 0 && !tiedIn && g.art) t.art = g.art;
          if (k === 0 && !tiedIn && g.fermata) t.fermata = true;
          ticks.push(t);
        });
        pos = end;
        return crosses ? { ...g, start: mEnd, dur: g.start + g.dur - mEnd, tied: true } : null;
      };
      if (carry) carry = pushGroup(carry, true);
      while (!carry && gi < groups.length && groups[gi].start < mEnd - EPS) {
        carry = pushGroup(groups[gi], false);
        gi++;
      }
      if (ticks.length === 0 && Math.abs(meas.len - fullLen) < EPS) {
        // an empty measure gets one whole rest, in every meter
        ticks.push({ start: meas.start, dur: meas.len, rest: true, pitches: [], noteIdx: [], fingers: [], tieNext: false, tied: false, vexDur: 'w', dots: 0, fullRest: true });
        pos = mEnd;
      }
      pushRest(mEnd);
      meas.hands[hand] = ticks;
    }
  }
  return measures;
}
