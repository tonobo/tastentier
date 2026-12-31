// The adaptive layer against PostgreSQL: learner profile from recorded practice, plan directives from rules
// and teacher, teacher write tools, background jobs with an injected (scripted) model and a movable clock.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hasDb, learnPayload, newUser, playPayload, setupApp, today, type TestEnv } from '../helpers';
import * as adaptive from '../../src/server/adaptive';
import * as store from '../../src/server/store';
import { teacherError, toolContext, type TeacherRunInput, type TeacherRunner } from '../../src/server/teacher/agent';
import { MAX_TEACHER_DIRECTIVES } from '../../src/server/teacher/directives';
import { createStubRunner } from '../../src/server/teacher/stub';
import { callTeacherTool, ToolInputError, type ToolContext } from '../../src/server/teacher/tools';
import { addDays, weekStart } from '../../src/shared/dates';
import { LESSONS, UNITS } from '../../src/shared/curriculum';
import { PROFILE_VERSION } from '../../src/shared/learner';

const lessonsUpTo = (unitN: number) => UNITS.filter((u) => u.n <= unitN).flatMap((u) => u.lessons.map((l) => l.id));

describe.skipIf(!hasDb)('adaptive layer', () => {
  let env: TestEnv;
  let script: (input: TeacherRunInput, ctx: ToolContext) => Promise<string>;
  const runs: TeacherRunInput[] = [];
  const runner: TeacherRunner = {
    mode: 'api-key',
    model: 'fake',
    async run(input) {
      runs.push(input);
      const text = await script(input, toolContext(env.sql, input));
      return { text, tools: ['get_learner_profile', 'give_feedback'], turns: 3, costUsd: 0.01 };
    },
  };
  const get = async (u: ReturnType<typeof newUser>, url: string) => (await env.app.inject({ method: 'GET', url: `/api${url}`, headers: u.headers })).json();
  const post = (u: ReturnType<typeof newUser>, url: string, payload?: unknown) => env.app.inject({ method: 'POST', url: `/api${url}`, headers: u.headers, payload: payload as never });
  /** The learner has chosen a language (the web app saves the browser's on first load): jobs and teacher tools, which have no request, write in it. */
  const speaks = (u: ReturnType<typeof newUser>, language: 'de' | 'en', app = env.app) => app.inject({ method: 'PUT', url: '/api/settings', headers: u.headers, payload: { language } });
  const completeLessons = async (u: ReturnType<typeof newUser>, ids: string[]) => {
    await store.ensureUser(env.sql, u.sub, 'x');
    await speaks(u, 'de');
    for (const id of ids) await env.sql`INSERT INTO lesson_progress (user_id, lesson_id, completed_at, opened_at) VALUES (${u.sub}, ${id}, now(), now()) ON CONFLICT DO NOTHING`;
  };
  /** "Hänschen klein": the left hand comes in far too early in measure 3 – in every run. */
  const sloppy = (over: Record<string, unknown> = {}) => ({ ...playPayload('u4-haenschen', { tempoPct: 60, offsetMs: (n) => (n.hand === 'L' && n.measure === 2 ? -320 : 0) }), durationMs: 120_000, ...over });
  const practise = async (u: ReturnType<typeof newUser>, runsCount = 4, language: 'de' | 'en' = 'de') => {
    await speaks(u, language);
    await post(u, '/attempts', learnPayload('u4-haenschen'));
    for (let i = 0; i < runsCount; i++) expect((await post(u, '/attempts', sloppy())).statusCode).toBe(200);
  };
  const later = (minutes: number) => env.app.jobs.setClock(() => new Date(Date.now() + minutes * 60_000));
  /** One scheduler pass; returns how many reviews it ran for this user (other users of the test database may be due as well). */
  const tickFor = async (u: ReturnType<typeof newUser>) => {
    const count = async () => (await env.sql`SELECT count(*)::int AS n FROM teacher_jobs WHERE user_id = ${u.sub} AND kind = 'session' AND status IN ('done', 'failed')`)[0].n as number;
    const before = await count();
    await env.app.jobs.tick();
    return (await count()) - before;
  };

  beforeAll(async () => {
    env = await setupApp({ teacherMode: 'api-key' }, runner);
  });
  afterAll(async () => {
    await env?.close();
  });
  beforeEach(() => {
    runs.length = 0;
    env.app.jobs.setClock(() => new Date());
    script = async (input, ctx) => {
      await callTeacherTool('give_feedback', {
        title: 'Takt 3 braucht die linke Hand allein', body: 'Vier Durchläufe bei 60 %, in jedem kam die linke Hand in Takt 3 zu früh. Beim nächsten Mal zuerst Takt 3 links allein, laut zählen.',
        tips: [{ text: 'Linke Hand, Takt 3 zuerst allein und laut mitzählen.', score_id: 'u4-haenschen', from_measure: 3, hand: 'left' }], question: 'Ist die linke Hand dabei locker?',
      }, ctx);
      await callTeacherTool('add_teacher_note', { topic: 'Timing links', content: 'Linke Hand kommt in Hänschen klein, Takt 3, wiederholt zu früh.' }, ctx);
      return `Erledigt (${input.feedbackKind}).`;
    };
  });

  describe('learner profile and rule directives', () => {
    const u = newUser('lerner');
    beforeAll(async () => {
      await completeLessons(u, lessonsUpTo(3));
      await practise(u);
    });

    it('computes the profile from the recorded attempts and stores one snapshot per day', async () => {
      const { profile, history } = await get(u, '/learner/profile');
      expect(profile.version).toBe(PROFILE_VERSION);
      expect(profile.weakSpots.measures[0]).toMatchObject({ scoreId: 'u4-haenschen', label: 'Takt 3', hand: 'L', nature: 'early', notes: 4, errors: 4, errorRate: 1, attempts: 4, days: 1, playedFrom: 2, playedTo: 2 });
      expect(profile.skills.find((s: any) => s.id === 'timing-L')).toMatchObject({ n: 4 });
      expect(profile.skills.find((s: any) => s.id === 'coordination').detail).toMatch(/Mit beiden Händen 0 % der 4 Durchläufe sauber/);
      expect(profile.pieces[0]).toMatchObject({ scoreId: 'u4-haenschen', runs: 4, cleanRuns: 0, insecure: true });
      expect(profile.weakSpots.errorTendencies[0]).toMatchObject({ cls: 'early', count: 4 });
      expect(history).toHaveLength(1);
      expect(history[0].scores['timing-L']).toBe(profile.skills.find((s: any) => s.id === 'timing-L').score);
      // asking again reuses the snapshot; new practice recomputes it
      const [{ computed_at: first }] = await env.sql`SELECT computed_at FROM learner_profiles WHERE user_id = ${u.sub}`;
      await get(u, '/learner/profile');
      const [{ computed_at: second, n }] = await env.sql`SELECT max(computed_at) AS computed_at, count(*)::int AS n FROM learner_profiles WHERE user_id = ${u.sub}`;
      expect(n).toBe(1);
      expect(new Date(second).getTime()).toBe(new Date(first).getTime());
      await post(u, '/attempts', sloppy());
      const again = await get(u, '/learner/profile');
      expect(again.profile.weakSpots.measures[0]).toMatchObject({ errors: 5, attempts: 5 });
      expect((await env.sql`SELECT count(*)::int AS n FROM learner_profiles WHERE user_id = ${u.sub}`)[0].n).toBe(1);
    });

    it('the next day\'s plan loops the problem measure with the left hand and says why', async () => {
      const tomorrow = addDays(today(), 1);
      const plan = await get(u, `/plan?day=${tomorrow}`);
      expect(plan.source).toBe('auto');
      const piece = plan.items.find((i: any) => i.kind === 'piece');
      expect(piece).toMatchObject({ ref: { type: 'score', id: 'u4-haenschen' }, fromMeasure: 2, toMeasure: 2, hands: 'L' });
      expect(piece.reason).toBe('Takt 3 in „Hänschen klein (1. Teil)“: zuletzt 5 von 5 Tönen daneben (die Töne kommen zu früh) – heute zuerst diese Stelle als Schleife mit der linken Hand allein.');
      expect(piece.instruction).toMatch(/^Nur Takt 3, linke Hand: in der Schleife/);
      // the rule directive is stored where the learner can see and lift it
      const { directives } = await get(u, `/directives?day=${tomorrow}`);
      expect(directives.filter((d: any) => d.source === 'rules').map((d: any) => [d.kind, d.title, d.status])).toContainEqual(['focus', 'Hänschen klein (1. Teil)', 'active']);
      // generating again neither duplicates nor replaces it
      await post(u, `/plan/regenerate?day=${tomorrow}`);
      const rows = await env.sql`SELECT status FROM teacher_directives WHERE user_id = ${u.sub} AND kind = 'focus'`;
      expect(rows.map((r) => r.status)).toEqual(['active']);
    });

    it('a rule directive the learner lifts stays away, and the untouched plan is rebuilt without it', async () => {
      const tomorrow = addDays(today(), 1);
      const { directives } = await get(u, `/directives?day=${tomorrow}`);
      const focus = directives.find((d: any) => d.kind === 'focus');
      expect((await env.app.inject({ method: 'DELETE', url: `/api/directives/${focus.id}?day=${tomorrow}`, headers: u.headers })).statusCode).toBe(204);
      expect((await env.app.inject({ method: 'DELETE', url: `/api/directives/${focus.id}`, headers: u.headers })).statusCode).toBe(404);
      const plan = await get(u, `/plan?day=${tomorrow}`);
      const piece = plan.items.find((i: any) => i.kind === 'piece');
      expect(piece.ref.id).toBe('u4-haenschen');
      expect(piece.fromMeasure).toBeUndefined();
      await post(u, `/plan/regenerate?day=${tomorrow}`);
      expect((await get(u, `/directives?day=${tomorrow}`)).directives.some((d: any) => d.kind === 'focus')).toBe(false);
      // another user's directive cannot be lifted
      const other = newUser('fremd');
      await store.ensureUser(env.sql, other.sub, 'x');
      const [mine] = await env.sql`SELECT id FROM teacher_directives WHERE user_id = ${u.sub} AND status = 'active' LIMIT 1`;
      if (mine) expect((await env.app.inject({ method: 'DELETE', url: `/api/directives/${mine.id}`, headers: other.headers })).statusCode).toBe(404);
    });

    it('gives the practice page a tip for the piece and the trainers their bias', async () => {
      await post(u, '/drills', {
        clientId: crypto.randomUUID(), kind: 'noten', durationMs: 60_000, total: 8, correct: 4,
        reviews: [
          ...[0, 1, 2, 3].map(() => ({ cardId: 'r:t:65', correct: false, rtMs: 3000, answered: 64 })), ...[0, 1, 2, 3].map(() => ({ cardId: 'r:t:60', correct: true, rtMs: 1200 })),
        ],
      });
      const coach = await get(u, '/learner/coach');
      expect(coach.tips).toEqual([expect.objectContaining({ scoreId: 'u4-haenschen', source: 'auto', measures: [3, 3], hands: 'L', text: expect.stringMatching(/^Linke Hand, Takt 3 zuerst allein in der Schleife/) })]);
      expect(coach.bias.sightread.focusNotes).toEqual([65]);
      expect(coach.bias.sightread.reason).toMatch(/mehr f¹/);
      expect(coach.bias.reading.focusCards).toEqual(['r:t:65']);
      expect(coach.bias.ear.focusNotes).toEqual([65]);
    });
  });

  describe('teacher tools: directives and feedback', () => {
    const u = newUser('vorgaben');
    let ctx: ToolContext;
    beforeAll(async () => {
      await completeLessons(u, lessonsUpTo(3));
      await practise(u);
      ctx = { sql: env.sql, userId: u.sub, today: today() };
    });

    it('get_learner_profile is one compact briefing: skills, problem spots, directives, feedback', async () => {
      const b = (await callTeacherTool('get_learner_profile', {}, ctx)) as any;
      // keys and fixed values are English (for the model); what the learner reads in the app is quoted in the learner's language
      expect(b.profile.problem_spots[0]).toMatchObject({ piece: 'Hänschen klein (1. Teil)', piece_id: 'u4-haenschen', spot: 'Takt 3', bars: [3, 3], hand: 'left', errors: 4, notes: 4, nature: 'too early' });
      expect(b.profile.skills.find((k: any) => k.skill === 'Timing linke Hand')).toMatchObject({ area: 'Rhythmus und Timing', evidence: expect.stringMatching(/Streuung \d+ ms/) });
      expect(b.profile.no_data_yet).toContain('Blattspiel');
      expect(b.profile.pace).toMatchObject({ insecure_pieces: 1, runs_14_days: 4 });
      expect(b.range).toEqual({ right: 'c¹–g¹', left: 'c–g' });
      // the briefing names the learner, their language and the instrument – nothing about them is built into the prompt
      expect(b.instrument).toMatchObject({ keys: 88, touch_sensitive: expect.any(String) });
      expect(b.learner).toMatchObject({ goals: expect.any(String), language: expect.stringMatching(/^German \(de\)/), note_naming: expect.stringMatching(/^German/) });
      expect(b.drills_unlocked).toEqual(expect.arrayContaining(['noten', 'rhythmus', 'blattspiel']));
      expect(b.drills_unlocked).not.toContain('gehoer-unbekannt');
      expect(b.active_directives).toEqual([]);
      expect(JSON.stringify(b).length).toBeLessThan(7000);
    });

    it('get_recent_attempts carries the signals for steering: history, clean rate per tempo, first run per day, plan adherence', async () => {
      await get(u, '/plan');
      const r = (await callTeacherTool('get_recent_attempts', { days: 1 }, ctx)) as any;
      expect(r.history_last_attempts).toHaveLength(5);
      expect(r.history_last_attempts[0]).toMatchObject({ piece: 'Hänschen klein (1. Teil)', mode: 'play', scope: 'full', tempo_percent: 60, clean: false, aids: [] });
      expect(r.history_last_attempts[0].timing_spread_ms).toBeGreaterThan(50);
      expect(r.history_last_attempts.at(-1)).toMatchObject({ mode: 'learn' });
      expect(r.pieces[0].clean_rate_per_tempo).toEqual([{ tempo_percent: 60, runs: 4, clean: 0 }]);
      expect(r.pieces[0].first_run_per_day).toEqual([{ day: today(), tempo_percent: 60, clean: false, notes_correct: expect.any(Number) }]);
      expect(r.plan_adherence_7_days).toEqual([expect.objectContaining({ day: today(), by: 'automatic', done: 0 })]);
      const stats = (await callTeacherTool('get_reading_stats', {}, ctx)) as any;
      expect(stats).toMatchObject({ intervals_and_chords: [], ear_training: [], sight_reading: { lines: [], often_missed_notes: [] } });
      expect(stats.rhythm_trainer).toMatchObject({ per_level: [], per_note_value_in_quarter_notes: [] });
    });

    it('set_focus validates piece and measures, wins over the rule and shows on the plan with its reason', async () => {
      await expect(callTeacherTool('set_focus', { score_id: 'erfunden', reason: 'Dieses Stück gibt es nicht.' }, ctx)).rejects.toThrow(/Unknown piece "erfunden"/);
      await expect(callTeacherTool('set_focus', { score_id: 'u4-haenschen', from_measure: 7, to_measure: 12, reason: 'Die Takte gibt es nicht.' }, ctx)).rejects.toThrow(/Invalid bars 7–12: "Hänschen klein \(1\. Teil\)" has the bars 1 to 8/);
      await expect(callTeacherTool('set_focus', { score_id: 'u4-haenschen', from_measure: 1, reason: 'kurz' }, ctx)).rejects.toThrow(/Invalid arguments/);
      await expect(callTeacherTool('set_focus', { score_id: 'u4-haenschen', from_measure: 1, reason: 'Zu lang gültig, das geht nicht.', days: 30 }, ctx)).rejects.toThrow(/Invalid arguments/);
      const res = (await callTeacherTool('set_focus', { score_id: 'u4-haenschen', from_measure: 5, to_measure: 6, hand: 'right', reason: 'In Takt 5–6 stolperst du beim Lagenwechsel – erst rechts allein.', days: 5 }, ctx)) as any;
      expect(res).toMatchObject({ saved: true, valid_until: addDays(today(), 4), effect: expect.stringContaining('plan was rebuilt') });
      const plan = await get(u, '/plan');
      const piece = plan.items.find((i: any) => i.kind === 'piece');
      expect(piece).toMatchObject({ ref: { id: 'u4-haenschen' }, fromMeasure: 4, toMeasure: 5, hands: 'R', reason: 'Vorgabe des Lehrers: In Takt 5–6 stolperst du beim Lagenwechsel – erst rechts allein.' });
      // a second focus replaces the first; once a block is ticked the plan of the day is left alone
      await env.app.inject({ method: 'PUT', url: `/api/plan/items/${plan.items[0].id}`, headers: u.headers, payload: { done: true } });
      const second = (await callTeacherTool('set_focus', { score_id: 'u4-haenschen', from_measure: 3, hand: 'left', reason: 'Takt 3: Die linke Hand kommt in 4 von 4 Durchläufen zu früh.' }, ctx)) as any;
      expect(second.effect).toMatch(/from the next automatically created plan/);
      expect((await get(u, '/plan')).items.find((i: any) => i.kind === 'piece').fromMeasure).toBe(4);
      const rows = await env.sql`SELECT status, payload FROM teacher_directives WHERE user_id = ${u.sub} AND source = 'teacher' AND kind = 'focus' ORDER BY id`;
      expect(rows.map((r) => r.status)).toEqual(['replaced', 'active']);
      expect(rows[1].payload).toMatchObject({ scoreId: 'u4-haenschen', measures: [2, 2], measureLabel: 'Takt 3', hands: 'L' });
      const tomorrow = await get(u, `/plan?day=${addDays(today(), 1)}`);
      expect(tomorrow.items.find((i: any) => i.kind === 'piece')).toMatchObject({ fromMeasure: 2, toMeasure: 2, hands: 'L', reason: expect.stringMatching(/^Vorgabe des Lehrers: Takt 3/) });
    });

    it('set_learn_mode keeps a piece in learn mode in every plan while it holds', async () => {
      const v = newUser('lernmodus');
      await completeLessons(v, lessonsUpTo(3));
      await post(v, '/attempts', learnPayload('u4-haenschen'));
      const vctx = { ...ctx, userId: v.sub };
      const res = (await callTeacherTool('set_learn_mode', { score_id: 'u4-haenschen', reason: 'Zuerst ohne Metronom, wie besprochen.', days: 7 }, vctx)) as any;
      expect(res).toMatchObject({ saved: true, valid_until: addDays(today(), 6) });
      for (const day of [addDays(today(), 1), addDays(today(), 4)]) {
        const block = (await get(v, `/plan?day=${day}`)).items.find((i: any) => i.ref.id === 'u4-haenschen');
        expect(block).toMatchObject({ mode: 'learn', reason: expect.stringContaining('Vorgabe des Lehrers: Zuerst ohne Metronom, wie besprochen.') });
        expect(block.tempoPct).toBeUndefined();
      }
      const { directives } = await get(v, '/directives');
      expect(directives.find((d: any) => d.kind === 'learnOnly')).toMatchObject({ source: 'teacher', title: 'Hänschen klein (1. Teil)' });
      await expect(callTeacherTool('set_learn_mode', { score_id: 'erfunden', reason: 'Dieses Stück gibt es nicht.' }, vctx)).rejects.toThrow(/Unknown piece/);
    });

    it('set_tempo_target, set_pace and pause_new steer the plan; directives expire by themselves', async () => {
      await callTeacherTool('set_tempo_target', { score_id: 'u4-haenschen', tempo_pct: 50, reason: 'Bei 60 % war kein Durchlauf sauber – eine Woche bei 50 %.', days: 2 }, ctx);
      await callTeacherTool('set_pace', { pace: 'slower', reason: 'Erst Hänschen klein festigen, dann Neues.' }, ctx);
      await callTeacherTool('pause_new', { reason: 'Diese Woche nichts Neues: Die linke Hand braucht Zeit.', days: 2 }, ctx);
      await callTeacherTool('revoke_directive', { id: Number((await env.sql`SELECT id FROM teacher_directives WHERE user_id = ${u.sub} AND kind = 'focus' AND status = 'active' AND source = 'teacher'`)[0].id) }, ctx);
      const day2 = addDays(today(), 1);
      await post(u, `/plan/regenerate?day=${day2}`);
      const plan = await get(u, `/plan?day=${day2}`);
      const piece = plan.items.find((i: any) => i.kind === 'piece');
      expect(piece).toMatchObject({ tempoPct: 50, mode: 'play' });
      expect(piece.reason).toMatch(/Vorgabe des Lehrers: Bei 60 % war kein Durchlauf sauber/);
      expect(plan.items.some((i: any) => i.kind === 'new')).toBe(false);
      expect(plan.notes).toContain('Vorgabe des Lehrers: Diese Woche nichts Neues: Die linke Hand braucht Zeit.');
      const b = (await callTeacherTool('get_learner_profile', {}, ctx)) as any;
      expect(b.active_directives.filter((v: any) => v.by === 'teacher').map((v: any) => v.kind).sort()).toEqual(['pace on the learning path', 'pause for new material', 'tempo target']);
      // three days later the two-day directives are gone, the pace (seven days) still holds
      const { directives, ended } = await get(u, `/directives?day=${addDays(today(), 1)}`);
      expect(directives.filter((d: any) => d.source === 'teacher')).toHaveLength(3);
      expect(ended.map((d: any) => d.status)).toEqual(expect.arrayContaining(['revoked']));
      const inAWeek = { ...ctx, today: addDays(today(), 3) };
      const later = (await callTeacherTool('get_learner_profile', {}, inAWeek)) as any;
      expect(later.active_directives.filter((v: any) => v.by === 'teacher').map((v: any) => v.kind)).toEqual(['pace on the learning path']);
      await expect(callTeacherTool('revoke_directive', { id: 99999999 }, ctx)).rejects.toThrow(/No active directive/);
    });

    it('prescribe_drill respects the gating, carries generator bias and is bounded in number', async () => {
      await expect(callTeacherTool('prescribe_drill', { drill: 'gehoer', reason: 'Das Gehör soll mitwachsen, bitte.' }, { ...ctx, userId: newUserWithout() })).rejects.toThrow(ToolInputError);
      // "Dur oder Moll" is far away, but the ear trainer itself opens in unit 2; chords are locked for this learner
      await expect(callTeacherTool('prescribe_drill', { drill: 'blattspiel', reason: 'Achtel lesen üben, bitte.', rhythm_family: 'achtel' }, ctx)).rejects.toThrow(/has not learned the pattern family ".+" \(achtel\) yet/);
      const res = (await callTeacherTool('prescribe_drill', { drill: 'blattspiel', reason: 'f¹ und g¹ verwechselst du noch – lies sie in neuen Zeilen.', focus_notes: [65, 67] }, { ...ctx, today: addDays(today(), 5) })) as any;
      expect(res.saved).toBe(true);
      const coach = await get(u, `/learner/coach?day=${addDays(today(), 1)}`);
      expect(coach.bias.sightread).toMatchObject({ focusNotes: [65, 67], reason: 'Vorgabe des Lehrers: f¹ und g¹ verwechselst du noch – lies sie in neuen Zeilen.' });
      const [row] = await env.sql`SELECT created_on, expires_on FROM teacher_directives WHERE user_id = ${u.sub} AND kind = 'drill' AND status = 'active'`;
      expect(row.expires_on).toBe(addDays(row.created_on, 2));
      // not more than six teacher directives at a time
      const many = newUser('viele');
      await completeLessons(many, lessonsUpTo(3));
      const mctx = { ...ctx, userId: many.sub };
      for (const id of ['u2-lamm', 'u2-freude', 'u3-mondschein', 'u2-fuenfton', 'u2-treppauf', 'u4-haenschen'].slice(0, MAX_TEACHER_DIRECTIVES)) {
        await callTeacherTool('set_tempo_target', { score_id: id, tempo_pct: 60, reason: 'Langsam beginnen, bis es sitzt.' }, mctx);
      }
      await expect(callTeacherTool('pause_new', { reason: 'Jetzt ist es aber genug an Vorgaben.' }, mctx)).rejects.toThrow(/6 directives/);
      // the same target again replaces instead of adding
      await expect(callTeacherTool('set_tempo_target', { score_id: 'u2-lamm', tempo_pct: 70, reason: 'Doch etwas schneller, es läuft.' }, mctx)).resolves.toMatchObject({ saved: true });
    });

    function newUserWithout(): string {
      // a learner who has completed nothing: every trainer is locked
      const fresh = newUser('neu');
      void store.ensureUser(env.sql, fresh.sub, 'x');
      return fresh.sub;
    }

    it('give_feedback stores what the learner reads on the start page; a tip is tied to its piece', async () => {
      await expect(callTeacherTool('give_feedback', { title: 'Tipp', body: 'Ein Tipp zu einem Stück, das es gar nicht gibt, hier.', tips: [{ text: 'Spiel dieses Stück langsam.', score_id: 'erfunden' }] }, ctx)).rejects.toThrow(/Unknown piece/);
      const r = (await callTeacherTool('give_feedback', {
        title: 'Die linke Hand eilt', body: 'In allen vier Durchläufen von Hänschen klein kam die linke Hand in Takt 3 rund 320 ms zu früh.',
        tips: [{ text: 'Takt 3 links allein, laut „eins – zwei“ zählen.', score_id: 'u4-haenschen', from_measure: 3, hand: 'left' }], question: 'Spürst du Spannung im linken Unterarm?',
      }, ctx)) as any;
      expect(r).toMatchObject({ saved: true, kind: 'session', tips: 1 });
      const latest = await get(u, '/feedback/latest');
      expect(latest.feedback).toMatchObject({ kind: 'session', source: 'teacher', title: 'Die linke Hand eilt', day: today(), seenAt: null, question: 'Spürst du Spannung im linken Unterarm?' });
      expect(latest.feedback.tips).toEqual([{ text: 'Takt 3 links allein, laut „eins – zwei“ zählen.', scoreId: 'u4-haenschen', measures: [3, 3], played: [3, 3], hands: 'L' }]);
      // the teacher's tip wins over the rule tip on the practice page
      expect((await get(u, '/learner/coach')).tips[0]).toMatchObject({ scoreId: 'u4-haenschen', source: 'teacher', text: 'Takt 3 links allein, laut „eins – zwei“ zählen.' });
      expect((await post(u, `/feedback/${latest.feedback.id}/seen`)).statusCode).toBe(204);
      expect((await get(u, '/feedback/latest')).feedback).toBeNull();
      expect((await get(u, '/feedback')).feedback).toHaveLength(1);
      expect((await post(u, '/feedback/99999999/seen')).statusCode).toBe(404);
      // the chat knows what the learner was asked
      const { buildTeacherPrompt } = await import('../../src/server/teacher/routes');
      expect(await buildTeacherPrompt(env.sql, u.sub, today(), 'Ja, der Unterarm ist fest.')).toMatch(/Your last feedback on the start page .*"Die linke Hand eilt" – with the question to the learner: "Spürst du Spannung im linken Unterarm\?"/);
    });
  });

  describe('automatic session review', () => {
    it('reviews a session once it has been idle long enough – once per session, with the teacher\'s feedback, notes and directives', async () => {
      const u = newUser('session');
      await completeLessons(u, lessonsUpTo(3));
      await practise(u);
      // still practising: nothing happens
      expect(await tickFor(u)).toBe(0);
      later(10);
      expect(await tickFor(u)).toBe(0);
      later(21);
      runs.length = 0;
      expect(await tickFor(u)).toBe(1);
      expect(runs.filter((r) => r.userId === u.sub)).toHaveLength(1);
      const run = runs.find((r) => r.userId === u.sub)!;
      expect(run).toMatchObject({ userId: u.sub, day: today(), maxTurns: 8, feedbackKind: 'session' });
      // the prompt carries the digest, the profile and tomorrow's rule directives – compact
      const data = JSON.parse(/<data>\n(.*)\n<\/data>/s.exec(run.prompt)![1]);
      expect(data.session).toMatchObject({ day: today(), minutes: 9, plan: null });
      expect(data.session.pieces[0]).toMatchObject({ scoreId: 'u4-haenschen', learnRuns: 1, fullRuns: 4, cleanRuns: 0, tempoMax: 60 });
      expect(data.session.spots[0]).toMatchObject({ label: 'Takt 3', hand: 'L', nature: 'early', errors: 4 });
      expect(data.profile.problem_spots[0].spot).toBe('Takt 3');
      expect(data.automatic_rules_tomorrow.map((r: any) => r.kind)).toContain('focus');
      // the job runs in the learner's language and says so
      expect(run.lang).toBe('de');
      expect(run.prompt).toMatch(/Write everything the learner will read in German/);
      expect(run.prompt.length).toBeLessThan(9000);
      const fb = (await get(u, '/feedback/latest')).feedback;
      expect(fb).toMatchObject({ kind: 'session', source: 'teacher', title: 'Takt 3 braucht die linke Hand allein', question: 'Ist die linke Hand dabei locker?' });
      expect((await get(u, '/teacher/notes')).notes.map((n: any) => n.topic)).toEqual(['Timing links']);
      const [job] = await env.sql`SELECT status, source, turns, trigger, tools FROM teacher_jobs WHERE user_id = ${u.sub}`;
      expect(job).toMatchObject({ status: 'done', source: 'teacher', turns: 3, trigger: 'idle' });
      expect((await get(u, '/teacher/status')).auto).toMatchObject({ reviewsToday: 1, reviewsPerDay: 3, running: false, last: { kind: 'session', status: 'done', source: 'teacher', errorCode: null } });
      // the same session is never reviewed twice
      later(60);
      expect(await tickFor(u)).toBe(0);
      expect(runs.filter((r) => r.userId === u.sub)).toHaveLength(1);
    });

    it('needs five minutes of practice, respects the switch in the settings and the limit of three per day', async () => {
      const short = newUser('kurz');
      await post(short, '/attempts', { ...playPayload('u2-lamm', { tempoPct: 60 }), durationMs: 90_000 });
      const off = newUser('aus');
      await env.app.inject({ method: 'PUT', url: '/api/settings', headers: off.headers, payload: { autoReview: false } });
      await practise(off);
      later(25);
      await env.app.jobs.tick();
      expect(runs.map((r) => r.userId)).not.toContain(short.sub);
      expect(runs.map((r) => r.userId)).not.toContain(off.sub);
      expect((await get(short, '/feedback')).feedback).toEqual([]);

      // three sessions on one day are reviewed, the fourth is not
      const busy = newUser('fleissig');
      const sessionAt = async (minutesAgo: number) => {
        const res = await post(busy, '/attempts', sloppy({ durationMs: 400_000 }));
        await env.sql`UPDATE attempts SET created_at = now() - ${minutesAgo} * interval '1 minute' WHERE id = ${res.json().attemptId}`;
      };
      for (const [i, ago] of [300, 200, 100, 0].entries()) {
        await sessionAt(ago);
        env.app.jobs.setClock(() => new Date(Date.now() - (ago - 30) * 60_000));
        expect(await tickFor(busy), `session ${i + 1}`).toBe(i < 3 ? 1 : 0);
      }
      expect(runs.filter((r) => r.userId === busy.sub)).toHaveLength(3);
      expect((await get(busy, '/teacher/status')).auto).toMatchObject({ reviewsToday: 3 });
      // "Fertig für heute" is bound by the same limit
      expect((await post(busy, '/session/end')).json()).toEqual({ status: 'limit' });
    });

    it('"Fertig für heute" reviews the running session at once', async () => {
      const u = newUser('fertig');
      expect((await post(u, '/session/end')).json()).toEqual({ status: 'nothing' });
      await practise(u, 2);
      expect((await post(u, '/session/end')).json()).toEqual({ status: 'started' });
      await env.app.jobs.idle();
      expect(runs.at(-1)).toMatchObject({ userId: u.sub, feedbackKind: 'session' });
      const again = (await post(u, '/session/end')).json();
      expect(again.status).toBe('exists');
      expect(again.feedback).toMatchObject({ title: 'Takt 3 braucht die linke Hand allein' });
      const [job] = await env.sql`SELECT trigger FROM teacher_jobs WHERE user_id = ${u.sub}`;
      expect(job.trigger).toBe('explicit');
      // the idle scheduler does not review it a second time
      later(30);
      expect(await tickFor(u)).toBe(0);
    });

    it('a plain answer without give_feedback is kept as the feedback', async () => {
      const u = newUser('plain');
      await practise(u, 2);
      script = async () => 'In Takt 3 kam die linke Hand zweimal zu früh. Morgen zuerst diese Stelle.';
      await post(u, '/session/end');
      await env.app.jobs.idle();
      expect((await get(u, '/feedback/latest')).feedback).toMatchObject({ source: 'teacher', title: 'Rückblick auf deine Session', body: 'In Takt 3 kam die linke Hand zweimal zu früh. Morgen zuerst diese Stelle.', tips: [] });
    });

    it('falls back to the rule-based feedback after a hard failure – and leaves the model alone for a while', async () => {
      const u = newUser('fehler');
      await completeLessons(u, lessonsUpTo(3));
      await practise(u);
      script = async (_input, ctx) => {
        await callTeacherTool('give_feedback', { title: 'Halb fertig', body: 'Dieser Text stammt aus einem Lauf, der danach abgebrochen ist.' }, ctx);
        throw teacherError('auth');
      };
      later(25);
      expect(await tickFor(u)).toBe(1);
      const fb = (await get(u, '/feedback')).feedback;
      expect(fb).toHaveLength(1);
      expect(fb[0]).toMatchObject({ kind: 'session', source: 'auto', title: 'Rückblick auf deine Session' });
      expect(fb[0].body).toMatch(/^Heute 9 Minuten geübt: „Hänschen klein \(1\. Teil\)“ \(1 Durchgang im Lernmodus, 4 ganze Durchläufe mit Metronom bei 60 %, davon 0 sauber\)\./);
      expect(fb[0].body).toMatch(/\*\*Die wichtigste Baustelle:\*\* Takt 3 in „Hänschen klein \(1\. Teil\)“, linke Hand – 4 von 4 Tönen daneben, meist zu früh\./);
      expect(fb[0].body).toMatch(/\*\*Zum Schluss:\*\* /);
      expect(fb[0].tips[0]).toMatchObject({ scoreId: 'u4-haenschen', measures: [3, 3], hands: 'L' });
      // an auth failure is not retried
      expect((await get(u, '/teacher/status')).auto).toMatchObject({ retry: null, last: { status: 'failed', source: 'auto', errorCode: 'auth', attempts: 1, nextRunAt: null, message: expect.stringContaining('nicht anmelden') } });
      // an hour later the model is not tried again: the next session gets the rules straight away
      const before = runs.filter((r) => r.userId === u.sub).length;
      const res = await post(u, '/attempts', sloppy({ durationMs: 400_000 }));
      await env.sql`UPDATE attempts SET created_at = now() + interval '60 minutes' WHERE id = ${res.json().attemptId}`;
      later(85);
      script = async () => 'Der Lehrer antwortet wieder.';
      expect(await tickFor(u)).toBe(1);
      expect(runs.filter((r) => r.userId === u.sub).length).toBe(before);
      expect((await get(u, '/feedback')).feedback.map((f: any) => f.source)).toEqual(['auto', 'auto']);
    });

    it('waits for the usage limit instead of falling back – and other jobs of the learner wait as well', async () => {
      const u = newUser('limit');
      await completeLessons(u, lessonsUpTo(3));
      await practise(u);
      script = async () => {
        throw teacherError('rate_limit');
      };
      later(25);
      expect(await tickFor(u)).toBe(0);
      // nothing from the rules yet: the teacher will try again in an hour
      expect((await get(u, '/feedback')).feedback).toEqual([]);
      const status = (await get(u, '/teacher/status')).auto;
      expect(status.last).toMatchObject({ kind: 'session', status: 'retry', errorCode: 'rate_limit', attempts: 1, maxAttempts: 3, message: expect.stringContaining('Nutzungslimit') });
      expect(Date.parse(status.last.nextRunAt) - Date.now()).toBeGreaterThan(84 * 60_000);
      expect(status.retry).toMatchObject({ kind: 'session', errorCode: 'rate_limit', interim: false });
      // a second session in the meantime does not hit the limit again either: it waits without a run
      const res = await post(u, '/attempts', sloppy({ durationMs: 400_000 }));
      await env.sql`UPDATE attempts SET created_at = now() + interval '30 minutes' WHERE id = ${res.json().attemptId}`;
      const before = runs.filter((r) => r.userId === u.sub).length;
      later(55);
      await env.app.jobs.tick();
      expect(runs.filter((r) => r.userId === u.sub).length).toBe(before);
      expect((await env.sql`SELECT status, attempts FROM teacher_jobs WHERE user_id = ${u.sub} ORDER BY id`).map((j) => [j.status, j.attempts])).toEqual([['retry', 1], ['retry', 0]]);
      // an hour after the limit both are written by the teacher
      script = async (_input, ctx) => {
        await callTeacherTool('give_feedback', { title: 'Nach dem Limit', body: 'Takt 3 mit der linken Hand zuerst allein üben, langsam und laut zählen.' }, ctx);
        return 'ok';
      };
      later(25 + 61);
      await env.app.jobs.tick();
      expect((await env.sql`SELECT status, source FROM teacher_jobs WHERE user_id = ${u.sub} ORDER BY id`).map((j) => [j.status, j.source])).toEqual([['done', 'teacher'], ['done', 'teacher']]);
      expect((await get(u, '/feedback')).feedback.map((f: any) => [f.source, f.title])).toEqual([['teacher', 'Nach dem Limit'], ['teacher', 'Nach dem Limit']]);
      expect((await get(u, '/teacher/status')).auto).toMatchObject({ retry: null, last: { status: 'done', errorCode: null, message: null } });
    });

    it('an explicit request gets the rules at once when the model fails – and the feedback of the teacher replaces them later', async () => {
      const v = newUser('boom');
      await practise(v, 2);
      script = async (_input, ctx) => {
        await callTeacherTool('give_feedback', { title: 'Halb fertig', body: 'Dieser Text stammt aus einem Lauf, der danach abgebrochen ist.' }, ctx);
        throw new Error('boom');
      };
      await post(v, '/session/end');
      await env.app.jobs.idle();
      const interim = (await get(v, '/feedback/latest')).feedback;
      expect(interim).toMatchObject({ source: 'auto', title: 'Rückblick auf deine Session' });
      expect((await get(v, '/teacher/status')).auto).toMatchObject({ running: false, last: { status: 'retry', source: 'auto', errorCode: 'unavailable', attempts: 1 }, retry: { interim: true } });
      script = async (_input, ctx) => {
        await callTeacherTool('give_feedback', { title: 'Takt 3 links', body: 'Jetzt vom Lehrer: Takt 3 mit der linken Hand zuerst allein üben.' }, ctx);
        return 'ok';
      };
      later(3);
      await env.app.jobs.tick();
      const fb = (await get(v, '/feedback')).feedback;
      expect(fb.map((f: any) => [f.source, f.title])).toEqual([['teacher', 'Takt 3 links']]);
      expect((await get(v, '/feedback/latest')).feedback).toMatchObject({ source: 'teacher', seenAt: null });
      expect((await get(v, '/teacher/status')).auto).toMatchObject({ retry: null, last: { status: 'done', source: 'teacher', errorCode: null, attempts: 2 } });
    });
  });

  describe('weekly letter and checkpoint', () => {
    it('writes the weekly letter on the first visit of a new week when there was practice the week before', async () => {
      const u = newUser('woche');
      await completeLessons(u, lessonsUpTo(3));
      const monday = weekStart(today());
      // nothing last week: no letter
      await get(u, '/state');
      await env.app.jobs.idle();
      expect(runs).toHaveLength(0);
      for (let i = 0; i < 2; i++) await post(u, '/attempts', sloppy());
      await env.sql`UPDATE practice_days SET day = ${addDays(monday, -3)} WHERE user_id = ${u.sub}`;
      await env.sql`UPDATE attempts SET day = ${addDays(monday, -3)} WHERE user_id = ${u.sub}`;
      script = async (input, ctx) => {
        await callTeacherTool('give_feedback', { title: 'Wochenbrief', body: 'Letzte Woche hast du an einem Tag geübt. Die linke Hand kam in Takt 3 zu früh – das ist der Schwerpunkt dieser Woche.', question: 'Wie sitzt du am Klavier?' }, ctx);
        return 'ok';
      };
      await get(u, '/state');
      await env.app.jobs.idle();
      expect(runs).toHaveLength(1);
      expect(runs[0]).toMatchObject({ feedbackKind: 'week', maxTurns: 8 });
      const data = JSON.parse(/<data>\n(.*)\n<\/data>/s.exec(runs[0].prompt)![1]);
      expect(data.last_week).toMatchObject({ from: addDays(monday, -7), to: addDays(monday, -1), practiceDays: 1, runs: 2, cleanRuns: 0 });
      expect(data.range.right).toBe('c¹–g¹');
      expect((await get(u, '/feedback/latest')).feedback).toMatchObject({ kind: 'week', source: 'teacher', title: 'Wochenbrief', question: 'Wie sitzt du am Klavier?' });
      expect((await get(u, '/state')).stats.lastWeeklyReview).toBe(today());
      // once per week
      await get(u, '/state');
      await env.app.jobs.idle();
      expect(runs).toHaveLength(1);
      // switched off in the settings: nothing
      const off = newUser('woche-aus');
      await env.app.inject({ method: 'PUT', url: '/api/settings', headers: off.headers, payload: { autoWeekly: false } });
      await post(off, '/attempts', sloppy());
      await env.sql`UPDATE practice_days SET day = ${addDays(monday, -2)} WHERE user_id = ${off.sub}`;
      await get(off, '/state');
      await env.app.jobs.idle();
      expect(runs).toHaveLength(1);
    });

    it('without a teacher the letter and the session review come from the rules', async () => {
      const plain = await setupApp({ teacherMode: 'aus' });
      try {
        const u = newUser('ohne');
        const inject = (method: 'GET' | 'POST', url: string, payload?: unknown) => plain.app.inject({ method, url: `/api${url}`, headers: u.headers, payload: payload as never });
        await speaks(u, 'de', plain.app);
        await inject('POST', '/attempts', learnPayload('u4-haenschen'));
        for (let i = 0; i < 3; i++) await inject('POST', '/attempts', sloppy());
        expect((await inject('POST', '/session/end')).json()).toEqual({ status: 'started' });
        await plain.app.jobs.idle();
        const fb = (await inject('GET', '/feedback/latest')).json().feedback;
        expect(fb).toMatchObject({ kind: 'session', source: 'auto', title: 'Rückblick auf deine Session' });
        expect(fb.body).toMatch(/Takt 3 in „Hänschen klein \(1\. Teil\)“, linke Hand – 3 von 3 Tönen daneben, meist zu früh/);
        expect((await inject('GET', '/teacher/status')).json()).toMatchObject({ enabled: false, auto: { last: { status: 'done', source: 'auto', errorCode: null, message: null } } });
        const monday = weekStart(today());
        await plain.sql`UPDATE practice_days SET day = ${addDays(monday, -1)} WHERE user_id = ${u.sub}`;
        await inject('GET', '/state');
        await plain.app.jobs.idle();
        const week = (await inject('GET', '/feedback')).json().feedback.find((f: any) => f.kind === 'week');
        expect(week).toMatchObject({ source: 'auto', title: 'Dein Wochenbrief' });
        expect(week.body).toMatch(/^Letzte Woche hast du an 1 von 7 Tagen geübt \(Ziel: 5\)/);
        expect(week.question).toMatch(/\?/);
      } finally {
        await plain.close();
      }
    });

    it('checkpoint: due after four weeks, a fixed test set, results compared with the one before', async () => {
      const u = newUser('standort');
      await completeLessons(u, lessonsUpTo(2));
      expect(await get(u, '/checkpoint')).toMatchObject({ due: false, open: null, last: null, daysSince: null });
      // two learned pieces and practice on ten days, the first one five weeks ago
      for (const id of ['u2-lamm', 'u2-freude']) {
        await post(u, '/attempts', learnPayload(id));
        await post(u, '/attempts', playPayload(id, { tempoPct: 60 }));
      }
      for (let i = 1; i <= 9; i++) await env.sql`INSERT INTO practice_days (user_id, day, seconds, sessions) VALUES (${u.sub}, ${addDays(today(), -i * 4)}, 600, 2)`;
      expect(await get(u, '/checkpoint')).toMatchObject({ due: true, daysSince: 36, open: null });
      expect((await post(u, '/checkpoint/finish')).statusCode).toBe(400);
      const started = (await post(u, '/checkpoint/start')).json();
      expect(started.due).toBe(false);
      expect(started.open.tasks.map((t: any) => [t.kind, t.scoreId ?? null, t.done])).toEqual([['piece', 'u2-freude', false], ['piece', 'u2-lamm', false], ['blattspiel', null, false], ['noten', null, false]]);
      // attempts before the start do not count; the first run after it does
      await post(u, '/attempts', playPayload('u2-lamm', { tempoPct: 70, skip: (_n, i) => i === 3 }));
      await post(u, '/attempts', playPayload('u2-lamm', { tempoPct: 70 }));
      await post(u, '/drills', { clientId: crypto.randomUUID(), kind: 'noten', durationMs: 60_000, total: 6, correct: 5, reviews: [0, 1, 2, 3, 4, 5].map((i) => ({ cardId: 'r:t:60', correct: i !== 0, rtMs: 1500 + i * 100 })) });
      const open = await get(u, '/checkpoint');
      expect(open.open.tasks.map((t: any) => t.done)).toEqual([false, true, false, true]);
      script = async (input, ctx) => {
        await callTeacherTool('give_feedback', { title: 'Dein Stand im Dezember', body: 'Lamm bei 70 % kalt gespielt: ein Ton fehlte. Notenlesen: 5 von 6 richtig bei 1,8 Sekunden.' }, ctx);
        return 'ok';
      };
      const done = (await post(u, '/checkpoint/finish')).json();
      await env.app.jobs.idle();
      expect(done).toMatchObject({ due: false, open: null, last: { day: today() } });
      expect(runs.at(-1)).toMatchObject({ feedbackKind: 'checkpoint' });
      const data = JSON.parse(/<data>\n(.*)\n<\/data>/s.exec(runs.at(-1)!.prompt)![1]);
      expect(data.checkpoint.previous).toBeNull();
      expect(data.checkpoint.results.map((r: any) => [r.kind, r.done])).toEqual([['piece', false], ['piece', true], ['blattspiel', false], ['noten', true]]);
      expect(data.checkpoint.results[1]).toMatchObject({ scoreId: 'u2-lamm', tempoPct: 70, clean: false });
      expect(data.checkpoint.results[3]).toMatchObject({ accuracy: 0.833, medianRtMs: 1800 });
      const fb = (await get(u, '/feedback')).feedback[0];
      expect(fb).toMatchObject({ kind: 'checkpoint', source: 'teacher', title: 'Dein Stand im Dezember' });
      expect((await get(u, '/checkpoint')).last).toEqual({ day: today(), feedbackId: fb.id });
      // the next one is due four weeks later and is compared with this one
      expect(await get(u, '/checkpoint')).toMatchObject({ due: false, daysSince: 0 });
      await env.sql`UPDATE checkpoints SET day = ${addDays(today(), -30)}, started_at = now() - interval '30 days' WHERE user_id = ${u.sub}`;
      expect(await get(u, '/checkpoint')).toMatchObject({ due: true, daysSince: 30 });
      await post(u, '/checkpoint/start');
      await post(u, '/attempts', playPayload('u2-lamm', { tempoPct: 70 }));
      script = async () => {
        throw teacherError('unavailable');
      };
      await post(u, '/checkpoint/finish');
      await env.app.jobs.idle();
      const second = (await get(u, '/feedback')).feedback[0];
      expect(second).toMatchObject({ kind: 'checkpoint', source: 'auto', title: 'Standortbestimmung' });
      expect(second.body).toMatch(new RegExp(`Standortbestimmung vom ${today()} im Vergleich zum ${addDays(today(), -30)}:`));
      expect(second.body).toMatch(/„Morgen kommt der Weihnachtsmann|„.+“ kalt bei 70 %: 100 % der Töne richtig \(\+\d+ Punkte\), sauber\./);
    });
  });

  describe('in English', () => {
    it('without a teacher the session review and the weekly letter are written in English for a learner who uses the app in English', async () => {
      const plain = await setupApp({ teacherMode: 'aus' });
      try {
        // the browser even asks for German: the language chosen in the settings wins
        const u = newUser('english', 'de');
        const inject = (method: 'GET' | 'POST', url: string, payload?: unknown) => plain.app.inject({ method, url: `/api${url}`, headers: u.headers, payload: payload as never });
        await speaks(u, 'en', plain.app);
        await inject('POST', '/attempts', learnPayload('u4-haenschen'));
        for (let i = 0; i < 3; i++) await inject('POST', '/attempts', sloppy());
        expect((await inject('POST', '/session/end')).json()).toEqual({ status: 'started' });
        await plain.app.jobs.idle();
        const fb = (await inject('GET', '/feedback/latest')).json().feedback;
        expect(fb).toMatchObject({ kind: 'session', source: 'auto', title: 'Looking back on your session' });
        expect(fb.body).toMatch(/^Practised for \d+ minutes today: “.+” \(1 pass in learn mode, 3 full runs with the metronome at 60%, 0 of them clean\)\./);
        expect(fb.body).toMatch(/bar 3 in “.+”, left hand – 3 of 3 notes went wrong, mostly too early/i);
        expect(`${fb.title} ${fb.body} ${fb.tips.map((t: any) => t.text).join(' ')} ${fb.question ?? ''}`.replace(/“[^”]*”/g, '')).not.toMatch(/[äöüß„]|Takt|Durchl/);
        expect(fb.tips[0]).toMatchObject({ scoreId: 'u4-haenschen', measures: [3, 3], hands: 'L', text: expect.stringMatching(/bar 3/i) });
        // the profile behind it is in English too – labels and evidence
        const { profile } = (await inject('GET', '/learner/profile')).json();
        expect(profile.lang).toBe('en');
        expect(profile.weakSpots.measures[0]).toMatchObject({ label: 'bar 3', hand: 'L' });
        expect(profile.skills.find((s: any) => s.id === 'timing-L').label).toBe('Timing, left hand');
        const monday = weekStart(today());
        await plain.sql`UPDATE practice_days SET day = ${addDays(monday, -1)} WHERE user_id = ${u.sub}`;
        await inject('GET', '/state');
        await plain.app.jobs.idle();
        const week = (await inject('GET', '/feedback')).json().feedback.find((f: any) => f.kind === 'week');
        expect(week).toMatchObject({ source: 'auto', title: 'Your weekly letter' });
        expect(week.body).toMatch(/^Last week you practised on 1 of 7 days \(goal: 5\)/);
        expect(week.body.replace(/“[^”]*”/g, '')).not.toMatch(/[äöüß„]/);
        expect(week.question).toMatch(/\?/);
      } finally {
        await plain.close();
      }
    });

    it('the teacher is briefed and prompted in English, the automatic plan and its reasons are English', async () => {
      const u = newUser('english-teacher', 'en');
      await completeLessons(u, lessonsUpTo(3));
      await practise(u, 4, 'en');
      const ctx: ToolContext = { sql: env.sql, userId: u.sub, today: today() };
      const b = (await callTeacherTool('get_learner_profile', {}, ctx)) as any;
      expect(b.learner.language).toMatch(/^English \(en\)/);
      expect(b.profile.problem_spots[0]).toMatchObject({ spot: 'bar 3', bars: [3, 3], hand: 'left', nature: 'too early' });
      expect(b.profile.skills.find((k: any) => k.skill === 'Timing, left hand')).toMatchObject({ area: 'Rhythm and timing', evidence: expect.stringMatching(/spread \d+ ms/i) });
      const plan = await get(u, `/plan?day=${addDays(today(), 1)}`);
      const piece = plan.items.find((i: any) => i.kind === 'piece');
      expect(piece).toMatchObject({ fromMeasure: 2, toMeasure: 2, hands: 'L' });
      expect(piece.reason).toBe('Bar 3 in “Lightly Row (Hänschen klein, part 1)”: 4 of 4 notes went wrong recently (the notes come too early) – today this spot first, as a loop with the left hand alone.');
      expect(piece.instruction).toMatch(/^Only bar 3, left hand/);
      // a focus set by the teacher is labelled in the learner's language
      await callTeacherTool('set_focus', { score_id: 'u4-haenschen', from_measure: 5, to_measure: 6, hand: 'right', reason: 'In bars 5–6 you stumble at the change of position – right hand alone first.' }, ctx);
      const [row] = await env.sql`SELECT payload FROM teacher_directives WHERE user_id = ${u.sub} AND source = 'teacher' AND kind = 'focus'`;
      expect(row.payload).toMatchObject({ measureLabel: 'Bars 5–6', hands: 'R' });
      expect((await get(u, '/plan')).items.find((i: any) => i.kind === 'piece').reason).toBe('From your teacher: In bars 5–6 you stumble at the change of position – right hand alone first.');
      // the background job runs in English
      later(25);
      runs.length = 0;
      script = async (_input, c) => {
        await callTeacherTool('give_feedback', { title: 'Bar 3 needs the left hand alone', body: 'Four runs at 60%, and in each of them the left hand came in too early in bar 3.' }, c);
        return 'Done.';
      };
      expect(await tickFor(u)).toBe(1);
      const run = runs.find((r) => r.userId === u.sub)!;
      expect(run.lang).toBe('en');
      expect(run.prompt).toMatch(/Write everything the learner will read in English/);
      const data = JSON.parse(/<data>\n(.*)\n<\/data>/s.exec(run.prompt)![1]);
      expect(data.learner.language).toMatch(/^English/);
      expect(data.session.spots[0]).toMatchObject({ label: 'bar 3' });
    });

    it('the stand-in teacher (TEACHER_STUB) writes in the language of the learner as well', async () => {
      const stub = createStubRunner(env.sql);
      for (const [lang, title, reason, chat] of [['de', /^Takt 3 in „.+“ braucht eine Schleife$/, /^Vorgabe des Lehrers: Takt 3: 4 von 4 Tönen daneben/, /^Am meisten zu holen ist gerade bei Takt 3 in „/], ['en', /^Bar 3 in “.+” needs a loop$/, /^From your teacher: Bar 3: 4 of 4 notes went wrong/, /^The most to gain right now is bar 3 in “/]] as const) {
        const u = newUser(`stub-${lang}`, lang);
        await completeLessons(u, lessonsUpTo(3));
        await practise(u, 4, lang);
        expect((await stub.run({ userId: u.sub, day: today(), prompt: 'chat' })).text).toMatch(chat);
        const [job] = await env.sql`INSERT INTO teacher_jobs (user_id, kind, job_key, day, trigger) VALUES (${u.sub}, 'session', ${'stub-' + lang}, ${today()}, 'explicit') RETURNING id`;
        const res = await stub.run({ userId: u.sub, day: today(), prompt: 'review', jobId: String(job.id), feedbackKind: 'session' });
        expect(res.tools).toEqual(['get_learner_profile', 'give_feedback', 'set_focus']);
        const fb = (await get(u, '/feedback/latest')).feedback;
        expect(fb.title).toMatch(title);
        expect(fb.tips[0]).toMatchObject({ scoreId: 'u4-haenschen', measures: [3, 3], hands: 'L' });
        const plan = await get(u, `/plan?day=${addDays(today(), 1)}`);
        expect(plan.items.find((i: any) => i.kind === 'piece').reason).toMatch(reason);
      }
    });

    it('a learner who switches the language gets the untouched plan of the day rewritten', async () => {
      const u = newUser('switch', 'de');
      await completeLessons(u, lessonsUpTo(3));
      const de = await get(u, '/plan');
      expect(de.message ?? de.items[0].instruction).toMatch(/[a-zäöü]/);
      const before = de.items.map((i: any) => i.instruction).join(' ');
      await speaks(u, 'en');
      const en = await get(u, '/plan');
      expect(en.items.map((i: any) => [i.kind, i.ref.id])).toEqual(de.items.map((i: any) => [i.kind, i.ref.id]));
      expect(en.items.map((i: any) => i.instruction).join(' ')).not.toBe(before);
      expect(en.items.map((i: any) => i.instruction).join(' ').replace(/“[^”]*”/g, '')).not.toMatch(/[äöüß„]/);
    });
  });

  it('keeps every lesson id the tests rely on', () => {
    expect(LESSONS.map((l) => l.id)).toEqual(expect.arrayContaining(['u2-violinschluessel', 'u3-c-lage-links', 'u4-achtel']));
  });
});
