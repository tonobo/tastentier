// Data access and domain operations. Used by the HTTP routes and by the teacher tools.

import { CURRICULUM_SCORES, LESSONS, getLesson, lessonForScore } from '../shared/curriculum/index.js';
import { addDays, diffDays, weekStart } from '../shared/dates.js';
import { dynamicsReport, type DynamicsReport } from '../shared/engine/dynamics.js';
import { scoreAttempt } from '../shared/engine/attempt.js';
import { scoreEchoTurn } from '../shared/engine/echo.js';
import { SCORING_VERSION, type PlayResult } from '../shared/engine/play.js';
import { hintLimit, hintedEvents, lowErrorLimit, replayWait, type WaitResult } from '../shared/engine/wait.js';
import type { RawEvent } from '../shared/midi.js';
import { DEFAULT_LANG, isLang, type Lang } from '../shared/i18n/core.js';
import { MILESTONES, earnedMilestones, getMilestone, mascotStage, type MilestoneSnapshot } from '../shared/milestones.js';
import { parseScoreText, slug } from '../shared/parser.js';
import { generatePlan, markPlanDone, refreshPlanTexts, scoreReadyForLesson, type DailyPlan, type PlanDirective, type PlanDoneContext, type PlanInput, type PlanItem, type PlanRef } from '../shared/plan.js';
import { applyAttempt, emptyProgress, isGuidedScore, passageKey, stepBack, type AttemptAids, type PieceProgress, type ProgressEvent } from '../shared/progress.js';
import { writtenMeasureIndex } from '../shared/repeats.js';
import { buildEvents, isFullSelection, measureCount, measureStart, selectNotes, type HandSel, type Score } from '../shared/score.js';
import { DEFAULT_SETTINGS, mergeSettings, velocityOverride, mergeStats, type Settings, type UserStats } from '../shared/settings.js';
import {
  READING_DECK, classifyReadingError, dueCount, getReadingCard, isLearned, isScheduled, newCard, parseReadingCardId, personalFastMs, quality, reviewCard, unlockedStage,
  type CardState, type ErrorClass, type Review,
} from '../shared/srs.js';
import type { DrillKind } from '../shared/curriculum/types.js';
import { stageStatus } from '../shared/gating.js';
import { RHYTHM_LEVELS, RHYTHM_RUNS_TO_ADVANCE, generateRhythm, rhythmSignature } from '../shared/rhythm.js';
import { generateSightread, type SightreadParams } from '../shared/sightread.js';
import { computeStreak, type StreakInfo } from '../shared/streak.js';
import { insertAttemptNotes, insertAttemptPedals, noteRowsFromLearn, noteRowsFromPlay, pedalRowsFromPlay, recentPerformance, type AttemptNoteRow, type AttemptPedalRow } from './attemptStats.js';
import { inTx, tx, type Sql } from './db.js';
import { httpError } from './errors.js';
import { serverText } from './messages.js';
import { APP_TIME_ZONE } from './timeZone.js';

// per-note attempt data and the typed queries over it (problem measures, timing per hand, error classes …)
export * from './attemptStats.js';

export { HttpError, httpError } from './errors.js';

const J = (sql: Sql, v: unknown) => sql.json(v as never);

// ------------------------------------------------------------------ users

export interface UserRow {
  id: string;
  displayName: string;
  settings: Settings;
  stats: UserStats;
  createdAt: string;
}

export async function ensureUser(sql: Sql, id: string, name: string): Promise<void> {
  await sql`
    INSERT INTO users (id, display_name) VALUES (${id}, ${name})
    ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name WHERE users.display_name <> EXCLUDED.display_name`;
}

export async function getUser(sql: Sql, id: string): Promise<UserRow> {
  const [u] = await sql`SELECT id, display_name, settings, stats, created_at FROM users WHERE id = ${id}`;
  if (!u) throw httpError(404, 'not_found', 'userNotFound');
  const settings = mergeSettings(u.settings);
  // The gateway token usually has no name claim; then display_name is the opaque sub.
  const tokenName = u.display_name && u.display_name !== u.id ? u.display_name : '';
  return { id: u.id, displayName: settings.name || tokenName, settings, stats: mergeStats(u.stats), createdAt: new Date(u.created_at).toISOString() };
}

/**
 * Language for texts written for a user outside a request (background jobs, teacher tools) and for texts that are
 * stored: the language of the settings, else DEFAULT_LANG. Inside a request pass the request language as `lang`
 * (it also knows the Accept-Language header while the settings have no language yet).
 */
export async function userLang(sql: Sql, userId: string, lang?: Lang | null): Promise<Lang> {
  if (lang) return lang;
  const [u] = await sql`SELECT settings->>'language' AS language FROM users WHERE id = ${userId}`;
  return isLang(u?.language) ? u.language : DEFAULT_LANG;
}

/** The language stored in the settings; null while the learner has not chosen one. */
export async function settingsLanguage(sql: Sql, userId: string): Promise<Lang | null> {
  const [u] = await sql`SELECT settings->>'language' AS language FROM users WHERE id = ${userId}`;
  return isLang(u?.language) ? u.language : null;
}

export async function updateSettings(sql: Sql, userId: string, patch: Partial<Settings>): Promise<Settings> {
  const [u] = await sql`UPDATE users SET settings = settings || ${J(sql, patch)} WHERE id = ${userId} RETURNING settings`;
  return mergeSettings(u.settings);
}

async function patchStats(sql: Sql, userId: string, patch: Partial<UserStats>): Promise<void> {
  await sql`UPDATE users SET stats = stats || ${J(sql, patch)} WHERE id = ${userId}`;
}

/**
 * Serialise the recordings of one learner. Attempts and drills take this row lock first in their transaction, so
 * two of them never interleave their read-modify-write of `users.stats` and the plan, and never deadlock on the
 * rows they share (practice day, plan, user). NO KEY UPDATE: inserts that reference the user are not blocked.
 */
async function lockUser(sql: Sql, userId: string): Promise<void> {
  await sql`SELECT 1 FROM users WHERE id = ${userId} FOR NO KEY UPDATE`;
}

// ------------------------------------------------------------------ scores

export interface CustomScore {
  id: string;
  title: string;
  source: string;
  score: Score;
  origin: 'user' | 'teacher';
  note: string | null;
  createdAt: string;
}

export async function listCustomScores(sql: Sql, userId: string): Promise<CustomScore[]> {
  const rows = await sql`SELECT id, title, source, score, origin, note, created_at FROM custom_scores WHERE user_id = ${userId} ORDER BY created_at`;
  return rows.map((r) => ({ id: r.id, title: r.title, source: r.source, score: r.score as Score, origin: r.origin, note: r.note, createdAt: new Date(r.created_at).toISOString() }));
}

export async function resolveScore(sql: Sql, userId: string, scoreId: string): Promise<Score | null> {
  const cur = CURRICULUM_SCORES.get(scoreId);
  if (cur) return cur.score;
  const [row] = await sql`SELECT score FROM custom_scores WHERE user_id = ${userId} AND id = ${scoreId}`;
  return row ? (row.score as Score) : null;
}

export interface NewScoreInput {
  title: string;
  source: string;
  origin: 'user' | 'teacher';
  note?: string | null;
  tempo?: number;
  /** language of the stored licence line (default: the user's language) */
  lang?: Lang;
}

