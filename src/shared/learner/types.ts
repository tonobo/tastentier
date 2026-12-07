// Learner model: the facts it is computed from and the profile that comes out.
// Everything here is plain data – the server loads the facts (server/learner.ts), the pure functions in
// profile.ts and rules.ts turn them into a profile, plan directives, generator biases and tips.

import type { DrillKind } from '../curriculum/types.js';
import type { Lang } from '../i18n/core.js';
import type { PlanDirective } from '../plan.js';
import type { PieceProgress } from '../progress.js';
import type { RhythmCell } from '../rhythm.js';
import type { Hand, HandSel } from '../score.js';

export const PROFILE_VERSION = 1;
/** The profile looks at this many days; the trend compares the newer half with the older half. */
export const PROFILE_DAYS = 28;
export const TREND_DAYS = 14;

// ------------------------------------------------------------------ input facts

/** One attempt (row of `attempts`) without its note data. */
export interface AttemptFact {
  scoreId: string;
  day: string;
  /** hour of the day in the learner's time zone (0–23), when known */
  hour: number | null;
  /** end of the attempt, ms since epoch */
  atMs: number;
  mode: 'learn' | 'play';
  hands: HandSel;
  full: boolean;
  finished: boolean;
  tempoPct: number;
  bpm: number;
  clean: boolean;
  accuracy: number | null;
  timingScore: number | null;
  biasR: number | null;
  spreadR: number | null;
  biasL: number | null;
  spreadL: number | null;
  velocityStd: number | null;
  durationMs: number;
  noteNames: boolean;
}

/** Notes of one written measure of one score on one day, per mode and hand (from `attempt_notes`). */
export interface MeasureFact {
  scoreId: string;
  day: string;
  mode: 'learn' | 'play';
  /** null: keys that belonged nowhere */
  hand: Hand | null;
  /** written measure, 0-based */
  measure: number;
  /** played measures (0-based) in which it sounded */
  played: number[];
  attempts: number;
  notes: number;
  /** notes that did not count: wrong key, missed, far too early or late, (learn) found only after a wrong key */
  errors: number;
  wrong: number;
  missed: number;
  early: number;
  late: number;
  /** additional keys that belonged nowhere */
  extras: number;
}

/** Expected notes per pitch and hand; `recent` = inside the newer half of the window. */
export interface PitchFact {
  recent: boolean;
  mode: 'learn' | 'play';
  hand: Hand;
  pitch: number;
  notes: number;
  /** a different key was struck (play: instead of the note, learn: before the right one) */
  wrong: number;
}

export interface ErrorClassFact {
  recent: boolean;
  /** neighbour | octave | accidental | other | missed | early | late | extra | fermata-short | pedal-missing | pedal-early | pedal-blurred */
  cls: string;
  count: number;
}

export interface WrongPairFact {
  expected: number;
  played: number;
  cls: string;
  count: number;
}

/** Trainer answers per period, trainer, stage and clef (from `trainer_items`). */
export interface TrainerFact {
  recent: boolean;
  kind: DrillKind;
  stage: number | null;
  clef: 'treble' | 'bass' | null;
  n: number;
  correct: number;
  /** median response time of the correct answers */
  medianRtMs: number | null;
  /** sight-reading: mean share of notes hit */
  avgAccuracy: number | null;
}

export interface WeakNoteFact {
  clef: 'treble' | 'bass';
  pitch: number;
  seen: number;
  correct: number;
  /** most frequent wrong answer */
  confusedWith: number | null;
}

export interface GroupFact {
  kind: 'intervalle' | 'gehoer';
  /** statistics bucket: "int:3", "akk:G7", "melodie:4" … */
  group: string;
  seen: number;
  correct: number;
}

export interface PlanDayFact {
  day: string;
  items: { kind: string; done: boolean }[];
}

export interface LearnerInput {
  today: string;
  /** language of the texts in the profile (default German) */
  lang?: Lang;
  /** last 42 days (retention needs the day a piece was played before) */
  attempts: AttemptFact[];
  /** last 28 days */
  measures: MeasureFact[];
  pitches: PitchFact[];
  errorClasses: ErrorClassFact[];
  wrongPairs: WrongPairFact[];
  trainer: TrainerFact[];
  weakNotes: WeakNoteFact[];
  /** rhythm trainer: mean signed deviation in ms (+ = dragging) */
  rhythmMeanDeltaMs: number | null;
  groups: GroupFact[];
  /** every practice day on record */
  practiceDays: { day: string; seconds: number; sessions: number }[];
  /** plans of the last 14 days */
  plans: PlanDayFact[];
  pieces: Record<string, PieceProgress>;
  /** completed lessons with the local day they were completed on */
  completedLessons: { id: string; day: string }[];
  /** titles of scores outside the curriculum */
  scoreTitles?: Record<string, string>;
  dailyMinutes: number;
  weeklyGoal: number;
}

// ------------------------------------------------------------------ profile

export type SkillId =
  | 'read-treble' | 'read-bass' | 'accidentals' | 'ledger' | 'rhythm' | 'timing-R' | 'timing-L' | 'coordination' | 'evenness' | 'tempo'
  | 'ear' | 'sightread' | 'intervals' | 'retention';

export type SkillGroup = 'lesen' | 'rhythmus' | 'spiel' | 'gehoer';

