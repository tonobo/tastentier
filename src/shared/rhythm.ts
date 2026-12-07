// Rhythm trainer: generated one-pitch patterns, tapped to the metronome.

import type { StageGate } from './curriculum/types.js';
import type { Lang } from './i18n/core.js';
import type { Score, ScoreNote } from './score.js';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A rhythmic cell: durations in quarter notes, negative numbers are rests. Its length is a whole number of beats. */
export type RhythmCell = number[];

export interface RhythmLevel extends StageGate {
  tempo: number;
  timeSig: [number, number];
  measures: number;
  /** cells this level adds to the ones of the earlier levels */
  cells: RhythmCell[];
  /** length of the closing note in beats */
  ending: number;
  /** how to count on this level */
  count: string;
  /** one sentence on what is new (shown when the level opens) */
  news: string;
  /** English title, count and news; read the level with `localized(level, lang)` (curriculum/l10n.ts) */
  en?: { title: string; count: string; news: string };
}

/**
 * Each level adds cells to the previous ones and opens with the lesson that explains them.
 * The last level needs both sixteenths (u14-sechzehntel) and syncopation (u14-synkopen, the later lesson).
 */
export const RHYTHM_LEVELS: RhythmLevel[] = [
  {
    id: 'viertel-halbe', requires: 'u1-puls', title: 'Viertel und Halbe', tempo: 60, timeSig: [4, 4], measures: 2, ending: 2,
    cells: [[1], [2], [1, 1]], count: '1 – 2 – 3 – 4', news: 'Viertel dauern einen Schlag, Halbe zwei.',
    en: { title: 'Quarter and half notes', count: '1 – 2 – 3 – 4', news: 'Quarter notes last one beat, half notes two.' },
  },
  {
    id: 'ganze', requires: 'u1-puls', title: 'Ganze Noten dazu', tempo: 66, timeSig: [4, 4], measures: 4, ending: 4,
    cells: [[4]], count: '1 – 2 – 3 – 4', news: 'Die ganze Note füllt den Takt: einmal anschlagen und bis vier weiterzählen.',
    en: { title: 'Adding whole notes', count: '1 – 2 – 3 – 4', news: 'The whole note fills the bar: strike once and keep counting to four.' },
  },
  {
    id: 'achtel', requires: 'u4-achtel', title: 'Achtel', tempo: 60, timeSig: [4, 4], measures: 2, ending: 2,
    cells: [[0.5, 0.5, 1], [1, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]], count: '1 und 2 und 3 und 4 und', news: 'Achtel teilen den Schlag in zwei gleiche Hälften – das „und“ liegt genau zwischen zwei Klicks.',
    en: { title: 'Eighth notes', count: '1 and 2 and 3 and 4 and', news: 'Eighth notes divide the beat into two equal halves – the “and” lies exactly between two clicks.' },
  },
  {
    id: 'pausen', requires: 'u4-pausen', title: 'Viertel- und halbe Pausen', tempo: 66, timeSig: [4, 4], measures: 2, ending: 2,
    cells: [[1, -1], [-1, 1], [2, -2]], count: '1 und 2 und 3 und 4 und', news: 'Pausen werden mitgezählt, aber nicht gespielt: Hand locker über der Taste lassen.',
    en: { title: 'Quarter and half rests', count: '1 and 2 and 3 and 4 and', news: 'Rests are counted but not played: keep your hand loose above the key.' },
  },
  {
    id: 'dreiertakt', requires: 'u4-dreiertakt', title: '3/4-Takt und punktierte Halbe', tempo: 72, timeSig: [3, 4], measures: 4, ending: 3,
    cells: [[3], [2, 1], [1, 1, 1]], count: '1 – 2 – 3, die 1 betont', news: 'Drei Schläge pro Takt; die punktierte Halbe dauert alle drei.',
    en: { title: '3/4 time and the dotted half note', count: '1 – 2 – 3, stress on 1', news: 'Three beats per bar; the dotted half note lasts all three.' },
  },
  {
    id: 'punktiert', requires: 'u7-punktiert', title: 'Punktierte Viertel', tempo: 66, timeSig: [4, 4], measures: 2, ending: 2,
    cells: [[1.5, 0.5], [0.5, 0.5, -1]], count: '1 und 2 und 3 und 4 und', news: 'Die punktierte Viertel reicht über den nächsten Schlag hinaus bis zum „und“ – die folgende Achtel kommt auf dieses „und“.',
    en: { title: 'Dotted quarter notes', count: '1 and 2 and 3 and 4 and', news: 'The dotted quarter note reaches past the next beat to the “and” – the eighth note that follows comes on that “and”.' },
  },
  {
    id: 'synkopen-sechzehntel', requires: 'u14-synkopen', title: 'Synkopen und Sechzehntel', tempo: 66, timeSig: [4, 4], measures: 2, ending: 2,
    cells: [[0.5, 1, 0.5], [-0.5, 0.5, 1], [1.5, 0.25, 0.25]], count: '1 e und e 2 e und e', news: 'Sechzehntel teilen den Schlag in vier; bei der Synkope liegt die lange Note zwischen den Schlägen.',
    en: { title: 'Syncopation and sixteenth notes', count: '1 e and a 2 e and a', news: 'Sixteenth notes divide the beat into four; in a syncopation the long note lies between the beats.' },
  },
];

