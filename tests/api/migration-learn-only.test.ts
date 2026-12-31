// Migration 016 on a database with rows from before: learners who opened lesson 2 and already have the star get the
// lesson completed (reopening it would not do that), everybody else stays as they are.

import { cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, migrate, migrationsDir, type Sql } from '../../src/server/db';
import { hasDb } from '../helpers';

const BLACK = 'u1-schwarze-tasten';

describe.skipIf(!hasDb)('migration 016 on a database with real data', () => {
  let admin: Sql;
  let sql: Sql;
  let dbName: string;
  let oldDir: string;

  beforeAll(async () => {
    admin = connect(process.env.DATABASE_URL!, 1);
    dbName = `mig_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6)}`;
    await admin.unsafe(`CREATE DATABASE ${dbName}`);
    const url = new URL(process.env.DATABASE_URL!);
    url.pathname = `/${dbName}`;
    sql = connect(url.toString(), 2);
    oldDir = await mkdtemp(path.join(os.tmpdir(), 'tastentier-mig-'));
    for (const f of await readdir(migrationsDir())) if (f < '016') await cp(path.join(migrationsDir(), f), path.join(oldDir, f));
    await migrate(sql, oldDir);

    for (const [user, stars, opened, completed] of [['star', 1, true, null], ['nostar', 0, true, null], ['unopened', 1, false, null], ['done', 2, true, '2026-01-05T10:00:00Z']] as const) {
      await sql`INSERT INTO users (id, display_name) VALUES (${user}, ${user})`;
      await sql`INSERT INTO piece_progress (user_id, score_id, data) VALUES (${user}, ${BLACK}, ${sql.json({ stars })})`;
      await sql`INSERT INTO lesson_progress (user_id, lesson_id, opened_at, completed_at) VALUES (${user}, ${BLACK}, ${opened ? '2026-01-01T10:00:00Z' : null}, ${completed})`;
      await sql`INSERT INTO lesson_progress (user_id, lesson_id, opened_at) VALUES (${user}, 'u1-tastatur', now())`;
    }
    await migrate(sql);
  });

  afterAll(async () => {
    await sql?.end({ timeout: 2 });
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`).catch(() => {});
    await admin?.end({ timeout: 2 });
    if (oldDir) await rm(oldDir, { recursive: true, force: true });
  });

  it('completes the lesson only where it was opened and the star is there', async () => {
    const rows = await sql`SELECT user_id, completed_at FROM lesson_progress WHERE lesson_id = ${BLACK}`;
    const done = Object.fromEntries(rows.map((r) => [r.user_id, r.completed_at && new Date(r.completed_at as string).toISOString()]));
    expect(done).toMatchObject({ star: expect.any(String), nostar: null, unopened: null, done: '2026-01-05T10:00:00.000Z' });
    expect(await sql`SELECT 1 FROM lesson_progress WHERE lesson_id = 'u1-tastatur' AND completed_at IS NOT NULL`).toHaveLength(0);
  });

  it('accepts the new directive kind and still refuses unknown ones', async () => {
    const insert = (kind: string) => sql`INSERT INTO teacher_directives (user_id, created_on, expires_on, kind, payload, reason, source) VALUES ('star', '2026-01-06', '2026-01-08', ${kind}, '{}', 'x', 'teacher')`;
    await insert('learnOnly');
    await expect(insert('nonsense')).rejects.toThrow(/kind_check/);
  });
});
