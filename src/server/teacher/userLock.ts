// One model run per learner at a time – the chat and the background jobs both write notes, directives and
// feedback, and with several replicas they may run in different processes.
//
// Within the process a set of held user ids decides. Across processes a PostgreSQL session-level advisory lock
// (pg_try_advisory_lock) on a hash of the user id does, held on one connection that is reserved from the pool for
// all locks of this process: a crashed process loses its connection, and PostgreSQL drops its locks with it.
// A hash collision of two user ids only makes one of them wait, never run concurrently.

import type { ReservedSql } from 'postgres';
import type { Sql } from '../db.js';

/** First key of the advisory lock: the namespace of the teacher's user locks (the migrations use 712036). */
export const USER_LOCK_NS = 712037;

export interface LockLog {
  warn: (obj: object, msg: string) => void;
}

/** Releases the lock; safe to call more than once, never throws. */
export type Release = () => Promise<void>;

export class UserLocks {
  private held = new Set<string>();
  private conn: Promise<ReservedSql<Record<string, unknown>>> | null = null;
  /** changes when the connection is replaced: locks taken on an earlier one are gone already */
  private generation = 0;
  private closed = false;

  constructor(private sql: Sql, private log?: LockLog) {}

  private connection(): Promise<ReservedSql<Record<string, unknown>>> {
    if (!this.conn) {
      const p = (this.sql as unknown as { reserve: () => Promise<ReservedSql<Record<string, unknown>>> }).reserve();
      this.conn = p;
      p.catch(() => {
        if (this.conn === p) this.conn = null;
      });
    }
    return this.conn;
  }

  /** The connection failed: drop it (PostgreSQL has dropped its locks along with it) and use a fresh one next time. */
  private discard(gen: number): void {
    if (gen !== this.generation || !this.conn) return;
    const old = this.conn;
    this.conn = null;
    this.generation++;
    void old.then((c) => c.release()).catch(() => {});
  }

  /** Whether this process holds the lock of the user (tests, status). */
  holds(userId: string): boolean {
    return this.held.has(userId);
  }

  /**
   * Take the lock of the user without waiting. Null when it is taken – by a chat or a job of this process or of
   * another one. Throws only when the database cannot be reached.
   */
  async tryAcquire(userId: string): Promise<Release | null> {
    if (this.closed || this.held.has(userId)) return null;
    this.held.add(userId);
    const gen = this.generation;
    let ok = false;
    try {
      const c = await this.connection();
      const [row] = await c`SELECT pg_try_advisory_lock(${USER_LOCK_NS}::int4, hashtext(${userId})) AS ok`;
      ok = row.ok === true;
    } catch (err) {
      this.held.delete(userId);
      this.discard(gen);
      throw err;
    }
    if (!ok) {
      this.held.delete(userId);
      return null;
    }
    let released = false;
    return async () => {
      if (released) return;
      released = true;
      try {
        if (gen === this.generation && this.conn) {
          const c = await this.conn;
          await c`SELECT pg_advisory_unlock(${USER_LOCK_NS}::int4, hashtext(${userId}))`;
        }
      } catch (err) {
        this.log?.warn({ err: String(err) }, 'teacher user lock: unlock failed, dropping the lock connection');
        this.discard(gen);
      } finally {
        this.held.delete(userId);
      }
    };
  }

  /** Give the connection back to the pool – without any lock still on it. */
  async close(): Promise<void> {
    this.closed = true;
    const conn = this.conn;
    this.conn = null;
    this.generation++;
    if (!conn) return;
    try {
      const c = await conn;
      await c`SELECT pg_advisory_unlock_all()`.catch(() => {});
      c.release();
    } catch {
      /* never connected */
    }
  }
}
