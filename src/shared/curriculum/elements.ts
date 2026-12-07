// Which notation elements does a score show? Used for the "nothing unexplained" guarantee of the
// curriculum (tests/unit/curriculum-order.test.ts): a score may only use what the lessons up to it
// have introduced (`Lesson.introduces`). Pure functions.

import type { Lang } from '../i18n/core.js';
import { spell } from '../music.js';
import { layoutScore } from '../layout.js';
import { EPS, measureOf, type Score } from '../score.js';
import type { NotationElement } from './types.js';

/** Readable names of all element ids (also the list of ids that exist). */
export const ELEMENT_LABEL: Record<string, string> = {
  'system:violin': 'Violinschlüssel',
  'system:bass': 'Bassschlüssel',
  klaviersystem: 'Klaviersystem (zwei Systeme)',
  'haende-zusammen': 'beide Hände gleichzeitig',
  'takt:4/4': '4/4-Takt',
  'takt:3/4': '3/4-Takt',
  'takt:2/4': '2/4-Takt',
  'takt:3/8': '3/8-Takt',
  'takt:6/8': '6/8-Takt',
  'note:ganze': 'Ganze Note',
  'note:halbe': 'Halbe Note',
  'note:viertel': 'Viertelnote',
  'note:achtel': 'Achtelnote',
  'note:sechzehntel': 'Sechzehntelnote',
  'note:punktierte-halbe': 'punktierte Halbe',
  'note:punktierte-viertel': 'punktierte Viertel',
  'note:punktierte-achtel': 'punktierte Achtel',
  'pause:ganze': 'Ganze Pause',
  'pause:halbe': 'Halbe Pause',
  'pause:viertel': 'Viertelpause',
  'pause:achtel': 'Achtelpause',
  'pause:sechzehntel': 'Sechzehntelpause',
  'pause:punktierte-halbe': 'punktierte Halbe Pause',
  'pause:punktierte-viertel': 'punktierte Viertelpause',
  'pause:punktierte-achtel': 'punktierte Achtelpause',
  kreuz: 'Kreuz (♯) vor der Note',
  be: 'Be (♭) vor der Note',
  aufloesung: 'Auflösungszeichen (♮)',
  'vorzeichnung:1': 'Vorzeichnung mit einem Kreuz (G-Dur / e-Moll)',
  'vorzeichnung:2': 'Vorzeichnung mit zwei Kreuzen (D-Dur / h-Moll)',
  'vorzeichnung:3': 'Vorzeichnung mit drei Kreuzen (A-Dur / fis-Moll)',
  'vorzeichnung:-1': 'Vorzeichnung mit einem Be (F-Dur / d-Moll)',
  'vorzeichnung:-2': 'Vorzeichnung mit zwei Be (B-Dur / g-Moll)',
  'hl:violin:unten:1': 'Violinschlüssel: erste Hilfslinie unten (c¹, h)',
  'hl:violin:unten:2': 'Violinschlüssel: zweite Hilfslinie unten (a, g)',
  'hl:violin:oben:1': 'Violinschlüssel: erste Hilfslinie oben (a², h²)',
  'hl:violin:oben:2': 'Violinschlüssel: zweite Hilfslinie oben (c³, d³)',
  'hl:bass:oben:1': 'Bassschlüssel: erste Hilfslinie oben (c¹, d¹)',
  'hl:bass:oben:2': 'Bassschlüssel: zweite Hilfslinie oben (e¹, f¹)',
  'hl:bass:unten:1': 'Bassschlüssel: erste Hilfslinie unten (E, D)',
  'hl:bass:unten:2': 'Bassschlüssel: zweite Hilfslinie unten (C, H₁)',
  haltebogen: 'Haltebogen',
  bindebogen: 'Bindebogen',
  staccato: 'Staccato-Punkt',
  akzent: 'Akzent',
  tenuto: 'Tenuto-Strich',
  fermate: 'Fermate',
  zusammenklang: 'mehrere Töne übereinander (Zusammenklang, Akkord)',
  akkordsymbole: 'Akkordsymbole über dem System',
  'dynamik:pp': 'pianissimo (pp)',
  'dynamik:p': 'piano (p)',
  'dynamik:mp': 'mezzopiano (mp)',
  'dynamik:mf': 'mezzoforte (mf)',
  'dynamik:f': 'forte (f)',
  'dynamik:ff': 'fortissimo (ff)',
  gabeln: 'crescendo- und decrescendo-Gabeln',
  pedal: 'Pedalzeichen',
  wiederholung: 'Wiederholungszeichen',
  klammern: 'Klammern 1 und 2 (Volten)',
  auftakt: 'Auftakt',
};

