// Echo runs ("Vor- und Nachspielen") on the server: stored on their own, idempotent by clientId, the final pass
// scored again, practice time counted – and nothing that the tempo ladder, stars, streaks, passages, the plan or the
// learner model read changes.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getScore } from '../../src/shared/curriculum';
import { echoChunks } from '../../src/shared/engine/echo';
import { actionsToRaw, performNotes } from '../../src/shared/perform';
import { measureCount, selectNotes } from '../../src/shared/score';
import { hasDb, newUser, playPayload, setupApp, today, type TestEnv } from '../helpers';

describe.skipIf(!hasDb)('echo runs', () => {
  let env: TestEnv;
  beforeAll(async () => {
    env = await setupApp();
  });
  afterAll(async () => {
    await env?.close();
  });

  const call = async (method: 'GET' | 'POST', url: string, headers: Record<string, string>, payload?: unknown) => {
    const res = await env.app.inject({ method, url, headers, payload: payload as never });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };
  const lamm = getScore('u2-lamm')!;
  const last = measureCount(lamm) - 1;
  const bpm = lamm.tempo * 0.6;

  function echoPayload(opts: { completed?: boolean; perfectFinal?: boolean; final?: boolean } = {}) {
    const chunks = echoChunks(lamm, { hands: 'both', from: 0, to: last }, 2).map((c, i) => ({ from: c.from, to: c.to, tries: i === 1 ? 3 : 1, right: true }));
    const notes = selectNotes(lamm, { hands: 'both', fromMeasure: 0, toMeasure: last });
    const finalEvents = actionsToRaw(performNotes(notes, { beatMs: 60_000 / bpm, originBeat: 0, skip: opts.perfectFinal === false ? (_n, i) => i === 3 : undefined }));
    return {
      clientId: randomUUID(), scoreId: lamm.id, hands: 'both', fromMeasure: 0, toMeasure: last, chunkBars: 2, tempoPct: 60, bpm, durationMs: 95_000,
      completed: opts.completed ?? true, chunks, ...(opts.final === false ? {} : { finalEvents }),
    };
  }

  it('stores an echo run, scores the final pass and counts the practice time – without touching the progress', async () => {
    const u = newUser('echo');
    // some real progress first: one clean play run at 60 %
    expect((await call('POST', '/api/attempts', u.headers, playPayload(lamm.id, { tempoPct: 60 }))).status).toBe(200);
    const before = await call('GET', '/api/state', u.headers);
    const [{ n: attemptsBefore }] = await env.sql`SELECT count(*)::int AS n FROM attempts WHERE user_id = ${u.sub}`;
    const [dayBefore] = await env.sql`SELECT seconds, sessions FROM practice_days WHERE user_id = ${u.sub} AND day = ${today()}`;

    const p = echoPayload();
    const r = await call('POST', '/api/echo-runs', u.headers, p);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ duplicate: false, final: { right: true } });
    expect(r.body.final.result.totalNotes).toBe(selectNotes(lamm, {}).length);

    // a retry of the same run is a duplicate and counts nothing twice
    const again = await call('POST', '/api/echo-runs', u.headers, p);
    expect(again.body).toMatchObject({ duplicate: true, id: r.body.id });

    const [{ n: attemptsAfter }] = await env.sql`SELECT count(*)::int AS n FROM attempts WHERE user_id = ${u.sub}`;
    expect(attemptsAfter).toBe(attemptsBefore);
    const after = await call('GET', '/api/state', u.headers);
    expect(after.body.pieces[lamm.id]).toEqual(before.body.pieces[lamm.id]);
    const [dayAfter] = await env.sql`SELECT seconds, sessions FROM practice_days WHERE user_id = ${u.sub} AND day = ${today()}`;
    expect(dayAfter.seconds - dayBefore.seconds).toBe(95);
    expect(dayAfter.sessions - dayBefore.sessions).toBe(1);

    const list = await call('GET', `/api/echo-runs?scoreId=${lamm.id}`, u.headers);
    expect(list.body.runs).toHaveLength(1);
    expect(list.body.runs[0]).toMatchObject({ scoreId: lamm.id, chunkBars: 2, tempoPct: 60, completed: true, finalRight: true });
    expect(list.body.runs[0].chunks[1]).toMatchObject({ tries: 3, right: true });
    // the attempt history of the piece shows no echo run
    const attempts = await call('GET', `/api/attempts?scoreId=${lamm.id}`, u.headers);
    expect(attempts.body.attempts).toHaveLength(1);
  });

  it('a final pass with a missing note is not right; a stopped run adds time but no session', async () => {
    const u = newUser('echo-stop');
    const wrong = await call('POST', '/api/echo-runs', u.headers, echoPayload({ perfectFinal: false }));
    expect(wrong.body.final.right).toBe(false);
    expect(wrong.body.final.result.counts.verpasst).toBe(1);
    const stopped = await call('POST', '/api/echo-runs', u.headers, { ...echoPayload({ completed: false, final: false }), durationMs: 20_000 });
    expect(stopped.body).toMatchObject({ duplicate: false, final: null });
    const [day] = await env.sql`SELECT seconds, sessions FROM practice_days WHERE user_id = ${u.sub} AND day = ${today()}`;
    expect(day).toMatchObject({ seconds: 115, sessions: 1 });
    const state = await call('GET', '/api/state', u.headers);
    expect(state.body.pieces[lamm.id]).toBeUndefined();
  });

  it('refuses a range outside the piece and an unknown piece', async () => {
    const u = newUser('echo-bad');
    expect((await call('POST', '/api/echo-runs', u.headers, { ...echoPayload(), toMeasure: last + 5 })).status).toBe(400);
    expect((await call('POST', '/api/echo-runs', u.headers, { ...echoPayload(), scoreId: 'nope' })).status).toBe(404);
    expect((await call('POST', '/api/echo-runs', u.headers, { ...echoPayload(), chunkBars: 0 })).status).toBe(400);
  });
});
