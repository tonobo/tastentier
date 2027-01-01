// Daily plan: same structure whether it comes from the teacher or from this deterministic generator.
//
// The generator is a pure function of its input. It keeps the session short and focused (at most four
// blocks, none below four minutes), looks at how the current pieces are actually going, says why it
// leaves something out, and honours explicit directives (from the learner model or the teacher).

import { CURRICULUM_SCORES, LESSONS, SCORE_ORDER, getUnit, isLearnModeGoal, isOneCleanRunKind, type DrillKind } from './curriculum/index.js';
import { diffDays } from './dates.js';
import { quote } from './format.js';
import { drillTitle, gateText, isDrillUnlocked, nextLockedStage } from './gating.js';
import { translator, type Lang } from './i18n/core.js';
import { lessonTitle, scoreTitle } from './localTitles.js';
import { MASCOT_LINES, planMsg } from './plan.i18n.js';
import { measureRangeLabel, measureWord } from './repeats.js';
import { CLEAN_RUNS_PER_STEP, LADDER, ladderComplete, ladderTempo, reviewTempo, type PieceProgress } from './progress.js';
import type { HandSel } from './score.js';

/**
 * Drills the plan can schedule: exactly the trainers of shared/gating.ts. A drill ref carries the
 * DrillKind ('noten', 'rhythmus', 'intervalle', 'blattspiel', 'gehoer'); it is the route of the trainer
 * page (/trainer/<id>) and the kind `recordDrill` ticks the block with.
 */
export type PlanDrillKind = DrillKind;

export type PlanKind = 'warmup' | 'reading' | 'rhythm' | 'intervals' | 'sightread' | 'ear' | 'piece' | 'review' | 'new' | 'boss' | 'extra';

export type PlanRef = { type: 'score'; id: string } | { type: 'drill'; id: PlanDrillKind } | { type: 'lesson'; id: string };

export interface PlanItem {
  id: string;
  kind: PlanKind;
  title: string;
  minutes: number;
  instruction: string;
  ref: PlanRef;
  tempoPct?: number;
  done: boolean;
  /** why this block is in the plan or differs from the usual (shown on the item) */
  reason?: string;
  /** how the practice page opens for a score */
  mode?: 'learn' | 'play';
  hands?: HandSel;
  /** inclusive, 0-based */
  fromMeasure?: number;
  toMeasure?: number;
  /** open without note names and key marking */
  aidsOff?: boolean;
  /** "new" blocks: the one new exercise of the day; a full run of it ticks the block */
  targetScoreId?: string;
  /** a directive keeps this piece in learn mode: progress does not switch the block to play mode */
  learnOnly?: boolean;
}

export interface DailyPlan {
  day: string;
  source: 'auto' | 'teacher';
  message: string;
  items: PlanItem[];
  /** explanations: why something is paused or blocked */
  notes?: string[];
}

const KIND_KEY = {
  warmup: 'kindWarmup', reading: 'kindReading', rhythm: 'kindRhythm', intervals: 'kindIntervals', sightread: 'kindSightread', ear: 'kindEar',
  piece: 'kindPiece', review: 'kindReview', new: 'kindNew', boss: 'kindBoss', extra: 'kindExtra',
} as const satisfies Record<PlanKind, keyof typeof planMsg.de>;

/** Name of a block category in `lang`. */
export function planKindLabel(kind: PlanKind, lang: Lang = 'de'): string {
  return translator(planMsg, lang)(KIND_KEY[kind]);
}

/** German labels (kept for older call sites); use `planKindLabel(kind, lang)`. */
export const PLAN_KIND_LABEL: Record<PlanKind, string> = {
  warmup: 'Aufwärmen', reading: 'Notenlesen', rhythm: 'Rhythmus', intervals: 'Intervalle', sightread: 'Blattspiel', ear: 'Gehör',
  piece: 'Aktuelles Stück', review: 'Wiederholung', new: 'Neues', boss: 'Herausforderung', extra: 'Zusatz',
};

export const MAX_PLAN_BLOCKS = 4;
export const MIN_BLOCK_MINUTES = 4;
/**
 * New exercises per day. The first two units consist of very short exercises: as long as everything that was
 * started is done cleanly, up to three of them come per day (two on the very first day), so that the first
 * song read from notation is reached within the first week. Later – and whenever something is still open –
 * it is one per day; a "faster" pace directive allows a second short one.
 */
