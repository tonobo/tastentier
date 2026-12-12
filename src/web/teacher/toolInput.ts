// What a tool card shows when opened: the tool's input as short, readable lines in the learner's language
// ("Takte: 7–8", "Hand: links", "Tempo: 60 %") instead of the model's English keys ("from bar: 7").

import { defineMessages, type Translate } from '../../shared/i18n/core';

export const toolInputMsg = defineMessages({
  de: {
    bars: 'Takte', bar: 'Takt', hand: 'Hand', tempo: 'Tempo', mode: 'Modus', piece: 'Stück', notes: 'Töne', fingers: 'Finger',
    caption: 'Beschriftung', title: 'Titel', days: 'Tage', day: 'Tag', target: 'Ziel', drill: 'Trainer', focus: 'Schwerpunkt',
    minutes: 'Minuten', reason: 'Grund', topic: 'Thema', content: 'Inhalt', text: 'Text', question: 'Frage', kind: 'Art', pace: 'Tempo neuer Inhalte',
    limit: 'Anzahl', lesson: 'Lektion', unit: 'Kapitel', note: 'Notiz', label: 'Knopf', id: 'Kennung', instruction: 'Anleitung', items: 'Punkte',
    left: 'links', right: 'rechts', both: 'beide Hände', learn: 'Lernmodus', play: 'Spielmodus', yes: 'ja', no: 'nein',
    targetPiece: 'Stück', targetLesson: 'Lektion', targetTrainer: 'Trainer', slower: 'langsamer', faster: 'schneller', normal: 'normal',
    pct: '{n} %',
    query: 'Suche', url: 'Adresse', prompt: 'Gesucht auf der Seite', channel: 'Kanal', start: 'Start', domains: 'Nur auf', blockedDomains: 'Nicht auf',
  },
  en: {
    bars: 'Bars', bar: 'Bar', hand: 'Hand', tempo: 'Tempo', mode: 'Mode', piece: 'Piece', notes: 'Notes', fingers: 'Fingers',
    caption: 'Caption', title: 'Title', days: 'Days', day: 'Day', target: 'Goal', drill: 'Trainer', focus: 'Focus',
    minutes: 'Minutes', reason: 'Reason', topic: 'Topic', content: 'Content', text: 'Text', question: 'Question', kind: 'Kind', pace: 'Pace of new material',
    limit: 'Number', lesson: 'Lesson', unit: 'Unit', note: 'Note', label: 'Button', id: 'Id', instruction: 'Instruction', items: 'Items',
    left: 'left', right: 'right', both: 'both hands', learn: 'learn mode', play: 'play mode', yes: 'yes', no: 'no',
    targetPiece: 'piece', targetLesson: 'lesson', targetTrainer: 'trainer', slower: 'slower', faster: 'faster', normal: 'normal',
    pct: '{n}%',
    query: 'Search', url: 'Address', prompt: 'Looking for', channel: 'Channel', start: 'Start', domains: 'Only on', blockedDomains: 'Not on',
  },
});

type Key = keyof typeof toolInputMsg.de;
type T = Translate<typeof toolInputMsg.de>;

/** input key → label key */
const LABEL: Record<string, Key> = {
  hand: 'hand', hands: 'hand', tempo: 'tempo', tempo_percent: 'tempo', tempo_pct: 'tempo', mode: 'mode',
  score_id: 'piece', piece_id: 'piece', notes: 'notes', focus_notes: 'notes', fingers: 'fingers', caption: 'caption', title: 'title',
  days: 'days', day: 'day', target: 'target', drill: 'drill', focus: 'focus', minutes: 'minutes', reason: 'reason', topic: 'topic',
  content: 'content', body: 'content', text: 'text', question: 'question', kind: 'kind', pace: 'pace', limit: 'limit', lesson_id: 'lesson',
  unit_id: 'unit', note: 'note', label: 'label', id: 'id', ref_id: 'id', instruction: 'instruction', items: 'items',
  // the web tools (WebSearch / WebFetch) and show_video
  query: 'query', url: 'url', prompt: 'prompt', channel: 'channel', start: 'start', allowed_domains: 'domains', blocked_domains: 'blockedDomains',
};

/** values that have a word of their own */
const VALUE: Record<string, Partial<Record<string, Key>>> = {
  hand: { left: 'left', right: 'right', both: 'both', L: 'left', R: 'right' },
  hands: { left: 'left', right: 'right', both: 'both', L: 'left', R: 'right' },
  mode: { learn: 'learn', play: 'play' },
  target: { piece: 'targetPiece', lesson: 'targetLesson', trainer: 'targetTrainer' },
  pace: { slower: 'slower', faster: 'faster', normal: 'normal' },
};

const PERCENT = new Set(['tempo_percent', 'tempo_pct']);
/** pairs shown as one range */
const RANGES: [string, string][] = [['from_bar', 'to_bar'], ['from_measure', 'to_measure']];

/** "Weak groups" for a key the list above does not know. */
const humanize = (k: string) => {
  const s = k.replace(/_/g, ' ').trim();
  return s ? s[0]!.toUpperCase() + s.slice(1) : k;
};

function show(key: string, v: unknown, t: T): string {
  if (typeof v === 'boolean') return t(v ? 'yes' : 'no');
  if (typeof v === 'number' && PERCENT.has(key)) return t('pct', { n: v });
  if (typeof v === 'string' || typeof v === 'number') {
    const word = VALUE[key]?.[String(v)];
    return word ? t(word) : String(v);
  }
  if (Array.isArray(v) && v.every((x) => x === null || ['string', 'number', 'boolean'].includes(typeof x))) return v.map((x) => show(key, x, t)).join(', ');
  return JSON.stringify(v);
}

/** Readable lines for a tool's input, in the learner's language. */
export function toolInputLines(input: unknown, t: T): string[] {
  if (input === null || input === undefined) return [];
  if (typeof input !== 'object' || Array.isArray(input)) return [show('', input, t)];
  const rec = input as Record<string, unknown>;
  const lines: string[] = [];
  const done = new Set<string>();
  for (const [k, v] of Object.entries(rec)) {
    if (done.has(k) || v === null || v === undefined || v === '') continue;
    const range = RANGES.find((r) => r.includes(k));
    if (range) {
      const [a, b] = [rec[range[0]], rec[range[1]]];
      range.forEach((x) => done.add(x));
      if (a !== undefined && b !== undefined && a !== b) lines.push(`${t('bars')}: ${a}–${b}`);
      else lines.push(`${t('bar')}: ${a ?? b}`);
      continue;
    }
    done.add(k);
    lines.push(`${LABEL[k] ? t(LABEL[k]) : humanize(k)}: ${show(k, v, t)}`);
  }
  return lines;
}
