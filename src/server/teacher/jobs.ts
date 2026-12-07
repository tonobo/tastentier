// Background jobs of the teacher: the automatic session review, the weekly letter and the checkpoint.
//
// A lightweight in-process scheduler looks at the recorded activity: a session has ended when nothing was
// recorded for a while. The job then recomputes the learner profile, builds a compact digest and lets the
// teacher write feedback (and set directives, update notes). Without a token – or when the model fails for
// good – the feedback comes from the rules of the learner model and is labelled as automatic. Nothing here can
// break a request: every failure ends in a row of teacher_jobs.
//
// Jobs are durable (migration 008): a row of teacher_jobs carries everything needed to run it again (payload),
// and a process runs a job only under a lease (locked_by/locked_until) that it renews while it runs. The tick
// of every process picks up due jobs: retries after a transient failure of the model and jobs whose lease ran
// out because their process died. A model run additionally holds the learner's lock (userLock.ts), which the
// interactive chat takes as well – so neither two replicas nor a chat and a job write for the same learner at
// once. A job that finds the learner busy is postponed, not failed.
//
// Failures of the model:
// - transient (timeout, unavailable, busy, internal): tried again after teacherJobRetryMs (default 2 and 15
//   minutes), at most teacherJobAttempts runs (default 3);
// - rate_limit: tried again after teacherJobRateLimitRetryMs (default 60 minutes); meanwhile other jobs of the
//   learner wait as well instead of hitting the limit again;
// - auth, billing: not retried – the rules write the feedback, and the model is left alone for BACKOFF_MS.
// Until the last run has failed the learner gets nothing from the rules – the teacher's feedback is still to
// come, the settings show "will try again at …". Except when the learner asked for it ("Fertig für heute",
// finishing a checkpoint: trigger 'explicit') and is waiting for it on the screen: then the rules answer at once
// after the first failure, labelled as automatic, and a later successful run replaces that feedback with the
// teacher's (it appears as new, unread feedback on the start page).

import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import { addDays, weekStart } from '../../shared/dates.js';
import { completedLessonIds } from '../../shared/gating.js';
import type { Lang } from '../../shared/i18n/core.js';
import { ruleCheckpointFeedback, ruleDirectives, ruleSessionFeedback, ruleWeekLetter, type CheckpointDigest, type FeedbackDraft } from '../../shared/learner/index.js';
import { computeAndStoreProfile, latestProfile } from '../adaptive.js';
import type { Config } from '../config.js';
import { tx, type Sql } from '../db.js';
import { serverText, type ServerMsgKey } from '../messages.js';
import * as store from '../store.js';
import { teacherBriefing } from './adaptive-tools.js';
import { TeacherError, type TeacherErrorCode, type TeacherRunner } from './agent.js';
import { finishCheckpoint, linkCheckpointFeedback } from './checkpoint.js';
import { buildSessionDigest, buildWeekDigest, feedbackOfJob, insertFeedback, type Feedback, type FeedbackKind, type SessionRef } from './feedback.js';
import { checkpointPrompt, sessionReviewPrompt, weekLetterPrompt } from './prompt.js';
import { UserLocks } from './userLock.js';

export type JobsConfig = Pick<Config, 'teacherJobMaxTurns' | 'teacherReviewsPerDay' | 'sessionIdleMs' | 'sessionMinMs' | 'jobTickMs'>
  & Partial<Pick<Config, 'teacherJobAttempts' | 'teacherJobRetryMs' | 'teacherJobRateLimitRetryMs'>>;

export interface JobLog {
  info: (obj: object, msg: string) => void;
  warn: (obj: object, msg: string) => void;
}

