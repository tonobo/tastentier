// Interval and chord questions for the trainer "Intervalle und Akkorde" ("Intervals and chords").
// Text fields are German, `en` holds the English text; read them with `localized(x, lang)`.

import { localized } from './curriculum/l10n.js';
import type { StageGate } from './curriculum/types.js';
import type { Lang } from './i18n/core.js';
import type { Clef } from './score.js';

/** Independent building blocks: each opens with its lesson. */
export const INTERVAL_STAGES: StageGate[] = [
  { id: 'sekunde-terz', requires: 'u2-terzen', title: 'Sekunde und Terz', en: { title: 'Second and third' } },
  { id: 'bass', requires: 'u3-bassschluessel', title: 'Intervalle im Bassschlüssel', en: { title: 'Intervals in the bass clef' } },
  { id: 'quarte-quinte', requires: 'u5-quarte-quinte', title: 'Quarte und Quinte', en: { title: 'Fourth and fifth' } },
  { id: 'akkorde', requires: 'u6-f-dur', title: 'Akkorde C, F und G7', en: { title: 'Chords C, F and G7' } },
  { id: 'akkorde-moll', requires: 'u6-symbole', title: 'Akkorde G, a-Moll und d-Moll', en: { title: 'Chords G, A minor and D minor' } },
  { id: 'sexte-oktave', requires: 'u8-c-dur', title: 'Sexte und Oktave', en: { title: 'Sixth and octave' } },
];

export interface ChordDef {
  symbol: string;
  pitches: number[];
  clef: Clef;
  explain: string;
  stage: 'akkorde' | 'akkorde-moll';
  en?: { explain: string };
}

export const CHORDS: ChordDef[] = [
  { symbol: 'C', pitches: [48, 52, 55], clef: 'bass', stage: 'akkorde', explain: 'c – e – g: der C-Dur-Dreiklang in Grundstellung.', en: { explain: 'C3 – E3 – G3: the C major triad in root position.' } },
  { symbol: 'G7', pitches: [47, 53, 55], clef: 'bass', stage: 'akkorde', explain: 'H – f – g: G7 als Nachbargriff zu C.', en: { explain: 'B2 – F3 – G3: G7 as the neighbouring shape of C.' } },
  { symbol: 'F', pitches: [48, 53, 57], clef: 'bass', stage: 'akkorde', explain: 'c – f – a: F-Dur als Nachbargriff zu C.', en: { explain: 'C3 – F3 – A3: F major as the neighbouring shape of C.' } },
  { symbol: 'C', pitches: [60, 64, 67], clef: 'treble', stage: 'akkorde', explain: 'c¹ – e¹ – g¹: C-Dur in der rechten Hand.', en: { explain: 'C4 – E4 – G4: C major in the right hand.' } },
  { symbol: 'F', pitches: [65, 69, 72], clef: 'treble', stage: 'akkorde', explain: 'f¹ – a¹ – c²: F-Dur in Grundstellung.', en: { explain: 'F4 – A4 – C5: F major in root position.' } },
  { symbol: 'G', pitches: [55, 59, 62], clef: 'bass', stage: 'akkorde-moll', explain: 'g – h – d¹: G-Dur in Grundstellung.', en: { explain: 'G3 – B3 – D4: G major in root position.' } },
  { symbol: 'Am', pitches: [57, 60, 64], clef: 'treble', stage: 'akkorde-moll', explain: 'a – c¹ – e¹: a-Moll, die kleine Terz unten macht den Moll-Klang.', en: { explain: 'A3 – C4 – E4: A minor; the minor third at the bottom makes the minor sound.' } },
  { symbol: 'Dm', pitches: [62, 65, 69], clef: 'treble', stage: 'akkorde-moll', explain: 'd¹ – f¹ – a¹: d-Moll.', en: { explain: 'D4 – F4 – A4: D minor.' } },
];

const WHITE_TREBLE = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77];
const WHITE_BASS = [43, 45, 47, 48, 50, 52, 53, 55, 57, 59, 60];

