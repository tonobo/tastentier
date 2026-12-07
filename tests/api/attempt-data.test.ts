// Per-note attempt data (attempt_notes), the typed queries over it, and the reset in migration 002.

import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, migrate, migrationsDir } from '../../src/server/db';
import * as store from '../../src/server/store';
import { getScore } from '../../src/shared/curriculum';
import { addDays } from '../../src/shared/dates';
import type { RawEvent } from '../../src/shared/midi';
import type { PlayResult } from '../../src/shared/engine/play';
import { buildEvents, measureStart } from '../../src/shared/score';
import { callTeacherTool } from '../../src/server/teacher/tools';
import { hasDb, learnPayload, playPayload, setupApp, today, type TestEnv } from '../helpers';

describe.skipIf(!hasDb)('attempt data for the adaptive layer', () => {
  let env: TestEnv;
  beforeAll(async () => {
    env = await setupApp();
  });
  afterAll(async () => {
    await env?.close();
  });

  const user = async () => {
    const id = `data-${randomUUID()}`;
    await store.ensureUser(env.sql, id, 'Daten');
    return id;
  };
  const record = (userId: string, payload: ReturnType<typeof playPayload> | ReturnType<typeof learnPayload>, over: Partial<store.AttemptInput> = {}) =>
    store.recordAttempt(env.sql, userId, { day: today(), ...payload, ...over } as store.AttemptInput);

  /** raw learn-mode log: every event after `gapMs`, with optional wrong keys before an event */
  const learnLog = (scoreId: string, opts: { gapMs?: (i: number) => number; wrongBefore?: Record<number, number[]> } = {}): RawEvent[] => {
    const raw: RawEvent[] = [];
    let t = 0;
    buildEvents(getScore(scoreId)!).forEach((ev, i) => {
      t += opts.gapMs?.(i) ?? 500;
      for (const w of opts.wrongBefore?.[i] ?? []) raw.push([t - 200, 1, w, 60], [t - 150, 0, w, 0]);
      for (const n of ev.notes) raw.push([t, 1, n.pitch, 70]);
      for (const n of ev.notes) raw.push([t + 80, 0, n.pitch, 0]);
    });
    return raw;
  };

  it('stores one row per expected note with timing, duration, velocity, error class – and attempt-level details', async () => {
    const u = await user();
    // u2-treppauf: 11 notes. Note 2 late by 60 ms, note 4 replaced by its upper neighbour, note 6 missing, one stray key, one ghost.
    const p = playPayload('u2-treppauf', {
      tempoPct: 100, offsetMs: (_n, i) => (i === 2 ? 60 : 0), velocity: (_n, i) => 60 + i,
      replacePitch: (n, i) => (i === 4 ? n.pitch + 2 : undefined), skip: (_n, i) => i === 6,
    });
    p.events.push([5200, 1, 30, 80], [5600, 0, 30, 0], [300, 1, 61, 12], [330, 0, 61, 0]);
    const out = await record(u, p, { aids: { noteNames: true, metronome: true }, latencyMs: 37 });
    expect(out.aids).toEqual({ noteNames: true, keyHighlight: false, metronome: true, hintsShown: 0, hintDelayMs: null });

    const rows = await store.getAttemptNotes(env.sql, u, out.attemptId);
    const expected = rows.filter((r) => r.kind === 'expected');
    expect(expected).toHaveLength(11);
    expect(expected[0]).toMatchObject({ seq: 0, noteIdx: 0, measure: 0, beat: 1, hand: 'R', judgment: 'perfekt', onsetDevMs: 0, velocity: 60, errorClass: null, playedPitches: [], hintShown: false });
    expect(expected[0].durationRatio).toBeCloseTo(0.9, 1);
    expect(expected[2]).toMatchObject({ judgment: 'gut', onsetDevMs: 60, velocity: 62 });
    expect(expected[4]).toMatchObject({ judgment: 'verpasst', errorClass: 'neighbour', playedPitches: [expected[4].pitch + 2], onsetDevMs: null, wrongPresses: 1 });
    expect(expected[6]).toMatchObject({ judgment: 'verpasst', errorClass: 'missed', playedPitches: [], velocity: null });
    expect(expected.map((r) => r.beat)).toEqual(expect.arrayContaining([1, 2, 3, 4]));
    const extras = rows.filter((r) => r.kind === 'extra');
    expect(extras.map((r) => r.errorClass).sort()).toEqual(['extra', 'ghost', 'neighbour']);
    expect(extras.find((r) => r.errorClass === 'neighbour')!.noteIdx).toBe(expected[4].noteIdx);
    expect(extras.find((r) => r.errorClass === 'ghost')).toMatchObject({ pitch: 61, velocity: 12, noteIdx: null });

    const [a] = await store.listAttempts(env.sql, u, { scoreId: 'u2-treppauf' });
    expect(a).toMatchObject({ scoringVersion: 2, mode: 'play', full: true, passage: null, tempoPct: 100, bpm: 80, targetBpm: 80, latencyMs: 37, finished: true });
    expect(a.aids).toMatchObject({ noteNames: true, metronome: true });
    expect(a.timing.R.biasMs).toBeCloseTo(60 / 9, 0);
    expect(a.timing.R.spreadMs).toBeGreaterThan(10);
    expect(a.timing.L).toEqual({ biasMs: null, spreadMs: null });
    // a loop at 70 % of a two-hand piece: passage key, target and actual tempo, chord spread
    const loop = await record(u, playPayload('u4-haenschen', { tempoPct: 70, fromMeasure: 2, toMeasure: 3, offsetMs: (n) => (n.hand === 'L' ? 35 : -10) }));
    const [l] = await store.listAttempts(env.sql, u, { scoreId: 'u4-haenschen' });
    expect(l).toMatchObject({ full: false, passage: 'both|2-3', tempoPct: 70, targetBpm: 92 });
    expect(l.bpm).toBeCloseTo(64.4, 1);
    expect(l.timing).toEqual({ R: { biasMs: -10, spreadMs: 0 }, L: { biasMs: 35, spreadMs: 0 } });
    expect(l.chordSpreadMs).toBe(45);
    expect((await store.getAttemptNotes(env.sql, u, loop.attemptId)).every((r) => r.measure === 2 || r.measure === 3)).toBe(true);
    // rows are private and disappear with the attempt
    expect(await store.getAttemptNotes(env.sql, await user(), out.attemptId)).toEqual([]);
    expect(await store.getAttemptNotes(env.sql, u, 'x')).toEqual([]);
  });

  it('scores with repeats: rows keep the played and the written measure, problem measures are the written ones', async () => {
    const u = await user();
    // written: | 1 :| with first and second ending → played 1 2 1 3 4
    const custom = await store.createCustomScore(env.sql, u, { title: 'Mit Wiederholung', source: "tempo: 60\nR: |: c'4 d' e' f' | [1 g'2 e'2 :| [2 g'2 c'2 | c'1 |", origin: 'user' });
    const score = custom.score;
    expect(score.repeats!.order).toEqual([0, 1, 0, 2, 3]);
    // run 1: a wrong key in the first pass of measure 1; run 2: a note missing in its repeat; run 3: clean
    const first = await record(u, playPayload(score, { replacePitch: (n) => (n.measure === 0 && n.start === 1 ? 63 : undefined) }));
    await record(u, playPayload(score, { skip: (n) => n.measure === 2 && n.start === measureStart(score, 2) + 2 }));
    const cleanRun = await record(u, playPayload(score));
    expect(cleanRun.clean).toBe(true);
    expect((first.result as PlayResult).measures.map((m) => [m.measure, m.written])).toEqual([[0, 0], [1, 1], [2, 0], [3, 2], [4, 3]]);

    const rows = await store.getAttemptNotes(env.sql, u, first.attemptId);
    expect(rows.filter((r) => r.kind === 'expected').map((r) => [r.measure, r.writtenMeasure])).toEqual([
      [0, 0], [0, 0], [0, 0], [0, 0], [1, 1], [1, 1], [2, 0], [2, 0], [2, 0], [2, 0], [3, 2], [3, 2], [4, 3],
    ]);
    expect(rows.find((r) => r.kind === 'extra')).toMatchObject({ measure: 0, writtenMeasure: 0, pitch: 63 });

    // both passes of measure 1 are one problem spot; the played measures say where a loop would go
    const problems = await store.problemMeasures(env.sql, u, score.id, { today: today(), days: 14 });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ measure: 0, playedMeasures: [0, 2], attempts: 3, notes: 24, errors: 2, extras: 0 });
    const all = await store.problemMeasures(env.sql, u, score.id, { today: today(), days: 14, includeClean: true });
    expect(all.map((m) => [m.measure, m.playedMeasures]).sort()).toEqual([[0, [0, 2]], [1, [1]], [2, [3]], [3, [4]]]);

    // a loop over the repeat alone (played measures 2–3) is stored with the played range and the written measures
    const loop = await record(u, playPayload(score, { fromMeasure: 2, toMeasure: 3 }));
    expect((await store.listAttempts(env.sql, u, { scoreId: score.id }))[0]).toMatchObject({ full: false, passage: 'both|2-3', fromMeasure: 2, toMeasure: 3 });
    expect((await store.getAttemptNotes(env.sql, u, loop.attemptId)).map((r) => [r.measure, r.writtenMeasure])).toEqual([[2, 0], [2, 0], [2, 0], [2, 0], [3, 2], [3, 2]]);

    // learn mode: a wrong key before the first note of the repeat
    const events = buildEvents(score);
    const raw: RawEvent[] = [];
    let t = 0;
    events.forEach((ev, i) => {
      t += 500;
      if (i === 6) raw.push([t - 200, 1, 70, 60], [t - 150, 0, 70, 0]);
      for (const n of ev.notes) raw.push([t, 1, n.pitch, 70], [t + 80, 0, n.pitch, 0]);
    });
    const learned = await record(u, {
      clientId: randomUUID(), scoreId: score.id, mode: 'learn', hands: 'both', fromMeasure: 0, toMeasure: 4, tempoPct: 100, bpm: 60, durationMs: 9000, events: raw,
      learn: { finished: true, totalEvents: events.length, totalNotes: 13, wrongNotes: 1, wrongByMeasure: { 2: 1 }, troubleNotes: [], durationMs: 7000, lowError: true, accuracy: 13 / 14 },
    } as never);
    expect((await store.getAttemptNotes(env.sql, u, learned.attemptId)).find((r) => r.wrongPresses > 0)).toMatchObject({ measure: 2, writtenMeasure: 0, judgment: 'trouble' });

    // the teacher reads printed measure numbers: one problem measure "1", and the note position names the repeat
    const recent = (await callTeacherTool('get_recent_attempts', { score_id: score.id, days: 1 }, { sql: env.sql, userId: u, today: today() })) as any;
    const s = recent.pieces[0];
    expect(s.play_mode.problem_bars).toEqual([{ bar: 1, missed: 2, wrong: 1 }]); // the replaced note and the skipped one, in two passes
    expect(s.play_mode.often_missed_notes.map((n: any) => n.spot)).toEqual(expect.arrayContaining(['bar 1, right, d¹', 'bar 1 (repeat), right, e¹']));
    expect(s.learn_mode.problem_bars).toEqual([{ bar: 1, wrong_keys: 1 }]);
  });

  it('migration 005 fills the written measure of existing rows with the played one', async () => {
    const [{ n }] = await env.sql`SELECT count(*)::int AS n FROM attempt_notes WHERE written_measure IS NULL`;
    expect(n).toBe(0);
    const cols = await env.sql`SELECT is_nullable FROM information_schema.columns WHERE table_name = 'attempt_notes' AND column_name = 'written_measure'`;
    expect(cols[0].is_nullable).toBe('NO');
  });

  it('replays learn-mode logs on the server: wrong keys, time per grip and key hints per note (C6)', async () => {
    const u = await user();
    const base = learnPayload('u2-treppauf');
    // event 3 after a long hesitation, event 5 after a wrong key (octave), event 7 after a wrong neighbour
    const events = learnLog('u2-treppauf', { gapMs: (i) => (i === 3 ? 2600 : 500), wrongBefore: { 5: [getScore('u2-treppauf')!.notes[5].pitch + 12], 7: [getScore('u2-treppauf')!.notes[7].pitch + 1] } });
    // the client summary is ignored where the log tells the story (here it claims a flawless run)
    const out = await record(u, { ...base, events }, { aids: { keyHighlight: true, hintDelayMs: 2000, noteNames: false } });
    expect(out.result).toMatchObject({ mode: 'learn', finished: true, wrongNotes: 2, lowError: false, hintsShown: 3, hintLimit: 2, hintsOk: false });
    expect(out.aids).toMatchObject({ keyHighlight: true, hintsShown: 3, hintDelayMs: 2000 });
    const rows = await store.getAttemptNotes(env.sql, u, out.attemptId);
    expect(rows).toHaveLength(11);
    expect(rows.filter((r) => r.hintShown).map((r) => r.seq)).toEqual([3, 5, 7]);
    expect(rows[3]).toMatchObject({ judgment: 'done', responseMs: 2600, wrongPresses: 0, errorClass: null });
    expect(rows[5]).toMatchObject({ judgment: 'trouble', wrongPresses: 1, errorClass: 'octave', playedPitches: [rows[5].pitch + 12] });
    expect(rows[7]).toMatchObject({ judgment: 'trouble', wrongPresses: 1, playedPitches: [rows[7].pitch + 1] });
    expect(rows[1]).toMatchObject({ judgment: 'done', responseMs: 500, hintShown: false, onsetDevMs: null });

    // few mistakes, but the key marking was needed too often: no star yet
    const leaning = await record(u, { ...learnPayload('u2-treppauf'), events: learnLog('u2-treppauf', { gapMs: (i) => (i % 3 === 0 ? 2500 : 400) }) }, { aids: { keyHighlight: true, hintDelayMs: 2000 } });
    expect(leaning.result).toMatchObject({ lowError: true, hintsShown: 4, hintsOk: false });
    expect(leaning.events).toEqual(['hintsBlocked']);
    expect(leaning.progress).toMatchObject({ stars: 0, learnDone: false, learnRuns: 2 });
    // the same playing with the marking switched off: nothing was shown
    const off = await record(u, { ...learnPayload('u2-treppauf'), events: learnLog('u2-treppauf', { gapMs: (i) => (i % 3 === 0 ? 2500 : 400) }) }, { aids: { keyHighlight: false } });
    expect(off.result).toMatchObject({ hintsShown: 0, hintsOk: true });
    expect(off.events).toEqual(['star1']);

    // unit 1 is played before reading starts: the marking is always on there and does not cost the star
    const guided = await record(u, { ...learnPayload('u1-puls-viertel'), events: learnLog('u1-puls-viertel') }, { aids: { keyHighlight: true, hintDelayMs: 0 } });
    expect(guided.result).toMatchObject({ hintsShown: 10, hintsOk: true });
    expect(guided.events).toEqual(['star1']);
    // elsewhere a marking that is always on never earns the star
    const lights = await record(await user(), { ...learnPayload('u2-treppauf'), events: learnLog('u2-treppauf') }, { aids: { keyHighlight: true, hintDelayMs: 0 } });
    expect(lights.result).toMatchObject({ hintsShown: 11, hintsOk: false });
    expect(lights.progress.stars).toBe(0);

    const usage = await store.aidUsage(env.sql, u, { today: today(), scoreId: 'u2-treppauf' });
    expect(usage).toMatchObject({ attempts: 3, withNoteNames: 0, learnRuns: 3, hintsShown: 7 });
    expect(usage.hintShare).toBeCloseTo((3 / 11 + 4 / 11 + 0) / 3, 2);
  });

  it('answers the questions the learner model will ask: problem measures, timing per hand, error classes, tempo, cold runs', async () => {
    const u = await user();
    const d = (n: number) => addDays(today(), -n);
    // u4-haenschen (two hands, 8 measures). Three days: measure 3 keeps going wrong, the left hand drags, the right hand rushes.
    const sloppy = (day: string, tempoPct: number, over: Parameters<typeof playPayload>[1] = {}) =>
      record(u, playPayload('u4-haenschen', { tempoPct, offsetMs: (n) => (n.hand === 'L' ? 50 : -20), ...over }), { day });
    await sloppy(d(20), 60, { skip: (n) => n.measure === 5 }); // outside every window below
    await sloppy(d(2), 60, { replacePitch: (n) => (n.measure === 2 && n.hand === 'R' ? n.pitch + 1 : undefined) });
    await sloppy(d(2), 60);
    await sloppy(d(1), 70, { skip: (n) => n.measure === 2 && n.hand === 'R' && n.start % 2 === 0 });
    await sloppy(d(1), 70, { replacePitch: (n) => (n.measure === 6 && n.hand === 'L' ? n.pitch - 12 : undefined) });
    await sloppy(d(0), 70);
    await record(u, playPayload('u4-haenschen', { tempoPct: 60, fromMeasure: 2, toMeasure: 2, hands: 'R' }), { day: d(0) });
    const other = await user();
    await record(other, playPayload('u4-haenschen', { tempoPct: 60, skip: (n) => n.measure === 7 }));

    const problems = await store.problemMeasures(env.sql, u, 'u4-haenschen', { today: today(), days: 14 });
    expect(problems.map((m) => m.measure)).toEqual([2, 6]);
    expect(problems[0]).toMatchObject({ measure: 2, attempts: 6 });
    expect(problems[0].errors).toBeGreaterThan(problems[1].errors);
    expect(problems[0].errorRate).toBeGreaterThan(0.1);
    expect(problems[0].meanDevMs).not.toBeNull();
    // a longer window reaches the old attempt, includeClean lists every measure
    expect((await store.problemMeasures(env.sql, u, 'u4-haenschen', { today: today(), days: 30 })).map((m) => m.measure)).toEqual(expect.arrayContaining([2, 5, 6]));
    expect(await store.problemMeasures(env.sql, u, 'u4-haenschen', { today: today(), days: 14, includeClean: true })).toHaveLength(8);
    expect(await store.problemMeasures(env.sql, u, 'u4-haenschen', { today: today(), days: 1 })).toEqual([]);
    expect(await store.problemMeasures(env.sql, u, 'u4-haenschen', { today: today(), days: 14, mode: 'learn' })).toEqual([]);
    expect((await store.problemMeasures(env.sql, u, 'u4-haenschen', { today: today(), days: 14, limit: 1 }))).toHaveLength(1);

    const hands = await store.timingByHand(env.sql, u, { today: today(), days: 14 });
    expect(hands.map((h) => h.hand)).toEqual(['R', 'L']);
    expect(hands[0]).toMatchObject({ hand: 'R', spreadMs: expect.any(Number) });
    expect(hands[0].biasMs!).toBeLessThan(-10); // rushing (the one clean loop pulls it slightly towards 0)
    expect(hands[1]).toMatchObject({ hand: 'L', biasMs: 50, spreadMs: 0 }); // dragging, very evenly
    expect(hands[1].goodShare!).toBeGreaterThan(0.9);
    expect(await store.timingByHand(env.sql, u, { today: today(), days: 14, scoreId: 'u2-lamm' })).toEqual([]);

    const hist = await store.errorClassHistogram(env.sql, u, { today: today(), days: 14 });
    const count = (c: string) => hist.find((h) => h.errorClass === c)?.count ?? 0;
    expect(count('accidental') + count('neighbour')).toBeGreaterThan(0); // a semitone up: accidental or neighbour depending on the key
    expect(count('octave')).toBeGreaterThan(0);
    expect(count('missed')).toBeGreaterThan(0);
    expect(count('ghost')).toBe(0);
    expect(hist.reduce((s, h) => s + h.share, 0)).toBeCloseTo(1, 1);
    expect(hist.map((h) => h.count)).toEqual([...hist.map((h) => h.count)].sort((a, b) => b - a));

    const pairs = await store.wrongKeyPairs(env.sql, u, { today: today(), days: 14 });
    expect(pairs.length).toBeGreaterThan(0);
    expect(pairs.some((p) => p.errorClass === 'octave' && p.expectedPitch - p.playedPitch === 12)).toBe(true);
    expect(pairs.every((p) => p.count >= 1 && p.expectedPitch !== p.playedPitch)).toBe(true);

    const tempi = await store.tempoCleanRates(env.sql, u, 'u4-haenschen', { today: today(), days: 14 });
    expect(tempi).toEqual([
      expect.objectContaining({ tempoPct: 60, runs: 2, cleanRuns: 1, cleanRate: 0.5, days: 1 }),
      expect.objectContaining({ tempoPct: 70, runs: 3, cleanRuns: 1, cleanRate: 0.333, days: 2 }),
    ]);
    expect(tempi[1].spreadMs).toBeGreaterThan(20);

    const cold = await store.coldFirstRuns(env.sql, u, 'u4-haenschen', { today: today(), days: 14 });
    expect(cold.map((c) => [c.day, c.tempoPct, c.clean])).toEqual([[d(2), 60, false], [d(1), 70, false], [d(0), 70, true]]);

    const recent = await store.recentPerformance(env.sql, u, { today: today(), days: 7 });
    expect(recent).toEqual({ 'u4-haenschen': { runs: 5, cleanRuns: 2, days: 3 } });
    // and that is what the plan generator receives
    const input = await store.planInput(env.sql, u, today(), [{ type: 'pauseNew', reason: 'Test.' }]);
    expect(input.recent).toEqual(recent);
    expect(input.directives).toEqual([{ type: 'pauseNew', reason: 'Test.' }]);
  });

  it('migration 002 resets star-based progress and keeps users, settings, notes, chat and the old attempts', async () => {
    // a database of its own with only migration 001, filled like the live system
    const name = `tt_mig_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    await env.sql.unsafe(`CREATE DATABASE ${name}`);
    const url = new URL(process.env.DATABASE_URL!);
    url.pathname = `/${name}`;
    const sql = connect(url.toString(), 2);
    const dir = await mkdtemp(path.join(os.tmpdir(), 'tt-mig-'));
    try {
      await cp(path.join(migrationsDir(), '001_init.sql'), path.join(dir, '001_init.sql'));
      expect(await migrate(sql, dir)).toEqual(['001_init.sql']);
      await sql`INSERT INTO users (id, display_name, settings) VALUES ('u', 'Anna', '{"name":"Anna","weeklyGoal":4,"latencyMs":31}')`;
      await sql`INSERT INTO attempts (user_id, client_id, score_id, mode, hands, from_measure, to_measure, full_run, tempo_pct, bpm, clean, duration_ms, day, result, events)
                VALUES ('u', ${randomUUID()}, 'u2-lamm', 'play', 'both', 0, 3, true, 100, 96, true, 20000, current_date, '{"mode":"play","version":1}', '[]')`;
      await sql`INSERT INTO piece_progress (user_id, score_id, data) VALUES ('u', 'u2-lamm', '{"stars":3,"ladderIdx":4,"cleanStreak":1,"reviewIntervalDays":2}')`;
      await sql`INSERT INTO lesson_progress (user_id, lesson_id, completed_at, checklist) VALUES ('u', 'u2-stuecke', now(), '[1]'), ('u', 'u1-haltung', NULL, '[0]')`;
      await sql`INSERT INTO milestones (user_id, milestone_id, source) VALUES ('u', 'zieltempo', 'auto'), ('u', 'erster-stern', 'auto'), ('u', 'kalibriert', 'auto'), ('u', 'erster-ton', 'auto'), ('u', 'lockere-hand', 'teacher')`;
      await sql`INSERT INTO daily_plans (user_id, day, source, message, items) VALUES ('u', current_date, 'auto', 'alt', '[]'), ('u', current_date + 1, 'teacher', 'vom Lehrer', '[]')`;
      await sql`INSERT INTO teacher_notes (user_id, topic, content) VALUES ('u', 'Ziele', 'will Für Elise spielen')`;
      await sql`INSERT INTO chat_messages (user_id, role, content) VALUES ('u', 'user', 'Hallo')`;
      await sql`INSERT INTO practice_days (user_id, day, seconds, sessions) VALUES ('u', current_date, 600, 3)`;
      await sql`INSERT INTO srs_cards (user_id, card_id, data, due) VALUES ('u', 'r:t:60', '{}', now())`;
      await sql`INSERT INTO custom_scores (user_id, id, title, source, score) VALUES ('u', 'eigen-x', 'X', 'R: c1', '{}')`;

      expect(await migrate(sql)).toEqual(expect.arrayContaining(['002_attempt_details.sql']));
      expect(await migrate(sql)).toEqual([]);

      const n = async (table: string) => Number((await sql.unsafe(`SELECT count(*)::int AS n FROM ${table}`))[0].n);
      // reset
      expect(await n('piece_progress')).toBe(0);
      expect((await sql`SELECT lesson_id, completed_at, opened_at, checklist FROM lesson_progress ORDER BY lesson_id`).map((r) => [r.lesson_id, r.completed_at, !!r.opened_at, r.checklist])).toEqual([['u1-haltung', null, true, [0]], ['u2-stuecke', null, true, [1]]]);
      expect((await sql`SELECT milestone_id FROM milestones ORDER BY milestone_id`).map((r) => r.milestone_id)).toEqual(['erster-ton', 'kalibriert', 'lockere-hand']);
      expect((await sql`SELECT source FROM daily_plans`).map((r) => r.source)).toEqual(['teacher']);
      // kept
      const [usr] = await sql`SELECT display_name, settings FROM users WHERE id = 'u'`;
      expect(usr).toMatchObject({ display_name: 'Anna', settings: { name: 'Anna', weeklyGoal: 4, latencyMs: 31 } });
      for (const t of ['teacher_notes', 'chat_messages', 'practice_days', 'srs_cards', 'custom_scores', 'attempts']) expect(await n(t), t).toBe(1);
      // old attempts stay version 1 and are not re-scored; new ones default to version 2
      expect((await sql`SELECT scoring_version, result FROM attempts`)[0]).toMatchObject({ scoring_version: 1, result: { version: 1 } });
      expect(await n('attempt_notes')).toBe(0);

      // the app works on the migrated data: progress starts again under the new rules
      const out = await store.recordAttempt(sql, 'u', { ...playPayload('u2-lamm', { tempoPct: 100 }), day: today() });
      expect(out.progress).toMatchObject({ stars: 1, ladderIdx: 0, cleanStreak: 1 });
      expect((await sql`SELECT scoring_version FROM attempts ORDER BY id`).map((r) => r.scoring_version)).toEqual([1, 2]);
      expect(await n('attempt_notes')).toBeGreaterThan(10);
      const state = await store.getState(sql, 'u', today());
      expect(state.user.name).toBe('Anna');
      expect(state.milestones.map((m) => m.id)).toEqual(expect.arrayContaining(['kalibriert', 'lockere-hand', 'erster-stern']));
      expect(state.milestones.map((m) => m.id)).not.toContain('zieltempo');
    } finally {
      await sql.end({ timeout: 2 });
      await rm(dir, { recursive: true, force: true });
      await env.sql.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    }
  });
});
