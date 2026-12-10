// Small helpers for writing the lesson data (units-*.ts).

import type { Lesson, LessonL10n, Strand, Unit } from './types.js';

export type L = Omit<Lesson, 'unitId'>;

export function lesson(id: string, strand: Strand, title: string, goals: string[], text: string, scores: string[], extra: Partial<L> = {}): L {
  return { id, strand, title, goals, text: text.trim(), scores, ...extra };
}

export function unit(n: number, title: string, period: string, summary: string, lessons: L[]): Unit {
  const id = `u${n}`;
  return { id, n, title, period, summary, lessons: lessons.map((l) => ({ ...l, unitId: id })) };
}

/** A ```noten figure (see docs/ARCHITECTURE.md, "Figures in lesson texts"). `options`: namen, namen=oktave, zaehlen, ohne-finger, ohne-takt. */
export function noten(options: string, body: string): string {
  return `\`\`\`noten ${options}`.trimEnd() + `\n${body.trim()}\n\`\`\``;
}

/** A ```tastatur figure: lines `von:`, `bis:`, `tasten:`, `tasten2:`, `namen:`, `text:`. */
export function tastatur(body: string): string {
  return `\`\`\`tastatur\n${body.trim()}\n\`\`\``;
}

// ------------------------------------------------------------------ English lesson texts (units-*.en.ts)
//
// An English lesson text does not repeat the figure blocks. It calls `fig(...)` at each place where a figure
// stands; the call returns the next ```noten / ```tastatur block of the German text with the caption (and other
// visible words) replaced. Notes, fingering, ranges and options are therefore shared between the languages by
// construction, and a figure that is added to the German text without an English caption fails at load time.

export interface FigureWords {
  /** `T:` line of a noten block (words under the notes), e.g. `Second:1 | Third:1 |` */
  words?: string;
  /** `tasten:` line of a tastatur block, needed when the German labels are words or note names */
  keys?: string;
  /** `tasten2:` line of a tastatur block */
  keys2?: string;
}

/** Returns the next figure of the German text with the given English caption. */
export type Fig = (caption?: string, words?: FigureWords) => string;

export interface LessonEnDef {
  title: string;
  goals: string[];
  text: (fig: Fig) => string;
  checklist?: string[];
}

export function en(title: string, goals: string[], text: (fig: Fig) => string, checklist?: string[]): LessonEnDef {
  return { title, goals, text, ...(checklist ? { checklist } : {}) };
}

const BLOCK_RE = /^```(noten|tastatur)[^\n]*\n[\s\S]*?\n```$/gm;
const WORD_LABEL = /=\S*[^\s\d]/;

function translateBlock(block: string, where: string, caption?: string, words: FigureWords = {}): string {
  const lines = block.split('\n');
  const keyboard = lines[0].startsWith('```tastatur');
  const used = new Set<string>();
  const replace = (value: string | undefined, name: string, line: string, key: string): string => {
    if (value === undefined) throw new Error(`${where}: the German figure has a "${key}" line, the English text gives no ${name}`);
    used.add(name);
    return `${key}: ${value}`;
  };
  const out = lines.map((line, i) => {
    if (i === 0 || i === lines.length - 1) return line;
    const m = /^\s*([A-Za-z0-9]+)\s*[:=]/.exec(line);
    const key = m?.[1] ?? '';
    const k = key.toLowerCase();
    if (k === 'titel' || k === 'title' || (keyboard && k === 'text')) return replace(caption, 'caption', line, key);
    if (!keyboard && key === 'T') return replace(words.words, 'words', line, key);
    if (keyboard && k === 'tasten' && (words.keys !== undefined || WORD_LABEL.test(line))) return replace(words.keys, 'keys', line, key);
    if (keyboard && k === 'tasten2' && (words.keys2 !== undefined || WORD_LABEL.test(line))) return replace(words.keys2, 'keys2', line, key);
    // hand diagrams carry finger numbers only, which are the same in every language
    if (keyboard && (k === 'rechts' || k === 'links') && WORD_LABEL.test(line)) throw new Error(`${where}: "${key}" labels must be finger numbers`);
    return line;
  });
  const given = { caption, ...words } as Record<string, string | undefined>;
  for (const name of Object.keys(given)) {
    if (given[name] !== undefined && !used.has(name)) throw new Error(`${where}: English ${name} given, but the German figure has no such line`);
  }
  return out.join('\n');
}

/** Build the English text of a lesson from its definition and the figures of the German text. */
export function resolveLessonEn(lesson: Pick<Lesson, 'id' | 'text'>, def: LessonEnDef): LessonL10n {
  const blocks = lesson.text.match(BLOCK_RE) ?? [];
  let next = 0;
  const fig: Fig = (caption, words) => {
    const block = blocks[next++];
    if (!block) throw new Error(`${lesson.id}: the English text has more figures than the German one`);
    return translateBlock(block, `${lesson.id}, figure ${next}`, caption, words);
  };
  const text = def.text(fig).trim();
  if (next !== blocks.length) throw new Error(`${lesson.id}: the English text uses ${next} of ${blocks.length} figures`);
  return { title: def.title, goals: def.goals, text, ...(def.checklist ? { checklist: def.checklist } : {}) };
}
