// Recording attempts and drills: idempotent by clientId (the client retries and uploads kept runs later), atomic
// (a failure in the middle leaves nothing, so the retry records everything), and free of lost updates when two
// writes of one learner meet. Plus the security headers and the local day of a completed lesson.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasDb, newUser, playPayload, setupApp, today, type TestEnv } from '../helpers';
import { readingCardId } from '../../src/shared/srs';
import { addDays } from '../../src/shared/dates';
import { CONTENT_SECURITY_POLICY } from '../../src/server/app';

describe.skipIf(!hasDb)('recording attempts and drills', () => {
  let env: TestEnv;
  beforeAll(async () => {
    env = await setupApp();
  });
  afterAll(async () => {
    await env?.close();
  });

  const call = async (method: 'GET' | 'POST' | 'PUT', url: string, headers: Record<string, string>, payload?: unknown) => {
    const res = await env.app.inject({ method, url, headers, payload: payload as never });
    return { status: res.statusCode, body: res.body ? (() => { try { return res.json(); } catch { return res.body; } })() : null, headers: res.headers };
  };
  const practiceDay = async (userId: string) => {
    const [row] = await env.sql`SELECT seconds, sessions FROM practice_days WHERE user_id = ${userId} AND day = ${today()}`;
    return row ? { seconds: row.seconds as number, sessions: row.sessions as number } : null;
  };

  /** Make every write of this user's practice day fail – a failure late in the recording transaction. */
  async function withBrokenPracticeDay(userId: string, fn: () => Promise<void>) {
    const fnName = `fail_${randomUUID().replace(/-/g, '')}`;
    await env.sql.unsafe(`
      CREATE FUNCTION ${fnName}() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.user_id = '${userId.replace(/'/g, "''")}' THEN RAISE EXCEPTION 'injected failure'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER ${fnName} BEFORE INSERT OR UPDATE ON practice_days FOR EACH ROW EXECUTE FUNCTION ${fnName}();`);
    try {
      await fn();
    } finally {
      await env.sql.unsafe(`DROP TRIGGER ${fnName} ON practice_days; DROP FUNCTION ${fnName}();`);
    }
  }

  it('an attempt sent twice at the same moment is recorded once, with one practice session', async () => {
    const u = newUser();
    const p = playPayload('u2-treppauf', { tempoPct: 60 });
    const [a, b] = await Promise.all([call('POST', '/api/attempts', u.headers, p), call('POST', '/api/attempts', u.headers, p)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect([a.body.duplicate, b.body.duplicate].sort()).toEqual([false, true]);
    expect(a.body.attemptId).toBe(b.body.attemptId);
    // a later retry (the client's backoff, an upload kept on the device) is a duplicate as well
    const c = await call('POST', '/api/attempts', u.headers, p);
    expect(c.body).toMatchObject({ duplicate: true, attemptId: a.body.attemptId, newMilestones: [], lessonCompleted: null });
    expect(c.body.progress.plays).toBe(1);
    const [{ n }] = await env.sql`SELECT count(*)::int AS n FROM attempts WHERE user_id = ${u.sub}`;
    expect(n).toBe(1);
    expect(await practiceDay(u.sub)).toEqual({ seconds: 60, sessions: 1 });
  });

  it('a failure inside the recording leaves nothing behind; the retry with the same clientId records everything', async () => {
    const u = newUser();
    await call('GET', '/api/plan', u.headers);
    const p = playPayload('u1-weisse-tasten', { tempoPct: 60 });
    await withBrokenPracticeDay(u.sub, async () => {
      const r = await call('POST', '/api/attempts', u.headers, p);
      expect(r.status).toBe(500);
    });
    // neither the attempt nor the progress moved: the practice day failed in the same transaction
    const [{ n }] = await env.sql`SELECT count(*)::int AS n FROM attempts WHERE user_id = ${u.sub}`;
    expect(n).toBe(0);
    expect((await env.sql`SELECT 1 FROM piece_progress WHERE user_id = ${u.sub}`).length).toBe(0);
    expect(await practiceDay(u.sub)).toBeNull();

    const retry = await call('POST', '/api/attempts', u.headers, p);
    expect(retry.status).toBe(200);
    expect(retry.body.duplicate).toBe(false);
    expect(retry.body.progress.plays).toBe(1);
    expect(await practiceDay(u.sub)).toEqual({ seconds: 60, sessions: 1 });
    expect(retry.body.newMilestones.map((m: { id: string }) => m.id)).toContain('erster-ton');
  });

  it('a reading round that fails half-way does not touch the cards; its retry applies them once', async () => {
    const u = newUser();
    const c = (p: number) => readingCardId('treble', p);
    const body = { clientId: randomUUID(), kind: 'noten', durationMs: 30_000, total: 2, correct: 2, reviews: [{ cardId: c(60), correct: true, rtMs: 900 }, { cardId: c(62), correct: true, rtMs: 1000 }] };
    await withBrokenPracticeDay(u.sub, async () => {
      expect((await call('POST', '/api/drills', u.headers, body)).status).toBe(500);
    });
    expect((await call('GET', '/api/srs', u.headers)).body.cards).toEqual([]);
    expect((await env.sql`SELECT 1 FROM drill_sessions WHERE user_id = ${u.sub}`).length).toBe(0);

    const [a, b] = await Promise.all([call('POST', '/api/drills', u.headers, body), call('POST', '/api/drills', u.headers, body)]);
    expect([a.body.duplicate, b.body.duplicate].sort()).toEqual([false, true]);
    const cards = (await call('GET', '/api/srs', u.headers)).body.cards as { id: string; seen: number }[];
    expect(cards.map((x) => [x.id, x.seen]).sort()).toEqual([[c(60), 1], [c(62), 1]]);
    expect((await call('GET', '/api/state', u.headers)).body.stats).toMatchObject({ readingStreak: 2, readingBestStreak: 2 });
    expect(await practiceDay(u.sub)).toEqual({ seconds: 30, sessions: 1 });
  });

  it('two reading rounds at the same moment both count in the streak (no lost update of the stats)', async () => {
    const u = newUser();
    const c = (p: number) => readingCardId('treble', p);
    const round = (p: number) => ({ clientId: randomUUID(), kind: 'noten', durationMs: 10_000, total: 1, correct: 1, reviews: [{ cardId: c(p), correct: true, rtMs: 900 }] });
    const rs = await Promise.all([60, 62, 64, 65].map((p) => call('POST', '/api/drills', u.headers, round(p))));
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect((await call('GET', '/api/state', u.headers)).body.stats).toMatchObject({ readingStreak: 4, readingBestStreak: 4 });
    expect(await practiceDay(u.sub)).toEqual({ seconds: 40, sessions: 4 });
  });

  it('ticks of plan items at the same moment do not overwrite each other', async () => {
    const u = newUser();
    const plan = (await call('GET', '/api/plan', u.headers)).body as { items: { id: string; done: boolean }[] };
    expect(plan.items.length).toBeGreaterThan(1);
    const rs = await Promise.all(plan.items.map((i) => call('PUT', `/api/plan/items/${encodeURIComponent(i.id)}`, u.headers, { done: true })));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    const after = (await call('GET', '/api/plan', u.headers)).body as { items: { done: boolean }[] };
    expect(after.items.every((i) => i.done)).toBe(true);
  });

  it('a lesson completed on the learner\'s day keeps that day, not the UTC date of its timestamp', async () => {
    const u = newUser();
    const yesterday = addDays(today(), -1);
    const r = await call('PUT', '/api/lessons/u1-haltung', { ...u.headers, 'x-local-day': yesterday }, { completed: true });
    expect(r.status).toBe(200);
    expect(r.body.completedDay).toBe(yesterday);
    // completing again keeps the first day; undoing clears it
    expect((await call('PUT', '/api/lessons/u1-haltung', u.headers, { completed: true })).body.completedDay).toBe(yesterday);
    expect((await call('PUT', '/api/lessons/u1-haltung', u.headers, { completed: false })).body).toMatchObject({ completedAt: null, completedDay: null });
    // rows from before the column: the timestamp is read in the app's time zone
    await call('PUT', '/api/lessons/u1-haltung', u.headers, { completed: true });
    await env.sql`UPDATE lesson_progress SET completed_day = NULL, completed_at = '2026-03-02T23:30:00Z' WHERE user_id = ${u.sub} AND lesson_id = 'u1-haltung'`;
    expect((await call('GET', '/api/state', u.headers)).body.lessons['u1-haltung'].completedDay).toBe('2026-03-03');
  });

  it('sends the security headers on API answers, errors included', async () => {
    const u = newUser();
    for (const r of [await call('GET', '/api/state', u.headers), await call('GET', '/api/nope', u.headers), await call('GET', '/healthz', {})]) {
      expect(r.headers['content-security-policy']).toBe(CONTENT_SECURITY_POLICY);
      expect(r.headers['x-content-type-options']).toBe('nosniff');
      expect(r.headers['x-frame-options']).toBe('DENY');
      expect(r.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    }
    expect(CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'");
    expect(CONTENT_SECURITY_POLICY).toContain("connect-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain('img-src \'self\' data: blob: https://img.youtube.com https://i.ytimg.com');
    expect(CONTENT_SECURITY_POLICY).not.toContain("'unsafe-eval'");
  });
});
