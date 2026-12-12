import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { pageContextSchema } from './pageContext.js';
import * as adaptive from '../adaptive.js';
import { clientDay } from '../app.js';
import type { Sql } from '../db.js';
import type { ChatKind, ChatMessage, ChatModelsResponse } from '../../shared/teacherChat.js';
import { serverText } from '../messages.js';
import { httpError } from '../store.js';
import type { TeacherRunner } from './agent.js';
import { registerChangeRoutes } from './changes.js';
import { checkpointState, startCheckpoint } from './checkpoint.js';
import { listDirectives, revokeDirective } from './directives.js';
import { deleteFeedback, latestUnseen, listFeedback, markSeen } from './feedback.js';
import type { TeacherJobs } from './jobs.js';
import { cleanName, loadAttachment, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_MESSAGE, sniffImage, storeAttachment } from './attachments.js';
import type { ChatRuns } from './runs.js';
import { createThread, deleteThread, getThreadRow, latestThread, listThreads, threadFromRow, threadMessages, updateThread } from './threads.js';

export { buildTeacherPrompt } from './chatContext.js';

export type TeacherKind = ChatKind;
export type { ChatMessage };

const sendSchema = z.object({ kind: z.enum(['chat', 'evaluation', 'weekly']), message: z.string().trim().min(1).max(4000).optional() });
const threadSendSchema = z.object({
  kind: z.enum(['chat', 'evaluation', 'weekly']),
  message: z.string().trim().max(4000).optional(),
  attachmentIds: z.array(z.string()).max(MAX_ATTACHMENTS_PER_MESSAGE).optional(),
  /** what the learner sees while writing (the floating chat); cut to size by the server */
  context: pageContextSchema.optional(),
});

/** Messages of the conversation the old single-chat endpoints show: the most recent thread that is not archived. */
export async function listMessages(sql: Sql, userId: string, limit = 60): Promise<ChatMessage[]> {
  const thread = await latestThread(sql, userId);
  return thread ? threadMessages(sql, thread.id as string, { limit }) : [];
}

