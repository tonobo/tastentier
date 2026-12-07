// Background jobs of the teacher: the automatic session review, the weekly letter and the checkpoint.
//
// A lightweight in-process scheduler looks at the recorded activity: a session has ended when nothing was
// recorded for a while. The job then recomputes the learner profile, builds a compact digest and lets the
// teacher write feedback (and set directives, update notes). Without a token – or when the model fails – the
// feedback comes from the rules of the learner model and is labelled as automatic. Nothing here can break a
// request: every failure ends in a row of teacher_jobs.

import { addDays, weekStart } from '../../shared/dates.js';
import { completedLessonIds } from '../../shared/gating.js';
import type { Lang } from '../../shared/i18n/core.js';
import { ruleCheckpointFeedback, ruleDirectives, ruleSessionFeedback, ruleWeekLetter, type FeedbackDraft } from '../../shared/learner/index.js';
import { computeAndStoreProfile, latestProfile } from '../adaptive.js';
import type { Config } from '../config.js';
import type { Sql } from '../db.js';
import { serverText, type ServerMsgKey } from '../messages.js';
import * as store from '../store.js';
import { teacherBriefing } from './adaptive-tools.js';
import { TeacherError, type TeacherErrorCode, type TeacherRunner } from './agent.js';
import { finishCheckpoint, linkCheckpointFeedback } from './checkpoint.js';
import { buildSessionDigest, buildWeekDigest, feedbackOfJob, insertFeedback, type Feedback, type FeedbackKind, type SessionRef } from './feedback.js';
import { checkpointPrompt, sessionReviewPrompt, weekLetterPrompt } from './prompt.js';

export type JobsConfig = Pick<Config, 'teacherJobMaxTurns' | 'teacherReviewsPerDay' | 'sessionIdleMs' | 'sessionMinMs' | 'jobTickMs'>;

export interface JobLog {
  info: (obj: object, msg: string) => void;
  warn: (obj: object, msg: string) => void;
}

interface Activity {
  type: 'a' | 'd';
  id: string;
  at: Date;
  durationMs: number;
  day: string;
}

export interface Session extends SessionRef {
  /** identifies the session: its first recorded activity */
  key: string;
  day: string;
  lastAt: Date;
  /** recorded practice time of the session */
  activeMs: number;
}

/** Failures after which the model is left alone for a while. */
const HARD_FAILURES: TeacherErrorCode[] = ['auth', 'rate_limit', 'billing'];
const BACKOFF_MS = 2 * 3_600_000;
/** How far back the scheduler looks for a session. */
const LOOKBACK_MS = 12 * 3_600_000;

export type EndSessionStatus = 'started' | 'exists' | 'limit' | 'nothing';

export interface AutoStatus {
  /** automatic reviews today / allowed per day */
  reviewsToday: number;
  reviewsPerDay: number;
  /** a job is running right now */
  running: boolean;
  last: { kind: FeedbackKind; at: string; source: 'teacher' | 'auto' | null; status: 'running' | 'done' | 'failed'; errorCode: string | null; message: string | null } | null;
}

const FAILURE_TEXT: Partial<Record<TeacherErrorCode, ServerMsgKey>> = {
  rate_limit: 'autoRateLimit', auth: 'autoAuth', billing: 'autoBilling', timeout: 'autoTimeout', unavailable: 'autoUnavailable',
};

export class TeacherJobs {
  private queue: Promise<unknown> = Promise.resolve();
  private timer: ReturnType<typeof setInterval> | null = null;
  private clock: () => Date = () => new Date();
  private ticking = false;

  constructor(private sql: Sql, private runner: TeacherRunner, private config: JobsConfig, private log?: JobLog) {}

  /** Tests move time forward instead of waiting twenty minutes. */
  setClock(now: () => Date): void {
    this.clock = now;
  }