export const RHYTHM_PITCH = 71;
/** Clean first-try runs of different patterns that open the next level. */
export const RHYTHM_RUNS_TO_ADVANCE = 3;

const cellLen = (c: RhythmCell) => c.reduce((s, d) => s + Math.abs(d), 0);

/** All cells known up to `level` that fit into a measure of `beats` quarter notes. */
export function rhythmCells(level: number, beats = 4): RhythmCell[] {
  const lv = Math.min(RHYTHM_LEVELS.length - 1, Math.max(0, level));
  return RHYTHM_LEVELS.slice(0, lv + 1).flatMap((l) => l.cells).filter((c) => cellLen(c) <= beats);
}

export interface FillOptions {
  /** cells to draw from */
  pool: RhythmCell[];
  /** cells that are preferred (the new material) */
  fresh: RhythmCell[];
  /** probability of taking a fresh cell when one fits */
  freshShare?: number;
  /** beats to fill */
  beats: number;
  /** may the first cell start with a rest? */
  allowLeadingRest?: boolean;
}

/** Fill `beats` quarter notes with cells. The pool must contain a one-beat cell. */
export function fillCells(rng: () => number, o: FillOptions): number[] {
  const out: number[] = [];
  let left = o.beats;
  let first = true;
  while (left > 1e-9) {
    const fits = (c: RhythmCell) => cellLen(c) <= left + 1e-9 && (o.allowLeadingRest || !first || c[0] > 0);
    const fresh = o.fresh.filter(fits);
    const pool = o.pool.filter(fits);
    const from = fresh.length && rng() < (o.freshShare ?? 0.55) ? fresh : pool;
    const cell = from.length ? from[Math.floor(rng() * from.length)] : [Math.min(1, left)];
    out.push(...cell);
    left -= cellLen(cell);
    first = false;
  }
  return out;
}

/** A generated pattern of the given level. `lang` is the language of the score title. */
export function generateRhythm(level: number, seed: number, measures?: number, lang: Lang = 'de'): Score {
  const lv = Math.min(RHYTHM_LEVELS.length - 1, Math.max(0, level));
  const def = RHYTHM_LEVELS[lv];
  const rng = mulberry32(seed);
  const beats = (def.timeSig[0] * 4) / def.timeSig[1];
  const pool = rhythmCells(lv, beats);
  const fresh = def.cells.filter((c) => cellLen(c) <= beats);
  const total = measures ?? def.measures;
  const notes: ScoreNote[] = [];
  let pos = 0;
  for (let m = 0; m < total; m++) {
    const last = m === total - 1;
    const durs = fillCells(rng, { pool, fresh, beats: last ? beats - def.ending : beats, allowLeadingRest: m > 0 });
    if (last) durs.push(def.ending);
    for (const d of durs) {
      if (d > 0) notes.push({ pitch: RHYTHM_PITCH, start: pos, dur: d, hand: 'R' });
      pos += Math.abs(d);
    }
  }
  return {
    id: `rhythmus-${lv}-${seed}`, title: lang === 'en' ? `Rhythm level ${lv + 1}` : `Rhythmus Stufe ${lv + 1}`, timeSig: def.timeSig, keySig: 0, tempo: def.tempo,
    clefs: { R: 'treble', L: 'bass' }, notes, license: lang === 'en' ? 'generated' : 'generiert',
  };
}

/** Identity of a pattern independent of its seed: onsets and durations. Two seeds can yield the same pattern. */
export function rhythmSignature(score: Pick<Score, 'notes' | 'timeSig'>): string {
  return `${score.timeSig[0]}/${score.timeSig[1]}:${score.notes.map((n) => `${n.start}+${n.dur}`).join(',')}`;
}
