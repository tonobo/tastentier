// Repeat signs and voltas.
//
// A Score always holds the *played* sequence: `notes`, `chords`, `dynamics` … are expanded, so the
// engine, the tempo ladder and all stored results work on plain linear time. `Score.repeats` keeps
// what is needed to engrave the written form again (ScoreView folds it back with `writtenForm`).

import type { Lang } from './i18n/core.js';
import { LocalizedError, ref } from './parser.i18n.js';
import { measureCount, measureLen, measureOf, type RepeatInfo, type Score } from './score.js';

export interface RepeatMarks {
  /** written measures that begin with |: */
  starts: number[];
  /** written measures that end with :| */
  ends: number[];
  voltas: { n: number; from: number; to: number }[];
}

export class RepeatError extends LocalizedError {}

/** Order in which the written measures are played. */
export function playOrder(count: number, marks: RepeatMarks, firstRepeatable = 0): number[] {
  const starts = new Set(marks.starts);
  const ends = new Set(marks.ends);
  const done = new Set<number>();
  const order: number[] = [];
  let section = firstRepeatable;
  let i = 0;
  while (i < count) {
    if (order.length > count * 4 + 8) throw new RepeatError(ref('repeatEndless'));
    if (starts.has(i)) section = i;
    const v1 = marks.voltas.find((v) => v.n === 1 && i >= v.from && i <= v.to);
    if (v1 && done.has(v1.to)) {
      // second time through: skip the first ending
      i = v1.to + 1;
      section = i;
      continue;
    }
    order.push(i);
    if (ends.has(i)) {
      if (!done.has(i)) {
        done.add(i);
        i = section;
        continue;
      }
      section = i + 1;
    }
    i++;
  }
  return order;
}

type Timed = { start: number };

/**
 * Expand a written score (no `repeats` yet) into the played sequence.
 * Repeats work on whole measures; a pickup measure is never repeated.
 */
export function expandRepeats(written: Score, marks: RepeatMarks): Score {
  const count = measureCount(written);
  const pickup = written.pickup ?? 0;
  for (const v of marks.voltas) {
    if (v.n === 1 && !marks.ends.includes(v.to)) throw new RepeatError(ref('voltaNeedsRepeat'));
  }
  const order = playOrder(count, marks, pickup > 0 ? 1 : 0);
  if (order.length === count && order.every((w, p) => w === p) && !marks.starts.length && !marks.ends.length && !marks.voltas.length) return written;
  if (pickup > 0 && order.indexOf(0, 1) >= 0) throw new RepeatError(ref('pickupRepeated'));
  for (let w = 0; w < count; w++) if (!order.includes(w)) throw new RepeatError(ref('barNeverPlayed', { bar: w + 1 }));

  // linear time: played measure p starts where written measure p would start
  const len = measureLen(written);
  const startOf = (idx: number) => (pickup > 0 ? (idx === 0 ? 0 : pickup + (idx - 1) * len) : idx * len);
  const byMeasure = <T extends Timed>(items: T[] | undefined): Map<number, T[]> => {
    const map = new Map<number, T[]>();
    for (const it of items ?? []) {
      const m = Math.min(count - 1, measureOf(written, it.start));
      const list = map.get(m);
      if (list) list.push(it);
      else map.set(m, [it]);
    }
    return map;
  };
  const expand = <T extends Timed>(items: T[] | undefined, shift: (it: T, by: number) => T): T[] => {
    const map = byMeasure(items);
    const out: T[] = [];
    order.forEach((w, p) => {
      const by = startOf(p) - startOf(w);
      for (const it of map.get(w) ?? []) out.push(shift(it, by));
    });
    return out;
  };
  const point = <T extends Timed>(it: T, by: number): T => ({ ...it, start: it.start + by });
  const span = <T extends Timed & { end: number }>(it: T, by: number): T => ({ ...it, start: it.start + by, end: it.end + by });

  const repeats: RepeatInfo = { order, starts: [...marks.starts].sort((a, b) => a - b), ends: [...marks.ends].sort((a, b) => a - b), voltas: marks.voltas.map((v) => ({ ...v })) };
  const score: Score = { ...written, notes: expand(written.notes, point), repeats };
  score.notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  if (written.chords) score.chords = expand(written.chords, point);
  if (written.lyrics) score.lyrics = expand(written.lyrics, point);
  if (written.dynamics) score.dynamics = expand(written.dynamics, point);
  if (written.slurs) score.slurs = expand(written.slurs, span);
  if (written.hairpins) score.hairpins = expand(written.hairpins, span);
  if (written.pedals) score.pedals = expand(written.pedals, span);
  return score;
}