/** Parse, validate and store a score in the text format. Throws ScoreParseError on invalid input. */
export async function createCustomScore(sql: Sql, userId: string, input: NewScoreInput): Promise<CustomScore> {
  const prefix = input.origin === 'teacher' ? 'lehrer' : 'eigen';
  const base = `${prefix}-${slug(input.title) || 'stueck'}`;
  const lang = await userLang(sql, userId, input.lang);
  const parsed = parseScoreText(input.source, { title: input.title, tempo: input.tempo, license: serverText(lang, input.origin === 'teacher' ? 'licenseTeacher' : 'licenseOwn') });
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM custom_scores WHERE user_id = ${userId}`;
  if (n >= 500) throw httpError(400, 'limit', 'tooManyScores');
  for (let i = 0; i < 50; i++) {
    const id = i === 0 ? base : `${base}-${i + 1}`;
    if (CURRICULUM_SCORES.has(id)) continue;
    const score: Score = { ...parsed, id, title: input.title };
    const rows = await sql`
      INSERT INTO custom_scores (user_id, id, title, source, score, origin, note)
      VALUES (${userId}, ${id}, ${input.title}, ${input.source}, ${J(sql, score)}, ${input.origin}, ${input.note ?? null})
      ON CONFLICT DO NOTHING RETURNING created_at`;
    if (rows.length) {
      await checkMilestones(sql, userId);
      return { id, title: input.title, source: input.source, score, origin: input.origin, note: input.note ?? null, createdAt: new Date(rows[0].created_at).toISOString() };
    }
  }
  throw httpError(409, 'conflict', 'tooManyTitles');
}

export async function deleteCustomScore(sql: Sql, userId: string, id: string): Promise<boolean> {
  const rows = await sql`DELETE FROM custom_scores WHERE user_id = ${userId} AND id = ${id} RETURNING id`;
  if (rows.length) await sql`UPDATE users SET settings = settings || '{"bossId": null}'::jsonb WHERE id = ${userId} AND settings->>'bossId' = ${id}`;
  return rows.length > 0;
}

// ------------------------------------------------------------------ progress reads

export async function getPieces(sql: Sql, userId: string): Promise<Record<string, PieceProgress>> {
  const rows = await sql`SELECT score_id, data FROM piece_progress WHERE user_id = ${userId}`;
  const out: Record<string, PieceProgress> = {};
  for (const r of rows) out[r.score_id] = { ...emptyProgress(), ...(r.data as PieceProgress) };
  return out;
}

export interface LessonState {
  completedAt: string | null;
  /** the learner's local day of the completion (see completedDaySql) */
  completedDay: string | null;
  /** the lesson text was opened at least once */
  openedAt: string | null;
  checklist: number[];
}

export async function getLessons(sql: Sql, userId: string): Promise<Record<string, LessonState>> {
  const rows = await sql`
    SELECT lesson_id, completed_at, COALESCE(completed_day, (completed_at AT TIME ZONE ${APP_TIME_ZONE})::date) AS completed_day, opened_at, checklist
    FROM lesson_progress WHERE user_id = ${userId}`;
  const out: Record<string, LessonState> = {};
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  for (const r of rows) out[r.lesson_id] = { completedAt: iso(r.completed_at), completedDay: (r.completed_day as string | null) ?? null, openedAt: iso(r.opened_at), checklist: r.checklist as number[] };
  return out;
}

export async function getCards(sql: Sql, userId: string): Promise<Map<string, CardState>> {
  const rows = await sql`SELECT card_id, data FROM srs_cards WHERE user_id = ${userId}`;
  return new Map(rows.map((r) => [r.card_id as string, r.data as CardState]));
}

export async function getPracticeDays(sql: Sql, userId: string): Promise<{ day: string; seconds: number; sessions: number }[]> {
  const rows = await sql`SELECT day, seconds, sessions FROM practice_days WHERE user_id = ${userId} ORDER BY day`;
  return rows.map((r) => ({ day: r.day as string, seconds: r.seconds as number, sessions: r.sessions as number }));
}

/** The weekly goal that was valid in each week (key: Monday). */
export async function getWeekGoals(sql: Sql, userId: string): Promise<Record<string, number>> {
  const rows = await sql`SELECT week, goal FROM week_goals WHERE user_id = ${userId}`;
  return Object.fromEntries(rows.map((r) => [r.week as string, r.goal as number]));
}

/** Remember the goal of the running week; past weeks keep the goal they had. */
async function rememberWeekGoal(sql: Sql, userId: string, day: string, goal: number): Promise<void> {
  await sql`
    INSERT INTO week_goals (user_id, week, goal) VALUES (${userId}, ${weekStart(day)}, ${goal})
    ON CONFLICT (user_id, week) DO UPDATE SET goal = EXCLUDED.goal WHERE week_goals.goal <> EXCLUDED.goal`;
}

export interface MilestoneRow {
  id: string;
  title: string;
  description: string;
  awardedAt: string;
  source: string;
  note: string | null;
}

/** The table stores milestone ids; title and description are rendered in `lang` on every read. */
export async function getMilestones(sql: Sql, userId: string, lang?: Lang): Promise<MilestoneRow[]> {
  const l = await userLang(sql, userId, lang);
  const rows = await sql`SELECT milestone_id, awarded_at, source, note FROM milestones WHERE user_id = ${userId} ORDER BY awarded_at`;
  return rows.flatMap((r) => {
    const def = getMilestone(r.milestone_id, l);
    return def ? [{ id: def.id, title: def.title, description: def.description, awardedAt: new Date(r.awarded_at).toISOString(), source: r.source, note: r.note }] : [];
  });
}

/**
 * Practice-day accounting. `sessions` counts finished attempts and drills: a day is a practice day as soon as
 * one of them was finished. Time alone (reading a lesson, an aborted run) adds seconds but no session.
 */
async function addPracticeTime(sql: Sql, userId: string, day: string, ms: number, finished = true): Promise<void> {
  const seconds = Math.max(0, Math.min(1800, Math.round(ms / 1000)));
  const sessions = finished ? 1 : 0;
  await sql`
    INSERT INTO practice_days (user_id, day, seconds, sessions) VALUES (${userId}, ${day}, ${seconds}, ${sessions})
    ON CONFLICT (user_id, day) DO UPDATE SET seconds = practice_days.seconds + EXCLUDED.seconds, sessions = practice_days.sessions + EXCLUDED.sessions`;
}

/** Active time on lesson, trainer and practice pages that no attempt or drill reported (see web/lib/activeTime.ts). */
export async function addActiveTime(sql: Sql, userId: string, day: string, seconds: number): Promise<void> {
  await addPracticeTime(sql, userId, day, Math.max(0, Math.min(300, seconds)) * 1000, false);
}

// ------------------------------------------------------------------ milestones

async function snapshot(sql: Sql, userId: string, today: string): Promise<MilestoneSnapshot> {
  const user = await getUser(sql, userId);
  const [pieces, lessons, cards, days, [{ attempts }], [{ custom }]] = await Promise.all([
    getPieces(sql, userId),
    getLessons(sql, userId),
    getCards(sql, userId),
    getPracticeDays(sql, userId),
    sql`SELECT count(*)::int AS attempts FROM attempts WHERE user_id = ${userId}`,
    sql`SELECT count(*)::int AS custom FROM custom_scores WHERE user_id = ${userId} AND origin = 'user'`,
  ]);
  const streak = computeStreak(days, user.settings.weeklyGoal, today, { weekGoals: await getWeekGoals(sql, userId) });
  const learned = (clef: string) => READING_DECK.filter((c) => c.clef === clef && isLearned(cards.get(c.id))).length;
  return {
    attempts,
    pieces,
    completedLessons: Object.entries(lessons).filter(([, l]) => l.completedAt).map(([id]) => id),
    readingBestStreak: user.stats.readingBestStreak,
    readingLearnedTreble: learned('treble'),
    readingLearnedBass: learned('bass'),
    rhythmClean: user.stats.rhythmClean,
    dynamicsShown: user.stats.dynamicsShown,
    weekGoalMet: streak.thisWeekMet,
    weekStreak: streak.bestWeekStreak,
    calibrated: !!user.settings.calibratedAt,
    customScores: custom,
    bossId: user.settings.bossId,
  };
}

async function latestDay(sql: Sql, userId: string): Promise<string> {
  const [r] = await sql`SELECT max(day) AS day FROM practice_days WHERE user_id = ${userId}`;
  return (r?.day as string | null) ?? new Date().toISOString().slice(0, 10);
}

/** Award every milestone the data supports. Returns the newly awarded ones. */
export async function checkMilestones(sql: Sql, userId: string, today?: string, lang?: Lang): Promise<MilestoneRow[]> {
  const snap = await snapshot(sql, userId, today ?? (await latestDay(sql, userId)));
  const earned = earnedMilestones(snap);
  if (!earned.length) return [];
  const rows = await sql`
    INSERT INTO milestones (user_id, milestone_id, source)
    SELECT ${userId}, x, 'auto' FROM unnest(${earned}::text[]) AS x
    ON CONFLICT DO NOTHING RETURNING milestone_id, awarded_at`;
  if (!rows.length) return [];
  const l = await userLang(sql, userId, lang);
  return rows.map((r) => {
    const def = getMilestone(r.milestone_id, l)!;
    return { id: def.id, title: def.title, description: def.description, awardedAt: new Date(r.awarded_at).toISOString(), source: 'auto', note: null };
  });
}

export async function awardMilestone(sql: Sql, userId: string, id: string, source: string, note?: string): Promise<{ awarded: boolean }> {
  if (!getMilestone(id)) throw httpError(400, 'unknown_milestone', 'unknownMilestone', { id });
  const rows = await sql`
    INSERT INTO milestones (user_id, milestone_id, source, note) VALUES (${userId}, ${id}, ${source}, ${note ?? null})
    ON CONFLICT DO NOTHING RETURNING milestone_id`;
  return { awarded: rows.length > 0 };
}

// ------------------------------------------------------------------ plan

function rowToPlan(r: Record<string, unknown>): DailyPlan {
  const notes = (r.notes as string[] | null) ?? [];
  return { day: r.day as string, source: r.source as 'auto' | 'teacher', message: r.message as string, items: r.items as PlanItem[], ...(notes.length ? { notes } : {}) };
}

/** Days of practice history the plan looks at for "how is this piece going". */
export const PLAN_RECENT_DAYS = 7;

/**
 * Everything the pure plan generator needs. `directives` come from the adaptive layer (server/adaptive.ts:
 * rules of the learner model merged with the teacher's directives).
 */
export async function planInput(sql: Sql, userId: string, day: string, directives: PlanDirective[] = [], lang?: Lang): Promise<PlanInput> {
  const user = await getUser(sql, userId);
  const [pieces, lessons, cards, custom, recent] = await Promise.all([
    getPieces(sql, userId), getLessons(sql, userId), getCards(sql, userId), listCustomScores(sql, userId), recentPerformance(sql, userId, { today: day, days: PLAN_RECENT_DAYS }),
  ]);
  return {
    day,
    dailyMinutes: user.settings.dailyMinutes,
    pieces,
    completedLessons: Object.entries(lessons).filter(([, l]) => l.completedAt).map(([id]) => id),
    openedLessons: Object.entries(lessons).filter(([, l]) => l.openedAt || l.completedAt).map(([id]) => id),
    readingDue: dueCount(cards, new Date()),
    bossId: user.settings.bossId,
    extraScores: Object.fromEntries(custom.map((c) => [c.id, c.title])),
    recent,
    directives,
    // plan texts are stored: they are written in the learner's language at creation
    lang: lang ?? user.settings.language ?? DEFAULT_LANG,
  };
}

/** `forUpdate` (inside a transaction): lock the row, for a read-modify-write of the plan. */
export async function getPlan(sql: Sql, userId: string, day: string, forUpdate = false): Promise<DailyPlan | null> {
  const [row] = forUpdate
    ? await sql`SELECT day, source, message, items, notes FROM daily_plans WHERE user_id = ${userId} AND day = ${day} FOR UPDATE`
    : await sql`SELECT day, source, message, items, notes FROM daily_plans WHERE user_id = ${userId} AND day = ${day}`;
  return row ? rowToPlan(row) : null;
}

export async function savePlan(sql: Sql, userId: string, plan: DailyPlan): Promise<DailyPlan> {
  await sql`
    INSERT INTO daily_plans (user_id, day, source, message, items, notes) VALUES (${userId}, ${plan.day}, ${plan.source}, ${plan.message}, ${J(sql, plan.items)}, ${J(sql, plan.notes ?? [])})
    ON CONFLICT (user_id, day) DO UPDATE SET source = EXCLUDED.source, message = EXCLUDED.message, items = EXCLUDED.items, notes = EXCLUDED.notes, updated_at = now()`;
  return plan;
}

/**
 * Today's plan; generated deterministically when neither the teacher nor an earlier call created one.
 * `directives` is asked only when a plan has to be generated (see server/adaptive.ts).
 */
export async function getOrCreatePlan(sql: Sql, userId: string, day: string, directives?: () => Promise<PlanDirective[]>, lang?: Lang): Promise<DailyPlan> {
  const existing = await getPlan(sql, userId, day);
  if (existing) return existing;
  const plan = generatePlan(await planInput(sql, userId, day, directives ? await directives() : [], lang));
  await sql`
    INSERT INTO daily_plans (user_id, day, source, message, items, notes) VALUES (${userId}, ${day}, 'auto', ${plan.message}, ${J(sql, plan.items)}, ${J(sql, plan.notes ?? [])})
    ON CONFLICT DO NOTHING`;
  return (await getPlan(sql, userId, day)) ?? plan;
}

export async function regeneratePlan(sql: Sql, userId: string, day: string, directives: PlanDirective[] = [], lang?: Lang): Promise<DailyPlan> {
  return savePlan(sql, userId, generatePlan(await planInput(sql, userId, day, directives, lang)));
}

export async function setPlanItemDone(sql: Sql, userId: string, day: string, itemId: string, done: boolean): Promise<DailyPlan> {
  return inTx(sql, async (t) => {
    const plan = await getPlan(t, userId, day, true);
    if (!plan) throw httpError(404, 'not_found', 'noPlanForDay');
    const item = plan.items.find((i) => i.id === itemId);
    if (!item) throw httpError(404, 'not_found', 'planItemNotFound');
    item.done = done;
    return savePlan(t, userId, plan);
  });
}

async function markPlan(sql: Sql, userId: string, day: string, ref: PlanRef, ctx: PlanDoneContext = {}, refresh?: Pick<PlanInput, 'pieces' | 'recent'>, lang?: Lang): Promise<void> {
  // the row lock keeps a tick and a plan written at the same moment (teacher, regenerate) from overwriting each other
  await inTx(sql, async (t) => {
    const plan = await getPlan(t, userId, day, true);
    if (!plan) return;
    const marked = markPlanDone(plan, ref, ctx);
    // the texts of an automatic plan follow the progress ("2 saubere Durchläufe fehlen" must not outlive them)
    const refreshed = refresh ? refreshPlanTexts(plan, { ...refresh, lang: await userLang(t, userId, lang) }) : false;
    if (marked || refreshed) await savePlan(t, userId, plan);
  });
}

// ------------------------------------------------------------------ lessons

export async function setLesson(sql: Sql, userId: string, lessonId: string, patch: { completed?: boolean; checklist?: number[]; opened?: boolean }, day?: string): Promise<LessonState> {
  const lesson = getLesson(lessonId);
  if (!lesson) throw httpError(404, 'not_found', 'lessonNotFound');
  await sql`INSERT INTO lesson_progress (user_id, lesson_id) VALUES (${userId}, ${lessonId}) ON CONFLICT DO NOTHING`;
  if (patch.opened || patch.completed === true) {
    const first = await sql`UPDATE lesson_progress SET opened_at = now() WHERE user_id = ${userId} AND lesson_id = ${lessonId} AND opened_at IS NULL RETURNING lesson_id`;
    // a lesson whose exercises are already done completes itself the moment its text is opened
    if (first.length && patch.completed === undefined && lesson.scores.length) {
      const done = await autoCompleteLesson(sql, userId, lesson.scores[0], await getPieces(sql, userId), day ?? (await latestDay(sql, userId)));
      if (done) await checkMilestones(sql, userId, day);
    }
  }
  if (patch.checklist) await sql`UPDATE lesson_progress SET checklist = ${J(sql, patch.checklist)} WHERE user_id = ${userId} AND lesson_id = ${lessonId}`;
  if (patch.completed === true) {
    await sql`
      UPDATE lesson_progress SET completed_at = now(), completed_day = ${day ?? null}
      WHERE user_id = ${userId} AND lesson_id = ${lessonId} AND completed_at IS NULL`;
    if (day) await markPlan(sql, userId, day, { type: 'lesson', id: lessonId });
    await checkMilestones(sql, userId, day);
  } else if (patch.completed === false) {
    await sql`UPDATE lesson_progress SET completed_at = NULL, completed_day = NULL WHERE user_id = ${userId} AND lesson_id = ${lessonId}`;
  }
  return (await getLessons(sql, userId))[lessonId];
}

/**
 * A lesson with exercises completes itself by skill: every exercise has a star AND a clean run with metronome
 * at 60 % or more (the learn-mode star for a piece whose goal is learn mode) – and the lesson text was opened at least once. Skipping by hand stays possible (setLesson).
 */
async function autoCompleteLesson(sql: Sql, userId: string, scoreId: string, pieces: Record<string, PieceProgress>, day: string): Promise<string | null> {
  const lesson = lessonForScore(scoreId);
  if (!lesson || !lesson.scores.every((s) => scoreReadyForLesson(s, pieces[s]))) return null;
  const rows = await sql`
    UPDATE lesson_progress SET completed_at = now(), completed_day = ${day}
    WHERE user_id = ${userId} AND lesson_id = ${lesson.id} AND completed_at IS NULL AND opened_at IS NOT NULL
    RETURNING lesson_id`;
  if (!rows.length) return null;
  await markPlan(sql, userId, day, { type: 'lesson', id: lesson.id });
  return lesson.id;
}

// ------------------------------------------------------------------ attempts

export interface AttemptInput {
  /** language of the texts in the answer (new milestones); default: the user's language */
  lang?: Lang;
  clientId: string;
  scoreId: string;
  mode: 'learn' | 'play';
  hands: HandSel;
  fromMeasure: number;
  toMeasure: number;
  tempoPct: number;
  bpm: number;
  durationMs: number;
  day: string;
  events: RawEvent[];
  /** which aids were visible; missing fields count as "off" */
  aids?: Partial<AttemptAids>;
  /** input latency the client already subtracted from the event times */
  latencyMs?: number;
  /** learn mode only: the summary computed by the client */
  learn?: Pick<WaitResult, 'totalEvents' | 'totalNotes' | 'wrongNotes' | 'wrongByMeasure' | 'troubleNotes' | 'durationMs' | 'lowError' | 'accuracy'> & {
    finished: boolean;
    /** indices of the events for which the key marking appeared (used when the event log cannot be replayed) */
    hintEvents?: number[];
  };
}

export type LearnResult = WaitResult & { finished: boolean; hintsShown: number; hintLimit: number; hintsOk: boolean };

export interface AttemptOutcome {
  attemptId: string;
  duplicate: boolean;
  result: PlayResult | LearnResult;
  dynamics: DynamicsReport | null;
  clean: boolean;
  full: boolean;
  aids: AttemptAids;
  progress: PieceProgress;
  events: ProgressEvent[];
  newMilestones: MilestoneRow[];
  lessonCompleted: string | null;
}

export async function recordAttempt(sql: Sql, userId: string, input: AttemptInput): Promise<AttemptOutcome> {
  const score = await resolveScore(sql, userId, input.scoreId);
  if (!score) throw httpError(404, 'not_found', 'scoreNotFound');
  const measures = measureCount(score);
  if (input.fromMeasure > input.toMeasure || input.toMeasure >= measures) throw httpError(400, 'validation', 'invalidMeasureRange');
  const sel = { hands: input.hands, fromMeasure: input.fromMeasure, toMeasure: input.toMeasure };
  const full = isFullSelection(score, sel);
  const guided = isGuidedScore(input.scoreId);
  const aids: AttemptAids = {
    noteNames: !!input.aids?.noteNames, keyHighlight: input.mode === 'learn' && !!input.aids?.keyHighlight, metronome: input.mode === 'play' && input.aids?.metronome !== false,
    hintsShown: 0, hintDelayMs: input.mode === 'learn' && input.aids?.keyHighlight ? Math.max(0, input.aids?.hintDelayMs ?? 0) : null,
  };

  let result: AttemptOutcome['result'];
  let clean: boolean;
  let finished = true;
  let hintsOk = true;
  let dynamics: DynamicsReport | null = null;
  let noteRows: AttemptNoteRow[];
  let pedalRows: AttemptPedalRow[] = [];
  if (input.mode === 'play') {
    const settings = score.dynamics?.length || score.pedals?.length ? (await getUser(sql, userId)).settings : null;
    // the pedal counts when the run contains pedal messages, or always/never by the instrument profile
    const r = scoreAttempt(score, input, input.events, { pedal: settings?.pedalMode });
    result = r;
    clean = r.clean;
    // without touch response (instrument profile, or every note with one velocity) the dynamics are "nicht messbar", not failed
    dynamics = score.dynamics?.length ? dynamicsReport(score, r.notes, { velocity: velocityOverride(settings!) }) : null;
    noteRows = noteRowsFromPlay(r, (m) => writtenMeasureIndex(score, m));
    pedalRows = pedalRowsFromPlay(r, (m) => writtenMeasureIndex(score, m));
  } else {
    if (!input.learn) throw httpError(400, 'validation', 'learnSummaryMissing');
    const events = buildEvents(score, sel);
    const expectedNotes = selectNotes(score, sel).length;
    // The event log is replayed on the server: per-event details (wrong keys, time per grip, hints) do not depend on the client.
    const replay = input.events.length ? replayWait(events, input.events, { pedals: score.pedals }) : null;
    let learn: WaitResult & { finished: boolean };
    let hinted: number[];
    if (replay && (replay.finished || !input.learn.finished)) {
      learn = replay;
      hinted = hintedEvents(replay, aids.hintDelayMs);
    } else {
      const done = input.learn.finished && input.learn.totalNotes === expectedNotes;
      learn = { mode: 'learn', wrongByEvent: [], ...input.learn, finished: done, lowError: done && input.learn.lowError && input.learn.wrongNotes <= lowErrorLimit(expectedNotes) };
      hinted = aids.keyHighlight ? (aids.hintDelayMs === 0 ? events.map((_, i) => i) : (input.learn.hintEvents ?? []).filter((i) => i < events.length)) : [];
    }
    finished = learn.finished;
    aids.hintsShown = hinted.length;
    const limit = hintLimit(events.length);
    hintsOk = guided || hinted.length <= limit;
    const { hintEvents: _h, ...summary } = learn as typeof learn & { hintEvents?: number[] };
    result = { ...summary, lowError: finished && learn.lowError, hintsShown: hinted.length, hintLimit: limit, hintsOk };
    clean = finished && learn.lowError;
    noteRows = noteRowsFromLearn(events, { wrongByEvent: learn.wrongByEvent, wrongPitches: learn.wrongPitches, eventMs: learn.eventMs }, hinted, (m) => measureStart(score, m), (m) => writtenMeasureIndex(score, m));
  }
  const passage = full ? null : passageKey(input.hands, input.fromMeasure, input.toMeasure);
  const play = result.mode === 'play' ? result : null;

  // One transaction for everything the attempt changes: the attempt, its notes, the piece's progress, the practice
  // day, the plan tick, the lesson and the milestones. A failure leaves nothing behind, so a retry with the same
  // clientId records it completely; a retry of a committed attempt is answered as a duplicate.
  const outcome = await tx(sql, async (t) => {
    await lockUser(t, userId);
    const inserted = await t`
      INSERT INTO attempts (user_id, client_id, score_id, mode, hands, from_measure, to_measure, full_run, tempo_pct, bpm, clean, accuracy, timing_score, duration_ms, day, result, events,
                            scoring_version, finished, passage, target_bpm, latency_ms, aids, hints_shown, chord_spread_ms, bias_r_ms, spread_r_ms, bias_l_ms, spread_l_ms)
      VALUES (${userId}, ${input.clientId}, ${input.scoreId}, ${input.mode}, ${input.hands}, ${input.fromMeasure}, ${input.toMeasure}, ${full},
              ${Math.round(input.tempoPct)}, ${input.bpm}, ${clean}, ${result.accuracy}, ${play ? play.timingScore : null},
              ${Math.round(input.durationMs)}, ${input.day}, ${J(t, result)}, ${J(t, input.events)},
              ${SCORING_VERSION}, ${finished}, ${passage}, ${score.tempo}, ${input.latencyMs ?? null}, ${J(t, aids)}, ${input.mode === 'learn' ? aids.hintsShown : null},
              ${play?.chordSpread?.mean ?? null}, ${play?.byHand.R?.meanDelta ?? null}, ${play?.byHand.R?.stdDelta ?? null}, ${play?.byHand.L?.meanDelta ?? null}, ${play?.byHand.L?.stdDelta ?? null})
      ON CONFLICT (user_id, client_id) DO NOTHING RETURNING id`;
    if (!inserted.length) {
      const [old] = await t`SELECT id, result FROM attempts WHERE user_id = ${userId} AND client_id = ${input.clientId}`;
      const [pp] = await t`SELECT data FROM piece_progress WHERE user_id = ${userId} AND score_id = ${input.scoreId}`;
      return { attemptId: String(old.id), duplicate: true, progress: { ...emptyProgress(), ...(pp?.data as PieceProgress | undefined) }, events: [] as ProgressEvent[], newMilestones: [] as MilestoneRow[], lessonCompleted: null as string | null };
    }
    const attemptId = String(inserted[0].id);
    await insertAttemptNotes(t, { attemptId, userId, scoreId: input.scoreId, day: input.day, mode: input.mode }, noteRows);
    await insertAttemptPedals(t, { attemptId, userId, scoreId: input.scoreId, day: input.day, mode: input.mode }, pedalRows);
    await t`INSERT INTO piece_progress (user_id, score_id, data) VALUES (${userId}, ${input.scoreId}, ${J(t, emptyProgress())}) ON CONFLICT DO NOTHING`;
    const [row] = await t`SELECT data FROM piece_progress WHERE user_id = ${userId} AND score_id = ${input.scoreId} FOR UPDATE`;
    const applied = applyAttempt({ ...emptyProgress(), ...(row.data as PieceProgress) }, {
      mode: input.mode, full, tempoPct: input.tempoPct, clean, day: input.day, finished, aids: { noteNames: aids.noteNames }, hintsOk, passage: passage ?? undefined,
    });
    await t`UPDATE piece_progress SET data = ${J(t, applied.progress)}, updated_at = now() WHERE user_id = ${userId} AND score_id = ${input.scoreId}`;

    // a practice day counts as soon as one run was finished; an aborted learn run only adds its time
    await addPracticeTime(t, userId, input.day, input.durationMs, finished);
    if (dynamics?.contrast) await patchStats(t, userId, { dynamicsShown: true });
    const pieces = await getPieces(t, userId);
    const recent = await recentPerformance(t, userId, { today: input.day, days: PLAN_RECENT_DAYS });
    if (finished) await markPlan(t, userId, input.day, { type: 'score', id: input.scoreId }, { full, mode: input.mode }, { pieces, recent }, input.lang);
    const lessonCompleted = await autoCompleteLesson(t, userId, input.scoreId, pieces, input.day);
    const newMilestones = await checkMilestones(t, userId, input.day, input.lang);
    return { attemptId, duplicate: false, progress: applied.progress, events: applied.events, newMilestones, lessonCompleted };
  });

  return { ...outcome, result, dynamics, clean, full, aids };
}

/** "One step back" on the tempo ladder, offered after many unclean runs on one step. Stars are kept. */
export async function stepBackPiece(sql: Sql, userId: string, scoreId: string, day?: string, lang?: Lang): Promise<PieceProgress> {
  return tx(sql, async (t) => {
    const [row] = await t`SELECT data FROM piece_progress WHERE user_id = ${userId} AND score_id = ${scoreId} FOR UPDATE`;
    if (!row) throw httpError(404, 'not_found', 'noProgressYet');
    const next = stepBack({ ...emptyProgress(), ...(row.data as PieceProgress) });
    await t`UPDATE piece_progress SET data = ${J(t, next)}, updated_at = now() WHERE user_id = ${userId} AND score_id = ${scoreId}`;
    if (day) {
      const plan = await getPlan(t, userId, day, true);
      if (plan && refreshPlanTexts(plan, { pieces: { [scoreId]: next }, lang: await userLang(t, userId, lang) })) await savePlan(t, userId, plan);
    }
    return next;
  });
}

export interface AttemptListItem {
  id: string;
  scoreId: string;
  mode: 'learn' | 'play';
  hands: HandSel;
  fromMeasure: number;
  toMeasure: number;
  full: boolean;
  tempoPct: number;
  bpm: number;
  clean: boolean;
  accuracy: number | null;
  timingScore: number | null;
  durationMs: number;
  day: string;
  createdAt: string;
  scoringVersion: number;
  finished: boolean;
  passage: string | null;
  targetBpm: number | null;
  latencyMs: number | null;
  aids: Partial<AttemptAids>;
  chordSpreadMs: number | null;
  /** timing bias and spread per hand in ms (play mode) */
  timing: { R: { biasMs: number | null; spreadMs: number | null }; L: { biasMs: number | null; spreadMs: number | null } };
}

function attemptItem(r: Record<string, unknown>): AttemptListItem {
  return {
    id: String(r.id), scoreId: r.score_id as string, mode: r.mode as 'learn' | 'play', hands: r.hands as HandSel, fromMeasure: r.from_measure as number,
    toMeasure: r.to_measure as number, full: r.full_run as boolean, tempoPct: r.tempo_pct as number, bpm: r.bpm as number, clean: r.clean as boolean,
    accuracy: r.accuracy as number | null, timingScore: r.timing_score as number | null, durationMs: r.duration_ms as number, day: r.day as string,
    createdAt: new Date(r.created_at as string).toISOString(),
    scoringVersion: r.scoring_version as number, finished: r.finished as boolean, passage: r.passage as string | null, targetBpm: r.target_bpm as number | null,
    latencyMs: r.latency_ms as number | null, aids: (r.aids ?? {}) as Partial<AttemptAids>, chordSpreadMs: r.chord_spread_ms as number | null,
    timing: {
      R: { biasMs: r.bias_r_ms as number | null, spreadMs: r.spread_r_ms as number | null },
      L: { biasMs: r.bias_l_ms as number | null, spreadMs: r.spread_l_ms as number | null },
    },
  };
}

export async function listAttempts(sql: Sql, userId: string, opts: { scoreId?: string; sinceDay?: string; limit?: number }): Promise<AttemptListItem[]> {
  const limit = Math.min(200, opts.limit ?? 30);
  const rows = await sql`
    SELECT id, score_id, mode, hands, from_measure, to_measure, full_run, tempo_pct, bpm, clean, accuracy, timing_score, duration_ms, day, created_at,
           scoring_version, finished, passage, target_bpm, latency_ms, aids, chord_spread_ms, bias_r_ms, spread_r_ms, bias_l_ms, spread_l_ms
    FROM attempts WHERE user_id = ${userId}
      ${opts.scoreId ? sql`AND score_id = ${opts.scoreId}` : sql``}
      ${opts.sinceDay ? sql`AND day >= ${opts.sinceDay}` : sql``}
    ORDER BY created_at DESC, id DESC LIMIT ${limit}`;
  return rows.map(attemptItem);
}

export async function getAttempt(sql: Sql, userId: string, id: string): Promise<(AttemptListItem & { result: unknown; events: RawEvent[] }) | null> {
  if (!/^\d+$/.test(id)) return null;
  const [r] = await sql`SELECT * FROM attempts WHERE user_id = ${userId} AND id = ${id}`;
  return r ? { ...attemptItem(r), result: r.result, events: r.events as RawEvent[] } : null;
}

// ------------------------------------------------------------------ echo runs ("Vor- und Nachspielen")

export interface EchoRunInput {
  lang?: Lang;
  clientId: string;
  scoreId: string;
  hands: HandSel;
  fromMeasure: number;
  toMeasure: number;
  chunkBars: number;
  tempoPct: number;
  bpm: number;
  durationMs: number;
  day: string;
  completed: boolean;
  latencyMs?: number;
  chunks: { from: number; to: number; tries: number; right: boolean }[];
  /** the learner's keys of the final pass, ms from the selection's first beat, latency already subtracted */
  finalEvents?: RawEvent[];
}

export interface EchoRunOutcome {
  id: string;
  duplicate: boolean;
  /** the final pass as the server scored it (null: not reached) */
  final: { right: boolean; result: PlayResult } | null;
}

export interface EchoRunItem {
  id: string;
  scoreId: string;
  hands: HandSel;
  fromMeasure: number;
  toMeasure: number;
  chunkBars: number;
  tempoPct: number;
  durationMs: number;
  day: string;
  completed: boolean;
  chunks: EchoRunInput['chunks'];
  finalRight: boolean | null;
  createdAt: string;
}

/**
 * An echo run: stored on its own (table echo_runs), never as an attempt – so the tempo ladder, the stars, the clean
 * streaks, the passages, the learner model and the plan stay exactly as they were. Its time counts as practice time;
 * a run that reached its end counts as a practice session of the day. The final pass is scored again here.
 */
export async function recordEchoRun(sql: Sql, userId: string, input: EchoRunInput): Promise<EchoRunOutcome> {
  const score = await resolveScore(sql, userId, input.scoreId);
  if (!score) throw httpError(404, 'not_found', 'scoreNotFound');
  if (input.fromMeasure > input.toMeasure || input.toMeasure >= measureCount(score)) throw httpError(400, 'validation', 'invalidMeasureRange');
  const chunks = input.chunks.filter((c) => c.from >= input.fromMeasure && c.to <= input.toMeasure && c.from <= c.to);
  let final: EchoRunOutcome['final'] = null;
  if (input.finalEvents) {
    const r = scoreEchoTurn(score, { hands: input.hands, from: input.fromMeasure, to: input.toMeasure, bpm: input.bpm }, input.finalEvents);
    final = { right: r.right, result: r.play };
  }
  return tx(sql, async (t) => {
    await lockUser(t, userId);
    const inserted = await t`
      INSERT INTO echo_runs (user_id, client_id, score_id, hands, from_measure, to_measure, chunk_bars, tempo_pct, bpm, duration_ms, day, completed, chunks,
                             final_right, final_result, final_events, latency_ms)
      VALUES (${userId}, ${input.clientId}, ${input.scoreId}, ${input.hands}, ${input.fromMeasure}, ${input.toMeasure}, ${input.chunkBars}, ${Math.round(input.tempoPct)},
              ${input.bpm}, ${Math.round(input.durationMs)}, ${input.day}, ${input.completed}, ${J(t, chunks)},
              ${final ? final.right : null}, ${final ? J(t, final.result) : null}, ${input.finalEvents ? J(t, input.finalEvents) : null}, ${input.latencyMs ?? null})
      ON CONFLICT (user_id, client_id) DO NOTHING RETURNING id`;
    if (!inserted.length) {
      const [old] = await t`SELECT id FROM echo_runs WHERE user_id = ${userId} AND client_id = ${input.clientId}`;
      return { id: String(old.id), duplicate: true, final };
    }
    await addPracticeTime(t, userId, input.day, input.durationMs, input.completed);
    return { id: String(inserted[0].id), duplicate: false, final };
  });
}

export async function listEchoRuns(sql: Sql, userId: string, opts: { scoreId?: string; limit?: number }): Promise<EchoRunItem[]> {
  const rows = await sql`
    SELECT id, score_id, hands, from_measure, to_measure, chunk_bars, tempo_pct, duration_ms, day, completed, chunks, final_right, created_at
    FROM echo_runs WHERE user_id = ${userId} ${opts.scoreId ? sql`AND score_id = ${opts.scoreId}` : sql``}
    ORDER BY created_at DESC, id DESC LIMIT ${Math.min(200, opts.limit ?? 20)}`;
  return rows.map((r) => ({
    id: String(r.id), scoreId: r.score_id as string, hands: r.hands as HandSel, fromMeasure: r.from_measure as number, toMeasure: r.to_measure as number,
    chunkBars: r.chunk_bars as number, tempoPct: r.tempo_pct as number, durationMs: r.duration_ms as number, day: r.day as string, completed: r.completed as boolean,
    chunks: r.chunks as EchoRunInput['chunks'], finalRight: r.final_right as boolean | null, createdAt: new Date(r.created_at as string).toISOString(),
  }));
}

// ------------------------------------------------------------------ drills

export interface DrillItemInput {
  /** stable id of the question, e.g. "int:3:t:m", "akk:G7:b", "mel:60-62-64", "dm:moll:57" */
  itemId: string;
  /** statistics bucket, e.g. "int:3", "akk:G7", "melodie:3", "dur-moll" */
  group?: string;
  correct: boolean;
  rtMs?: number;
  clef?: 'treble' | 'bass';
  stage?: number;
  expected?: number;
  answered?: number;
  /** epoch ms of the answer */
  at?: number;
  detail?: Record<string, unknown>;
}

/** A metronome-driven run (rhythm pattern or sight-reading line): the server rebuilds the generated score and scores the raw events itself. */
export interface DrillRunInput {
  /** rhythm: level and seed of the pattern */
  level?: number;
  seed?: number;
  /** rhythm: false when the same pattern was repeated ("Nochmal") */
  firstTry?: boolean;
  /** sight-reading: the generator parameters */
  params?: SightreadParams;
  /** [timeMs relative to beat 0, kind, a, b], latency already subtracted */
  events: RawEvent[];
}

export interface DrillInput {
  /** language of the texts in the answer (new milestones); default: the user's language */
  lang?: Lang;
  clientId: string;
  kind: DrillKind;
  day: string;
  durationMs: number;
  total: number;
  correct: number;
  /** noten */
  reviews?: Review[];
  /** intervalle, gehoer */
  items?: DrillItemInput[];
  /** rhythmus, blattspiel */
  run?: DrillRunInput;
  detail?: Record<string, unknown>;
}

export interface DrillOutcome {
  duplicate: boolean;
  readingStreak: number;
  readingBestStreak: number;
  /** highest rhythm level reached by practice (not capped by lessons) */
  rhythmLevel: number;
  /** different clean first-sight patterns on that level so far */
  rhythmCleanAtLevel: number;
  rhythmLevelUp: boolean;
  /** highest reading stage reached by practice (not capped by lessons) */
  unlockedStage: number;
  /** authoritative result of a rhythm or sight-reading run */
  result: PlayResult | null;
  newMilestones: MilestoneRow[];
}

interface ItemRow {
  itemId: string;
  group: string | null;
  clef: string | null;
  stage: number | null;
  correct: boolean;
  firstTry: boolean | null;
  expected: number | null;
  answered: number | null;
  errorClass: string | null;
  rtMs: number | null;
  wasDue: boolean | null;
  detail: Record<string, unknown>;
  at: Date;
  onsets?: { idx: number; beat: number; dur: number; pitch: number; hand: string; judgment: string; delta: number | null; heldRatio: number | null }[];
}

async function insertItems(t: Sql, userId: string, sessionId: string, kind: DrillKind, day: string, items: ItemRow[]): Promise<void> {
  for (let seq = 0; seq < items.length; seq++) {
    const it = items[seq];
    const [row] = await t`
      INSERT INTO trainer_items (user_id, session_id, kind, seq, item_id, item_group, clef, stage, correct, first_try, expected, answered, error_class, rt_ms, was_due, detail, day, at)
      VALUES (${userId}, ${sessionId}, ${kind}, ${seq}, ${it.itemId}, ${it.group}, ${it.clef}, ${it.stage}, ${it.correct}, ${it.firstTry}, ${it.expected}, ${it.answered},
              ${it.errorClass}, ${it.rtMs === null ? null : Math.round(it.rtMs)}, ${it.wasDue}, ${J(t, it.detail)}, ${day}, ${it.at})
      RETURNING id`;
    for (const o of it.onsets ?? []) {
      await t`
        INSERT INTO trainer_onsets (item_id, user_id, kind, idx, beat, dur, pitch, hand, judgment, delta_ms, held_ratio)
        VALUES (${row.id}, ${userId}, ${kind}, ${o.idx}, ${o.beat}, ${o.dur}, ${o.pitch}, ${o.hand}, ${o.judgment}, ${o.delta}, ${o.heldRatio})`;
    }
  }
}

function runOnsets(score: Score, r: PlayResult): NonNullable<ItemRow['onsets']> {
  return r.notes.map((n) => ({
    idx: n.idx, beat: score.notes[n.idx].start, dur: score.notes[n.idx].dur, pitch: n.pitch, hand: n.hand, judgment: n.judgment,
    delta: n.delta ?? null, heldRatio: n.heldRatio ?? null,
  }));
}

function runDetail(r: PlayResult): Record<string, unknown> {
  return {
    totalNotes: r.totalNotes, counts: r.counts, wrongNotes: r.wrongNotes, early: r.early, late: r.late, accuracy: r.accuracy, timingScore: r.timingScore,
    goodShare: r.goodShare, meanDelta: r.meanDelta, stdDelta: r.stdDelta, tendency: r.tendency, shortReleases: r.shortReleases, extras: r.extras.slice(0, 40),
  };
}

const clampAt = (at: number | undefined, now: number) => new Date(at === undefined || !Number.isFinite(at) ? now : Math.min(now, Math.max(now - 12 * 3_600_000, at)));

export async function recordDrill(sql: Sql, userId: string, input: DrillInput): Promise<DrillOutcome> {
  const nowMs = Date.now();
  const reviews = input.kind === 'noten' ? (input.reviews ?? []).filter((r) => parseReadingCardId(r.cardId)) : [];
  let total = input.total;
  let correct = Math.min(input.correct, input.total);
  let avgRt: number | null = null;
  let result: PlayResult | null = null;
  const detail: Record<string, unknown> = { ...(input.detail ?? {}) };
  const items: ItemRow[] = [];

  // rhythm: the pattern is rebuilt from level and seed and scored here
  let rhythm: { level: number; signature: string; clean: boolean; firstTry: boolean } | null = null;
  if (input.kind === 'rhythmus' && input.run && input.run.seed !== undefined && input.run.level !== undefined) {
    const level = Math.max(0, Math.min(RHYTHM_LEVELS.length - 1, Math.round(input.run.level)));
    const score = generateRhythm(level, input.run.seed);
    result = scoreAttempt(score, { hands: 'both', fromMeasure: 0, toMeasure: measureCount(score) - 1, bpm: score.tempo }, input.run.events, { ignorePitch: true });
    const signature = rhythmSignature(score);
    const firstTry = input.run.firstTry !== false;
    rhythm = { level, signature, clean: result.clean, firstTry };
    total = 1;
    correct = result.clean ? 1 : 0;
    Object.assign(detail, { level, seed: input.run.seed, pattern: signature, firstTry, clean: result.clean, timing: result.timingScore, tendency: result.tendency, meanDelta: result.meanDelta });
    items.push({
      itemId: signature, group: `stufe:${level}`, clef: null, stage: level, correct: result.clean, firstTry, expected: null, answered: null, errorClass: null, rtMs: null, wasDue: null,
      detail: { seed: input.run.seed, tempo: score.tempo, timeSig: score.timeSig, ...runDetail(result) }, at: new Date(nowMs), onsets: runOnsets(score, result),
    });
  }

  if (input.kind === 'blattspiel' && input.run?.params) {
    const params = input.run.params;
    const score = generateSightread(params);
    result = scoreAttempt(score, { hands: 'both', fromMeasure: 0, toMeasure: measureCount(score) - 1, bpm: score.tempo }, input.run.events);
    total = result.totalNotes;
    correct = result.totalNotes - result.counts.verpasst;
    Object.assign(detail, { seed: params.seed, hands: params.hands, difficulty: params.difficulty, clean: result.clean, accuracy: result.accuracy, timing: result.timingScore, tendency: result.tendency });
    items.push({
      itemId: `blatt:${params.seed}`, group: `hand:${params.hands}`, clef: null, stage: params.difficulty, correct: result.clean, firstTry: true, expected: null, answered: null, errorClass: null,
      rtMs: null, wasDue: null, detail: { params, tempo: score.tempo, notes: score.notes.map((n) => [n.pitch, n.start, n.dur, n.hand]), ...runDetail(result) }, at: new Date(nowMs), onsets: runOnsets(score, result),
    });
  }

  if ((input.kind === 'intervalle' || input.kind === 'gehoer') && input.items?.length) {
    for (const it of input.items) {
      items.push({
        itemId: it.itemId, group: it.group ?? null, clef: it.clef ?? null, stage: it.stage ?? null, correct: it.correct, firstTry: null, expected: it.expected ?? null,
        answered: it.answered ?? null, errorClass: null, rtMs: it.rtMs ?? null, wasDue: null, detail: it.detail ?? {}, at: clampAt(it.at, nowMs),
      });
    }
    total = items.length;
    correct = items.filter((i) => i.correct).length;
    const rts = items.filter((i) => i.correct && i.rtMs !== null).map((i) => i.rtMs!);
    avgRt = rts.length ? Math.round(rts.reduce((s, x) => s + x, 0) / rts.length) : null;
  }

  if (input.kind === 'noten') {
    total = reviews.length;
    correct = reviews.filter((r) => r.correct).length;
    const rts = reviews.filter((r) => r.correct).map((r) => r.rtMs);
    avgRt = rts.length ? Math.round(rts.reduce((s, x) => s + x, 0) / rts.length) : null;
  }

  // One transaction for the session, its items, the SRS cards, the stats, the practice day, the plan tick and the
  // milestones: a failure leaves nothing behind, so a retry with the same clientId records the round completely
  // (and a retry of a committed round is answered as a duplicate, without touching the cards twice).
  return tx(sql, async (t) => {
    // also serialises the read-modify-write of users.stats below against other recordings of this learner
    await lockUser(t, userId);
    const inserted = await t`
      INSERT INTO drill_sessions (user_id, client_id, kind, day, duration_ms, total, correct, avg_rt_ms, detail)
      VALUES (${userId}, ${input.clientId}, ${input.kind}, ${input.day}, ${Math.round(input.durationMs)}, ${total}, ${correct}, ${avgRt}, ${J(t, detail)})
      ON CONFLICT (user_id, client_id) DO NOTHING RETURNING id`;
    const user = await getUser(t, userId);
    const stats = { ...user.stats };
    if (!inserted.length) {
      return {
        duplicate: true, readingStreak: stats.readingStreak, readingBestStreak: stats.readingBestStreak, rhythmLevel: stats.rhythmLevel, rhythmCleanAtLevel: stats.rhythmCleanPatterns.length,
        rhythmLevelUp: false, unlockedStage: unlockedStage(await getCards(t, userId), stats.readingStage), result: null, newMilestones: [],
      };
    }
    const sessionId = String(inserted[0].id);

    if (input.kind === 'noten' && reviews.length) {
      const rows = await t`SELECT card_id, data FROM srs_cards WHERE user_id = ${userId} FOR UPDATE`;
      const cards = new Map<string, CardState>(rows.map((r) => [r.card_id as string, r.data as CardState]));
      // the personal speed threshold is fixed for the whole round
      const fastMs = personalFastMs(cards.values());
      const touched = new Set<string>();
      let last = 0;
      for (const r of reviews) {
        // each review carries the time of the answer; without it all reviews share "now", and only
        // the first sighting of a card in this round can be a scheduled one
        const at = new Date(Math.max(last, clampAt(r.at, nowMs).getTime()));
        last = at.getTime();
        const parsed = parseReadingCardId(r.cardId)!;
        const before = cards.get(r.cardId) ?? newCard(r.cardId, at);
        const wasDue = isScheduled(before, at);
        cards.set(r.cardId, reviewCard(before, r, at, { fastMs }));
        touched.add(r.cardId);
        stats.readingStreak = r.correct ? stats.readingStreak + 1 : 0;
        stats.readingBestStreak = Math.max(stats.readingBestStreak, stats.readingStreak);
        const answered = !r.correct && r.answered !== undefined ? r.answered : null;
        items.push({
          itemId: r.cardId, group: null, clef: parsed.clef, stage: getReadingCard(r.cardId)?.stage ?? null, correct: r.correct, firstTry: null, expected: parsed.pitch, answered,
          errorClass: answered === null ? null : classifyReadingError(parsed.clef, parsed.pitch, answered), rtMs: r.rtMs, wasDue,
          detail: { quality: quality(r.correct, r.rtMs, fastMs), fastMs, intervalDays: before.intervalDays, reps: before.reps }, at,
        });
      }
      for (const id of touched) {
        const c = cards.get(id)!;
        await t`
          INSERT INTO srs_cards (user_id, card_id, data, due) VALUES (${userId}, ${id}, ${J(t, c)}, ${c.due})
          ON CONFLICT (user_id, card_id) DO UPDATE SET data = EXCLUDED.data, due = EXCLUDED.due`;
      }
      await insertItems(t, userId, sessionId, 'noten', input.day, items);
      // stages never close again: keep the high-water mark
      stats.readingStage = unlockedStage(cards, stats.readingStage);
      await patchStats(t, userId, { readingStreak: stats.readingStreak, readingBestStreak: stats.readingBestStreak, readingStage: stats.readingStage });
    } else if (items.length) {
      await insertItems(t, userId, sessionId, input.kind, input.day, items);
    }

    let rhythmLevelUp = false;
    if (rhythm) {
      if (rhythm.clean) stats.rhythmClean = true;
      // the next level opens after three *different* patterns, each tapped cleanly at first sight
      if (rhythm.clean && rhythm.firstTry && rhythm.level === stats.rhythmLevel && !stats.rhythmCleanPatterns.includes(rhythm.signature)) {
        stats.rhythmCleanPatterns = [...stats.rhythmCleanPatterns, rhythm.signature];
        if (stats.rhythmCleanPatterns.length >= RHYTHM_RUNS_TO_ADVANCE && stats.rhythmLevel < RHYTHM_LEVELS.length - 1) {
          stats.rhythmLevel++;
          stats.rhythmCleanPatterns = [];
          rhythmLevelUp = true;
        }
      }
      stats.rhythmCleanAtLevel = stats.rhythmCleanPatterns.length;
      await patchStats(t, userId, { rhythmClean: stats.rhythmClean, rhythmLevel: stats.rhythmLevel, rhythmCleanAtLevel: stats.rhythmCleanAtLevel, rhythmCleanPatterns: stats.rhythmCleanPatterns });
    }

    await addPracticeTime(t, userId, input.day, input.durationMs);
    await markPlan(t, userId, input.day, { type: 'drill', id: input.kind });
    const newMilestones = await checkMilestones(t, userId, input.day, input.lang);
    return {
      duplicate: false, readingStreak: stats.readingStreak, readingBestStreak: stats.readingBestStreak, rhythmLevel: stats.rhythmLevel, rhythmCleanAtLevel: stats.rhythmCleanPatterns.length,
      rhythmLevelUp, unlockedStage: stats.readingStage, result, newMilestones,
    };
  });
}

// ------------------------------------------------------------------ trainer data for the adaptive layer

export interface TrainerItem {
  id: string;
  sessionId: string;
  kind: DrillKind;
  seq: number;
  itemId: string;
  group: string | null;
  clef: 'treble' | 'bass' | null;
  stage: number | null;
  correct: boolean;
  firstTry: boolean | null;
  expected: number | null;
  answered: number | null;
  errorClass: ErrorClass | null;
  rtMs: number | null;
  wasDue: boolean | null;
  detail: Record<string, unknown>;
  day: string;
  at: string;
}

export interface TrainerQuery {
  /** only items from this local day on (YYYY-MM-DD) */
  sinceDay?: string;
  limit?: number;
}

const num = (x: unknown): number | null => (x === null || x === undefined ? null : Math.round(Number(x) * 10) / 10);
const since = (sql: Sql, q: TrainerQuery, col = 'day') => (q.sinceDay ? sql`AND ${sql(col)} >= ${q.sinceDay}` : sql``);

/** Raw trainer items, newest first. */
export async function listTrainerItems(sql: Sql, userId: string, q: TrainerQuery & { kind?: DrillKind; itemId?: string } = {}): Promise<TrainerItem[]> {
  const rows = await sql`
    SELECT * FROM trainer_items WHERE user_id = ${userId}
      ${q.kind ? sql`AND kind = ${q.kind}` : sql``} ${q.itemId ? sql`AND item_id = ${q.itemId}` : sql``} ${since(sql, q)}
    ORDER BY at DESC, id DESC LIMIT ${Math.min(2000, q.limit ?? 200)}`;
  return rows.map((r) => ({
    id: String(r.id), sessionId: String(r.session_id), kind: r.kind as DrillKind, seq: r.seq as number, itemId: r.item_id as string, group: r.item_group as string | null,
    clef: r.clef as TrainerItem['clef'], stage: r.stage as number | null, correct: r.correct as boolean, firstTry: r.first_try as boolean | null, expected: r.expected as number | null,
    answered: r.answered as number | null, errorClass: r.error_class as ErrorClass | null, rtMs: r.rt_ms as number | null, wasDue: r.was_due as boolean | null,
    detail: r.detail as Record<string, unknown>, day: r.day as string, at: new Date(r.at as string).toISOString(),
  }));
}

export interface WeakNote {
  cardId: string;
  clef: 'treble' | 'bass';
  pitch: number;
  seen: number;
  correct: number;
  accuracy: number;
  /** median response time of the correct answers */
  medianRtMs: number | null;
  /** what was played instead, most frequent first */
  confusions: { answered: number; count: number; errorClass: ErrorClass }[];
}

/** Reading cards ordered from weakest to strongest (accuracy, number of misses, then speed), with their confusion partners. */
export async function getWeakNotes(sql: Sql, userId: string, q: TrainerQuery & { minSeen?: number } = {}): Promise<WeakNote[]> {
  const [rows, conf] = await Promise.all([
    sql`
      SELECT item_id, clef, expected, count(*)::int AS seen, (count(*) FILTER (WHERE correct))::int AS correct,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY rt_ms) FILTER (WHERE correct) AS median_rt
      FROM trainer_items WHERE user_id = ${userId} AND kind = 'noten' ${since(sql, q)}
      GROUP BY item_id, clef, expected HAVING count(*) >= ${q.minSeen ?? 2}`,
    sql`
      SELECT item_id, answered, error_class, count(*)::int AS n
      FROM trainer_items WHERE user_id = ${userId} AND kind = 'noten' AND NOT correct AND answered IS NOT NULL ${since(sql, q)}
      GROUP BY item_id, answered, error_class ORDER BY n DESC, answered`,
  ]);
  const byCard = new Map<string, WeakNote['confusions']>();
  for (const c of conf) {
    const list = byCard.get(c.item_id as string) ?? [];
    list.push({ answered: c.answered as number, count: c.n as number, errorClass: c.error_class as ErrorClass });
    byCard.set(c.item_id as string, list);
  }
  return rows
    .map((r) => ({
      cardId: r.item_id as string, clef: r.clef as 'treble' | 'bass', pitch: r.expected as number, seen: r.seen as number, correct: r.correct as number,
      accuracy: Math.round(((r.correct as number) / (r.seen as number)) * 1000) / 1000, medianRtMs: r.median_rt === null ? null : Math.round(Number(r.median_rt)),
      confusions: byCard.get(r.item_id as string) ?? [],
    }))
    .sort((a, b) => a.accuracy - b.accuracy || b.seen - b.correct - (a.seen - a.correct) || (b.medianRtMs ?? 0) - (a.medianRtMs ?? 0) || a.cardId.localeCompare(b.cardId))
    .slice(0, q.limit ?? 10);
}

export interface RtTrendPoint {
  day: string;
  clef: 'treble' | 'bass';
  answers: number;
  accuracy: number;
  /** median response time of the correct answers */
  medianRtMs: number | null;
  /** share of scheduled (due) reviews among the answers */
  dueShare: number;
}

/** Note-reading speed and accuracy per day and clef, oldest first. */
export async function getResponseTimeTrend(sql: Sql, userId: string, q: TrainerQuery = {}): Promise<RtTrendPoint[]> {
  const rows = await sql`
    SELECT day, clef, count(*)::int AS n, avg(correct::int) AS acc, avg(COALESCE(was_due, false)::int) AS due_share,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY rt_ms) FILTER (WHERE correct) AS median_rt
    FROM trainer_items WHERE user_id = ${userId} AND kind = 'noten' AND clef IS NOT NULL ${since(sql, q)}
    GROUP BY day, clef ORDER BY day, clef`;
  return rows.map((r) => ({
    day: r.day as string, clef: r.clef as 'treble' | 'bass', answers: r.n as number, accuracy: Math.round(Number(r.acc) * 1000) / 1000,
    medianRtMs: r.median_rt === null ? null : Math.round(Number(r.median_rt)), dueShare: Math.round(Number(r.due_share) * 1000) / 1000,
  }));
}

export interface ErrorClassStat {
  clef: 'treble' | 'bass';
  errorClass: ErrorClass;
  count: number;
}

/** How the wrong answers of the reading trainer are distributed over error classes. */
export async function getReadingErrorClasses(sql: Sql, userId: string, q: TrainerQuery = {}): Promise<ErrorClassStat[]> {
  const rows = await sql`
    SELECT clef, error_class, count(*)::int AS n FROM trainer_items
    WHERE user_id = ${userId} AND kind = 'noten' AND NOT correct AND error_class IS NOT NULL ${since(sql, q)}
    GROUP BY clef, error_class ORDER BY n DESC, clef, error_class`;
  return rows.map((r) => ({ clef: r.clef as 'treble' | 'bass', errorClass: r.error_class as ErrorClass, count: r.n as number }));
}

export interface RhythmWeakness {
  /** signed mean deviation over all matched onsets (+ = dragging) */
  meanDeltaMs: number | null;
  levels: { level: number; runs: number; clean: number; firstTryClean: number; meanDeltaMs: number | null; meanAbsDeltaMs: number | null }[];
  /** per written note length in quarter notes: where the timing is off or notes are missed */
  noteValues: { dur: number; onsets: number; missed: number; meanDeltaMs: number | null; meanAbsDeltaMs: number | null }[];
  /** patterns that were not clean most often, weakest first */
  patterns: { patternId: string; level: number; runs: number; clean: number; meanAbsDeltaMs: number | null; lastDay: string }[];
}

/** Rhythm trainer: timing per level, per note value and per pattern. */
export async function getRhythmWeakness(sql: Sql, userId: string, q: TrainerQuery = {}): Promise<RhythmWeakness> {
  const sinceItems = q.sinceDay ? sql`AND i.day >= ${q.sinceDay}` : sql``;
  const [[all], levels, values, patterns] = await Promise.all([
    sql`SELECT avg(o.delta_ms) AS mean FROM trainer_onsets o JOIN trainer_items i ON i.id = o.item_id WHERE i.user_id = ${userId} AND i.kind = 'rhythmus' ${sinceItems}`,
    sql`
      SELECT i.stage, count(DISTINCT i.id)::int AS runs, (count(DISTINCT i.id) FILTER (WHERE i.correct))::int AS clean,
             (count(DISTINCT i.id) FILTER (WHERE i.correct AND i.first_try))::int AS first_clean, avg(o.delta_ms) AS mean, avg(abs(o.delta_ms)) AS mean_abs
      FROM trainer_items i LEFT JOIN trainer_onsets o ON o.item_id = i.id
      WHERE i.user_id = ${userId} AND i.kind = 'rhythmus' ${sinceItems} GROUP BY i.stage ORDER BY i.stage`,
    sql`
      SELECT o.dur, count(*)::int AS n, (count(*) FILTER (WHERE o.judgment = 'verpasst'))::int AS missed, avg(o.delta_ms) AS mean, avg(abs(o.delta_ms)) AS mean_abs
      FROM trainer_onsets o JOIN trainer_items i ON i.id = o.item_id
      WHERE i.user_id = ${userId} AND i.kind = 'rhythmus' ${sinceItems} GROUP BY o.dur ORDER BY o.dur`,
    sql`
      SELECT i.item_id, max(i.stage) AS stage, count(DISTINCT i.id)::int AS runs, (count(DISTINCT i.id) FILTER (WHERE i.correct))::int AS clean,
             avg(abs(o.delta_ms)) AS mean_abs, max(i.day) AS last_day
      FROM trainer_items i LEFT JOIN trainer_onsets o ON o.item_id = i.id
      WHERE i.user_id = ${userId} AND i.kind = 'rhythmus' ${sinceItems}
      GROUP BY i.item_id
      ORDER BY (count(DISTINCT i.id) FILTER (WHERE i.correct))::float8 / count(DISTINCT i.id), avg(abs(o.delta_ms)) DESC NULLS LAST, i.item_id
      LIMIT ${q.limit ?? 10}`,
  ]);
  return {
    meanDeltaMs: num(all?.mean),
    levels: levels.map((r) => ({ level: r.stage as number, runs: r.runs as number, clean: r.clean as number, firstTryClean: r.first_clean as number, meanDeltaMs: num(r.mean), meanAbsDeltaMs: num(r.mean_abs) })),
    noteValues: values.map((r) => ({ dur: Number(r.dur), onsets: r.n as number, missed: r.missed as number, meanDeltaMs: num(r.mean), meanAbsDeltaMs: num(r.mean_abs) })),
    patterns: patterns.map((r) => ({ patternId: r.item_id as string, level: r.stage as number, runs: r.runs as number, clean: r.clean as number, meanAbsDeltaMs: num(r.mean_abs), lastDay: r.last_day as string })),
  };
}

export interface ItemGroupStat {
  /** statistics bucket, e.g. "int:3", "akk:G7", "melodie:4", "dur-moll" */
  group: string;
  seen: number;
  correct: number;
  accuracy: number;
  medianRtMs: number | null;
}

/** Interval/chord questions or ear-training tasks per bucket, weakest first. */
export async function getItemGroupStats(sql: Sql, userId: string, kind: 'intervalle' | 'gehoer', q: TrainerQuery = {}): Promise<ItemGroupStat[]> {
  const rows = await sql`
    SELECT COALESCE(item_group, item_id) AS grp, count(*)::int AS seen, (count(*) FILTER (WHERE correct))::int AS correct,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY rt_ms) FILTER (WHERE correct AND rt_ms IS NOT NULL) AS median_rt
    FROM trainer_items WHERE user_id = ${userId} AND kind = ${kind} ${since(sql, q)}
    GROUP BY 1 ORDER BY (count(*) FILTER (WHERE correct))::float8 / count(*), 1`;
  return rows.map((r) => ({
    group: r.grp as string, seen: r.seen as number, correct: r.correct as number, accuracy: Math.round(((r.correct as number) / (r.seen as number)) * 1000) / 1000,
    medianRtMs: r.median_rt === null ? null : Math.round(Number(r.median_rt)),
  }));
}

export interface SightreadStats {
  lines: { day: string; seed: number; hands: string; difficulty: number | null; clean: boolean; accuracy: number | null; timing: number | null; wrongNotes: number | null }[];
  /** per written pitch and hand: how often it was missed and how the timing was */
  notes: { pitch: number; hand: string; onsets: number; missed: number; meanDeltaMs: number | null }[];
}

/** Sight-reading: the recent lines and the pitches that get missed. */
export async function getSightreadStats(sql: Sql, userId: string, q: TrainerQuery = {}): Promise<SightreadStats> {
  const sinceItems = q.sinceDay ? sql`AND i.day >= ${q.sinceDay}` : sql``;
  const [lines, notes] = await Promise.all([
    sql`SELECT day, stage, correct, detail FROM trainer_items WHERE user_id = ${userId} AND kind = 'blattspiel' ${since(sql, q)} ORDER BY at DESC, id DESC LIMIT ${q.limit ?? 20}`,
    sql`
      SELECT o.pitch, o.hand, count(*)::int AS n, (count(*) FILTER (WHERE o.judgment = 'verpasst'))::int AS missed, avg(o.delta_ms) AS mean
      FROM trainer_onsets o JOIN trainer_items i ON i.id = o.item_id
      WHERE i.user_id = ${userId} AND i.kind = 'blattspiel' ${sinceItems}
      GROUP BY o.pitch, o.hand ORDER BY (count(*) FILTER (WHERE o.judgment = 'verpasst'))::float8 / count(*) DESC, o.pitch`,
  ]);
  return {
    lines: lines.map((r) => {
      const d = r.detail as { params?: SightreadParams; accuracy?: number; timingScore?: number; wrongNotes?: number };
      return {
        day: r.day as string, seed: d.params?.seed ?? 0, hands: d.params?.hands ?? '', difficulty: r.stage as number | null, clean: r.correct as boolean,
        accuracy: d.accuracy ?? null, timing: d.timingScore ?? null, wrongNotes: d.wrongNotes ?? null,
      };
    }),
    notes: notes.map((r) => ({ pitch: r.pitch as number, hand: r.hand as string, onsets: r.n as number, missed: r.missed as number, meanDeltaMs: num(r.mean) })),
  };
}

export interface TrainerInsights {
  weakNotes: WeakNote[];
  readingTrend: RtTrendPoint[];
  readingErrors: ErrorClassStat[];
  rhythm: RhythmWeakness;
  intervals: ItemGroupStat[];
  ear: ItemGroupStat[];
  sightread: SightreadStats;
}

/** Everything the adaptive layer and the teacher need to know about the trainers, in one call. */
export async function getTrainerInsights(sql: Sql, userId: string, q: TrainerQuery = {}): Promise<TrainerInsights> {
  const [weakNotes, readingTrend, readingErrors, rhythm, intervals, ear, sightread] = await Promise.all([
    getWeakNotes(sql, userId, q), getResponseTimeTrend(sql, userId, q), getReadingErrorClasses(sql, userId, q), getRhythmWeakness(sql, userId, q),
    getItemGroupStats(sql, userId, 'intervalle', q), getItemGroupStats(sql, userId, 'gehoer', q), getSightreadStats(sql, userId, q),
  ]);
  return { weakNotes, readingTrend, readingErrors, rhythm, intervals, ear, sightread };
}

// ------------------------------------------------------------------ overview / statistics

export interface AppState {
  user: { id: string; name: string; createdAt: string };
  settings: Settings;
  stats: UserStats;
  pieces: Record<string, PieceProgress>;
  lessons: Record<string, LessonState>;
  milestones: MilestoneRow[];
  streak: StreakInfo;
  mascot: { stage: number; name: string; accessory: string; nextAt: number | null; toNext: number; milestones: number };
  customScores: CustomScore[];
  /**
   * Note-reading trainer. `stage` is what may be practised now (practice and lessons combined),
   * `reached` the high-water mark of practice alone, `locked` true while even the first stage waits for its lesson.
   */
  reading: { due: number; stage: number; seen: number; reached: number; locked: boolean };
  firstVisit: boolean;
}

export async function getState(sql: Sql, userId: string, day: string, lang?: Lang): Promise<AppState> {
  const user = await getUser(sql, userId);
  const l = lang ?? user.settings.language ?? DEFAULT_LANG;
  const [pieces, lessons, milestones, days, customScores, cards] = await Promise.all([
    getPieces(sql, userId), getLessons(sql, userId), getMilestones(sql, userId, l), getPracticeDays(sql, userId), listCustomScores(sql, userId), getCards(sql, userId),
  ]);
  const m = mascotStage(milestones.length, l);
  await rememberWeekGoal(sql, userId, day, user.settings.weeklyGoal);
  const weekGoals = await getWeekGoals(sql, userId);
  return {
    user: { id: user.id, name: user.displayName, createdAt: user.createdAt },
    settings: user.settings,
    stats: user.stats,
    pieces,
    lessons,
    milestones,
    streak: computeStreak(days, user.settings.weeklyGoal, day, { weekGoals }),
    mascot: { stage: m.stage.stage, name: m.stage.name, accessory: m.stage.accessory, nextAt: m.next?.at ?? null, toNext: m.toNext, milestones: milestones.length },
    customScores,
    reading: readingState(cards, user.stats, lessons),
    firstVisit: days.length === 0 && Object.keys(pieces).length === 0,
  };
}

function readingState(cards: Map<string, CardState>, stats: UserStats, lessons: Record<string, LessonState>): AppState['reading'] {
  const reached = unlockedStage(cards, stats.readingStage);
  const done = Object.entries(lessons).filter(([, l]) => l.completedAt).map(([id]) => id);
  const st = stageStatus('noten', reached, done);
  return { due: st.locked ? 0 : dueCount(cards, new Date(), st.stage), stage: st.stage, seen: cards.size, reached, locked: st.locked };
}

export interface Statistics {
  days: { day: string; seconds: number }[];
  weeks: { week: string; seconds: number; days: number }[];
  accuracyByWeek: { week: string; accuracy: number | null; timing: number | null; attempts: number; cleanRuns: number }[];
  reading: { sessions: { day: string; avgRtMs: number | null; accuracy: number | null; total: number }[]; recentRtMs: number | null; earlierRtMs: number | null; weak: { cardId: string; accuracy: number; avgRtMs: number | null; seen: number }[] };
  /** `better: 'neutral'` = information only, no "more is better" */
  compare: { key: 'readingSpeed' | 'timing' | 'cleanRuns' | 'practiceTime'; label: string; now: number | null; before: number | null; unit: string; better: 'higher' | 'lower' | 'neutral' }[];
  totals: { attempts: number; cleanRuns: number; stars: number; pieces3: number; pieces2: number; pieces1: number; bestTempo: { scoreId: string; tempoPct: number }[] };
}

export async function getStatistics(sql: Sql, userId: string, day: string, lang?: Lang): Promise<Statistics> {
  const l = await userLang(sql, userId, lang);
  const since = addDays(day, -83);
  const [days, weekly, readingRows, cards, pieces, [tot]] = await Promise.all([
    sql`SELECT day, seconds, sessions FROM practice_days WHERE user_id = ${userId} AND day >= ${since} ORDER BY day`,
    sql`
      SELECT date_trunc('week', day::timestamp)::date AS week,
             avg(accuracy) FILTER (WHERE mode = 'play') AS accuracy, avg(timing_score) FILTER (WHERE mode = 'play') AS timing,
             count(*)::int AS attempts, (count(*) FILTER (WHERE clean AND mode = 'play'))::int AS clean_runs
      FROM attempts WHERE user_id = ${userId} AND day >= ${since} GROUP BY 1 ORDER BY 1`,
    sql`SELECT day, avg_rt_ms, total, correct FROM drill_sessions WHERE user_id = ${userId} AND kind = 'noten' AND total > 0 ORDER BY created_at DESC LIMIT 60`,
    getCards(sql, userId),
    getPieces(sql, userId),
    sql`SELECT count(*)::int AS attempts, (count(*) FILTER (WHERE clean AND mode = 'play'))::int AS clean_runs FROM attempts WHERE user_id = ${userId}`,
  ]);
  const dayMap = new Map(days.map((d) => [d.day as string, d.seconds as number]));
  const practised = new Set(days.filter((d) => (d.sessions as number) > 0 || (d.seconds as number) >= 120).map((d) => d.day as string));
  const allDays = Array.from({ length: 84 }, (_, i) => {
    const d = addDays(since, i);
    return { day: d, seconds: dayMap.get(d) ?? 0 };
  });
  const weeks: Statistics['weeks'] = [];
  for (let i = 0; i < 84; i += 7) {
    const slice = allDays.slice(i, i + 7);
    weeks.push({ week: slice[0].day, seconds: slice.reduce((s, d) => s + d.seconds, 0), days: slice.filter((d) => practised.has(d.day)).length });
  }
  const sessions = [...readingRows].reverse().map((r) => ({ day: r.day as string, avgRtMs: r.avg_rt_ms as number | null, accuracy: r.total ? (r.correct as number) / (r.total as number) : null, total: r.total as number }));
  const avg = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x !== null);
    return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : null;
  };
  const recentRt = avg(sessions.filter((s) => diffDays(day, s.day) <= 7).map((s) => s.avgRtMs));
  const earlierRt = avg(sessions.filter((s) => diffDays(day, s.day) >= 21 && diffDays(day, s.day) <= 35).map((s) => s.avgRtMs));
  const weak = [...cards.values()]
    .filter((c) => c.seen >= 3)
    .map((c) => ({ cardId: c.id, accuracy: c.correct / c.seen, avgRtMs: c.avgRtMs, seen: c.seen }))
    .sort((a, b) => a.accuracy - b.accuracy || (b.avgRtMs ?? 0) - (a.avgRtMs ?? 0))
    .slice(0, 6);
  const accWeeks = weekly.map((w) => ({
    week: w.week as string, accuracy: w.accuracy === null ? null : Number(w.accuracy), timing: w.timing === null ? null : Number(w.timing),
    attempts: w.attempts as number, cleanRuns: w.clean_runs as number,
  }));
  const weekOf = (offset: number) => accWeeks.find((w) => diffDays(day, w.week) >= offset && diffDays(day, w.week) < offset + 7);
  const nowW = weekOf(0);
  const thenW = weekOf(28);
  const secondsIn = (from: number, to: number) => allDays.filter((d) => diffDays(day, d.day) >= from && diffDays(day, d.day) <= to).reduce((s, d) => s + d.seconds, 0);
  const ps = Object.entries(pieces);
  return {
    days: allDays,
    weeks,
    accuracyByWeek: accWeeks,
    reading: { sessions, recentRtMs: recentRt, earlierRtMs: earlierRt, weak },
    compare: [
      { key: 'readingSpeed', label: serverText(l, 'compareReadingSpeed'), now: recentRt === null ? null : Math.round(recentRt / 100) / 10, before: earlierRt === null ? null : Math.round(earlierRt / 100) / 10, unit: 's', better: 'lower' },
      { key: 'timing', label: serverText(l, 'compareTiming'), now: nowW?.timing == null ? null : Math.round(nowW.timing * 100), before: thenW?.timing == null ? null : Math.round(thenW.timing * 100), unit: '%', better: 'higher' },
      { key: 'cleanRuns', label: serverText(l, 'compareCleanRuns'), now: nowW?.cleanRuns ?? null, before: thenW?.cleanRuns ?? null, unit: '', better: 'higher' },
      { key: 'practiceTime', label: serverText(l, 'comparePracticeTime'), now: Math.round(secondsIn(0, 6) / 60), before: secondsIn(28, 34) > 0 ? Math.round(secondsIn(28, 34) / 60) : null, unit: 'min', better: 'neutral' },
    ],
    totals: {
      attempts: tot.attempts, cleanRuns: tot.clean_runs, stars: ps.reduce((s, [, p]) => s + p.stars, 0),
      pieces3: ps.filter(([, p]) => p.stars === 3).length, pieces2: ps.filter(([, p]) => p.stars === 2).length, pieces1: ps.filter(([, p]) => p.stars === 1).length,
      bestTempo: ps.filter(([, p]) => p.bestCleanTempo > 0).map(([scoreId, p]) => ({ scoreId, tempoPct: p.bestCleanTempo })).sort((a, b) => b.tempoPct - a.tempoPct).slice(0, 8),
    },
  };
}

export const ALL_MILESTONES = MILESTONES;
export { DEFAULT_SETTINGS, LESSONS };
