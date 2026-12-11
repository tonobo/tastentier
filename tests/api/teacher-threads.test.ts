// The teacher chat harness against PostgreSQL, driven by the deterministic stub teacher: threads, detached runs
// with replayable events (SSE), queueing, stop, reattach, session continuity, recovery after a restart, and the
// old single-conversation endpoints on top of it.

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrationsDir } from '../../src/server/db';
import * as store from '../../src/server/store';
import type { TeacherRunInput, TeacherRunner } from '../../src/server/teacher/agent';
import { ChatRuns } from '../../src/server/teacher/runs';
import { createStubRunner } from '../../src/server/teacher/stub';
import { applyBlockEvent } from '../../src/shared/chatBlocks';
import type { ChatBlock, RunEvent } from '../../src/shared/teacherChat';
import { hasDb, newUser, playPayload, setupApp, type TestEnv } from '../helpers';

type User = ReturnType<typeof newUser>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function parseSse(body: string): { event: string; id?: number; data: any }[] {
  return body.split('\n\n').filter((b) => b.includes('event:')).map((b) => {
    const lines = b.split('\n');
    const get = (k: string) => lines.find((l) => l.startsWith(`${k}: `))?.slice(k.length + 2);
    const id = get('id');
    return { event: get('event')!, ...(id ? { id: Number(id) } : {}), data: JSON.parse(get('data')!) };
  });
}

