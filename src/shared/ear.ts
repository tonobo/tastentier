// Ear training "Hören und Nachspielen": a short melody in the current five-finger position is
// played and has to be played back; later also "major or minor?".
// Stage titles are German, `en` holds the English title; read them with `localized(stage, lang)`.

import type { StageGate } from './curriculum/types.js';

export const EAR_STAGES: StageGate[] = [
  { id: 'schritte', requires: 'u2-schritte', title: '2–3 Töne in Schritten', en: { title: '2–3 notes in steps' } },
  { id: 'terzen', requires: 'u2-terzen', title: '3–4 Töne mit Terzen', en: { title: '3–4 notes with thirds' } },
  { id: 'fuenf', requires: 'u2-stuecke', title: 'bis zu 5 Töne', en: { title: 'up to 5 notes' } },
  { id: 'g-lage', requires: 'u5-g-lage', title: 'auch in der G-Lage', en: { title: 'also in the G position' } },
  { id: 'dur-moll', requires: 'u8-a-moll', title: 'Dur oder Moll?', en: { title: 'Major or minor?' } },
];

export const EAR_POSITIONS = {
  C: [60, 62, 64, 65, 67],
  G: [67, 69, 71, 72, 74],
} as const;

export type EarItem =
  | { type: 'melodie'; id: string; notes: number[]; position: keyof typeof EAR_POSITIONS }
  | { type: 'dur-moll'; id: string; notes: number[]; root: number; quality: 'dur' | 'moll' };

export interface EarOptions {
  /** pitches to feature more often */
  focusNotes?: number[];
  /** force a number of notes (2..5) */
  length?: number;
}

const TRIAD_ROOTS = [60, 65, 67, 57, 62];

/**
 * One listening task from the unlocked stages (ids of EAR_STAGES). Melodies start on the first or
 * fifth note of the position – the start note is always told – and move in steps, later thirds.
 */
export function makeEarItem(unlocked: ReadonlySet<string>, rng: () => number = Math.random, opts: EarOptions = {}): EarItem {
  if (unlocked.has('dur-moll') && opts.length === undefined && rng() < 0.3) {
    const root = TRIAD_ROOTS[Math.floor(rng() * TRIAD_ROOTS.length)];
    const quality = rng() < 0.5 ? 'dur' : 'moll';
    return { type: 'dur-moll', id: `dm:${quality}:${root}`, root, quality, notes: [root, root + (quality === 'dur' ? 4 : 3), root + 7] };
  }
  const position: keyof typeof EAR_POSITIONS = unlocked.has('g-lage') && rng() < 0.4 ? 'G' : 'C';
  const scale = EAR_POSITIONS[position];
  const thirds = unlocked.has('terzen');
  const [minLen, maxLen] = unlocked.has('fuenf') ? [3, 5] : thirds ? [3, 4] : [2, 3];
  const length = Math.min(5, Math.max(2, opts.length ?? minLen + Math.floor(rng() * (maxLen - minLen + 1))));
  const focus = new Set(opts.focusNotes ?? []);
  let idx = thirds && rng() < 0.3 ? 4 : 0;
  const notes = [scale[idx]];
  while (notes.length < length) {
    const moves = [-1, 1, ...(thirds ? [-2, 2] : [])].filter((d) => idx + d >= 0 && idx + d < scale.length);
    const ws = moves.map((d) => (Math.abs(d) === 1 ? 3 : 1.5) * (focus.has(scale[idx + d]) ? 3 : 1));
    let r = rng() * ws.reduce((s, x) => s + x, 0);
    let move = moves[moves.length - 1];
    for (let i = 0; i < moves.length; i++) {
      r -= ws[i];
      if (r <= 0) {
        move = moves[i];
        break;
      }
    }
    idx += move;
    notes.push(scale[idx]);
  }
  return { type: 'melodie', id: `mel:${notes.join('-')}`, notes, position };
}