export interface JobsOptions {
  /** how long a run may go without renewing its lease before another process takes the job over */
  leaseMs?: number;
  /** name of this process in locked_by (default: host, pid and a random suffix) */
  instanceId?: string;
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

/** What a job needs to run (again), stored in teacher_jobs.payload. */
type JobPayload =
  | { session: SessionRef }
  | { monday: string }
  | { checkpointId: string; digest: CheckpointDigest };

export type JobStatus = 'queued' | 'running' | 'retry' | 'done' | 'failed';

interface JobRow {
  id: string;
  userId: string;
  kind: FeedbackKind;
  day: string;
  trigger: string;
  attempts: number;
  errorCode: string | null;
  payload: JobPayload;
}

interface Prepared {
  digest: unknown;
  fallback: () => FeedbackDraft;
  prompt: () => Promise<string>;
  fallbackTitle: string;
}

/** Failures after which the model is left alone for a while – and which are not retried. */
const HARD_FAILURES: string[] = ['auth', 'billing'];
/** Failures that are tried again later. */
const TRANSIENT_FAILURES: string[] = ['timeout', 'unavailable', 'busy', 'internal', 'rate_limit'];
const BACKOFF_MS = 2 * 3_600_000;
/** How far back the scheduler looks for a session. */
const LOOKBACK_MS = 12 * 3_600_000;
/** The learner is busy with the teacher (chat, a job in another process): try again this much later. */
const BUSY_DELAY_MS = 60_000;
const DEFAULT_LEASE_MS = 120_000;
/** Due jobs one tick runs at most (the rest follow with the next tick). */
const MAX_DUE_PER_TICK = 20;
/** Namespace of the advisory lock that serialises the daily limit check and the claim of a session review. */
const CLAIM_LOCK_NS = 712038;

export type EndSessionStatus = 'started' | 'exists' | 'limit' | 'nothing';

export interface AutoStatus {
  /** automatic reviews today / allowed per day */
  reviewsToday: number;
  reviewsPerDay: number;
  /** a job is running (or about to) right now */
  running: boolean;
  last: {
    kind: FeedbackKind; at: string; source: 'teacher' | 'auto' | null; status: JobStatus; errorCode: string | null; message: string | null;
    /** runs of the model so far / at most */
    attempts: number; maxAttempts: number;
    /** status 'retry': when the teacher tries again */
    nextRunAt: string | null;
  } | null;
  /** the next job the teacher will try again (also when a newer job has finished since) */
  retry: { kind: FeedbackKind; nextRunAt: string; attempts: number; maxAttempts: number; errorCode: string | null; interim: boolean } | null;
}

const FAILURE_TEXT: Partial<Record<string, ServerMsgKey>> = {
  rate_limit: 'autoRateLimit', auth: 'autoAuth', billing: 'autoBilling', timeout: 'autoTimeout', unavailable: 'autoUnavailable', busy: 'autoUnavailable',
};

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

function rowToJob(r: Record<string, unknown>): JobRow {
  return {
    id: String(r.id), userId: r.user_id as string, kind: r.kind as FeedbackKind, day: r.day as string, trigger: r.trigger as string,
    attempts: r.attempts as number, errorCode: (r.error_code as string | null) ?? null, payload: r.payload as JobPayload,
  };
}

export class TeacherJobs {
  /** One model run per learner at a time, shared with the chat route. */
  readonly locks: UserLocks;
  readonly instanceId: string;
  private readonly leaseMs: number;
  private queue: Promise<unknown> = Promise.resolve();
  private timer: ReturnType<typeof setInterval> | null = null;
  private firstTick: ReturnType<typeof setTimeout> | null = null;
  private clock: () => Date = () => new Date();
  private ticking = false;
  /** closing: claim nothing new (a job reserved but not started is taken over by another process once its lease ends) */
  private closing = false;

