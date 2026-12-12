// The Agent SDK's SessionStore on Postgres: the teacher's conversation of a thread survives pod restarts and
// can be resumed by any replica (the CLI subprocess only ever writes its transcript to /tmp).
//
// One store instance per learner: every row carries the user id (deleting the user deletes the transcripts),
// and a session can only be loaded by its owner. Session ids are UUIDs chosen by the engine, so lookups do not
// depend on the projectKey (the SDK derives it from the working directory, which may differ between pods).
//
// Images are stored once: the learner's photos live in chat_attachments, and the transcript line that sent them to
// the model gets a short text block "[image: attachment <id>]" in place of each base64 image before it is written.
// A resumed run therefore neither loads nor re-sends the image bytes (memory and tokens stay bounded); the teacher
// is told so in its prompt. Lines are tagged with the thread, so that deleting a thread deletes its transcripts.

import { createHash } from 'node:crypto';
import type { SessionKey, SessionStore, SessionStoreEntry } from '@anthropic-ai/claude-agent-sdk';
import type { Sql } from '../db.js';

/** The text a stored transcript has in place of an image. */
export const imagePlaceholder = (attachmentId: string | null) => `[image: ${attachmentId ? `attachment ${attachmentId}` : 'not kept'}]`;

const digest = (base64: string) => createHash('sha256').update(base64).digest('hex');

/**
 * A copy of a transcript line with every base64 image block (at any depth: user messages, tool results) replaced by a
 * text block naming the attachment it came from; `attachmentOf` maps the base64 data to the attachment id. Returns
 * the line itself when it holds no image.
 */
export function stripImages<T>(entry: T, attachmentOf: (base64: string) => string | null = () => null): T {
  let changed = false;
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) {
      let out: unknown[] | null = null;
      v.forEach((x, i) => {
        const y = walk(x);
        if (y !== x) (out ??= v.slice())[i] = y;
      });
      return out ?? v;
    }
    if (!v || typeof v !== 'object') return v;
    const o = v as Record<string, unknown>;
    const src = o.source as { type?: string; data?: unknown } | undefined;
    if (o.type === 'image' && src && src.type === 'base64' && typeof src.data === 'string') {
      changed = true;
      return { type: 'text', text: imagePlaceholder(attachmentOf(src.data)) };
    }
    let out: Record<string, unknown> | null = null;
    for (const [k, x] of Object.entries(o)) {
      const y = walk(x);
      if (y !== x) (out ??= { ...o })[k] = y;
    }
    return out ?? v;
  };
  const result = walk(entry) as T;
  return changed ? result : entry;
}

export interface PgSessionStoreOptions {
  /** the chat thread the session belongs to (stored with every line) */
  threadId?: string;
  /** the images of the run being written, with their attachment ids (for the placeholders) */
  images?: { id: string; data: Buffer }[];
}

export class PgSessionStore implements SessionStore {
  private readonly imageIds = new Map<string, string>();

  constructor(private readonly sql: Sql, private readonly userId: string, private readonly opts: PgSessionStoreOptions = {}) {
    for (const i of opts.images ?? []) this.imageIds.set(digest(i.data.toString('base64')), i.id);
  }

  async append(key: SessionKey, entries: SessionStoreEntry[]): Promise<void> {
    if (!entries.length) return;
    const attachmentOf = (b64: string) => this.imageIds.get(digest(b64)) ?? null;
    const rows = entries.map((e) => ({
      user_id: this.userId, project_key: key.projectKey, session_id: key.sessionId, subpath: key.subpath ?? '',
      uuid: typeof e.uuid === 'string' && e.uuid ? e.uuid : null, entry: JSON.stringify(stripImages(e, attachmentOf)), thread_id: this.opts.threadId ?? null,
    }));
    // a VALUES list takes the ids in its order: entries of one batch keep their order; retries are no-ops
    await this.sql`
      INSERT INTO teacher_sdk_entries ${this.sql(rows, 'user_id', 'project_key', 'session_id', 'subpath', 'uuid', 'entry', 'thread_id')}
      ON CONFLICT (session_id, subpath, uuid) WHERE uuid IS NOT NULL DO NOTHING`;
  }

  async load(key: SessionKey): Promise<SessionStoreEntry[] | null> {
    const rows = await this.sql`
      SELECT entry FROM teacher_sdk_entries
      WHERE user_id = ${this.userId} AND session_id = ${key.sessionId} AND subpath = ${key.subpath ?? ''}
      ORDER BY id`;
    if (!rows.length) return null;
    return rows.map((r) => JSON.parse(r.entry as string) as SessionStoreEntry);
  }

  async listSessions(projectKey: string): Promise<Array<{ sessionId: string; mtime: number }>> {
    const rows = await this.sql`
      SELECT session_id, max(created_at) AS mtime FROM teacher_sdk_entries
      WHERE user_id = ${this.userId} AND project_key = ${projectKey} AND subpath = ''
      GROUP BY session_id`;
    return rows.map((r) => ({ sessionId: r.session_id as string, mtime: Math.floor(new Date(r.mtime as string).getTime()) }));
  }

  async listSubkeys(key: { projectKey: string; sessionId: string }): Promise<string[]> {
    const rows = await this.sql`
      SELECT DISTINCT subpath FROM teacher_sdk_entries WHERE user_id = ${this.userId} AND session_id = ${key.sessionId} AND subpath <> '' ORDER BY subpath`;
    return rows.map((r) => r.subpath as string);
  }

  async delete(key: SessionKey): Promise<void> {
    if (key.subpath) await this.sql`DELETE FROM teacher_sdk_entries WHERE user_id = ${this.userId} AND session_id = ${key.sessionId} AND subpath = ${key.subpath}`;
    else await this.sql`DELETE FROM teacher_sdk_entries WHERE user_id = ${this.userId} AND session_id = ${key.sessionId}`;
  }

  /** Whether anything of the session was stored (decides between resuming it and starting it). */
  async exists(sessionId: string): Promise<boolean> {
    const [row] = await this.sql`SELECT 1 FROM teacher_sdk_entries WHERE user_id = ${this.userId} AND session_id = ${sessionId} AND subpath = '' LIMIT 1`;
    return !!row;
  }
}
