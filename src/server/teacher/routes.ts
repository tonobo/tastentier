import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import * as adaptive from '../adaptive.js';
import { clientDay } from '../app.js';
import type { Sql } from '../db.js';
import { formatDate, type Lang } from '../../shared/i18n/core.js';
import { serverText } from '../messages.js';
import * as store from '../store.js';
import { HttpError, httpError } from '../store.js';
import { TeacherError, teacherError, type TeacherEvent, type TeacherRunner } from './agent.js';
import { registerChangeRoutes } from './changes.js';
import { checkpointState, startCheckpoint } from './checkpoint.js';
import { listDirectives, revokeDirective } from './directives.js';
import { deleteFeedback, latestUnseen, listFeedback, markSeen } from './feedback.js';
import type { TeacherJobs } from './jobs.js';
import { evaluationPrompt, weeklyPrompt } from './prompt.js';
import type { Release } from './userLock.js';

const HISTORY_MESSAGES = 12;

export type TeacherKind = 'chat' | 'evaluation' | 'weekly';

/** What the chat shows as the learner's message for the two fixed requests, in the learner's language. */
const kindLabel = (kind: TeacherKind, lang: Lang) => (kind === 'evaluation' ? serverText(lang, 'kindEvaluation') : kind === 'weekly' ? serverText(lang, 'kindWeekly') : '');

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  kind: TeacherKind;
  content: string;
  tools: string[];
  createdAt: string;
}

export async function listMessages(sql: Sql, userId: string, limit = 60): Promise<ChatMessage[]> {
  const rows = await sql`SELECT id, role, kind, content, tools, created_at FROM chat_messages WHERE user_id = ${userId} ORDER BY id DESC LIMIT ${limit}`;
  return rows.reverse().map((r) => ({ id: String(r.id), role: r.role, kind: r.kind, content: r.content, tools: r.tools as string[], createdAt: new Date(r.created_at).toISOString() }));
}

/**
 * The teacher is stateless: every request carries the recent conversation and the notes are
 * available through get_profile. Volatile data goes into the user turn so the system prompt stays cacheable.
 */
export async function buildTeacherPrompt(sql: Sql, userId: string, day: string, request: string, lang?: Lang, omitMessageId?: string): Promise<string> {
  const l = await store.userLang(sql, userId, lang);
  // `omitMessageId`: the stored question this very request repeats (a retry) – it follows as the request itself
  const history = (await listMessages(sql, userId, HISTORY_MESSAGES)).filter((m) => m.id !== omitMessageId);
  // what the learner last read from the teacher outside the chat – an answer to its question must make sense
  const [fb] = await sql`SELECT day, kind, title, question FROM teacher_feedback WHERE user_id = ${userId} AND source = 'teacher' ORDER BY created_at DESC LIMIT 1`;
  const weekday = formatDate('en', day, { weekday: 'long' });
  const lines = history.map((m) => `${m.role === 'user' ? 'Learner' : 'Teacher'}: ${m.content.length > 1500 ? m.content.slice(0, 1500) + ' …' : m.content}`);
  return [
    '<context>',
    `Today is ${weekday}, ${day}.`,
    `The learner uses the app in ${l === 'de' ? 'German' : 'English'}: write to them in ${l === 'de' ? 'German' : 'English'} (see "Language" in your instructions).`,
    ...(fb ? [`Your last feedback on the start page (${fb.day}): "${fb.title}"${fb.question ? ` – with the question to the learner: "${fb.question}"` : ''}.`] : []),
    lines.length ? `Conversation so far (oldest message first):\n${lines.join('\n')}` : 'There is no conversation yet – this is the first contact.',
    '</context>',
    '',
    request,
  ].join('\n');
}