  constructor(private sql: Sql, private runner: TeacherRunner, private config: JobsConfig, private log?: JobLog, opts: JobsOptions = {}) {
    this.locks = new UserLocks(sql, log);
    this.leaseMs = opts.leaseMs ?? DEFAULT_LEASE_MS;
    this.instanceId = opts.instanceId ?? `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
  }

  private get maxAttempts(): number {
    return Math.max(1, this.config.teacherJobAttempts ?? 3);
  }

  private retryDelay(attempt: number, code: string): number {
    if (code === 'rate_limit') return this.config.teacherJobRateLimitRetryMs ?? 60 * 60_000;
    const delays = this.config.teacherJobRetryMs?.length ? this.config.teacherJobRetryMs : [2 * 60_000, 15 * 60_000];
    return delays[Math.min(Math.max(attempt, 1), delays.length) - 1];
  }

  /** Tests move time forward instead of waiting twenty minutes. Schedules (next_run_at) follow it, leases do not. */
  setClock(now: () => Date): void {
    this.clock = now;
  }

  start(): void {
    if (this.timer || this.config.jobTickMs <= 0) return;
    const tick = () => void this.tick().catch((err) => this.log?.warn({ err: String(err) }, 'teacher job tick failed'));
    this.timer = setInterval(tick, this.config.jobTickMs);
    this.timer.unref?.();
    // soon after a start, pick up what a previous process left behind (retries, interrupted runs)
    this.firstTick = setTimeout(tick, Math.min(5_000, this.config.jobTickMs));
    this.firstTick.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.firstTick) clearTimeout(this.firstTick);
    this.timer = null;
    this.firstTick = null;
  }

  /** Stop the scheduler, let running jobs finish and hand the lock connection back. */
  async close(): Promise<void> {
    this.closing = true;
    this.stop();
    await this.idle();
    await this.locks.close();
  }

  private pending = new Set<Promise<unknown>>();

  /** Run a check in the background of a request (it may enqueue a job); failures are logged, never thrown. */
  background(fn: () => Promise<unknown>): void {
    const p = fn().catch((err) => this.log?.warn({ err: String(err) }, 'teacher background check failed'));
    this.pending.add(p);
    void p.finally(() => this.pending.delete(p));
  }

  /** Resolves when every background check and every queued job of this process has finished (retries due later are not waited for). */
  async idle(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending]);
    let q: Promise<unknown>;
    do {
      q = this.queue;
      await q.catch(() => {});
    } while (q !== this.queue);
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

  private async reviewsOn(userId: string, day: string, sql: Sql = this.sql): Promise<number> {
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM teacher_jobs WHERE user_id = ${userId} AND kind = 'session' AND day = ${day}`;
    return n as number;
  }

  /**
   * Create the job, reserved for this process for one lease. Null when it exists already (another tick, another
   * replica, an earlier explicit request); 'limit' when a session review would exceed the daily limit – checked
   * and claimed under one lock, so concurrent requests cannot both squeeze in.
   */
  private async claim(userId: string, kind: FeedbackKind, key: string, day: string, trigger: string, payload: JobPayload): Promise<string | null | 'limit'> {
    return tx(this.sql, async (t) => {
      if (kind === 'session') {
        await t`SELECT pg_advisory_xact_lock(${CLAIM_LOCK_NS}::int4, hashtext(${userId}))`;
        if ((await this.reviewsOn(userId, day, t)) >= this.config.teacherReviewsPerDay) return 'limit' as const;
      }
      const rows = await t`
        INSERT INTO teacher_jobs (user_id, kind, job_key, day, trigger, status, payload, next_run_at, locked_by, locked_until)
        VALUES (${userId}, ${kind}, ${key}, ${day}, ${trigger}, 'queued', ${t.json(payload as never)}, ${this.clock()}, ${this.instanceId}, now() + ${this.leaseMs} * interval '1 millisecond')
        ON CONFLICT (user_id, kind, job_key) DO NOTHING RETURNING id`;
      return rows.length ? String(rows[0].id) : null;
    });
  }

