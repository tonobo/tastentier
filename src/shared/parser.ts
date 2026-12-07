// Compact LilyPond-like text format for exercises and pieces.
//
//   titel: Beispiel
//   takt: 4/4
//   tonart: C
//   tempo: 80
//   R: c'4-1 d'-2 e'-3 f'-4 | g'2-5 g' |
//   L: c2-5 g,2 | <c e g>1 |
//   A: C:1 | G7:2 C:2
//
// Note names are German: c d e f g a h, b = B flat, -is sharp, -es flat (es, as).
// Octaves are absolute: c = C3, c' = C4 (middle C), c'' = C5, c, = C2.
// Durations 1 2 4 8 16 32 with dots; a missing duration repeats the previous one.
// r = rest, <...> = chord, -3 = fingering, ~ = tie to the next note of the same pitch.
//
// Articulation (after duration and fingering): -. staccato, -> accent, -- tenuto, -^ fermata.
// Slurs: ( after the first note, ) after the last one:  c'4( d' e' f')
// Repeats: |: … :|   voltas: [1 … :| [2 … ]   (the notes are expanded into the played order)
// D: dynamics and hairpins   p:1 | cresc:2 f:2 | dim:1
// P: pedal                   ped:1 | _:2 ped:2
// T: text under the notes    Viertel:4 Halbe:2 _:4   (underscore inside a word = space)
// The enharmonic spelling of the source (dis vs. es) is kept in ScoreNote.acc.

import { LocalizedError, ref, type TextRef } from './parser.i18n.js';
import { expandRepeats, RepeatError } from './repeats.js';
import { measureCount, measureOf, totalBeats, type Articulation, type Clef, type Finger, type Hand, type Score, type ScoreNote } from './score.js';

/** Invalid score text. `message` is German; `localized(lang)` gives the text in the learner's language. */
export class ScoreParseError extends LocalizedError {
  constructor(message: string | TextRef) {
    super(message);
    this.name = 'ScoreParseError';
  }
}

/** Title of a score whose text names none (German; the score view shows it in the learner's language). */
export const UNTITLED = 'Ohne Titel';

export interface ScoreDefaults {
  id?: string;
  title?: string;
  composer?: string;
  license?: string;
  timeSig?: [number, number];
  keySig?: number;
  tempo?: number;
  pickup?: number;
  clefs?: Partial<{ R: Clef; L: Clef }>;
}

const NAME_PC: Record<string, number> = {
  c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, h: 11, b: 10,
  cis: 1, dis: 3, eis: 5, fis: 6, gis: 8, ais: 10, his: 12,
  ces: -1, des: 1, es: 3, fes: 4, ges: 6, as: 8,
};

