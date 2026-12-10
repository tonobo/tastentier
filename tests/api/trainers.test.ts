// Package D: trainers coupled to the curriculum, per-item trainer data and the query helpers on top of it.

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasDb, newUser, playPayload, setupApp, today, type TestEnv } from '../helpers';
import { migrationsDir } from '../../src/server/db';
import * as store from '../../src/server/store';
import { addDays } from '../../src/shared/dates';
import { generateRhythm, rhythmSignature, RHYTHM_LEVELS } from '../../src/shared/rhythm';
import { generateSightread, type SightreadParams } from '../../src/shared/sightread';
import { READING_STAGES, newCard, readingCardId, reviewCard, type CardState } from '../../src/shared/srs';

describe.skipIf(!hasDb)('trainers: gating, SRS over days, item data', () => {
  let env: TestEnv;
  beforeAll(async () => {
    env = await setupApp();
  });
  afterAll(async () => {
    await env?.close();
  });

  const call = async (method: 'GET' | 'POST' | 'PUT', url: string, headers: Record<string, string>, payload?: unknown) => {
    const res = await env.app.inject({ method, url, headers, payload: payload as never });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };
  const drill = (u: { headers: Record<string, string> }, body: Record<string, unknown>) =>
    call('POST', '/api/drills', u.headers, { clientId: randomUUID(), durationMs: 30_000, total: 0, correct: 0, ...body });
  const complete = (u: { headers: Record<string, string> }, lesson: string) => call('PUT', `/api/lessons/${lesson}`, u.headers, { completed: true });
  const t = (p: number) => readingCardId('treble', p);
  const DAY = 86_400_000;

  /** Put cards into the database as if they had been reviewed `daysAgo` days ago and were due now. */
  async function seedCards(userId: string, ids: string[], daysAgo: number) {
    const then = new Date(Date.now() - daysAgo * DAY);
    for (const id of ids) {
      let c: CardState = reviewCard(newCard(id, then), { correct: true, rtMs: 900 }, then);
      c = reviewCard(c, { correct: true, rtMs: 900 }, new Date(then.getTime() + 11 * 60_000));
      await env.sql`INSERT INTO srs_cards (user_id, card_id, data, due) VALUES (${userId}, ${id}, ${env.sql.json(c as never)}, ${c.due})`;
    }
  }

  it('keeps the reading trainer locked until its lesson is done and reports the stage consistently', async () => {
    const u = newUser();
    let state = (await call('GET', '/api/state', u.headers)).body;
    expect(state.reading).toEqual({ due: 0, stage: 0, seen: 0, reached: 0, locked: true });
    await complete(u, 'u2-violinschluessel');
    state = (await call('GET', '/api/state', u.headers)).body;
    expect(state.reading).toEqual({ due: 5, stage: 0, seen: 0, reached: 0, locked: false });
  });

  it('opens the next reading stage only after a night and only together with its lesson; a stage never closes again', async () => {
    const u = newUser();
    await call('GET', '/api/state', u.headers);
    await complete(u, 'u2-violinschluessel');
    const ids = READING_STAGES[0].cards.map(([clef, p]) => readingCardId(clef, p));
    await seedCards(u.sub, ids, 1);
    // the day after: every card is due and answered correctly → retained → learned
    const r = await drill(u, { kind: 'noten', reviews: ids.map((cardId, i) => ({ cardId, correct: true, rtMs: 1000, at: Date.now() - 60_000 + i * 3000 })) });
    expect(r.body.unlockedStage).toBe(1);
    const cards = (await call('GET', '/api/srs', u.headers)).body.cards as CardState[];
    expect(cards.every((c) => c.retained === 1 && c.reps === 3 && c.intervalDays > 1 && c.intervalDays < 4)).toBe(true);
    // practice reached stage 2, but the bass clef lesson is missing: the trainer stays on stage 1
    let state = (await call('GET', '/api/state', u.headers)).body;
    expect(state.stats.readingStage).toBe(1);
    expect(state.reading).toMatchObject({ stage: 0, reached: 1, locked: false, due: 0 });
    await complete(u, 'u3-bassschluessel');
    state = (await call('GET', '/api/state', u.headers)).body;
    expect(state.reading).toMatchObject({ stage: 1, reached: 1, due: 5 });

    // lapses on most cards: the cards alone would not justify stage 2 any more, the stored stage stays
    await env.sql`UPDATE srs_cards SET due = now() - interval '1 minute' WHERE user_id = ${u.sub}`;
    const lapse = await drill(u, { kind: 'noten', reviews: ids.slice(0, 3).map((cardId) => ({ cardId, correct: false, rtMs: 2000, answered: 72 })) });
    expect(lapse.body.unlockedStage).toBe(1);
    state = (await call('GET', '/api/state', u.headers)).body;
    expect(state.reading).toMatchObject({ stage: 1, reached: 1 });
  });

  it('stores every reading answer with clef, stage, error class, response time and due flag', async () => {
    const u = newUser();
    await call('GET', '/api/state', u.headers);
    await seedCards(u.sub, [t(60)], 1);
    const at = Date.now() - 30_000;
    const reviews = [
      { cardId: t(60), correct: true, rtMs: 1100, at },                       // due (seeded yesterday)
      { cardId: t(64), correct: false, rtMs: 2500, answered: 67, at: at + 3000 }, // new card, wrong: other
      { cardId: t(64), correct: false, rtMs: 2500, answered: 65, at: at + 6000 }, // neighbour, not due
      { cardId: t(62), correct: false, rtMs: 1800, answered: 74, at: at + 9000 }, // octave
      { cardId: readingCardId('bass', 48), correct: false, rtMs: 3000, answered: 69, at: at + 12_000 }, // read as treble
      { cardId: t(60), correct: true, rtMs: 900, at: at + 15_000 },            // repeat inside the round: not due
      { cardId: t(64), correct: false, rtMs: 2000, answered: 67, at: at + 18_000 },
    ];
    expect((await drill(u, { kind: 'noten', reviews })).status).toBe(200);
    const items = (await store.listTrainerItems(env.sql, u.sub, { kind: 'noten' })).reverse();
    expect(items.map((i) => [i.itemId, i.correct, i.wasDue, i.errorClass, i.answered])).toEqual([
      [t(60), true, true, null, null],
      [t(64), false, true, 'other', 67],
      [t(64), false, false, 'neighbor', 65],
      [t(62), false, true, 'octave', 74],
      ['r:b:48', false, true, 'clef', 69],
      [t(60), true, false, null, null],
      [t(64), false, false, 'other', 67],
    ]);
    expect(items[0]).toMatchObject({ kind: 'noten', seq: 0, clef: 'treble', stage: 0, expected: 60, rtMs: 1100, day: today() });
    expect(items[4]).toMatchObject({ clef: 'bass', stage: 1, expected: 48 });
    expect(items[0].detail).toMatchObject({ quality: 5, fastMs: 1500, reps: 2, intervalDays: 1 });
    expect(Math.abs(Date.parse(items[0].at) - at)).toBeLessThan(5);
    expect(Date.parse(items[6].at) - Date.parse(items[0].at)).toBe(18_000);

    const weak = await store.getWeakNotes(env.sql, u.sub, { minSeen: 1 });
    expect(weak[0]).toMatchObject({ cardId: t(64), clef: 'treble', pitch: 64, seen: 3, correct: 0, accuracy: 0, medianRtMs: null });
    expect(weak[0].confusions).toEqual([{ answered: 67, count: 2, errorClass: 'other' }, { answered: 65, count: 1, errorClass: 'neighbor' }]);
    expect(weak[weak.length - 1]).toMatchObject({ cardId: t(60), accuracy: 1, medianRtMs: 1000, confusions: [] });
    expect((await store.getWeakNotes(env.sql, u.sub)).map((w) => w.cardId)).toEqual([t(64), t(60)]); // default: seen at least twice
    expect(await store.getWeakNotes(env.sql, u.sub, { sinceDay: addDays(today(), 1) })).toEqual([]);

    expect(await store.getReadingErrorClasses(env.sql, u.sub)).toEqual([
      { clef: 'treble', errorClass: 'other', count: 2 }, { clef: 'bass', errorClass: 'clef', count: 1 },
      { clef: 'treble', errorClass: 'neighbor', count: 1 }, { clef: 'treble', errorClass: 'octave', count: 1 },
    ]);
    expect(await store.getResponseTimeTrend(env.sql, u.sub)).toEqual([
      { day: today(), clef: 'bass', answers: 1, accuracy: 0, medianRtMs: null, dueShare: 1 },
      { day: today(), clef: 'treble', answers: 6, accuracy: 0.333, medianRtMs: 1000, dueShare: 0.5 },
    ]);
    // a duplicate upload stores nothing twice
    const clientId = randomUUID();
    await call('POST', '/api/drills', u.headers, { clientId, kind: 'noten', durationMs: 1, total: 1, correct: 1, reviews: [reviews[0]] });
    await call('POST', '/api/drills', u.headers, { clientId, kind: 'noten', durationMs: 1, total: 1, correct: 1, reviews: [reviews[0]] });
    expect(await store.listTrainerItems(env.sql, u.sub, { kind: 'noten' })).toHaveLength(8);
  });

  it('stores answers of the ♯/♭ set as spelled cards without touching stage, due count or the staged deck', async () => {
    const u = newUser();
    await call('GET', '/api/state', u.headers);
    await complete(u, 'u2-violinschluessel');
    const before = (await call('GET', '/api/state', u.headers)).body.reading;
    const r = await drill(u, {
      kind: 'noten', detail: { set: 'vorzeichen' },
      reviews: [
        { cardId: 'r:t:66#', correct: true, rtMs: 1500, at: Date.now() - 9000 },
        { cardId: 'r:t:66b', correct: false, rtMs: 2500, answered: 67, at: Date.now() - 6000 },
        { cardId: 'r:t:63b', correct: true, rtMs: 1800, at: Date.now() - 3000 },
      ],
    });
    expect(r.status).toBe(200);
    const { cards } = (await call('GET', '/api/srs', u.headers)).body as { cards: { id: string; seen: number; confusions: Record<string, number> }[] };
    expect(cards.map((c) => c.id).sort()).toEqual(['r:t:63b', 'r:t:66#', 'r:t:66b']);
    expect(cards.find((c) => c.id === 'r:t:66b')!.confusions).toEqual({ 67: 1 });
    const after = (await call('GET', '/api/state', u.headers)).body.reading;
    // `seen` counts every reading card ever shown; stage, due count and gating stay as they were
    expect(after).toEqual({ ...before, seen: 3 });
    const rows = await env.sql`SELECT item_id, expected, answered, error_class, stage FROM trainer_items WHERE user_id = ${u.sub} ORDER BY at`;
    expect(rows.map((x) => [x.item_id, x.expected, x.stage])).toEqual([['r:t:66#', 66, null], ['r:t:66b', 66, null], ['r:t:63b', 63, null]]);
    // ges¹ answered with g¹: the flat was overlooked
    expect(rows[1]).toMatchObject({ answered: 67, error_class: 'accidental' });
  });

  it('scores rhythm runs on the server and keeps the deviation of every onset', async () => {
    const u = newUser();
    const lv = RHYTHM_LEVELS.findIndex((l) => l.id === 'achtel');
    const score = generateRhythm(lv, 11);
    const eighths = score.notes.map((n, i) => (n.dur === 0.5 ? i : -1)).filter((i) => i >= 0);
    expect(eighths.length).toBeGreaterThan(1);
    // eighth notes rushed by 90 ms, one note left out
    const skipIdx = score.notes.findIndex((n) => n.dur === 1);
    const events = playPayload(score, { offsetMs: (n) => (n.dur === 0.5 ? -90 : 10), skip: (n) => n.idx === skipIdx }).events;
    const r = await drill(u, { kind: 'rhythmus', run: { level: lv, seed: 11, firstTry: true, events } });
    expect(r.body.result).toMatchObject({ clean: false, totalNotes: score.notes.length });
    await drill(u, { kind: 'rhythmus', run: { level: lv, seed: 11, firstTry: false, events: playPayload(score).events } });
    await drill(u, { kind: 'rhythmus', run: { level: 0, seed: 3, firstTry: true, events: playPayload(generateRhythm(0, 3)).events } });

    const [item] = await store.listTrainerItems(env.sql, u.sub, { kind: 'rhythmus', itemId: rhythmSignature(score), limit: 1 });
    expect(item).toMatchObject({ itemId: rhythmSignature(score), group: `stufe:${lv}`, stage: lv, correct: true, firstTry: false });
    expect(item.detail).toMatchObject({ seed: 11, tempo: score.tempo, timeSig: [4, 4], totalNotes: score.notes.length, wrongNotes: 0 });
    const onsets = await env.sql`SELECT o.* FROM trainer_onsets o JOIN trainer_items i ON i.id = o.item_id WHERE i.user_id = ${u.sub} AND i.item_id = ${rhythmSignature(score)} AND NOT i.correct ORDER BY o.idx`;
    expect(onsets).toHaveLength(score.notes.length);
    expect(onsets[skipIdx]).toMatchObject({ judgment: 'verpasst', delta_ms: null, dur: 1 });
    for (const i of eighths) expect(Math.abs(onsets[i].delta_ms + 90)).toBeLessThan(1);
    expect(onsets.every((o) => o.beat === score.notes[o.idx].start && o.kind === 'rhythmus')).toBe(true);

    const w = await store.getRhythmWeakness(env.sql, u.sub);
    expect(w.levels).toEqual([
      { level: 0, runs: 1, clean: 1, firstTryClean: 1, meanDeltaMs: 0, meanAbsDeltaMs: 0 },
      expect.objectContaining({ level: lv, runs: 2, clean: 1, firstTryClean: 0 }),
    ]);
    const eighth = w.noteValues.find((v) => v.dur === 0.5)!;
    // one rushed and one exact run
    expect(eighth).toMatchObject({ onsets: eighths.length * 2, missed: 0, meanDeltaMs: -45, meanAbsDeltaMs: 45 });
    expect(w.noteValues.find((v) => v.dur === 1)!.missed).toBe(1);
    expect(w.meanDeltaMs).toBeLessThan(0);
    expect(w.patterns[0]).toMatchObject({ patternId: rhythmSignature(score), level: lv, runs: 2, clean: 1, lastDay: today() });
    expect(w.patterns[1]).toMatchObject({ level: 0, runs: 1, clean: 1 });
  });

  it('rebuilds and scores sight-reading lines from their parameters', async () => {
    const u = newUser();
    const params: SightreadParams = { seed: 77, hands: 'both', range: { R: [60, 67], L: [48, 55] }, difficulty: 0, maxLeap: 2 };
    const score = generateSightread(params);
    const wrongIdx = 2;
    const events = playPayload(score, { replacePitch: (n) => (n.idx === wrongIdx ? n.pitch + 1 : undefined) }).events;
    const r = await drill(u, { kind: 'blattspiel', run: { params, events } });
    expect(r.status).toBe(200);
    expect(r.body.result).toMatchObject({ clean: false, totalNotes: score.notes.length, wrongNotes: 1 });
    await drill(u, { kind: 'blattspiel', run: { params: { ...params, seed: 78, hands: 'R' }, events: playPayload(generateSightread({ ...params, seed: 78, hands: 'R' })).events } });
    // invalid parameters are rejected by the schema
    expect((await drill(u, { kind: 'blattspiel', run: { params: { ...params, range: { R: [60, 200], L: [48, 55] } }, events: [] } })).status).toBe(400);

    const s = await store.getSightreadStats(env.sql, u.sub);
    expect(s.lines).toEqual([
      { day: today(), seed: 78, hands: 'R', difficulty: 0, clean: true, accuracy: 1, timing: 1, wrongNotes: 0 },
      expect.objectContaining({ seed: 77, hands: 'both', clean: false, wrongNotes: 1 }),
    ]);
    const missed = s.notes.filter((n) => n.missed > 0);
    expect(missed).toEqual([expect.objectContaining({ pitch: score.notes[wrongIdx].pitch, hand: score.notes[wrongIdx].hand, missed: 1 })]);
    expect(s.notes[0]).toEqual(missed[0]); // weakest first
    const [item] = await store.listTrainerItems(env.sql, u.sub, { kind: 'blattspiel', itemId: 'blatt:77' });
    expect(item.detail).toMatchObject({ params, notes: score.notes.map((n) => [n.pitch, n.start, n.dur, n.hand]) });
    expect((item.detail as { extras: { pitch: number }[] }).extras[0].pitch).toBe(score.notes[wrongIdx].pitch + 1);
    const sessions = await env.sql`SELECT total, correct, detail FROM drill_sessions WHERE user_id = ${u.sub} AND kind = 'blattspiel' ORDER BY id`;
    expect(sessions[0]).toMatchObject({ total: score.notes.length, correct: score.notes.length - 1 });
  });

  it('stores interval and ear-training results per item and aggregates them per group', async () => {
    const u = newUser();
    const iv = (group: string, correct: boolean, rtMs: number) => ({ itemId: `${group}:t:m`, group, correct, rtMs, clef: 'treble', detail: { pitches: [60, 64], wrongNames: correct ? [] : [2] } });
    const r = await drill(u, { kind: 'intervalle', total: 99, correct: 99, items: [iv('int:3', true, 1500), iv('int:3', true, 2500), iv('int:4', false, 4000), iv('int:4', true, 3000), iv('akk:G7', false, 5000)] });
    expect(r.status).toBe(200);
    expect(await store.getItemGroupStats(env.sql, u.sub, 'intervalle')).toEqual([
      { group: 'akk:G7', seen: 1, correct: 0, accuracy: 0, medianRtMs: null },
      { group: 'int:4', seen: 2, correct: 1, accuracy: 0.5, medianRtMs: 3000 },
      { group: 'int:3', seen: 2, correct: 2, accuracy: 1, medianRtMs: 2000 },
    ]);
    // totals come from the items, not from the numbers the client claims
    const [s] = await env.sql`SELECT total, correct, avg_rt_ms FROM drill_sessions WHERE user_id = ${u.sub} AND kind = 'intervalle'`;
    expect(s).toMatchObject({ total: 5, correct: 3, avg_rt_ms: 2333 });

    await drill(u, {
      kind: 'gehoer',
      items: [
        { itemId: 'mel:60-62-64', group: 'melodie:3', correct: true, rtMs: 800, detail: { notes: [60, 62, 64], played: [60, 62, 64], wrongKeys: [], replays: 0 } },
        { itemId: 'mel:60-62-60-64', group: 'melodie:4', correct: false, rtMs: 1200, detail: { notes: [60, 62, 60, 64], played: [60, 62, 62, 60, 64], wrongKeys: [62], replays: 2 } },
        { itemId: 'dm:moll:57', group: 'dur-moll', correct: true, rtMs: 2000, detail: { quality: 'moll', answer: 'moll' } },
      ],
    });
    expect((await store.getItemGroupStats(env.sql, u.sub, 'gehoer')).map((g) => [g.group, g.seen, g.correct])).toEqual([['melodie:4', 1, 0], ['dur-moll', 1, 1], ['melodie:3', 1, 1]]);
    const ear = await store.listTrainerItems(env.sql, u.sub, { kind: 'gehoer', itemId: 'mel:60-62-60-64' });
    expect(ear[0].detail).toMatchObject({ notes: [60, 62, 60, 64], wrongKeys: [62], replays: 2 });
    // both trainers tick their plan item kind and count as practice
    const state = (await call('GET', '/api/state', u.headers)).body;
    expect(state.streak.totalMinutes).toBe(1);

    const insights = (await call('GET', '/api/trainer/insights?days=7', u.headers)).body;
    expect(Object.keys(insights).sort()).toEqual(['ear', 'intervals', 'readingErrors', 'readingTrend', 'rhythm', 'sightread', 'weakNotes']);
    expect(insights.intervals).toHaveLength(3);
    expect(insights.ear).toHaveLength(3);
    expect(insights.rhythm).toEqual({ meanDeltaMs: null, levels: [], noteValues: [], patterns: [] });
    // strictly per user
    const other = newUser();
    await call('GET', '/api/state', other.headers);
    expect((await call('GET', '/api/trainer/insights', other.headers)).body).toMatchObject({ weakNotes: [], intervals: [], ear: [], sightread: { lines: [], notes: [] } });
  });

  it('rejects unknown drill kinds and oversized payloads', async () => {
    const u = newUser();
    expect((await drill(u, { kind: 'jonglieren' })).status).toBe(400);
    expect((await drill(u, { kind: 'gehoer', items: Array.from({ length: 201 }, () => ({ itemId: 'x', correct: true })) })).status).toBe(400);
    expect((await drill(u, { kind: 'rhythmus', run: { level: 0, seed: 1, events: [[0, 9, 60, 60]] } })).status).toBe(400);
  });

  it('migration 003 caps intervals that the old scheduler inflated in one evening', async () => {
    const u = newUser();
    await call('GET', '/api/state', u.headers);
    const seen = new Date(Date.now() - 2 * 3_600_000);
    const old = (id: string, intervalDays: number, reps: number) => ({ id, ease: 2.6, intervalDays, due: new Date(seen.getTime() + intervalDays * DAY).toISOString(), reps, lapses: 0, seen: reps, correct: reps, avgRtMs: 1200, lastSeen: seen.toISOString(), confusions: { 62: 1 } });
    for (const c of [old(t(60), 120, 6), old(t(62), 33, 5), old(t(64), 0.02, 1), old(t(65), 1, 1)]) {
      await env.sql`INSERT INTO srs_cards (user_id, card_id, data, due) VALUES (${u.sub}, ${c.id}, ${env.sql.json(c as never)}, ${c.due})`;
    }
    await env.sql`UPDATE users SET stats = '{"rhythmLevel": 4, "rhythmCleanAtLevel": 2, "readingBestStreak": 31}'::jsonb, settings = '{"name": "Anna"}'::jsonb WHERE id = ${u.sub}`;
    const sqlText = readFileSync(path.join(migrationsDir(), '003_trainer_items.sql'), 'utf8');
    const updates = sqlText.split(/;\s*\n/).filter((st) => /^\s*(--[^\n]*\n\s*)*UPDATE /.test(st));
    expect(updates).toHaveLength(2);
    for (const st of updates) await env.sql.unsafe(st);

    const cards = new Map(((await call('GET', '/api/srs', u.headers)).body.cards as CardState[]).map((c) => [c.id, c]));
    expect(cards.get(t(60))).toMatchObject({ intervalDays: 1, reps: 2, retained: 0, seen: 6, correct: 6, ease: 2.6, confusions: { 62: 1 } });
    expect(cards.get(t(62))).toMatchObject({ intervalDays: 1, reps: 2 });
    expect(cards.get(t(64))).toMatchObject({ intervalDays: 0.02, reps: 1 });
    expect(cards.get(t(65))).toMatchObject({ intervalDays: 1, reps: 1 });
    // due at most one day after the last sighting, and the column agrees with the JSON
    expect(Date.parse(cards.get(t(60))!.due)).toBe(seen.getTime() + DAY);
    expect(Date.parse(cards.get(t(64))!.due)).toBeLessThan(Date.now());
    const rows = await env.sql`SELECT card_id, due, data FROM srs_cards WHERE user_id = ${u.sub}`;
    for (const r of rows) expect(new Date(r.due).getTime()).toBe(Date.parse((r.data as CardState).due));
    const state = (await call('GET', '/api/state', u.headers)).body;
    // the name and the other statistics survive
    expect(state.settings.name).toBe('Anna');
    expect(state.stats).toMatchObject({ rhythmLevel: 0, rhythmCleanAtLevel: 0, rhythmCleanPatterns: [], readingBestStreak: 31 });
  });
});
