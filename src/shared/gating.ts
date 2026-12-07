// Couples every trainer to the curriculum: each stage names the lesson that explains it
// (`requires`) and stays locked until that lesson is completed. Pure functions, used by the
// trainer pages, the server and the daily plan.

import { getLesson } from './curriculum/index.js';
import type { DrillKind, StageGate } from './curriculum/types.js';
import { EAR_STAGES } from './ear.js';
import { quote } from './format.js';
import type { Lang } from './i18n/core.js';
import { lessonTitle } from './localTitles.js';
import { INTERVAL_STAGES } from './intervals.js';
import { RHYTHM_LEVELS } from './rhythm.js';
import { SIGHTREAD_STAGES } from './sightread.js';
import { READING_STAGES } from './srs.js';

export type CompletedLessons = ReadonlySet<string> | readonly string[];

export interface DrillStage extends StageGate {
  kind: DrillKind;
  index: number;
}

interface DrillGate {
  title: string;
  /**
   * linear: stages build on each other, stage n needs the lessons of all stages before it.
   * Otherwise the stages are independent building blocks.
   */
  linear: boolean;
  stages: StageGate[];
}

/** The gating map: which trainer stage opens with which lesson. */
export const DRILL_GATES: Record<DrillKind, DrillGate> = {
  noten: { title: 'Notenlese-Trainer', linear: true, stages: READING_STAGES },
  rhythmus: { title: 'Rhythmus-Trainer', linear: true, stages: RHYTHM_LEVELS },
  intervalle: { title: 'Intervalle und Akkorde', linear: false, stages: INTERVAL_STAGES },
  blattspiel: { title: 'Blattspiel', linear: false, stages: SIGHTREAD_STAGES },
  gehoer: { title: 'Hören und Nachspielen', linear: false, stages: EAR_STAGES },
};

const DRILL_TITLES_EN: Record<DrillKind, string> = {
  noten: 'Note-reading trainer', rhythmus: 'Rhythm trainer', intervalle: 'Intervals and chords', blattspiel: 'Sight-reading', gehoer: 'Listen and play back',
};

/** Name of a trainer in `lang` (German: `DRILL_GATES[kind].title`). */
export function drillTitle(kind: DrillKind, lang: Lang = 'de'): string {
  return lang === 'de' ? DRILL_GATES[kind].title : DRILL_TITLES_EN[kind];
}

export const DRILL_KINDS = Object.keys(DRILL_GATES) as DrillKind[];

export function isDrillKind(kind: string): kind is DrillKind {
  return Object.prototype.hasOwnProperty.call(DRILL_GATES, kind);
}

const has = (done: CompletedLessons, id: string) => (done instanceof Set ? done.has(id) : (done as readonly string[]).includes(id));

/** Completed lesson ids from the lesson state of the app (`AppState.lessons`). */
export function completedLessonIds(lessons: Record<string, { completedAt: string | null }>): Set<string> {
  return new Set(Object.entries(lessons).filter(([, l]) => l.completedAt).map(([id]) => id));
}

export function drillStages(kind: string): DrillStage[] {
  if (!isDrillKind(kind)) return [];
  return DRILL_GATES[kind].stages.map((s, index) => ({ id: s.id, title: s.title, requires: s.requires, ...(s.en ? { en: s.en } : {}), kind, index }));
}

function stageOpen(s: StageGate, done: CompletedLessons): boolean {
  return s.requires !== null && has(done, s.requires);
}

/**
 * Stages of a trainer that the completed lessons open. For linear trainers (noten, rhythmus) this
 * is the unbroken run from the first stage; for the others every stage whose lesson is done.
 */
export function unlockedStages(kind: string, completedLessons: CompletedLessons): DrillStage[] {
  if (!isDrillKind(kind)) return [];
  const stages = drillStages(kind);
  if (!DRILL_GATES[kind].linear) return stages.filter((s) => stageOpen(s, completedLessons));
  const out: DrillStage[] = [];
  for (const s of stages) {
    if (!stageOpen(s, completedLessons)) break;
    out.push(s);
  }
  return out;
}

/** Ids of the unlocked stages – the form the generators (intervals, ear) take. */
export function unlockedStageIds(kind: string, completedLessons: CompletedLessons): Set<string> {
  return new Set(unlockedStages(kind, completedLessons).map((s) => s.id));
}

/**
 * May this trainer be planned and opened without a warning? True once the lesson of its first
 * stage is completed. Unknown kinds are not gated.
 */
export function isDrillUnlocked(kind: string, completedLessons: CompletedLessons): boolean {
  if (!isDrillKind(kind)) return true;
  return unlockedStages(kind, completedLessons).length > 0;
}

/** Linear trainers: index of the highest stage the lessons allow, -1 when even the first is locked. */
export function lessonStageCap(kind: string, completedLessons: CompletedLessons): number {
  return unlockedStages(kind, completedLessons).length - 1;
}

/** The first stage that is still locked (for "wird freigeschaltet mit Lektion …"), null when all are open. */
export function nextLockedStage(kind: string, completedLessons: CompletedLessons): DrillStage | null {
  const open = new Set(unlockedStages(kind, completedLessons).map((s) => s.index));
  return drillStages(kind).find((s) => !open.has(s.index)) ?? null;
}

export function lockedStages(kind: string, completedLessons: CompletedLessons): DrillStage[] {
  const open = new Set(unlockedStages(kind, completedLessons).map((s) => s.index));
  return drillStages(kind).filter((s) => !open.has(s.index));
}

/** "wird freigeschaltet mit Lektion „…“" for a locked stage. */
export function gateText(stage: Pick<StageGate, 'requires'>, lang: Lang = 'de'): string {
  if (stage.requires === null) return lang === 'de' ? 'wird freigeschaltet, sobald es dazu eine Lektion gibt' : 'unlocks as soon as there is a lesson for it';
  const lesson = getLesson(stage.requires);
  const title = quote(lesson ? lessonTitle(lesson, lang) : stage.requires, lang);
  return lang === 'de' ? `wird freigeschaltet mit Lektion ${title}` : `unlocks with the lesson ${title}`;
}

export interface StageStatus {
  /** stage to practise now (never below 0, so that it can always index the stage list) */
  stage: number;
  /** even the first stage is locked: the trainer is ahead of the curriculum */
  locked: boolean;
  /** reached by practice, but its lesson is still missing */
  waiting: DrillStage | null;
}

/**
 * Linear trainers: combine what practice has reached (`reached`, the stored high-water mark) with
 * what the lessons allow. `override` ("Trotzdem öffnen") ignores the lessons.
 */
export function stageStatus(kind: string, reached: number, completedLessons: CompletedLessons, override = false): StageStatus {
  const stages = drillStages(kind);
  const top = Math.max(0, Math.min(stages.length - 1, reached));
  if (override) return { stage: top, locked: false, waiting: null };
  const cap = lessonStageCap(kind, completedLessons);
  return { stage: Math.max(0, Math.min(top, cap)), locked: cap < 0, waiting: top > cap ? stages[cap + 1] ?? null : null };
}