export const EARLY_PHASE_UNITS = 2;
export const EARLY_NEW_PER_DAY = 3;
/** Exercises up to this many notes count as short. */
export const SHORT_EXERCISE_NOTES = 30;

/** Block category of each drill – the only place that maps a trainer to its plan kind. */
export const DRILL_PLAN_KIND = {
  noten: 'reading', rhythmus: 'rhythm', intervalle: 'intervals', blattspiel: 'sightread', gehoer: 'ear',
} as const satisfies Record<DrillKind, PlanKind>;

export type DrillPlanKind = (typeof DRILL_PLAN_KIND)[DrillKind];

/** The drill behind a plan kind, undefined for kinds that are not drills. */
export function drillOfPlanKind(kind: string): DrillKind | undefined {
  return (Object.keys(DRILL_PLAN_KIND) as DrillKind[]).find((d) => DRILL_PLAN_KIND[d] === kind);
}

const DRILL_KEYS = {
  noten: ['drillNotenTitle', 'drillNoten'], rhythmus: ['drillRhythmusTitle', 'drillRhythmus'], intervalle: ['drillIntervalleTitle', 'drillIntervalle'],
  blattspiel: ['drillBlattspielTitle', 'drillBlattspiel'], gehoer: ['drillGehoerTitle', 'drillGehoer'],
} as const satisfies Record<DrillKind, readonly [keyof typeof planMsg.de, keyof typeof planMsg.de]>;

/** Order in which the drills take turns; reading comes up most often. */
const DRILL_ROTATION: PlanDrillKind[] = ['noten', 'blattspiel', 'rhythmus', 'noten', 'gehoer', 'intervalle'];

/** The drills that may take turns today: only trainers whose first stage the completed lessons have opened. */
export function drillRotation(completedLessons: readonly string[]): DrillKind[] {
  const done = new Set(completedLessons);
  return DRILL_ROTATION.filter((k) => isDrillUnlocked(k, done));
}

/** How a score went recently (full runs in play mode); lets the plan react to performance. */
export interface RecentPerformance {
  runs: number;
  cleanRuns: number;
  /** different days with such runs */
  days: number;
}

/**
 * Explicit steering of the plan. Directives come from the learner model (shared/learner/rules.ts) and from the
 * teacher (table teacher_directives); `mergeDirectives` combines the two. Every directive carries the reason
 * that is shown to the learner ("Warum?").
 */
export type PlanDirective =
  /** work on this score today, optionally on a passage and one hand */
  | { type: 'focus'; scoreId: string; measures?: [from: number, to: number]; hands?: HandSel; reason: string }
  /** slower: new material waits earlier; faster: new material continues despite unfinished pieces */
  | { type: 'pace'; pace: 'slower' | 'normal' | 'faster'; reason: string }
  /** practise this score at this tempo instead of its ladder step */
  | { type: 'tempo'; scoreId: string; tempoPct: number; reason: string }
  /** practise this score in learn mode only (no metronome, no tempo), wherever the plan schedules it */
  | { type: 'learnOnly'; scoreId: string; reason: string }
  /** schedule this drill today, whatever the rotation says */
  | { type: 'drill'; drill: PlanDrillKind; reason: string }
  /** no new lesson material today */
  | { type: 'pauseNew'; reason: string };

/** What a directive steers: at most one directive per key takes effect. */
export function directiveKey(d: PlanDirective): string {
  return d.type === 'tempo' || d.type === 'learnOnly' ? `${d.type}:${d.scoreId}` : d.type;
}

/**
 * Rule directives plus the teacher's directives; on a conflict the teacher wins. A conflict is the same key
 * (one focus, one pace, one drill, one pause, one tempo and one learn-mode rule per piece) or a contradiction about new material
 * (the teacher's "faster" beats a rule's pause, the teacher's pause beats a rule's "faster").
 */
export function mergeDirectives(rules: PlanDirective[], teacher: PlanDirective[]): PlanDirective[] {
  const out = new Map<string, PlanDirective>();
  for (const d of teacher) if (!out.has(directiveKey(d))) out.set(directiveKey(d), d);
  const teacherPace = teacher.find((d): d is Extract<PlanDirective, { type: 'pace' }> => d.type === 'pace')?.pace;
  const teacherPause = teacher.some((d) => d.type === 'pauseNew');
  for (const d of rules) {
    if (out.has(directiveKey(d))) continue;
    if (d.type === 'pauseNew' && teacherPace === 'faster') continue;
    if (d.type === 'pace' && d.pace === 'faster' && teacherPause) continue;
    // the teacher's focus on a piece also decides its tempo
    if (d.type === 'tempo' && teacher.some((t) => t.type === 'focus' && t.scoreId === d.scoreId)) continue;
    out.set(directiveKey(d), d);
  }
  return [...out.values()];
}

