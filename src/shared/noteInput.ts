// Notes as the teacher names them in a tool call → MIDI numbers. Accepted forms:
//   - MIDI numbers (60 = middle C), also as a string ("60")
//   - scientific pitch with an octave number, English letters: C4 = middle C, F#4, F♯4, Bb3, B♭3 (H4 = B4)
//   - the German text format of the app: c' = middle C, fis', es'', h (B natural), b (B flat), c, (one octave lower)
//   - German display names (Helmholtz): c¹, fis², h¹, c (small octave), C / Fis (great octave), C₁ (contra octave)

import { parsePitchName } from './parser.js';

const LETTER_PC: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11, h: 11 };
const SUPERSCRIPT: Record<string, number> = { '¹': 1, '²': 2, '³': 3, '⁴': 4, '⁵': 5 };
const SUBSCRIPT: Record<string, number> = { '₁': 1, '₂': 2 };

export const LOWEST_KEY = 21;
export const HIGHEST_KEY = 108;

/** One note → MIDI number, or null when the token is not a note name (or lies outside the 88 keys). */
export function parseNoteInput(input: string | number): number | null {
  const inRange = (p: number) => (Number.isInteger(p) && p >= LOWEST_KEY && p <= HIGHEST_KEY ? p : null);
  if (typeof input === 'number') return inRange(input);
  const tok = input.trim();
  if (!tok) return null;
  if (/^\d{1,3}$/.test(tok)) return inRange(Number(tok));
  // scientific: letter, accidental, octave number
  const sci = /^([A-Ha-h])(#|♯|b|♭|is|es|s)?(-?\d)$/.exec(tok);
  if (sci) {
    const pc = LETTER_PC[sci[1].toLowerCase()];
    const acc = !sci[2] ? 0 : sci[2] === '#' || sci[2] === '♯' || sci[2] === 'is' ? 1 : -1;
    return inRange((Number(sci[3]) + 1) * 12 + pc + acc);
  }
  // Helmholtz with super-/subscripts → the text format (apostrophes and commas)
  let t = tok;
  const sup = /[¹²³⁴⁵]$/.exec(t);
  if (sup) t = t.slice(0, -1) + "'".repeat(SUPERSCRIPT[sup[0]]);
  const sub = /[₁₂]$/.exec(t);
  let lower = 0;
  if (sub) {
    t = t.slice(0, -1);
    lower = SUBSCRIPT[sub[0]];
  }
  // a capital first letter is the great octave (one below the small one); "B" is B flat as in German
  if (/^[A-H]/.test(t)) {
    if (/[']/.test(t)) return null;
    t = t[0].toLowerCase() + t.slice(1) + ',';
  } else if (lower) return null;
  t += ','.repeat(lower);
  const p = parsePitchName(t);
  return p ? inRange(p.pitch) : null;
}

/** Parse a list; throws with the offending tokens. */
export function parseNotesInput(inputs: (string | number)[]): number[] {
  const bad: string[] = [];
  const out: number[] = [];
  for (const x of inputs) {
    const p = parseNoteInput(x);
    if (p === null) bad.push(String(x));
    else out.push(p);
  }
  if (bad.length) throw new NoteInputError(bad);
  return out;
}

export class NoteInputError extends Error {
  constructor(public tokens: string[]) {
    super(`Not a note on the 88 keys: ${tokens.map((t) => `"${t}"`).join(', ')}. Use MIDI numbers (60 = middle C), scientific names (C4, F#4, Bb3) or the text format (c', fis', b = B flat, h = B natural).`);
  }
}

/** Keyboard range around some notes for a diagram: whole white-key edges, at least one octave, with a little room. */
export function fittedRange(notes: number[]): [number, number] {
  let lo = Math.min(...notes);
  let hi = Math.max(...notes);
  // start on the C (or F) at or below the lowest note, end on the B/E at or above the highest
  while (lo % 12 !== 0 && lo % 12 !== 5) lo--;
  while (hi % 12 !== 11 && hi % 12 !== 4) hi++;
  if (hi - lo < 11) hi = lo + 11;
  return [Math.max(LOWEST_KEY, lo), Math.min(HIGHEST_KEY, hi)];
}