/** Open an SSE response on a hijacked reply; returns the writer and a signal that aborts when the client leaves. */
function openSse(reply: FastifyReply): { write: (event: string, data: unknown, id?: number) => void; signal: AbortSignal; end: () => void } {
  reply.hijack();
  const res = reply.raw;
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
  const abort = new AbortController();
  const ping = setInterval(() => {
    if (!res.writableEnded) res.write(': ping\n\n');
  }, 15_000);
  res.on('close', () => abort.abort());
  return {
    write: (event, data, id) => {
      if (!res.writableEnded) res.write(`${id !== undefined ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    signal: abort.signal,
    end: () => {
      clearInterval(ping);
      if (!res.writableEnded) res.end();
    },
  };
}

export function registerTeacherRoutes(api: FastifyInstance, deps: { sql: Sql; teacher: TeacherRunner; jobs: TeacherJobs; chat: ChatRuns; models: ChatModelsResponse }): void {
  const { sql, jobs, chat, models } = deps;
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

  // ---- the old single conversation (the most recent thread); "clear" archives, nothing is deleted
  api.get('/teacher/messages', async (req) => ({ messages: await listMessages(sql, req.user.id) }));

  api.delete('/teacher/messages', async (req, reply) => {
    await sql`UPDATE chat_threads SET archived_at = now() WHERE user_id = ${req.user.id} AND archived_at IS NULL`;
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

  // ---- threads
  const threadOf = async (req: { user: { id: string }; params: unknown }) => {
    const row = await getThreadRow(sql, req.user.id, param(req, 'id'));
    if (!row) throw httpError(404, 'not_found', 'threadNotFound');
    return row;
  };

  api.get('/teacher/threads', async (req) => {
    const { archived } = z.object({ archived: z.enum(['0', '1', 'true', 'false']).optional() }).parse(req.query);
    return { threads: await listThreads(sql, req.user.id, req.lang, { archived: archived === '1' || archived === 'true' }) };
  });

  api.post('/teacher/threads', async (req, reply) => {
    // continuedFrom: the chat this one continues ("Neuen Chat beginnen" / "/new"); its gist goes to the teacher once
    const body = z.object({ title: z.string().trim().max(120).optional(), continuedFrom: z.string().max(64).optional() }).parse(req.body ?? {});
    const row = await createThread(sql, req.user.id, body.title, body.continuedFrom);
    return reply.code(201).send({ thread: threadFromRow(row, req.lang) });
  });

  api.get('/teacher/threads/:id', async (req) => {
    const row = await threadOf(req);
    const { limit } = z.object({ limit: z.coerce.number().int().min(1).max(500).optional() }).parse(req.query);
    const [messages, runs] = await Promise.all([threadMessages(sql, row.id as string, { limit: limit ?? 200 }), chat.activeRuns(req.user.id, row.id as string)]);
    return { thread: threadFromRow(row, req.lang), messages, runs };
  });

  api.get('/teacher/models', async () => models);

  api.patch('/teacher/threads/:id', async (req) => {
    const body = z.object({
      title: z.string().trim().max(120).optional(), archived: z.boolean().optional(),
      // null: back to the default
      model: z.string().max(100).nullable().optional(), effort: z.enum(['low', 'medium', 'high']).nullable().optional(),
    }).parse(req.body ?? {});
    if (body.model && !models.models.some((m) => m.id === body.model)) throw httpError(400, 'model_not_allowed', 'modelNotAllowed');
    if (!(await updateThread(sql, req.user.id, param(req, 'id'), body))) throw httpError(404, 'not_found', 'threadNotFound');
    return { thread: threadFromRow((await getThreadRow(sql, req.user.id, param(req, 'id')))!, req.lang) };
  });

  // deleting a thread deletes it for good: messages, runs, events, images and the teacher's transcript of it
  // (archiving is PATCH { archived: true }). Not while the teacher is still working on it.
  api.delete('/teacher/threads/:id', async (req, reply) => {
    const outcome = await deleteThread(sql, req.user.id, param(req, 'id'));
    if (outcome === 'not_found') throw httpError(404, 'not_found', 'threadNotFound');
    if (outcome === 'busy') throw httpError(409, 'thread_busy', 'threadBusy');
    return reply.code(204).send();
  });

  // ---- runs: send (queues), follow (SSE with replay), stop
  // ---- images for a message: raw body (Content-Type image/png|jpeg|webp|gif or application/octet-stream), the file
  // name in ?name=. The type is taken from the magic bytes; a claimed type that does not match is refused.
  api.post('/teacher/attachments', { bodyLimit: MAX_ATTACHMENT_BYTES }, async (req, reply) => {
    const data = req.body;
    if (!Buffer.isBuffer(data) || data.length === 0) throw httpError(415, 'attachment_type', 'attachmentType');
    const mime = sniffImage(data);
    const claimed = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (!mime || (claimed !== 'application/octet-stream' && claimed !== mime)) throw httpError(415, 'attachment_type', 'attachmentType');
    const { name } = z.object({ name: z.string().max(300).optional() }).parse(req.query);
    return reply.code(201).send(await storeAttachment(sql, req.user.id, data, mime, cleanName(name, mime)));
  });

  api.get('/teacher/attachments/:id', async (req, reply) => {
    const a = await loadAttachment(sql, req.user.id, param(req, 'id'));
    if (!a) throw httpError(404, 'not_found', 'attachmentNotFound');
    return reply
      .header('content-type', a.mime)
      .header('content-length', a.data.length)
      .header('cache-control', 'private, max-age=31536000, immutable')
      .header('x-content-type-options', 'nosniff')
      .header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(a.name)}`)
      .send(a.data);
  });

  api.post('/teacher/threads/:id/messages', async (req, reply) => {
    const body = threadSendSchema.parse(req.body);
    if (body.kind === 'chat' && !body.message && !body.attachmentIds?.length) throw httpError(400, 'validation', 'messageMissing');
    if (runner.mode === 'aus') throw httpError(503, 'teacher_disabled', 'teacherDisabled');
    const row = await threadOf(req);
    const sent = await chat.send(req.user.id, row.id as string, body, clientDay(req), req.lang);
    return reply.code(202).send(sent);
  });

  api.get('/teacher/runs', async (req) => ({ runs: await chat.activeRuns(req.user.id) }));

  api.get('/teacher/runs/:id', async (req) => {
    const run = await chat.getRun(req.user.id, param(req, 'id'));
    if (!run) throw httpError(404, 'not_found', 'runNotFound');
    return { run };
  });

  api.post('/teacher/runs/:id/stop', async (req) => {
    const run = await chat.stop(req.user.id, param(req, 'id'));
    if (!run) throw httpError(404, 'not_found', 'runNotFound');
    return { run };
  });

  // SSE: every RunEvent as `event: <type>`, `id: <seq>`, `data: <RunEvent>`; ends after run_done.
  // Reconnect with ?after=<last seq> (or the Last-Event-ID header).
  api.get('/teacher/runs/:id/events', async (req, reply) => {
    const { after } = z.object({ after: z.coerce.number().int().min(0).optional() }).parse(req.query);
    const lastId = Number(req.headers['last-event-id']);
    const from = after ?? (Number.isInteger(lastId) && lastId >= 0 ? lastId : 0);
    const run = await chat.getRun(req.user.id, param(req, 'id'));
    if (!run) throw httpError(404, 'not_found', 'runNotFound');
    const sse = openSse(reply);
    try {
      await chat.follow(run.id, from, (e) => sse.write(e.type, e, e.seq), sse.signal);
    } finally {
      sse.end();
    }
  });

  // The old endpoint of the single conversation: queues the message on the most recent thread and streams the run
  // in the old event format – start (user message), delta (text), tool (name), done (stored message), error.
  // The run does not depend on this request any more: closing the tab no longer aborts it.
  api.post('/teacher/run', async (req, reply) => {
    const body = sendSchema.parse(req.body);
    if (body.kind === 'chat' && !body.message) throw httpError(400, 'validation', 'messageMissing');
    if (runner.mode === 'aus') throw httpError(503, 'teacher_disabled', 'teacherDisabled');
    const userId = req.user.id;
    const thread = (await latestThread(sql, userId)) ?? (await createThread(sql, userId));
    const { run, userMessage } = await chat.send(userId, thread.id as string, body, clientDay(req), req.lang);
    const sse = openSse(reply);
    sse.write('start', { userMessage });
    let texts = 0;
    try {
      await chat.follow(run.id, 0, (e) => {
        if (e.type === 'run_queued') return;
        if (e.type === 'block_start' && e.block.type === 'tool') sse.write('tool', { type: 'tool', name: e.block.name });
        else if (e.type === 'block_start' && e.block.type === 'text') {
          const text = (texts++ > 0 ? '\n\n' : '') + e.block.text;
          if (text) sse.write('delta', { type: 'delta', text });
        } else if (e.type === 'text_delta') sse.write('delta', { type: 'delta', text: e.text });
        else if (e.type === 'run_done') {
          if (e.status === 'error') sse.write('error', e.error ?? { code: 'unavailable', message: serverText(req.lang, 'teacherUnavailable') });
          else if (e.message) sse.write('done', { message: e.message });
          else sse.write('error', { code: 'stopped', message: serverText(req.lang, 'runStopped') });
        }
      }, sse.signal);
    } finally {
      sse.end();
    }
  });
}
