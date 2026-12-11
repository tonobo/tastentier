// The Agent SDK's SessionStore on Postgres: the teacher's conversation of a thread survives pod restarts and
// can be resumed by any replica (the CLI subprocess only ever writes its transcript to /tmp).
//
// One store instance per learner: every row carries the user id (deleting the user deletes the transcripts),
// and a session can only be loaded by its owner. Session ids are UUIDs chosen by the engine, so lookups do not
// depend on the projectKey (the SDK derives it from the working directory, which may differ between pods).

import type { SessionKey, SessionStore, SessionStoreEntry } from '@anthropic-ai/claude-agent-sdk';
import type { Sql } from '../db.js';

export class PgSessionStore implements SessionStore {
  constructor(private readonly sql: Sql, private readonly userId: string) {}

  async append(key: SessionKey, entries: SessionStoreEntry[]): Promise<void> {
    if (!entries.length) return;
    const rows = entries.map((e) => ({
      user_id: this.userId, project_key: key.projectKey, session_id: key.sessionId, subpath: key.subpath ?? '',
      uuid: typeof e.uuid === 'string' && e.uuid ? e.uuid : null, entry: JSON.stringify(e),
    }));
    // a VALUES list takes the ids in its order: entries of one batch keep their order; retries are no-ops
    await this.sql`
      INSERT INTO teacher_sdk_entries ${this.sql(rows, 'user_id', 'project_key', 'session_id', 'subpath', 'uuid', 'entry')}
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