  /**
   * Look for sessions that have ended and review them, then run the jobs that are due (retries, runs of a
   * process that died). Called by the timer; tests call it directly. Returns the number of jobs that ran.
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
        if (this.closing) break;
        const userId = u.user_id as string;
        const user = await store.getUser(this.sql, userId);
        if (!user.settings.autoReview) continue;
        const session = await this.lastSession(userId);
        if (!session) continue;
        if (now.getTime() - session.lastAt.getTime() < this.config.sessionIdleMs) continue;
        if (session.activeMs < this.config.sessionMinMs) continue;
        if ((await this.reviewsOn(userId, session.day)) >= this.config.teacherReviewsPerDay) continue;
        const jobId = await this.claim(userId, 'session', session.key, session.day, 'idle', { session: sessionRef(session) });
        if (!jobId || jobId === 'limit') continue;
        if (await this.enqueue(() => this.runOne(() => this.acquire(jobId)))) ran++;
      }
      for (let i = 0; i < MAX_DUE_PER_TICK && !this.closing; i++) {
        if (!(await this.enqueue(() => this.runOne(() => this.claimDue())))) break;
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
    const jobId = await this.claim(userId, 'session', session.key, day, 'explicit', { session: sessionRef(session) });
    if (jobId === 'limit') return { status: 'limit' };
    if (!jobId) return { status: 'exists' };
    this.kick(jobId);
    return { status: 'started' };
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
      const jobId = await this.claim(userId, 'week', monday, day, 'app-open', { monday: lastMonday });
      if (!jobId || jobId === 'limit') return false;
      this.kick(jobId);
      return true;
    } catch (err) {
      this.log?.warn({ err: String(err) }, 'weekly letter check failed');
      return false;
    }
  }

  // ---------------------------------------------------------------- checkpoint

  /** Close the open checkpoint (when its tasks are done, or on request with what is there) and have it evaluated. */
  async checkpoint(userId: string, day: string, opts: { onlyWhenComplete?: boolean } = {}): Promise<boolean> {
    const done = await finishCheckpoint(this.sql, userId, day, opts);
    if (!done) return false;
    const jobId = await this.claim(userId, 'checkpoint', done.id, day, opts.onlyWhenComplete ? 'complete' : 'explicit', { checkpointId: done.id, digest: done.digest });
    if (!jobId || jobId === 'limit') return false;
    this.kick(jobId);
    return true;
  }

  // ---------------------------------------------------------------- claiming and running

  /** Run a job this process has just created (in the queue of this process, see idle()). */
  private kick(jobId: string): void {
    void this.enqueue(() => this.runOne(() => this.acquire(jobId)));
  }

  private leaseSql() {
    return this.sql`now() + ${this.leaseMs} * interval '1 millisecond'`;
  }

  /** Take a job this process created – unless another process has taken it over since (its reservation ran out). */
  private async acquire(jobId: string): Promise<JobRow | null> {
    const [row] = await this.sql`
      UPDATE teacher_jobs SET status = 'running', attempts = attempts + 1, locked_by = ${this.instanceId}, locked_until = ${this.leaseSql()}
      WHERE id = ${jobId} AND (
        (status IN ('queued', 'retry') AND (locked_by = ${this.instanceId} OR locked_until IS NULL OR locked_until < now()))
        OR (status = 'running' AND locked_until < now()))
      RETURNING *`;
    return row ? rowToJob(row) : null;
  }

  /** Take the next due job of any learner: a retry, a queued job nobody runs, a run whose process died. */
  private async claimDue(): Promise<JobRow | null> {
    const [row] = await this.sql`
      UPDATE teacher_jobs SET status = 'running', attempts = attempts + 1, locked_by = ${this.instanceId}, locked_until = ${this.leaseSql()}
      WHERE id = (
        SELECT id FROM teacher_jobs
        WHERE (status IN ('queued', 'retry') AND next_run_at <= ${this.clock()} AND (locked_until IS NULL OR locked_until < now()))
           OR (status = 'running' AND locked_until < now())
        ORDER BY next_run_at, id LIMIT 1
        FOR UPDATE SKIP LOCKED)
      RETURNING *`;
    if (row && (row.attempts as number) > 1) this.log?.info({ jobId: String(row.id), kind: row.kind, attempt: row.attempts }, 'teacher job: running again');
    return row ? rowToJob(row) : null;
  }

