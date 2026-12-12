// Dry run of migrations 010/011 against a database as production has it: the schema up to 009 with real rows
// (messages of every kind, notes, directives, a plan), then the new migrations on top. Nothing of the learner may
// change, and the old conversation must be readable in one "earlier chat" thread, in its order.

import { cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/server/app';
import { connect, migrate, migrationsDir, type Sql } from '../../src/server/db';
import { adoptOrphanMessages } from '../../src/server/teacher/threads';
import { fakeJwt, hasDb, testConfig } from '../helpers';

const headers = (sub: string, lang = 'de') => ({ authorization: `Bearer ${fakeJwt({ sub, preferred_username: sub })}`, 'accept-language': lang });

describe.skipIf(!hasDb)('migrations 010/011 on a database with real data', () => {
  let admin: Sql;
  let sql: Sql;
  let dbName: string;
  let oldDir: string;
  /** every table of the old schema as JSON, to compare before and after */
  const snapshot = async (tables: string[]) => {
    const out: Record<string, unknown> = {};
    for (const t of tables) out[t] = (await sql.unsafe(`SELECT coalesce(json_agg(x ORDER BY x::text), '[]') AS rows FROM ${t} x`))[0].rows;
    return out;
  };
  const OLD_TABLES = ['users', 'teacher_notes', 'teacher_directives', 'daily_plans'];
  let before: Record<string, unknown>;
  let oldMessages: Record<string, unknown>[];

  beforeAll(async () => {
    admin = connect(process.env.DATABASE_URL!, 1);
    dbName = `mig_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6)}`;
    await admin.unsafe(`CREATE DATABASE ${dbName}`);
    const url = new URL(process.env.DATABASE_URL!);
    url.pathname = `/${dbName}`;
    sql = connect(url.toString(), 4);

    // the schema as production runs it today: everything before 010
    oldDir = await mkdtemp(path.join(os.tmpdir(), 'tastentier-mig-'));
    for (const f of await readdir(migrationsDir())) if (/^00\d_/.test(f)) await cp(path.join(migrationsDir(), f), path.join(oldDir, f));
    await migrate(sql, oldDir);

    await sql`INSERT INTO users (id, display_name, settings, stats) VALUES ('anna', 'Anna', '{"lang":"de","noteNaming":"de"}', '{"lastWeeklyReview":"2026-12-06"}'), ('ben', 'Ben', '{"lang":"en"}', '{}'), ('silent', 'No chat', '{}', '{}')`;
    const rows: [string, string, string, string, string[], string][] = [
      ['anna', 'user', 'chat', 'Wie lege ich die Hand in die C-Lage?', [], '2026-11-20T18:00:00Z'],
      ['anna', 'assistant', 'chat', 'Daumen auf das **c¹**, jeder Finger eine Taste.\n\n- locker\n- rund', ['get_learner_profile'], '2026-11-20T18:00:20Z'],
      ['ben', 'user', 'chat', 'Hi <script>alert(1)</script>', [], '2026-11-21T09:00:00Z'],
      ['anna', 'user', 'evaluation', 'Bitte werte meine heutige Übung aus.', [], '2026-11-22T18:00:00Z'],
      ['anna', 'assistant', 'evaluation', 'Heute: 3 saubere Durchgänge.', ['get_attempts', 'give_feedback'], '2026-11-22T18:00:40Z'],
      ['ben', 'assistant', 'chat', 'Hello Ben', [], '2026-11-21T09:00:10Z'],
      ['anna', 'user', 'weekly', 'Wochenrückblick', [], '2026-11-29T18:00:00Z'],
      ['anna', 'assistant', 'weekly', 'Deine Woche …', ['get_week'], '2026-11-29T18:01:00Z'],
      ['anna', 'assistant', 'checkpoint', 'Standortbestimmung: gut.', [], '2026-12-01T10:00:00Z'],
      // an unanswered question at the end (a failed run on the old version)
      ['anna', 'user', 'chat', 'Takt 7–8 links ist schwer', [], '2026-12-10T18:00:00Z'],
    ];
    for (const [user, role, kind, content, tools, at] of rows) {
      await sql`INSERT INTO chat_messages (user_id, role, kind, content, tools, created_at) VALUES (${user}, ${role}, ${kind}, ${content}, ${sql.json(tools as never)}, ${at})`;
    }
    await sql`INSERT INTO teacher_notes (user_id, topic, content) VALUES ('anna', 'Ziel', 'Für Elise bis Ostern'), ('ben', 'Goal', 'Jazz')`;
    await sql`INSERT INTO teacher_directives (user_id, created_on, expires_on, kind, payload, reason, source) VALUES ('anna', '2026-12-09', '2026-12-16', 'focus', '{"scoreId":"ode"}', 'Takte 7–8', 'teacher')`;
    before = await snapshot(OLD_TABLES);
    oldMessages = await sql`SELECT id, user_id, role, kind, content, tools, created_at FROM chat_messages ORDER BY id`;
  });

  afterAll(async () => {
    await sql?.end({ timeout: 2 });
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`).catch(() => {});
    await admin?.end({ timeout: 2 });
    if (oldDir) await rm(oldDir, { recursive: true, force: true });
  });

  it('applies 010 to 013 once, changes no learner data and keeps every old message as it was', async () => {
    expect(await migrate(sql)).toEqual(['010_chat_threads.sql', '011_teacher_changes.sql', '012_chat_page_context.sql', '013_chat_retention.sql']);
    expect(await migrate(sql)).toEqual([]);
    expect(await snapshot(OLD_TABLES)).toEqual(before);
    const after = await sql`SELECT id, user_id, role, kind, content, tools, created_at FROM chat_messages ORDER BY id`;
    expect(after).toEqual(oldMessages);
    // one thread per learner with messages, none for the learner without
    const threads = await sql`SELECT user_id, legacy, title, archived_at, sdk_session_id, (SELECT count(*)::int FROM chat_messages m WHERE m.thread_id = t.id) AS n FROM chat_threads t ORDER BY user_id`;
    expect(threads).toEqual([
      { user_id: 'anna', legacy: true, title: null, archived_at: null, sdk_session_id: null, n: 8 },
      { user_id: 'ben', legacy: true, title: null, archived_at: null, sdk_session_id: null, n: 2 },
    ]);
    expect((await sql`SELECT count(*)::int AS n FROM chat_messages WHERE thread_id IS NULL`)[0].n).toBe(0);
  });

  it('shows the old conversation in the "earlier chat" thread, in order, and only to its owner', async () => {
    const app = await buildApp({ sql, config: testConfig({ teacherMode: 'lokal', teacherStub: true }) });
    try {
      const { threads } = (await app.inject({ method: 'GET', url: '/api/teacher/threads', headers: headers('anna') })).json();
      expect(threads).toMatchObject([{ title: 'Bisheriger Verlauf', archived: false, activeRunId: null, updatedAt: '2026-12-10T18:00:00.000Z' }]);
      const view = (await app.inject({ method: 'GET', url: `/api/teacher/threads/${threads[0].id}`, headers: headers('anna') })).json();
      expect(view.messages.map((m: { role: string; kind: string; content: string }) => [m.role, m.kind, m.content.slice(0, 20)])).toEqual([
        ['user', 'chat', 'Wie lege ich die Han'], ['assistant', 'chat', 'Daumen auf das **c¹*'],
        ['user', 'evaluation', 'Bitte werte meine he'], ['assistant', 'evaluation', 'Heute: 3 saubere Dur'],
        ['user', 'weekly', 'Wochenrückblick'], ['assistant', 'weekly', 'Deine Woche …'],
        // a kind the chat protocol does not know reads as a normal answer
        ['assistant', 'chat', 'Standortbestimmung: '], ['user', 'chat', 'Takt 7–8 links ist s'],
      ]);
      expect(view.messages[1]).toMatchObject({ blocks: [{ type: 'text', text: 'Daumen auf das **c¹**, jeder Finger eine Taste.\n\n- locker\n- rund' }], tools: ['get_learner_profile'], createdAt: '2026-11-20T18:00:20.000Z' });
      expect(view.messages[0].blocks).toEqual([]);
      expect(view.runs).toEqual([]);
      // Ben reads his own (English title), not Anna's
      const ben = (await app.inject({ method: 'GET', url: '/api/teacher/threads', headers: headers('ben', 'en') })).json().threads;
      expect(ben).toMatchObject([{ title: 'Earlier chat' }]);
      expect((await app.inject({ method: 'GET', url: `/api/teacher/threads/${threads[0].id}`, headers: headers('ben', 'en') })).statusCode).toBe(404);
      expect((await app.inject({ method: 'GET', url: '/api/teacher/threads', headers: headers('silent') })).json().threads).toEqual([]);
      // notes are still there for the page
      expect((await app.inject({ method: 'GET', url: '/api/teacher/notes', headers: headers('anna') })).json().notes).toMatchObject([{ topic: 'Ziel', content: 'Für Elise bis Ostern' }]);
    } finally {
      await app.close();
    }
  });

  it('adopts messages a pod of the old version wrote after the migration (rolling update), any number of times', async () => {
    // the old code knows no threads: its rows arrive without one
    await sql`INSERT INTO chat_messages (user_id, role, content) VALUES ('anna', 'user', 'Noch eine Frage vom alten Pod'), ('silent', 'user', 'Erste Nachricht überhaupt')`;
    expect(await adoptOrphanMessages(sql)).toBe(2);
    expect(await adoptOrphanMessages(sql)).toBe(0);
    const threads = await sql`SELECT user_id, legacy, (SELECT count(*)::int FROM chat_messages m WHERE m.thread_id = t.id) AS n FROM chat_threads t ORDER BY user_id`;
    expect(threads).toEqual([{ user_id: 'anna', legacy: true, n: 9 }, { user_id: 'ben', legacy: true, n: 2 }, { user_id: 'silent', legacy: true, n: 1 }]);
    expect((await sql`SELECT count(*)::int AS n FROM chat_messages`)[0].n).toBe(12);
  });
});

// Migration 013 on a database with live chats: nothing existing changes (two new nullable columns), and the retention
// does not delete chats that were archived long before it – they get 30 days from the migration on.
describe.skipIf(!hasDb)('migration 013 on a database with live chats', () => {
  let admin: Sql;
  let sql: Sql;
  let dbName: string;
  let oldDir: string;
  const TABLES = ['chat_threads', 'chat_messages', 'chat_runs', 'chat_attachments', 'teacher_sdk_entries', 'teacher_notes'];
  const NEW_COLUMNS = new Set(['continued_from', 'thread_id']);
  const snapshot = async () => {
    const out: Record<string, unknown[]> = {};
    for (const t of TABLES) {
      const rows = (await sql.unsafe(`SELECT coalesce(json_agg(x ORDER BY x::text), '[]') AS rows FROM ${t} x`))[0].rows as Record<string, unknown>[];
      out[t] = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k, v]) => !(NEW_COLUMNS.has(k) && v === null && t !== 'chat_attachments'))));
    }
    return out;
  };

  beforeAll(async () => {
    admin = connect(process.env.DATABASE_URL!, 1);
    dbName = `mig13_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6)}`;
    await admin.unsafe(`CREATE DATABASE ${dbName}`);
    const url = new URL(process.env.DATABASE_URL!);
    url.pathname = `/${dbName}`;
    sql = connect(url.toString(), 4);
    oldDir = await mkdtemp(path.join(os.tmpdir(), 'tastentier-mig13-'));
    for (const f of await readdir(migrationsDir())) if (/^0(0\d|1[0-2])_/.test(f)) await cp(path.join(migrationsDir(), f), path.join(oldDir, f));
    await migrate(sql, oldDir);
  });

  afterAll(async () => {
    await sql?.end({ timeout: 2 });
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`).catch(() => {});
    await admin?.end({ timeout: 2 });
    if (oldDir) await rm(oldDir, { recursive: true, force: true });
  });

  it('changes no chat data, and the retention keeps chats archived before it for 30 more days', async () => {
    await sql`INSERT INTO users (id, display_name, settings, stats) VALUES ('anna', 'Anna', '{}', '{}')`;
    const [live] = await sql`INSERT INTO chat_threads (user_id, title, sdk_session_id) VALUES ('anna', 'Live', gen_random_uuid()) RETURNING id, sdk_session_id`;
    const [old] = await sql`INSERT INTO chat_threads (user_id, title, archived_at, sdk_session_id) VALUES ('anna', 'Old', now() - interval '90 days', gen_random_uuid()) RETURNING id, sdk_session_id`;
    for (const t of [live, old]) {
      const [m] = await sql`INSERT INTO chat_messages (user_id, thread_id, role, kind, content) VALUES ('anna', ${t.id}, 'user', 'chat', 'Frage') RETURNING id`;
      await sql`INSERT INTO chat_runs (user_id, thread_id, user_message_id, kind, status, day, lang, finished_at) VALUES ('anna', ${t.id}, ${m.id}, 'chat', 'done', '2026-12-01', 'de', now() - interval '90 days')`;
      await sql`INSERT INTO teacher_sdk_entries (user_id, project_key, session_id, uuid, entry, created_at) VALUES ('anna', 'p', ${String(t.sdk_session_id)}, gen_random_uuid()::text, '{"type":"user"}', now() - interval '90 days')`;
    }
    await sql`INSERT INTO teacher_notes (user_id, topic, content) VALUES ('anna', 'Ziel', 'Für Elise')`;
    const before = await snapshot();

    expect(await migrate(sql)).toEqual(['013_chat_retention.sql']);
    expect(await snapshot()).toEqual(before);

    const { ChatRuns } = await import('../../src/server/teacher/runs');
    const runs = new ChatRuns(sql, { mode: 'lokal', model: 'x', run: async () => ({ text: '', tools: [] }) }, { tryAcquire: async () => null } as never, undefined, { tickMs: 0 });
    const pruned = await runs.prune();
    expect(pruned.threads).toBe(0);
    expect(pruned.transcripts).toBe(0);
    expect((await sql`SELECT title FROM chat_threads ORDER BY title`).map((r) => r.title)).toEqual(['Live', 'Old']);
    // 31 days after the migration the old archived chat goes, with its transcript; the live one stays
    await sql`UPDATE schema_migrations SET applied_at = now() - interval '31 days' WHERE version = '013_chat_retention.sql'`;
    expect((await runs.prune()).threads).toBe(1);
    expect((await sql`SELECT title FROM chat_threads`).map((r) => r.title)).toEqual(['Live']);
    expect((await sql`SELECT session_id FROM teacher_sdk_entries`).map((r) => r.session_id)).toEqual([String(live.sdk_session_id)]);
    expect((await sql`SELECT count(*)::int AS n FROM chat_messages`)[0].n).toBe(1);
    expect((await sql`SELECT count(*)::int AS n FROM teacher_notes`)[0].n).toBe(1);
  });
});
