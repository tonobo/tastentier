// Monthly checkpoint ("Standortbestimmung"): a short fixed test set – two learned pieces played cold, one
// sight-reading line, one round of note reading – whose results are compared with the previous checkpoint.
// Nothing is tested inside a special mode: the tasks are done on the normal pages, and the first matching
// attempt after the start counts.

import { CURRICULUM_SCORES } from '../../shared/curriculum/index.js';
import { diffDays } from '../../shared/dates.js';
import { completedLessonIds, isDrillUnlocked } from '../../shared/gating.js';
import type { Lang } from '../../shared/i18n/core.js';
import { scoreTitle } from '../../shared/localTitles.js';
import type { CheckpointDigest, CheckpointResult, CheckpointTask } from '../../shared/learner/index.js';
import type { Sql } from '../db.js';
import { serverText } from '../messages.js';
import * as store from '../store.js';

export const CHECKPOINT_EVERY_DAYS = 28;
/** Practice days needed before the first checkpoint makes sense. */
export const CHECKPOINT_MIN_PRACTICE_DAYS = 8;
/** An open checkpoint is closed with what was done after this many days. */
export const CHECKPOINT_OPEN_DAYS = 3;

export interface CheckpointState {
  due: boolean;
  /** days since the last checkpoint (or since the first practice day) */
  daysSince: number | null;
  open: { id: string; day: string; tasks: (CheckpointTask & { done: boolean })[] } | null;
  last: { day: string; feedbackId: string | null } | null;
}

interface OpenRow {
  id: string;
  day: string;
  startedAt: Date;
  tasks: CheckpointTask[];
}

/**
 * Titles of the tasks in `lang`. The table stores kind and score id; the title written at the start is only the
 * fallback (custom pieces), so that a checkpoint follows a change of language.
 */
function localizeTasks<T extends CheckpointTask>(tasks: T[], lang: Lang): T[] {
  return tasks.map((t) => ({
    ...t,
    title: t.kind === 'blattspiel' ? serverText(lang, 'checkpointTaskSightread') : t.kind === 'noten' ? serverText(lang, 'checkpointTaskReading') : t.scoreId ? scoreTitle(t.scoreId, lang, { [t.scoreId]: t.title }) : t.title,
  }));
}

async function openCheckpoint(sql: Sql, userId: string): Promise<OpenRow | null> {
  const [row] = await sql`SELECT id, day, started_at, tasks FROM checkpoints WHERE user_id = ${userId} AND completed_at IS NULL ORDER BY started_at DESC LIMIT 1`;
  return row ? { id: String(row.id), day: row.day as string, startedAt: new Date(row.started_at as string), tasks: row.tasks as CheckpointTask[] } : null;
}

/** Results of the tasks so far: for each task the first matching attempt after the start. */
export async function checkpointResults(sql: Sql, userId: string, cp: Pick<OpenRow, 'startedAt' | 'tasks'>): Promise<CheckpointResult[]> {
  const out: CheckpointResult[] = [];
  for (const t of cp.tasks) {
    if (t.kind === 'piece') {
      const [a] = await sql`
        SELECT tempo_pct, accuracy, timing_score, clean FROM attempts
        WHERE user_id = ${userId} AND score_id = ${t.scoreId!} AND mode = 'play' AND full_run AND created_at >= ${cp.startedAt}
        ORDER BY created_at LIMIT 1`;
      out.push(a ? { ...t, done: true, tempoPct: a.tempo_pct as number, accuracy: a.accuracy as number | null, timing: a.timing_score as number | null, clean: a.clean as boolean } : { ...t, done: false });
    } else if (t.kind === 'blattspiel') {
      const [i] = await sql`
        SELECT correct, detail FROM trainer_items WHERE user_id = ${userId} AND kind = 'blattspiel' AND at >= ${cp.startedAt} ORDER BY at LIMIT 1`;
      out.push(i ? { ...t, done: true, accuracy: (i.detail as { accuracy?: number }).accuracy ?? null, clean: i.correct as boolean } : { ...t, done: false });
    } else {
      const [r] = await sql`
        SELECT count(*)::int AS n, avg(correct::int) AS acc, percentile_cont(0.5) WITHIN GROUP (ORDER BY rt_ms) FILTER (WHERE correct AND rt_ms IS NOT NULL) AS rt
        FROM trainer_items WHERE user_id = ${userId} AND kind = 'noten' AND at >= ${cp.startedAt}`;
      out.push((r.n as number) >= 5 ? { ...t, done: true, accuracy: Math.round(Number(r.acc) * 1000) / 1000, medianRtMs: r.rt === null ? null : Math.round(Number(r.rt)) } : { ...t, done: false });
    }
  }
  return out;
}