  /** Claim one job and run it; false when there was none. */
  private async runOne(claim: () => Promise<JobRow | null>): Promise<boolean> {
    if (this.closing) return false;
    const job = await claim();
    if (!job) return false;
    await this.execute(job);
    return true;
  }

  /** The job is ours (status running, our lease): keep the lease alive, take the learner's lock, run it. */
  private async execute(job: JobRow): Promise<void> {
    const beat = setInterval(() => {
      void this.sql`UPDATE teacher_jobs SET locked_until = ${this.leaseSql()} WHERE id = ${job.id} AND locked_by = ${this.instanceId} AND status = 'running'`
        .catch((err) => this.log?.warn({ err: String(err) }, 'teacher job: lease renewal failed'));
    }, Math.max(1_000, Math.floor(this.leaseMs / 4)));
    beat.unref?.();
    try {
      let release = null;
      try {
        release = await this.locks.tryAcquire(job.userId);
      } catch (err) {
        this.log?.warn({ err: String(err) }, 'teacher job: user lock unavailable');
      }
      if (!release) {
        await this.postpone(job, new Date(this.clock().getTime() + BUSY_DELAY_MS));
        return;
      }
      try {
        // between the claim and the lock another process may have finished it (it held the learner's lock)
        const [still] = await this.sql`SELECT 1 FROM teacher_jobs WHERE id = ${job.id} AND status = 'running' AND locked_by = ${this.instanceId}`;
        if (still) await this.guarded(job);
      } finally {
        await release();
      }
    } finally {
      clearInterval(beat);
    }
  }

  /** Not now (the learner is busy, the usage limit is still fresh): back to the queue without counting a run. */
  private async postpone(job: JobRow, until: Date, interim = false): Promise<void> {
    await this.sql`
      UPDATE teacher_jobs SET status = 'retry', attempts = greatest(attempts - 1, 0), next_run_at = ${until}, locked_by = NULL, locked_until = NULL,
        source = ${interim ? 'auto' : this.sql`source`}
      WHERE id = ${job.id} AND locked_by = ${this.instanceId} AND status = 'running'`;
  }

  // ---------------------------------------------------------------- running a job

  private async notes(userId: string) {
    const rows = await this.sql`SELECT id, topic, content, updated_at FROM teacher_notes WHERE user_id = ${userId} ORDER BY updated_at DESC LIMIT 12`;
    return rows.map((r) => ({ id: Number(r.id), topic: r.topic as string, content: (r.content as string).slice(0, 600), updated: new Date(r.updated_at as string).toISOString().slice(0, 10) }));
  }

  /**
   * Whether the model may run now: not without a teacher, not while an auth or billing failure is recent (the
   * rules answer then), and not while the usage limit is fresh (the job waits until it has passed).
   */
  private async modelGate(userId: string): Promise<{ run: true } | { run: false; until?: Date }> {
    if (this.runner.mode === 'aus') return { run: false };
    const [last] = await this.sql`
      SELECT error_code, error_at FROM teacher_jobs j WHERE user_id = ${userId} AND error_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM teacher_jobs k WHERE k.user_id = j.user_id AND k.source = 'teacher' AND k.status = 'done' AND k.finished_at > j.error_at)
      ORDER BY error_at DESC LIMIT 1`;
    if (!last) return { run: true };
    const since = this.clock().getTime() - new Date(last.error_at as string).getTime();
    if (HARD_FAILURES.includes(last.error_code as string) && since < BACKOFF_MS) return { run: false };
    const wait = this.retryDelay(1, 'rate_limit');
    if (last.error_code === 'rate_limit' && since < wait) return { run: false, until: new Date(new Date(last.error_at as string).getTime() + wait) };
    return { run: true };
  }

