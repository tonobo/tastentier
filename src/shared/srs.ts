// Spaced repetition for the note-reading trainer (SM-2 flavoured, with reaction time as grade).
//
// Only *scheduled* reviews move the schedule: a card that is shown again before it is due (massed
// repetition inside one round) updates its statistics, but neither `reps`, `ease` nor the interval.
// New and lapsed cards first pass a learning step of ten minutes before the first one-day interval.

import type { StageGate } from './curriculum/types.js';
import type { Lang } from './i18n/core.js';
import { spell } from './music.js';
import type { Clef } from './score.js';

export interface CardState {
  id: string;
  ease: number;
  intervalDays: number;
  /** ISO timestamp */
  due: string;
  reps: number;
  lapses: number;
  seen: number;
  correct: number;
  /** exponentially smoothed reaction time of correct answers (ms) */
  avgRtMs: number | null;
  lastSeen: string | null;
  /** answered pitch -> count, for systematic confusions */
  confusions: Record<string, number>;
  /** correct scheduled reviews at least 20 h after the previous sighting: proof of overnight retention */
  retained?: number;
}

export interface Review {
  cardId: string;
  correct: boolean;
  rtMs: number;
  answered?: number;
  /** epoch ms of the answer (client clock); lets the server tell massed from spaced reviews */
  at?: number;
}

const DAY = 86_400_000;
/** learning step before the first one-day interval */
export const LEARN_STEP_MIN = 10;
const LEARN_STEP_DAYS = LEARN_STEP_MIN / 1440;
/** a review counts as "after a night" from this gap on */
export const RETAIN_GAP_MS = 20 * 3_600_000;
export const MAX_INTERVAL_DAYS = 120;

export function newCard(id: string, now: Date): CardState {
  return { id, ease: 2.3, intervalDays: 0, due: now.toISOString(), reps: 0, lapses: 0, seen: 0, correct: 0, avgRtMs: null, lastSeen: null, confusions: {}, retained: 0 };
}

export const FAST_MS = 1500;
export const SLOW_MS = 3500;
export const FAST_MS_MIN = 900;

/** "Slow" threshold that belongs to a (personal) "fast" threshold. */
export function slowMsFor(fastMs: number): number {
  return Math.round((fastMs * SLOW_MS) / FAST_MS);
}

export function quality(correct: boolean, rtMs: number, fastMs = FAST_MS): number {
  if (!correct) return 1;
  if (rtMs <= fastMs) return 5;
  if (rtMs <= slowMsFor(fastMs)) return 4;
  return 3;
}

/**
 * Personal speed threshold: 1.1 × the median reaction time of the learned cards, between 0.9 s and
 * 1.5 s. Keeps asking for speed once the fixed 1.5 s have become easy.
 */
export function personalFastMs(cards: Iterable<CardState>): number {
  const rts: number[] = [];
  for (const c of cards) if (isLearned(c) && c.avgRtMs !== null) rts.push(c.avgRtMs);
  if (rts.length < 5) return FAST_MS;
  rts.sort((a, b) => a - b);
  const median = rts.length % 2 ? rts[(rts.length - 1) / 2] : (rts[rts.length / 2 - 1] + rts[rts.length / 2]) / 2;
  return Math.round(Math.min(FAST_MS, Math.max(FAST_MS_MIN, 1.1 * median)));
}

