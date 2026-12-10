// Figures inside lesson texts. Lesson markdown may contain two fenced block directives:
//
//   ```noten namen zaehlen
//   titel: Viertel, Halbe, Ganze
//   R: c'4 c' c' c' | c'2 c' | c'1 |
//   ```
//
//   ```tastatur
//   von: c
//   bis: c''
//   tasten: c'=1 e'=3 g'=5
//   tasten2: cis' dis'
//   links: c=5 d=4
//   namen: markiert
//   text: Die C-Lage
//   ```
//
// Syntax reference: docs/SPEC.md, „Abbildungen in Lektionstexten“. Parsing never throws: a broken
// block becomes a segment with `error`, which the UI shows as a box instead of crashing the page.

import { defineMessages, translator, type Lang } from './i18n/core.js';
import { parsePitchName, parseScoreText, ScoreParseError, UNTITLED } from './parser.js';
import type { Score } from './score.js';

// Messages for authors of lesson texts (shown in a box where the figure would be). Errors inside the score text
// of a noten block come from ./parser.ts.
const msg = defineMessages({
  de: {
    badFlag: 'Option „{name}“: „{value}“ verstehe ich nicht (ja/nein).',
    unknownOption: 'Unbekannte Option „{opt}“ (erlaubt: namen, namen=oktave, zaehlen, ohne-finger, ohne-takt).',
    notAPitch: '{what}: „{tok}“ ist kein Ton (Beispiele: c, c\', fis\', b).',
    badLine: 'Zeile „{line}“: erwartet wird „schlüssel: wert“ (von, bis, tasten, tasten2, rechts, links, namen, text).',
    badNames: 'namen: „{value}“ verstehe ich nicht (keine, markiert, oktave, alle).',
    unknownKey: 'Unbekannte Angabe „{key}“ (erlaubt: von, bis, tasten, tasten2, rechts, links, namen, text).',
    toBelowFrom: '„bis“ muss höher liegen als „von“.',
    rangeTooLarge: 'Der Bereich ist größer als die Klaviatur.',
    keyOutside: 'Eine markierte Taste liegt außerhalb von „von“–„bis“.',
    unclosed: 'Der Block „{kind}“ wird nicht mit {fence} geschlossen.',
    keyboardInfo: 'Bei „tastatur“ stehen alle Angaben im Block (von, bis, tasten …), nicht in der ersten Zeile.',
    unexpected: 'Unerwarteter Fehler: {message}',
  },
  en: {
    badFlag: 'Option “{name}”: I do not understand “{value}” (ja/nein).',
    unknownOption: 'Unknown option “{opt}” (allowed: namen, namen=oktave, zaehlen, ohne-finger, ohne-takt).',
    notAPitch: '{what}: “{tok}” is not a note (examples: c, c\', fis\', b).',
    badLine: 'Line “{line}”: expected “key: value” (von, bis, tasten, tasten2, rechts, links, namen, text).',
    badNames: 'namen: I do not understand “{value}” (keine, markiert, oktave, alle).',
    unknownKey: 'Unknown entry “{key}” (allowed: von, bis, tasten, tasten2, rechts, links, namen, text).',
    toBelowFrom: '“bis” must be higher than “von”.',
    rangeTooLarge: 'The range is larger than the keyboard.',
    keyOutside: 'A marked key lies outside “von”–“bis”.',
    unclosed: 'The block “{kind}” is not closed with {fence}.',
    keyboardInfo: 'For “tastatur” all entries go inside the block (von, bis, tasten …), not on the first line.',
    unexpected: 'Unexpected error: {message}',
  },
});

export interface NotenFigure {
  score: Score;
  /** note names under the notes */
  names: boolean;
  nameStyle: 'class' | 'octave';
  counts: boolean;
  fingering: boolean;
  hideTime: boolean;
  caption?: string;
}

