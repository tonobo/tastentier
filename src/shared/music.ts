// Pitch helpers and note naming (German H/B convention and English names).

import type { Lang } from './i18n/core.js';

export type NoteNaming = 'de' | 'en';

const LETTERS = ['c', 'd', 'e', 'f', 'g', 'a', 'b'] as const;
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];

export interface Spelling {
  /** 0..6 = c d e f g a b(english) */
  letter: number;
  /** -1 flat, 0 natural, 1 sharp */
  acc: -1 | 0 | 1;
  /** scientific octave of the *letter* (C4 = middle C) */
  octave: number;
}

const FLAT_ORDER = [10, 3, 8, 1, 6];

/** Decide whether a black key is spelled with a flat in the given key signature. */
export function prefersFlat(pc: number, keySig: number): boolean {
  if (keySig >= 0) {
    if (pc === 10) return keySig <= 1;
    if (pc === 3) return keySig === 0;
    return false;
  }
  const n = Math.min(-keySig + 2, 5);
  return FLAT_ORDER.slice(0, n).includes(pc);
}

export function isBlackKey(pitch: number): boolean {
  return [1, 3, 6, 8, 10].includes(((pitch % 12) + 12) % 12);
}

/**
 * Spell a pitch. `acc` is the spelling from the source text (ScoreNote.acc: 1 = sharp, -1 = flat)
 * and wins over the key signature when it leads to a valid letter (dis vs. es, his, ces …).
 */
export function spell(pitch: number, keySig = 0, acc?: -1 | 0 | 1): Spelling {
  if (acc === 1 || acc === -1) {
    const base = pitch - acc;
    const li = LETTER_PC.indexOf(((base % 12) + 12) % 12);
    if (li >= 0) return { letter: li, acc, octave: Math.floor(base / 12) - 1 };
  }
  const pc = ((pitch % 12) + 12) % 12;
  const octave = Math.floor(pitch / 12) - 1;
  const li = LETTER_PC.indexOf(pc);
  if (li >= 0) return { letter: li, acc: 0, octave };
  if (prefersFlat(pc, keySig)) return { letter: LETTER_PC.indexOf(pc + 1), acc: -1, octave };
  return { letter: LETTER_PC.indexOf(pc - 1), acc: 1, octave };
}

/** VexFlow key string such as "c#/4" or "bb/3". */
export function vexKey(pitch: number, keySig = 0, srcAcc?: -1 | 0 | 1): { key: string; acc: -1 | 0 | 1 } {
  const s = spell(pitch, keySig, srcAcc);
  const acc = s.acc === 1 ? '#' : s.acc === -1 ? 'b' : '';
  return { key: `${LETTERS[s.letter]}${acc}/${s.octave}`, acc: s.acc };
}

const DE_NATURAL = ['C', 'D', 'E', 'F', 'G', 'A', 'H'];
const EN_NATURAL = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

/** Pitch-class name, e.g. "Fis"/"F♯", "B"/"B♭", "H"/"B". */
export function pitchClassName(pitch: number, naming: NoteNaming = 'de', keySig = 0, acc?: -1 | 0 | 1): string {
  const s = spell(pitch, keySig, acc);
  if (naming === 'en') {
    return EN_NATURAL[s.letter] + (s.acc === 1 ? '♯' : s.acc === -1 ? '♭' : '');
  }
  const base = DE_NATURAL[s.letter];
  if (s.acc === 0) return base;
  if (s.acc === 1) return base + 'is';
  if (base === 'H') return 'B';
  if (base === 'E') return 'Es';
  if (base === 'A') return 'As';
  return base + 'es';
}

const SUPER = ['', '¹', '²', '³', '⁴', '⁵'];

/**
 * Full note name with octave. German uses Helmholtz notation (C, c, c¹, c² …),
 * English uses scientific pitch notation (C4).
 */
export function noteName(pitch: number, naming: NoteNaming = 'de', keySig = 0, acc?: -1 | 0 | 1): string {
  const s = spell(pitch, keySig, acc);
  const name = pitchClassName(pitch, naming, keySig, acc);
  if (naming === 'en') return `${name}${s.octave}`;
  if (s.octave >= 3) return name.toLowerCase() + (SUPER[s.octave - 3] ?? `${s.octave - 3}`);
  if (s.octave === 2) return name;
  return name + '₁₂₃'[1 - s.octave];
}