/** Is this review a scheduled one (card new or due)? Day-sized intervals get 15 % leeway. */
export function isScheduled(card: CardState, now: Date): boolean {
  if (card.seen === 0) return true;
  const leeway = card.intervalDays >= 1 ? 0.15 * card.intervalDays * DAY : 0;
  return now.getTime() >= Date.parse(card.due) - leeway;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

export function reviewCard(card: CardState, r: Pick<Review, 'correct' | 'rtMs' | 'answered'>, now: Date, opts: { fastMs?: number } = {}): CardState {
  const scheduled = isScheduled(card, now);
  const elapsedMs = card.lastSeen ? now.getTime() - Date.parse(card.lastSeen) : Infinity;
  const c: CardState = { ...card, confusions: { ...card.confusions }, retained: card.retained ?? 0, seen: card.seen + 1, lastSeen: now.toISOString() };
  if (!r.correct) {
    c.lapses++;
    // one ease penalty per lapse, not one per wrong key press while relearning
    if (card.reps > 0 || card.seen === 0 || elapsedMs >= RETAIN_GAP_MS) c.ease = Math.max(1.3, c.ease - 0.2);
    c.reps = 0;
    c.intervalDays = 0;
    c.due = new Date(now.getTime() + 60_000).toISOString();
    if (r.answered !== undefined) c.confusions[r.answered] = (c.confusions[r.answered] ?? 0) + 1;
    return c;
  }
  c.correct++;
  c.avgRtMs = c.avgRtMs === null ? r.rtMs : Math.round(c.avgRtMs * 0.7 + r.rtMs * 0.3);
  // massed repetition: statistics only
  if (!scheduled) return c;

  const q = quality(true, r.rtMs, opts.fastMs);
  if (card.seen > 0 && elapsedMs >= RETAIN_GAP_MS) c.retained = (card.retained ?? 0) + 1;
  c.ease = Math.min(2.8, Math.max(1.3, c.ease + 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  if (card.reps === 0) {
    c.reps = 1;
    c.intervalDays = LEARN_STEP_DAYS;
  } else if (card.reps === 1) {
    // slow but correct: stay on the learning step
    if (q >= 4) {
      c.reps = 2;
      c.intervalDays = 1;
    } else c.intervalDays = LEARN_STEP_DAYS;
  } else {
    c.reps = card.reps + 1;
    // slow but correct keeps the interval; otherwise it grows from the time that really passed
    if (q >= 4) c.intervalDays = Math.min(MAX_INTERVAL_DAYS, round1(Math.max(1, card.intervalDays, Math.min(elapsedMs / DAY, MAX_INTERVAL_DAYS)) * c.ease));
    else c.intervalDays = Math.max(1, card.intervalDays);
  }
  c.due = new Date(now.getTime() + c.intervalDays * DAY).toISOString();
  return c;
}

// ---------------------------------------------------------------- error classes

/** octave: right name, wrong octave · clef: read as if in the other clef · neighbor: one line/space off · accidental: sharp/flat missed or added */
export type ErrorClass = 'octave' | 'clef' | 'neighbor' | 'accidental' | 'other';

export const ERROR_CLASS_LABEL: Record<ErrorClass, string> = {
  octave: 'richtiger Ton, falsche Oktave',
  clef: 'wie im anderen Schlüssel gelesen',
  neighbor: 'eine Linie oder einen Zwischenraum daneben',
  accidental: 'Vorzeichen übersehen',
  other: 'anderer Ton',
};

const ERROR_CLASS_LABEL_EN: Record<ErrorClass, string> = {
  octave: 'right note, wrong octave',
  clef: 'read as if in the other clef',
  neighbor: 'one line or space off',
  accidental: 'accidental missed',
  other: 'different note',
};

/** What kind of reading mistake it was, in `lang`. */
export function errorClassLabel(cls: ErrorClass, lang: Lang = 'de'): string {
  return (lang === 'de' ? ERROR_CLASS_LABEL : ERROR_CLASS_LABEL_EN)[cls];
}

const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
const diatonic = (pitch: number) => {
  const s = spell(pitch);
  return s.octave * 7 + s.letter;
};
const mod12 = (x: number) => ((x % 12) + 12) % 12;

/** The pitch the same staff position means in the other clef (treble ↔ bass: twelve staff steps). */
export function otherClefPitch(clef: Clef, pitch: number): number {
  const s = spell(pitch);
  const d = s.octave * 7 + s.letter + (clef === 'treble' ? -12 : 12);
  return 12 * (Math.floor(d / 7) + 1) + LETTER_PC[((d % 7) + 7) % 7] + s.acc;
}

export function classifyReadingError(clef: Clef, pitch: number, answered: number): ErrorClass {
  if (mod12(answered) === mod12(pitch)) return 'octave';
  const dd = Math.abs(diatonic(answered) - diatonic(pitch));
  const black = spell(pitch).acc !== 0;
  if (dd === 0 || (black && Math.abs(answered - pitch) === 1)) return 'accidental';
  if (dd === 1) return 'neighbor';
  // The other clef's reading of a position is a third away in name (e¹ ↔ G). A third right next
  // to the note is a miscounted line, not a clef mix-up – only a real change of register counts.
  if (dd > 2 && mod12(answered) === mod12(otherClefPitch(clef, pitch))) return 'clef';
  return 'other';
}

// ---------------------------------------------------------------- reading deck

export interface ReadingCard {
  id: string;
  clef: Clef;
  pitch: number;
  stage: number;
  /** spelling of a black key (1 = sharp, -1 = flat); only cards of the accidentals set carry it */
  acc?: 1 | -1;
}

export interface ReadingStage extends StageGate {
  hint: string;
  cards: [Clef, number][];
}

/**
 * The range grows in stages: guide notes first, then outwards from them. Every stage opens with
 * the lesson that explains it (`requires`) *and* once the earlier stages are learned.
 */
export const READING_STAGES: ReadingStage[] = [
  { id: 'c-lage-violin', requires: 'u2-violinschluessel', title: 'C-Lage im Violinschlüssel', hint: 'c¹ bis g¹ – Leitnoten c¹ (Hilfslinie) und g¹ (zweite Linie).', cards: [['treble', 60], ['treble', 62], ['treble', 64], ['treble', 65], ['treble', 67]] },
  { id: 'c-lage-bass', requires: 'u3-bassschluessel', title: 'C-Lage im Bassschlüssel', hint: 'c bis g – Leitnoten c (zweiter Zwischenraum) und f (vierte Linie).', cards: [['bass', 48], ['bass', 50], ['bass', 52], ['bass', 53], ['bass', 55]] },
  { id: 'mittleres-c', requires: 'u3-klaviersystem', title: 'Rund um das mittlere C', hint: 'a, h und c¹ im Bassschlüssel; a¹, h¹ und c² im Violinschlüssel.', cards: [['bass', 57], ['bass', 59], ['bass', 60], ['treble', 69], ['treble', 71], ['treble', 72]] },
  { id: 'violin-g2', requires: 'u5-g-lage', title: 'Violinschlüssel bis g²', hint: 'd² bis g² – das obere System füllt sich.', cards: [['treble', 74], ['treble', 76], ['treble', 77], ['treble', 79]] },
  { id: 'bass-g', requires: 'u5-g-lage', title: 'Bassschlüssel bis G', hint: 'H, A und G unter dem kleinen c; F als unterster Zwischenraum.', cards: [['bass', 47], ['bass', 45], ['bass', 43], ['bass', 41]] },
  { id: 'vorzeichen', requires: 'u5-fis', title: 'Vorzeichen', hint: 'fis, b und cis – das Vorzeichen steht vor der Note.', cards: [['treble', 66], ['treble', 70], ['treble', 61], ['bass', 54], ['bass', 58], ['treble', 73]] },
  { id: 'hilfslinien', requires: 'u8-hilfslinien', title: 'Hilfslinien', hint: 'h und a unter dem Violinsystem, d¹ und e¹ über dem Basssystem, a² und C.', cards: [['treble', 59], ['treble', 57], ['bass', 62], ['bass', 64], ['treble', 81], ['bass', 36]] },
];

export function readingCardId(clef: Clef, pitch: number): string {
  return `r:${clef === 'treble' ? 't' : 'b'}:${pitch}`;
}

/**
 * English titles and hints of the reading stages. Note names follow English convention (middle C = C4), since
 * a learner with English texts uses English note naming unless they chose otherwise.
 */
const READING_STAGES_EN: Record<string, { title: string; hint: string }> = {
  'c-lage-violin': { title: 'C position in the treble clef', hint: 'C4 to G4 – landmark notes C4 (ledger line) and G4 (second line).' },
  'c-lage-bass': { title: 'C position in the bass clef', hint: 'C3 to G3 – landmark notes C3 (second space) and F3 (fourth line).' },
  'mittleres-c': { title: 'Around middle C', hint: 'A3, B3 and C4 in the bass clef; A4, B4 and C5 in the treble clef.' },
  'violin-g2': { title: 'Treble clef up to G5', hint: 'D5 to G5 – the upper staff fills up.' },
  'bass-g': { title: 'Bass clef down to G2', hint: 'B2, A2 and G2 below C3; F2 as the bottom space.' },
  vorzeichen: { title: 'Accidentals', hint: 'F sharp, B flat and C sharp – the accidental stands in front of the note.' },
  hilfslinien: { title: 'Ledger lines', hint: 'B3 and A3 below the treble staff, D4 and E4 above the bass staff, A5 and C2.' },
};

// attached like the English lesson texts, so that `localized(stage, lang)` works for every trainer stage
for (const s of READING_STAGES) s.en = READING_STAGES_EN[s.id];

/** Title and hint of a reading stage in `lang` (German: the entries of READING_STAGES). */
export function readingStageText(stage: number | string, lang: Lang = 'de'): { title: string; hint: string } {
  const s = typeof stage === 'number' ? READING_STAGES[stage] : READING_STAGES.find((x) => x.id === stage);
  if (!s) return { title: '', hint: '' };
  return lang === 'de' ? { title: s.title, hint: s.hint } : READING_STAGES_EN[s.id] ?? { title: s.title, hint: s.hint };
}

export const READING_DECK: ReadingCard[] = READING_STAGES.flatMap((s, stage) =>
  s.cards.map(([clef, pitch]) => ({ id: readingCardId(clef, pitch), clef, pitch, stage })),
);

const deckById = new Map(READING_DECK.map((c) => [c.id, c]));

export function getReadingCard(id: string): ReadingCard | undefined {
  return deckById.get(id);
}

export function parseReadingCardId(id: string): { clef: Clef; pitch: number; acc?: 1 | -1 } | null {
  const m = /^r:([tb]):(\d+)([#b])?$/.exec(id);
  if (!m) return null;
  const card = { clef: (m[1] === 't' ? 'treble' : 'bass') as Clef, pitch: Number(m[2]) };
  return m[3] ? { ...card, acc: m[3] === '#' ? 1 : -1 } : card;
}

// ---------------------------------------------------------------- accidentals set

/**
 * A focused set for the step that trips beginners up most: from a ♯ or ♭ in the score to the right
 * black key. Every black key comes in both spellings (fis¹ and ges¹ are the same key), so the card id
 * carries the spelling: `r:t:66#`, `r:t:66b`. The set lives next to the staged deck – it never counts
 * for the reading stages, the due count or the "notes learned" milestones, so stored progress keeps
 * its meaning.
 */
export const ACCIDENTAL_SETS: { id: string; requires: string; clef: Clef; cards: [number, 1 | -1][] }[] = [
  {
    id: 'vorzeichen-violin', requires: 'u2-violinschluessel', clef: 'treble',
    cards: [[66, 1], [70, -1], [61, 1], [63, -1], [68, 1], [66, -1], [63, 1], [68, -1], [61, -1], [70, 1]],
  },
  { id: 'vorzeichen-bass', requires: 'u3-bassschluessel', clef: 'bass', cards: [[54, 1], [58, -1], [49, 1], [51, -1], [56, 1], [56, -1]] },
];

export function accidentalCardId(clef: Clef, pitch: number, acc: 1 | -1): string {
  return `${readingCardId(clef, pitch)}${acc === 1 ? '#' : 'b'}`;
}

export const ACCIDENTAL_DECK: ReadingCard[] = ACCIDENTAL_SETS.flatMap((s) =>
  s.cards.map(([pitch, acc]) => ({ id: accidentalCardId(s.clef, pitch, acc), clef: s.clef, pitch, stage: 0, acc })),
);

/** The cards of the accidentals set the completed lessons allow (all of them with `all`). */
export function accidentalDeck(completed: Set<string>, all = false): ReadingCard[] {
  const open = new Set(ACCIDENTAL_SETS.filter((s) => all || completed.has(s.requires)).map((s) => s.clef));
  return ACCIDENTAL_DECK.filter((c) => open.has(c.clef));
}

const BLACK_PCS = new Set([1, 3, 6, 8, 10]);

/**
 * How a ♯/♭ note maps onto the keyboard: the white key the letter names, the direction and the group
 * of black keys the target key belongs to. Null for white keys.
 */
export function accidentalWay(pitch: number, acc?: 1 | -1): { base: number; acc: 1 | -1; group: 'twins' | 'triplets' } | null {
  const pc = ((pitch % 12) + 12) % 12;
  if (!BLACK_PCS.has(pc)) return null;
  const a = acc ?? (spell(pitch).acc as 1 | -1);
  return { base: pitch - a, acc: a, group: pc <= 3 ? 'twins' : 'triplets' };
}

/**
 * A card counts as learned once it was answered correctly in a scheduled review after at least
 * one night, is not lapsed right now and has decent accuracy. One evening cannot produce this.
 */
export function isLearned(c: CardState | undefined): boolean {
  return !!c && (c.retained ?? 0) >= 1 && c.reps >= 1 && c.correct / Math.max(1, c.seen) >= 0.7;
}

/** Stage the cards alone justify: the next stage opens when 80 % of all cards so far are learned. */
export function masteryStage(cards: Map<string, CardState>): number {
  let stage = 0;
  while (stage < READING_STAGES.length - 1) {
    const upTo = READING_DECK.filter((c) => c.stage <= stage);
    const learned = upTo.filter((c) => isLearned(cards.get(c.id))).length;
    if (learned / upTo.length < 0.8) break;
    stage++;
  }
  return stage;
}

/**
 * Highest stage reached so far. A stage never closes again: `reached` is the stored high-water
 * mark (UserStats.readingStage). Lesson gating is applied on top, see shared/gating.ts.
 */
export function unlockedStage(cards: Map<string, CardState>, reached = 0): number {
  return Math.min(READING_STAGES.length - 1, Math.max(reached, masteryStage(cards)));
}

export interface PickOptions {
  now: Date;
  /** highest stage to draw from (already capped by lesson gating); default: what the cards justify */
  stage?: number;
  /** card shown last (never repeated immediately) */
  lastId?: string;
  /** running accuracy of the current session (0..1), steers how many new cards appear */
  sessionAccuracy?: number;
  /** number of cards introduced in this session so far */
  introduced?: number;
  /** counter-notes of the confusion that just happened: shown next with p = 0.5 (contrast pair) */
  contrast?: string[];
  /** cards the learner model wants to see more often (weak notes) */
  focus?: string[];
  /** draw from this set instead of the staged reading deck (accidentals set); `stage` is ignored then */
  deck?: ReadingCard[];
  rng?: () => number;
}

/**
 * Card ids that stand for "what was played instead": same clef first, then the other clef. With a
 * `deck` (accidentals set): the cards of that set on the played key, in either spelling.
 */
export function contrastCards(card: Pick<ReadingCard, 'clef' | 'pitch'>, answered: number, deck?: ReadingCard[]): string[] {
  if (deck) return deck.filter((c) => c.clef === card.clef && c.pitch === answered).map((c) => c.id);
  const other: Clef = card.clef === 'treble' ? 'bass' : 'treble';
  return [readingCardId(card.clef, answered), readingCardId(other, answered)].filter((id) => deckById.has(id));
}

/**
 * Choose the next card: due and weak cards first, new cards in small doses,
 * aiming for roughly 85 % correct answers. Notes that were confused with each other
 * come back as contrast pairs.
 */
export function pickReadingCard(cards: Map<string, CardState>, opts: PickOptions): ReadingCard {
  const rng = opts.rng ?? Math.random;
  const stage = opts.deck ? 0 : opts.stage ?? unlockedStage(cards);
  const pool = (opts.deck ?? READING_DECK).filter((c) => c.stage <= stage && c.id !== opts.lastId);
  const contrast = (opts.contrast ?? []).map((id) => pool.find((c) => c.id === id)).find((c) => c);
  if (contrast && rng() < 0.5) return contrast;
  const acc = opts.sessionAccuracy ?? 0.85;
  const introduced = opts.introduced ?? 0;
  const seenCount = pool.filter((c) => cards.has(c.id)).length;
  const allowNew = seenCount < 3 || (acc >= 0.8 && introduced < (acc > 0.92 ? 4 : 2));
  // notes that were played instead of another one are part of a confusion pair, too
  const partner = new Map<string, number>();
  for (const c of pool) {
    const st = cards.get(c.id);
    if (!st) continue;
    for (const [p, n] of Object.entries(st.confusions)) for (const id of contrastCards(c, Number(p), opts.deck).slice(0, 1)) partner.set(id, (partner.get(id) ?? 0) + n);
  }
  const focus = new Set(opts.focus ?? []);
  const weights = pool.map((c) => {
    const st = cards.get(c.id);
    if (!st || st.seen === 0) return allowNew ? (c.stage === stage ? 2.5 : 4) : 0;
    const overdue = new Date(st.due).getTime() <= opts.now.getTime();
    let w = overdue ? 3 : 0.35;
    w += Math.min(3, st.lapses * 0.6);
    const ratio = st.correct / Math.max(1, st.seen);
    if (ratio < 0.85) w += (0.85 - ratio) * 6;
    if (st.avgRtMs !== null && st.avgRtMs > SLOW_MS) w += 0.8;
    w += Math.min(2, (partner.get(c.id) ?? 0) * 0.5);
    if (contrast && c.id === contrast.id) w += 2;
    if (focus.has(c.id)) w += 2;
    return w;
  });
  let total = weights.reduce((s, x) => s + x, 0);
  if (total <= 0) {
    weights.fill(1);
    total = weights.length;
  }
  let r = rng() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

/** New and due cards up to `stage` (default: what the cards justify). */
export function dueCount(cards: Map<string, CardState>, now: Date, stage = unlockedStage(cards)): number {
  let n = 0;
  for (const c of READING_DECK) {
    if (c.stage > stage) continue;
    const st = cards.get(c.id);
    if (!st || new Date(st.due).getTime() <= now.getTime()) n++;
  }
  return n;
}
