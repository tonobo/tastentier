// Sight-reading ("Blattspiel"): generated four-bar lines in the range the learner already knows.
// Steps and thirds only, rhythms one stage below the rhythm trainer, new material every time.
// The generator is deterministic for a given parameter set, so the server can rebuild and score
// exactly what the browser showed.

import type { StageGate } from './curriculum/types.js';
import type { Lang } from './i18n/core.js';
import { mulberry32, fillCells, rhythmCells, RHYTHM_LEVELS, type RhythmCell } from './rhythm.js';
import type { Hand, Score, ScoreNote } from './score.js';

export const SIGHTREAD_STAGES: StageGate[] = [
  { id: 'rechts-schritte', requires: 'u2-schritte', title: 'Rechte Hand in der C-Lage, Schritte' },
  { id: 'terzen', requires: 'u2-terzen', title: 'mit Terzen' },
  { id: 'links', requires: 'u3-c-lage-links', title: 'Linke Hand in der C-Lage' },
  { id: 'beide', requires: 'u4-zusammen', title: 'Auf beide Hände verteilt' },
  { id: 'g-lage', requires: 'u5-g-lage', title: 'G-Lage' },
];

const SIGHTREAD_STAGE_TITLES_EN: Record<string, string> = {
  'rechts-schritte': 'Right hand in C position, steps', terzen: 'with thirds', links: 'Left hand in C position', beide: 'Split between both hands', 'g-lage': 'G position',
};

// attached so that `localized(stage, lang)` works for every trainer stage
for (const s of SIGHTREAD_STAGES) if (SIGHTREAD_STAGE_TITLES_EN[s.id]) s.en = { title: SIGHTREAD_STAGE_TITLES_EN[s.id]! };

/** Title of a sight-reading stage in `lang` (German: the entries of SIGHTREAD_STAGES). */
export function sightreadStageTitle(id: string, lang: Lang = 'de'): string {
  const de = SIGHTREAD_STAGES.find((s) => s.id === id)?.title ?? id;
  return lang === 'de' ? de : SIGHTREAD_STAGE_TITLES_EN[id] ?? de;
}

export type SightreadHands = 'R' | 'L' | 'both';

export interface SightreadParams {
  seed: number;
  /** which hand plays; 'both' distributes the line over both hands (never at the same time) */
  hands: SightreadHands;
  /** inclusive MIDI range per hand; only the notes of the key inside it are used */
  range: { R: [number, number]; L: [number, number] };
  /** rhythm difficulty: index into RHYTHM_LEVELS whose cells (and all earlier ones) may appear */
  difficulty: number;
  /** largest melodic move in scale steps: 1 = steps only, 2 = steps and thirds */
  maxLeap?: 1 | 2;
  /** pitches to feature more often (adaptive layer) */
  focusNotes?: number[];
  /** rhythm cells (durations in quarter notes, negative = rest, whole beats in total) to feature more often */
  focusRhythms?: RhythmCell[];
  measures?: number;
  timeSig?: [number, number];
  keySig?: number;
  tempo?: number;
}

export const SIGHTREAD_DEFAULT_TEMPO = 60;
const C_POSITION = { R: [60, 67] as [number, number], L: [48, 55] as [number, number] };
const G_POSITION = { R: [67, 74] as [number, number], L: [55, 62] as [number, number] };

const has = (done: ReadonlySet<string> | readonly string[], id: string) => (done instanceof Set ? done.has(id) : (done as readonly string[]).includes(id));

/**
 * Parameters that fit what the learner has covered: range and hands from the completed lessons,
 * rhythm one level below the rhythm trainer. Returns null before the first reading lessons.
 */
export function sightreadParamsFor(completedLessons: ReadonlySet<string> | readonly string[], rhythmLevel: number, seed: number): SightreadParams | null {
  const open = (id: string) => {
    const st = SIGHTREAD_STAGES.find((s) => s.id === id)!;
    return st.requires !== null && has(completedLessons, st.requires);
  };
  if (!open('rechts-schritte')) return null;
  const rng = mulberry32(seed ^ 0x51ed);
  const position = open('g-lage') && rng() < 0.4 ? G_POSITION : C_POSITION;
  const hands: SightreadHands = open('beide') ? (rng() < 0.6 ? 'both' : rng() < 0.5 ? 'R' : 'L') : open('links') ? (rng() < 0.5 ? 'R' : 'L') : 'R';
  // 3/4 patterns and anything above stay out: sight-reading is in 4/4 and deliberately easy
  const difficulty = Math.min(3, Math.max(0, rhythmLevel - 1));
  return { seed, hands, range: { R: position.R, L: position.L }, difficulty, maxLeap: open('terzen') ? 2 : 1 };
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];