export interface KeyMark {
  pitch: number;
  acc?: -1 | 1;
  /** explicit label (finger number, name …) */
  label?: string;
  /** 1 = main colour, 2 = second colour */
  group: 1 | 2;
  /** set by the `rechts:` / `links:` lines: the key belongs to this hand (right = main colour, left = second colour) */
  hand?: 'R' | 'L';
}

export interface KeyboardFigure {
  /** first and last key shown (always white keys) */
  from: number;
  to: number;
  keys: KeyMark[];
  /** which keys get their note name: none, the marked ones (pitch class or with octave) or all white keys */
  names: 'keine' | 'markiert' | 'oktave' | 'alle';
  caption?: string;
}

export type LessonSegment =
  | { kind: 'markdown'; text: string }
  | { kind: 'noten'; source: string; figure?: NotenFigure; error?: string }
  | { kind: 'tastatur'; source: string; figure?: KeyboardFigure; error?: string };

export class LessonBlockError extends Error {}

const TRUE = new Set(['', 'ja', 'an', 'true', '1']);
const FALSE = new Set(['nein', 'aus', 'false', '0']);
function flag(value: string, name: string, lang: Lang): boolean {
  const v = value.toLowerCase();
  if (TRUE.has(v)) return true;
  if (FALSE.has(v)) return false;
  throw new LessonBlockError(translator(msg, lang)('badFlag', { name, value }));
}

/**
 * Parse a ```noten block. `info` is the rest of the fence line (options), `body` the score text.
 * `lang` is the language of error messages (here and in the functions below).
 */
export function parseNotenBlock(info: string, body: string, lang: Lang = 'de'): NotenFigure {
  const t = translator(msg, lang);
  const fig: Omit<NotenFigure, 'score'> = { names: false, nameStyle: 'class', counts: false, fingering: true, hideTime: false };
  for (const opt of info.trim().split(/\s+/).filter(Boolean)) {
    const [rawKey, value = ''] = opt.split('=');
    const key = rawKey.toLowerCase();
    switch (key) {
      case 'namen':
        if (value.toLowerCase() === 'oktave') {
          fig.names = true;
          fig.nameStyle = 'octave';
        } else fig.names = flag(value, key, lang);
        break;
      case 'zaehlen': case 'zählen': fig.counts = flag(value, key, lang); break;
      case 'finger': fig.fingering = flag(value, key, lang); break;
      case 'ohne-finger': fig.fingering = false; break;
      case 'ohne-takt': fig.hideTime = true; break;
      default:
        throw new LessonBlockError(t('unknownOption', { opt }));
    }
  }
  const score = parseScoreText(body, { id: 'abbildung', title: '' });
  const out: NotenFigure = { ...fig, score };
  if (/^\s*(titel|title)\s*[:=]/im.test(body) && score.title !== UNTITLED) out.caption = score.title;
  return out;
}

const WHITE = (p: number) => ![1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);

