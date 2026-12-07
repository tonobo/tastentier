// Smoke test against the real model through the Claude Agent SDK – opt-in, because it costs tokens:
//   TEACHER_LOCAL_AUTH=1 npm run test:db -- tests/api/teacher-smoke.test.ts
// Uses the Claude login of this machine (or ANTHROPIC_API_KEY / CLAUDE_CODE_OAUTH_TOKEN when set) and the model
// from TEACHER_MODEL. Runs the automatic session review once and prints what the teacher wrote, so that the
// quality of the prompt can be judged: concrete, with numbers, German, short.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasDb, learnPayload, newUser, playPayload, setupApp, today, type TestEnv } from '../helpers';
import * as store from '../../src/server/store';
import { teacherModeFromEnv } from '../../src/server/config';
import { UNITS } from '../../src/shared/curriculum';

const enabled = hasDb && process.env.TEACHER_LOCAL_AUTH === '1';

describe.skipIf(!enabled)('automatic session review with the real model', () => {
  let env: TestEnv;
  const u = newUser('smoke');

  beforeAll(async () => {
    env = await setupApp({ teacherMode: teacherModeFromEnv(process.env), teacherModel: process.env.TEACHER_MODEL || 'claude-sonnet-5-5', teacherTimeoutMs: 280_000 });
    const post = (url: string, payload: unknown) => env.app.inject({ method: 'POST', url: `/api${url}`, headers: u.headers, payload: payload as never });
    await env.app.inject({ method: 'PUT', url: '/api/settings', headers: u.headers, payload: { name: 'Alex', goals: 'Weihnachtslieder begleiten können.' } });
    await store.ensureUser(env.sql, u.sub, 'Alex');
    for (const id of UNITS.filter((x) => x.n <= 3).flatMap((x) => x.lessons.map((l) => l.id))) await env.sql`INSERT INTO lesson_progress (user_id, lesson_id, completed_at, opened_at) VALUES (${u.sub}, ${id}, now(), now())`;
    // a realistic session: one piece that runs, one where the left hand comes in early in measure 3 and the hands drift
    await post('/attempts', learnPayload('u2-freude'));
    for (let i = 0; i < 3; i++) await post('/attempts', { ...playPayload('u2-freude', { tempoPct: 60, offsetMs: (_n, k) => Math.sin(k * 3 + i) * 25 }), durationMs: 70_000 });
    await post('/attempts', learnPayload('u4-haenschen', 3));
    for (let i = 0; i < 4; i++) {
      await post('/attempts', { ...playPayload('u4-haenschen', { tempoPct: 60, offsetMs: (n, k) => (n.hand === 'L' && n.measure === 2 ? -310 : Math.sin(k * 5 + i) * 45 + (n.hand === 'L' ? -30 : 0)), replacePitch: (n) => (i === 1 && n.hand === 'R' && n.start === 20 ? n.pitch + 2 : undefined) }), durationMs: 80_000 });
    }
    await post('/drills', {
      clientId: crypto.randomUUID(), kind: 'noten', durationMs: 90_000, total: 10, correct: 7,
      reviews: [...[0, 1, 2].map(() => ({ cardId: 'r:b:53', correct: false, rtMs: 3900, answered: 55 })), ...['r:t:60', 'r:t:62', 'r:t:64', 'r:t:65', 'r:t:67', 'r:b:48', 'r:b:53'].map((cardId) => ({ cardId, correct: true, rtMs: 1900 }))],
    });
  }, 60_000);
  afterAll(async () => {
    await env?.close();
  });

  it('writes concrete feedback through the tool loop within the turn budget', async () => {
    const res = await env.app.inject({ method: 'POST', url: '/api/session/end', headers: u.headers });
    expect(res.json()).toEqual({ status: 'started' });
    await env.app.jobs.idle();
    const [job] = await env.sql`SELECT status, source, error_code, error, turns, cost_usd, tools FROM teacher_jobs WHERE user_id = ${u.sub}`;
    const feedback = (await env.app.inject({ method: 'GET', url: '/api/feedback', headers: u.headers })).json().feedback;
    const directives = await env.sql`SELECT kind, payload, reason, source, expires_on FROM teacher_directives WHERE user_id = ${u.sub} AND status = 'active'`;
    const notes = await env.sql`SELECT topic, content FROM teacher_notes WHERE user_id = ${u.sub}`;
    console.log(JSON.stringify({ job, feedback: feedback.map((f: any) => ({ source: f.source, title: f.title, body: f.body, tips: f.tips, question: f.question })), directives, notes }, null, 2));
    expect(job, job?.error).toMatchObject({ status: 'done', source: 'teacher' });
    expect(job.turns).toBeLessThanOrEqual(9);
    expect(job.tools).toContain('give_feedback');
    expect(feedback).toHaveLength(1);
    const f = feedback[0];
    expect(f).toMatchObject({ kind: 'session', source: 'teacher', day: today() });
    // concrete: names the piece and the measure, carries numbers; German; short
    expect(f.body).toMatch(/Hänschen/);
    expect(f.body).toMatch(/Takt 3/);
    expect(f.body).toMatch(/\d/);
    expect(f.body).toMatch(/linke|Hand|Durchl/);
    expect(f.body.length).toBeGreaterThan(150);
    expect(f.body.length).toBeLessThan(1500);
    expect(f.tips.length).toBeGreaterThanOrEqual(1);
    expect(f.tips.length).toBeLessThanOrEqual(3);
  }, 300_000);
});