/** Pitches of the major key with `keySig` accidentals inside [lo, hi]. */
function scaleIn(keySig: number, [lo, hi]: [number, number]): number[] {
  const tonic = (((keySig * 7) % 12) + 12) % 12;
  const out: number[] = [];
  for (let p = Math.min(lo, hi); p <= Math.max(lo, hi); p++) if (MAJOR.includes((((p - tonic) % 12) + 12) % 12)) out.push(p);
  return out.length ? out : [lo];
}

function pickWeighted<T>(rng: () => number, xs: T[], ws: number[]): T {
  let r = rng() * ws.reduce((s, x) => s + x, 0);
  for (let i = 0; i < xs.length; i++) {
    r -= ws[i];
    if (r <= 0) return xs[i];
  }
  return xs[xs.length - 1];
}

export function generateSightread(params: SightreadParams, lang: Lang = 'de'): Score {
  const rng = mulberry32(params.seed);
  const timeSig = params.timeSig ?? [4, 4];
  const beats = (timeSig[0] * 4) / timeSig[1];
  const measures = Math.max(1, Math.min(16, params.measures ?? 4));
  const keySig = params.keySig ?? 0;
  const maxLeap = params.maxLeap ?? 2;
  const level = Math.min(RHYTHM_LEVELS.length - 1, Math.max(0, Math.round(params.difficulty)));
  const focusRhythms = (params.focusRhythms ?? []).filter((c) => {
    const len = c.reduce((s, d) => s + Math.abs(d), 0);
    return c.length > 0 && len <= beats && Number.isInteger(len);
  });
  const pool = [...rhythmCells(level, beats), ...focusRhythms];
  const focus = new Set(params.focusNotes ?? []);
  const scales: Record<Hand, number[]> = { R: scaleIn(keySig, params.range.R), L: scaleIn(keySig, params.range.L) };
  // which hand plays which measure: one hand throughout, or two-bar phrases alternating
  const first: Hand = params.hands === 'both' ? (rng() < 0.5 ? 'R' : 'L') : params.hands;
  const handOf = (m: number): Hand => (params.hands === 'both' ? (Math.floor((m * 2) / measures) % 2 === 0 ? first : first === 'R' ? 'L' : 'R') : first);
  const ending = Math.min(beats, 2);

  const notes: ScoreNote[] = [];
  let pos = 0;
  let hand: Hand | null = null;
  let idx = 0;
  for (let m = 0; m < measures; m++) {
    const h = handOf(m);
    const scale = scales[h];
    if (h !== hand) {
      // every phrase starts on the lowest note of the position (the guide note under the thumb or little finger)
      idx = 0;
      hand = h;
    }
    const last = m === measures - 1;
    const durs = fillCells(rng, { pool, fresh: focusRhythms, freshShare: 0.4, beats: last ? beats - ending : beats, allowLeadingRest: false });
    if (last) durs.push(ending);
    durs.forEach((d, k) => {
      if (d > 0) {
        const firstOfPhrase = !notes.length || notes[notes.length - 1].hand !== h;
        if (last && k === durs.length - 1) {
          // close on the lowest note of the position, approached by step or third where possible
          idx = 0;
        } else if (!firstOfPhrase) {
          const moves = [0, -1, 1, ...(maxLeap >= 2 ? [-2, 2] : [])].filter((s) => idx + s >= 0 && idx + s < scale.length);
          const ws = moves.map((s) => (s === 0 ? 0.6 : Math.abs(s) === 1 ? 3 : 1.2) * (focus.has(scale[idx + s]) ? 3 : 1));
          idx += pickWeighted(rng, moves, ws);
        }
        notes.push({ pitch: scale[idx], start: pos, dur: d, hand: h });
      }
      pos += Math.abs(d);
    });
  }
  // the closing note must be reachable: pull the note before it close to the lowest note
  for (let i = notes.length - 2; i >= 0 && notes[i].hand === notes[notes.length - 1].hand; i--) {
    const scale = scales[notes[i].hand];
    const next = scale.indexOf(notes[i + 1].pitch);
    const cur = scale.indexOf(notes[i].pitch);
    if (Math.abs(cur - next) <= maxLeap) break;
    notes[i].pitch = scale[next + Math.sign(cur - next) * maxLeap];
  }
  return {
    id: `blattspiel-${params.seed}`, title: lang === 'de' ? 'Blattspiel' : 'Sight-reading', timeSig, keySig, tempo: params.tempo ?? SIGHTREAD_DEFAULT_TEMPO,
    clefs: { R: 'treble', L: 'bass' }, notes, license: lang === 'de' ? 'generiert' : 'generated',
  };
}
