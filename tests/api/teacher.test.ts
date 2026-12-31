import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasDb, learnPayload, newUser, playPayload, setupApp, today, type TestEnv } from '../helpers';
import * as store from '../../src/server/store';
import { classifyTeacherFailure, teacherError, type TeacherRunner } from '../../src/server/teacher/agent';
import { buildTeacherPrompt } from '../../src/server/teacher/routes';
import { TEACHER_SYSTEM_PROMPT, teacherSystemPrompt } from '../../src/server/teacher/prompt';
import { callTeacherTool, TEACHER_TOOLS, ToolInputError, type ToolContext } from '../../src/server/teacher/tools';
import { addDays } from '../../src/shared/dates';
import { tendencyLimit } from '../../src/shared/engine/play';

function parseSse(body: string): { event: string; data: any }[] {
  return body.split('\n\n').filter((b) => b.startsWith('event:')).map((b) => {
    const [e, d] = b.split('\n');
    return { event: e.slice(7), data: JSON.parse(d.slice(6)) };
  });
}

describe('teacher prompt and error mapping (no database needed)', () => {
  it('has an English system prompt without volatile data', () => {
    expect(TEACHER_SYSTEM_PROMPT).toMatch(/You are the piano teacher/);
    expect(TEACHER_SYSTEM_PROMPT).toMatch(/You only see MIDI data, no hands/);
    expect(TEACHER_SYSTEM_PROMPT).not.toMatch(/20\d\d-\d\d-\d\d/);
    expect(TEACHER_SYSTEM_PROMPT).toBe(teacherSystemPrompt('en'));
  });
  it('tells the teacher to write to the learner in their language', () => {
    const de = teacherSystemPrompt('de');
    const en = teacherSystemPrompt('en');
    expect(de).toMatch(/# Language/);
    expect(de).toMatch(/in German/);
    expect(de).toMatch(/"du"/);
    expect(en).toMatch(/# Language/);
    expect(en).toMatch(/in English/);
    expect(en).not.toMatch(/"du"/);
    // everything but the language section is the same prompt
    const strip = (p: string) => p.replace(/# Language[\s\S]*?(?=\n# )/, '');
    expect(strip(de)).toBe(strip(en));
  });
  it('exposes exactly the tools from the spec', () => {
    expect(TEACHER_TOOLS.map((t) => t.name).sort()).toEqual([
      'add_teacher_note', 'assign_exercise', 'award_milestone', 'get_curriculum', 'get_learner_profile', 'get_profile', 'get_progress_overview', 'get_reading_stats',
      'get_recent_attempts', 'give_feedback', 'pause_new', 'prescribe_drill', 'revoke_directive', 'set_daily_plan', 'set_focus', 'set_learn_mode', 'set_pace', 'set_tempo_target', 'show_keyboard',
      'show_score_excerpt', 'show_video', 'suggest_practice', 'update_teacher_note',
    ]);
    for (const t of TEACHER_TOOLS) expect(t.description.length).toBeGreaterThan(40);
  });
  it('classifies failures into friendly categories', () => {
    expect(classifyTeacherFailure('rate_limit')).toBe('rate_limit');
    expect(classifyTeacherFailure('Claude usage limit reached')).toBe('rate_limit');
    expect(classifyTeacherFailure('authentication_failed')).toBe('auth');
    expect(classifyTeacherFailure('OAuth token has expired')).toBe('auth');
    expect(classifyTeacherFailure('Invalid API key · Please run /login')).toBe('auth');
    expect(classifyTeacherFailure('billing_error')).toBe('billing');
    expect(classifyTeacherFailure('server_error')).toBe('unavailable');
    expect(teacherError('auth').localized('de')).toMatch(/Token erneuern/);
    expect(teacherError('rate_limit').localized('de')).toMatch(/nicht verfügbar/);
    expect(teacherError('auth').userMessage).toMatch(/please renew it/);
    expect(teacherError('rate_limit').localized('en')).toMatch(/usage limit/i);
  });
});

describe.skipIf(!hasDb)('teacher tools against PostgreSQL', () => {
  let env: TestEnv;
  let ctx: ToolContext;
  const u = newUser('schueler');

  beforeAll(async () => {
    env = await setupApp();
    const post = (url: string, payload: unknown) => env.app.inject({ method: 'POST', url, headers: u.headers, payload: payload as never });
    await env.app.inject({ method: 'PUT', url: '/api/settings', headers: u.headers, payload: { goals: 'Weihnachtslieder begleiten', dailyMinutes: 25, language: 'de' } });
    await post('/api/attempts', learnPayload('u4-haenschen'));
    await post('/api/attempts', playPayload('u4-haenschen', { tempoPct: 60 }));
    // a sloppy run: left hand drags, one wrong key in bar 2, one note missing in bar 3
    await post('/api/attempts', playPayload('u4-haenschen', {
      tempoPct: 60,
      offsetMs: (n) => (n.hand === 'L' ? 90 : -10),
      replacePitch: (n) => (n.hand === 'R' && n.start === 4 ? 66 : undefined),
      skip: (n) => n.hand === 'R' && n.start === 9,
      velocity: (_n, i) => 50 + (i % 4) * 15,
    }));
    await post('/api/drills', {
      clientId: crypto.randomUUID(), kind: 'noten', durationMs: 90_000, total: 6, correct: 4,
      reviews: [
        { cardId: 'r:t:60', correct: true, rtMs: 1100 }, { cardId: 'r:t:65', correct: false, rtMs: 4000, answered: 64 }, { cardId: 'r:t:65', correct: false, rtMs: 3000, answered: 64 },
        { cardId: 'r:t:65', correct: true, rtMs: 4200 }, { cardId: 'r:t:67', correct: true, rtMs: 1500 }, { cardId: 'r:t:62', correct: true, rtMs: 1300 },
      ],
    });
    ctx = { sql: env.sql, userId: u.sub, today: today() };
  });
  afterAll(async () => {
    await env?.close();
  });

  it('get_profile returns goals, habits and notes', async () => {
    const p = (await callTeacherTool('get_profile', {}, ctx)) as any;
    expect(p).toMatchObject({ today: today(), name: 'schueler-name', goals: 'Weihnachtslieder begleiten' });
    expect(p.language).toMatch(/^German \(de\)/);
    expect(p.note_naming).toMatch(/^German/);
    expect(p.instrument).toEqual({ keys: 88, range: 'A₂ to c⁵', touch_sensitive: 'unknown so far' });
    expect(p.settings).toMatchObject({ daily_goal_minutes: 25, weekly_goal_days: 5 });
    expect(p.habits_28_days.practice_days).toBe(1);
    expect(p.notes).toEqual([]);
  });

  it('get_progress_overview lists pieces with ladder state and streak', async () => {
    const o = (await callTeacherTool('get_progress_overview', {}, ctx)) as any;
    const piece = o.pieces.find((s: any) => s.id === 'u4-haenschen');
    expect(piece).toMatchObject({ title: 'Hänschen klein (1. Teil)', stars: 1, learn_mode_done: true, tempo_ladder_step_percent: 60, clean_runs_on_step: 0, attempts: 3 });
    expect(o.units).toHaveLength(16);
    expect(o.current_lesson.id).toBe('u1-haltung');
    expect(o.streak).toMatchObject({ practice_days_total: 1, practised_today: true });
    expect(o.milestones_reached).toEqual(expect.arrayContaining(['erster-ton', 'erster-stern', 'erster-sauberer-durchlauf']));
    expect(o.milestones_teacher_only.map((m: any) => m.id)).toContain('lockere-hand');
  });

  it('get_recent_attempts aggregates error patterns per measure, note and hand', async () => {
    const r = (await callTeacherTool('get_recent_attempts', { days: 1 }, ctx)) as any;
    expect(r.attempts_total).toBe(3);
    const s = r.pieces[0];
    expect(s).toMatchObject({ id: 'u4-haenschen', attempts: 3, in_learn_mode: 1, in_play_mode: 2, clean_runs: 1 });
    expect(s.play_mode.wrong_notes).toBe(1);
    expect(s.play_mode.missed).toBe(2);
    expect(s.play_mode.hands.left.timing_mean_ms).toBeGreaterThan(30);
    expect(s.play_mode.hands.right.timing_mean_ms).toBeLessThan(0);
    expect(s.play_mode.problem_bars.map((t: any) => t.bar).sort()).toEqual([2, 3]);
    // the tendency uses the limit of the play engine at the tempo played (60 % of 92 bpm), not a fixed ±20 ms
    expect(s.play_mode.timing_limit_ms).toBeCloseTo(tendencyLimit(60_000 / (92 * 0.6)), 1);
    expect(s.play_mode.timing_tendency).toBe(Math.abs(s.play_mode.timing_mean_ms) <= s.play_mode.timing_limit_ms ? 'balanced' : s.play_mode.timing_mean_ms > 0 ? 'drags' : 'rushes');
    // notes are named the way the learner reads them (German naming here)
    expect(s.play_mode.often_missed_notes.map((n: any) => n.spot)).toEqual(expect.arrayContaining(['bar 2, right, f¹', 'bar 3, right, d¹']));
    // where in the bar the note starts, so that nobody has to guess whether it falls on or between the beats
    expect(s.play_mode.often_missed_notes.every((n: any) => typeof n.beat === 'number' && n.beat >= 1)).toBe(true);
    expect(s.play_mode.touch_spread_velocity).toBeGreaterThan(3);
    expect(JSON.stringify(r).length).toBeLessThan(6000); // aggregates, no raw data
    const none = (await callTeacherTool('get_recent_attempts', { score_id: 'u2-lamm' }, ctx)) as any;
    expect(none.attempts_total).toBe(0);
    expect(none.hint).toMatch(/Nothing was played/);
  });

  it('get_reading_stats names weak notes and confusions', async () => {
    const r = (await callTeacherTool('get_reading_stats', {}, ctx)) as any;
    expect(r.stage).toMatchObject({ number: 1 });
    expect(r.cards_seen).toBe(4);
    expect(r.weak_notes[0]).toMatchObject({ note: 'f¹ in the treble clef', seen: 3 });
    expect(r.weak_notes[0].confused_with[0]).toBe('e¹ (2×)');
    expect(r.last_sessions.at(-1)).toMatchObject({ cards: 6 });
  });

  it('get_curriculum returns ids for planning', async () => {
    const all = (await callTeacherTool('get_curriculum', {}, ctx)) as any;
    expect(all.units).toHaveLength(16);
    // all five trainers, each with its gate: this learner has completed no lesson yet
    expect(all.drills.map((d: any) => d.id)).toEqual(['noten', 'rhythmus', 'intervalle', 'blattspiel', 'gehoer']);
    expect(all.drills.every((d: any) => d.unlocked === false && d.title.length > 3)).toBe(true);
    const u6 = (await callTeacherTool('get_curriculum', { unit_id: 'u6' }, ctx)) as any;
    expect(u6.units).toHaveLength(1);
    expect(u6.units[0].lessons[0]).toMatchObject({ id: 'u6-c-dur', strand: 'begleiten' });
    expect(u6.units[0].lessons[0].exercises[0]).toMatchObject({ id: 'u6-c-akkord', target_tempo_bpm: 66 });
    await expect(callTeacherTool('get_curriculum', { unit_id: 'u99' }, ctx)).rejects.toThrow(ToolInputError);
  });

  it('set_daily_plan stores a validated teacher plan that the app serves', async () => {
    const res = (await callTeacherTool('set_daily_plan', {
      day: 'today',
      message: 'Heute die linke Hand in Hänschen klein: Sie schleppt um knapp 100 ms.',
      items: [
        { kind: 'warmup', ref_type: 'score', ref_id: 'u3-fuenfton-links', minutes: 3, instruction: 'Locker, auf gleichmäßigen Anschlag achten.' },
        { kind: 'reading', ref_type: 'drill', ref_id: 'noten', minutes: 4, instruction: 'f¹ und e¹ bewusst unterscheiden.', locked_reason: 'Er kennt den Stoff schon aus dem Musikunterricht.' },
        { kind: 'piece', ref_type: 'score', ref_id: 'u4-haenschen', minutes: 10, instruction: 'Links allein mit Metronom, dann zusammen.', tempo_pct: 60 },
        { kind: 'new', ref_type: 'lesson', ref_id: 'u1-haltung', minutes: 5, instruction: 'Text lesen und Checkliste durchgehen.' },
      ],
    }, ctx)) as any;
    // the minutes are reported against the daily goal; a block below four minutes gets a remark
    expect(res).toMatchObject({ saved: true, day: today(), minutes_total: 22, daily_goal_minutes: 25, hint_blocks: expect.stringContaining('below 4 minutes') });
    expect(res.hint).toBeUndefined();
    const plan = (await env.app.inject({ method: 'GET', url: '/api/plan', headers: u.headers })).json();
    expect(plan).toMatchObject({ source: 'teacher', message: expect.stringContaining('linke Hand') });
    expect(plan.items.map((i: any) => [i.kind, i.title, i.ref.id, i.tempoPct])).toEqual([
      ['warmup', 'Fünftonraum links', 'u3-fuenfton-links', undefined], ['reading', 'Notenlese-Trainer', 'noten', undefined],
      ['piece', 'Hänschen klein (1. Teil)', 'u4-haenschen', 60], ['new', 'Sitzen und die lockere Hand', 'u1-haltung', undefined],
    ]);
    const tomorrow = (await callTeacherTool('set_daily_plan', { day: 'tomorrow', message: 'Morgen kurz und locker.', items: [{ kind: 'rhythm', ref_type: 'drill', ref_id: 'rhythmus', minutes: 5, instruction: 'Drei Muster klopfen.', locked_reason: 'Er kennt den Stoff schon aus dem Musikunterricht.' }] }, ctx)) as any;
    expect(tomorrow.hint).toMatch(/The plan has 5 minutes, the daily goal is 25/);
    expect(tomorrow.day).toBe(addDays(today(), 1));
    expect((await store.getPlan(env.sql, u.sub, addDays(today(), 1)))!.source).toBe('teacher');
    // the new trainers: the ref is the drill kind, the block kind follows from it whatever the model says
    const day3 = addDays(today(), 2);
    const trainers = (await callTeacherTool('set_daily_plan', {
      day: day3, message: 'Ohren und Augen.',
      items: [
        { kind: 'sightread', ref_type: 'drill', ref_id: 'blattspiel', minutes: 5, instruction: 'Vier Takte vom Blatt.', locked_reason: 'Er kennt den Stoff schon aus dem Musikunterricht.' },
        { kind: 'extra', ref_type: 'drill', ref_id: 'gehoer', minutes: 5, instruction: 'Hören und nachspielen.', locked_reason: 'Er kennt den Stoff schon aus dem Musikunterricht.' },
        { kind: 'reading', ref_type: 'drill', ref_id: 'intervalle', minutes: 5, instruction: 'Schritt oder Sprung?', locked_reason: 'Er kennt den Stoff schon aus dem Musikunterricht.' },
      ],
    }, ctx)) as any;
    // block kinds and titles are quoted the way the learner sees them
    expect(trainers.blocks).toEqual(['Blattspiel: Blattspiel (5 min)', 'Gehör: Hören und Nachspielen (5 min)', 'Intervalle: Intervalle und Akkorde (5 min)']);
    const stored = (await store.getPlan(env.sql, u.sub, day3))!;
    expect(stored.items.map((i) => [i.kind, i.ref.id])).toEqual([['sightread', 'blattspiel'], ['ear', 'gehoer'], ['intervals', 'intervalle']]);
    // the justification for a locked trainer is shown on the block
    expect(stored.items[0].reason).toBe('Eigentlich noch gesperrt – der Lehrer plant es trotzdem: Er kennt den Stoff schon aus dem Musikunterricht.');
    // recordDrill ticks them by the same kind
    await store.recordDrill(env.sql, u.sub, { clientId: crypto.randomUUID(), kind: 'gehoer', day: day3, durationMs: 20_000, total: 1, correct: 1, items: [{ itemId: 'x', correct: true }] });
    expect((await store.getPlan(env.sql, u.sub, day3))!.items.map((i) => i.done)).toEqual([false, true, false]);
  });

  it('set_daily_plan rejects unknown ids and bad days with messages the model can act on', async () => {
    const item = { kind: 'piece', ref_type: 'score', ref_id: 'erfunden', minutes: 5, instruction: 'Spielen, bitte.' };
    await expect(callTeacherTool('set_daily_plan', { day: 'today', message: 'Hallo du.', items: [item] }, ctx)).rejects.toThrow(/Unknown piece "erfunden"/);
    await expect(callTeacherTool('set_daily_plan', { day: 'today', message: 'Hallo du.', items: [{ ...item, ref_type: 'lesson' }] }, ctx)).rejects.toThrow(/Unknown lesson/);
    await expect(callTeacherTool('set_daily_plan', { day: 'today', message: 'Hallo du.', items: [{ ...item, ref_type: 'drill' }] }, ctx)).rejects.toThrow(/Unknown drill/);
    await expect(callTeacherTool('set_daily_plan', { day: '2020-01-01', message: 'Hallo du.', items: [{ ...item, ref_id: 'u2-lamm' }] }, ctx)).rejects.toThrow(/day must be/);
    await expect(callTeacherTool('set_daily_plan', { day: 'today', message: 'Hallo du.', items: [] }, ctx)).rejects.toThrow(/Invalid arguments/);
    // a trainer whose lesson is still open is rejected with the lesson that opens it – unless the teacher justifies it
    await expect(callTeacherTool('set_daily_plan', { day: 'today', message: 'Hallo du.', items: [{ ...item, ref_type: 'drill', ref_id: 'gehoer' }] }, ctx))
      .rejects.toThrow(/The drill "gehoer" is still locked \(.+\).*locked_reason/);
    // at most four blocks
    await expect(callTeacherTool('set_daily_plan', { day: 'today', message: 'Hallo du.', items: Array.from({ length: 5 }, () => ({ ...item, ref_id: 'u2-lamm' })) }, ctx)).rejects.toThrow(/Invalid arguments/);
    await expect(callTeacherTool('set_daily_plan', { day: 'today', message: 'Hallo du.', items: [{ ...item, minutes: 900 }] }, ctx)).rejects.toThrow(ToolInputError);
  });

  it('keeps long-term notes: add, update, visible in the profile', async () => {
    const a = (await callTeacherTool('add_teacher_note', { topic: 'Timing links', content: 'Linke Hand schleppt bei Hänschen klein um ca. 90 ms.' }, ctx)) as any;
    expect(a.saved).toBe(true);
    const up = (await callTeacherTool('update_teacher_note', { id: a.id, content: 'Linke Hand schleppt; links allein mit Metronom üben.' }, ctx)) as any;
    expect(up.updated).toBe(true);
    await expect(callTeacherTool('update_teacher_note', { id: 99999999, content: 'gibt es nicht' }, ctx)).rejects.toThrow(/No note with the id/);
    const p = (await callTeacherTool('get_profile', {}, ctx)) as any;
    expect(p.notes).toEqual([expect.objectContaining({ id: a.id, topic: 'Timing links', content: expect.stringContaining('Metronom') })]);
    const other = newUser('fremd');
    await store.ensureUser(env.sql, other.sub, 'fremd');
    await expect(callTeacherTool('update_teacher_note', { id: a.id, content: 'fremder Zugriff' }, { ...ctx, userId: other.sub })).rejects.toThrow(/No note with the id/);
  });

  it('award_milestone only accepts ids from the defined list', async () => {
    await expect(callTeacherTool('award_milestone', { id: 'weltmeister' }, ctx)).rejects.toThrow(/Invalid arguments/);
    expect(await callTeacherTool('award_milestone', { id: 'lockere-hand', reason: 'Berichtet entspanntes Spiel.' }, ctx)).toEqual({ awarded: true, id: 'lockere-hand' });
    expect(await callTeacherTool('award_milestone', { id: 'lockere-hand' }, ctx)).toMatchObject({ awarded: false });
    const ms = await store.getMilestones(env.sql, u.sub);
    expect(ms.find((m) => m.id === 'lockere-hand')).toMatchObject({ source: 'teacher', note: 'Berichtet entspanntes Spiel.' });
  });

  it('assign_exercise parses, validates and stores a generated exercise', async () => {
    await expect(callTeacherTool('assign_exercise', { title: 'Kaputt', source: "R: c'4 d' | e'1" }, ctx)).rejects.toThrow(/not valid: Bar 1 \(right hand\): 2 instead of 4 quarter notes\./);
    const ok = (await callTeacherTool('assign_exercise', {
      title: 'Linke Hand im Takt', source: "L: c4-5 g-1 c g | c2 g2 |\nR: r1 | r1 |", note: 'Für die schleppende linke Hand.', tempo: 72,
    }, ctx)) as any;
    expect(ok).toMatchObject({ saved: true, id: 'lehrer-linke-hand-im-takt', notes: 6 });
    const custom = await store.listCustomScores(env.sql, u.sub);
    expect(custom.find((c) => c.id === ok.id)).toMatchObject({ origin: 'teacher', note: 'Für die schleppende linke Hand.' });
    expect(custom.find((c) => c.id === ok.id)!.score.tempo).toBe(72);
    // the new id is immediately usable in a plan
    const plan = (await callTeacherTool('set_daily_plan', { day: 'today', message: 'Mit der neuen Übung.', items: [{ kind: 'extra', ref_type: 'score', ref_id: ok.id, minutes: 5, instruction: 'Langsam, mit Metronom.' }] }, ctx)) as any;
    expect(plan.blocks[0]).toMatch(/Linke Hand im Takt/);
    // teacher-made exercises do not count as "own piece"
    expect((await store.getMilestones(env.sql, u.sub)).map((m) => m.id)).not.toContain('eigenes-stueck');
  });

  it('rejects unknown tools', async () => {
    await expect(callTeacherTool('bash', { command: 'ls' }, ctx)).rejects.toThrow(/Unknown tool/);
  });
});

describe.skipIf(!hasDb)('teacher HTTP routes with a scripted runner', () => {
  let env: TestEnv;
  const prompts: string[] = [];
  let fail: Error | null = null;
  const runner: TeacherRunner = {
    mode: 'api-key',
    model: 'fake',
    async run(input) {
      prompts.push(input.prompt);
      if (fail) throw fail;
      input.onEvent?.({ type: 'tool', name: 'get_profile' });
      await callTeacherTool('add_teacher_note', { topic: 'Test', content: 'Vom Fake-Lehrer notiert.' }, { sql: env.sql, userId: input.userId, today: input.day });
      input.onEvent?.({ type: 'delta', text: 'Gut ' });
      input.onEvent?.({ type: 'delta', text: 'gemacht.' });
      return { text: 'Gut gemacht.', tools: ['get_profile', 'add_teacher_note', 'get_profile'] };
    },
  };

  beforeAll(async () => {
    env = await setupApp({ teacherMode: 'api-key' }, runner);
  });
  afterAll(async () => {
    await env?.close();
  });

  it('streams a chat answer as SSE and stores both messages', async () => {
    const u = newUser();
    const res = await env.app.inject({ method: 'POST', url: '/api/teacher/run', headers: u.headers, payload: { kind: 'chat', message: 'Wie war ich heute?' } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/event-stream/);
    const events = parseSse(res.body);
    expect(events.map((e) => e.event)).toEqual(['start', 'tool', 'delta', 'delta', 'done']);
    expect(events.at(-1)!.data.message).toMatchObject({ role: 'assistant', content: 'Gut gemacht.', tools: ['get_profile', 'add_teacher_note'], kind: 'chat' });
    const msgs = (await env.app.inject({ method: 'GET', url: '/api/teacher/messages', headers: u.headers })).json().messages;
    expect(msgs.map((m: any) => [m.role, m.content])).toEqual([['user', 'Wie war ich heute?'], ['assistant', 'Gut gemacht.']]);
    expect(prompts.at(-1)).toMatch(/first contact/);
    expect(prompts.at(-1)).toMatch(/write to them in German/);
    expect(prompts.at(-1)).toMatch(/Wie war ich heute\?$/);

    // second turn: the stored conversation is replayed as context (stateless teacher)
    await env.app.inject({ method: 'POST', url: '/api/teacher/run', headers: u.headers, payload: { kind: 'evaluation' } });
    expect(prompts.at(-1)).toMatch(/Learner: Wie war ich heute\?\nTeacher: Gut gemacht\./);
    expect(prompts.at(-1)).toMatch(/give_feedback/);
    expect(prompts.at(-1)).toContain(`, ${today()}.`);

    const notes = (await env.app.inject({ method: 'GET', url: '/api/teacher/notes', headers: u.headers })).json().notes;
    expect(notes).toHaveLength(2);
    expect((await env.app.inject({ method: 'DELETE', url: `/api/teacher/notes/${notes[0].id}`, headers: u.headers })).statusCode).toBe(204);
    expect((await env.app.inject({ method: 'DELETE', url: `/api/teacher/notes/${notes[0].id}`, headers: u.headers })).statusCode).toBe(404);
    expect((await env.app.inject({ method: 'GET', url: '/api/teacher/notes', headers: u.headers })).json().notes).toHaveLength(1);

    expect((await env.app.inject({ method: 'DELETE', url: '/api/teacher/messages', headers: u.headers })).statusCode).toBe(204);
    expect((await env.app.inject({ method: 'GET', url: '/api/teacher/messages', headers: u.headers })).json().messages).toEqual([]);
  });

  it('remembers the weekly review and reports status', async () => {
    const u = newUser();
    await env.app.inject({ method: 'POST', url: '/api/teacher/run', headers: u.headers, payload: { kind: 'weekly' } });
    const state = (await env.app.inject({ method: 'GET', url: '/api/state', headers: u.headers })).json();
    expect(state.stats.lastWeeklyReview).toBe(today());
    expect((await env.app.inject({ method: 'GET', url: '/api/teacher/status', headers: u.headers })).json()).toEqual({ mode: 'api-key', enabled: true, model: 'fake', auto: { reviewsToday: 0, reviewsPerDay: 3, running: false, last: null, retry: null } });
  });

  it('turns failures into friendly error events and keeps no half answer', async () => {
    const u = newUser();
    fail = teacherError('rate_limit');
    const res = await env.app.inject({ method: 'POST', url: '/api/teacher/run', headers: u.headers, payload: { kind: 'chat', message: 'Hallo' } });
    const events = parseSse(res.body);
    expect(events.at(-1)).toMatchObject({ event: 'error', data: { code: 'rate_limit', message: expect.stringContaining('Nutzungslimit') } });
    fail = new Error('boom: secret stack');
    const res2 = await env.app.inject({ method: 'POST', url: '/api/teacher/run', headers: u.headers, payload: { kind: 'chat', message: 'Hallo' } });
    expect(parseSse(res2.body).at(-1)!.data).toMatchObject({ code: 'unavailable' });
    expect(res2.body).not.toMatch(/secret stack/);
    fail = null;
    const msgs = (await env.app.inject({ method: 'GET', url: '/api/teacher/messages', headers: u.headers })).json().messages;
    // the second try repeated the unanswered question: it is stored once
    expect(msgs.map((m: any) => [m.role, m.content])).toEqual([['user', 'Hallo']]);
    expect(parseSse(res2.body)[0]!.data.userMessage.id).toBe(msgs[0].id);
    // the retry that works answers that question; the prompt names it once, as the request
    const res3 = await env.app.inject({ method: 'POST', url: '/api/teacher/run', headers: u.headers, payload: { kind: 'chat', message: 'Hallo' } });
    expect(parseSse(res3.body)[0]!.data.userMessage.id).toBe(msgs[0].id);
    expect(prompts.at(-1)).toMatch(/first contact/);
    expect(prompts.at(-1)).not.toMatch(/Learner: Hallo/);
    // the same question again after an answer is a new message
    await env.app.inject({ method: 'POST', url: '/api/teacher/run', headers: u.headers, payload: { kind: 'chat', message: 'Hallo' } });
    const after = (await env.app.inject({ method: 'GET', url: '/api/teacher/messages', headers: u.headers })).json().messages;
    expect(after.map((m: any) => [m.role, m.content])).toEqual([['user', 'Hallo'], ['assistant', 'Gut gemacht.'], ['user', 'Hallo'], ['assistant', 'Gut gemacht.']]);
    // a different question after a failed one keeps both
    fail = teacherError('timeout');
    await env.app.inject({ method: 'POST', url: '/api/teacher/run', headers: u.headers, payload: { kind: 'chat', message: 'Frage A' } });
    await env.app.inject({ method: 'POST', url: '/api/teacher/run', headers: u.headers, payload: { kind: 'chat', message: 'Frage B' } });
    fail = null;
    const both = (await env.app.inject({ method: 'GET', url: '/api/teacher/messages', headers: u.headers })).json().messages;
    expect(both.slice(-2).map((m: any) => m.content)).toEqual(['Frage A', 'Frage B']);
    expect((await env.app.inject({ method: 'POST', url: '/api/teacher/run', headers: u.headers, payload: { kind: 'chat' } })).statusCode).toBe(400);
  });

  it('builds the prompt from the last messages only', async () => {
    const u = newUser();
    await store.ensureUser(env.sql, u.sub, 'x');
    for (let i = 0; i < 20; i++) await env.sql`INSERT INTO chat_messages (user_id, role, content) VALUES (${u.sub}, ${i % 2 ? 'assistant' : 'user'}, ${'Nachricht ' + i})`;
    const p = await buildTeacherPrompt(env.sql, u.sub, '2026-03-02', 'Frage');
    expect(p).toContain('Today is Monday, 2026-03-02.');
    // no language in the settings, none asked for: the default language
    expect(p).toContain('write to them in English');
    expect(await buildTeacherPrompt(env.sql, u.sub, '2026-03-02', 'Frage', 'de')).toContain('write to them in German');
    expect(p).not.toContain('Nachricht 7\n');
    expect(p).toContain('Learner: Nachricht 8\n');
    expect(p).toContain('Teacher: Nachricht 19');
    expect(p.endsWith('Frage')).toBe(true);
  });
});

describe.skipIf(!hasDb)('API behind a verifying gateway (OIDC_ISSUER set)', () => {
  let env: TestEnv;
  let server: http.Server;
  let issuer: string;
  let key: Awaited<ReturnType<typeof generateKeyPair>>;

  beforeAll(async () => {
    key = await generateKeyPair('ES256');
    const jwk = { ...(await exportJWK(key.publicKey)), kid: 'e1', alg: 'ES256', use: 'sig' };
    server = http.createServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/o/app/.well-known/openid-configuration') return res.end(JSON.stringify({ issuer, jwks_uri: `${issuer}jwks/` }));
      if (req.url === '/o/app/jwks/') return res.end(JSON.stringify({ keys: [jwk] }));
      res.statusCode = 404;
      res.end('{}');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}/o/app/`;
    env = await setupApp({ oidcIssuer: issuer, oidcAudience: 'gateway-oidc', authInsecureDev: true, devUser: 'dev' });
  });
  afterAll(async () => {
    await env?.close();
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('accepts only tokens signed by the issuer', async () => {
    const sub = `oidc-${crypto.randomUUID()}`;
    const good = await new SignJWT({ sub, preferred_username: 'alex' }).setProtectedHeader({ alg: 'ES256', kid: 'e1' }).setIssuer(issuer).setAudience('gateway-oidc').setExpirationTime('5m').sign(key.privateKey);
    const ok = await env.app.inject({ method: 'GET', url: '/api/state', headers: { authorization: `Bearer ${good}` } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user).toMatchObject({ id: sub, name: 'alex' });

    const unsigned = newUser();
    expect((await env.app.inject({ method: 'GET', url: '/api/state', headers: unsigned.headers })).statusCode).toBe(401);
    expect((await env.app.inject({ method: 'GET', url: '/api/state' })).statusCode).toBe(401);
    const expired = await new SignJWT({ sub }).setProtectedHeader({ alg: 'ES256', kid: 'e1' }).setIssuer(issuer).setAudience('gateway-oidc').setExpirationTime(Math.floor(Date.now() / 1000) - 3600).sign(key.privateKey);
    expect((await env.app.inject({ method: 'GET', url: '/api/state', headers: { authorization: `Bearer ${expired}` } })).statusCode).toBe(401);
    expect((await env.app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
  });
});
