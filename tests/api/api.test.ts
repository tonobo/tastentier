import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasDb, learnPayload, newUser, playPayload, setupApp, today, type TestEnv } from '../helpers';
import { READING_STAGES, readingCardId } from '../../src/shared/srs';
import * as store from '../../src/server/store';
import { addDays } from '../../src/shared/dates';
import { generateRhythm, rhythmSignature } from '../../src/shared/rhythm';

describe.skipIf(!hasDb)('HTTP API against PostgreSQL', () => {
  let env: TestEnv;
  beforeAll(async () => {
    env = await setupApp();
  });
  afterAll(async () => {
    await env?.close();
  });

  const call = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, headers: Record<string, string>, payload?: unknown) => {
    const res = await env.app.inject({ method, url, headers, payload: payload as never });
    return { status: res.statusCode, body: res.body ? (() => { try { return res.json(); } catch { return res.body; } })() : null, raw: res };
  };

  it('answers health and readiness probes without authentication', async () => {
    expect((await call('GET', '/healthz', {})).body).toEqual({ ok: true });
    expect((await call('GET', '/readyz', {})).body).toEqual({ ok: true });
  });

  it('rejects API calls without or with a broken token', async () => {
    expect((await call('GET', '/api/state', {})).status).toBe(401);
    expect((await call('GET', '/api/state', { authorization: 'Bearer not-a-jwt' })).status).toBe(401);
    expect((await call('GET', '/api/state', { authorization: 'Basic abc' })).status).toBe(401);
    const noSub = Buffer.from('{"alg":"none"}').toString('base64url') + '.' + Buffer.from('{"name":"x"}').toString('base64url') + '.';
    expect((await call('GET', '/api/state', { authorization: `Bearer ${noSub}` })).body).toMatchObject({ error: 'unauthorized' });
  });

  it('creates the user from the JWT and returns an empty state', async () => {
    const u = newUser('anna');
    const { status, body } = await call('GET', '/api/state', u.headers);
    expect(status).toBe(200);
    expect(body.user).toMatchObject({ id: u.sub, name: 'anna-name' });
    expect(body.settings).toMatchObject({ naming: 'de', dailyMinutes: 20, weeklyGoal: 5, latencyMs: 0 });
    expect(body).toMatchObject({ pieces: {}, lessons: {}, milestones: [], firstVisit: true });
    expect(body.streak).toMatchObject({ totalDays: 0, totalMinutes: 0, weekStreak: 0 });
    expect(body.mascot.stage).toBe(0);
    // the reading trainer waits for the treble clef lesson
    expect(body.reading).toMatchObject({ due: 0, stage: 0, locked: true });
  });

  it('validates and stores settings', async () => {
    const u = newUser();
    const ok = await call('PUT', '/api/settings', u.headers, { naming: 'en', dailyMinutes: 30, weeklyGoal: 4 });
    expect(ok.body.settings).toMatchObject({ naming: 'en', dailyMinutes: 30, weeklyGoal: 4, output: 'audio' });
    const bad = await call('PUT', '/api/settings', u.headers, { dailyMinutes: 500 });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe('validation');
    expect((await call('PUT', '/api/settings', u.headers, { hacker: true })).status).toBe(400);
    expect((await call('PUT', '/api/settings', u.headers, { bossId: 'gibt-es-nicht' })).status).toBe(400);
    expect((await call('PUT', '/api/settings', u.headers, { bossId: 'u16-elise' })).body.settings.bossId).toBe('u16-elise');
    expect((await call('GET', '/api/state', u.headers)).body.settings.naming).toBe('en');
  });

  it('awards the calibration milestone when the latency is saved', async () => {
    const u = newUser();
    const r = await call('PUT', '/api/settings', u.headers, { latencyMs: 23, calibratedAt: new Date().toISOString() });
    expect(r.body.newMilestones.map((m: { id: string }) => m.id)).toEqual(['kalibriert']);
  });

  it('gives the first star for a low-error learn run and completes nothing else', async () => {
    const u = newUser();
    const r = await call('POST', '/api/attempts', u.headers, learnPayload('u2-leitnoten'));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ clean: true, full: true, duplicate: false, events: ['star1'] });
    expect(r.body.progress).toMatchObject({ stars: 1, learnDone: true, plays: 1 });
    expect(r.body.newMilestones.map((m: { id: string }) => m.id)).toEqual(expect.arrayContaining(['erster-ton', 'erster-stern']));
    // a star from learn mode alone no longer completes the lesson (C7)
    expect(r.body.lessonCompleted).toBeNull();
    const many = await call('POST', '/api/attempts', u.headers, learnPayload('u2-schritte', 9));
    expect(many.body.clean).toBe(false);
    expect(many.body.progress.stars).toBe(0);
  });

  it('does not trust a learn summary that does not match the score', async () => {
    const u = newUser();
    const p = learnPayload('u2-leitnoten');
    p.learn.totalNotes = 2;
    const r = await call('POST', '/api/attempts', u.headers, p);
    expect(r.body.clean).toBe(false);
    expect(r.body.progress.stars).toBe(0);
  });

  it('re-scores play attempts on the server from the raw events', async () => {
    const u = newUser();
    const clean = await call('POST', '/api/attempts', u.headers, playPayload('u2-treppauf', { tempoPct: 60 }));
    expect(clean.body.result).toMatchObject({ mode: 'play', clean: true, wrongNotes: 0 });
    expect(clean.body.result.counts.perfekt).toBe(11);
    expect(clean.body.result.version).toBe(2);
    // a clean run with metronome also proves that the notes are learned
    expect(clean.body.progress).toMatchObject({ cleanStreak: 1, ladderIdx: 0, stars: 1, learnDone: true });

    const late = await call('POST', '/api/attempts', u.headers, playPayload('u2-treppauf', { tempoPct: 60, offsetMs: (_n, i) => (i === 2 ? 400 : 0) }));
    expect(late.body.result.clean).toBe(false);
    expect(late.body.result.notes[2]).toMatchObject({ judgment: 'verpasst', delta: 400, errorClass: 'late' });
    expect(late.body.result.late).toBe(1);
    expect(late.body.progress.cleanStreak).toBe(0);

    const wrong = await call('POST', '/api/attempts', u.headers, playPayload('u2-treppauf', { tempoPct: 60, replacePitch: (_n, i) => (i === 0 ? 61 : undefined) }));
    expect(wrong.body.result).toMatchObject({ wrongNotes: 1, clean: false });
    expect(wrong.body.result.counts.verpasst).toBe(1);
  });

  it('climbs the tempo ladder step by step: no jumps, two stars for the 80 % step, three only on a second day (C1)', async () => {
    const u = newUser();
    const yesterday = addDays(today(), -1);
    const post = (tempoPct: number, day: string, over: Record<string, unknown> = {}) => call('POST', '/api/attempts', u.headers, { ...playPayload('u2-treppauf', { tempoPct }), day, ...over });
    let last;
    for (let i = 0; i < 3; i++) last = await post(60, yesterday);
    expect(last!.body.progress).toMatchObject({ ladderIdx: 1, cleanStreak: 0, cleanRuns: 3, stars: 1 });
    expect(last!.body.events).toContain('ladderUp');
    // one clean run at 100 % is one run of the 70 % step – not three stars
    const lucky = await post(100, yesterday);
    expect(lucky.body.progress).toMatchObject({ stars: 1, ladderIdx: 1, cleanStreak: 1, bestCleanTempo: 100 });
    expect(lucky.body.newMilestones.map((m: { id: string }) => m.id)).not.toContain('zieltempo');
    for (let i = 0; i < 2; i++) last = await post(70, yesterday);
    expect(last!.body.progress).toMatchObject({ ladderIdx: 2, stars: 1 });
    // from the 80 % step on, clean runs with note names do not count
    const named = await post(80, yesterday, { aids: { noteNames: true } });
    expect(named.body.events).toContain('namesBlocked');
    expect(named.body.progress).toMatchObject({ ladderIdx: 2, cleanStreak: 0 });
    for (let i = 0; i < 3; i++) last = await post(80, yesterday);
    expect(last!.body.progress).toMatchObject({ ladderIdx: 3, stars: 2 });
    expect(last!.body.events).toEqual(expect.arrayContaining(['star2', 'ladderUp']));
    for (let i = 0; i < 3; i++) last = await post(90, yesterday);
    for (let i = 0; i < 3; i++) last = await post(100, yesterday);
    expect(last!.body.progress).toMatchObject({ ladderIdx: 4, cleanStreak: 3, stars: 2 });
    expect(last!.body.events).toEqual(expect.arrayContaining(['ladderDone', 'star3Pending']));
    expect(last!.body.newMilestones.map((m: { id: string }) => m.id)).toContain('tempo-leiter');
    // the next day: a clean 100 % run is the retention proof
    const s3 = await post(100, today());
    expect(s3.body.progress).toMatchObject({ stars: 3, bestCleanTempo: 100, ladderIdx: 4 });
    expect(s3.body.events).toEqual(['cleanRun', 'star3']);
    expect(s3.body.newMilestones.map((m: { id: string }) => m.id)).toContain('zieltempo');
    const state = (await call('GET', '/api/state', u.headers)).body;
    expect(state.pieces['u2-treppauf'].stars).toBe(3);
    // the review schedule started with the first clean run yesterday and is not due yet
    expect(state.pieces['u2-treppauf'].reviewDue).toBe(addDays(yesterday, 2));
  });

  it('counts loops and single hands on a passage ladder of their own, never towards stars (C9)', async () => {
    const u = newUser();
    const loopPayload = () => playPayload('u4-haenschen', { tempoPct: 60, fromMeasure: 2, toMeasure: 3 });
    const loop = await call('POST', '/api/attempts', u.headers, loopPayload());
    expect(loop.body).toMatchObject({ full: false, clean: true });
    expect(loop.body.progress).toMatchObject({ stars: 0, cleanStreak: 0 });
    expect(loop.body.progress.passages['both|2-3']).toMatchObject({ ladderIdx: 0, cleanStreak: 1 });
    await call('POST', '/api/attempts', u.headers, loopPayload());
    const third = await call('POST', '/api/attempts', u.headers, loopPayload());
    expect(third.body.events).toEqual(['passageUp', 'passageReady']);
    expect(third.body.progress.passages['both|2-3']).toMatchObject({ ladderIdx: 1, cleanStreak: 0 });
    const right = await call('POST', '/api/attempts', u.headers, playPayload('u4-haenschen', { tempoPct: 100, hands: 'R' }));
    expect(right.body.full).toBe(false);
    expect(right.body.progress.stars).toBe(0);
    expect(Object.keys(right.body.progress.passages).sort()).toEqual(['R|0-7', 'both|2-3'].sort());
    const both = await call('POST', '/api/attempts', u.headers, playPayload('u4-haenschen', { tempoPct: 100 }));
    expect(both.body.progress).toMatchObject({ stars: 1, ladderIdx: 0, cleanStreak: 1 });
    expect(both.body.newMilestones.map((m: { id: string }) => m.id)).not.toContain('beide-haende');
    const list = (await call('GET', '/api/attempts?scoreId=u4-haenschen', u.headers)).body.attempts;
    expect(list.map((a: { passage: string | null }) => a.passage)).toEqual([null, 'R|0-7', 'both|2-3', 'both|2-3', 'both|2-3']);
  });

  it('offers and applies one step back on the ladder (C10)', async () => {
    const u = newUser();
    expect((await call('POST', '/api/pieces/u2-treppauf/step-back', u.headers)).status).toBe(404);
    for (let i = 0; i < 3; i++) await call('POST', '/api/attempts', u.headers, playPayload('u2-treppauf', { tempoPct: 60 }));
    const r = await call('POST', '/api/pieces/u2-treppauf/step-back', u.headers);
    expect(r.status).toBe(200);
    expect(r.body.progress).toMatchObject({ ladderIdx: 0, cleanStreak: 0, stars: 1, cleanRuns: 3 });
  });

  it('is idempotent per client id', async () => {
    const u = newUser();
    const p = playPayload('u2-treppauf', { tempoPct: 60 });
    const a = await call('POST', '/api/attempts', u.headers, p);
    const b = await call('POST', '/api/attempts', u.headers, p);
    expect(b.body).toMatchObject({ duplicate: true, attemptId: a.body.attemptId });
    expect(b.body.progress.plays).toBe(1);
    expect((await call('GET', '/api/attempts?scoreId=u2-treppauf', u.headers)).body.attempts).toHaveLength(1);
  });

  it('lists attempts and returns raw events for replay', async () => {
    const u = newUser();
    const p = playPayload('u2-schritte', { tempoPct: 70 });
    const a = await call('POST', '/api/attempts', u.headers, p);
    await call('POST', '/api/attempts', u.headers, learnPayload('u2-schritte'));
    const list = (await call('GET', '/api/attempts?scoreId=u2-schritte', u.headers)).body.attempts;
    expect(list).toHaveLength(2);
    expect(list.map((x: { mode: string }) => x.mode).sort()).toEqual(['learn', 'play']);
    const one = (await call('GET', `/api/attempts/${a.body.attemptId}`, u.headers)).body;
    expect(one.events).toHaveLength(p.events.length);
    expect(one).toMatchObject({ scoreId: 'u2-schritte', tempoPct: 70, clean: true });
    expect((await call('GET', '/api/attempts/999999999', u.headers)).status).toBe(404);
    expect((await call('GET', '/api/attempts/abc', u.headers)).status).toBe(404);
  });

  it('validates attempt payloads and unknown scores', async () => {
    const u = newUser();
    expect((await call('POST', '/api/attempts', u.headers, { ...playPayload('u2-treppauf'), scoreId: 'nope' })).status).toBe(404);
    expect((await call('POST', '/api/attempts', u.headers, { ...playPayload('u2-treppauf'), toMeasure: 99 })).status).toBe(400);
    expect((await call('POST', '/api/attempts', u.headers, { ...playPayload('u2-treppauf'), clientId: 'x' })).status).toBe(400);
    expect((await call('POST', '/api/attempts', u.headers, { ...playPayload('u2-treppauf'), events: [[0, 7, 60, 60]] })).status).toBe(400);
    const r = await call('POST', '/api/attempts', u.headers, { mode: 'play' });
    expect(r.status).toBe(400);
    expect(r.body.details.length).toBeGreaterThan(0);
    expect(JSON.stringify(r.body)).not.toMatch(/at .*\.ts|node_modules/);
  });

  it('persists reading reviews as SRS cards and tracks the streak', async () => {
    const u = newUser();
    const c = (p: number) => readingCardId('treble', p);
    const reviews = [
      { cardId: c(60), correct: true, rtMs: 1200 },
      { cardId: c(62), correct: true, rtMs: 1400 },
      { cardId: c(64), correct: false, rtMs: 2500, answered: 67 },
      { cardId: c(64), correct: true, rtMs: 2000 },
      { cardId: c(60), correct: true, rtMs: 900 },
      { cardId: 'bogus', correct: true, rtMs: 1 },
    ];
    const r = await call('POST', '/api/drills', u.headers, { clientId: randomUUID(), kind: 'noten', durationMs: 60_000, total: 5, correct: 4, reviews });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ duplicate: false, readingStreak: 2, readingBestStreak: 2, unlockedStage: 0 });
    const cards = (await call('GET', '/api/srs', u.headers)).body.cards as { id: string; seen: number; correct: number; reps: number; lapses: number; confusions: Record<string, number>; avgRtMs: number; intervalDays: number }[];
    expect(cards).toHaveLength(3);
    const e = cards.find((x) => x.id === c(64))!;
    // statistics count every answer; the schedule only moves with scheduled reviews (the repeat inside the round is not one)
    expect(e).toMatchObject({ seen: 2, correct: 1, lapses: 1, reps: 0, confusions: { 67: 1 } });
    expect(cards.find((x) => x.id === c(60))).toMatchObject({ seen: 2, correct: 2, reps: 1 });
    expect(cards.every((x) => x.intervalDays < 1)).toBe(true);
    const state = (await call('GET', '/api/state', u.headers)).body;
    expect(state.stats).toMatchObject({ readingStreak: 2, readingBestStreak: 2 });
    expect(state.reading.seen).toBe(3);
    expect(state.streak.totalMinutes).toBe(1);
  });

  it('does not unlock the next reading stage within one evening, but awards the 25-in-a-row milestone', async () => {
    const u = newUser();
    const ids = READING_STAGES[0].cards.map(([clef, p]) => readingCardId(clef, p));
    const t0 = Date.now() - 600_000;
    const reviews = Array.from({ length: 25 }, (_, i) => ({ cardId: ids[i % ids.length], correct: true, rtMs: 1000, at: t0 + i * 4000 }));
    const r = await call('POST', '/api/drills', u.headers, { clientId: randomUUID(), kind: 'noten', durationMs: 120_000, total: 25, correct: 25, reviews });
    expect(r.body.unlockedStage).toBe(0);
    expect(r.body.readingBestStreak).toBe(25);
    expect(r.body.newMilestones.map((m: { id: string }) => m.id)).toContain('lesen-25');
    const cards = (await call('GET', '/api/srs', u.headers)).body.cards as { seen: number; reps: number; intervalDays: number }[];
    expect(cards.every((x) => x.seen === 5 && x.reps === 1 && x.intervalDays < 0.01)).toBe(true);
  });

  it('raises the rhythm level after three different clean patterns at first sight', async () => {
    const u = newUser();
    const tap = (seed: number, over: Record<string, unknown> = {}, level = 0) =>
      call('POST', '/api/drills', u.headers, { clientId: randomUUID(), kind: 'rhythmus', durationMs: 20_000, total: 1, correct: 1, run: { level, seed, firstTry: true, events: playPayload(generateRhythm(level, seed)).events, ...over } });
    // three seeds with three different patterns
    const seeds: number[] = [];
    for (let s = 1; seeds.length < 4; s++) if (!seeds.some((x) => rhythmSignature(generateRhythm(0, x)) === rhythmSignature(generateRhythm(0, s)))) seeds.push(s);
    let r = await tap(seeds[0]);
    expect(r.body).toMatchObject({ rhythmLevel: 0, rhythmCleanAtLevel: 1, rhythmLevelUp: false, result: { clean: true } });
    expect(r.body.newMilestones.map((m: { id: string }) => m.id)).toContain('rhythmus-sicher');
    // the same pattern again, a repeat ("Nochmal") and an unclean run do not count
    expect((await tap(seeds[0])).body.rhythmCleanAtLevel).toBe(1);
    expect((await tap(seeds[1], { firstTry: false })).body.rhythmCleanAtLevel).toBe(1);
    r = await tap(seeds[2], { events: [] });
    expect(r.body).toMatchObject({ rhythmCleanAtLevel: 1, result: { clean: false } });
    // the client cannot claim a clean run: the server scores the events itself
    expect((await call('POST', '/api/drills', u.headers, { clientId: randomUUID(), kind: 'rhythmus', durationMs: 1, total: 3, correct: 3, detail: { level: 0, cleanRuns: 3 } })).body.rhythmLevel).toBe(0);
    expect((await tap(seeds[1])).body).toMatchObject({ rhythmLevel: 0, rhythmCleanAtLevel: 2 });
    r = await tap(seeds[3]);
    expect(r.body).toMatchObject({ rhythmLevel: 1, rhythmCleanAtLevel: 0, rhythmLevelUp: true });
    // a clean run on a lower level does not move the counter of the current one
    expect((await tap(seeds[2])).body).toMatchObject({ rhythmLevel: 1, rhythmCleanAtLevel: 0 });
    expect((await call('GET', '/api/state', u.headers)).body.stats).toMatchObject({ rhythmLevel: 1, rhythmCleanPatterns: [], rhythmClean: true });
  });

  it('generates a daily plan without the teacher and ticks items only when their goal is met (C4)', async () => {
    const u = newUser();
    const plan = (await call('GET', '/api/plan', u.headers)).body;
    expect(plan).toMatchObject({ source: 'auto', day: today() });
    // day 1: the lesson comes first, no warm-up with an exercise nobody has seen yet
    // … and no trainer either: every trainer waits for the lesson that explains it
    // two short exercises on the first day (the first units move quickly while everything is clean)
    expect(plan.items.map((i: { kind: string }) => i.kind)).toEqual(['new', 'new']);
    expect(plan.items.reduce((s: number, i: { minutes: number }) => s + i.minutes, 0)).toBe(20);
    expect((await call('GET', '/api/plan', u.headers)).body).toEqual(plan);

    const target = plan.items[0].targetScoreId;
    expect(target).toBe('u1-finger-rechts');
    // a loop of the new exercise does not tick the block, a full run does
    const score = playPayload(target, { fromMeasure: 0, toMeasure: 0 });
    await call('POST', '/api/attempts', u.headers, { ...score, mode: 'learn', learn: { finished: true, totalEvents: 1, totalNotes: 1, wrongNotes: 0, wrongByMeasure: {}, troubleNotes: [], durationMs: 1000, lowError: true, accuracy: 1 }, events: [] });
    expect((await call('GET', '/api/plan', u.headers)).body.items[0].done).toBe(false);
    await call('POST', '/api/attempts', u.headers, learnPayload(target));
    const after = (await call('GET', '/api/plan', u.headers)).body;
    expect(after.items.find((i: { kind: string }) => i.kind === 'new').done).toBe(true);

    const first = after.items[0];
    const manual = (await call('PUT', `/api/plan/items/${first.id}`, u.headers, { done: false })).body;
    expect(manual.items.find((i: { id: string }) => i.id === first.id).done).toBe(false);
    expect((await call('PUT', '/api/plan/items/nope', u.headers, { done: true })).status).toBe(404);

    const regen = (await call('POST', '/api/plan/regenerate', u.headers)).body;
    expect(regen.items.every((i: { done: boolean }) => !i.done)).toBe(true);
    // the exercise is started now: it has become the current piece, in learn mode until the notes sit
    expect(regen.items.map((i: { kind: string }) => i.kind)).toContain('piece');
  });

  it('plans a trainer only once its lesson is done, links it by its drill kind and ticks it when the drill is recorded', async () => {
    type Item = { kind: string; done: boolean; ref: { type: string; id: string } };
    const drillOf = async (headers: Record<string, string>): Promise<Item | undefined> => (await call('POST', '/api/plan/regenerate', headers)).body.items.find((i: Item) => i.ref.type === 'drill');
    const u = newUser();
    expect(await drillOf(u.headers)).toBeUndefined();
    // the pulse lesson opens the rhythm trainer – the only drill the plan may pick now
    for (const id of ['u1-haltung', 'u1-tastatur', 'u1-puls']) await call('PUT', `/api/lessons/${id}`, u.headers, { completed: true });
    const rhythm = await drillOf(u.headers);
    expect(rhythm).toMatchObject({ kind: 'rhythm', ref: { type: 'drill', id: 'rhythmus' }, done: false });
    // a different trainer does not tick it, the planned one does
    await call('POST', '/api/drills', u.headers, { clientId: randomUUID(), kind: 'gehoer', durationMs: 20_000, total: 1, correct: 1, items: [{ itemId: 'x', correct: true }] });
    expect((await call('GET', '/api/plan', u.headers)).body.items.find((i: Item) => i.ref.type === 'drill').done).toBe(false);
    await call('POST', '/api/drills', u.headers, { clientId: randomUUID(), kind: 'rhythmus', durationMs: 20_000, total: 1, correct: 1 });
    expect((await call('GET', '/api/plan', u.headers)).body.items.find((i: Item) => i.ref.type === 'drill').done).toBe(true);

    // with unit 2 done all five trainers take turns; each one is ticked by its own kind
    const v = newUser();
    for (const id of ['u1-haltung', 'u1-tastatur', 'u1-puls', 'u2-violinschluessel', 'u2-schritte', 'u2-terzen']) await call('PUT', `/api/lessons/${id}`, v.headers, { completed: true });
    const seen = new Set<string>();
    for (let d = 0; d < 12; d++) {
      const day = addDays(today(), d);
      const item = (await store.getOrCreatePlan(env.sql, v.sub, day)).items.find((i) => i.ref.type === 'drill')!;
      expect(item.done).toBe(false);
      seen.add(item.ref.id);
      await store.recordDrill(env.sql, v.sub, { clientId: randomUUID(), kind: item.ref.id as 'noten', day, durationMs: 20_000, total: 1, correct: 1 });
      expect((await store.getPlan(env.sql, v.sub, day))!.items.find((i) => i.ref.type === 'drill')!.done, item.ref.id).toBe(true);
    }
    expect([...seen].sort()).toEqual(['blattspiel', 'gehoer', 'intervalle', 'noten', 'rhythmus']);
  });

  it('keeps the plan texts in step with the progress and ticks a piece only after a full run in play mode (B10, C4)', async () => {
    const u = newUser();
    for (const id of ['u1-haltung', 'u1-schwarze-tasten', 'u1-tastatur', 'u1-puls', 'u2-violinschluessel', 'u2-schritte', 'u2-erstes-lied', 'u2-terzen']) await call('PUT', `/api/lessons/${id}`, u.headers, { completed: true });
    const yesterday = addDays(today(), -1);
    await call('POST', '/api/attempts', u.headers, { ...playPayload('u2-lamm', { tempoPct: 60 }), day: yesterday });
    const plan = (await call('GET', '/api/plan', u.headers)).body;
    const piece = plan.items.find((i: { kind: string }) => i.kind === 'piece');
    expect(piece).toMatchObject({ ref: { type: 'score', id: 'u2-lamm' }, tempoPct: 60, mode: 'play', done: false });
    expect(piece.instruction).toMatch(/bei 60 %: noch 2 saubere Durchläufe/);
    // a loop: not ticked
    await call('POST', '/api/attempts', u.headers, playPayload('u2-lamm', { tempoPct: 60, fromMeasure: 0, toMeasure: 1 }));
    expect((await call('GET', '/api/plan', u.headers)).body.items.find((i: { kind: string }) => i.kind === 'piece').done).toBe(false);
    // a full run: ticked, and the text counts down instead of going stale
    await call('POST', '/api/attempts', u.headers, playPayload('u2-lamm', { tempoPct: 60 }));
    let now = (await call('GET', '/api/plan', u.headers)).body.items.find((i: { kind: string }) => i.kind === 'piece');
    expect(now.done).toBe(true);
    expect(now.instruction).toMatch(/noch 1 sauberer Durchlauf/);
    await call('POST', '/api/attempts', u.headers, playPayload('u2-lamm', { tempoPct: 60 }));
    now = (await call('GET', '/api/plan', u.headers)).body.items.find((i: { kind: string }) => i.kind === 'piece');
    expect(now).toMatchObject({ tempoPct: 70 });
    expect(now.instruction).toMatch(/bei 70 %: noch 3 saubere Durchläufe/);
  });

  it('tracks lessons: manual completion, checklist, completion by skill only after the text was opened (C4, C7)', async () => {
    const u = newUser();
    const a = await call('PUT', '/api/lessons/u3-klaviersystem', u.headers, { completed: true });
    expect(a.body.completedAt).toBeTruthy();
    expect(a.body.openedAt).toBeTruthy();
    const b = await call('PUT', '/api/lessons/u1-haltung', u.headers, { checklist: [0, 2] });
    expect(b.body).toMatchObject({ checklist: [0, 2], completedAt: null, openedAt: null });
    expect((await call('PUT', '/api/lessons/nope', u.headers, { completed: true })).status).toBe(404);

    // stars from learn mode are not enough …
    await call('POST', '/api/attempts', u.headers, learnPayload('u1-puls-viertel'));
    const learned = await call('POST', '/api/attempts', u.headers, learnPayload('u1-puls-links'));
    expect(learned.body.progress.stars).toBe(1);
    expect(learned.body.lessonCompleted).toBeNull();
    // … every exercise also needs a clean run with metronome at 60 % or more …
    await call('POST', '/api/attempts', u.headers, playPayload('u1-puls-viertel', { tempoPct: 60 }));
    await call('POST', '/api/attempts', u.headers, playPayload('u1-puls-links', { tempoPct: 50 }));
    const slow = await call('POST', '/api/attempts', u.headers, playPayload('u1-puls-links', { tempoPct: 60 }));
    expect(slow.body.clean).toBe(true);
    // … and the lesson must have been opened: it never completes itself unread
    expect(slow.body.lessonCompleted).toBeNull();
    expect((await call('GET', '/api/state', u.headers)).body.lessons['u1-puls']).toBeUndefined();
    const opened = await call('PUT', '/api/lessons/u1-puls', u.headers, { opened: true });
    expect(opened.body.openedAt).toBeTruthy();
    expect(opened.body.completedAt).toBeTruthy();

    // opened first, then played: completes with the attempt that fulfils the criterion
    await call('PUT', '/api/lessons/u2-violinschluessel', u.headers, { opened: true });
    const star = await call('POST', '/api/attempts', u.headers, learnPayload('u2-leitnoten'));
    expect(star.body.lessonCompleted).toBeNull();
    const clean = await call('POST', '/api/attempts', u.headers, playPayload('u2-leitnoten', { tempoPct: 60 }));
    expect(clean.body.lessonCompleted).toBe('u2-violinschluessel');

    // the black keys only show the keyboard: the star from learn mode completes the lesson
    await call('PUT', '/api/lessons/u1-schwarze-tasten', u.headers, { opened: true });
    const black = await call('POST', '/api/attempts', u.headers, learnPayload('u1-schwarze-tasten'));
    expect(black.body.lessonCompleted).toBe('u1-schwarze-tasten');

    const state = (await call('GET', '/api/state', u.headers)).body;
    expect(Object.keys(state.lessons).sort()).toEqual(['u1-haltung', 'u1-puls', 'u1-schwarze-tasten', 'u2-violinschluessel', 'u3-klaviersystem']);
    expect(state.lessons['u1-puls'].completedAt).toBeTruthy();
  });

  it('counts a practice day with the first finished run, tracks active time and yesterday (C3)', async () => {
    const u = newUser();
    const fresh = (await call('GET', '/api/state', u.headers)).body;
    expect(fresh.streak).toMatchObject({ practisedToday: false, practisedYesterday: false, firstPractice: null, totalDays: 0 });
    // reading a lesson: time, but not yet a practice day
    expect((await call('POST', '/api/practice-time', u.headers, { seconds: 45 })).status).toBe(204);
    expect((await call('POST', '/api/practice-time', u.headers, { seconds: 4000 })).status).toBe(400);
    expect((await call('GET', '/api/state', u.headers)).body.streak).toMatchObject({ practisedToday: false, totalDays: 0, totalMinutes: 1 });
    // an aborted learn run: time only
    const aborted = learnPayload('u1-puls-viertel', 0, { durationMs: 20_000 });
    aborted.learn.finished = false;
    await call('POST', '/api/attempts', u.headers, aborted);
    expect((await call('GET', '/api/state', u.headers)).body.streak.practisedToday).toBe(false);
    // one short finished run: the day counts at once ("0 Übetage" right after practising is gone)
    await call('POST', '/api/attempts', u.headers, { ...learnPayload('u1-puls-viertel', 0, { durationMs: 30_000 }), day: addDays(today(), -1) });
    const st = (await call('GET', '/api/state', u.headers)).body.streak;
    expect(st).toMatchObject({ practisedToday: false, practisedYesterday: true, totalDays: 1, firstPractice: addDays(today(), -1) });
    // the weekly goal of the running week is remembered
    await call('PUT', '/api/settings', u.headers, { weeklyGoal: 3 });
    expect((await call('GET', '/api/state', u.headers)).body.streak.weeklyGoal).toBe(3);
    const goals = await env.sql`SELECT goal FROM week_goals WHERE user_id = ${u.sub}`;
    expect(goals.map((g) => g.goal)).toEqual([3]);
  });

  it('stores custom pieces, rejects invalid text with a readable message', async () => {
    const u = newUser();
    const bad = await call('POST', '/api/scores', u.headers, { title: 'Kaputt', source: "R: c'4 d' e' | f'1" });
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ error: 'score_parse' });
    expect(bad.body.message).toMatch(/Takt 1/);
    // the same error for a learner with English texts
    const badEn = await call('POST', '/api/scores', newUser('user', 'en').headers, { title: 'Broken', source: "R: c'4 d' e' | f'1" });
    expect(badEn.body).toMatchObject({ error: 'score_parse', message: 'Bar 1 (right hand): 3 instead of 4 quarter notes.' });
    const ok = await call('POST', '/api/scores', u.headers, { title: 'Mein Lied', source: "tempo: 90\nR: c'4 d' e' f' | g'1\nL: c1 | c1" });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ id: 'eigen-mein-lied', origin: 'user' });
    expect(ok.body.score).toMatchObject({ tempo: 90, title: 'Mein Lied' });
    const second = await call('POST', '/api/scores', u.headers, { title: 'Mein Lied', source: "R: c'1" });
    expect(second.body.id).toBe('eigen-mein-lied-2');
    const state = (await call('GET', '/api/state', u.headers)).body;
    expect(state.customScores).toHaveLength(2);
    expect(state.milestones.map((m: { id: string }) => m.id)).toContain('eigenes-stueck');

    const played = await call('POST', '/api/attempts', u.headers, playPayload(ok.body.score, { tempoPct: 100 }));
    // one clean run at 100 % is one run of the first ladder step: a star for the notes, nothing more
    expect(played.body.progress).toMatchObject({ stars: 1, ladderIdx: 0, cleanStreak: 1 });

    await call('PUT', '/api/settings', u.headers, { bossId: 'eigen-mein-lied' });
    expect((await call('DELETE', '/api/scores/eigen-mein-lied', u.headers)).status).toBe(204);
    expect((await call('DELETE', '/api/scores/eigen-mein-lied', u.headers)).status).toBe(404);
    expect((await call('GET', '/api/state', u.headers)).body.settings.bossId).toBeNull();
    expect((await call('GET', '/api/scores', u.headers)).body.scores).toHaveLength(1);
  });

  it('counts held durations towards "clean" where duration is the topic, and files reading pieces after one clean run', async () => {
    const u = newUser();
    // every note released far too early: fine in an ordinary exercise …
    const plain = await call('POST', '/api/attempts', u.headers, playPayload('u2-treppauf', { tempoPct: 60, articulation: 0.3 }));
    expect(plain.body.result).toMatchObject({ clean: true, shortReleases: 11 });
    expect(plain.body.result.durationCounts).toBeUndefined();
    // … but not in "Pausen aushalten" and "Fünftonraum legato"
    for (const id of ['u4-pausen', 'u2-fuenfton']) {
      const short = await call('POST', '/api/attempts', u.headers, playPayload(id, { tempoPct: 60, articulation: 0.3 }));
      expect(short.body.result, id).toMatchObject({ clean: false, durationCounts: true, durationFailed: true, wrongNotes: 0 });
      expect(short.body.clean, id).toBe(false);
      expect(short.body.progress.cleanStreak, id).toBe(0);
      const held = await call('POST', '/api/attempts', u.headers, playPayload(id, { tempoPct: 60 }));
      expect(held.body.result, id).toMatchObject({ clean: true, durationCounts: true, durationFailed: false });
    }
    // staccato as written is clean
    expect((await call('POST', '/api/attempts', u.headers, playPayload('u5-staccato', { tempoPct: 60 }))).body.result).toMatchObject({ clean: true, durationCounts: true });

    // a reading piece is done after one clean run with metronome: it leaves the plan as "current piece"
    for (const id of ['u1-haltung', 'u1-schwarze-tasten', 'u1-tastatur', 'u1-puls', 'u2-violinschluessel', 'u2-schritte']) await call('PUT', `/api/lessons/${id}`, u.headers, { completed: true });
    const day = addDays(today(), 1);
    await call('POST', '/api/attempts', u.headers, { ...learnPayload('u2-lese-1'), day: today() });
    const before = await store.getOrCreatePlan(env.sql, u.sub, day, undefined, 'de');
    expect(before.items.find((i) => i.kind === 'piece')).toMatchObject({ ref: { type: 'score', id: 'u2-lese-1' } });
    expect(before.items.find((i) => i.kind === 'piece')!.instruction).toMatch(/dieses Lesestück abgelegt/);
    const run = await call('POST', '/api/attempts', u.headers, { ...playPayload('u2-lese-1', { tempoPct: 60 }), day: today() });
    expect(run.body.progress).toMatchObject({ stars: 1, bestCleanTempo: 60 });
    const after = await store.getOrCreatePlan(env.sql, u.sub, addDays(today(), 2));
    expect(after.items.some((i) => i.ref.type === 'score' && i.ref.id === 'u2-lese-1' && i.kind === 'piece')).toBe(false);
  });

  it('reports dynamics and awards the milestone for a real contrast', async () => {
    const u = newUser();
    const r = await call('POST', '/api/attempts', u.headers, playPayload('u2-echo', { tempoPct: 60, velocity: (n) => (Math.floor(n.start / 8) % 2 === 0 ? 96 : 48) }));
    expect(r.body.dynamics).toMatchObject({ loud: 96, quiet: 48, contrast: true });
    expect(r.body.newMilestones.map((m: { id: string }) => m.id)).toContain('dynamik');
  });

  it('dynamics on an instrument without touch response are "not measurable", the run still counts', async () => {
    const u = newUser();
    // every note with velocity 100: a keyboard without velocity-sensitive keys
    const r = await call('POST', '/api/attempts', u.headers, playPayload('u2-echo', { tempoPct: 60, velocity: () => 100 }));
    expect(r.status).toBe(200);
    expect(r.body.dynamics).toMatchObject({ measurable: false, contrast: null, loud: 100, quiet: 100 });
    expect(r.body.clean).toBe(true);
    expect(r.body.result.velocityStd).toBeNull();
    expect(r.body.newMilestones.map((m: { id: string }) => m.id)).not.toContain('dynamik');
  });

  it('stores the instrument profile and honours the manual touch switch', async () => {
    const u = newUser();
    const state = await call('GET', '/api/state', u.headers);
    expect(state.body.settings).toMatchObject({ instrumentLow: 21, instrumentHigh: 108, velocityMode: 'auto', velocityDetected: null });
    const saved = await call('PUT', '/api/settings', u.headers, { instrumentLow: 36, instrumentHigh: 96, velocityMode: 'off', velocityDetected: 'fixed' });
    expect(saved.status).toBe(200);
    expect(saved.body.settings).toMatchObject({ instrumentLow: 36, instrumentHigh: 96, velocityMode: 'off', velocityDetected: 'fixed' });
    expect((await call('PUT', '/api/settings', u.headers, { instrumentLow: 200 })).status).toBe(400);
    expect((await call('PUT', '/api/settings', u.headers, { velocityMode: 'vielleicht' })).status).toBe(400);
    // "off": even a real contrast is not judged (the instrument sends arbitrary values)
    const contrast = (n: { start: number }) => (Math.floor(n.start / 8) % 2 === 0 ? 96 : 48);
    const off = await call('POST', '/api/attempts', u.headers, playPayload('u2-echo', { tempoPct: 60, velocity: contrast }));
    expect(off.body.dynamics).toMatchObject({ measurable: false, contrast: null });
    expect(off.body.newMilestones.map((m: { id: string }) => m.id)).not.toContain('dynamik');
    // back to automatic: the played data decide, a stale "fixed" detection does not block the evaluation
    await call('PUT', '/api/settings', u.headers, { velocityMode: 'auto' });
    const auto = await call('POST', '/api/attempts', u.headers, playPayload('u2-echo', { tempoPct: 60, velocity: contrast }));
    expect(auto.body.dynamics).toMatchObject({ measurable: true, contrast: true });
    expect(auto.body.newMilestones.map((m: { id: string }) => m.id)).toContain('dynamik');
  });

  it('remembers that the first-run welcome is done (default: not yet) and rejects non-booleans', async () => {
    const u = newUser();
    const state = await call('GET', '/api/state', u.headers);
    expect(state.body.settings.welcomeDone).toBe(false);
    expect(state.body.firstVisit).toBe(true);
    const saved = await call('PUT', '/api/settings', u.headers, { welcomeDone: true, name: 'Kim' });
    expect(saved.status).toBe(200);
    expect(saved.body.settings).toMatchObject({ welcomeDone: true, name: 'Kim' });
    expect((await call('GET', '/api/state', u.headers)).body.user.name).toBe('Kim');
    expect((await call('PUT', '/api/settings', u.headers, { welcomeDone: 'yes' })).status).toBe(400);
  });

  it('shows the hands by default, stores switching them off and rejects non-booleans', async () => {
    const u = newUser();
    expect((await call('GET', '/api/state', u.headers)).body.settings.showHands).toBe(true);
    const saved = await call('PUT', '/api/settings', u.headers, { showHands: false });
    expect(saved.status).toBe(200);
    expect(saved.body.settings.showHands).toBe(false);
    // other settings are kept
    expect(saved.body.settings.naming).toBe('de');
    expect((await call('GET', '/api/state', u.headers)).body.settings.showHands).toBe(false);
    expect((await call('PUT', '/api/settings', u.headers, { showHands: 'no' })).status).toBe(400);
  });

  it('stores "3D hands" (default on) without touching the other settings', async () => {
    const u = newUser();
    const before = (await call('GET', '/api/state', u.headers)).body.settings;
    expect(before.hands3d).toBe(true);
    const saved = await call('PUT', '/api/settings', u.headers, { hands3d: false });
    expect(saved.status).toBe(200);
    expect(saved.body.settings).toEqual({ ...before, hands3d: false });
    expect((await call('GET', '/api/state', u.headers)).body.settings.hands3d).toBe(false);
    expect((await call('PUT', '/api/settings', u.headers, { hands3d: 'yes' })).status).toBe(400);
  });

  it('stores the skin tone of the hands (default medium) and rejects unknown tones', async () => {
    const u = newUser();
    expect((await call('GET', '/api/state', u.headers)).body.settings.handTone).toBe('tone3');
    for (const tone of ['tone1', 'tone6', 'neutral']) {
      const saved = await call('PUT', '/api/settings', u.headers, { handTone: tone });
      expect(saved.status).toBe(200);
      expect(saved.body.settings.handTone).toBe(tone);
    }
    expect((await call('PUT', '/api/settings', u.headers, { handTone: 'tone7' })).status).toBe(400);
    expect((await call('PUT', '/api/settings', u.headers, { handTone: 3 })).status).toBe(400);
    expect((await call('GET', '/api/state', u.headers)).body.settings.handTone).toBe('neutral');
  });

  it('stores the mascot animation setting (default full) and rejects unknown values', async () => {
    const u = newUser();
    const state = await call('GET', '/api/state', u.headers);
    expect(state.body.settings.mascotMotion).toBe('full');
    for (const v of ['reduced', 'off', 'full'] as const) {
      const saved = await call('PUT', '/api/settings', u.headers, { mascotMotion: v });
      expect(saved.status).toBe(200);
      expect(saved.body.settings.mascotMotion).toBe(v);
    }
    expect((await call('PUT', '/api/settings', u.headers, { mascotMotion: 'wild' })).status).toBe(400);
    // the streak tells when the learner last practised (the mascot gets sleepy after a long break)
    expect(state.body.streak.lastPracticeBefore).toBeNull();
  });

  it('serves statistics', async () => {
    const u = newUser();
    await call('POST', '/api/attempts', u.headers, playPayload('u2-treppauf', { tempoPct: 80 }));
    await call('POST', '/api/drills', u.headers, { clientId: randomUUID(), kind: 'noten', durationMs: 200_000, total: 3, correct: 3, reviews: [60, 62, 64].map((p) => ({ cardId: `r:t:${p}`, correct: true, rtMs: 1500 })) });
    const s = (await call('GET', '/api/stats', u.headers)).body;
    expect(s.days).toHaveLength(84);
    expect(s.days.at(-1)).toMatchObject({ day: today(), seconds: 260 });
    expect(s.weeks).toHaveLength(12);
    expect(s.totals).toMatchObject({ attempts: 1, cleanRuns: 1, stars: 1, pieces1: 1 });
    expect(s.reading.sessions.at(-1)).toMatchObject({ total: 3, accuracy: 1, avgRtMs: 1500 });
    // one unit for the reading tempo (seconds), and practice time is information, not a score
    expect(s.compare.find((c: { unit: string }) => c.unit === 's')).toMatchObject({ now: 1.5, better: 'lower' });
    expect(s.compare.find((c: { unit: string }) => c.unit === 'min')).toMatchObject({ better: 'neutral' });
    expect(s.accuracyByWeek.at(-1)).toMatchObject({ attempts: 1, cleanRuns: 1 });
    const state = (await call('GET', '/api/state', u.headers)).body;
    expect(state.streak).toMatchObject({ practisedToday: true, thisWeek: 1, totalDays: 1 });
  });

  it('keeps users strictly separate', async () => {
    const a = newUser('a');
    const b = newUser('b');
    const made = await call('POST', '/api/attempts', a.headers, playPayload('u2-treppauf', { tempoPct: 100 }));
    await call('POST', '/api/scores', a.headers, { title: 'Privat', source: "R: c'1" });
    const sb = (await call('GET', '/api/state', b.headers)).body;
    expect(sb.pieces).toEqual({});
    expect(sb.customScores).toEqual([]);
    expect((await call('GET', `/api/attempts/${made.body.attemptId}`, b.headers)).status).toBe(404);
    expect((await call('GET', '/api/attempts', b.headers)).body.attempts).toEqual([]);
    expect((await call('DELETE', '/api/scores/eigen-privat', b.headers)).status).toBe(404);
    expect((await call('POST', '/api/attempts', b.headers, { ...playPayload('u2-treppauf'), scoreId: 'eigen-privat' })).status).toBe(404);
  });

  it('answers unknown API routes and malformed JSON with JSON errors', async () => {
    const u = newUser();
    const nf = await call('GET', '/api/nope', u.headers);
    expect(nf.status).toBe(404);
    expect(nf.body.error).toBe('not_found');
    const res = await env.app.inject({ method: 'POST', url: '/api/attempts', headers: { ...u.headers, 'content-type': 'application/json' }, payload: '{broken' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('bad_request');
  });

  it('reports the teacher as disabled without credentials', async () => {
    const u = newUser();
    expect((await call('GET', '/api/teacher/status', u.headers)).body).toMatchObject({ mode: 'aus', enabled: false });
    const run = await call('POST', '/api/teacher/run', u.headers, { kind: 'chat', message: 'Hallo' });
    expect(run.status).toBe(503);
    expect(run.body.error).toBe('teacher_disabled');
    expect(run.body.message).toMatch(/^Der Lehrer ist nicht eingerichtet/);
  });

  describe('language of the answers', () => {
    const lessons = ['u1-haltung', 'u1-schwarze-tasten', 'u1-tastatur', 'u1-puls', 'u2-violinschluessel', 'u2-schritte', 'u2-erstes-lied', 'u2-terzen'];

    it('without a setting the answer follows Accept-Language, without the header it is English; error codes stay the same', async () => {
      for (const [lang, notFound, unknown, welcome] of [['de', 'Versuch nicht gefunden.', 'Unbekannter Endpunkt.', /^Willkommen!/], ['en', 'Attempt not found.', 'Unknown endpoint.', /^Welcome!/], [null, 'Attempt not found.', 'Unknown endpoint.', /^Welcome!/]] as const) {
        const u = newUser('lang', lang);
        expect((await call('GET', '/api/state', u.headers)).body.settings.language).toBeNull();
        expect((await call('GET', '/api/attempts/999999999', u.headers)).body).toEqual({ error: 'not_found', message: notFound });
        expect((await call('GET', '/api/nope', u.headers)).body).toEqual({ error: 'not_found', message: unknown });
        const invalid = await call('PUT', '/api/settings', u.headers, { dailyMinutes: 'viel' });
        expect(invalid.status).toBe(400);
        expect(invalid.body).toMatchObject({ error: 'validation', message: lang === 'de' ? 'Ungültige Eingabe.' : 'Invalid input.' });
        expect((await call('GET', '/api/plan', u.headers)).body.message).toMatch(welcome);
      }
      // q-values count, and a language the app does not speak falls through to the next one
      const q = newUser('lang', null);
      expect((await call('GET', '/api/nope', { ...q.headers, 'accept-language': 'fr-FR,de;q=0.7,en;q=0.3' })).body.message).toBe('Unbekannter Endpunkt.');
      expect((await call('GET', '/api/nope', { ...q.headers, 'accept-language': 'fr-FR,es;q=0.7' })).body.message).toBe('Unknown endpoint.');
      // before authentication there is only the header
      expect((await call('GET', '/api/state', { 'accept-language': 'de' })).body).toMatchObject({ error: 'unauthorized' });
    });

    it('the language of the settings wins over the browser: milestones, mascot, statistics, plan and errors', async () => {
      const u = newUser('lang', 'de');
      const de = (await call('POST', '/api/attempts', u.headers, learnPayload('u2-treppauf'))).body;
      expect(de.newMilestones.find((m: { id: string }) => m.id === 'erster-ton')).toMatchObject({ title: 'Erster Ton' });
      expect((await call('GET', '/api/state', u.headers)).body.mascot.name).toBe('Neugieriges Tastentier');
      const saved = await call('PUT', '/api/settings', u.headers, { language: 'en' });
      expect(saved.status).toBe(200);
      expect(saved.body.settings.language).toBe('en');
      const state = (await call('GET', '/api/state', u.headers)).body;
      // stored by id, rendered when read: the milestone reached in German reads English now
      expect(state.milestones.find((m: { id: string }) => m.id === 'erster-ton')).toMatchObject({ title: 'First note', description: 'Played the first exercise.' });
      expect(state.mascot.name).toBe('Curious Tastentier');
      const stats = (await call('GET', '/api/stats', u.headers)).body;
      expect(stats.compare.map((c: { key: string }) => c.key)).toEqual(['readingSpeed', 'timing', 'cleanRuns', 'practiceTime']);
      expect(stats.compare.map((c: { label: string }) => c.label)).toEqual(['Reading speed (response time)', 'Timing in play mode', 'Clean runs per week', 'Practice time per week']);
      expect((await call('GET', '/api/attempts/999999999', u.headers)).body.message).toBe('Attempt not found.');
      expect((await call('POST', '/api/scores', u.headers, { title: 'Mine', source: "R: c'1" })).body.score.license).toBe('Own piece');
      // back to German
      await call('PUT', '/api/settings', u.headers, { language: 'de' });
      expect((await call('GET', '/api/stats', u.headers)).body.compare[0]).toMatchObject({ key: 'readingSpeed', label: expect.stringMatching(/Lesetempo|Lese/) });
      expect((await call('GET', '/api/attempts/999999999', { ...u.headers, 'accept-language': 'en' })).body.message).toBe('Versuch nicht gefunden.');
    });

    it('the plan texts stay in step with the progress in English as well', async () => {
      const u = newUser('lang', 'en');
      for (const id of lessons) await call('PUT', `/api/lessons/${id}`, u.headers, { completed: true });
      await call('POST', '/api/attempts', u.headers, { ...playPayload('u2-lamm', { tempoPct: 60 }), day: addDays(today(), -1) });
      const piece = (await call('GET', '/api/plan', u.headers)).body.items.find((i: { kind: string }) => i.kind === 'piece');
      expect(piece).toMatchObject({ ref: { type: 'score', id: 'u2-lamm' }, tempoPct: 60 });
      expect(piece.instruction).toMatch(/at 60%: 2 more clean runs/);
      await call('POST', '/api/attempts', u.headers, playPayload('u2-lamm', { tempoPct: 60 }));
      const now = (await call('GET', '/api/plan', u.headers)).body.items.find((i: { kind: string }) => i.kind === 'piece');
      expect(now.instruction).toMatch(/1 more clean run in a row/);
    });
  });
});