  /** Everything a job writes for the learner is in the learner's language (the language of the settings when the job runs). */
  private async prepare(job: JobRow, lang: Lang): Promise<Prepared> {
    const { userId, day } = job;
    if (job.kind === 'session') {
      const session = (job.payload as { session: SessionRef }).session;
      const before = await latestProfile(this.sql, userId, day);
      const profile = await computeAndStoreProfile(this.sql, userId, day, lang);
      const digest = await buildSessionDigest(this.sql, userId, day, session, profile, before, lang);
      const tomorrow = addDays(day, 1);
      const [pieces, lessons, user] = await Promise.all([store.getPieces(this.sql, userId), store.getLessons(this.sql, userId), store.getUser(this.sql, userId)]);
      const rules = ruleDirectives(profile, { today: tomorrow, completedLessons: [...completedLessonIds(lessons)], pieces, lang, naming: user.settings.naming });
      const fallback = () => ruleSessionFeedback(digest, profile, lang);
      return {
        digest, fallback, fallbackTitle: fallback().title,
        prompt: async () => sessionReviewPrompt({
          today: day, session: digest, ...(await teacherBriefing(this.sql, userId, day, { lang })), notes: await this.notes(userId),
          automatic_rules_tomorrow: rules.directives.map((d) => ({ kind: d.type, reason: d.reason })),
        }, lang),
      };
    }
    if (job.kind === 'week') {
      const monday = (job.payload as { monday: string }).monday;
      const profile = await computeAndStoreProfile(this.sql, userId, day, lang);
      const digest = await buildWeekDigest(this.sql, userId, monday, lang);
      const fallback = () => ruleWeekLetter(digest, profile, Math.abs(Math.round(Date.parse(monday) / (7 * 86_400_000))), lang);
      return {
        digest, fallback, fallbackTitle: fallback().title,
        prompt: async () => weekLetterPrompt({ today: day, last_week: digest, ...(await teacherBriefing(this.sql, userId, day, { lang })), notes: await this.notes(userId) }, lang),
      };
    }
    const { digest } = job.payload as { digest: CheckpointDigest };
    const profile = await computeAndStoreProfile(this.sql, userId, day, lang);
    const fallback = () => ruleCheckpointFeedback(digest, profile, lang);
    return {
      digest, fallback, fallbackTitle: fallback().title,
      prompt: async () => checkpointPrompt({ today: day, checkpoint: digest, ...(await teacherBriefing(this.sql, userId, day, { lang })), notes: await this.notes(userId) }, lang),
    };
  }

  /** The checkpoint points at the feedback written about it. */
  private async linkFeedback(job: JobRow): Promise<void> {
    if (job.kind !== 'checkpoint') return;
    const fb = await feedbackOfJob(this.sql, job.userId, job.id);
    if (fb) await linkCheckpointFeedback(this.sql, (job.payload as { checkpointId: string }).checkpointId, fb.id);
  }

  /** The feedback of the rules – unless the job has feedback already (an earlier interim one). */
  private async writeFallback(job: JobRow, prepared: Prepared): Promise<void> {
    if (!(await feedbackOfJob(this.sql, job.userId, job.id))) {
      await insertFeedback(this.sql, job.userId, { ...prepared.fallback(), kind: job.kind, source: 'auto', day: job.day, jobId: job.id, digest: prepared.digest });
    }
    await this.linkFeedback(job);
  }

  /** A finished job: the weekly letter is remembered for the week. */
  private async afterFinish(job: JobRow): Promise<void> {
    if (job.kind === 'week') await this.sql`UPDATE users SET stats = stats || ${this.sql.json({ lastWeeklyReview: job.day })} WHERE id = ${job.userId}`;
  }