/** English names of all element ids (octaves in scientific pitch notation, C4 = middle C). */
export const ELEMENT_LABEL_EN: Record<string, string> = {
  'system:violin': 'treble clef',
  'system:bass': 'bass clef',
  klaviersystem: 'grand staff (two staves)',
  'haende-zusammen': 'both hands at the same time',
  'takt:4/4': '4/4 time',
  'takt:3/4': '3/4 time',
  'takt:2/4': '2/4 time',
  'takt:3/8': '3/8 time',
  'takt:6/8': '6/8 time',
  'note:ganze': 'whole note',
  'note:halbe': 'half note',
  'note:viertel': 'quarter note',
  'note:achtel': 'eighth note',
  'note:sechzehntel': 'sixteenth note',
  'note:punktierte-halbe': 'dotted half note',
  'note:punktierte-viertel': 'dotted quarter note',
  'note:punktierte-achtel': 'dotted eighth note',
  'pause:ganze': 'whole rest',
  'pause:halbe': 'half rest',
  'pause:viertel': 'quarter rest',
  'pause:achtel': 'eighth rest',
  'pause:sechzehntel': 'sixteenth rest',
  'pause:punktierte-halbe': 'dotted half rest',
  'pause:punktierte-viertel': 'dotted quarter rest',
  'pause:punktierte-achtel': 'dotted eighth rest',
  kreuz: 'sharp (♯) before the note',
  be: 'flat (♭) before the note',
  aufloesung: 'natural sign (♮)',
  'vorzeichnung:1': 'key signature with one sharp (G major / E minor)',
  'vorzeichnung:2': 'key signature with two sharps (D major / B minor)',
  'vorzeichnung:3': 'key signature with three sharps (A major / F♯ minor)',
  'vorzeichnung:-1': 'key signature with one flat (F major / D minor)',
  'vorzeichnung:-2': 'key signature with two flats (B♭ major / G minor)',
  'hl:violin:unten:1': 'treble clef: first ledger line below (C4, B3)',
  'hl:violin:unten:2': 'treble clef: second ledger line below (A3, G3)',
  'hl:violin:oben:1': 'treble clef: first ledger line above (A5, B5)',
  'hl:violin:oben:2': 'treble clef: second ledger line above (C6, D6)',
  'hl:bass:oben:1': 'bass clef: first ledger line above (C4, D4)',
  'hl:bass:oben:2': 'bass clef: second ledger line above (E4, F4)',
  'hl:bass:unten:1': 'bass clef: first ledger line below (E2, D2)',
  'hl:bass:unten:2': 'bass clef: second ledger line below (C2, B1)',
  haltebogen: 'tie',
  bindebogen: 'slur',
  staccato: 'staccato dot',
  akzent: 'accent',
  tenuto: 'tenuto line',
  fermate: 'fermata',
  zusammenklang: 'several notes stacked (interval, chord)',
  akkordsymbole: 'chord symbols above the staff',
  'dynamik:pp': 'pianissimo (pp)',
  'dynamik:p': 'piano (p)',
  'dynamik:mp': 'mezzo-piano (mp)',
  'dynamik:mf': 'mezzo-forte (mf)',
  'dynamik:f': 'forte (f)',
  'dynamik:ff': 'fortissimo (ff)',
  gabeln: 'crescendo and decrescendo hairpins',
  pedal: 'pedal marking',
  wiederholung: 'repeat signs',
  klammern: 'first and second endings',
  auftakt: 'upbeat (pickup)',
};

/** Readable name of a notation element; unknown ids come back unchanged. */
export function elementLabel(id: NotationElement, lang: Lang = 'de'): string {
  return (lang === 'en' ? ELEMENT_LABEL_EN[id] : undefined) ?? ELEMENT_LABEL[id] ?? id;
}

const NOTE_VALUE: [number, string][] = [
  [4, 'ganze'], [3, 'punktierte-halbe'], [2, 'halbe'], [1.5, 'punktierte-viertel'], [1, 'viertel'],
  [0.75, 'punktierte-achtel'], [0.5, 'achtel'], [0.25, 'sechzehntel'],
];

function valueName(beats: number): string {
  const hit = NOTE_VALUE.find(([b]) => Math.abs(b - beats) < EPS);
  return hit ? hit[1] : `dauer-${beats}`;
}

/** Diatonic staff step of a spelled note: c¹ = 28 (octave 4 × 7 + letter). */
const step = (letter: number, octave: number) => octave * 7 + letter;
const TREBLE_BOTTOM = step(2, 4); // e¹ on the bottom line
const TREBLE_TOP = step(3, 5); // f² on the top line
const BASS_BOTTOM = step(4, 2); // G on the bottom line
const BASS_TOP = step(5, 3); // a on the top line

