// Detached chat runs: a learner message queues a run; a worker of this process (or of any other replica) takes the
// learner's lock (userLock.ts, shared with the background jobs), claims the oldest queued run and executes it,
// no matter whether a client is connected. Every change of the answer is a numbered event, kept in memory for the
// clients of this process and written to chat_run_events for everyone else (replay with ?after=seq).
//
// Lifecycle of a run: queued → running → done | error | stopped.
// - queued runs wait for the lock (a background review may hold it for minutes) – they never fail with "busy"
// - stop: a queued run is closed at once; a running one is aborted by its owner (directly, or via
//   stop_requested which the owner reads with every heartbeat)
// - a running run whose heartbeat stopped (crash, redeploy) is closed as an error by any process (tick)

import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { hostname } from 'node:os';
import type { BlockEvent, WithoutSeq } from '../../shared/chatBlocks.js';
import type { Lang } from '../../shared/i18n/core.js';
import type { ChatEffort, ChatKind, ChatMessage, ChatRun, PageContext, RunEvent, RunStatus } from '../../shared/teacherChat.js';
import type { Sql } from '../db.js';
import { serverText } from '../messages.js';
import { httpError } from '../store.js';
import { TEACHER_ERROR_CODES, TeacherError, teacherError, teacherErrorMessage, toolDescriber, type TeacherErrorCode, type TeacherEvent, type TeacherRunner } from './agent.js';
import { MAX_ATTACHMENTS_PER_MESSAGE, messageImages } from './attachments.js';
import { BlockWriter } from './blocks.js';
import { buildTeacherPrompt, buildUpdatePrompt } from './chatContext.js';
import { evaluationPrompt, weeklyPrompt } from './prompt.js';
import { pageContextBlock, sanitizePageContext, type pageContextSchema } from './pageContext.js';
import { PgSessionStore } from './sessionStore.js';
import { adoptOrphanMessages, autoTitle, getMessage, getThreadRow, insertMessage, isUuid, previousChatGist } from './threads.js';
import type { Release, UserLocks } from './userLock.js';

export interface ChatRunsOptions {
  instanceId?: string;
  /** how often every process looks for stale runs and for queued runs nobody works on */
  tickMs?: number;
  /** a running run without heartbeat for this long is considered dead */
  staleMs?: number;
  heartbeatMs?: number;
  /** how often a queued run tries to get the learner's lock */
  lockPollMs?: number;
  /** how often a client of a run of another process polls the database */
  pollMs?: number;
  /** queued runs per learner */
  maxQueued?: number;
  /** turns of a chat run */
  maxTurns?: number;
  /** events of a run are kept this long after it ended (the stored answer holds what they built) */
  eventRetentionMs?: number;
  /** an uploaded image that was never sent is removed after this long */
  uploadRetentionMs?: number;
  /** how often old events and unsent uploads are removed */
  pruneEveryMs?: number;
  /** an archived thread is deleted (with everything in it) this long after it was archived */
  archiveRetentionMs?: number;
  /** transcript lines of an SDK session no thread uses any more are removed after this long */
  orphanSessionRetentionMs?: number;
  /** models a thread may use; a thread's model outside this list falls back to `defaultModel` */
  models?: string[];
  /** model of threads without a choice (undefined: the runner's default) */
  defaultModel?: string;
}

interface Log {
  info: (obj: object, msg: string) => void;
  warn: (obj: object, msg: string) => void;
}

type Row = Record<string, unknown>;
type NewEvent = WithoutSeq<RunEvent>;

/** A run executed by this process. */
interface LiveRun {
  id: string;
  userId: string;
  seq: number;
  events: RunEvent[];
  listeners: Set<(e: RunEvent) => void>;
  abort: AbortController;
  stopRequested: boolean;
  /** the process is shutting down under the run */
  interrupted: boolean;
  pending: RunEvent[];
  /** the model the run uses */
  model?: string;
  flushing: Promise<void>;
  flushTimer: ReturnType<typeof setTimeout> | null;
}

/** What the learner sees as their message for the two fixed requests. */
export const kindLabel = (kind: ChatKind, lang: Lang) => (kind === 'evaluation' ? serverText(lang, 'kindEvaluation') : kind === 'weekly' ? serverText(lang, 'kindWeekly') : '');