  start(): void {
    if (this.timer || this.config.jobTickMs <= 0) return;
    this.timer = setInterval(() => void this.tick().catch((err) => this.log?.warn({ err: String(err) }, 'teacher job tick failed')), this.config.jobTickMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private pending = new Set<Promise<unknown>>();

  /** Run a check in the background of a request (it may enqueue a job); failures are logged, never thrown. */
  background(fn: () => Promise<unknown>): void {
    const p = fn().catch((err) => this.log?.warn({ err: String(err) }, 'teacher background check failed'));
    this.pending.add(p);
    void p.finally(() => this.pending.delete(p));
  }

  /** Resolves when every background check and every queued job has finished. */
  async idle(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending]);
    await this.queue.catch(() => {});
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.queue.then(fn, fn);
    this.queue = p.catch((err) => this.log?.warn({ err: String(err) }, 'teacher job failed'));
    return p;
  }

  // ---------------------------------------------------------------- sessions

  /** The trailing run of activity of a user: attempts and drills without a gap longer than the idle time. */
  async lastSession(userId: string): Promise<Session | null> {
    const since = new Date(this.clock().getTime() - LOOKBACK_MS);
    const rows = await this.sql`
      SELECT 'a' AS type, id, created_at, duration_ms, day FROM attempts WHERE user_id = ${userId} AND created_at > ${since}
      UNION ALL
      SELECT 'd' AS type, id, created_at, duration_ms, day FROM drill_sessions WHERE user_id = ${userId} AND created_at > ${since}
      ORDER BY created_at DESC, id DESC LIMIT 400`;
    const acts: Activity[] = rows.map((r) => ({ type: r.type as 'a' | 'd', id: String(r.id), at: new Date(r.created_at as string), durationMs: r.duration_ms as number, day: r.day as string }));
    if (!acts.length) return null;
    const session: Activity[] = [acts[0]];
    for (let i = 1; i < acts.length; i++) {
      const next = session[session.length - 1];
      // the newer activity started `durationMs` before it was recorded
      const gap = next.at.getTime() - next.durationMs - acts[i].at.getTime();
      if (gap > this.config.sessionIdleMs) break;
      session.push(acts[i]);
    }
    const first = session[session.length - 1];
    return {
      key: `${first.type}:${first.id}`, day: acts[0].day, lastAt: acts[0].at,
      attemptIds: session.filter((a) => a.type === 'a').map((a) => a.id), drillIds: session.filter((a) => a.type === 'd').map((a) => a.id),
      minutes: Math.round(session.reduce((s, a) => s + a.durationMs, 0) / 60_000), activeMs: session.reduce((s, a) => s + a.durationMs, 0),
    };
  }

  private async reviewsOn(userId: string, day: string): Promise<number> {
    const [{ n }] = await this.sql`SELECT count(*)::int AS n FROM teacher_jobs WHERE user_id = ${userId} AND kind = 'session' AND day = ${day}`;
    return n as number;
  }

  /** Reserve the job; false when it exists already (another tick, another replica, an earlier explicit request). */
  private async claim(userId: string, kind: FeedbackKind, key: string, day: string, trigger: string): Promise<string | null> {
    const rows = await this.sql`
      INSERT INTO teacher_jobs (user_id, kind, job_key, day, trigger) VALUES (${userId}, ${kind}, ${key}, ${day}, ${trigger})
      ON CONFLICT (user_id, kind, job_key) DO NOTHING RETURNING id`;
    return rows.length ? String(rows[0].id) : null;
  }