/** Parse a ```tastatur block (lines of `schlüssel: wert`). */
export function parseTastaturBlock(body: string, lang: Lang = 'de'): KeyboardFigure {
  const t = translator(msg, lang);
  let from: number | undefined;
  let to: number | undefined;
  let names: KeyboardFigure['names'] = 'keine';
  let caption: string | undefined;
  const keys: KeyMark[] = [];
  const pitch = (tok: string, what: string) => {
    const p = parsePitchName(tok);
    if (!p) throw new LessonBlockError(t('notAPitch', { what, tok }));
    return p;
  };
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^([a-zäöü0-9]+)\s*[:=]\s*(.*)$/i.exec(line);
    if (!m) throw new LessonBlockError(t('badLine', { line }));
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    switch (key) {
      case 'von': from = pitch(val, 'von').pitch; break;
      case 'bis': to = pitch(val, 'bis').pitch; break;
      case 'tasten': case 'tasten2': case 'rechts': case 'links':
        for (const tok of val.split(/\s+/).filter(Boolean)) {
          const eq = tok.indexOf('=');
          const p = pitch(eq < 0 ? tok : tok.slice(0, eq), key);
          const mark: KeyMark = { ...p, group: key === 'tasten' || key === 'rechts' ? 1 : 2 };
          if (key === 'rechts') mark.hand = 'R';
          if (key === 'links') mark.hand = 'L';
          if (eq >= 0 && tok.slice(eq + 1)) mark.label = tok.slice(eq + 1).replace(/_/g, ' ');
          keys.push(mark);
        }
        break;
      case 'namen': {
        const v = val.toLowerCase();
        if (v === 'keine' || v === 'markiert' || v === 'oktave' || v === 'alle') names = v;
        else if (TRUE.has(v)) names = 'markiert';
        else if (FALSE.has(v)) names = 'keine';
        else throw new LessonBlockError(t('badNames', { value: val }));
        break;
      }
      case 'text': case 'titel': caption = val; break;
      default:
        throw new LessonBlockError(t('unknownKey', { key }));
    }
  }
  const marked = keys.map((k) => k.pitch);
  // default range: whole octaves around the marked keys, at least from c¹ to c²
  let lo = from ?? Math.floor(Math.min(60, ...marked) / 12) * 12;
  let hi = to ?? Math.ceil((Math.max(71, ...marked) + 1) / 12) * 12;
  if (hi <= lo) throw new LessonBlockError(t('toBelowFrom'));
  // the picture starts and ends on white keys
  while (!WHITE(lo)) lo--;
  while (!WHITE(hi)) hi++;
  if (hi - lo > 88) throw new LessonBlockError(t('rangeTooLarge'));
  for (const k of keys) if (k.pitch < lo || k.pitch > hi) throw new LessonBlockError(t('keyOutside'));
  const fig: KeyboardFigure = { from: lo, to: hi, keys, names };
  if (caption) fig.caption = caption;
  return fig;
}

const FENCE_OPEN = /^\s{0,3}(`{3,}|~{3,})\s*(noten|tastatur)\b(.*)$/i;

/** Split a lesson text into markdown and figure segments. Never throws. */
export function splitLessonText(text: string, lang: Lang = 'de'): LessonSegment[] {
  const t = translator(msg, lang);
  const segments: LessonSegment[] = [];
  const lines = text.split(/\r?\n/);
  let md: string[] = [];
  const flush = () => {
    if (md.join('\n').trim()) segments.push({ kind: 'markdown', text: md.join('\n') });
    md = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const open = FENCE_OPEN.exec(lines[i]);
    if (!open) {
      md.push(lines[i]);
      continue;
    }
    const fence = open[1];
    const kind = open[2].toLowerCase() as 'noten' | 'tastatur';
    const body: string[] = [];
    let j = i + 1;
    let closed = false;
    for (; j < lines.length; j++) {
      if (lines[j].trim().startsWith(fence[0].repeat(fence.length)) && lines[j].trim().replace(new RegExp(`^\\${fence[0]}+`), '') === '') {
        closed = true;
        break;
      }
      body.push(lines[j]);
    }
    flush();
    const source = body.join('\n');
    if (!closed) {
      segments.push({ kind, source, error: t('unclosed', { kind, fence }) });
      break;
    }
    try {
      if (kind === 'noten') segments.push({ kind, source, figure: parseNotenBlock(open[3], source, lang) });
      else {
        if (open[3].trim()) throw new LessonBlockError(t('keyboardInfo'));
        segments.push({ kind, source, figure: parseTastaturBlock(source, lang) });
      }
    } catch (e) {
      const known = e instanceof ScoreParseError ? e.localized(lang) : e instanceof LessonBlockError ? e.message : null;
      segments.push({ kind, source, error: known !== null ? known : t('unexpected', { message: e instanceof Error ? e.message : String(e) }) });
    }
    i = j;
  }
  flush();
  return segments;
}

/** Errors of all figure blocks in a lesson text (for tests and content checks). */
export function lessonBlockErrors(text: string, lang: Lang = 'de'): string[] {
  return splitLessonText(text, lang).flatMap((s) => (s.kind !== 'markdown' && s.error ? [`${s.kind}: ${s.error}`] : []));
}