export interface WrittenForm {
  /** the score as it is engraved (each written measure once), without `repeats` */
  score: Score;
  /** for every note of the written score: the indices of its occurrences in the played score */
  noteMap: number[][];
  /** played beat → beat in the written score */
  toWritten: (beat: number) => number;
  /** written measure index of a played measure */
  writtenMeasure: (playedMeasure: number) => number;
  repeats?: RepeatInfo;
}

/** Fold a played score back into its written form (identity for scores without repeats). */
export function writtenForm(score: Score): WrittenForm {
  const rep = score.repeats;
  if (!rep) {
    return { score, noteMap: score.notes.map((_n, i) => [i]), toWritten: (b) => b, writtenMeasure: (m) => m };
  }
  const pickup = score.pickup ?? 0;
  const len = measureLen(score);
  const startOf = (idx: number) => (pickup > 0 ? (idx === 0 ? 0 : pickup + (idx - 1) * len) : idx * len);
  const order = rep.order;
  const firstPlayed = new Map<number, number>();
  order.forEach((w, p) => {
    if (!firstPlayed.has(w)) firstPlayed.set(w, p);
  });
  const playedMeasure = (beat: number) => Math.min(order.length - 1, Math.max(0, measureOf(score, beat)));
  const shiftOf = (p: number) => startOf(order[p]) - startOf(p);
  const isFirst = (start: number) => {
    const p = playedMeasure(start);
    return firstPlayed.get(order[p]) === p;
  };
  const fold = <T extends Timed>(items: T[] | undefined, withEnd = false): T[] | undefined => {
    if (!items) return undefined;
    const out: T[] = [];
    for (const it of items) {
      if (!isFirst(it.start)) continue;
      const by = shiftOf(playedMeasure(it.start));
      const copy = { ...it, start: it.start + by } as T & { end?: number };
      if (withEnd && typeof copy.end === 'number') copy.end += by;
      out.push(copy);
    }
    return out.sort((a, b) => a.start - b.start);
  };

  const notes: Score['notes'] = [];
  const noteMap: number[][] = [];
  const index = new Map<string, number>();
  const keyOf = (w: number, hand: string, pitch: number, rel: number) => `${w}:${hand}:${pitch}:${Math.round(rel * 1000)}`;
  // first pass: first occurrences become the written notes
  score.notes.forEach((n, i) => {
    const p = playedMeasure(n.start);
    if (firstPlayed.get(order[p]) !== p) return;
    const rel = n.start - startOf(p);
    index.set(keyOf(order[p], n.hand, n.pitch, rel), notes.length);
    notes.push({ ...n, start: startOf(order[p]) + rel });
    noteMap.push([i]);
  });
  score.notes.forEach((n, i) => {
    const p = playedMeasure(n.start);
    if (firstPlayed.get(order[p]) === p) return;
    const wi = index.get(keyOf(order[p], n.hand, n.pitch, n.start - startOf(p)));
    if (wi !== undefined) noteMap[wi].push(i);
  });
  // keep notes and map sorted like a parsed score
  const perm = notes.map((_n, i) => i).sort((a, b) => notes[a].start - notes[b].start || notes[a].pitch - notes[b].pitch);
  const written: Score = { ...score, notes: perm.map((i) => notes[i]) };
  delete written.repeats;
  const chords = fold(score.chords);
  const lyrics = fold(score.lyrics);
  const dynamics = fold(score.dynamics);
  const slurs = fold(score.slurs, true);
  const hairpins = fold(score.hairpins, true);
  const pedals = fold(score.pedals, true);
  if (chords) written.chords = chords;
  if (lyrics) written.lyrics = lyrics;
  if (dynamics) written.dynamics = dynamics;
  if (slurs) written.slurs = slurs;
  if (hairpins) written.hairpins = hairpins;
  if (pedals) written.pedals = pedals;

  return {
    score: written,
    noteMap: perm.map((i) => noteMap[i]),
    toWritten: (beat) => {
      return Math.max(0, beat + shiftOf(playedMeasure(beat)));
    },
    writtenMeasure: (m) => order[Math.min(order.length - 1, Math.max(0, m))],
    repeats: rep,
  };
}

