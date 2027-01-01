import type { Lang } from '../i18n/core.js';
import type { Score } from '../score.js';

// Language convention of all curriculum data: the plain text fields hold the German (reference) text, the optional
// `en` field holds the English text of the same fields. Read them through `localized(x, lang)` (./l10n.ts).

export type Strand = 'lesen' | 'rhythmus' | 'technik' | 'begleiten' | 'theorie';

export interface StrandInfo {
  id: Strand;
  title: string;
  blurb: string;
  en?: { title: string; blurb: string };
}

export const STRANDS: StrandInfo[] = [
  { id: 'lesen', title: 'Lesen', blurb: 'Noten als Position im System erkennen und ohne Umweg greifen.', en: { title: 'Reading', blurb: 'See a note as a place on the staff and reach for its key without detours.' } },
  { id: 'rhythmus', title: 'Rhythmus', blurb: 'Puls halten, Notenwerte zählen, im Takt bleiben.', en: { title: 'Rhythm', blurb: 'Keep the pulse, count note values, stay in time.' } },
  { id: 'technik', title: 'Technik', blurb: 'Lockere Hand, Fingersatz, Fünftonräume und Tonleitern.', en: { title: 'Technique', blurb: 'A relaxed hand, fingering, five-finger positions and scales.' } },
  { id: 'begleiten', title: 'Begleiten', blurb: 'Akkorde greifen und Lieder nach Akkordsymbolen begleiten.', en: { title: 'Accompaniment', blurb: 'Play chords and accompany songs from chord symbols.' } },
  { id: 'theorie', title: 'Theorie', blurb: 'Verstehen, was man spielt: Tastatur, Takt, Tonleitern, Stufen.', en: { title: 'Theory', blurb: 'Understand what you play: keyboard, bars, scales, scale degrees.' } },
];

export type DrillKind = 'noten' | 'rhythmus' | 'intervalle' | 'blattspiel' | 'gehoer';

/**
 * A trainer stage that is coupled to the curriculum: it opens once the lesson `requires` is completed.
 * `null` means that no lesson explains this material yet – the stage stays locked until one exists.
 * The gating map of all trainers lives in shared/gating.ts.
 */
export interface StageGate {
  /** stable id inside its trainer */
  id: string;
  title: string;
  /** lesson id */
  requires: string | null;
  /** English text of the text fields (see the note at the top of this file) */
  en?: { title: string };
}

/**
 * - `uebung`: exercise, filed after one clean run with metronome
 * - `lesestueck`: short unknown reading piece – same goal as an exercise (one clean run), it exists for reading volume
 * - `stueck`: repertoire, climbs the whole tempo ladder
 * - `technik`: technique, practised up to the 80 % step and used for warming up
 */
export type ScoreKind = 'uebung' | 'stueck' | 'technik' | 'lesestueck';

export const SCORE_KIND_LABEL: Record<ScoreKind, string> = { uebung: 'Übung', stueck: 'Stück', technik: 'Technik', lesestueck: 'Lesestück' };
export const SCORE_KIND_LABEL_EN: Record<ScoreKind, string> = { uebung: 'Exercise', stueck: 'Piece', technik: 'Technique', lesestueck: 'Reading piece' };

export function scoreKindLabel(kind: ScoreKind, lang: Lang = 'de'): string {
  return (lang === 'en' ? SCORE_KIND_LABEL_EN : SCORE_KIND_LABEL)[kind];
}

/** Kinds that are done after a single clean run with metronome (they do not climb the tempo ladder). */
export function isOneCleanRunKind(kind: ScoreKind | undefined): boolean {
  return kind === 'uebung' || kind === 'lesestueck';
}

/**
 * Pieces that only show the keyboard: their lesson says that learn mode is enough, because pulse, reading and
 * changing hands are taught later. The learn-mode star finishes them; a clean run with metronome is optional.
 */
const LEARN_MODE_GOALS: ReadonlySet<string> = new Set(['u1-schwarze-tasten']);

export function isLearnModeGoal(scoreId: string): boolean {
  return LEARN_MODE_GOALS.has(scoreId);
}

export interface CurriculumScore {
  score: Score;
  kind: ScoreKind;
  strand: Strand;
  /** original text source (for a transposed variant: the source of the original) */
  source: string;
  /** set for transposed variants: the score this one was derived from with `transposeScore` */
  variantOf?: { id: string; semitones: number };
}

/**
 * A notation element a learner has to be told about before it shows up in a score: time signature,
 * clef, note and rest values, accidentals, key signatures, ledger lines, articulation and so on.
 * The ids are produced by `notationElements` (curriculum/elements.ts); `ELEMENT_LABEL` names them.
 */
export type NotationElement = string;

/** The translatable text of a lesson. */
export interface LessonL10n {
  title: string;
  /** same number and order as the German goals */
  goals: string[];
  /** Markdown with the same figure blocks as the German text (captions and labels translated) */
  text: string;
  /** same number and order as the German checklist: ticked items are stored by index */
  checklist?: string[];
}

export interface Lesson {
  id: string;
  unitId: string;
  strand: Strand;
  title: string;
  goals: string[];
  /** Markdown */
  text: string;
  scores: string[];
  drills?: DrillKind[];
  /** things MIDI cannot see – the learner ticks them off */
  checklist?: string[];
  /**
   * Notation elements this lesson explains (with a figure). From here on scores may use them;
   * tests/unit/curriculum-order.test.ts walks the path and fails on anything used earlier.
   */
  introduces?: NotationElement[];
  /**
   * Unit 1 only (before reading starts, the key marking stays on): elements that are on screen but are
   * not read yet. The lesson text says so; each one is introduced properly by a later lesson.
   */
  preview?: NotationElement[];
  /** English title, goals, text and checklist */
  en?: LessonL10n;
}

export interface Unit {
  id: string;
  n: number;
  title: string;
  summary: string;
  /** rough position in the 12-month plan */
  period: string;
  /** true for the outline units of months 3–12 */
  scaffold?: boolean;
  lessons: Lesson[];
  /** English title, summary and period */
  en?: { title: string; summary: string; period: string };
}