  /**
   * The common shape of every run: prepare the digest, let the teacher write (when there is one), retry or fall
   * back to the rules, record what happened. Never throws.
   */
  private async guarded(job: JobRow): Promise<void> {
    const { userId, kind, id: jobId, day } = job;
    let prepared: Prepared | null = null;
    try {
      const lang = await store.userLang(this.sql, userId);
      prepared = await this.prepare(job, lang);
      if (job.attempts > this.maxAttempts) {
        // runs of this job keep dying with their process: do not try a fourth time
        await this.failure(job, prepared, job.errorCode ?? 'internal', 'interrupted too often', true);
        return;
      }
      const gate = await this.modelGate(userId);
      if (!gate.run && gate.until) {
        // the learner asked for it and is waiting: the rules answer for now
        const interim = job.trigger === 'explicit';
        if (interim) await this.writeFallback(job, prepared);
        await this.postpone(job, gate.until, interim);
        return;
      }
      if (!gate.run) {
        await this.writeFallback(job, prepared);
        await this.sql`
          UPDATE teacher_jobs SET status = 'done', source = 'auto', error_code = NULL, error = NULL, finished_at = ${this.clock()}, locked_by = NULL, locked_until = NULL
          WHERE id = ${jobId} AND status NOT IN ('done', 'failed')`;
        await this.afterFinish(job);
        return;
      }
      try {
        const res = await this.runner.run({ userId, day, lang, prompt: await prepared.prompt(), maxTurns: this.config.teacherJobMaxTurns, jobId, feedbackKind: kind });
        // the feedback normally arrives through give_feedback (which replaces an interim one); a plain answer is kept as well
        const [own] = await this.sql`SELECT id FROM teacher_feedback WHERE job_id = ${jobId} AND source = 'teacher' LIMIT 1`;
        if (!own) {
          await this.sql`DELETE FROM teacher_feedback WHERE job_id = ${jobId}`;
          await insertFeedback(this.sql, userId, { kind, source: 'teacher', day, jobId, title: prepared.fallbackTitle, body: res.text, tips: [], question: null, digest: prepared.digest });
        } else {
          await this.sql`DELETE FROM teacher_feedback WHERE job_id = ${jobId} AND source = 'auto'`;
          await this.sql`UPDATE teacher_feedback SET digest = ${this.sql.json(prepared.digest as never)} WHERE job_id = ${jobId}`;
        }
        await this.linkFeedback(job);
        await this.sql`
          UPDATE teacher_jobs SET status = 'done', source = 'teacher', error_code = NULL, error = NULL, error_at = NULL, turns = ${res.turns ?? null}, cost_usd = ${res.costUsd ?? null},
            tools = ${this.sql.json(res.tools as never)}, finished_at = ${this.clock()}, locked_by = NULL, locked_until = NULL
          WHERE id = ${jobId} AND status NOT IN ('done', 'failed')`;
        await this.afterFinish(job);
        this.log?.info({ kind, attempt: job.attempts, turns: res.turns, costUsd: res.costUsd, tools: res.tools.length }, 'teacher job finished');
        return;
      } catch (err) {
        const code = err instanceof TeacherError ? err.code : 'unavailable';
        const detail = String((err as Error)?.message ?? err).slice(0, 500);
        // half-written feedback of the failed run would stand next to the fallback
        await this.sql`DELETE FROM teacher_feedback WHERE job_id = ${jobId} AND source = 'teacher'`;
        await this.failure(job, prepared, code, detail, false);
      }
    } catch (err) {
      this.log?.warn({ kind, err: String((err as Error)?.stack ?? err) }, 'teacher job failed');
      await this.failure(job, prepared, 'internal', String((err as Error)?.message ?? err).slice(0, 500), false).catch((e) =>
        this.log?.warn({ kind, err: String(e) }, 'teacher job: could not record the failure'));
    }
  }