export function registerTeacherRoutes(api: FastifyInstance, deps: { sql: Sql; teacher: TeacherRunner; jobs: TeacherJobs }): void {
  const { sql, jobs } = deps;
  const runner = deps.teacher;
  const param = (req: { params: unknown }, name: string) => (req.params as Record<string, string>)[name];

  // ---- change log of the teacher: state of a change card and undo
  registerChangeRoutes(api, { sql, day: clientDay });

  api.get('/teacher/status', async (req) => ({ mode: runner.mode, enabled: runner.mode !== 'aus', model: runner.model, auto: await jobs.status(req.user.id, clientDay(req), req.lang) }));

  // ---- feedback: session reviews, weekly letters, checkpoints (from the teacher or rule-based)
  api.get('/feedback', async (req) => {
    const { limit } = z.object({ limit: z.coerce.number().int().min(1).max(100).optional() }).parse(req.query);
    return { feedback: await listFeedback(sql, req.user.id, limit ?? 30) };
  });
  api.get('/feedback/latest', async (req) => {
    const [feedback, status] = await Promise.all([latestUnseen(sql, req.user.id), jobs.status(req.user.id, clientDay(req), req.lang)]);
    return { feedback, pending: status.running };
  });
  api.post('/feedback/:id/seen', async (req, reply) => {
    if (!(await markSeen(sql, req.user.id, param(req, 'id')))) throw httpError(404, 'not_found', 'feedbackNotFound');
    return reply.code(204).send();
  });
  api.delete('/feedback/:id', async (req, reply) => {
    if (!(await deleteFeedback(sql, req.user.id, param(req, 'id')))) throw httpError(404, 'not_found', 'feedbackNotFound');
    return reply.code(204).send();
  });

  // ---- "Fertig für heute": review the session now (in the background)
  api.post('/session/end', async (req) => jobs.endSession(req.user.id, clientDay(req)));

  // ---- directives: what steers the plan, visible and revocable
  api.get('/directives', async (req) => {
    const day = clientDay(req);
    const coach = await adaptive.coach(sql, req.user.id, day, req.lang);
    const ended = (await listDirectives(sql, req.user.id, day, { ended: true })).filter((d) => d.status !== 'active' && d.source === 'teacher');
    return { directives: coach.directives, ended };
  });
  api.delete('/directives/:id', async (req, reply) => {
    if (!(await revokeDirective(sql, req.user.id, param(req, 'id')))) throw httpError(404, 'not_found', 'directiveNotFound');
    await adaptive.refreshUntouchedPlan(sql, req.user.id, clientDay(req), req.lang);
    return reply.code(204).send();
  });

  // ---- learner model
  api.get('/learner/profile', async (req) => {
    const day = clientDay(req);
    const profile = await adaptive.ensureProfile(sql, req.user.id, day, req.lang);
    return { profile, history: await adaptive.profileHistory(sql, req.user.id, day) };
  });
  api.get('/learner/coach', async (req) => adaptive.coach(sql, req.user.id, clientDay(req), req.lang));

  // ---- checkpoint ("Standortbestimmung")
  api.get('/checkpoint', async (req) => checkpointState(sql, req.user.id, clientDay(req), req.lang));
  api.post('/checkpoint/start', async (req) => startCheckpoint(sql, req.user.id, clientDay(req), req.lang));
  api.post('/checkpoint/finish', async (req) => {
    const day = clientDay(req);
    const started = await jobs.checkpoint(req.user.id, day);
    if (!started) throw httpError(400, 'checkpoint_empty', 'checkpointEmpty');
    return checkpointState(sql, req.user.id, day, req.lang);
  });

  api.get('/teacher/messages', async (req) => ({ messages: await listMessages(sql, req.user.id) }));

  api.delete('/teacher/messages', async (req, reply) => {
    await sql`DELETE FROM chat_messages WHERE user_id = ${req.user.id}`;
    return reply.code(204).send();
  });

  api.get('/teacher/notes', async (req) => {
    const rows = await sql`SELECT id, topic, content, created_at, updated_at FROM teacher_notes WHERE user_id = ${req.user.id} ORDER BY updated_at DESC`;
    return { notes: rows.map((r) => ({ id: String(r.id), topic: r.topic, content: r.content, createdAt: new Date(r.created_at).toISOString(), updatedAt: new Date(r.updated_at).toISOString() })) };
  });

  api.delete('/teacher/notes/:id', async (req, reply) => {
    const id = (req.params as { id: string }).id;
    if (!/^\d+$/.test(id)) throw httpError(404, 'not_found', 'noteNotFound');
    const rows = await sql`DELETE FROM teacher_notes WHERE user_id = ${req.user.id} AND id = ${id} RETURNING id`;
    if (!rows.length) throw httpError(404, 'not_found', 'noteNotFound');
    return reply.code(204).send();
  });

  // Server-sent events: delta (text), tool (name), done (stored message), error (friendly message).
  api.post('/teacher/run', async (req, reply) => {
    const body = z.object({ kind: z.enum(['chat', 'evaluation', 'weekly']), message: z.string().trim().min(1).max(4000).optional() }).parse(req.body);
    if (body.kind === 'chat' && !body.message) throw httpError(400, 'validation', 'messageMissing');
    const userId = req.user.id;
    const day = clientDay(req);
    if (runner.mode === 'aus') throw httpError(503, 'teacher_disabled', 'teacherDisabled');
    // one model run per learner, also across replicas and against the background jobs (see userLock.ts)
    let release: Release | null;
    try {
      release = await jobs.locks.tryAcquire(userId);
    } catch (err) {
      req.log.warn({ err: String(err) }, 'teacher user lock unavailable');
      throw httpError(503, 'teacher_unavailable', 'teacherUnavailable');
    }
    if (!release) throw httpError(409, 'teacher_busy', 'teacherBusy');
    const lang = req.lang;

    const abort = new AbortController();
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    const send = (event: string, data: unknown) => {
      if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const ping = setInterval(() => {
      if (!res.writableEnded) res.write(': ping\n\n');
    }, 15_000);
    res.on('close', () => {
      if (!res.writableEnded) abort.abort();
    });

    try {
      const request = body.kind === 'chat' ? body.message! : body.kind === 'evaluation' ? evaluationPrompt(lang) : weeklyPrompt(lang);
      const userContent = body.kind === 'chat' ? body.message! : kindLabel(body.kind, lang);
      // A retry after a failed run: the same question is still the last, unanswered message – it is not stored a
      // second time. Nothing is ever removed here; a different question or an answered one gets a new row.
      const [last] = await sql`SELECT id, role, kind, content, created_at FROM chat_messages WHERE user_id = ${userId} ORDER BY id DESC LIMIT 1`;
      const repeated = last && last.role === 'user' && last.kind === body.kind && last.content === userContent ? last : null;
      const prompt = await buildTeacherPrompt(sql, userId, day, request, lang, repeated ? String(repeated.id) : undefined);
      const [userRow] = repeated ? [repeated] : await sql`INSERT INTO chat_messages (user_id, role, kind, content) VALUES (${userId}, 'user', ${body.kind}, ${userContent}) RETURNING id, created_at`;
      send('start', { userMessage: { id: String(userRow.id), role: 'user', kind: body.kind, content: userContent, tools: [], createdAt: new Date(userRow.created_at).toISOString() } });

      const result = await runner.run({ userId, day, prompt, lang, signal: abort.signal, feedbackKind: body.kind === 'weekly' ? 'week' : 'session', onEvent: (e: TeacherEvent) => send(e.type, e) });
      const tools = [...new Set(result.tools)];
      const [row] = await sql`
        INSERT INTO chat_messages (user_id, role, kind, content, tools) VALUES (${userId}, 'assistant', ${body.kind}, ${result.text}, ${sql.json(tools)})
        RETURNING id, created_at`;
      if (body.kind === 'weekly') await sql`UPDATE users SET stats = stats || ${sql.json({ lastWeeklyReview: day })} WHERE id = ${userId}`;
      req.log.info({ kind: body.kind, tools: result.tools.length, turns: result.turns, costUsd: result.costUsd }, 'teacher run finished');
      send('done', { message: { id: String(row.id), role: 'assistant', kind: body.kind, content: result.text, tools, createdAt: new Date(row.created_at).toISOString() } });
    } catch (err) {
      const te = err instanceof TeacherError ? err : teacherError('unavailable', String(err));
      req.log.warn({ code: te.code, detail: te.message }, 'teacher run failed');
      send('error', { code: te.code, message: te.localized(lang) });
    } finally {
      clearInterval(ping);
      await release();
      res.end();
    }
  });
}