/** Written measure number (1-based) of a played measure – for labels like „Takt 3“. */
export function writtenMeasureNumber(score: Score, playedMeasure: number): number {
  const rep = score.repeats;
  if (!rep) return playedMeasure + 1;
  return rep.order[Math.min(rep.order.length - 1, Math.max(0, playedMeasure))] + 1;
}

/** Written measure index (0-based) of a played measure – the form that is stored next to the played one. */
export function writtenMeasureIndex(score: Score, playedMeasure: number): number {
  return writtenMeasureNumber(score, playedMeasure) - 1;
}

/** How often the written measure has come up when this played measure sounds (1 = first time through). */
export function measurePass(score: Score, playedMeasure: number): number {
  const rep = score.repeats;
  if (!rep) return 1;
  const p = Math.min(rep.order.length - 1, Math.max(0, playedMeasure));
  let pass = 0;
  for (let i = 0; i <= p; i++) if (rep.order[i] === rep.order[p]) pass++;
  return pass;
}

/** Played measures (0-based, in order) in which a written measure (0-based) sounds. */
export function playedMeasuresOf(score: Score, writtenMeasure: number): number[] {
  const rep = score.repeats;
  if (!rep) return [writtenMeasure];
  return rep.order.flatMap((w, p) => (w === writtenMeasure ? [p] : []));
}

/**
 * Number of a played measure as the learner sees it in the music: the written number, marked when the
 * measure sounds again because of a repeat – „3“, „3 (Wdh.)“, „3 (3. Mal)“.
 */
export function measureLabel(score: Score, playedMeasure: number, lang: Lang = 'de'): string {
  const n = writtenMeasureNumber(score, playedMeasure);
  const pass = measurePass(score, playedMeasure);
  if (pass === 1) return String(n);
  if (lang === 'en') return pass === 2 ? `${n} (repeat)` : `${n} (${pass}${pass === 3 ? 'rd' : 'th'} time)`;
  return pass === 2 ? `${n} (Wdh.)` : `${n} (${pass}. Mal)`;
}

/** „Takt 3“ / „Takt 3–4“ (en: "bar 3" / "bars 3–4") from labels or numbers that are already written ones. */
export function measureWord(from: string | number, to: string | number = from, lang: Lang = 'de'): string {
  if (lang === 'en') return String(from) === String(to) ? `bar ${from}` : `bars ${from}–${to}`;
  return String(from) === String(to) ? `Takt ${from}` : `Takt ${from}–${to}`;
}

/** „Takt 3“ / „Takt 3–4“ for a range of played measures (inclusive, 0-based), in written numbers. */
export function measureRangeLabel(score: Score, fromPlayed: number, toPlayed: number, lang: Lang = 'de'): string {
  const a = measureLabel(score, fromPlayed, lang);
  return fromPlayed === toPlayed ? measureWord(a, a, lang) : measureWord(a, measureLabel(score, toPlayed, lang), lang);
}