  /**
   * Look for sessions that have ended and review them. Called by the timer; tests call it directly.
   * Returns the number of reviews that ran.
   */
  async tick(): Promise<number> {
    if (this.ticking) return 0;
    this.ticking = true;
    try {
      const now = this.clock();
      const since = new Date(now.getTime() - LOOKBACK_MS);
      const users = await this.sql`
        SELECT DISTINCT user_id FROM (
          SELECT user_id FROM attempts WHERE created_at > ${since}
          UNION ALL SELECT user_id FROM drill_sessions WHERE created_at > ${since}) x`;
      let ran = 0;
      for (const u of users) {
        const userId = u.user_id as string;
        const user = await store.getUser(this.sql, userId);
        if (!user.settings.autoReview) continue;
        const session = await this.lastSession(userId);
        if (!session) continue;
        if (now.getTime() - session.lastAt.getTime() < this.config.sessionIdleMs) continue;
        if (session.activeMs < this.config.sessionMinMs) continue;
        if ((await this.reviewsOn(userId, session.day)) >= this.config.teacherReviewsPerDay) continue;
        const jobId = await this.claim(userId, 'session', session.key, session.day, 'idle');
        if (!jobId) continue;
        await this.enqueue(() => this.reviewSession(userId, jobId, session));
        ran++;
      }
      return ran;
    } finally {
      this.ticking = false;
    }
  }

  /** "Fertig für heute": review the running session now, in the background. */
  async endSession(userId: string, day: string): Promise<{ status: EndSessionStatus; feedback?: Feedback | null }> {
    const session = await this.lastSession(userId);
    if (!session || session.day !== day) return { status: 'nothing' };
    const [existing] = await this.sql`SELECT id FROM teacher_jobs WHERE user_id = ${userId} AND kind = 'session' AND job_key = ${session.key}`;
    if (existing) return { status: 'exists', feedback: await feedbackOfJob(this.sql, userId, String(existing.id)) };
    if ((await this.reviewsOn(userId, day)) >= this.config.teacherReviewsPerDay) return { status: 'limit' };
    const jobId = await this.claim(userId, 'session', session.key, day, 'explicit');
    if (!jobId) return { status: 'exists' };
    void this.enqueue(() => this.reviewSession(userId, jobId, session));
    return { status: 'started' };
  }

  private async reviewSession(userId: string, jobId: string, session: Session): Promise<void> {
    await this.guarded(userId, jobId, 'session', session.day, async (lang) => {
      const before = await latestProfile(this.sql, userId, session.day);
      const profile = await computeAndStoreProfile(this.sql, userId, session.day, lang);
      const digest = await buildSessionDigest(this.sql, userId, session.day, session, profile, before, lang);
      const tomorrow = addDays(session.day, 1);
      const [pieces, lessons, user] = await Promise.all([store.getPieces(this.sql, userId), store.getLessons(this.sql, userId), store.getUser(this.sql, userId)]);
      const rules = ruleDirectives(profile, { today: tomorrow, completedLessons: [...completedLessonIds(lessons)], pieces, lang, naming: user.settings.naming });
      const fallback = () => ruleSessionFeedback(digest, profile, lang);
      return {
        digest,
        fallback,
        prompt: async () => sessionReviewPrompt({
          today: session.day, session: digest, ...(await teacherBriefing(this.sql, userId, session.day, { lang })), notes: await this.notes(userId),
          automatic_rules_tomorrow: rules.directives.map((d) => ({ kind: d.type, reason: d.reason })),
        }, lang),
        fallbackTitle: fallback().title,
      };
    });
  }

  // ---------------------------------------------------------------- weekly letter

  /**
   * First app open of a new week: write the letter about the week before (when there was practice in it).
   * Returns true when a letter was started.
   */
  async onAppOpen(userId: string, day: string): Promise<boolean> {
    try {
      const user = await store.getUser(this.sql, userId);
      if (!user.settings.autoWeekly) return false;
      const monday = weekStart(day);
      if (user.stats.lastWeeklyReview && weekStart(user.stats.lastWeeklyReview) === monday) return false;
      const lastMonday = addDays(monday, -7);
      const [{ n }] = await this.sql`SELECT count(*)::int AS n FROM practice_days WHERE user_id = ${userId} AND sessions > 0 AND day >= ${lastMonday} AND day < ${monday}`;
      if ((n as number) < 1) return false;
      const jobId = await this.claim(userId, 'week', monday, day, 'app-open');
      if (!jobId) return false;
      void this.enqueue(() => this.weekLetter(userId, jobId, day, lastMonday));
      return true;
    } catch (err) {
      this.log?.warn({ err: String(err) }, 'weekly letter check failed');
      return false;
    }
  }

