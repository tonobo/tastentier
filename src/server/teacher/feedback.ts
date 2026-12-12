// Feedback of the teacher (or of the rule-based fallback): storage, and the compact digests it is written from.

import { addDays } from '../../shared/dates.js';
import { drillTitle } from '../../shared/gating.js';
import type { Lang } from '../../shared/i18n/core.js';
import { lessonTitle, scoreTitle } from '../../shared/localTitles.js';
import { problemSpots, profileDelta, type FeedbackDraft, type LearnerProfile, type SessionDigest, type SessionPiece, type Tip, type WeekDigest } from '../../shared/learner/index.js';
import type { PedalResult } from '../../shared/engine/pedal.js';
import type { FermataResult } from '../../shared/engine/play.js';
import { ladderTempo } from '../../shared/progress.js';
import type { DrillKind } from '../../shared/curriculum/types.js';
import { loadMeasureFacts } from '../adaptive.js';
import type { Sql } from '../db.js';
import * as store from '../store.js';
import { APP_TIME_ZONE } from '../timeZone.js';

export type FeedbackKind = 'session' | 'week' | 'checkpoint';
export type FeedbackSource = 'teacher' | 'auto';

export interface Feedback {
  id: string;
  kind: FeedbackKind;
  source: FeedbackSource;
  day: string;
  title: string;
  /** markdown */
  body: string;
  tips: Tip[];
  question: string | null;
  createdAt: string;
  seenAt: string | null;
}

function rowToFeedback(r: Record<string, unknown>): Feedback {
  return {
    id: String(r.id), kind: r.kind as FeedbackKind, source: r.source as FeedbackSource, day: r.day as string, title: r.title as string, body: r.body as string,
    tips: (r.tips as Tip[]) ?? [], question: (r.question as string | null) ?? null, createdAt: new Date(r.created_at as string).toISOString(),
    seenAt: r.seen_at ? new Date(r.seen_at as string).toISOString() : null,
  };
}

export interface NewFeedback extends FeedbackDraft {
  kind: FeedbackKind;
  source: FeedbackSource;
  day: string;
  jobId?: string | null;
  digest?: unknown;
}

export async function insertFeedback(sql: Sql, userId: string, f: NewFeedback): Promise<Feedback> {
  const [row] = await sql`
    INSERT INTO teacher_feedback (user_id, kind, source, day, job_id, title, body, tips, question, digest)
    VALUES (${userId}, ${f.kind}, ${f.source}, ${f.day}, ${f.jobId ?? null}, ${f.title}, ${f.body}, ${sql.json(f.tips as never)}, ${f.question ?? null}, ${sql.json((f.digest ?? {}) as never)})
    RETURNING *`;
  return rowToFeedback(row);
}

export async function listFeedback(sql: Sql, userId: string, limit = 30): Promise<Feedback[]> {
  const rows = await sql`SELECT * FROM teacher_feedback WHERE user_id = ${userId} ORDER BY created_at DESC, id DESC LIMIT ${Math.min(100, Math.max(1, limit))}`;
  return rows.map(rowToFeedback);
}

/** The newest feedback the learner has not marked as read. */
export async function latestUnseen(sql: Sql, userId: string): Promise<Feedback | null> {
  const [row] = await sql`SELECT * FROM teacher_feedback WHERE user_id = ${userId} AND seen_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 1`;
  return row ? rowToFeedback(row) : null;
}

export async function feedbackOfJob(sql: Sql, userId: string, jobId: string): Promise<Feedback | null> {
  const [row] = await sql`SELECT * FROM teacher_feedback WHERE user_id = ${userId} AND job_id = ${jobId} ORDER BY id DESC LIMIT 1`;
  return row ? rowToFeedback(row) : null;
}

export async function markSeen(sql: Sql, userId: string, id: string): Promise<boolean> {
  if (!/^\d+$/.test(id)) return false;
  const rows = await sql`UPDATE teacher_feedback SET seen_at = COALESCE(seen_at, now()) WHERE user_id = ${userId} AND id = ${id} RETURNING id`;
  return rows.length > 0;
}

export async function deleteFeedback(sql: Sql, userId: string, id: string): Promise<boolean> {
  if (!/^\d+$/.test(id)) return false;
  const rows = await sql`DELETE FROM teacher_feedback WHERE user_id = ${userId} AND id = ${id} RETURNING id`;
  return rows.length > 0;
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const mean = (xs: number[]): number | null => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 100) / 100 : null);

export interface SessionRef {
  attemptIds: string[];
  drillIds: string[];
  /** active minutes */
  minutes: number;
}