function ledger(clef: 'treble' | 'bass', st: number): NotationElement | null {
  const [bottom, top, name] = clef === 'treble' ? [TREBLE_BOTTOM, TREBLE_TOP, 'violin'] : [BASS_BOTTOM, BASS_TOP, 'bass'];
  // one step outside the staff hangs on the outer line without a ledger line
  if (st < bottom - 1) return `hl:${name}:unten:${Math.ceil((bottom - 1 - st) / 2)}`;
  if (st > top + 1) return `hl:${name}:oben:${Math.ceil((st - top - 1) / 2)}`;
  return null;
}

/** Fifths order of the letters that a key signature alters (f c g d a e h for sharps, reversed for flats). */
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6];
function keyAcc(keySig: number, letter: number): -1 | 0 | 1 {
  if (keySig > 0) return SHARP_ORDER.slice(0, keySig).includes(letter) ? 1 : 0;
  if (keySig < 0) return [...SHARP_ORDER].reverse().slice(0, -keySig).includes(letter) ? -1 : 0;
  return 0;
}

export interface ElementOptions {
  /** figures without a time signature (`ohne-takt`) */
  hideTime?: boolean;
}

/** All notation elements a score shows. */
export function notationElements(score: Score, opts: ElementOptions = {}): Set<NotationElement> {
  const out = new Set<NotationElement>();
  const hands = new Set(score.notes.map((n) => n.hand));
  for (const h of hands) out.add(score.clefs[h] === 'treble' ? 'system:violin' : 'system:bass');
  if (hands.size > 1) out.add('klaviersystem');
  if (!opts.hideTime) out.add(`takt:${score.timeSig[0]}/${score.timeSig[1]}`);
  if (score.keySig !== 0) out.add(`vorzeichnung:${score.keySig}`);
  if (score.pickup) out.add('auftakt');
  if (score.chords?.length) out.add('akkordsymbole');
  for (const d of score.dynamics ?? []) out.add(`dynamik:${d.mark}`);
  if (score.hairpins?.length) out.add('gabeln');
  if (score.pedals?.length) out.add('pedal');
  if (score.slurs?.length) out.add('bindebogen');
  if (score.repeats) {
    out.add('wiederholung');
    if (score.repeats.voltas.length) out.add('klammern');
  }

  // note and rest values, ties and chords exactly as they are engraved (notes split at bar lines, gaps filled with rests)
  for (const m of layoutScore(score)) {
    for (const ticks of Object.values(m.hands)) {
      for (const t of ticks ?? []) {
        if (t.rest) out.add(t.fullRest ? 'pause:ganze' : `pause:${valueName(t.dur)}`);
        else {
          out.add(`note:${valueName(t.dur)}`);
          if (t.tieNext) out.add('haltebogen');
          if (t.pitches.length > 1) out.add('zusammenklang');
        }
      }
    }
  }
  for (const n of score.notes) {
    if (n.art === 'staccato') out.add('staccato');
    if (n.art === 'accent') out.add('akzent');
    if (n.art === 'tenuto') out.add('tenuto');
    if (n.fermata) out.add('fermate');
    const s = spell(n.pitch, score.keySig, n.acc);
    const l = ledger(score.clefs[n.hand], step(s.letter, s.octave));
    if (l) out.add(l);
  }

  // accidentals as they are engraved: per hand and measure, an accidental holds for its line until the bar line
  const sorted = score.notes.map((n, i) => ({ n, i })).sort((a, b) => a.n.start - b.n.start || a.i - b.i);
  const state = new Map<string, -1 | 0 | 1>();
  let lastMeasure = -1;
  for (const { n } of sorted) {
    const m = measureOf(score, n.start);
    if (m !== lastMeasure) {
      state.clear();
      lastMeasure = m;
    }
    const s = spell(n.pitch, score.keySig, n.acc);
    const key = `${n.hand}:${s.letter}:${s.octave}`;
    const current = state.get(key) ?? keyAcc(score.keySig, s.letter);
    if (s.acc !== current) {
      out.add(s.acc === 1 ? 'kreuz' : s.acc === -1 ? 'be' : 'aufloesung');
      state.set(key, s.acc);
    }
  }

  // both hands at the same time
  if (hands.size > 1) {
    const r = score.notes.filter((n) => n.hand === 'R');
    const l = score.notes.filter((n) => n.hand === 'L');
    if (r.some((a) => l.some((b) => a.start < b.start + b.dur - EPS && b.start < a.start + a.dur - EPS))) out.add('haende-zusammen');
  }

  return out;
}