export async function checkpointState(sql: Sql, userId: string, day: string, lang?: Lang): Promise<CheckpointState> {
  const l = await store.userLang(sql, userId, lang);
  const [open, [last], days] = await Promise.all([
    openCheckpoint(sql, userId),
    sql`SELECT day, feedback_id FROM checkpoints WHERE user_id = ${userId} AND completed_at IS NOT NULL ORDER BY started_at DESC LIMIT 1`,
    store.getPracticeDays(sql, userId),
  ]);
  const practiced = days.filter((d) => d.sessions > 0);
  const since = last ? diffDays(day, last.day as string) : practiced.length ? diffDays(day, practiced[0].day) : null;
  const due = !open && practiced.length >= CHECKPOINT_MIN_PRACTICE_DAYS && since !== null && since >= CHECKPOINT_EVERY_DAYS;
  let openState: CheckpointState['open'] = null;
  if (open) {
    const results = await checkpointResults(sql, userId, open);
    openState = { id: open.id, day: open.day, tasks: localizeTasks(open.tasks, l).map((t, i) => ({ ...t, done: results[i].done })) };
  }
  return { due, daysSince: since, open: openState, last: last ? { day: last.day as string, feedbackId: last.feedback_id ? String(last.feedback_id) : null } : null };
}

/** Pick the test set: the two learned pieces that were not played for the longest time, plus the unlocked trainers. */
export async function startCheckpoint(sql: Sql, userId: string, day: string, lang?: Lang): Promise<CheckpointState> {
  const l = await store.userLang(sql, userId, lang);
  if (!(await openCheckpoint(sql, userId))) {
    const [pieces, lessons, custom] = await Promise.all([store.getPieces(sql, userId), store.getLessons(sql, userId), store.listCustomScores(sql, userId)]);
    const titles = new Map(custom.map((c) => [c.id, c.title]));
    const done = completedLessonIds(lessons);
    const learned = Object.entries(pieces)
      .filter(([id, p]) => p.cleanRuns > 0 && p.stars >= 1 && (CURRICULUM_SCORES.has(id) || titles.has(id)) && CURRICULUM_SCORES.get(id)?.kind !== 'technik')
      .sort((a, b) => (a[1].lastPlayed ?? '').localeCompare(b[1].lastPlayed ?? '') || a[0].localeCompare(b[0]))
      .slice(0, 2);
    const tasks: CheckpointTask[] = learned.map(([id]) => ({ kind: 'piece', scoreId: id, title: scoreTitle(id, l, titles) }));
    if (isDrillUnlocked('blattspiel', done)) tasks.push({ kind: 'blattspiel', title: serverText(l, 'checkpointTaskSightread') });
    if (isDrillUnlocked('noten', done)) tasks.push({ kind: 'noten', title: serverText(l, 'checkpointTaskReading') });
    if (!tasks.length) throw store.httpError(400, 'checkpoint_empty', 'checkpointNothing');
    await sql`INSERT INTO checkpoints (user_id, day, tasks) VALUES (${userId}, ${day}, ${sql.json(tasks as never)})`;
  }
  return checkpointState(sql, userId, day, l);
}

export interface FinishedCheckpoint {
  id: string;
  digest: CheckpointDigest;
}

/**
 * Close the open checkpoint with what was done. Returns null when there is none or nothing was done yet
 * (an empty one that is older than CHECKPOINT_OPEN_DAYS is dropped).
 */
export async function finishCheckpoint(sql: Sql, userId: string, day: string, opts: { onlyWhenComplete?: boolean; lang?: Lang } = {}): Promise<FinishedCheckpoint | null> {
  const open = await openCheckpoint(sql, userId);
  if (!open) return null;
  // the results (and the feedback written from them) carry the titles in the learner's language
  const results = localizeTasks(await checkpointResults(sql, userId, open), await store.userLang(sql, userId, opts.lang));
  const doneCount = results.filter((r) => r.done).length;
  const stale = diffDays(day, open.day) >= CHECKPOINT_OPEN_DAYS;
  if (doneCount === 0) {
    if (stale) await sql`DELETE FROM checkpoints WHERE id = ${open.id}`;
    return null;
  }
  if (opts.onlyWhenComplete && doneCount < results.length && !stale) return null;
  const [prev] = await sql`SELECT day, results FROM checkpoints WHERE user_id = ${userId} AND completed_at IS NOT NULL ORDER BY started_at DESC LIMIT 1`;
  const claimed = await sql`UPDATE checkpoints SET results = ${sql.json(results as never)}, completed_at = now() WHERE id = ${open.id} AND completed_at IS NULL RETURNING id`;
  if (!claimed.length) return null;
  return { id: open.id, digest: { day: open.day, results, previous: prev ? { day: prev.day as string, results: prev.results as CheckpointResult[] } : null } };
}

export async function linkCheckpointFeedback(sql: Sql, id: string, feedbackId: string): Promise<void> {
  await sql`UPDATE checkpoints SET feedback_id = ${feedbackId} WHERE id = ${id}`;
}
