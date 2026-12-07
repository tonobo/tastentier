// Sustain pedal and fermata: the server re-scores them, stores them (attempt_pedals, attempt_notes.fermata_held,
// the result) and hands them to the learner model and the teacher.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadLearnerInput } from '../../src/server/adaptive';
import * as store from '../../src/server/store';
import { callTeacherTool } from '../../src/server/teacher/tools';
import { getScore } from '../../src/shared/curriculum';
import type { PlayResult } from '../../src/shared/engine/play';
import type { RawEvent } from '../../src/shared/midi';
import { buildEvents, measureCount, selectNotes } from '../../src/shared/score';
import { hasDb, playPayload, setupApp, today, type TestEnv } from '../helpers';

describe.skipIf(!hasDb)('pedal and fermata data', () => {
  let env: TestEnv;
  beforeAll(async () => {
    env = await setupApp();
  });
  afterAll(async () => {
    await env?.close();
  });

  const user = async () => {
    const id = `pedal-${randomUUID()}`;
    await store.ensureUser(env.sql, id, 'Pedal');
    return id;
  };
  const record = (userId: string, payload: ReturnType<typeof playPayload>) => store.recordAttempt(env.sql, userId, { day: today(), ...payload } as store.AttemptInput);

  // u13-pedal: four bars of whole-note chords at 60 bpm, a pedal change on every bar line
  const BAR = 4000;
  const legato = (bars: number[]): RawEvent[] => bars.flatMap((b): RawEvent[] => (b === 0 ? [[150, 2, 64, 127]] : [[b * BAR + 40, 2, 64, 0], [b * BAR + 150, 2, 64, 127]])).concat([[4 * BAR + 100, 2, 64, 0]]);

  it('stores every pedal mark of a run with a pedal and makes the run not clean when changes are missing', async () => {
    const u = await user();
    const good = playPayload('u13-pedal');
    good.events.push(...legato([0, 1, 2, 3]));
    const ok = await record(u, good);
    expect((ok.result as PlayResult).pedal).toMatchObject({ total: 4, heard: true, counts: true, ok: 4 });
    expect(ok.clean).toBe(true);

    const bad = playPayload('u13-pedal');
    bad.events.push(...legato([0, 1])); // bars 3 and 4: pedal held straight through
    const out = await record(u, bad);
    const r = out.result as PlayResult;
    expect(r.pedal).toMatchObject({ ok: 2, missing: 2, failed: true });
    expect(r.counts.verpasst).toBe(0);
    expect(out.clean).toBe(false);

    const rows = await store.getAttemptPedals(env.sql, u, out.attemptId);
    expect(rows.map((x) => [x.kind, x.measure, x.writtenMeasure, x.change, x.judgment, x.counted])).toEqual([
      ['span', 0, 0, false, 'ok', true], ['span', 1, 1, true, 'ok', true], ['span', 2, 2, true, 'missing', true], ['span', 3, 3, true, 'missing', true],
    ]);
    expect(rows[1]).toMatchObject({ startBeat: 4, endBeat: 8, devMs: 150 });
    // the full result is kept with the attempt
    const stored = await store.getAttempt(env.sql, u, out.attemptId);
    expect((stored!.result as PlayResult).pedal!.missing).toBe(2);

    const stats = await store.pedalStats(env.sql, u, { today: today(), scoreId: 'u13-pedal' });
    expect(stats).toMatchObject({ runs: 2, spans: 8, ok: 6, missing: 2, early: 0, blurred: 0 });
    expect(stats.measures).toEqual([{ measure: 2, faults: 1 }, { measure: 3, faults: 1 }]);

    // learner model and teacher see the pedal next to the other mistakes
    const input = await loadLearnerInput(env.sql, u, today());
    expect(input.errorClasses).toEqual(expect.arrayContaining([{ recent: true, cls: 'pedal-missing', count: 2 }]));
    const recent = (await callTeacherTool('get_recent_attempts', { score_id: 'u13-pedal', days: 1 }, { sql: env.sql, userId: u, today: today() })) as any;
    expect(recent.pieces[0].play_mode.pedal).toMatchObject({ runs_with_pedal: 2, marks: 8, ok: 6, missing: 2, runs_not_clean_only_by_pedal: 1 });
  });

  it('a run without any pedal message does not judge the marks; the setting "on" does', async () => {
    const u = await user();
    const plain = await record(u, playPayload('u13-pedal'));
    expect((plain.result as PlayResult).pedal).toMatchObject({ total: 4, heard: false, counts: false });
    expect(plain.clean).toBe(true);
    expect(await store.getAttemptPedals(env.sql, u, plain.attemptId)).toEqual([]);

    await store.updateSettings(env.sql, u, { pedalMode: 'on' });
    const declared = await record(u, playPayload('u13-pedal'));
    expect((declared.result as PlayResult).pedal).toMatchObject({ counts: true, missing: 4 });
    expect(declared.clean).toBe(false);
    expect((await store.getAttemptPedals(env.sql, u, declared.attemptId)).map((x) => x.judgment)).toEqual(['missing', 'missing', 'missing', 'missing']);

    await store.updateSettings(env.sql, u, { pedalMode: 'off' });
    const off = playPayload('u13-pedal');
    off.events.push([150, 2, 64, 127], [16_000, 2, 64, 0]);
    const ignored = await record(u, off);
    expect((ignored.result as PlayResult).pedal).toBeUndefined();
    expect(ignored.clean).toBe(true);
  });

  it('fermata: held long enough or too short, stored per note; it counts where it is the topic (u14-wiederholung)', async () => {
    const u = await user();
    const score = getScore('u14-wiederholung')!;
    expect(score.fermataCounts).toBe(true);
    const beatMs = 60_000 / score.tempo;
    /** the robot run with the fermata notes held `ratio` times their value */
    const run = (ratio: number) => {
      const p = playPayload(score);
      const fermatas = selectNotes(score).filter((n) => n.fermata);
      p.events = p.events.filter((e) => !(e[1] === 0 && fermatas.some((n) => n.pitch === e[2] && Math.abs(e[0] - (n.start + n.dur * 0.9) * beatMs) < 2)));
      for (const n of fermatas) p.events.push([n.start * beatMs + n.dur * beatMs * ratio, 0, n.pitch, 0]);
      return p;
    };
    const short = await record(u, run(0.9));
    expect((short.result as PlayResult).fermata).toMatchObject({ total: 1, held: 0, short: 1, counts: true, failed: true });
    expect(short.clean).toBe(false);
    const rows = await store.getAttemptNotes(env.sql, u, short.attemptId);
    expect(rows.filter((r) => r.fermataHeld !== null).map((r) => r.fermataHeld)).toEqual([false, false]);
    expect(rows.filter((r) => r.fermataHeld === null)).toHaveLength(rows.length - 2);

    // held: the recording of the client runs on long enough for that (see Practice.tsx)
    const held = await record(u, run(1.8));
    expect((held.result as PlayResult).fermata).toMatchObject({ held: 1, short: 0 });
    expect(held.clean).toBe(true);
    expect((await store.getAttemptNotes(env.sql, u, held.attemptId)).filter((r) => r.fermataHeld).length).toBe(2);

    const input = await loadLearnerInput(env.sql, u, today());
    expect(input.errorClasses).toEqual(expect.arrayContaining([{ recent: true, cls: 'fermata-short', count: 2 }]));
    const recent = (await callTeacherTool('get_recent_attempts', { score_id: score.id, days: 1 }, { sql: env.sql, userId: u, today: today() })) as any;
    expect(recent.pieces[0].play_mode.fermatas).toEqual({ total: 2, held: 1, too_short: 1 });
  });

  it('learn mode: the server replays fermata holds and pedal marks from the event log', async () => {
    const u = await user();
    const score = getScore('u13-pedal')!;
    const events = buildEvents(score);
    const raw: RawEvent[] = [];
    events.forEach((ev, i) => {
      const t = i * 1000;
      for (const n of ev.notes) raw.push([t, 1, n.pitch, 70], [t + 900, 0, n.pitch, 0]);
      if (ev.notes.length > 1) raw.push([t + 100, 2, 64, 0], [t + 200, 2, 64, 127]);
    });
    const out = await store.recordAttempt(env.sql, u, {
      day: today(), clientId: randomUUID(), scoreId: score.id, mode: 'learn', hands: 'both', fromMeasure: 0, toMeasure: measureCount(score) - 1, tempoPct: 100, bpm: 60,
      durationMs: 10_000, events: raw,
      learn: { finished: true, totalEvents: events.length, totalNotes: 0, wrongNotes: 0, wrongByMeasure: {}, troubleNotes: [], durationMs: 9000, lowError: true, accuracy: 1 },
    });
    // the chord of the last bar ends the run: its mark is not judged in learn mode
    expect((out.result as { pedal?: unknown }).pedal).toEqual({ total: 3, ok: 3 });
    expect(out.clean).toBe(true);
  });
});