describe.skipIf(!hasDb)('teacher chat: threads and runs', () => {
  let env: TestEnv;
  let base: string;
  const inputs: TeacherRunInput[] = [];
  const runner: TeacherRunner = {
    mode: 'lokal',
    model: 'stub',
    run: (input) => {
      inputs.push(input);
      return createStubRunner(env.sql).run(input);
    },
  };

  beforeAll(async () => {
    env = await setupApp({ teacherMode: 'lokal' }, runner);
    base = await env.app.listen({ port: 0, host: '127.0.0.1' });
  });
  afterAll(async () => {
    await env?.close();
  });

  const call = (u: User, method: string, url: string, payload?: unknown) =>
    env.app.inject({ method: method as never, url: `/api${url}`, headers: u.headers, ...(payload !== undefined ? { payload: payload as never } : {}) });
  const newThread = async (u: User) => (await call(u, 'POST', '/teacher/threads', {})).json().thread;
  const send = async (u: User, threadId: string, message: string) => {
    const res = await call(u, 'POST', `/teacher/threads/${threadId}/messages`, { kind: 'chat', message });
    expect(res.statusCode, res.body).toBe(202);
    return res.json() as { run: { id: string; status: string }; userMessage: any };
  };
  /** Follow a run over real HTTP (SSE) until it ends. */
  const follow = async (u: User, runId: string, after?: number, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}/api/teacher/runs/${runId}/events${after !== undefined ? `?after=${after}` : ''}`, { headers: { ...u.headers, ...headers } });
    expect(res.headers.get('content-type')).toMatch(/text\/event-stream/);
    return parseSse(await res.text());
  };

  it('a run streams thinking, tool cards with labels, widgets and text; the stored message is what the events built', async () => {
    const u = newUser('harness');
    const thread = await newThread(u);
    expect(thread).toMatchObject({ title: 'Neuer Chat', archived: false, activeRunId: null });
    const { run, userMessage } = await send(u, thread.id, 'Wie halte ich die Hand in der C-Lage?');
    expect(run.status).toBe('queued');
    expect(userMessage).toMatchObject({ role: 'user', threadId: thread.id, content: 'Wie halte ich die Hand in der C-Lage?', blocks: [] });

    const events = await follow(u, run.id);
    const types = events.map((e) => e.event);
    expect(types[0]).toBe('run_queued');
    expect(types[1]).toBe('run_started');
    expect(types.at(-1)).toBe('run_done');
    expect(events.map((e) => e.id)).toEqual(events.map((_, i) => i + 1));
    expect(events.every((e) => e.data.runId === run.id && e.data.seq === e.id)).toBe(true);
    const starts = events.filter((e) => e.event === 'block_start').map((e) => e.data.block);
    expect(starts.map((b) => b.type)).toEqual(['thinking', 'tool', 'tool', 'widget', 'text']);
    expect(starts[1]).toMatchObject({ name: 'get_learner_profile', label: 'Liest dein Lernprofil', status: 'running' });
    expect(starts[2]).toMatchObject({ name: 'get_recent_attempts', label: 'Schaut sich deine letzten Versuche an', input: { days: 7 } });
    expect(starts[3]).toMatchObject({ widget: { type: 'keyboard', notes: [60, 62, 64, 65, 67], fingers: [1, 2, 3, 4, 5], hand: 'right' } });
    expect(events.filter((e) => e.event === 'tool_end').map((e) => e.data)).toMatchObject([
      { index: 1, status: 'ok', summary: 'Keine wiederkehrende Problemstelle' },
      { index: 2, status: 'ok', summary: 'Keine Versuche in diesem Zeitraum' },
    ]);
    expect(types.filter((t) => t === 'thinking_delta').length).toBeGreaterThanOrEqual(1);
    expect(types.filter((t) => t === 'text_delta').length).toBeGreaterThan(3);

    const done = events.at(-1)!.data;
    expect(done).toMatchObject({ status: 'done', message: { role: 'assistant', threadId: thread.id, tools: ['get_learner_profile', 'get_recent_attempts'] } });
    // the client reducer arrives at the stored blocks
    const built: ChatBlock[] = [];
    for (const e of events) if (['block_start', 'text_delta', 'thinking_delta', 'tool_end'].includes(e.event)) applyBlockEvent(built, e.data);
    expect(built).toEqual(done.message.blocks);
    expect(done.message.content).toBe('Bisher sehe ich keine Stelle, die dir wiederholt Mühe macht.');

    const got = (await call(u, 'GET', `/teacher/threads/${thread.id}`)).json();
    expect(got.thread).toMatchObject({ title: 'Wie halte ich die Hand in der C-Lage?', activeRunId: null });
    expect(got.runs).toEqual([]);
    expect(got.messages.map((m: any) => m.role)).toEqual(['user', 'assistant']);
    expect(got.messages[1].blocks).toEqual(done.message.blocks);
    expect((await call(u, 'GET', `/teacher/runs/${run.id}`)).json().run).toMatchObject({ status: 'done', assistantMessageId: done.message.id, kind: 'chat', threadId: thread.id });

    // the first run of a fresh thread got the learner briefing and started the session
    const first = inputs.at(-1)!;
    expect(first.prompt).toMatch(/first contact/);
    expect(first.prompt).toMatch(/The learner right now/);
    expect(first.session).toMatchObject({ resume: false });
    expect(first.request).toBe('Wie halte ich die Hand in der C-Lage?');
  });

  it('the next message of the thread resumes the session: the teacher remembers, and gets only an update', async () => {
    const u = newUser('continuity');
    const thread = await newThread(u);
    const a = await send(u, thread.id, 'Erste Frage zur Haltung');
    await follow(u, a.run.id);
    const sessionId = inputs.at(-1)!.session!.sessionId;
    // practice between the two messages shows up in the update
    expect((await call(u, 'POST', '/attempts', playPayload('u4-haenschen', { tempoPct: 60 }))).statusCode).toBe(200);
    const b = await send(u, thread.id, 'Und jetzt?');
    const events = await follow(u, b.run.id);
    const second = inputs.at(-1)!;
    expect(second.session).toMatchObject({ sessionId, resume: true });
    expect(second.prompt).toMatch(/^<update>/);
    expect(second.prompt).toMatch(/1 attempt\(s\)/);
    expect(second.prompt).not.toMatch(/Erste Frage/);
    expect(second.prompt.endsWith('Und jetzt?')).toBe(true);
    expect(events.at(-1)!.data.message.content).toMatch(/^Du hattest mich vorhin gefragt: „Erste Frage zur Haltung“/);

    // another thread has its own session
    const other = await newThread(u);
    await follow(u, (await send(u, other.id, 'Neues Thema')).run.id);
    expect(inputs.at(-1)!.session).toMatchObject({ resume: false });
    expect(inputs.at(-1)!.session!.sessionId).not.toBe(sessionId);
  });

  it('a message sent while a run works is queued and runs right after; stop keeps what was written', async () => {
    const u = newUser('queue');
    const thread = await newThread(u);
    const slow = await send(u, thread.id, 'Bitte ganz langsam erklären');
    // wait until the slow run has started and written something
    const reader = (await fetch(`${base}/api/teacher/runs/${slow.run.id}/events`, { headers: u.headers })).body!.getReader();
    let seen = '';
    while (!seen.includes('event: tool_end')) seen += new TextDecoder().decode((await reader.read()).value);
    await reader.cancel();

    const next = await send(u, thread.id, 'Noch eine Frage');
    expect(next.run.status).toBe('queued');
    const view = (await call(u, 'GET', `/teacher/threads/${thread.id}`)).json();
    expect(view.thread.activeRunId).toBe(slow.run.id);
    expect(view.runs.map((r: any) => [r.id, r.status])).toEqual([[slow.run.id, 'running'], [next.run.id, 'queued']]);
    expect(view.messages.at(-1)).toMatchObject({ content: 'Noch eine Frage', queued: true });
    expect((await call(u, 'GET', '/teacher/threads')).json().threads[0]).toMatchObject({ id: thread.id, activeRunId: slow.run.id });

    const stopped = await call(u, 'POST', `/teacher/runs/${slow.run.id}/stop`);
    expect(stopped.statusCode).toBe(200);
    const slowEvents = await follow(u, slow.run.id);
    const end = slowEvents.at(-1)!.data;
    expect(end).toMatchObject({ type: 'run_done', status: 'stopped', message: { role: 'assistant' } });
    // the cards written so far are kept; nothing is left spinning
    expect(end.message.blocks.some((b: ChatBlock) => b.type === 'tool')).toBe(true);
    expect(end.message.blocks.every((b: ChatBlock) => b.type !== 'tool' || b.status !== 'running')).toBe(true);

    const nextEvents = await follow(u, next.run.id);
    expect(nextEvents.at(-1)!.data).toMatchObject({ status: 'done' });
    await env.app.chat.idle();
    const after = (await call(u, 'GET', `/teacher/threads/${thread.id}`)).json();
    expect(after.messages.map((m: any) => [m.role, !!m.queued])).toEqual([['user', false], ['assistant', false], ['user', false], ['assistant', false]]);
    expect((await call(u, 'GET', `/teacher/runs/${slow.run.id}`)).json().run.status).toBe('stopped');
  }, 30_000);

  it('a queued run can be stopped before it starts; stopping a finished run changes nothing', async () => {
    const u = newUser('stopqueued');
    const thread = await newThread(u);
    const slow = await send(u, thread.id, 'langsam bitte');
    const queued = await send(u, thread.id, 'die zweite');
    const res = await call(u, 'POST', `/teacher/runs/${queued.run.id}/stop`);
    expect(res.json().run.status).toBe('stopped');
    expect((await follow(u, queued.run.id)).map((e) => e.event)).toEqual(['run_queued', 'run_done']);
    await call(u, 'POST', `/teacher/runs/${slow.run.id}/stop`);
    await env.app.chat.idle();
    expect(inputs.filter((i) => i.request === 'die zweite')).toHaveLength(0);
    expect((await call(u, 'POST', `/teacher/runs/${queued.run.id}/stop`)).json().run.status).toBe('stopped');
    expect((await call(u, 'POST', `/teacher/runs/${randomUUID()}/stop`)).statusCode).toBe(404);
    expect((await call(u, 'POST', '/teacher/runs/nope/stop')).statusCode).toBe(404);
  }, 30_000);

  it('reattaches: replay after a sequence number, via ?after or Last-Event-ID, also from another process', async () => {
    const u = newUser('reattach');
    const thread = await newThread(u);
    const { run } = await send(u, thread.id, 'Hallo');
    const all = await follow(u, run.id);
    const tail = await follow(u, run.id, 5);
    expect(tail.map((e) => e.id)).toEqual(all.slice(5).map((e) => e.id));
    expect(tail).toEqual(all.slice(5));
    expect(await follow(u, run.id, undefined, { 'last-event-id': String(all.length - 1) })).toEqual(all.slice(-1));

    // a second process (another pod) serves the same run from the database, live while it runs
    const pod2 = new ChatRuns(env.sql, runner, env.app.jobs.locks, undefined, { pollMs: 50, tickMs: 0 });
    const live = await send(u, thread.id, 'langsam noch einmal');
    const got: RunEvent[] = [];
    const following = pod2.follow(live.run.id, 0, (e) => got.push(e));
    await sleep(500);
    expect(got.length).toBeGreaterThan(2);
    expect(got.at(-1)!.type).not.toBe('run_done');
    await call(u, 'POST', `/teacher/runs/${live.run.id}/stop`);
    await following;
    expect(got.map((e) => e.seq)).toEqual(got.map((_, i) => i + 1));
    expect(got.at(-1)).toMatchObject({ type: 'run_done', status: 'stopped' });
    await env.app.chat.idle();

    // only the owner sees a run
    const stranger = newUser('stranger');
    expect((await call(stranger, 'GET', `/teacher/runs/${run.id}`)).statusCode).toBe(404);
    expect((await fetch(`${base}/api/teacher/runs/${run.id}/events`, { headers: stranger.headers })).status).toBe(404);
    expect((await call(stranger, 'GET', `/teacher/threads/${thread.id}`)).statusCode).toBe(404);
    expect((await call(stranger, 'POST', `/teacher/threads/${thread.id}/messages`, { kind: 'chat', message: 'x' })).statusCode).toBe(404);
  }, 30_000);

  it('threads: rename, archive instead of delete, restore; titles of the commands; validation', async () => {
    const u = newUser('threads');
    const t1 = await newThread(u);
    await follow(u, (await send(u, t1.id, 'Erste Unterhaltung')).run.id);
    const t2 = await newThread(u);
    const ev = await call(u, 'POST', `/teacher/threads/${t2.id}/messages`, { kind: 'evaluation' });
    await follow(u, ev.json().run.id);
    const list = (await call(u, 'GET', '/teacher/threads')).json().threads;
    expect(list.map((t: any) => t.title)).toEqual(['Stunde auswerten', 'Erste Unterhaltung']);

    const renamed = await call(u, 'PATCH', `/teacher/threads/${t1.id}`, { title: 'Handhaltung' });
    expect(renamed.json().thread.title).toBe('Handhaltung');
    // a manual title stays when more is written
    await follow(u, (await send(u, t1.id, 'Noch was')).run.id);
    expect((await call(u, 'GET', `/teacher/threads/${t1.id}`)).json().thread.title).toBe('Handhaltung');

    expect((await call(u, 'DELETE', `/teacher/threads/${t1.id}`)).statusCode).toBe(204);
    expect((await call(u, 'GET', '/teacher/threads')).json().threads.map((t: any) => t.id)).toEqual([t2.id]);
    const archived = (await call(u, 'GET', '/teacher/threads?archived=1')).json().threads;
    expect(archived).toMatchObject([{ id: t1.id, archived: true, title: 'Handhaltung' }]);
    // nothing was deleted
    const [{ n }] = await env.sql`SELECT count(*)::int AS n FROM chat_messages WHERE thread_id = ${t1.id}`;
    expect(n).toBe(4);
    expect((await call(u, 'PATCH', `/teacher/threads/${t1.id}`, { archived: false })).json().thread.archived).toBe(false);
    // sending into an archived thread brings it back
    await call(u, 'DELETE', `/teacher/threads/${t2.id}`);
    await follow(u, (await send(u, t2.id, 'wieder da?')).run.id);
    expect((await call(u, 'GET', `/teacher/threads/${t2.id}`)).json().thread.archived).toBe(false);

    expect((await call(u, 'POST', `/teacher/threads/${t1.id}/messages`, { kind: 'chat' })).statusCode).toBe(400);
    expect((await call(u, 'POST', `/teacher/threads/${t1.id}/messages`, { kind: 'chat', message: '   ' })).statusCode).toBe(400);
    expect((await call(u, 'GET', `/teacher/threads/${randomUUID()}`)).statusCode).toBe(404);
    expect((await call(u, 'PATCH', '/teacher/threads/x', { title: 'y' })).statusCode).toBe(404);
    expect((await call(newUser('en', 'en'), 'POST', '/teacher/threads', {})).json().thread.title).toBe('New chat');
  });

  it('limits the queue of a learner', async () => {
    const u = newUser('queuefull');
    const thread = await newThread(u);
    const ids: string[] = [];
    ids.push((await send(u, thread.id, 'langsam 0')).run.id);
    for (let i = 1; i <= 5; i++) ids.push((await send(u, thread.id, `Frage ${i}`)).run.id);
    const full = await call(u, 'POST', `/teacher/threads/${thread.id}/messages`, { kind: 'chat', message: 'zu viel' });
    expect(full.statusCode).toBe(429);
    expect(full.json()).toMatchObject({ error: 'teacher_queue_full' });
    for (const id of ids.reverse()) await call(u, 'POST', `/teacher/runs/${id}/stop`);
    await env.app.chat.idle();
  }, 30_000);

  it('after a restart: a run whose process died ends as an error, a queued run is picked up', async () => {
    const u = newUser('recover');
    await store.ensureUser(env.sql, u.sub, 'r');
    const thread = await newThread(u);
    const msg = async (content: string) => (await env.sql`INSERT INTO chat_messages (user_id, thread_id, role, kind, content) VALUES (${u.sub}, ${thread.id}, 'user', 'chat', ${content}) RETURNING id`)[0].id;
    const [dead] = await env.sql`
      INSERT INTO chat_runs (user_id, thread_id, user_message_id, kind, status, day, lang, owner, heartbeat_at, started_at)
      VALUES (${u.sub}, ${thread.id}, ${await msg('verloren')}, 'chat', 'running', CURRENT_DATE, 'de', 'gone-pod', now() - interval '5 minutes', now() - interval '5 minutes') RETURNING id`;
    await env.sql`INSERT INTO chat_run_events (run_id, seq, type, data) VALUES (${dead.id}, 1, 'run_started', '{"type":"run_started"}')`;
    const [left] = await env.sql`
      INSERT INTO chat_runs (user_id, thread_id, user_message_id, kind, day, lang) VALUES (${u.sub}, ${thread.id}, ${await msg('wartet noch')}, 'chat', CURRENT_DATE, 'de') RETURNING id`;
    await env.app.chat.tick();
    await env.app.chat.idle();
    const deadEvents = await follow(u, dead.id);
    expect(deadEvents.at(-1)).toMatchObject({ id: 2, data: { type: 'run_done', status: 'error', message: null, error: { code: 'interrupted', message: expect.stringContaining('neu gestartet') } } });
    expect((await call(u, 'GET', `/teacher/runs/${left.id}`)).json().run.status).toBe('done');
    // a run that is alive is not touched
    const [alive] = await env.sql`
      INSERT INTO chat_runs (user_id, thread_id, user_message_id, kind, status, day, lang, owner, heartbeat_at) VALUES (${u.sub}, ${thread.id}, ${await msg('lebt')}, 'chat', 'running', CURRENT_DATE, 'de', 'other-pod', now()) RETURNING id`;
    await env.app.chat.tick();
    expect((await call(u, 'GET', `/teacher/runs/${alive.id}`)).json().run.status).toBe('running');
    await env.sql`UPDATE chat_runs SET status = 'error' WHERE id = ${alive.id}`;
  });
});

describe.skipIf(!hasDb)('teacher chat: the conversation from before threads', () => {
  let env: TestEnv;
  beforeAll(async () => {
    env = await setupApp({ teacherMode: 'lokal', teacherStub: true });
  });
  afterAll(async () => {
    await env?.close();
  });

  it('migration 010 puts the old messages of every learner into one thread and keeps them readable', async () => {
    const u = newUser('legacy');
    const v = newUser('legacy-en', 'en');
    await store.ensureUser(env.sql, u.sub, 'l');
    await store.ensureUser(env.sql, v.sub, 'e');
    // rows as they were before 010: no thread, no blocks
    for (const [user, role, content, tools] of [
      [u.sub, 'user', 'Wie geht Takt 7?', []], [u.sub, 'assistant', 'Langsam, **linke Hand** zuerst.', ['get_profile']], [v.sub, 'user', 'Hi', []],
    ] as const) {
      await env.sql`INSERT INTO chat_messages (user_id, role, content, tools) VALUES (${user}, ${role}, ${content}, ${env.sql.json(tools as never)})`;
    }
    const sqlText = readFileSync(path.join(migrationsDir(), '010_chat_threads.sql'), 'utf8');
    const backfill = sqlText.slice(sqlText.indexOf('-- Backfill:'));
    // only these two learners have unlinked rows here; the backfill is the migration's own statement
    await env.sql.unsafe(backfill.replace('FROM chat_messages GROUP BY user_id', `FROM chat_messages WHERE user_id IN ('${u.sub}', '${v.sub}') GROUP BY user_id`));

    const threads = (await env.app.inject({ method: 'GET', url: '/api/teacher/threads', headers: u.headers })).json().threads;
    expect(threads).toMatchObject([{ title: 'Bisheriger Verlauf', archived: false, activeRunId: null }]);
    const view = (await env.app.inject({ method: 'GET', url: `/api/teacher/threads/${threads[0].id}`, headers: u.headers })).json();
    expect(view.messages).toMatchObject([
      { role: 'user', content: 'Wie geht Takt 7?', blocks: [], kind: 'chat' },
      { role: 'assistant', content: 'Langsam, **linke Hand** zuerst.', blocks: [{ type: 'text', text: 'Langsam, **linke Hand** zuerst.' }], tools: ['get_profile'] },
    ]);
    expect((await env.app.inject({ method: 'GET', url: '/api/teacher/threads', headers: v.headers })).json().threads[0].title).toBe('Earlier chat');
    // the old endpoint shows the same conversation
    const old = (await env.app.inject({ method: 'GET', url: '/api/teacher/messages', headers: u.headers })).json().messages;
    expect(old.map((m: any) => m.content)).toEqual(['Wie geht Takt 7?', 'Langsam, **linke Hand** zuerst.']);

    // the first run in the old thread has no session yet: it gets the old conversation as text, no briefing
    const sent = await env.app.inject({ method: 'POST', url: `/api/teacher/threads/${threads[0].id}/messages`, headers: u.headers, payload: { kind: 'chat', message: 'Und Takt 8?' } });
    expect(sent.statusCode).toBe(202);
    await env.app.chat.idle();
    const [thread] = await env.sql`SELECT sdk_session_id, last_answer_at FROM chat_threads WHERE id = ${threads[0].id}`;
    expect(thread.sdk_session_id).toBeTruthy();
    expect(thread.last_answer_at).toBeTruthy();

    // "clear" of the old UI archives – nothing is deleted
    expect((await env.app.inject({ method: 'DELETE', url: '/api/teacher/messages', headers: u.headers })).statusCode).toBe(204);
    expect((await env.app.inject({ method: 'GET', url: '/api/teacher/messages', headers: u.headers })).json().messages).toEqual([]);
    const [{ n }] = await env.sql`SELECT count(*)::int AS n FROM chat_messages WHERE user_id = ${u.sub}`;
    expect(n).toBe(4);
  });
});
