// Transposition with correct spelling: every note keeps its scale degree, so a piece in C major
// moved to G major gets F sharp (not G flat), and chromatic notes keep their direction.

import { spell } from './music.js';
import type { Score, ScoreNote } from './score.js';

const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
/** tonic of the major key with n sharps (n < 0: flats) as letter index 0..6 (c = 0) */
const tonicLetter = (keySig: number) => (((keySig * 4) % 7) + 7) % 7;
const tonicPc = (keySig: number) => (((keySig * 7) % 12) + 12) % 12;

/** Key signature that results from moving `keySig` by `semitones`, choosing at most six accidentals. */
export function transposeKeySig(keySig: number, semitones: number): number {
  const pc = (((tonicPc(keySig) + semitones) % 12) + 12) % 12;
  // candidates -6..6 whose tonic has this pitch class; prefer few accidentals, then flats (Ges over Fis is rare: prefer sharps at 6)
  let best = 0;
  let found = false;
  for (let k = -6; k <= 6; k++) {
    if (tonicPc(k) !== pc) continue;
    if (!found || Math.abs(k) < Math.abs(best) || (Math.abs(k) === Math.abs(best) && k > best)) {
      best = k;
      found = true;
    }
  }
  return best;
}

function transposeNote(n: ScoreNote, semitones: number, fromKey: number, toKey: number, letterShift: number): ScoreNote {
  const s = spell(n.pitch, fromKey, n.acc);
  const pitch = n.pitch + semitones;
  // same scale degree: move the letter by the distance of the tonics
  const letter = (((s.letter + letterShift) % 7) + 7) % 7;
  const out: ScoreNote = { ...n, pitch };
  delete out.acc;
  // accidental = distance between the sounding pitch and the natural letter (nearest octave)
  let diff = (((pitch - LETTER_PC[letter]) % 12) + 12) % 12;
  if (diff > 6) diff -= 12;
  if (diff === 1 || diff === -1) out.acc = diff;
  else if (diff !== 0) {
    // would need a double accidental: fall back to the plain spelling of the target key
    const alt = spell(pitch, toKey);
    if (alt.acc === 1 || alt.acc === -1) out.acc = alt.acc;
  }
  return out;
}

const ROOT_RE = /^([A-H])([#b]?)(.*)$/;
const EN_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 };
const EN_LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

/** Chord symbols use English roots (Bb, F#m, C/E). */
function transposeSymbol(symbol: string, semitones: number, letterShift: number): string {
  const one = (part: string): string => {
    const m = ROOT_RE.exec(part);
    if (!m) return part;
    const li = EN_LETTERS.indexOf(m[1] === 'H' ? 'B' : m[1]);
    const pc = EN_PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + semitones;
    const letter = (((li + letterShift) % 7) + 7) % 7;
    let diff = (((pc - LETTER_PC[letter]) % 12) + 12) % 12;
    if (diff > 6) diff -= 12;
    if (Math.abs(diff) > 1) {
      // respell with the neighbouring letter instead of a double accidental
      const s = spell(60 + ((pc % 12) + 12) % 12, diff > 0 ? 1 : -3);
      return EN_LETTERS[s.letter] + (s.acc === 1 ? '#' : s.acc === -1 ? 'b' : '') + m[3];
    }
    return EN_LETTERS[letter] + (diff === 1 ? '#' : diff === -1 ? 'b' : '') + m[3];
  };
  const [main, bass] = symbol.split('/');
  return bass !== undefined ? `${one(main)}/${one(bass)}` : one(main);
}

/**
 * Transpose a score by `semitones` (positive = up).
 * @param keySig target key signature (-7..7). Default: the key that results from the interval,
 *   with at most six accidentals. Pass it explicitly to choose e.g. Ges-Dur (-6) over Fis-Dur (6).
 * Notes keep their scale degree, so the spelling is right in the new key; fingering, rhythm and all
 * marks stay. Clefs are kept; ids/titles are not changed (the caller names the result).
 */
export function transposeScore(score: Score, semitones: number, keySig?: number): Score {
  const toKey = keySig ?? transposeKeySig(score.keySig, semitones);
  if (!Number.isInteger(semitones)) throw new Error('transposeScore: semitones must be an integer');
  if (toKey < -7 || toKey > 7 || !Number.isInteger(toKey)) throw new Error('transposeScore: keySig must be an integer from -7 to 7');
  if ((((tonicPc(score.keySig) + semitones - tonicPc(toKey)) % 12) + 12) % 12 !== 0) {
    throw new Error(`transposeScore: key signature ${toKey} does not match ${semitones} semitones from key signature ${score.keySig}`);
  }
  const letterShift = tonicLetter(toKey) - tonicLetter(score.keySig);
  const notes = score.notes.map((n) => transposeNote(n, semitones, score.keySig, toKey, letterShift));
  for (const n of notes) if (n.pitch < 21 || n.pitch > 108) throw new Error('transposeScore: note outside the piano range');
  const out: Score = { ...score, keySig: toKey, notes };
  if (score.chords) out.chords = score.chords.map((c) => ({ ...c, symbol: transposeSymbol(c.symbol, semitones, letterShift) }));
  return out;
}