  private async weekLetter(userId: string, jobId: string, day: string, monday: string): Promise<void> {
    await this.guarded(userId, jobId, 'week', day, async (lang) => {
      const profile = await computeAndStoreProfile(this.sql, userId, day, lang);
      const digest = await buildWeekDigest(this.sql, userId, monday, lang);
      const fallback = () => ruleWeekLetter(digest, profile, Math.abs(Math.round(Date.parse(monday) / (7 * 86_400_000))), lang);
      return {
        digest,
        fallback,
        prompt: async () => weekLetterPrompt({ today: day, last_week: digest, ...(await teacherBriefing(this.sql, userId, day, { lang })), notes: await this.notes(userId) }, lang),
        fallbackTitle: fallback().title,
      };
    });
    await this.sql`UPDATE users SET stats = stats || ${this.sql.json({ lastWeeklyReview: day })} WHERE id = ${userId}`;
  }

  // ---------------------------------------------------------------- checkpoint

  /** Close the open checkpoint (when its tasks are done, or on request with what is there) and have it evaluated. */
  async checkpoint(userId: string, day: string, opts: { onlyWhenComplete?: boolean } = {}): Promise<boolean> {
    const done = await finishCheckpoint(this.sql, userId, day, opts);
    if (!done) return false;
    const jobId = await this.claim(userId, 'checkpoint', done.id, day, opts.onlyWhenComplete ? 'complete' : 'explicit');
    if (!jobId) return false;
    void this.enqueue(async () => {
      await this.guarded(userId, jobId, 'checkpoint', day, async (lang) => {
        const profile = await computeAndStoreProfile(this.sql, userId, day, lang);
        const fallback = () => ruleCheckpointFeedback(done.digest, profile, lang);
        return {
          digest: done.digest,
          fallback,
          prompt: async () => checkpointPrompt({ today: day, checkpoint: done.digest, ...(await teacherBriefing(this.sql, userId, day, { lang })), notes: await this.notes(userId) }, lang),
          fallbackTitle: fallback().title,
        };
      });
      const fb = await feedbackOfJob(this.sql, userId, jobId);
      if (fb) await linkCheckpointFeedback(this.sql, done.id, fb.id);
    });
    return true;
  }

  // ---------------------------------------------------------------- running a job

  private async notes(userId: string) {
    const rows = await this.sql`SELECT id, topic, content, updated_at FROM teacher_notes WHERE user_id = ${userId} ORDER BY updated_at DESC LIMIT 12`;
    return rows.map((r) => ({ id: Number(r.id), topic: r.topic as string, content: (r.content as string).slice(0, 600), updated: new Date(r.updated_at as string).toISOString().slice(0, 10) }));
  }

  private async modelAllowed(userId: string): Promise<boolean> {
    if (this.runner.mode === 'aus') return false;
    const [last] = await this.sql`
      SELECT error_code, finished_at FROM teacher_jobs WHERE user_id = ${userId} AND status = 'failed' ORDER BY created_at DESC LIMIT 1`;
    if (!last || !HARD_FAILURES.includes(last.error_code as TeacherErrorCode) || !last.finished_at) return true;
    return this.clock().getTime() - new Date(last.finished_at as string).getTime() > BACKOFF_MS;
  }