export type IntervalMode = 'intervalle' | 'akkorde';

export interface IntervalQuestion {
  mode: IntervalMode;
  /** stable id for statistics: "int:<size>:<t|b>:<m|h>" or "akk:<symbol>:<t|b>" */
  itemId: string;
  /** statistics bucket: "int:<size>" or "akk:<symbol>" */
  group: string;
  pitches: number[];
  melodic: boolean;
  clef: Clef;
  /** generic interval size (2 = Sekunde …); undefined for chords */
  size?: number;
  /** chord symbol with English root; undefined for intervals */
  symbol?: string;
  /** answer options: interval sizes or chord symbols, in display order */
  options: (number | string)[];
  explain?: string;
}

/** Interval sizes the unlocked building blocks allow (empty: nothing unlocked). */
export function intervalSizes(unlocked: ReadonlySet<string>): number[] {
  const sizes: number[] = [];
  if (unlocked.has('sekunde-terz')) sizes.push(2, 3);
  if (unlocked.has('quarte-quinte')) sizes.push(4, 5);
  if (unlocked.has('sexte-oktave')) sizes.push(6, 8);
  return sizes;
}

export function chordPool(unlocked: ReadonlySet<string>): ChordDef[] {
  return CHORDS.filter((c) => unlocked.has(c.stage));
}

function weighted<T>(rng: () => number, xs: T[], weight: (x: T) => number): T {
  const ws = xs.map(weight);
  let r = rng() * ws.reduce((s, x) => s + x, 0);
  for (let i = 0; i < xs.length; i++) {
    r -= ws[i];
    if (r <= 0) return xs[i];
  }
  return xs[xs.length - 1];
}

/**
 * Build one question from the unlocked building blocks. `weak` (group → extra weight) lets a
 * caller feature intervals or chords that went wrong. Returns null when nothing is unlocked.
 * `lang` is the language of the `explain` text of chord questions.
 */
export function makeIntervalQuestion(mode: IntervalMode, unlocked: ReadonlySet<string>, rng: () => number = Math.random, weak: Record<string, number> = {}, lang: Lang = 'de'): IntervalQuestion | null {
  if (mode === 'akkorde') {
    const pool = chordPool(unlocked);
    if (!pool.length) return null;
    const c = weighted(rng, pool, (x) => 1 + (weak[`akk:${x.symbol}`] ?? 0));
    const symbols = [...new Set(pool.map((x) => x.symbol))];
    const others = symbols.filter((s) => s !== c.symbol).map((s) => [rng(), s] as const).sort((a, b) => a[0] - b[0]).slice(0, 3).map((x) => x[1]);
    const options = [c.symbol, ...others].map((s) => [rng(), s] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    return { mode, itemId: `akk:${c.symbol}:${c.clef === 'treble' ? 't' : 'b'}`, group: `akk:${c.symbol}`, pitches: c.pitches, melodic: false, clef: c.clef, symbol: c.symbol, options, explain: localized(c, lang).explain };
  }
  const sizes = intervalSizes(unlocked);
  if (!sizes.length) return null;
  const size = weighted(rng, sizes, (s) => 1 + (weak[`int:${s}`] ?? 0));
  const clef: Clef = unlocked.has('bass') && rng() >= 0.6 ? 'bass' : 'treble';
  const scale = clef === 'treble' ? WHITE_TREBLE : WHITE_BASS;
  const lowIdx = Math.floor(rng() * (scale.length - (size - 1)));
  const a = scale[lowIdx];
  const b = scale[lowIdx + size - 1];
  const melodic = rng() < 0.5;
  const up = rng() < 0.6;
  return {
    mode, itemId: `int:${size}:${clef === 'treble' ? 't' : 'b'}:${melodic ? 'm' : 'h'}`, group: `int:${size}`,
    pitches: melodic ? (up ? [a, b] : [b, a]) : [a, b], melodic, clef, size, options: sizes,
  };
}