export interface PlanInput {
  day: string;
  dailyMinutes: number;
  pieces: Record<string, PieceProgress>;
  completedLessons: string[];
  readingDue: number;
  bossId?: string | null;
  /** titles of scores that are not part of the curriculum (custom / teacher-assigned) */
  extraScores?: Record<string, string>;
  /** lessons whose text was opened at least once */
  openedLessons?: string[];
  /** full play-mode runs of the last days per score */
  recent?: Record<string, RecentPerformance>;
  directives?: PlanDirective[];
  /** language of all texts of the plan (default German, the reference) */
  lang?: Lang;
}

function dayNumber(day: string): number {
  return Math.abs(diffDays(day, '2024-01-01'));
}

export function currentLessonId(completedLessons: string[]): string | null {
  const done = new Set(completedLessons);
  return LESSONS.find((l) => !done.has(l.id))?.id ?? null;
}

/**
 * When a piece is finished for the plan: reading exercises are filed after one clean run with metronome,
 * technique after the 80 % step, pieces (and everything outside the curriculum) climb the whole ladder.
 */
export function pieceGoalMet(scoreId: string, p: PieceProgress | undefined): boolean {
  if (!p) return false;
  if (isLearnModeGoal(scoreId)) return p.stars >= 1;
  const kind = CURRICULUM_SCORES.get(scoreId)?.kind;
  if (isOneCleanRunKind(kind)) return p.bestCleanTempo >= LADDER[0];
  if (kind === 'technik') return p.stars >= 2;
  return ladderComplete(p);
}

/** Secure enough that it does not hold back new material. */
function secure(scoreId: string, p: PieceProgress): boolean {
  if (isLearnModeGoal(scoreId)) return p.stars >= 1;
  return isOneCleanRunKind(CURRICULUM_SCORES.get(scoreId)?.kind) ? p.bestCleanTempo >= LADDER[0] : p.stars >= 2;
}

/**
 * A lesson with exercises is complete when every exercise has a star and a clean run with metronome at 60 % or more;
 * for a piece whose goal is learn mode the star is enough.
 */
export function scoreReadyForLesson(scoreId: string, p: PieceProgress | undefined): boolean {
  return !!p && p.stars >= 1 && (isLearnModeGoal(scoreId) || p.bestCleanTempo >= LADDER[0]);
}

const WEAK_RATE = 0.3;
const STRONG_RATE = 0.85;

function cleanRate(r: RecentPerformance | undefined): number | null {
  return r && r.runs >= 4 ? r.cleanRuns / r.runs : null;
}

function isWeak(r: RecentPerformance | undefined): boolean {
  return !!r && r.runs >= 6 && r.days >= 2 && r.cleanRuns / r.runs < WEAK_RATE;
}

/** Instruction for a piece on its ladder, from the current progress. Recomputed after every attempt. */
export function pieceInstruction(scoreId: string, p: PieceProgress | undefined, recent?: RecentPerformance, lang: Lang = 'de'): string {
  const t = translator(planMsg, lang);
  if (isLearnModeGoal(scoreId)) return t('learnOnly');
  if (!p || !p.learnDone) return t('learnFirst');
  const tempo = ladderTempo(p);
  if (ladderComplete(p)) return p.stars >= 3 ? t('ladderDoneKept') : t('ladderDone');
  const kind = CURRICULUM_SCORES.get(scoreId)?.kind;
  if (isOneCleanRunKind(kind) && p.bestCleanTempo < LADDER[0]) return t(kind === 'lesestueck' ? 'oneCleanGoalReading' : 'oneCleanGoalExercise');
  const rate = cleanRate(recent);
  if (isWeak(recent)) {
    return t(recent!.cleanRuns === 0 ? 'weakNone' : 'weakFew', { tempo, clean: recent!.cleanRuns, runs: recent!.runs, back: p.ladderIdx > 0 ? t('weakStepBack') : '' });
  }
  const missing = Math.max(0, CLEAN_RUNS_PER_STEP - p.cleanStreak);
  const base = t('ladderStep', { tempo, missing });
  if (rate !== null && rate > STRONG_RATE) return `${base}${t('ladderStrong')}`;
  return `${base}${t('ladderLoop')}`;
}

