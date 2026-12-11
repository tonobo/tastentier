// The Agent SDK's SessionStore on Postgres (teacher_sdk_entries).

import { randomUUID } from 'node:crypto';
import type { SessionStoreEntry } from '@anthropic-ai/claude-agent-sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, migrate, type Sql } from '../../src/server/db';
import * as store from '../../src/server/store';
import { PgSessionStore } from '../../src/server/teacher/sessionStore';
import { hasDb } from '../helpers';

describe.skipIf(!hasDb)('PgSessionStore', () => {
  let sql: Sql;
  const userA = `store-a-${randomUUID()}`;
  const userB = `store-b-${randomUUID()}`;

  beforeAll(async () => {
    sql = connect(process.env.DATABASE_URL!, 2);
    await migrate(sql);
    await store.ensureUser(sql, userA, 'a');
    await store.ensureUser(sql, userB, 'b');
  });
  afterAll(async () => {
    await sql?.end({ timeout: 2 });
  });

  const entry = (type: string, extra: Record<string, unknown> = {}): SessionStoreEntry => ({
    type, uuid: randomUUID(), timestamp: new Date().toISOString(), parentUuid: null, isSidechain: false, ...extra,
  });

  it('loads exactly what was appended, in order across batches', async () => {
    const s = new PgSessionStore(sql, userA);
    const key = { projectKey: '-tmp-tastentier-teacher', sessionId: randomUUID() };
    expect(await s.load(key)).toBeNull();
    expect(await s.exists(key.sessionId)).toBe(false);
    const batch1 = [
      entry('user', { message: { role: 'user', content: 'Wie halte ich die Hand?' }, cwd: '/tmp' }),
      entry('assistant', { message: { id: 'msg_1', role: 'assistant', content: [{ type: 'thinking', thinking: 'hm', signature: 'sig' }, { type: 'text', text: 'So: … „rund“ 🎹' }] }, costUSD: 0.0012, nested: { z: 1, a: [1, 2.5, null, true] } }),
    ];
    const batch2 = [entry('user', { message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'null byte \u0000 inside' }] } }), { type: 'custom-title', customTitle: 'x' }];
    await s.append(key, batch1);
    await s.append(key, batch2);
    expect(await s.load(key)).toEqual([...batch1, ...batch2]);
    expect(await s.exists(key.sessionId)).toBe(true);
  });

  it('is idempotent by uuid; entries without uuid are always appended', async () => {
    const s = new PgSessionStore(sql, userA);
    const key = { projectKey: 'p', sessionId: randomUUID() };
    const a = entry('user');
    const b = entry('assistant');
    const marker = { type: 'mode', mode: 'normal' };
    await s.append(key, [a, b, marker]);
    // a retried batch, a replay with a duplicate inside the batch
    await s.append(key, [a, b, marker]);
    await s.append(key, [b, b]);
    expect(await s.load(key)).toEqual([a, b, marker, marker]);
    await s.append(key, []);
    expect(await s.load(key)).toHaveLength(4);
  });

  it('keeps subagent transcripts apart and lists them', async () => {
    const s = new PgSessionStore(sql, userA);
    const sessionId = randomUUID();
    const main = { projectKey: 'p', sessionId };
    const sub = { projectKey: 'p', sessionId, subpath: 'subagents/agent-1' };
    const m = entry('user');
    const x = entry('assistant');
    await s.append(main, [m]);
    await s.append(sub, [x]);
    expect(await s.load(main)).toEqual([m]);
    expect(await s.load(sub)).toEqual([x]);
    expect(await s.listSubkeys({ projectKey: 'p', sessionId })).toEqual(['subagents/agent-1']);
    const sessions = await s.listSessions('p');
    expect(sessions.find((e) => e.sessionId === sessionId)?.mtime).toBeTypeOf('number');
    await s.delete(sub);
    expect(await s.load(sub)).toBeNull();
    expect(await s.load(main)).toEqual([m]);
    await s.delete(main);
    expect(await s.load(main)).toBeNull();
  });

  it('a learner only sees their own sessions; the project key does not matter for loading', async () => {
    const a = new PgSessionStore(sql, userA);
    const b = new PgSessionStore(sql, userB);
    const sessionId = randomUUID();
    const e = entry('user');
    await a.append({ projectKey: '-tmp', sessionId }, [e]);
    expect(await b.load({ projectKey: '-tmp', sessionId })).toBeNull();
    expect(await b.exists(sessionId)).toBe(false);
    // another pod with another working directory resumes the same session
    expect(await a.load({ projectKey: '-var-tmp', sessionId })).toEqual([e]);
  });
});