  /** A run failed: try again later (transient) or let the rules answer for good. */
  private async failure(job: JobRow, prepared: Prepared | null, code: string, detail: string, final: boolean): Promise<void> {
    const retry = !final && TRANSIENT_FAILURES.includes(code) && job.attempts < this.maxAttempts;
    if (retry) {
      const next = new Date(this.clock().getTime() + this.retryDelay(job.attempts, code));
      this.log?.warn({ kind: job.kind, code, detail, attempt: job.attempts, next: next.toISOString() }, 'teacher job: model failed, trying again later');
      // the learner asked for it and is waiting: the rules answer for now
      const interim = job.trigger === 'explicit' && prepared !== null;
      if (interim) await this.writeFallback(job, prepared!);
      await this.sql`
        UPDATE teacher_jobs SET status = 'retry', next_run_at = ${next}, error_code = ${code}, error = ${detail}, error_at = ${this.clock()},
          source = ${interim ? 'auto' : null}, locked_by = NULL, locked_until = NULL
        WHERE id = ${job.id} AND status NOT IN ('done', 'failed')`;
      return;
    }
    this.log?.warn({ kind: job.kind, code, detail, attempt: job.attempts }, 'teacher job: model failed, falling back to the rules');
    if (prepared) await this.writeFallback(job, prepared);
    await this.sql`
      UPDATE teacher_jobs SET status = 'failed', source = ${prepared ? 'auto' : null}, error_code = ${code}, error = ${detail}, error_at = ${this.clock()},
        finished_at = ${this.clock()}, locked_by = NULL, locked_until = NULL
      WHERE id = ${job.id} AND status NOT IN ('done', 'failed')`;
    await this.afterFinish(job);
  }

  /** For the settings page: what the automatic teacher did last, what it will try again, and how much of today's budget is used. */
  async status(userId: string, day: string, lang?: Lang): Promise<AutoStatus> {
    const l = await store.userLang(this.sql, userId, lang);
    const [[last], reviewsToday, [active], [retry]] = await Promise.all([
      this.sql`SELECT kind, status, source, error_code, attempts, next_run_at, created_at, finished_at FROM teacher_jobs WHERE user_id = ${userId} ORDER BY created_at DESC, id DESC LIMIT 1`,
      this.reviewsOn(userId, day),
      this.sql`SELECT count(*)::int AS n FROM teacher_jobs WHERE user_id = ${userId} AND status IN ('queued', 'running') AND (locked_until IS NULL OR locked_until > now())`,
      this.sql`SELECT kind, source, error_code, attempts, next_run_at FROM teacher_jobs WHERE user_id = ${userId} AND status = 'retry' ORDER BY next_run_at LIMIT 1`,
    ]);
    const message = (status: string, code: string | null): string | null => {
      if (!code) return null;
      if (status === 'retry') return serverText(l, code === 'rate_limit' ? 'autoRetryRateLimit' : 'autoRetry');
      if (status === 'failed') return serverText(l, FAILURE_TEXT[code] ?? 'autoFailed');
      return null;
    };
    const maxAttempts = this.maxAttempts;
    return {
      reviewsToday, reviewsPerDay: this.config.teacherReviewsPerDay, running: (active.n as number) > 0,
      last: last
        ? {
            kind: last.kind as FeedbackKind, at: iso(last.finished_at ?? last.created_at)!, source: last.source as 'teacher' | 'auto' | null,
            status: last.status as JobStatus, errorCode: last.error_code as string | null, message: message(last.status as string, last.error_code as string | null),
            attempts: last.attempts as number, maxAttempts, nextRunAt: last.status === 'retry' ? iso(last.next_run_at) : null,
          }
        : null,
      retry: retry
        ? { kind: retry.kind as FeedbackKind, nextRunAt: iso(retry.next_run_at)!, attempts: retry.attempts as number, maxAttempts, errorCode: retry.error_code as string | null, interim: retry.source === 'auto' }
        : null,
    };
  }
}

function sessionRef(s: Session): SessionRef {
  return { attemptIds: s.attemptIds, drillIds: s.drillIds, minutes: s.minutes };
}