interface Candidate extends Omit<PlanItem, 'minutes' | 'id' | 'done'> {
  weight: number;
  /** position in the session */
  order: number;
}

function rotate<T>(xs: T[], by: number): T[] {
  if (!xs.length) return xs;
  const k = by % xs.length;
  return [...xs.slice(k), ...xs.slice(0, k)];
}

export function generatePlan(input: PlanInput): DailyPlan {
  const { day, pieces } = input;
  const lang = input.lang ?? 'de';
  const t = translator(planMsg, lang);
  const q = (text: string) => quote(text, lang);
  const title = (scoreId: string, extra?: Record<string, string>) => scoreTitle(scoreId, lang, extra);
  const lessonName = (l: (typeof LESSONS)[number]) => lessonTitle(l, lang);
  const listOf = (ids: string[], extra?: Record<string, string>) => ({ list: ids.slice(0, 3).map((id) => q(title(id, extra))).join(', '), more: ids.length > 3 ? ' …' : '' });
  const minutes = Math.min(60, Math.max(10, input.dailyMinutes));
  const maxBlocks = Math.max(1, Math.min(MAX_PLAN_BLOCKS, Math.floor(minutes / MIN_BLOCK_MINUTES)));
  const done = new Set(input.completedLessons);
  const opened = new Set(input.openedLessons ?? []);
  const current = LESSONS.find((l) => !done.has(l.id)) ?? null;
  const currentIdx = current ? LESSONS.indexOf(current) : LESSONS.length - 1;
  const reached = new Set(LESSONS.slice(0, currentIdx + 1).flatMap((l) => l.scores));
  const reachedOrder = SCORE_ORDER.filter((id) => reached.has(id));
  const dn = dayNumber(day);
  const known = (id: string) => CURRICULUM_SCORES.has(id) || !!input.extraScores?.[id];
  const kindOf = (id: string) => CURRICULUM_SCORES.get(id)?.kind;
  const used = new Set<string>();
  const notes: string[] = [];

  const directives = input.directives ?? [];
  const focus = directives.find((d): d is Extract<PlanDirective, { type: 'focus' }> => d.type === 'focus' && known(d.scoreId));
  const pace = [...directives].reverse().find((d): d is Extract<PlanDirective, { type: 'pace' }> => d.type === 'pace');
  const pauseDir = directives.find((d): d is Extract<PlanDirective, { type: 'pauseNew' }> => d.type === 'pauseNew');
  const drillDir = directives.find((d): d is Extract<PlanDirective, { type: 'drill' }> => d.type === 'drill');
  const tempoDirs = new Map(directives.filter((d): d is Extract<PlanDirective, { type: 'tempo' }> => d.type === 'tempo').map((d) => [d.scoreId, d]));
  const learnDirs = new Map(directives.filter((d): d is Extract<PlanDirective, { type: 'learnOnly' }> => d.type === 'learnOnly').map((d) => [d.scoreId, d]));
  /** learn mode or tempo a directive asks for; learn mode wins, it has no tempo */
  const withPieceDirectives = (c: Candidate): Candidate => {
    const learn = c.ref.type === 'score' ? learnDirs.get(c.ref.id) : undefined;
    if (learn) {
      return {
        ...c, mode: 'learn', tempoPct: undefined, learnOnly: true, reason: c.reason ? `${c.reason} ${learn.reason}` : learn.reason,
        ...(c.kind === 'piece' && c.fromMeasure === undefined ? { instruction: t('learnOnly') } : {}),
      };
    }
    const tempo = c.ref.type === 'score' ? tempoDirs.get(c.ref.id) : undefined;
    if (!tempo) return c;
    const tempoPct = Math.min(150, Math.max(40, Math.round(tempo.tempoPct)));
    return {
      ...c, tempoPct, mode: 'play', reason: c.reason ? `${c.reason} ${tempo.reason}` : tempo.reason,
      ...(isLearnModeGoal(c.ref.id) && c.kind === 'piece' && c.fromMeasure === undefined ? { instruction: t('atTempo', { tempo: tempoPct }) } : {}),
    };
  };

  // ---- pieces that are started but not finished, most recently played first
  // (also pieces the learner opened ahead of the path: what was started is theirs)
  const started = [...SCORE_ORDER, ...Object.keys(input.extraScores ?? {})].filter((id) => (pieces[id]?.plays ?? 0) > 0 && !pieceGoalMet(id, pieces[id]));
  started.sort((a, b) => (pieces[b].lastPlayed ?? '').localeCompare(pieces[a].lastPlayed ?? ''));
  const unfinished = started.filter((id) => kindOf(id) !== 'technik');
  const backlog = unfinished.filter((id) => !secure(id, pieces[id]));

  let piece1 = focus?.scoreId ?? unfinished[0] ?? started[0];
  if (!piece1) {
    const t = [...tempoDirs.keys()].find((id) => known(id) && pieces[id]);
    if (t) piece1 = t;
  }
  const piece2 = unfinished.find((id) => id !== piece1);

  // ---- new material: one new exercise per day, paused when unfinished pieces pile up or the current one does not run
  const nextNew = current?.scores.find((s) => (pieces[s]?.plays ?? 0) === 0) ?? null;
  const backlogLimit = pace?.pace === 'slower' ? 2 : pace?.pace === 'faster' ? 5 : 3;
  let pauseReason: string | null = null;
  if (current) {
    if (pauseDir) pauseReason = pauseDir.reason;
    else if (piece1 && !isLearnModeGoal(piece1) && isWeak(input.recent?.[piece1])) {
      pauseReason = t('pauseWeak', { title: q(title(piece1, input.extraScores)) });
    } else if (backlog.length >= backlogLimit) {
      pauseReason = `${t('pauseBacklog', { n: backlog.length, ...listOf(backlog, input.extraScores) })}${pace?.pace === 'slower' ? ` ${pace.reason}` : ''}`;
    }
    if (!pauseReason && pace?.pace === 'faster' && backlog.length >= 3) notes.push(pace.reason);
  }
  if (pauseReason) notes.push(pauseReason);

  const cands: Candidate[] = [];
  let newCand: Candidate | null = null;
  if (current && !pauseReason) {
    const nextLesson = LESSONS[currentIdx + 1];
    if (!current.scores.length) {
      newCand = {
        kind: 'new', title: lessonName(current), ref: { type: 'lesson', id: current.id }, weight: 5, order: 1,
        instruction: t('theoryLesson'),
        reason: nextLesson ? t('nextLesson', { title: q(lessonName(nextLesson)) }) : undefined,
      };
    } else if (nextNew) {
      const k = current.scores.indexOf(nextNew) + 1;
      newCand = {
        kind: 'new', title: lessonName(current), ref: { type: 'lesson', id: current.id }, weight: 6, order: 1, targetScoreId: nextNew,
        instruction: t('newToday', {
          read: opened.has(current.id) ? '' : t('readLessonFirst'), title: q(title(nextNew)), count: current.scores.length > 1 ? t('countOf', { k, n: current.scores.length }) : '',
        }),
      };
      used.add(nextNew);
    }
  }
  // ---- more than one new exercise: only short ones, only while everything started so far is done cleanly
  const extraNew: Candidate[] = [];
  if (current && newCand?.targetScoreId && pace?.pace !== 'slower') {
    const unitN = (lessonUnit: string) => getUnit(lessonUnit)?.n ?? 99;
    const open = SCORE_ORDER.filter((id) => (pieces[id]?.plays ?? 0) > 0 && !scoreReadyForLesson(id, pieces[id])).length;
    const firstDay = !Object.keys(pieces).length;
    const early = unitN(current.unitId) <= EARLY_PHASE_UNITS && open === 0;
    const allowance = early ? (firstDay ? 2 : EARLY_NEW_PER_DAY) : pace?.pace === 'faster' && open <= 1 ? 2 : 1;
    const upcoming = LESSONS.slice(currentIdx).flatMap((l) => l.scores.map((sc) => ({ l, sc }))).filter((x) => (pieces[x.sc]?.plays ?? 0) === 0 && x.sc !== newCand!.targetScoreId);
    for (const { l, sc } of upcoming) {
      if (extraNew.length >= Math.min(allowance, maxBlocks) - 1) break;
      const notes = CURRICULUM_SCORES.get(sc)?.score.notes.length ?? 999;
      if (notes > SHORT_EXERCISE_NOTES || (early && unitN(l.unitId) > EARLY_PHASE_UNITS)) break;
      extraNew.push({
        kind: 'new', title: lessonName(l), ref: { type: 'lesson', id: l.id }, weight: 4, order: 1 + (extraNew.length + 1) * 0.01, targetScoreId: sc,
        instruction: t('thenNew', { read: l.id !== current.id && !opened.has(l.id) ? t('readLessonFirst') : '', title: q(title(sc)) }),
        reason: early ? t('earlyMore') : pace!.reason,
      });
      used.add(sc);
    }
  }
  // every exercise of the lesson is started, but the lesson is still open: say what is missing (this is not new material)
  if (current && current.scores.length && !nextNew) {
    if (!opened.has(current.id)) {
      newCand = {
        kind: 'new', title: lessonName(current), ref: { type: 'lesson', id: current.id }, weight: 4, order: 1,
        instruction: t('readLessonText'),
        reason: current.scores.every((s) => scoreReadyForLesson(s, pieces[s])) ? t('lessonClosesOnOpen') : undefined,
      };
    }
    const missing = current.scores.filter((s) => !scoreReadyForLesson(s, pieces[s]));
    if (missing.length) {
      notes.push(t(missing.every(isLearnModeGoal) ? 'lessonMissingLearn' : 'lessonMissing', { lesson: q(lessonName(current)), ...listOf(missing) }));
    }
  }

  // ---- current pieces
  const pieceCand = (id: string, second: boolean): Candidate => {
    const p = pieces[id];
    const play = !!p?.learnDone && !isLearnModeGoal(id);
    const c: Candidate = {
      kind: 'piece', title: title(id, input.extraScores), ref: { type: 'score', id }, weight: second ? 5 : 8, order: second ? 3.5 : 3,
      tempoPct: play ? ladderTempo(p) : undefined, mode: play ? 'play' : 'learn',
      instruction: pieceInstruction(id, p, input.recent?.[id], lang),
    };
    if (focus && focus.scoreId === id) {
      c.reason = focus.reason;
      if (focus.hands) c.hands = focus.hands;
      if (focus.measures) {
        c.fromMeasure = Math.max(0, Math.min(focus.measures[0], focus.measures[1]));
        c.toMeasure = Math.max(focus.measures[0], focus.measures[1]);
        const sc = CURRICULUM_SCORES.get(id)?.score;
        // measures of a directive are played measures; the text names them as printed in the music
        const range = sc ? measureRangeLabel(sc, c.fromMeasure, c.toMeasure, lang) : measureWord(c.fromMeasure + 1, c.toMeasure + 1, lang);
        c.instruction = t('focusLoop', { range, hand: focus.hands && focus.hands !== 'both' ? t(focus.hands === 'R' ? 'handRight' : 'handLeft') : '' });
      }
    }
    return withPieceDirectives(c);
  };
  const p1Cand = piece1 ? pieceCand(piece1, false) : null;
  if (piece1) used.add(piece1);
  const p2Cand = piece2 ? pieceCand(piece2, true) : null;
  if (piece2) used.add(piece2);

  // ---- drill of the day
  // (a requested drill respects the gating like the rotation does: a trainer whose lesson is still open is
  // left out, and the plan says why)
  const rotation = drillRotation(input.completedLessons);
  const drillLocked = !!drillDir && !isDrillUnlocked(drillDir.drill, done);
  if (drillDir && drillLocked) {
    const gate = nextLockedStage(drillDir.drill, done);
    notes.push(t('drillLocked', { title: q(drillTitle(drillDir.drill, lang)), gate: gate ? ` – ${gateText(gate, lang)}` : '', reason: drillDir.reason }));
  }
  const wanted = drillDir && !drillLocked ? drillDir : undefined;
  const drillKind: PlanDrillKind | null = wanted?.drill ?? (rotation.length ? rotation[dn % rotation.length] : null);
  let drillCand: Candidate | null = null;
  if (drillKind) {
    const [titleKey, instructionKey] = DRILL_KEYS[drillKind];
    drillCand = {
      kind: DRILL_PLAN_KIND[drillKind], title: t(titleKey), ref: { type: 'drill', id: drillKind }, weight: 4, order: 2, reason: wanted?.reason,
      instruction: drillKind === 'noten' && input.readingDue > 0 ? t('cardsDue', { n: input.readingDue }) : t(instructionKey),
    };
  }

  // ---- warm-up from the current technique topic (never the exercise that is new today)
  const currentScores = new Set(current?.scores ?? []);
  const technik = reachedOrder.filter((id) => kindOf(id) === 'technik' && (pieces[id]?.plays ?? 0) > 0 && !used.has(id) && !(currentScores.has(id) && !pieces[id]?.learnDone));
  const warmPool = technik.slice(-2);
  let warmCand: Candidate | null = null;
  if (warmPool.length) {
    const warm = warmPool[dn % warmPool.length];
    const p = pieces[warm];
    warmCand = withPieceDirectives({
      kind: 'warmup', title: title(warm), ref: { type: 'score', id: warm }, weight: 3, order: 0,
      tempoPct: p.learnDone ? ladderTempo(p) : undefined, mode: p.learnDone ? 'play' : 'learn',
      instruction: t('warmup'),
    });
  }

  // ---- spaced review: the session ends with something that works
  const reviewable = Object.entries(pieces).filter(([id, p]) => !used.has(id) && id !== warmCand?.ref.id && known(id) && p.stars >= 1);
  const due = reviewable.filter(([, p]) => p.reviewDue && p.reviewDue <= day).sort((a, b) => a[1].reviewDue!.localeCompare(b[1].reviewDue!));
  const old = reviewable.filter(([, p]) => !p.reviewDue && p.lastPlayed && diffDays(day, p.lastPlayed) >= 3).sort((a, b) => a[1].lastPlayed!.localeCompare(b[1].lastPlayed!));
  const reviewEntry = due[0] ?? old[0];
  let reviewCand: Candidate | null = null;
  if (reviewEntry) {
    const [id, p] = reviewEntry;
    const play = p.cleanRuns > 0 && !learnDirs.has(id);
    reviewCand = withPieceDirectives({
      kind: 'review', title: title(id, input.extraScores), ref: { type: 'score', id }, weight: 4, order: 5,
      tempoPct: play ? reviewTempo(p) : undefined, mode: play ? 'play' : 'learn', aidsOff: true,
      instruction: t('review', { how: play ? t('reviewAt', { tempo: reviewTempo(p) }) : t('reviewLearn') }),
      reason: due.length > 1 ? t('reviewsDue', { n: due.length }) : undefined,
    });
    used.add(id);
  }

  // ---- the self-chosen challenge: a small portion
  const boss = input.bossId;
  let bossCand: Candidate | null = null;
  if (boss && !used.has(boss) && boss !== warmCand?.ref.id && minutes >= 20 && known(boss)) {
    bossCand = {
      kind: 'boss', title: title(boss, input.extraScores), ref: { type: 'score', id: boss }, weight: 3, order: 4, mode: 'learn', hands: 'R', fromMeasure: 0, toMeasure: 3,
      instruction: t('boss'),
    };
  }

  // ---- choose at most four blocks: the core first, then the rest takes turns over the days
  // what a directive asks for explicitly comes first, so that a short day cannot cut it
  if (focus && p1Cand) cands.push(p1Cand);
  if (wanted && drillCand) cands.push(drillCand);
  if (newCand) cands.push(newCand, ...extraNew);
  if (!focus && p1Cand) cands.push(p1Cand);
  if (!newCand && p2Cand) cands.push(p2Cand);
  if (!wanted && drillCand) cands.push(drillCand);
  const rest = [reviewCand && due.length ? reviewCand : null, newCand ? p2Cand : null, bossCand, warmCand, reviewCand && !due.length ? reviewCand : null].filter((c): c is Candidate => !!c);
  cands.push(...rotate(rest, dn));
  const chosen = cands.slice(0, maxBlocks).sort((a, b) => a.order - b.order);

  // ---- minutes: proportional to the weights, never below the minimum, summing up to the daily time
  const totalWeight = chosen.reduce((s, c) => s + c.weight, 0) || 1;
  const spare = Math.max(0, minutes - chosen.length * MIN_BLOCK_MINUTES);
  const exact = chosen.map((c) => MIN_BLOCK_MINUTES + (spare * c.weight) / totalWeight);
  const mins = exact.map((x) => Math.floor(x));
  let left = minutes - mins.reduce((s, m) => s + m, 0);
  const byRemainder = exact.map((x, i) => ({ i, r: x - Math.floor(x) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of byRemainder) {
    if (left <= 0) break;
    mins[i]++;
    left--;
  }
  const items: PlanItem[] = chosen.map(({ weight: _w, order: _o, ...it }, i) => {
    const clean = Object.fromEntries(Object.entries(it).filter(([, v]) => v !== undefined)) as typeof it;
    return { ...clean, id: `${it.kind}-${i + 1}`, done: false, minutes: mins[i] };
  });

  let message: string;
  if (!Object.keys(pieces).length && !input.completedLessons.length) {
    message = t('msgWelcome');
  } else if (pauseReason && piece1) {
    message = t('msgConsolidate', { title: q(title(piece1, input.extraScores)) });
  } else if (newCand) {
    message = t('msgNew', { lesson: q(lessonName(current!)) });
  } else if (piece1) {
    message = t('msgFocus', { title: q(title(piece1, input.extraScores)) });
  } else {
    message = t('msgMixed');
  }
  return { day, source: 'auto', message, items, ...(notes.length ? { notes } : {}) };
}

/** After an attempt: bring the texts of an automatic plan up to date with the progress (the blocks themselves stay). */
export function refreshPlanTexts(plan: DailyPlan, input: Pick<PlanInput, 'pieces' | 'recent' | 'lang'>): boolean {
  if (plan.source !== 'auto') return false;
  let changed = false;
  for (const it of plan.items) {
    if (it.kind !== 'piece' || it.ref.type !== 'score' || it.fromMeasure !== undefined || it.learnOnly || isLearnModeGoal(it.ref.id)) continue;
    const p = input.pieces[it.ref.id];
    const instruction = pieceInstruction(it.ref.id, p, input.recent?.[it.ref.id], input.lang ?? 'de');
    const patch: Partial<PlanItem> = { instruction };
    if (!it.reason && p?.learnDone) {
      patch.tempoPct = ladderTempo(p);
      patch.mode = 'play';
    }
    for (const [k, v] of Object.entries(patch) as [keyof PlanItem, never][]) {
      if (it[k] !== v) {
        it[k] = v;
        changed = true;
      }
    }
  }
  return changed;
}

export interface PlanDoneContext {
  /** score attempts: the whole piece with all hands (default true) */
  full?: boolean;
  mode?: 'learn' | 'play';
}

/**
 * Mark matching plan items as done after an exercise or drill was finished.
 * Blocks for a whole piece need a full run (in play mode when the block asks for it); passages and the
 * challenge are done with any finished attempt; "new" is done with a full run of the day's new exercise.
 */
export function markPlanDone(plan: DailyPlan, ref: PlanRef, ctx: PlanDoneContext = {}): boolean {
  let changed = false;
  const full = ctx.full !== false;
  for (const it of plan.items) {
    if (it.done) continue;
    let hit = false;
    if (it.ref.type === ref.type && it.ref.id === ref.id) {
      if (ref.type !== 'score') hit = true;
      else if (it.kind === 'boss' || it.fromMeasure !== undefined || (it.hands !== undefined && it.hands !== 'both')) hit = true;
      else hit = full && (it.mode !== 'play' || ctx.mode === undefined || ctx.mode === 'play');
    } else if (ref.type === 'score' && it.kind === 'new' && it.targetScoreId === ref.id) {
      hit = full;
    }
    if (hit) {
      it.done = true;
      changed = true;
    }
  }
  return changed;
}


export interface MascotContext {
  day: string;
  firstVisit: boolean;
  /** no practice day before today exists yet */
  firstDay?: boolean;
  planDone: boolean;
  weekMet: boolean;
  /** the weekly goal was reached with today's practice */
  goalReachedToday?: boolean;
  practisedYesterday: boolean;
  practisedToday: boolean;
}

export function mascotLine(ctx: MascotContext, lang: Lang = 'de'): string {
  const lines = MASCOT_LINES[lang] ?? MASCOT_LINES.de;
  const pick = (arr: readonly string[]) => arr[dayNumber(ctx.day) % arr.length];
  if (ctx.goalReachedToday) return pick(lines.goal);
  if (ctx.planDone) return pick(lines.done);
  if (ctx.firstVisit || ctx.firstDay) return pick(lines.first);
  if (ctx.weekMet && !ctx.practisedToday) return pick(lines.streak);
  if (!ctx.practisedYesterday && !ctx.practisedToday) return pick(lines.rest);
  return pick(lines.normal);
}
