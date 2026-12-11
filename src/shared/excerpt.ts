// A few bars of a piece, as the teacher's chat widgets show and open them. Bars are counted as printed in the
// music (written, 1-based) – also in pieces with repeat signs, whose `Score.notes` hold the played sequence.

import { playedMeasuresOf, writtenForm } from './repeats.js';
import { EPS, measureCount, measureLength, measureStart, type Hand, type Score } from './score.js';

export type HandName = 'left' | 'right' | 'both';
export const HAND_OF: Record<Exclude<HandName, 'both'>, Hand> = { left: 'L', right: 'R' };

/** Number of bars as printed in the music. */
export function writtenBarCount(score: Score): number {
  return score.repeats ? Math.max(...score.repeats.order) + 1 : measureCount(score);
}

/** The bars `fromBar`–`toBar` (written, 1-based, inclusive) as a score of their own, optionally one hand only. */
export function excerptScore(score: Score, fromBar: number, toBar: number, hand: HandName = 'both'): Score {
  const written = writtenForm(score).score;
  const count = writtenBarCount(score);
  if (!Number.isInteger(fromBar) || !Number.isInteger(toBar) || fromBar < 1 || toBar < fromBar || toBar > count) {
    throw new RangeError(`bars ${fromBar}–${toBar} outside 1–${count}`);
  }
  const s = measureStart(written, fromBar - 1);
  const e = measureStart(written, toBar - 1) + measureLength(written, toBar - 1);
  const inside = (b: number) => b >= s - EPS && b < e - EPS;
  const keepHand = (h: Hand) => hand === 'both' || h === HAND_OF[hand];
  const out: Score = {
    ...written,
    id: `${score.id}#${fromBar}-${toBar}${hand === 'both' ? '' : `-${hand}`}`,
    notes: written.notes.filter((n) => inside(n.start) && keepHand(n.hand)).map((n) => ({ ...n, start: n.start - s, dur: Math.min(n.dur, e - n.start) })),
  };
  delete out.repeats;
  if (fromBar > 1 || !written.pickup) delete out.pickup;
  const point = <T extends { start: number }>(xs?: T[]) => xs?.filter((x) => inside(x.start)).map((x) => ({ ...x, start: x.start - s }));
  const span = <T extends { start: number; end: number }>(xs?: T[]) => xs?.filter((x) => inside(x.start) && x.end <= e + EPS).map((x) => ({ ...x, start: x.start - s, end: x.end - s }));
  if (written.chords) out.chords = point(written.chords);
  if (written.lyrics) out.lyrics = point(written.lyrics);
  if (written.dynamics) out.dynamics = point(written.dynamics);
  if (written.slurs) out.slurs = span(written.slurs)!.filter((x) => keepHand(x.hand));
  if (written.hairpins) out.hairpins = span(written.hairpins);
  if (written.pedals) out.pedals = span(written.pedals);
  return out;
}

/** Written bars (1-based) → the played measures (0-based) to loop on the practice page: first time through. */
export function playedLoop(score: Score, fromBar: number, toBar: number): [number, number] {
  const count = writtenBarCount(score);
  const from = Math.min(Math.max(1, fromBar), count);
  const to = Math.min(Math.max(from, toBar), count);
  const pf = playedMeasuresOf(score, from - 1)[0] ?? 0;
  const pt = playedMeasuresOf(score, to - 1).find((p) => p >= pf) ?? pf;
  return [pf, pt];
}