export function runFromRow(r: Row): ChatRun {
  return {
    id: r.id as string,
    threadId: r.thread_id as string,
    status: r.status as RunStatus,
    kind: r.kind as ChatKind,
    userMessageId: String(r.user_message_id),
    assistantMessageId: r.assistant_message_id === null || r.assistant_message_id === undefined ? null : String(r.assistant_message_id),
    createdAt: new Date(r.created_at as string).toISOString(),
  };
}

/** The CLI's answer to `resume` when the materialised transcript holds no conversation. */
export const isLostSession = (err: unknown) => err instanceof TeacherError && /No conversation found with session ID/i.test(err.message);

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
  });

export class ChatRuns {
  readonly instanceId: string;
  private readonly opts: Required<Omit<ChatRunsOptions, 'instanceId' | 'models' | 'defaultModel'>> & Pick<ChatRunsOptions, 'models' | 'defaultModel'>;
  private live = new Map<string, LiveRun>();
  private draining = new Map<string, Promise<void>>();
  private again = new Set<string>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private closing = false;
  private prunedAt = 0;

  constructor(private sql: Sql, private runner: TeacherRunner, private locks: UserLocks, private log?: Log, opts: ChatRunsOptions = {}) {
    this.instanceId = opts.instanceId ?? `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
    this.opts = {
      tickMs: opts.tickMs ?? 3_000, staleMs: opts.staleMs ?? 30_000, heartbeatMs: opts.heartbeatMs ?? 2_000, lockPollMs: opts.lockPollMs ?? 500,
      pollMs: opts.pollMs ?? 400, maxQueued: opts.maxQueued ?? 5, maxTurns: opts.maxTurns ?? 12, models: opts.models, defaultModel: opts.defaultModel,
      eventRetentionMs: opts.eventRetentionMs ?? 7 * 24 * 3600_000, uploadRetentionMs: opts.uploadRetentionMs ?? 24 * 3600_000, pruneEveryMs: opts.pruneEveryMs ?? 3600_000,
      archiveRetentionMs: opts.archiveRetentionMs ?? 30 * 24 * 3600_000, orphanSessionRetentionMs: opts.orphanSessionRetentionMs ?? 24 * 3600_000,
    };
  }

  // ------------------------------------------------------------------ lifecycle

  /** Recover what a previous process left behind and keep looking for it. */
  start(): void {
    if (this.timer || this.opts.tickMs <= 0) return;
    const tick = () => void this.tick().catch((err) => this.log?.warn({ err: String(err) }, 'chat run tick failed'));
    this.timer = setInterval(tick, this.opts.tickMs);
    this.timer.unref?.();
    setTimeout(tick, 50).unref?.();
  }

  /** Stop taking runs; runs still working in this process end as interrupted. */
  async close(): Promise<void> {
    this.closing = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const live of this.live.values()) {
      live.interrupted = true;
      live.abort.abort();
    }
    await this.idle();
  }

  /** Resolves when no run of this process is queued for execution or running (tests). */
  async idle(): Promise<void> {
    while (this.draining.size) await Promise.all([...this.draining.values()]);
  }

  /** One round of housekeeping: close dead runs, pick up queued runs nobody works on. */
  async tick(): Promise<void> {
    const mine = [...this.live.keys()];
    const dead = await this.sql`
      UPDATE chat_runs SET status = 'error', error_code = 'interrupted', error = 'heartbeat lost', finished_at = now()
      WHERE status = 'running' AND (heartbeat_at IS NULL OR heartbeat_at < now() - ${this.opts.staleMs} * interval '1 millisecond')
        ${mine.length ? this.sql`AND id NOT IN ${this.sql(mine)}` : this.sql``}
      RETURNING id, lang`;
    for (const r of dead) {
      this.log?.warn({ runId: r.id }, 'chat run interrupted (no heartbeat)');
      await this.appendEvent(r.id as string, { type: 'run_done', status: 'error', message: null, error: { code: 'interrupted', message: serverText(r.lang as Lang, 'runInterrupted') } });
    }
    // rows a pod of the version before threads still wrote (rolling update) join the "earlier chat" thread
    const adopted = await adoptOrphanMessages(this.sql);
    if (adopted) this.log?.info({ adopted }, 'chat messages without a thread put into the earlier-chat thread');
    if (Date.now() - this.prunedAt >= this.opts.pruneEveryMs) {
      this.prunedAt = Date.now();
      await this.prune();
    }
    if (this.closing) return;
    const users = await this.sql`SELECT DISTINCT user_id FROM chat_runs WHERE status = 'queued'`;
    for (const u of users) this.kick(u.user_id as string);
  }

  /**
   * Retention (hourly, in every process; each statement is idempotent):
   * - events of runs that ended more than 7 days ago: they only served the live stream (the answer is stored as a
   *   message; a late client gets the outcome from the run itself, see follow)
   * - images that were uploaded but never sent (24 h); a sent image goes with its thread
   * - archived threads 30 days after they were archived, with their messages, runs, events, images and transcripts
   *   (cascade). The 30 days count from migration 013 at the earliest: chats archived before it get the full time.
   * - transcript lines of SDK sessions that no thread uses any more (a thread whose session could not be resumed got
   *   a new one; transcripts of deleted threads from before 013), after a day
   * Threads that are not archived, their messages and the teacher's notes are never touched.
   */
  async prune(): Promise<{ events: number; uploads: number; threads: number; transcripts: number }> {
    const ms = (n: number) => this.sql`${n} * interval '1 millisecond'`;
    const events = await this.sql`
      DELETE FROM chat_run_events e USING chat_runs r
      WHERE r.id = e.run_id AND r.status IN ('done', 'error', 'stopped') AND r.finished_at < now() - ${ms(this.opts.eventRetentionMs)}`;
    const uploads = await this.sql`DELETE FROM chat_attachments WHERE message_id IS NULL AND created_at < now() - ${ms(this.opts.uploadRetentionMs)}`;
    const old = await this.sql`
      SELECT t.id, t.user_id, t.sdk_session_id FROM chat_threads t
      WHERE t.archived_at IS NOT NULL
        AND greatest(t.archived_at, (SELECT applied_at FROM schema_migrations WHERE version = '013_chat_retention.sql')) < now() - ${ms(this.opts.archiveRetentionMs)}
        AND NOT EXISTS (SELECT 1 FROM chat_runs r WHERE r.thread_id = t.id AND r.status IN ('queued', 'running'))
      LIMIT 500`;
    let threads = 0;
    for (const t of old) {
      threads += await this.sql.begin(async (tx) => {
        await tx`DELETE FROM teacher_sdk_entries WHERE user_id = ${t.user_id as string} AND (thread_id = ${t.id as string} ${t.sdk_session_id ? tx`OR session_id = ${String(t.sdk_session_id)}` : tx``})`;
        // archived_at checked again: the learner may have restored or written to it in the meantime
        const gone = await tx`DELETE FROM chat_threads WHERE id = ${t.id as string} AND archived_at IS NOT NULL RETURNING id`;
        return gone.length;
      }) as number;
    }
    const transcripts = await this.sql`
      DELETE FROM teacher_sdk_entries e
      WHERE e.created_at < now() - ${ms(this.opts.orphanSessionRetentionMs)}
        AND NOT EXISTS (SELECT 1 FROM chat_threads t WHERE t.sdk_session_id::text = e.session_id)
        AND NOT EXISTS (SELECT 1 FROM teacher_sdk_entries n WHERE n.session_id = e.session_id AND n.created_at >= now() - ${ms(this.opts.orphanSessionRetentionMs)})`;
    const counts = { events: events.count, uploads: uploads.count, threads, transcripts: transcripts.count };
    if (counts.events || counts.uploads || counts.threads || counts.transcripts) this.log?.info(counts, 'chat housekeeping: old run events, unsent uploads, archived threads and unused transcripts removed');
    return counts;
  }

  // ------------------------------------------------------------------ API

  /** Queue a learner message on a thread. */
  async send(
    userId: string, threadId: string, input: { kind: ChatKind; message?: string; attachmentIds?: string[]; context?: z.input<typeof pageContextSchema> }, day: string, lang: Lang,
  ): Promise<{ run: ChatRun; userMessage: ChatMessage }> {
    const thread = await getThreadRow(this.sql, userId, threadId);
    if (!thread) throw httpError(404, 'not_found', 'threadNotFound');
    const attachmentIds = [...new Set(input.attachmentIds ?? [])];
    if (attachmentIds.length > MAX_ATTACHMENTS_PER_MESSAGE) throw httpError(400, 'attachment_too_many', 'attachmentTooMany');
    if (!attachmentIds.every(isUuid)) throw httpError(400, 'attachment_invalid', 'attachmentInvalid');
    const content = input.kind === 'chat' ? (input.message ?? '').trim() : kindLabel(input.kind, lang);
    if (!content && !attachmentIds.length) throw httpError(400, 'validation', 'messageMissing');
    const pageContext = input.context && input.kind === 'chat' ? sanitizePageContext(input.context) : null;
    const [{ n }] = await this.sql`SELECT count(*)::int AS n FROM chat_runs WHERE user_id = ${userId} AND status = 'queued'`;
    if (n >= this.opts.maxQueued) throw httpError(429, 'teacher_queue_full', 'teacherQueueFull');

    const created = await this.sql.begin(async (t) => {
      // the images: the learner's own, uploaded and not sent yet – or those of the very message a retry repeats
      const images = attachmentIds.length
        ? await t`SELECT id, name, message_id FROM chat_attachments WHERE id IN ${t(attachmentIds)} AND user_id = ${userId} ORDER BY created_at, id FOR UPDATE`
        : [];
      if (images.length !== attachmentIds.length) throw httpError(400, 'attachment_invalid', 'attachmentInvalid');
      // A retry after a failed or stopped run: the same question (same text, same images) is still the learner's last
      // message and has no answer – it is not stored a second time. A different question or an answered one gets a new
      // row; nothing is removed, and an image never moves away from the message it was sent with.
      const [last] = await t`
        SELECT m.id, (SELECT coalesce(array_agg(a.id::text), '{}') FROM chat_attachments a WHERE a.message_id = m.id) AS attachment_ids
        FROM chat_messages m
        WHERE m.thread_id = ${threadId} AND m.id = (SELECT max(id) FROM chat_messages WHERE thread_id = ${threadId} AND role = 'user')
          AND m.kind = ${input.kind} AND m.content = ${content}
          AND NOT EXISTS (SELECT 1 FROM chat_runs r WHERE r.user_message_id = m.id AND r.status IN ('queued', 'running', 'done'))
          -- no answer to it: not a partial one of a stopped run, and (rows from before threads) none after it
          AND NOT EXISTS (SELECT 1 FROM chat_messages a WHERE a.thread_id = m.thread_id AND a.role = 'assistant' AND (a.reply_to = m.id OR (a.reply_to IS NULL AND a.id > m.id)))`;
      const lastIds = (last?.attachment_ids as string[] | undefined) ?? [];
      const retry = !!last && lastIds.length === attachmentIds.length && attachmentIds.every((id) => lastIds.includes(id));
      if (images.some((a) => a.message_id !== null && !(retry && String(a.message_id) === String(last.id)))) {
        throw httpError(400, 'attachment_invalid', 'attachmentInvalid');
      }
      const messageId = retry
        ? last.id
        : (await t`INSERT INTO chat_messages (user_id, thread_id, role, kind, content) VALUES (${userId}, ${threadId}, 'user', ${input.kind}, ${content}) RETURNING id`)[0].id;
      if (images.length && !retry) await t`UPDATE chat_attachments SET message_id = ${messageId}, thread_id = ${threadId} WHERE id IN ${t(attachmentIds)} AND message_id IS NULL`;
      const [run] = await t`
        INSERT INTO chat_runs (user_id, thread_id, user_message_id, kind, day, lang, page_context)
        VALUES (${userId}, ${threadId}, ${messageId}, ${input.kind}, ${day}, ${lang}, ${pageContext ? t.json(pageContext as never) : null})
        RETURNING *`;
      await t`
        UPDATE chat_threads SET updated_at = now(), archived_at = NULL,
          title = CASE WHEN title IS NULL AND NOT title_manual THEN ${autoTitle(content || images.map((a) => a.name as string).join(', '))} ELSE title END
        WHERE id = ${threadId}`;
      return { run, messageId };
    });
    const userMessage = (await getMessage(this.sql, created.messageId as string))!;
    await this.appendEvent(created.run.id as string, { type: 'run_queued', userMessage });
    this.kick(userId);
    return { run: runFromRow(created.run), userMessage };
  }

  async getRun(userId: string, runId: string): Promise<ChatRun | null> {
    if (!isUuid(runId)) return null;
    const [row] = await this.sql`SELECT * FROM chat_runs WHERE id = ${runId} AND user_id = ${userId}`;
    return row ? runFromRow(row) : null;
  }

  async activeRuns(userId: string, threadId?: string): Promise<ChatRun[]> {
    const rows = await this.sql`
      SELECT * FROM chat_runs WHERE user_id = ${userId} AND status IN ('queued', 'running') ${threadId ? this.sql`AND thread_id = ${threadId}` : this.sql``}
      ORDER BY created_at`;
    return rows.map(runFromRow);
  }

  /** Stop a run: a queued one never starts, a running one is aborted (what it wrote so far is kept). */
  async stop(userId: string, runId: string): Promise<ChatRun | null> {
    if (!isUuid(runId)) return null;
    const [queued] = await this.sql`
      UPDATE chat_runs SET status = 'stopped', stop_requested = true, finished_at = now()
      WHERE id = ${runId} AND user_id = ${userId} AND status = 'queued' RETURNING *`;
    if (queued) {
      await this.appendEvent(runId, { type: 'run_done', status: 'stopped', message: null });
      return runFromRow(queued);
    }
    const [row] = await this.sql`
      UPDATE chat_runs SET stop_requested = (status = 'running') OR stop_requested WHERE id = ${runId} AND user_id = ${userId} RETURNING *`;
    if (!row) return null;
    const live = this.live.get(runId);
    if (live && row.status === 'running') this.requestStop(live);
    return runFromRow(row);
  }

  /** Events of a run after `after`, from the database. */
  async eventsAfter(runId: string, after = 0): Promise<RunEvent[]> {
    const rows = await this.sql`SELECT seq, data FROM chat_run_events WHERE run_id = ${runId} AND seq > ${after} ORDER BY seq`;
    return rows.map((r) => ({ ...(r.data as object), seq: r.seq as number, runId }) as RunEvent);
  }

  /**
   * Deliver the events of a run after `after` to `onEvent`: the replay, then live events until run_done (or until
   * `signal` aborts). Live from memory when this process executes the run, else by polling the database.
   */
  async follow(runId: string, after: number, onEvent: (e: RunEvent) => void, signal?: AbortSignal): Promise<void> {
    let last = after;
    let finished = false;
    const deliver = (e: RunEvent) => {
      if (finished || e.seq <= last) return;
      last = e.seq;
      onEvent(e);
      if (e.type === 'run_done') finished = true;
    };
    while (!finished && !signal?.aborted) {
      const live = this.live.get(runId);
      if (live) {
        // memory holds every event of the run from seq 1
        for (const e of live.events) deliver(e);
        if (finished) break;
        await new Promise<void>((resolve) => {
          const listener = (e: RunEvent | null) => {
            if (e) deliver(e);
            if (!e || finished) end();
          };
          const end = () => {
            live.listeners.delete(listener as (e: RunEvent) => void);
            signal?.removeEventListener('abort', end);
            resolve();
          };
          live.listeners.add(listener as (e: RunEvent) => void);
          signal?.addEventListener('abort', end, { once: true });
        });
        continue;
      }
      for (const e of await this.eventsAfter(runId, last)) deliver(e);
      if (finished) break;
      // The run ended but its last event is not there (its events were pruned, or could not be stored): tell the
      // client the outcome from the run itself instead of letting it wait forever.
      const [run] = await this.sql`SELECT status, assistant_message_id, error_code, lang FROM chat_runs WHERE id = ${runId}`;
      if (!run) break;
      if (run.status !== 'queued' && run.status !== 'running' && !this.live.has(runId)) {
        for (const e of await this.eventsAfter(runId, last)) deliver(e);
        if (!finished) deliver(await this.closingEvent(runId, last + 1, run));
        break;
      }
      await sleep(this.opts.pollMs, signal);
    }
  }

  /** run_done of an ended run, rebuilt from its row. */
  private async closingEvent(runId: string, seq: number, run: Row): Promise<RunEvent> {
    const status = run.status as Exclude<RunStatus, 'queued' | 'running'>;
    const message = run.assistant_message_id != null ? await getMessage(this.sql, run.assistant_message_id as string) : null;
    const code = (run.error_code as string | null) ?? 'unavailable';
    const lang = run.lang as Lang;
    const text = code === 'interrupted' ? serverText(lang, 'runInterrupted') : teacherErrorMessage((code in TEACHER_ERROR_CODES ? code : 'unavailable') as TeacherErrorCode, lang);
    return { type: 'run_done', seq, runId, status, message, ...(status === 'error' ? { error: { code, message: text } } : {}) };
  }

  // ------------------------------------------------------------------ execution

  /** Make sure this process works through the learner's queue. */
  kick(userId: string): void {
    if (this.closing) return;
    if (this.draining.has(userId)) {
      this.again.add(userId);
      return;
    }
    const p = this.drain(userId)
      .catch((err) => this.log?.warn({ err: String(err) }, 'chat run worker failed'))
      .finally(() => {
        this.draining.delete(userId);
        if (this.again.delete(userId)) this.kick(userId);
      });
    this.draining.set(userId, p);
  }

  private async hasQueued(userId: string): Promise<boolean> {
    const [row] = await this.sql`SELECT 1 FROM chat_runs WHERE user_id = ${userId} AND status = 'queued' LIMIT 1`;
    return !!row;
  }

  /** Wait for the learner's lock while a queued run exists; null when there is nothing left to do. */
  private async waitLock(userId: string): Promise<Release | null> {
    while (!this.closing) {
      if (!(await this.hasQueued(userId))) return null;
      try {
        const release = await this.locks.tryAcquire(userId);
        if (release) return release;
      } catch (err) {
        this.log?.warn({ err: String(err) }, 'chat run: user lock unavailable');
      }
      await sleep(this.opts.lockPollMs);
    }
    return null;
  }

  private async drain(userId: string): Promise<void> {
    while (!this.closing) {
      const release = await this.waitLock(userId);
      if (!release) return;
      try {
        const [row] = await this.sql`
          UPDATE chat_runs SET status = 'running', owner = ${this.instanceId}, heartbeat_at = now(), started_at = now()
          WHERE id = (SELECT id FROM chat_runs WHERE user_id = ${userId} AND status = 'queued' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
          RETURNING *`;
        if (!row) continue;
        await this.execute(row);
      } finally {
        await release();
      }
    }
  }

  private requestStop(live: LiveRun): void {
    if (live.stopRequested) return;
    live.stopRequested = true;
    live.abort.abort();
  }

  private emit(live: LiveRun, e: NewEvent): RunEvent {
    const ev = { ...e, seq: ++live.seq, runId: live.id } as RunEvent;
    live.events.push(ev);
    live.pending.push(ev);
    for (const l of live.listeners) l(ev);
    // deltas are written in small batches; everything else right away
    if (e.type === 'text_delta' || e.type === 'thinking_delta') {
      live.flushTimer ??= setTimeout(() => void this.flush(live), 100);
    } else void this.flush(live);
    return ev;
  }

  private flush(live: LiveRun): Promise<void> {
    if (live.flushTimer) clearTimeout(live.flushTimer);
    live.flushTimer = null;
    live.flushing = live.flushing.then(async () => {
      const batch = live.pending.splice(0);
      if (!batch.length) return;
      const rows = batch.map(({ seq, runId, ...data }) => ({ run_id: runId, seq, type: data.type, data: this.sql.json(data as never) }));
      try {
        await this.sql`INSERT INTO chat_run_events ${this.sql(rows as never, 'run_id', 'seq', 'type', 'data')} ON CONFLICT DO NOTHING`;
      } catch (err) {
        this.log?.warn({ err: String(err), runId: live.id }, 'chat run: events not stored');
      }
    });
    return live.flushing;
  }

  /** Add an event to a run that no process executes (queued, stopped, dead). */
  private async appendEvent(runId: string, e: NewEvent): Promise<void> {
    const { type } = e;
    await this.sql`
      INSERT INTO chat_run_events (run_id, seq, type, data)
      SELECT ${runId}, coalesce(max(seq), 0) + 1, ${type}, ${this.sql.json(e as never)} FROM chat_run_events WHERE run_id = ${runId}`;
  }

  private async execute(row: Row): Promise<void> {
    const runId = row.id as string;
    const userId = row.user_id as string;
    const threadId = row.thread_id as string;
    const kind = row.kind as ChatKind;
    const lang = row.lang as Lang;
    const day = row.day as string;
    const before = await this.eventsAfter(runId, 0);
    const live: LiveRun = {
      id: runId, userId, seq: before.at(-1)?.seq ?? 0, events: before, listeners: new Set(), abort: new AbortController(),
      stopRequested: !!row.stop_requested, interrupted: false, pending: [], flushing: Promise.resolve(), flushTimer: null,
    };
    this.live.set(runId, live);
    const heartbeat = setInterval(() => {
      void this.sql`UPDATE chat_runs SET heartbeat_at = now() WHERE id = ${runId} AND owner = ${this.instanceId} AND status = 'running' RETURNING stop_requested`
        .then(([r]) => {
          if (r?.stop_requested) this.requestStop(live);
        })
        .catch((err) => this.log?.warn({ err: String(err) }, 'chat run: heartbeat failed'));
    }, this.opts.heartbeatMs);
    const writer = new BlockWriter((e: BlockEvent) => this.emit(live, e));
    const started = Date.now();
    try {
      const userMessage = (await getMessage(this.sql, row.user_message_id as string))!;
      this.emit(live, { type: 'run_started', userMessage });
      if (live.stopRequested) throw new Error('stopped before the start');
      const thread = (await getThreadRow(this.sql, userId, threadId))!;
      const images = await messageImages(this.sql, userMessage.id);
      let request = kind === 'chat' ? userMessage.content : kind === 'evaluation' ? evaluationPrompt(lang) : weeklyPrompt(lang);
      if (images.length) {
        const note = `[The learner attached ${images.length} image(s) to this message: ${images.map((i) => i.name).join(', ')} – they are in front of this text.]`;
        request = request ? `${request}\n\n${note}` : `${note}\nThe learner sent the image(s) without text: say what you see that matters for their piano practice.`;
      }
      // the page the learner was on while writing (the floating chat): in front of the message, as data
      const pageContext = (row.page_context as PageContext | null) ?? null;
      if (pageContext) request = `${pageContextBlock(pageContext)}\n\n${request}`;
      // the model of the thread (a choice that is no longer allowed falls back to the default)
      const model = thread.model && (!this.opts.models || this.opts.models.includes(thread.model as string)) ? (thread.model as string) : this.opts.defaultModel;
      const effort = (thread.effort as ChatEffort | null) ?? undefined;
      live.model = model;
      await this.sql`UPDATE chat_runs SET model = ${model ?? null}, effort = ${effort ?? null} WHERE id = ${runId}`;

      // the thread's SDK session: resumed when the store holds it, else started with the thread's id for it
      // images become "[image: attachment <id>]" in the stored transcript (they are kept once, in chat_attachments)
      const store = new PgSessionStore(this.sql, userId, { threadId, images: images.map((i) => ({ id: i.id, data: i.data })) });
      const sessionId = (thread.sdk_session_id as string | null) ?? randomUUID();
      if (!thread.sdk_session_id) await this.sql`UPDATE chat_threads SET sdk_session_id = ${sessionId} WHERE id = ${threadId} AND sdk_session_id IS NULL`;
      const resume = await store.exists(sessionId);
      let prompt: string;
      if (resume) prompt = await buildUpdatePrompt(this.sql, userId, day, request, thread.last_answer_at ? new Date(thread.last_answer_at as string) : null);
      else {
        const [earlier] = await this.sql`SELECT 1 FROM chat_messages WHERE thread_id = ${threadId} AND coalesce(reply_to, id) < ${userMessage.id} LIMIT 1`;
        // a chat started from a long one ("Neuen Chat beginnen", /new): the gist of that one goes along, once
        const gist = earlier ? null : await previousChatGist(this.sql, userId, threadId);
        prompt = await buildTeacherPrompt(this.sql, userId, day, gist ? `${gist}\n\n${request}` : request, lang, undefined, { threadId, beforeId: userMessage.id, briefing: !earlier });
      }

      const describe = toolDescriber(lang);
      const onEvent = (e: TeacherEvent) => {
        if (e.type === 'delta') writer.delta(e.text);
        else writer.endTool(writer.tool(randomUUID(), e.name, describe.label(e.name), {}), 'ok');
      };
      const runWith = (session: { sessionId: string; resume: boolean }, text: string) =>
        this.runner.run({
          userId, day, prompt: text, lang, signal: live.abort.signal, maxTurns: this.opts.maxTurns, feedbackKind: kind === 'weekly' ? 'week' : 'session',
          blocks: writer, onEvent, session: { store, ...session }, ...(kind === 'chat' ? { request: userMessage.content } : {}),
          ...(model ? { model } : {}), ...(effort ? { effort } : {}), ...(images.length ? { images } : {}), ...(pageContext ? { pageContext } : {}),
        });
      let result;
      try {
        result = await runWith({ sessionId, resume }, prompt);
      } catch (err) {
        // The stored transcript cannot be resumed (the CLI does not find a conversation in it): the thread must not
        // be stuck for good. It gets a new session, told the conversation so far as text; the old rows stay.
        if (!resume || !isLostSession(err) || writer.hasContent() || live.stopRequested || live.interrupted) throw err;
        const fresh = randomUUID();
        this.log?.warn({ runId, threadId, sessionId }, 'chat run: the SDK session could not be resumed, starting a new one for the thread');
        await this.sql`UPDATE chat_threads SET sdk_session_id = ${fresh} WHERE id = ${threadId}`;
        const full = await buildTeacherPrompt(this.sql, userId, day, request, lang, undefined, { threadId, beforeId: userMessage.id, briefing: true });
        result = await runWith({ sessionId: fresh, resume: false }, full);
      }
      if (!writer.blocks.some((b) => b.type === 'text') && result.text.trim()) writer.text(result.text.trim());
      writer.failOpenTools(describe.failed(''));
      const status: RunStatus = live.stopRequested ? 'stopped' : 'done';
      const message = await this.finish(live, row, writer, result.tools, status, result.sessionId);
      if (kind === 'weekly' && status === 'done') await this.sql`UPDATE users SET stats = stats || ${this.sql.json({ lastWeeklyReview: day })} WHERE id = ${userId}`;
      this.log?.info({ runId, kind, tools: result.tools.length, turns: result.turns, costUsd: result.costUsd, ms: Date.now() - started }, 'chat run finished');
      this.emit(live, { type: 'run_done', status, message });
    } catch (err) {
      writer.failOpenTools(toolDescriber(lang).failed(''));
      if (live.stopRequested && !live.interrupted) {
        const message = await this.finish(live, row, writer, [], 'stopped').catch(() => null);
        this.emit(live, { type: 'run_done', status: 'stopped', message });
      } else {
        const te = live.interrupted ? null : err instanceof TeacherError ? err : teacherError('unavailable', String(err));
        const code = te?.code ?? 'interrupted';
        const text = te ? te.localized(lang) : serverText(lang, 'runInterrupted');
        this.log?.warn({ runId, code, detail: te?.message ?? 'shutdown' }, 'chat run failed');
        await this.sql`UPDATE chat_runs SET status = 'error', error_code = ${code}, error = ${(te?.message ?? 'shutdown').slice(0, 2000)}, finished_at = now() WHERE id = ${runId}`
          .catch((e) => this.log?.warn({ err: String(e) }, 'chat run: status not stored'));
        this.emit(live, { type: 'run_done', status: 'error', message: null, error: { code, message: text } });
      }
    } finally {
      clearInterval(heartbeat);
      await this.flush(live);
      this.live.delete(runId);
      for (const l of live.listeners) (l as (e: RunEvent | null) => void)(null);
    }
  }

  /** Store the answer (also a stopped one, when something was written) and close the run. */
  private async finish(live: LiveRun, row: Row, writer: BlockWriter, tools: string[], status: 'done' | 'stopped', sessionId?: string): Promise<ChatMessage | null> {
    const names = [...new Set([...tools, ...writer.blocks.flatMap((b) => (b.type === 'tool' ? [b.name] : []))])];
    const message = status === 'done' || writer.hasContent()
      ? await insertMessage(this.sql, { userId: live.userId, threadId: row.thread_id as string, role: 'assistant', kind: row.kind as ChatKind, content: writer.plainText(), blocks: writer.blocks, tools: names, replyTo: row.user_message_id as string, ...(live.model ? { model: live.model } : {}) })
      : null;
    await this.sql`UPDATE chat_runs SET status = ${status}, assistant_message_id = ${message ? message.id : null}, finished_at = now() WHERE id = ${live.id}`;
    await this.sql`
      UPDATE chat_threads SET updated_at = now(), last_answer_at = now(), sdk_session_id = coalesce(${sessionId ?? null}::uuid, sdk_session_id)
      WHERE id = ${row.thread_id as string}`;
    return message;
  }
}