const NOTE_RE = /^(cis|dis|eis|fis|gis|ais|his|ces|des|fes|ges|es|as|[a-h]|r)([',]*)(\d+)?(\.*)((?:-[1-5]|-\.|->|--|-\^|~|\(|\))*)$/;
const CHORD_TAIL_RE = /^(\d+)?(\.*)((?:-\.|->|--|-\^|~|\(|\))*)$/;
const INNER_RE = /^(cis|dis|eis|fis|gis|ais|his|ces|des|fes|ges|es|as|[a-h])([',]*)(-[1-5])?$/;
const DUR_BEATS: Record<string, number> = { '1': 4, '2': 2, '4': 1, '8': 0.5, '16': 0.25, '32': 0.125 };

const KEY_NAMES: Record<string, number> = {
  c: 0, g: 1, d: 2, a: 3, e: 4, h: 5, fis: 6, f: -1, b: -2, es: -3, as: -4, des: -5, ges: -6,
  bb: -2, eb: -3, ab: -4, db: -5,
  'a-moll': 0, 'e-moll': 1, 'h-moll': 2, 'd-moll': -1, 'g-moll': -2, 'c-moll': -3,
  am: 0, em: 1, hm: 2, dm: -1, gm: -2, cm: -3,
};

export function parseKeySig(value: string): number {
  const v = value.trim().toLowerCase().replace(/\s+/g, '').replace(/-?dur$/, '');
  if (/^[+-]?\d$/.test(v)) {
    const n = Number(v);
    if (n >= -7 && n <= 7) return n;
  }
  if (v in KEY_NAMES) return KEY_NAMES[v];
  throw new ScoreParseError(ref('unknownKey', { value }));
}

/** Spelling of a German note name: 1 for -is, -1 for -es/es/as/b. */
function accOf(name: string): -1 | 1 | undefined {
  if (name.length > 1 && name.endsWith('is')) return 1;
  if (name === 'b' || name === 'es' || name === 'as' || (name.length > 2 && name.endsWith('es'))) return -1;
  return undefined;
}

interface Marks {
  art?: Articulation;
  fermata: boolean;
  tie: boolean;
  slurOpen: boolean;
  slurClose: boolean;
}

function marksOf(suffix: string): Marks {
  const m: Marks = { fermata: suffix.includes('-^'), tie: suffix.includes('~'), slurOpen: suffix.includes('('), slurClose: suffix.includes(')') };
  if (suffix.includes('-.')) m.art = 'staccato';
  else if (suffix.includes('->')) m.art = 'accent';
  else if (suffix.includes('--')) m.art = 'tenuto';
  return m;
}

function pitchOf(name: string, marks: string): number {
  let p = 48 + NAME_PC[name];
  for (const ch of marks) p += ch === "'" ? 12 : -12;
  return p;
}

function durOf(num: string, dots: string, where: TextRef): number {
  const base = DUR_BEATS[num];
  if (!base) throw new ScoreParseError(ref('badDuration', { where, num }));
  let d = base;
  let add = base / 2;
  for (let i = 0; i < dots.length; i++) {
    d += add;
    add /= 2;
  }
  return d;
}

type Kind = 'R' | 'L' | 'A' | 'D' | 'P' | 'T';

interface HandState {
  cursor: number;
  lastDur: number;
  lastBar: number;
  /** pitches whose last note carries a tie to the next */
  openTies: Map<number, ScoreNote>;
  /** start beat of a slur that is still open */
  openSlur: number | null;
}

const STRUCT = new Set(['|', '|:', ':|', ':|:', '[1', '[2', ']']);

function tokenize(body: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (/\s/.test(ch)) {
      i++;
    } else if (ch === ':' && body[i + 1] === '|') {
      if (body[i + 2] === ':') {
        tokens.push(':|:');
        i += 3;
      } else {
        tokens.push(':|');
        i += 2;
      }
    } else if (ch === '|') {
      if (body[i + 1] === ':') {
        tokens.push('|:');
        i += 2;
      } else {
        tokens.push('|');
        i++;
      }
    } else if (ch === '[' && (body[i + 1] === '1' || body[i + 1] === '2')) {
      tokens.push(body.slice(i, i + 2));
      i += 2;
      if (body[i] === '.') i++;
    } else if (ch === ']') {
      tokens.push(']');
      i++;
    } else if (ch === '<') {
      const close = body.indexOf('>', i);
      if (close < 0) throw new ScoreParseError(ref('chordUnclosed'));
      let j = close + 1;
      while (j < body.length && !/[\s|]/.test(body[j])) j++;
      tokens.push(body.slice(i, j));
      i = j;
    } else {
      let j = i;
      while (j < body.length && !/[\s|<\]]/.test(body[j]) && !(body[j] === ':' && body[j + 1] === '|')) j++;
      if (j === i) j++;
      tokens.push(body.slice(i, j));
      i = j;
    }
  }
  return tokens;
}

const HEADER_RE = /^\s*(id|titel|title|komponist|composer|takt|time|tonart|key|tempo|auftakt|pickup|lizenz|license|quelle|schluessel|clefs)\s*[:=]\s*(.+?)\s*$/i;

export function parseScoreText(text: string, defaults: ScoreDefaults = {}): Score {
  let timeSig: [number, number] = defaults.timeSig ?? [4, 4];
  let keySig = defaults.keySig ?? 0;
  let tempo = defaults.tempo ?? 80;
  let pickup = defaults.pickup ?? 0;
  let id = defaults.id ?? '';
  let title = defaults.title ?? '';
  let composer = defaults.composer;
  let license = defaults.license;
  const clefOverride: Partial<{ R: Clef; L: Clef }> = { ...defaults.clefs };

  const bodyLines: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = bodyLines.length === 0 ? HEADER_RE.exec(line) : null;
    if (!m) {
      if (line.trim() !== '' || bodyLines.length > 0) bodyLines.push(line);
      continue;
    }
    const key = m[1].toLowerCase();
    const val = m[2];
    switch (key) {
      case 'id': id = val; break;
      case 'titel': case 'title': title = val; break;
      case 'komponist': case 'composer': composer = val; break;
      case 'lizenz': case 'license': case 'quelle': license = val; break;
      case 'takt': case 'time': {
        const t = /^(\d+)\s*\/\s*(\d+)$/.exec(val);
        if (!t || ![2, 4, 8].includes(Number(t[2])) || Number(t[1]) < 1 || Number(t[1]) > 12) {
          throw new ScoreParseError(ref('badTimeSig', { value: val }));
        }
        timeSig = [Number(t[1]), Number(t[2])];
        break;
      }
      case 'tonart': case 'key': keySig = parseKeySig(val); break;
      case 'tempo': {
        const n = Number(val);
        if (!Number.isFinite(n) || n < 20 || n > 300) throw new ScoreParseError(ref('badTempo', { value: val }));
        tempo = n;
        break;
      }
      case 'auftakt': case 'pickup': {
        const n = Number(val.replace(',', '.'));
        if (!Number.isFinite(n) || n < 0) throw new ScoreParseError(ref('badPickup', { value: val }));
        pickup = n;
        break;
      }
      case 'schluessel': case 'clefs': {
        const t = /^(treble|bass|violin)\s*[/,]\s*(treble|bass|violin)$/i.exec(val);
        if (!t) throw new ScoreParseError(ref('badClefs', { value: val }));
        clefOverride.R = t[1].toLowerCase() === 'bass' ? 'bass' : 'treble';
        clefOverride.L = t[2].toLowerCase() === 'bass' ? 'bass' : 'treble';
        break;
      }
    }
  }

  const mLen = (timeSig[0] * 4) / timeSig[1];
  if (pickup >= mLen) throw new ScoreParseError(ref('pickupTooLong'));

  const body = bodyLines.join('\n');
  // a letter directly followed by a duration (A:1, D:2.) is a chord symbol, not a new voice
  const sectionRe = /(^|[\s|\]])([RLADPT]):(?!\d)/g;
  const marks: { kind: Kind; at: number; from: number }[] = [];
  let sm: RegExpExecArray | null;
  while ((sm = sectionRe.exec(body))) {
    marks.push({ kind: sm[2] as Kind, at: sm.index + sm[1].length, from: sectionRe.lastIndex });
  }
  if (marks.length === 0) throw new ScoreParseError(ref('noVoice'));
  if (body.slice(0, marks[0].at).trim() !== '') {
    throw new ScoreParseError(ref('textBeforeVoice', { text: body.slice(0, marks[0].at).trim().slice(0, 30) }));
  }

  const notes: ScoreNote[] = [];
  const chords: { start: number; symbol: string }[] = [];
  const dynamics: { start: number; mark: string }[] = [];
  const hairpins: NonNullable<Score['hairpins']> = [];
  const pedals: NonNullable<Score['pedals']> = [];
  const lyrics: NonNullable<Score['lyrics']> = [];
  const slurs: NonNullable<Score['slurs']> = [];
  // repeat structure, collected as beats of bar lines in the written music
  const repStarts = new Set<number>();
  const repEnds = new Set<number>();
  const voltaStarts = new Map<number, number>();
  const voltaEnds = new Set<number>();
  const fresh = (): HandState => ({ cursor: 0, lastDur: 1, lastBar: 0, openTies: new Map(), openSlur: null });
  const state: Record<Kind, HandState> = { D: fresh(), R: fresh(), L: fresh(), A: fresh(), P: fresh(), T: fresh() };
  const handName = { R: ref('handR'), L: ref('handL'), A: ref('handA'), D: ref('handD'), P: ref('handP'), T: ref('handT') };
  const key = (beat: number) => Math.round(beat * 1000);

  const barNo = (cursor: number): number =>
    pickup > 0 ? (cursor < pickup - 1e-6 ? 1 : 2 + Math.floor((cursor - pickup) / mLen + 1e-6)) : 1 + Math.floor(cursor / mLen + 1e-6);
  const onBoundary = (cursor: number): boolean => {
    if (Math.abs(cursor) < 1e-6 || Math.abs(cursor - pickup) < 1e-6) return true;
    const rel = (cursor - pickup) / mLen;
    return rel > 0 && Math.abs(rel - Math.round(rel)) < 1e-6;
  };
  const barCheck = (kind: Kind) => {
    const st = state[kind];
    if (Math.abs(st.cursor - st.lastBar) < 1e-6) return; // leading or doubled bar line
    const want = pickup > 0 && st.lastBar < pickup - 1e-6 ? pickup : mLen;
    const have = st.cursor - st.lastBar;
    const closing = pickup > 0 && onBoundary(st.lastBar) && Math.abs(have - (mLen - pickup)) < 1e-6; // short final bar completing the pickup
    if (!closing && (!onBoundary(st.cursor) || have > want + 1e-6)) {
      throw new ScoreParseError(ref('barLength', { bar: barNo(st.lastBar), hand: handName[kind], have: { num: have }, want: { num: want } }));
    }
    st.lastBar = st.cursor;
  };

  for (let s = 0; s < marks.length; s++) {
    const { kind, from } = marks[s];
    const end = s + 1 < marks.length ? marks[s + 1].at : body.length;
    const st = state[kind];
    for (const tok of tokenize(body.slice(from, end))) {
      if (STRUCT.has(tok)) {
        if (tok === '[1' || tok === '[2' || tok === ']') {
          if (Math.abs(st.cursor - st.lastBar) > 1e-6) throw new ScoreParseError(ref('voltaPlace', { bar: barNo(st.cursor), hand: handName[kind], tok }));
          if (tok === ']') voltaEnds.add(key(st.cursor));
          else voltaStarts.set(key(st.cursor), Number(tok[1]));
          continue;
        }
        barCheck(kind);
        if (tok === ':|' || tok === ':|:') {
          if (st.cursor < 1e-6) throw new ScoreParseError(ref('repeatAtStart'));
          repEnds.add(key(st.cursor));
        }
        if (tok === '|:' || tok === ':|:') repStarts.add(key(st.cursor));
        continue;
      }
      const where = ref('where', { bar: barNo(st.cursor), hand: handName[kind], tok });
      if (kind === 'D') {
        const dm = /^(pp|p|mp|mf|f|ff|_|r|cresc|decresc|dim):(\d+)(\.*)$/.exec(tok);
        if (!dm) throw new ScoreParseError(ref('dynamicsSyntax', { where }));
        const d = durOf(dm[2], dm[3], where);
        if (dm[1] === 'cresc' || dm[1] === 'decresc' || dm[1] === 'dim') hairpins.push({ start: st.cursor, end: st.cursor + d, type: dm[1] === 'cresc' ? 'cresc' : 'dim' });
        else if (dm[1] !== '_' && dm[1] !== 'r') dynamics.push({ start: st.cursor, mark: dm[1] });
        st.cursor += d;
        continue;
      }
      if (kind === 'P') {
        const pm = /^(ped|_|r):(\d+)(\.*)$/i.exec(tok);
        if (!pm) throw new ScoreParseError(ref('pedalSyntax', { where }));
        const d = durOf(pm[2], pm[3], where);
        if (pm[1].toLowerCase() === 'ped') pedals.push({ start: st.cursor, end: st.cursor + d });
        st.cursor += d;
        continue;
      }
      if (kind === 'T') {
        const tm = /^(.+):(\d+)(\.*)$/.exec(tok);
        if (!tm) throw new ScoreParseError(ref('textSyntax', { where }));
        const text = tm[1].replace(/_/g, ' ').trim();
        if (text) lyrics.push({ start: st.cursor, text });
        st.cursor += durOf(tm[2], tm[3], where);
        continue;
      }
      if (kind === 'A') {
        const cm = /^(.+):(\d+)(\.*)$/.exec(tok);
        if (!cm) throw new ScoreParseError(ref('chordSymbolSyntax', { where }));
        const d = durOf(cm[2], cm[3], where);
        if (cm[1] !== '_' && cm[1] !== 'r') {
          if (!/^[A-H][#b]?[A-Za-z0-9#+°/]*$/.test(cm[1])) throw new ScoreParseError(ref('unknownChordSymbol', { where }));
          chords.push({ start: st.cursor, symbol: cm[1] });
        }
        st.cursor += d;
        continue;
      }
      const hand: Hand = kind;
      if (tok.startsWith('<')) {
        const close = tok.indexOf('>');
        const inner = tok.slice(1, close).trim().split(/\s+/).filter(Boolean);
        const tail = CHORD_TAIL_RE.exec(tok.slice(close + 1));
        if (!tail || inner.length === 0) throw new ScoreParseError(ref('chordUnreadable', { where }));
        const dur = tail[1] ? durOf(tail[1], tail[2], where) : st.lastDur;
        if (!tail[1] && tail[2]) throw new ScoreParseError(ref('dotNeedsDuration', { where }));
        st.lastDur = dur;
        const cmk = marksOf(tail[3] ?? '');
        slurMarks(st, hand, cmk, where);
        const newTies = new Map<number, ScoreNote>();
        for (const part of inner) {
          const im = INNER_RE.exec(part);
          if (!im) throw new ScoreParseError(ref('notAPitch', { where, part }));
          const pitch = pitchOf(im[1], im[2]);
          checkPitch(pitch, where);
          const tied = st.openTies.get(pitch);
          let note: ScoreNote;
          if (tied) {
            tied.dur += dur;
            note = tied;
          } else {
            note = { pitch, start: st.cursor, dur, hand };
            if (im[3]) note.finger = Number(im[3].slice(1)) as Finger;
            const acc = accOf(im[1]);
            if (acc) note.acc = acc;
            if (cmk.art) note.art = cmk.art;
            if (cmk.fermata) note.fermata = true;
            notes.push(note);
          }
          if (cmk.tie) newTies.set(pitch, note);
        }
        st.openTies = newTies;
        st.cursor += dur;
        continue;
      }
      const m = NOTE_RE.exec(tok);
      if (!m) throw new ScoreParseError(ref('unreadable', { where }));
      const dur = m[3] ? durOf(m[3], m[4], where) : st.lastDur;
      if (!m[3] && m[4]) throw new ScoreParseError(ref('dotNeedsDuration', { where }));
      st.lastDur = dur;
      if (m[1] === 'r') {
        if (m[5]) throw new ScoreParseError(ref('restMarks', { where }));
        st.openTies = new Map();
        st.cursor += dur;
        continue;
      }
      const pitch = pitchOf(m[1], m[2]);
      checkPitch(pitch, where);
      const suffix = m[5] ?? '';
      const fm = /-([1-5])/.exec(suffix);
      const mk = marksOf(suffix);
      const tie = mk.tie;
      slurMarks(st, hand, mk, where);
      const tied = st.openTies.get(pitch);
      let note: ScoreNote;
      if (tied) {
        tied.dur += dur;
        note = tied;
      } else {
        note = { pitch, start: st.cursor, dur, hand };
        if (fm) note.finger = Number(fm[1]) as Finger;
        const acc = accOf(m[1]);
        if (acc) note.acc = acc;
        if (mk.art) note.art = mk.art;
        if (mk.fermata) note.fermata = true;
        notes.push(note);
      }
      st.openTies = tie ? new Map([[pitch, note]]) : new Map();
      st.cursor += dur;
    }
  }

  function slurMarks(st: HandState, hand: Hand, mk: Marks, where: TextRef) {
    if (mk.slurClose) {
      if (st.openSlur === null) throw new ScoreParseError(ref('slurNotOpen', { where }));
      if (st.cursor - st.openSlur > 1e-6) slurs.push({ hand, start: st.openSlur, end: st.cursor });
      st.openSlur = null;
    }
    if (mk.slurOpen) {
      if (st.openSlur !== null) throw new ScoreParseError(ref('slurStillOpen', { where }));
      st.openSlur = st.cursor;
    }
  }

  // final (implicit) bar check: the piece must end on a bar line for each used hand
  for (const kind of ['R', 'L'] as const) {
    const st = state[kind];
    if (st.openSlur !== null) throw new ScoreParseError(ref('slurUnclosed', { hand: handName[kind] }));
    if (st.cursor === 0) continue;
    const pos = st.cursor - pickup;
    const rem = ((pos % mLen) + mLen) % mLen;
    if (rem > 1e-6 && mLen - rem > 1e-6 && !(pickup > 0 && Math.abs(rem - (mLen - pickup)) < 1e-6)) {
      const bars = Math.floor(pos / mLen + 1e-6) + 1 + (pickup > 0 ? 1 : 0);
      throw new ScoreParseError(ref('barIncomplete', { bar: bars, hand: handName[kind], have: { num: rem }, want: { num: mLen } }));
    }
  }
  if (notes.length === 0) throw new ScoreParseError(ref('noNotes'));
  if (notes.length > 4000) throw new ScoreParseError(ref('tooLong'));

  notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);

  const clefFor = (hand: Hand): Clef => {
    if (clefOverride[hand]) return clefOverride[hand]!;
    const hs = notes.filter((n) => n.hand === hand);
    if (hs.length === 0) return hand === 'R' ? 'treble' : 'bass';
    const avg = hs.reduce((s, n) => s + n.pitch, 0) / hs.length;
    if (hand === 'R') return avg < 53 ? 'bass' : 'treble';
    return avg > 64 ? 'treble' : 'bass';
  };

  const score: Score = {
    id: id || slug(title) || 'stueck',
    title: title || UNTITLED,
    timeSig,
    keySig,
    tempo,
    clefs: { R: clefFor('R'), L: clefFor('L') },
    notes,
  };
  if (composer) score.composer = composer;
  if (license) score.license = license;
  if (chords.length) score.chords = chords;
  if (dynamics.length) score.dynamics = dynamics;
  if (pickup > 0) score.pickup = pickup;
  if (hairpins.length) score.hairpins = hairpins;
  if (pedals.length) score.pedals = pedals;
  if (lyrics.length) score.lyrics = lyrics;
  if (slurs.length) score.slurs = slurs;

  if (repStarts.size || repEnds.size || voltaStarts.size) {
    // bar-line beats → written measure indices
    const starts = [...repStarts].map((k) => measureOf(score, k / 1000));
    const total = totalBeats(score);
    const count = measureCount(score);
    const before = (k: number) => (k / 1000 >= total - 1e-6 ? count - 1 : measureOf(score, k / 1000) - 1);
    const ends = [...repEnds].map(before);
    const closers = [...voltaEnds].map(before);
    const voltas = [...voltaStarts].sort((a, b) => a[0] - b[0]).map(([k, n]) => {
      const from = measureOf(score, k / 1000);
      const explicit = closers.filter((c) => c >= from).sort((a, b) => a - b)[0];
      const end = ends.filter((e) => e >= from).sort((a, b) => a - b)[0];
      // the first ending runs up to its repeat sign, other endings one measure unless closed with ]
      const to = n === 1 ? end ?? from : explicit ?? from;
      return { n, from, to };
    });
    try {
      const expanded = expandRepeats(score, { starts, ends, voltas });
      if (expanded.notes.length > 4000) throw new ScoreParseError(ref('tooLong'));
      return expanded;
    } catch (e) {
      if (e instanceof RepeatError) throw new ScoreParseError(e.ref ?? e.message);
      throw e;
    }
  }
  return score;
}

/** A single note name of the text format (c', fis, b,, es'') → MIDI pitch and source spelling. */
export function parsePitchName(token: string): { pitch: number; acc?: -1 | 1 } | null {
  const m = INNER_RE.exec(token.trim());
  if (!m || m[3]) return null;
  const pitch = pitchOf(m[1], m[2]);
  if (pitch < 21 || pitch > 108) return null;
  const acc = accOf(m[1]);
  return acc ? { pitch, acc } : { pitch };
}

function checkPitch(pitch: number, where: TextRef) {
  if (pitch < 21 || pitch > 108) throw new ScoreParseError(ref('outsideKeyboard', { where }));
}

export function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}