export interface Skill {
  id: SkillId;
  label: string;
  group: SkillGroup;
  /** 0–1; null without data */
  score: number | null;
  /** 0–1: how much data stands behind the score */
  confidence: number;
  /** score of the newer 14 days minus the 14 days before; null when one side has too little data */
  trend: number | null;
  /** observations behind the score (notes, answers, runs – depends on the skill) */
  n: number;
  /** one short sentence with the numbers, in the language of the profile */
  detail: string;
}

export interface ProblemSpot {
  scoreId: string;
  title: string;
  /** written measures, 0-based, inclusive */
  fromMeasure: number;
  toMeasure: number;
  /** played measures to loop (0-based, inclusive) – what the practice page selects */
  playedFrom: number;
  playedTo: number;
  /** „Takt 5“ / „Takt 5–6“ (en: "bar 5" / "bars 5–6") as printed in the music */
  label: string;
  /** the hand that causes most of the errors; 'both' when neither dominates */
  hand: HandSel;
  notes: number;
  errors: number;
  errorRate: number;
  /** attempts that touched the spot */
  attempts: number;
  /** different days on which it went wrong */
  days: number;
  lastDay: string;
  /** what goes wrong most: wrong keys, missing notes, too early, too late */
  nature: 'wrong' | 'missed' | 'early' | 'late' | 'mixed';
}

export interface PieceStatus {
  scoreId: string;
  title: string;
  /** full play-mode runs in the last 14 days */
  runs: number;
  cleanRuns: number;
  cleanRate: number | null;
  /** days with at least three full runs of which fewer than 30 % were clean (newest window) */
  weakDays: number;
  /** tempo step being worked on */
  tempoPct: number;
  ladderIdx: number;
  stars: number;
  lastPlayed: string | null;
  /** not yet secure: holds back new material */
  insecure: boolean;
}

export interface HandTendency {
  biasMs: number | null;
  spreadMs: number | null;
  tendency: 'eilt' | 'schleppt' | 'ausgeglichen' | null;
}

export interface LearnerProfile {
  version: number;
  day: string;
  /** language of the texts in this profile (labels, evidence, reasons); profiles written before i18n have none and are German */
  lang?: Lang;
  skills: Skill[];
  /** rhythm trainer per level (pattern family) */
  rhythmFamilies: { level: number; id: string; title: string; runs: number; clean: number; score: number }[];
  weakSpots: {
    measures: ProblemSpot[];
    /** keys struck instead of the written note in pieces, most frequent first */
    notePairs: { expected: number; played: number; cls: string; count: number }[];
    /** reading trainer: cards that go wrong */
    readingNotes: { clef: 'treble' | 'bass'; pitch: number; accuracy: number; seen: number; confusedWith: number | null }[];
    /** interval / chord / ear buckets below 75 % */
    groups: { kind: 'intervalle' | 'gehoer'; group: string; accuracy: number; seen: number }[];
    /** share of each error class among all errors in pieces */
    errorTendencies: { cls: string; label: string; count: number; share: number }[];
    hands: Record<Hand, HandTendency>;
  };
  behaviour: {
    /** typical hour of the day (median), null without data */
    usualHour: number | null;
    /** median minutes per practice day (last 28 days) */
    sessionMinutes: number | null;
    practiceDays28: number;
    daysPerWeek: number;
    lastPracticeDay: string | null;
    /** days since the last practice day (0 = today); null when never practised */
    daysSince: number | null;
    longestBreakDays: number;
    /** share of plan blocks that were done on practice days (last 14 days) */
    planAdherence: number | null;
    /** plan kinds that were left undone at least twice, most often first */
    skippedKinds: { kind: string; skipped: number; planned: number }[];
  };
  pace: {
    lessonsPerWeek: number;
    /** clean share of the full play-mode runs of the last 14 days */
    cleanRate: number | null;
    runs: number;
    insecurePieces: number;
    recommendation: 'slower' | 'normal' | 'faster';
    reason: string;
  };
  pieces: PieceStatus[];
}

// ------------------------------------------------------------------ what the rules produce

/** Parameters that make the exercise generators feature what the learner needs. */
export interface GeneratorBias {
  sightread: { focusNotes: number[]; focusRhythms: RhythmCell[]; reason: string | null };
  ear: { focusNotes: number[]; reason: string | null };
  /** group → extra weight for makeIntervalQuestion */
  intervals: { weak: Record<string, number>; reason: string | null };
  /** reading cards (ids) to show more often */
  reading: { focusCards: string[]; reason: string | null };
}

export const EMPTY_BIAS: GeneratorBias = {
  sightread: { focusNotes: [], focusRhythms: [], reason: null },
  ear: { focusNotes: [], reason: null },
  intervals: { weak: {}, reason: null },
  reading: { focusCards: [], reason: null },
};

/** A concrete hint, optionally tied to a piece and a passage. */
export interface Tip {
  text: string;
  scoreId?: string;
  /** written measure numbers, 1-based, inclusive */
  measures?: [number, number];
  /** the same passage as played measures (1-based) – differs from `measures` in pieces with repeats; what the practice page selects */
  played?: [number, number];
  hands?: HandSel;
}

export interface RuleOutput {
  directives: PlanDirective[];
  bias: GeneratorBias;
  /** per piece: what to do first */
  tips: Tip[];
}