/** Translate a chord symbol written with English roots (Bb, B, F#m) into the chosen naming. */
export function chordSymbolName(symbol: string, naming: NoteNaming = 'de'): string {
  const m = /^([A-H])([#b♯♭]?)(.*)$/.exec(symbol);
  if (!m) return symbol;
  const [, root, accRaw, rest] = m;
  const acc = accRaw === '#' || accRaw === '♯' ? 1 : accRaw === 'b' || accRaw === '♭' ? -1 : 0;
  if (naming === 'en') return root + (acc === 1 ? '♯' : acc === -1 ? '♭' : '') + rest;
  if (root === 'B') return (acc === -1 ? 'B' : acc === 1 ? 'His' : 'H') + rest;
  if (acc === 0) return root + rest;
  if (acc === 1) return root + 'is' + rest;
  if (root === 'E') return 'Es' + rest;
  if (root === 'A') return 'As' + rest;
  return root + 'es' + rest;
}

export const INTERVAL_NAMES: Record<number, string> = {
  0: 'Prime', 1: 'kleine Sekunde', 2: 'große Sekunde', 3: 'kleine Terz', 4: 'große Terz', 5: 'Quarte',
  6: 'Tritonus', 7: 'Quinte', 8: 'kleine Sexte', 9: 'große Sexte', 10: 'kleine Septime', 11: 'große Septime', 12: 'Oktave',
};

export const INTERVAL_NAMES_EN: Record<number, string> = {
  0: 'unison', 1: 'minor second', 2: 'major second', 3: 'minor third', 4: 'major third', 5: 'perfect fourth',
  6: 'tritone', 7: 'perfect fifth', 8: 'minor sixth', 9: 'major sixth', 10: 'minor seventh', 11: 'major seventh', 12: 'octave',
};

/** Name of an interval of `semitones` (0–12), e.g. "kleine Terz" / "minor third"; empty for anything else. */
export function intervalName(semitones: number, lang: Lang = 'de'): string {
  return (lang === 'en' ? INTERVAL_NAMES_EN : INTERVAL_NAMES)[semitones] ?? '';
}

/**
 * How a score spells a pitch class: the accidental of the first note with that pitch class.
 * Use it to name played (wrong) notes or keys the way the piece writes them.
 * Returns undefined when the score has no such note or writes it without accidental.
 */
export function accIn(score: { notes: { pitch: number; acc?: -1 | 1 }[] }, pitch: number): -1 | 1 | undefined {
  const pc = ((pitch % 12) + 12) % 12;
  for (const n of score.notes) if (n.acc && ((n.pitch % 12) + 12) % 12 === pc) return n.acc;
  return undefined;
}

/** Note name with octave for a note of a score, in the spelling of the source. */
export function scoreNoteName(score: { keySig: number; notes: { pitch: number; acc?: -1 | 1 }[] }, note: { pitch: number; acc?: -1 | 1 }, naming: NoteNaming = 'de'): string {
  return noteName(note.pitch, naming, score.keySig, note.acc ?? accIn(score, note.pitch));
}

/** Generic (diatonic) interval number between two pitches: 2 = second, 3 = third … */
export function diatonicInterval(a: number, b: number, keySig = 0): number {
  const sa = spell(Math.min(a, b), keySig);
  const sb = spell(Math.max(a, b), keySig);
  return sb.octave * 7 + sb.letter - (sa.octave * 7 + sa.letter) + 1;
}

export const GENERIC_INTERVAL_NAMES: Record<number, string> = {
  1: 'Prime', 2: 'Sekunde', 3: 'Terz', 4: 'Quarte', 5: 'Quinte', 6: 'Sexte', 7: 'Septime', 8: 'Oktave',
};

export const GENERIC_INTERVAL_NAMES_EN: Record<number, string> = {
  1: 'Unison', 2: 'Second', 3: 'Third', 4: 'Fourth', 5: 'Fifth', 6: 'Sixth', 7: 'Seventh', 8: 'Octave',
};

/** Name of a generic interval size (1–8), e.g. "Terz" / "Third"; empty for anything else. */
export function genericIntervalName(size: number, lang: Lang = 'de'): string {
  return (lang === 'en' ? GENERIC_INTERVAL_NAMES_EN : GENERIC_INTERVAL_NAMES)[size] ?? '';
}

export function midiToFreq(pitch: number): number {
  return 440 * Math.pow(2, (pitch - 69) / 12);
}
