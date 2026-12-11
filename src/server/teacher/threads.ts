// Threads and messages of the teacher chat (the database side of src/shared/teacherChat.ts).

import type { Lang } from '../../shared/i18n/core.js';
import type { ChatAttachment, ChatBlock, ChatEffort, ChatKind, ChatMessage, ChatThread } from '../../shared/teacherChat.js';
import type { Sql } from '../db.js';
import { serverText } from '../messages.js';

/** The automatic title: the start of the first message, cut at a word. */
export function autoTitle(text: string, max = 60): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, '')} …`;
}

function attachmentJson(a: Row): ChatAttachment {
  return {
    id: a.id as string, mime: a.mime as ChatAttachment['mime'], name: a.name as string, bytes: a.bytes as number,
    ...(a.width != null ? { width: a.width as number } : {}), ...(a.height != null ? { height: a.height as number } : {}),
  };
}

/** Columns of a message for messageFromRow (alias m). */
const MESSAGE_COLS = (sql: Sql) => sql`
  m.id, m.thread_id, m.role, m.kind, m.content, m.blocks, m.tools, m.created_at, m.model,
  EXISTS (SELECT 1 FROM chat_runs r WHERE r.user_message_id = m.id AND r.status = 'queued') AS queued,
  (SELECT coalesce(json_agg(json_build_object('id', a.id, 'mime', a.mime, 'name', a.name, 'width', a.width, 'height', a.height, 'bytes', a.bytes) ORDER BY a.created_at, a.id), '[]')
   FROM chat_attachments a WHERE a.message_id = m.id) AS attachments`;

type Row = Record<string, unknown>;

export function threadFromRow(r: Row, lang: Lang): ChatThread {
  return {
    id: r.id as string,
    title: (r.title as string | null) ?? serverText(lang, r.legacy ? 'threadEarlier' : 'threadNew'),
    createdAt: new Date(r.created_at as string).toISOString(),
    updatedAt: new Date(r.updated_at as string).toISOString(),
    archived: !!r.archived_at,
    activeRunId: (r.active_run_id as string | null) ?? null,
    model: (r.model as string | null) ?? null,
    effort: (r.effort as ChatEffort | null) ?? null,
  };
}

/** Messages from before 010 have no blocks: their text is one text block. */
export function messageFromRow(r: Row): ChatMessage {
  const role = r.role as 'user' | 'assistant';
  let blocks = (r.blocks as ChatBlock[] | null) ?? [];
  if (!blocks.length && role === 'assistant' && r.content) blocks = [{ type: 'text', text: r.content as string }];
  return {
    id: String(r.id),
    threadId: (r.thread_id as string | null) ?? '',
    role,
    kind: (r.kind === 'checkpoint' ? 'chat' : r.kind) as ChatKind,
    content: r.content as string,
    blocks,
    tools: (r.tools as string[] | null) ?? [],
    ...(r.queued ? { queued: true } : {}),
    ...(Array.isArray(r.attachments) && r.attachments.length ? { attachments: (r.attachments as Row[]).map(attachmentJson) } : {}),
    ...(r.model ? { model: r.model as string } : {}),
    createdAt: new Date(r.created_at as string).toISOString(),
  };
}

const THREAD_COLS = (sql: Sql) => sql`
  t.id, t.title, t.legacy, t.archived_at, t.created_at, t.updated_at, t.sdk_session_id, t.last_answer_at, t.title_manual, t.model, t.effort,
  (SELECT r.id FROM chat_runs r WHERE r.thread_id = t.id AND r.status IN ('queued', 'running')
   ORDER BY (r.status = 'running') DESC, r.created_at LIMIT 1) AS active_run_id`;

export async function listThreads(sql: Sql, userId: string, lang: Lang, opts: { archived?: boolean; limit?: number } = {}): Promise<ChatThread[]> {
  const rows = await sql`
    SELECT ${THREAD_COLS(sql)} FROM chat_threads t
    WHERE t.user_id = ${userId} AND ${opts.archived ? sql`t.archived_at IS NOT NULL` : sql`t.archived_at IS NULL`}
    ORDER BY t.updated_at DESC, t.created_at DESC LIMIT ${opts.limit ?? 100}`;
  return rows.map((r) => threadFromRow(r, lang));
}

export async function getThreadRow(sql: Sql, userId: string, threadId: string): Promise<Row | null> {
  if (!isUuid(threadId)) return null;
  const [row] = await sql`SELECT ${THREAD_COLS(sql)} FROM chat_threads t WHERE t.id = ${threadId} AND t.user_id = ${userId}`;
  return row ?? null;
}

export async function createThread(sql: Sql, userId: string, title?: string | null): Promise<Row> {
  const t = title?.trim() || null;
  const [row] = await sql`
    INSERT INTO chat_threads (user_id, title, title_manual) VALUES (${userId}, ${t}, ${!!t})
    RETURNING id, title, legacy, archived_at, created_at, updated_at, sdk_session_id, last_answer_at, title_manual, model, effort, NULL::uuid AS active_run_id`;
  return row;
}

/** The thread the old single-conversation endpoints work on: the most recent one that is not archived. */
export async function latestThread(sql: Sql, userId: string): Promise<Row | null> {
  const [row] = await sql`SELECT ${THREAD_COLS(sql)} FROM chat_threads t WHERE t.user_id = ${userId} AND t.archived_at IS NULL ORDER BY t.updated_at DESC, t.created_at DESC LIMIT 1`;
  return row ?? null;
}

export async function updateThread(
  sql: Sql, userId: string, threadId: string, patch: { title?: string; archived?: boolean; model?: string | null; effort?: ChatEffort | null },
): Promise<boolean> {
  if (!isUuid(threadId)) return false;
  const title = patch.title?.trim();
  const rows = await sql`
    UPDATE chat_threads SET
      title = ${title !== undefined ? sql`${title || null}` : sql`title`},
      title_manual = ${title !== undefined ? sql`${!!title}` : sql`title_manual`},
      archived_at = ${patch.archived === undefined ? sql`archived_at` : patch.archived ? sql`coalesce(archived_at, now())` : sql`NULL`},
      model = ${patch.model === undefined ? sql`model` : sql`${patch.model}`},
      effort = ${patch.effort === undefined ? sql`effort` : sql`${patch.effort}`}
    WHERE id = ${threadId} AND user_id = ${userId} RETURNING id`;
  return rows.length > 0;
}

/**
 * Messages of a thread, oldest first (the last `limit`), every answer right after its question (see reply_to in
 * migration 010); user messages waiting for their run say so.
 */
export async function threadMessages(sql: Sql, threadId: string, opts: { limit?: number; beforeId?: string | number } = {}): Promise<ChatMessage[]> {
  const rows = await sql`
    SELECT ${MESSAGE_COLS(sql)}
    FROM chat_messages m
    WHERE m.thread_id = ${threadId} ${opts.beforeId !== undefined ? sql`AND coalesce(m.reply_to, m.id) < ${opts.beforeId}` : sql``}
    ORDER BY coalesce(m.reply_to, m.id) DESC, m.id DESC LIMIT ${opts.limit ?? 200}`;
  return rows.reverse().map(messageFromRow);
}

export async function insertMessage(
  sql: Sql,
  m: { userId: string; threadId: string; role: 'user' | 'assistant'; kind: ChatKind; content: string; blocks?: ChatBlock[]; tools?: string[]; replyTo?: string | number; model?: string },
): Promise<ChatMessage> {
  const [row] = await sql`
    INSERT INTO chat_messages (user_id, thread_id, role, kind, content, blocks, tools, reply_to, model)
    VALUES (${m.userId}, ${m.threadId}, ${m.role}, ${m.kind}, ${m.content}, ${sql.json((m.blocks ?? []) as never)}, ${sql.json((m.tools ?? []) as never)}, ${m.replyTo ?? null}, ${m.model ?? null})
    RETURNING id`;
  return (await getMessage(sql, row.id as string))!;
}

export async function getMessage(sql: Sql, id: string | number): Promise<ChatMessage | null> {
  const [row] = await sql`
    SELECT ${MESSAGE_COLS(sql)}
    FROM chat_messages m WHERE m.id = ${id}`;
  return row ? messageFromRow(row) : null;
}

/**
 * Messages without a thread go into the learner's "earlier chat" thread (created when there is none). Migration 010
 * does this once; during a rolling update a pod of the previous version can still write rows without a thread
 * afterwards. Rows are only linked, never rewritten; running it again changes nothing. Returns the rows linked.
 */
export async function adoptOrphanMessages(sql: Sql): Promise<number> {
  const [orphan] = await sql`SELECT 1 FROM chat_messages WHERE thread_id IS NULL LIMIT 1`;
  if (!orphan) return 0;
  return sql.begin(async (t) => {
    await t`
      INSERT INTO chat_threads (user_id, legacy, created_at, updated_at, last_answer_at)
      SELECT m.user_id, true, min(m.created_at), max(m.created_at), max(m.created_at) FILTER (WHERE m.role = 'assistant')
      FROM chat_messages m
      WHERE m.thread_id IS NULL AND NOT EXISTS (SELECT 1 FROM chat_threads t WHERE t.user_id = m.user_id AND t.legacy)
      GROUP BY m.user_id`;
    const rows = await t`
      UPDATE chat_messages m SET thread_id = (SELECT t.id FROM chat_threads t WHERE t.user_id = m.user_id AND t.legacy ORDER BY t.created_at, t.id LIMIT 1)
      WHERE m.thread_id IS NULL RETURNING m.id`;
    return rows.length;
  }) as Promise<number>;
}

export function isUuid(x: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
}