/** What happened in one session, compact enough for a prompt. Titles and labels are in `lang` (default: the language of the profile). */
export async function buildSessionDigest(sql: Sql, userId: string, day: string, session: SessionRef, profile: LearnerProfile, before: LearnerProfile | null, lang: Lang = profile.lang ?? 'de'): Promise<SessionDigest> {
  const aIds = session.attemptIds.length ? session.attemptIds : ['-1'];
  const dIds = session.drillIds.length ? session.drillIds : ['-1'];
  const [attempts, drills, facts, pieces, custom, plan] = await Promise.all([
    sql`
      SELECT score_id, mode, full_run, finished, clean, tempo_pct, accuracy, bias_r_ms, bias_l_ms, spread_r_ms, spread_l_ms,
             result->'pedal' AS pedal, result->'fermata' AS fermata
      FROM attempts WHERE user_id = ${userId} AND id IN ${sql(aIds)} ORDER BY created_at`,
    sql`SELECT kind, total, correct FROM drill_sessions WHERE user_id = ${userId} AND id IN ${sql(dIds)} ORDER BY created_at`,
    loadMeasureFacts(sql, userId, sql`attempt_id IN ${sql(aIds)}`),
    store.getPieces(sql, userId),
    store.listCustomScores(sql, userId),
    store.getPlan(sql, userId, day),
  ]);
  const titles = Object.fromEntries(custom.map((c) => [c.id, c.title]));
  const title = (id: string) => scoreTitle(id, lang, titles);
  const byScore = new Map<string, typeof attempts>();
  for (const a of attempts) byScore.set(a.score_id as string, [...(byScore.get(a.score_id as string) ?? []), a] as never);
  const sessionPieces: SessionPiece[] = [...byScore.entries()].map(([scoreId, rows]) => {
    const play = rows.filter((r) => r.mode === 'play');
    const full = play.filter((r) => r.full_run);
    const tempos = full.map((r) => r.tempo_pct as number);
    const vals = (col: string) => play.map((r) => num(r[col])).filter((x): x is number => x !== null);
    const p = pieces[scoreId];
    // pedal marks of the runs in which a pedal was heard (or declared); fermatas held too short
    const pedals = play.map((r) => r.pedal as PedalResult | null).filter((x): x is PedalResult => !!x && (x.heard || x.counts));
    const sum = (k: 'total' | 'ok' | 'late' | 'missing' | 'early' | 'blurred') => pedals.reduce((s, x) => s + x[k], 0);
    const fermataShort = play.reduce((s, r) => s + ((r.fermata as FermataResult | null)?.short ?? 0), 0);
    return {
      ...(pedals.length ? { pedal: { marks: sum('total'), ok: sum('ok') + sum('late'), missing: sum('missing'), early: sum('early'), blurred: sum('blurred') } } : {}),
      ...(fermataShort ? { fermataShort } : {}),
      scoreId, title: title(scoreId), learnRuns: rows.filter((r) => r.mode === 'learn' && r.finished).length, playRuns: play.length, fullRuns: full.length,
      cleanRuns: full.filter((r) => r.clean).length, tempoMin: tempos.length ? Math.min(...tempos) : null, tempoMax: tempos.length ? Math.max(...tempos) : null,
      accuracy: mean(vals('accuracy')), biasR: mean(vals('bias_r_ms')), biasL: mean(vals('bias_l_ms')), spreadR: mean(vals('spread_r_ms')), spreadL: mean(vals('spread_l_ms')),
      ladderTempo: p ? ladderTempo(p) : 60, stars: p?.stars ?? 0,
    };
  });
  const byKind = new Map<DrillKind, { rounds: number; total: number; correct: number }>();
  for (const d of drills) {
    const k = byKind.get(d.kind as DrillKind) ?? { rounds: 0, total: 0, correct: 0 };
    k.rounds++;
    k.total += d.total as number;
    k.correct += d.correct as number;
    byKind.set(d.kind as DrillKind, k);
  }
  return {
    day,
    minutes: session.minutes,
    pieces: sessionPieces,
    drills: [...byKind.entries()].map(([kind, k]) => ({ kind, title: drillTitle(kind, lang), ...k })),
    spots: problemSpots({ measures: facts, today: day, scoreTitles: titles, lang }, addDays(day, -2)).slice(0, 4),
    plan: plan ? { done: plan.items.filter((i) => i.done).length, total: plan.items.length } : null,
    delta: profileDelta(profile, before),
  };
}

/** The week from `monday` to the Sunday after it. Lesson titles are in `lang` (default: the user's language). */
export async function buildWeekDigest(sql: Sql, userId: string, monday: string, lang?: Lang): Promise<WeekDigest> {
  const l = await store.userLang(sql, userId, lang);
  const sunday = addDays(monday, 6);
  const [user, days, [runs], lessons, [stars]] = await Promise.all([
    store.getUser(sql, userId),
    sql`SELECT day, seconds, sessions FROM practice_days WHERE user_id = ${userId} AND day >= ${monday} AND day <= ${sunday}`,
    sql`
      SELECT count(*)::int AS runs, (count(*) FILTER (WHERE clean))::int AS clean FROM attempts
      WHERE user_id = ${userId} AND mode = 'play' AND full_run AND day >= ${monday} AND day <= ${sunday}`,
    // the learner's day of the completion, not the database session's (see store.getLessons)
    sql`
      SELECT lesson_id FROM lesson_progress
      WHERE user_id = ${userId} AND completed_at IS NOT NULL
        AND COALESCE(completed_day, (completed_at AT TIME ZONE ${APP_TIME_ZONE})::date) BETWEEN ${monday}::date AND ${sunday}::date`,
    sql`SELECT count(DISTINCT score_id)::int AS n FROM attempts WHERE user_id = ${userId} AND clean AND full_run AND mode = 'play' AND tempo_pct >= 80 AND day >= ${monday} AND day <= ${sunday}`,
  ]);
  const weekGoals = await store.getWeekGoals(sql, userId);
  return {
    from: monday, to: sunday,
    practiceDays: days.filter((d) => (d.sessions as number) > 0).length,
    weeklyGoal: weekGoals[monday] ?? user.settings.weeklyGoal,
    minutes: Math.round(days.reduce((s, d) => s + (d.seconds as number), 0) / 60),
    runs: runs.runs as number, cleanRuns: runs.clean as number,
    lessonsCompleted: lessons.map((row) => lessonTitle(row.lesson_id as string, l)),
    piecesAt80: stars.n as number,
  };
}