  /**
   * The common shape of every job: prepare the digest, let the teacher write (when there is one), fall back to the
   * rules, record what happened. Never throws. Everything a job writes for the learner is in the learner's language
   * (the language of the settings when the job runs), which `prepare` receives.
   */
  private async guarded(
    userId: string, jobId: string, kind: FeedbackKind, day: string,
    prepare: (lang: Lang) => Promise<{ digest: unknown; fallback: () => FeedbackDraft; prompt: () => Promise<string>; fallbackTitle: string }>,
  ): Promise<void> {
    let errorCode: string | null = null;
    let error: string | null = null;
    try {
      const lang = await store.userLang(this.sql, userId);
      const job = await prepare(lang);
      if (await this.modelAllowed(userId)) {
        try {
          const res = await this.runner.run({ userId, day, lang, prompt: await job.prompt(), maxTurns: this.config.teacherJobMaxTurns, jobId, feedbackKind: kind });
          // the feedback normally arrives through give_feedback; a plain answer is kept as well
          if (!(await feedbackOfJob(this.sql, userId, jobId))) {
            await insertFeedback(this.sql, userId, { kind, source: 'teacher', day, jobId, title: job.fallbackTitle, body: res.text, tips: [], question: null, digest: job.digest });
          } else {
            await this.sql`UPDATE teacher_feedback SET digest = ${this.sql.json(job.digest as never)} WHERE job_id = ${jobId}`;
          }
          await this.sql`
            UPDATE teacher_jobs SET status = 'done', source = 'teacher', turns = ${res.turns ?? null}, cost_usd = ${res.costUsd ?? null}, tools = ${this.sql.json(res.tools as never)}, finished_at = now()
            WHERE id = ${jobId}`;
          this.log?.info({ kind, turns: res.turns, costUsd: res.costUsd, tools: res.tools.length }, 'teacher job finished');
          return;
        } catch (err) {
          const te = err instanceof TeacherError ? err : null;
          errorCode = te?.code ?? 'unavailable';
          error = String((err as Error)?.message ?? err).slice(0, 500);
          this.log?.warn({ kind, code: errorCode, detail: error }, 'teacher job: model failed, falling back to the rules');
          // half-written feedback of the failed run would stand next to the fallback
          await this.sql`DELETE FROM teacher_feedback WHERE job_id = ${jobId}`;
        }
      }
      await insertFeedback(this.sql, userId, { ...job.fallback(), kind, source: 'auto', day, jobId, digest: job.digest });
      await this.sql`UPDATE teacher_jobs SET status = ${errorCode ? 'failed' : 'done'}, source = 'auto', error_code = ${errorCode}, error = ${error}, finished_at = now() WHERE id = ${jobId}`;
    } catch (err) {
      this.log?.warn({ kind, err: String((err as Error)?.stack ?? err) }, 'teacher job failed');
      await this.sql`UPDATE teacher_jobs SET status = 'failed', error_code = 'internal', error = ${String((err as Error)?.message ?? err).slice(0, 500)}, finished_at = now() WHERE id = ${jobId}`.catch(() => {});
    }
  }

  /** For the settings page: what the automatic teacher did last, and how much of today's budget is used. */
  async status(userId: string, day: string, lang?: Lang): Promise<AutoStatus> {
    const l = await store.userLang(this.sql, userId, lang);
    const [[last], reviewsToday, [running]] = await Promise.all([
      this.sql`SELECT kind, status, source, error_code, created_at, finished_at FROM teacher_jobs WHERE user_id = ${userId} ORDER BY created_at DESC, id DESC LIMIT 1`,
      this.reviewsOn(userId, day),
      this.sql`SELECT count(*)::int AS n FROM teacher_jobs WHERE user_id = ${userId} AND status = 'running' AND created_at > now() - interval '15 minutes'`,
    ]);
    return {
      reviewsToday, reviewsPerDay: this.config.teacherReviewsPerDay, running: (running.n as number) > 0,
      last: last
        ? {
            kind: last.kind as FeedbackKind, at: new Date((last.finished_at ?? last.created_at) as string).toISOString(), source: last.source as 'teacher' | 'auto' | null,
            status: last.status as 'running' | 'done' | 'failed', errorCode: last.error_code as string | null,
            message: last.error_code ? serverText(l, FAILURE_TEXT[last.error_code as TeacherErrorCode] ?? 'autoFailed') : null,
          }
        : null,
    };
  }
}
